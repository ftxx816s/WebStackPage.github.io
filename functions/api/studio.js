import { RELEASE_SEED_ROWS } from '../_data/releases.js';
import { json, requireAuth, sameOrigin, normalizeUsername } from '../_shared/auth.js';
const KINDS = new Set(['record', 'release', 'resource', 'favorite', 'preference', 'tool', 'prompt']),
  ID = /^[a-zA-Z0-9_-]{1,100}$/;
async function readBody(req) {
  const reader = req.body?.getReader();
  if (!reader) throw Object.assign(new Error('Empty request'), { status: 400 });
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 150000) {
        await reader.cancel();
        throw Object.assign(new Error('内容超过 150 KB'), { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(size);
  let n = 0;
  for (const c of chunks) {
    out.set(c, n);
    n += c.length;
  }
  try {
    return JSON.parse(new TextDecoder().decode(out));
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  }
}
function decodeCover(value) {
  if (typeof value !== 'string' || value.length > 2800000) return null;
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!m) return null;
  let raw;
  try {
    raw = atob(m[2]);
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  const ascii = (a, b) => String.fromCharCode(...bytes.subarray(a, b));
  if (
    m[1] === 'jpeg' &&
    (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217)
  )
    return null;
  if (m[1] === 'png' && (bytes.length < 8 || ascii(1, 4) !== 'PNG' || bytes[0] !== 137)) return null;
  if (m[1] === 'webp' && !validWebp(bytes)) return null;
  return { type: 'image/' + m[1], bytes };
}
function validWebp(bytes) {
  if (bytes.length < 20) return false;
  const ascii = (a, b) => String.fromCharCode(...bytes.subarray(a, b));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return (
    ascii(0, 4) === 'RIFF' &&
    ascii(8, 12) === 'WEBP' &&
    view.getUint32(4, true) + 8 === bytes.length &&
    ['VP8 ', 'VP8L', 'VP8X'].includes(ascii(12, 16)) &&
    view.getUint32(16, true) <= bytes.length - 20
  );
}
function deferredRow(r, publicRead) {
  const data = JSON.parse(r.body);
  if (r.has_deferred_cover && ID.test(r.id)) {
    data.cover =
      '/api/studio?mode=cover&kind=' + r.kind + '&id=' + r.id + '&v=' + r.version + (publicRead ? '&access=public' : '');
    return data;
  }
  if (
    typeof data.cover === 'string' &&
    /^data:image\/(jpeg|png|webp);base64,/.test(data.cover) &&
    ['record', 'resource', 'tool'].includes(r.kind) &&
    ID.test(r.id)
  )
    data.cover =
      '/api/studio?mode=cover&kind=' + r.kind + '&id=' + r.id + '&v=' + r.version + (publicRead ? '&access=public' : '');
  return data;
}
function cleanPrompt(v) {
  const fail = () => {
    throw Object.assign(new Error('提示词格式无效：名称120字、正向10000字、负向4000字、标签最多10个，仅允许纯文本'), {
      status: 400,
    });
  };
  if (
    !v ||
    typeof v !== 'object' ||
    Array.isArray(v) ||
    Object.keys(v).some((k) => !['title', 'category', 'platform', 'positive', 'negative', 'tags'].includes(k))
  )
    fail();
  const fields = { title: 120, category: 40, platform: 40, positive: 10000, negative: 4000 },
    out = {};
  for (const [k, max] of Object.entries(fields)) {
    const x = v[k] ?? '';
    if (typeof x !== 'string' || x.length > max) fail();
    out[k] = x.replace(/\r\n?/g, '\n').trim();
  }
  if (!out.title || !out.positive || out.category === '全部') fail();
  const tags = v.tags ?? [];
  if (!Array.isArray(tags) || tags.length > 10 || tags.some((x) => typeof x !== 'string' || !x.trim() || x.length > 40))
    fail();
  out.tags = [...new Set(tags.map((x) => x.trim()))];
  return out;
}
function clean(kind, v, id) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Object.assign(new Error('Invalid item'), { status: 400 });
  const txt = (k, max) =>
    String(v[k] ?? '')
      .trim()
      .slice(0, max);
  if (kind === 'prompt') return cleanPrompt(v);
  if (kind === 'release') {
    const allowed = ['releaseVersion', 'releaseDate', 'changes', 'note'];
    if (Object.keys(v).some((k) => !allowed.includes(k)))
      throw Object.assign(new Error('版本记录只允许版本号、日期、修改内容和备注'), { status: 400 });
    const releaseVersion = txt('releaseVersion', 24).toUpperCase(),
      releaseDate = txt('releaseDate', 10),
      changes = String(v.changes ?? '')
        .replace(/\r\n?/g, '\n')
        .trim(),
      note = txt('note', 200);
    if (!/^V\d{1,3}\.\d{1,3}$/.test(releaseVersion))
      throw Object.assign(new Error('版本号格式无效，例如 V22.07'), { status: 400 });
    const parsedDate = new Date(releaseDate + 'T00:00:00Z');
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== releaseDate
    )
      throw Object.assign(new Error('升级日期无效'), { status: 400 });
    if (!changes || changes.length > 2000) throw Object.assign(new Error('修改记录不能为空，且最多2000字'), { status: 400 });
    return { releaseVersion, releaseDate, changes, note };
  }
  const safeURL = (s) => {
    if (!s) return '';
    try {
      const u = new URL(s);
      if (['http:', 'https:'].includes(u.protocol)) return u.href;
    } catch {}
    throw Object.assign(new Error('仅支持 HTTP/HTTPS 链接'), { status: 400 });
  };
  if (kind === 'preference') {
    if (/^order_(tool|resource|prompt)$/.test(id)) {
      if (
        Object.keys(v).length !== 1 ||
        !Array.isArray(v.ids) ||
        v.ids.length > 1000 ||
        v.ids.some((x) => typeof x !== 'string' || !ID.test(x)) ||
        new Set(v.ids).size !== v.ids.length
      )
        throw Object.assign(new Error('排序清单无效'), { status: 400 });
      return { ids: v.ids };
    }
    if (id === 'nav_appearance') {
      if (Object.keys(v).length !== 1 || !['auto', 'light', 'dark', 'liquid', 'neon', 'frosted'].includes(v.choice))
        throw Object.assign(new Error('主题偏好无效'), { status: 400 });
      return { choice: v.choice };
    }
    if (/^categories_(tool|resource|record|prompt)$/.test(id)) {
      if (
        !Array.isArray(v.categories) ||
        v.categories.length > 60 ||
        v.categories.some((c) => typeof c !== 'string' || !c.trim() || c !== c.trim() || c.length > 40 || c === '全部') ||
        new Set(v.categories).size !== v.categories.length ||
        Object.keys(v).some((k) => k !== 'categories')
      )
        throw Object.assign(new Error('分类名称无效'), { status: 400 });
      return { categories: v.categories };
    }
    const allowed = new Set(['print', 'image', 'gradient', 'records', 'nav', 'homepage', 'favorites']);
    if (
      !Array.isArray(v.shortcuts) ||
      v.shortcuts.length > 5 ||
      v.shortcuts.some((k) => !allowed.has(k)) ||
      new Set(v.shortcuts).size !== v.shortcuts.length
    )
      throw Object.assign(new Error('快捷入口无效'), { status: 400 });
    return { shortcuts: v.shortcuts };
  }
  if (kind === 'favorite') return { target: txt('target', 110) };
  const title = txt('title', 120);
  if (!title) throw Object.assign(new Error('名称不能为空'), { status: 400 });
  if (
    Object.keys(v).some(
      (k) =>
        !['title', 'url', 'category', 'description', 'cover', ...(kind === 'record' ? ['date', 'public'] : [])].includes(k)
    )
  )
    throw Object.assign(new Error('仅接受网页链接、文字和压缩封面'), { status: 400 });
  const link = safeURL(txt('url', 2000));
  if (!link) throw Object.assign(new Error('网页地址不能为空'), { status: 400 });
  const data = { title, category: txt('category', 40), description: txt('description', 500), url: link };
  if (Object.hasOwn(v, 'cover')) {
    const c = v.cover;
    if (c !== '') {
      const image = decodeCover(c);
      if (!image || image.bytes.length > 100000 || !['image/jpeg', 'image/webp'].includes(image.type))
        throw Object.assign(new Error('封面必须为100 KB以内的有效 WebP 或 JPEG'), { status: 400 });
      if (image.type === 'image/webp' && !validWebp(image.bytes))
        throw Object.assign(new Error('WebP 封面格式无效'), { status: 400 });
    }
    data.cover = c;
  }
  if (kind === 'record') {
    data.date = txt('date', 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) throw Object.assign(new Error('日期无效'), { status: 400 });
    data.public = v.public === true;
  }
  return data;
}

// Bound physical history, including deletion tombstones; never touch another kind or owner.
export function releaseTrimStatement(db, owner) {
  return db.prepare(`DELETE FROM studio_items_v2100 WHERE owner=? AND kind='release' AND id IN (
    SELECT id FROM studio_items_v2100 WHERE owner=? AND kind='release'
    ORDER BY CASE WHEN deleted=0 THEN 0 ELSE 1 END,
      CASE WHEN json_extract(body,'$.releaseVersion')='V22.42' THEN 0 ELSE 1 END,
      COALESCE(json_extract(body,'$.releaseDate'),updated_at) DESC,
      CAST(substr(json_extract(body,'$.releaseVersion'),2,instr(json_extract(body,'$.releaseVersion'),'.')-2) AS INTEGER) DESC,
      CAST(substr(json_extract(body,'$.releaseVersion'),instr(json_extract(body,'$.releaseVersion'),'.')+1) AS INTEGER) DESC,
      id DESC LIMIT -1 OFFSET 5
  )`).bind(owner, owner);
}
async function trimReleaseHistory(db, owner) {
  await releaseTrimStatement(db, owner).run();
}

async function seedReleases(db, owner) {
  // One statement checks and populates the empty history. Never recreate a deleted row.
  const rows = RELEASE_SEED_ROWS.map(({ id, data }) => ({ id, data: clean('release', data, id) }));
  const [result] = await db.batch([db
    .prepare(
      `INSERT OR IGNORE INTO studio_items_v2100
    (owner,kind,id,body,version,deleted)
    SELECT ?, 'release', json_extract(value,'$.id'), json_extract(value,'$.data'), 1, 0
    FROM json_each(?)
    WHERE NOT EXISTS (SELECT 1 FROM studio_items_v2100 WHERE owner=? AND kind='release')`
    )
    .bind(owner, JSON.stringify(rows), owner), releaseTrimStatement(db, owner)]);
  const current = await db
    .prepare("SELECT COUNT(*) AS total FROM studio_items_v2100 WHERE owner=? AND kind='release' AND deleted=0")
    .bind(owner)
    .first();
  return json({ ok: true, seeded: Number(result.meta?.changes) > 0, count: Number(current.total) });
}

// V21.24: category-only move. Starter IDs are derived from the bundled catalog.
const MOVE_SEEDS = {
  resource: [
    'font_0',
    'font_1',
    'font_2',
    'font_3',
    'font_4',
    'font_5',
    'font_6',
    'font_7',
    'font_8',
    'font_9',
    'font_10',
    'font_11',
    'font_12',
    'font_13',
    'font_14',
    'font_15',
    'font_16',
    'res_0',
    'res_1',
    'res_2',
    'res_3',
    'res_4',
    'res_5',
    'res_6',
    'res_7',
    'res_8',
    'res_9',
    'res_10',
    'res_11',
    'res_12',
    'res_13',
    'res_14',
    'icons_lucide',
    'icons_material',
    'icons_tabler',
    'mockups_mockupworld',
    'mockups_unblast',
    'templates_figma',
    'templates_adobe',
    'ai_firefly',
    'ai_chatgpt',
    'inspiration_behance',
    'inspiration_dribbble',
  ],
  record: ['record_nav', 'record_studio'],
};
async function moveItems(db, owner, b) {
  const { kind, category, rows } = b;
  const bad = (error, status = 400) => json({ ok: false, error }, status);
  if (
    !['record', 'resource', 'tool'].includes(kind) ||
    typeof category !== 'string' ||
    category !== category.trim() ||
    category.length > 40 ||
    category === '全部' ||
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > 200
  )
    return bad('移动参数无效');
  const seedSet = new Set(MOVE_SEEDS[kind] || []),
    seen = new Set();
  for (const row of rows) {
    if (
      !row ||
      typeof row.id !== 'string' ||
      !ID.test(row.id) ||
      !Number.isInteger(row.version) ||
      row.version < 0 ||
      seen.has(row.id) ||
      (row.version === 0 && !seedSet.has(row.id))
    )
      return bad('条目或版本无效');
    seen.add(row.id);
  }
  // One SQL statement: version and category guards cover the entire batch. No partial writes within a batch.
  const sql = `WITH requested AS (SELECT json_extract(value,'$.id') AS id,json_extract(value,'$.version') AS expected FROM json_each(?)),
 eligible AS MATERIALIZED (SELECT q.id, q.expected, COALESCE(s.body,'{}') AS oldbody FROM requested q LEFT JOIN studio_items_v2100 s ON s.owner=? AND s.kind=? AND s.id=q.id WHERE (q.expected=0 AND s.id IS NULL) OR (q.expected>0 AND s.version=q.expected AND s.deleted=0))
 INSERT INTO studio_items_v2100(owner,kind,id,body,version,deleted)
 SELECT ?,?,id,json_set(oldbody,'$.category',?),expected+1,0 FROM eligible
 WHERE (SELECT COUNT(*) FROM eligible)=? AND (?='' OR EXISTS(SELECT 1 FROM studio_items_v2100 p,json_each(p.body,'$.categories') c WHERE p.owner=? AND p.kind='preference' AND p.id=? AND p.deleted=0 AND c.value=?))
 ON CONFLICT(owner,kind,id) DO UPDATE SET body=excluded.body,version=excluded.version,updated_at=CURRENT_TIMESTAMP
 RETURNING id,version`;
  const result = await db
    .prepare(sql)
    .bind(
      JSON.stringify(rows),
      owner,
      kind,
      owner,
      kind,
      category,
      rows.length,
      category,
      owner,
      'categories_' + kind,
      category
    )
    .all();
  const moved = result.results || [];
  if (moved.length !== rows.length) return bad('分类或条目已被其他设备修改，请刷新后重试。', 409);
  return json({ ok: true, items: moved });
}
// Cross-module transfer: preserve full stored body, seed metadata and favorites in one atomic statement.
const RESOURCE_SEEDS = {
  font_0: {
    title: '思源黑体',
    category: '免费字体',
    label: '黑体',
    font: 'Source Han Sans SC',
    url: 'https://github.com/adobe-fonts/source-han-sans',
    license: 'OFL 1.1',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_1: {
    title: '思源宋体',
    category: '免费字体',
    label: '宋体',
    font: 'Source Han Serif SC',
    url: 'https://github.com/adobe-fonts/source-han-serif',
    license: 'OFL 1.1',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_2: {
    title: '霞鹜文楷',
    category: '免费字体',
    label: '楷体',
    font: 'LXGW WenKai',
    url: 'https://github.com/lxgw/LxgwWenKai',
    license: 'OFL 1.1',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_3: {
    title: '更纱黑体',
    category: '免费字体',
    label: '黑体',
    font: 'Sarasa Gothic SC',
    url: 'https://github.com/be5invis/Sarasa-Gothic',
    license: 'OFL 1.1',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_4: {
    title: 'Noto Sans SC',
    category: '免费字体',
    label: '黑体',
    font: 'Noto Sans SC',
    url: 'https://fonts.google.com/noto/specimen/Noto+Sans+SC',
    license: 'OFL 1.1',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_5: {
    title: 'Noto Serif SC',
    category: '免费字体',
    label: '宋体',
    font: 'Noto Serif SC',
    url: 'https://fonts.google.com/noto/specimen/Noto+Serif+SC',
    license: 'OFL 1.1',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_6: {
    title: 'ZCOOL KuaiLe',
    category: '免费字体',
    label: '卡通',
    font: 'ZCOOL KuaiLe',
    url: 'https://fonts.google.com/specimen/ZCOOL+KuaiLe',
    license: '请核对官方许可',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_7: {
    title: 'ZCOOL XiaoWei',
    category: '免费字体',
    label: '复古',
    font: 'ZCOOL XiaoWei',
    url: 'https://fonts.google.com/specimen/ZCOOL+XiaoWei',
    license: '请核对官方许可',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_8: {
    title: 'Zhi Mang Xing',
    category: '免费字体',
    label: '书法',
    font: 'Zhi Mang Xing',
    url: 'https://fonts.google.com/specimen/Zhi+Mang+Xing',
    license: '请核对官方许可',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_9: {
    title: 'Ma Shan Zheng',
    category: '免费字体',
    label: '手写',
    font: 'Ma Shan Zheng',
    url: 'https://fonts.google.com/specimen/Ma+Shan+Zheng',
    license: '请核对官方许可',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_10: {
    title: 'Inter',
    category: '免费字体',
    label: '英文',
    font: 'Inter',
    url: 'https://rsms.me/inter/',
    license: 'OFL 1.1',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_11: {
    title: 'Montserrat',
    category: '免费字体',
    label: '现代',
    font: 'Montserrat',
    url: 'https://fonts.google.com/specimen/Montserrat',
    license: 'OFL 1.1',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_12: {
    title: 'Space Grotesk',
    category: '免费字体',
    label: '潮流',
    font: 'Space Grotesk',
    url: 'https://fonts.google.com/specimen/Space+Grotesk',
    license: 'OFL 1.1',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_13: {
    title: 'Bebas Neue',
    category: '免费字体',
    label: '创意',
    font: 'Bebas Neue',
    url: 'https://fonts.google.com/specimen/Bebas+Neue',
    license: 'OFL 1.1',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_14: {
    title: 'Nunito',
    category: '免费字体',
    label: '圆体',
    font: 'Nunito',
    url: 'https://fonts.google.com/specimen/Nunito',
    license: 'OFL 1.1',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_15: {
    title: 'Manrope',
    category: '免费字体',
    label: '英文',
    font: 'Manrope',
    url: 'https://fonts.google.com/specimen/Manrope',
    license: 'OFL 1.1',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  font_16: {
    title: 'Roboto',
    category: '免费字体',
    label: '英文',
    font: 'Roboto',
    url: 'https://fonts.google.com/specimen/Roboto',
    license: '请核对官方许可',
    description: '打开字体来源网页，下载前请核对官方授权条款。',
  },
  res_0: {
    title: 'Material Design',
    category: '规范文档',
    label: '规范文档',
    url: 'https://m3.material.io/',
    description: 'Google 设计系统与组件规范',
    license: '详见来源许可',
  },
  res_1: {
    title: 'Apple Human Interface Guidelines',
    category: '规范文档',
    label: '规范文档',
    url: 'https://developer.apple.com/design/human-interface-guidelines/',
    description: 'Apple 界面设计指南',
    license: '详见来源许可',
  },
  res_2: {
    title: 'WCAG',
    category: '规范文档',
    label: '规范文档',
    url: 'https://www.w3.org/WAI/standards-guidelines/wcag/',
    description: 'Web 无障碍指南',
    license: '详见来源许可',
  },
  res_3: {
    title: 'Adobe 色彩管理',
    category: '规范文档',
    label: '规范文档',
    url: 'https://helpx.adobe.com/photoshop/using/understanding-color-management.html',
    description: '色彩管理说明',
    license: '详见来源许可',
  },
  res_4: {
    title: 'Unsplash',
    category: '设计素材',
    label: '设计素材',
    url: 'https://unsplash.com/',
    description: '摄影素材 · 核对素材授权',
    license: '详见来源许可',
  },
  res_5: {
    title: 'Pexels',
    category: '设计素材',
    label: '设计素材',
    url: 'https://www.pexels.com/',
    description: '图片与视频素材 · 核对素材授权',
    license: '详见来源许可',
  },
  res_6: {
    title: 'SVG Repo',
    category: '设计素材',
    label: '设计素材',
    url: 'https://www.svgrepo.com/',
    description: '矢量图标 · 逐项核对许可',
    license: '详见来源许可',
  },
  res_7: {
    title: 'Lucide',
    category: '设计素材',
    label: '设计素材',
    url: 'https://lucide.dev/',
    description: '开源矢量图标',
    license: '详见来源许可',
  },
  res_8: {
    title: 'The Met Open Access',
    category: '国宝文物',
    label: '国宝文物',
    url: 'https://www.metmuseum.org/art/collection',
    description: '大都会艺术博物馆 · 筛选开放许可',
    license: '详见来源许可',
  },
  res_9: {
    title: 'Smithsonian Open Access',
    category: '国宝文物',
    label: '国宝文物',
    url: 'https://www.si.edu/openaccess',
    description: '史密森学会开放资源',
    license: '详见来源许可',
  },
  res_10: {
    title: 'Europeana',
    category: '国宝文物',
    label: '国宝文物',
    url: 'https://www.europeana.eu/',
    description: '欧洲文化馆藏 · 逐项核对许可',
    license: '详见来源许可',
  },
  res_11: {
    title: 'Google Fonts',
    category: '其他资源',
    label: '其他资源',
    url: 'https://fonts.google.com/',
    description: '字体发现与官方许可',
    license: '详见来源许可',
  },
  res_12: {
    title: 'Figma Community',
    category: '其他资源',
    label: '其他资源',
    url: 'https://www.figma.com/community',
    description: '设计社区 · 逐项核对许可',
    license: '详见来源许可',
  },
  res_13: {
    title: 'GitHub',
    category: '其他资源',
    label: '其他资源',
    url: 'https://github.com/',
    description: '开源项目',
    license: '详见来源许可',
  },
  res_14: {
    title: 'Photopea',
    category: '其他资源',
    label: '其他资源',
    url: 'https://www.photopea.com/',
    description: '在线图像编辑',
    license: '详见来源许可',
  },
  icons_lucide: {
    title: 'Lucide Icons',
    category: '图标矢量',
    url: 'https://lucide.dev/',
    description: '开源 SVG 图标',
    label: '图标矢量',
    license: '逐项核对来源授权',
  },
  icons_material: {
    title: 'Material Symbols',
    category: '图标矢量',
    url: 'https://fonts.google.com/icons',
    description: 'Google 图标库',
    label: '图标矢量',
    license: '逐项核对来源授权',
  },
  icons_tabler: {
    title: 'Tabler Icons',
    category: '图标矢量',
    url: 'https://tabler.io/icons',
    description: '线性图标',
    label: '图标矢量',
    license: '逐项核对来源授权',
  },
  mockups_mockupworld: {
    title: 'Mockup World',
    category: '设计样机',
    url: 'https://www.mockupworld.co/',
    description: '样机资源索引',
    label: '设计样机',
    license: '逐项核对来源授权',
  },
  mockups_unblast: {
    title: 'Unblast',
    category: '设计样机',
    url: 'https://unblast.com/',
    description: '样机与设计素材',
    label: '设计样机',
    license: '逐项核对来源授权',
  },
  templates_figma: {
    title: 'Figma Community',
    category: '设计模板',
    url: 'https://www.figma.com/community',
    description: '社区模板',
    label: '设计模板',
    license: '逐项核对来源授权',
  },
  templates_adobe: {
    title: 'Adobe Express',
    category: '设计模板',
    url: 'https://www.adobe.com/express/',
    description: '设计模板与编辑',
    label: '设计模板',
    license: '逐项核对来源授权',
  },
  ai_firefly: {
    title: 'Adobe Firefly',
    category: 'AI 创作',
    url: 'https://firefly.adobe.com/',
    description: '图像创作',
    label: 'AI 创作',
    license: '逐项核对来源授权',
  },
  ai_chatgpt: {
    title: 'ChatGPT',
    category: 'AI 创作',
    url: 'https://chatgpt.com/',
    description: '创意与文案辅助',
    label: 'AI 创作',
    license: '逐项核对来源授权',
  },
  inspiration_behance: {
    title: 'Behance',
    category: '设计灵感',
    url: 'https://www.behance.net/',
    description: '作品与项目参考',
    label: '设计灵感',
    license: '逐项核对来源授权',
  },
  inspiration_dribbble: {
    title: 'Dribbble',
    category: '设计灵感',
    url: 'https://dribbble.com/',
    description: '视觉设计参考',
    label: '设计灵感',
    license: '逐项核对来源授权',
  },
};
async function transferItems(db, owner, b) {
  const { kind, targetKind, category, rows } = b;
  const bad = (error, status = 400) => json({ ok: false, error }, status);
  if (
    !['tool', 'resource'].includes(kind) ||
    !['tool', 'resource'].includes(targetKind) ||
    kind === targetKind ||
    typeof category !== 'string' ||
    category !== category.trim() ||
    category.length > 40 ||
    category === '全部' ||
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > 200
  )
    return bad('移动参数无效');
  const seen = new Set(),
    requested = [];
  for (const r of rows) {
    if (
      !r ||
      typeof r.id !== 'string' ||
      !ID.test(r.id) ||
      !Number.isSafeInteger(r.version) ||
      r.version < 0 ||
      seen.has(r.id) ||
      (r.version === 0 && (kind !== 'resource' || !Object.hasOwn(RESOURCE_SEEDS, r.id) || /^font_\d+$/.test(r.id)))
    )
      return bad('条目或版本无效');
    seen.add(r.id);
    requested.push({
      id: r.id,
      version: r.version,
      newId: crypto.randomUUID(),
      seed: kind === 'resource' && Object.hasOwn(RESOURCE_SEEDS, r.id) ? RESOURCE_SEEDS[r.id] : {},
    });
  }
  const sql = `WITH requested AS MATERIALIZED (SELECT json_extract(value,'$.id') id,json_extract(value,'$.version') expected,json_extract(value,'$.newId') new_id,json_extract(value,'$.seed') seed FROM json_each(?)),
 eligible AS MATERIALIZED (SELECT q.*,json_patch(q.seed,COALESCE(s.body,'{}')) oldbody FROM requested q LEFT JOIN studio_items_v2100 s ON s.owner=? AND s.kind=? AND s.id=q.id WHERE ((q.expected=0 AND s.id IS NULL) OR (q.expected>0 AND s.version=q.expected AND s.deleted=0)) AND NOT EXISTS(SELECT 1 FROM studio_items_v2100 t WHERE t.owner=? AND t.kind=? AND t.id=q.new_id)),
 favorite_rows AS MATERIALIZED (SELECT e.id,e.new_id,f.version FROM eligible e JOIN studio_items_v2100 f ON f.owner=? AND f.kind='favorite' AND f.id=?||'_'||e.id AND f.deleted=0),
 valid AS MATERIALIZED (SELECT 1 ok WHERE (SELECT COUNT(*) FROM eligible)=? AND (?='' OR EXISTS(SELECT 1 FROM studio_items_v2100 p,json_each(p.body,'$.categories') c WHERE p.owner=? AND p.kind='preference' AND p.id=? AND p.deleted=0 AND c.value=?))),
 writes AS MATERIALIZED (SELECT ? kind,id,'{}' body,expected+1 version,1 deleted FROM eligible UNION ALL SELECT ?,new_id,json_set(oldbody,'$.category',?),1,0 FROM eligible UNION ALL SELECT 'favorite',?||'_'||id,'{}',version+1,1 FROM favorite_rows UNION ALL SELECT 'favorite',?||'_'||new_id,json_object('target',?||'_'||new_id),1,0 FROM favorite_rows)
 INSERT INTO studio_items_v2100(owner,kind,id,body,version,deleted) SELECT ?,kind,id,body,version,deleted FROM writes WHERE EXISTS(SELECT 1 FROM valid)
 ON CONFLICT(owner,kind,id) DO UPDATE SET body=excluded.body,version=excluded.version,deleted=excluded.deleted,updated_at=CURRENT_TIMESTAMP RETURNING kind,id,version,deleted`;
  const result = await db
    .prepare(sql)
    .bind(
      JSON.stringify(requested),
      owner,
      kind,
      owner,
      targetKind,
      owner,
      kind,
      rows.length,
      category,
      owner,
      'categories_' + targetKind,
      category,
      kind,
      targetKind,
      category,
      kind,
      targetKind,
      targetKind,
      owner
    )
    .all();
  const changed = result.results || [];
  if (changed.filter((x) => x.kind === targetKind && !x.deleted).length !== rows.length)
    return bad('分类或条目已被其他设备修改，请刷新后重试。', 409);
  return json({ ok: true, items: requested.map((x) => ({ id: x.id, newId: x.newId })), changed });
}
const PUBLISHED_RECORD = "kind='record' AND deleted=0 AND json_type(body,'$.public')='true'";
const PUBLISHED_RELEASE = "kind='release' AND deleted=0";
const CATALOG_KINDS = "kind IN ('tool','resource')";
const PUBLIC_PREFERENCES = {
  categories_tool: 'categories',
  categories_resource: 'categories',
  categories_record: 'categories',
  order_tool: 'ids',
  order_resource: 'ids',
  home_shortcuts: 'shortcuts',
};
const PUBLIC_PREFERENCE_IDS = Object.keys(PUBLIC_PREFERENCES)
  .map((id) => "'" + id + "'")
  .join(',');
const PUBLIC_FIELDS = ['title', 'url', 'category', 'description', 'cover', 'label', 'license', 'font'];
const PUBLIC_KIND_FIELDS = {
  record: ['date', 'public', 'projectVersion', 'tags', 'gallery', 'visual'],
  release: ['releaseVersion', 'releaseDate', 'changes', 'note'],
};
function publicSnapshot(rows, deferred) {
  const recordCategories = new Set();
  const items = rows.map((r) => {
    const item = { kind: r.kind, id: r.id, version: r.version, deleted: !!r.deleted };
    if (item.deleted) return item;
    const source = deferred ? deferredRow(r, true) : JSON.parse(r.body);
    const fields =
      r.kind === 'preference' ? [PUBLIC_PREFERENCES[r.id]] : [...PUBLIC_FIELDS, ...(PUBLIC_KIND_FIELDS[r.kind] || [])];
    item.data = Object.fromEntries(fields.filter((k) => Object.hasOwn(source, k)).map((k) => [k, source[k]]));
    if (r.kind === 'record') recordCategories.add(item.data.category);
    return item;
  });
  const recordPref = items.find((r) => r.kind === 'preference' && r.id === 'categories_record');
  if (recordPref)
    recordPref.data.categories = (Array.isArray(recordPref.data.categories) ? recordPref.data.categories : []).filter((c) =>
      recordCategories.has(c)
    );
  return items;
}
const RETIRED_PALETTE_SQL = `(kind='palette' OR (kind='preference' AND id IN ('categories_palette','order_palette')) OR (kind='favorite' AND (substr(id,1,8)='palette_' OR COALESCE(substr(CASE WHEN json_valid(body) THEN json_extract(body,'$.target') END,1,8),'')='palette_')))`;
const isRetiredPaletteRow = (r) =>
  r?.kind === 'palette' ||
  (r?.kind === 'preference' && ['categories_palette', 'order_palette'].includes(r.id)) ||
  (r?.kind === 'favorite' && [r.id, r.data?.target].some((v) => typeof v === 'string' && v.startsWith('palette_')));
async function retiredPalettePending(db, owner) {
  return !!(await db
    .prepare(`SELECT 1 AS pending FROM studio_items_v2100 WHERE owner=? AND ${RETIRED_PALETTE_SQL} LIMIT 1`)
    .bind(owner)
    .first());
}
async function purgeRetiredPalette(db, owner) {
  const r = await db.prepare(`DELETE FROM studio_items_v2100 WHERE owner=? AND ${RETIRED_PALETTE_SQL}`).bind(owner).run();
  return Number(r.meta?.changes) || 0;
}
let studioSchemaReady = false;
async function ensureStudioSchema(env) {
  if (studioSchemaReady) return;
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS studio_items_v2100(owner TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, deleted INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(owner,kind,id))'
  ).run();
  studioSchemaReady = true;
}
async function snapshotResponse(request, payload) {
  const body = JSON.stringify(payload);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  const etag = '"' + Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('') + '"';
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ETag: etag,
    Vary: 'Cookie',
  };
  if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers });
  return new Response(body, { headers });
}
// V22.35: rename category metadata and member rows atomically, preserving IDs and full bodies.
async function renameCategories(db, owner, b) {
  const { kind, version, categories, renames } = b;
  const bad = (error, status = 400) => json({ ok: false, error }, status);
  if (
    !['tool', 'resource', 'prompt'].includes(kind) ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !Array.isArray(renames) ||
    !renames.length ||
    renames.length > 60
  )
    return bad('分类修改参数无效');
  const pref = 'categories_' + kind,
    data = clean('preference', { categories }, pref);
  const old = await db
    .prepare("SELECT body,version FROM studio_items_v2100 WHERE owner=? AND kind='preference' AND id=? AND deleted=0")
    .bind(owner, pref)
    .first();
  if (!old || old.version !== version) return bad('分类已被其他设备修改，请刷新后重试。', 409);
  const previous = JSON.parse(old.body).categories || [],
    from = new Set(),
    to = new Set();
  for (const r of renames) {
    if (
      !r ||
      typeof r.from !== 'string' ||
      typeof r.to !== 'string' ||
      !previous.includes(r.from) ||
      !categories.includes(r.to) ||
      r.from === r.to ||
      from.has(r.from) ||
      to.has(r.to) ||
      previous.includes(r.to)
    )
      return bad('分类名称重复或无效');
    from.add(r.from);
    to.add(r.to);
  }
  const seeds =
    kind === 'resource'
      ? Object.entries(RESOURCE_SEEDS).map(([id, x]) => ({ id, category: x.category, visible: !/^font_\d+$/.test(id) }))
      : [];
  // One guarded statement: all member updates and the category preference succeed together or not at all.
  const sql = `WITH guard AS MATERIALIZED (SELECT id,version FROM studio_items_v2100 WHERE owner=? AND kind='preference' AND id=? AND version=? AND deleted=0),
 mapping AS MATERIALIZED (SELECT json_extract(value,'$.from') AS src,json_extract(value,'$.to') AS dst FROM json_each(?)),
 seeds AS MATERIALIZED (SELECT json_extract(value,'$.id') AS id,json_extract(value,'$.category') AS category,json_extract(value,'$.visible') AS visible FROM json_each(?)),
 affected AS MATERIALIZED (SELECT s.id,s.body,s.version,m.dst FROM studio_items_v2100 s LEFT JOIN seeds t ON t.id=s.id JOIN mapping m ON m.src=COALESCE(json_extract(s.body,'$.category'),t.category) WHERE s.owner=? AND s.kind=? AND s.deleted=0
 UNION ALL SELECT t.id,'{}',0,m.dst FROM seeds t JOIN mapping m ON m.src=t.category WHERE t.visible=1 AND NOT EXISTS(SELECT 1 FROM studio_items_v2100 s WHERE s.owner=? AND s.kind=? AND s.id=t.id)),
 writes AS MATERIALIZED (SELECT 'preference' AS kind,id,? AS body,version+1 AS version FROM guard UNION ALL SELECT ?,id,json_set(body,'$.category',dst),version+1 FROM affected WHERE EXISTS(SELECT 1 FROM guard))
 INSERT INTO studio_items_v2100(owner,kind,id,body,version,deleted) SELECT ?,kind,id,body,version,0 FROM writes WHERE 1
 ON CONFLICT(owner,kind,id) DO UPDATE SET body=excluded.body,version=excluded.version
 RETURNING kind,id,version,CASE WHEN kind IN ('tool','resource') AND (json_extract(body,'$.cover') GLOB 'data:image/jpeg;base64,*' OR json_extract(body,'$.cover') GLOB 'data:image/png;base64,*' OR json_extract(body,'$.cover') GLOB 'data:image/webp;base64,*') THEN json_remove(body,'$.cover') ELSE body END AS body,CASE WHEN kind IN ('tool','resource') AND (json_extract(body,'$.cover') GLOB 'data:image/jpeg;base64,*' OR json_extract(body,'$.cover') GLOB 'data:image/png;base64,*' OR json_extract(body,'$.cover') GLOB 'data:image/webp;base64,*') THEN 1 ELSE 0 END AS has_deferred_cover`;
  const result = await db
    .prepare(sql)
    .bind(
      owner,
      pref,
      version,
      JSON.stringify(renames),
      JSON.stringify(seeds),
      owner,
      kind,
      owner,
      kind,
      JSON.stringify(data),
      kind,
      owner
    )
    .all();
  const changed = result.results || [];
  if (!changed.some((r) => r.kind === 'preference' && r.id === pref))
    return bad('分类已被其他设备修改，请刷新后重试。', 409);
  return json({
    ok: true,
    items: changed.map((r) => ({ kind: r.kind, id: r.id, version: r.version, deleted: false, data: deferredRow(r, false) })),
    count: changed.length - 1,
  });
}
export async function onRequest({ request, env }) {
  try {
    const params = new URL(request.url).searchParams,
      coverRead = request.method === 'GET' && params.get('mode') === 'cover',
      catalogRead = request.method === 'GET' && params.get('mode') === 'catalog',
      publicRead =
        catalogRead ||
        (request.method === 'GET' && (params.get('mode') === 'public' || (coverRead && params.get('access') === 'public'))),
      deferred = params.get('covers') === 'deferred';
    let owner;
    if (publicRead) {
      if (!env.DB || !env.NAV_USERNAME) return json({ ok: false, error: 'Server bindings are not configured.' }, 500);
      owner = normalizeUsername(env.NAV_USERNAME);
    } else {
      const auth = await requireAuth(request, env);
      if (auth.error) return auth.error;
      owner = auth.owner;
    }
    await ensureStudioSchema(env);
    const db = typeof env.DB.withSession === 'function' ? env.DB.withSession('first-primary') : env.DB;
    if (coverRead) {
      const kind = params.get('kind'),
        id = params.get('id'),
        version = Number(params.get('v'));
      if (
        !['record', 'resource', 'tool'].includes(kind) ||
        !id ||
        !ID.test(id) ||
        !Number.isSafeInteger(version) ||
        version < 1
      )
        return json({ ok: false, error: '封面不存在' }, 404);
      const row = await db
        .prepare(
          "SELECT json_extract(body,'$.cover') AS cover FROM studio_items_v2100 WHERE owner=? AND kind=? AND id=? AND version=? AND deleted=0" +
            (publicRead ? ` AND (${CATALOG_KINDS} OR (${PUBLISHED_RECORD}))` : '')
        )
        .bind(owner, kind, id, version)
        .first();
      const image = decodeCover(row?.cover);
      if (!image) return json({ ok: false, error: '封面不存在' }, 404);
      return new Response(image.bytes, {
        headers: {
          'Content-Type': image.type,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Resource-Policy': 'same-origin',
        },
      });
    }
    // Strip embedded cover text in SQLite before serializing D1 list results; no schema migration.
    const projection = deferred
      ? `CASE WHEN kind IN ('record','resource','tool') AND (json_extract(body,'$.cover') GLOB 'data:image/jpeg;base64,*' OR json_extract(body,'$.cover') GLOB 'data:image/png;base64,*' OR json_extract(body,'$.cover') GLOB 'data:image/webp;base64,*') THEN json_remove(body,'$.cover') ELSE body END AS body, CASE WHEN kind IN ('record','resource','tool') AND (json_extract(body,'$.cover') GLOB 'data:image/jpeg;base64,*' OR json_extract(body,'$.cover') GLOB 'data:image/png;base64,*' OR json_extract(body,'$.cover') GLOB 'data:image/webp;base64,*') THEN 1 ELSE 0 END AS has_deferred_cover`
      : 'body';
    // The active UI no longer renders the image archive. Keep legacy reads and backup exports intact.
    const viewFilter =
      params.get('view') === 'workspace' ? " AND kind<>'record' AND NOT (kind='preference' AND id='categories_record')" : '';
    if (publicRead) {
      // Catalog tombstones suppress bundled cards. Private records and account preferences stay out of this snapshot.
      const scope = catalogRead
        ? `${CATALOG_KINDS} OR (${PUBLISHED_RECORD}) OR (${PUBLISHED_RELEASE}) OR (kind='preference' AND deleted=0 AND id IN (${PUBLIC_PREFERENCE_IDS}))`
        : `(${PUBLISHED_RECORD}) OR (${PUBLISHED_RELEASE})`;
      const rows =
        (
          await db
            .prepare(
              `SELECT kind,id,${projection},version,deleted FROM studio_items_v2100 WHERE owner=? AND (${scope})${viewFilter} ORDER BY updated_at DESC, kind, id`
            )
            .bind(owner)
            .all()
        ).results || [];
      return snapshotResponse(request, { ok: true, items: publicSnapshot(rows, deferred) });
    }
    if (request.method === 'GET' && params.get('mode') === 'appearance') {
      const row = await db
        .prepare(
          "SELECT version,deleted,body FROM studio_items_v2100 WHERE owner=? AND kind='preference' AND id='nav_appearance'"
        )
        .bind(owner)
        .first();
      return json({
        ok: true,
        item: row ? { version: row.version, deleted: !!row.deleted, data: JSON.parse(row.body) } : null,
      });
    }
    if (request.method === 'GET') {
      const rows =
        (
          await db
            .prepare(
              `SELECT kind,id,${projection},version,deleted FROM studio_items_v2100 WHERE owner=? AND NOT ${RETIRED_PALETTE_SQL}${viewFilter} ORDER BY updated_at DESC, kind, id`
            )
            .bind(owner)
            .all()
        ).results || [];
      return snapshotResponse(request, {
        ok: true,
        username: owner,
        retiredPalettePending: await retiredPalettePending(db, owner),
        items: rows.map((r) => ({
          kind: r.kind,
          id: r.id,
          version: r.version,
          deleted: !!r.deleted,
          ...(!r.deleted ? { data: deferred ? deferredRow(r, publicRead) : JSON.parse(r.body) } : {}),
        })),
      });
    }
    if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405);
    if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid origin' }, 403);
    const b = await readBody(request);
    if (b?.op === 'purge-retired-palette') {
      const removed = await purgeRetiredPalette(db, owner);
      return json({ ok: true, removed, remaining: await retiredPalettePending(db, owner) });
    }
    if (b?.op === 'rename-categories') return await renameCategories(db, owner, b);
    if (b?.op === 'move') return await moveItems(db, owner, b);
    if (b?.op === 'transfer') return await transferItems(db, owner, b);
    if (b?.op === 'seed-releases') return await seedReleases(db, owner);
    const kind = b?.kind,
      id = b?.id,
      expected = b?.version;
    if (isRetiredPaletteRow({ kind, id, data: b?.data })) return json({ ok: false, error: '旧色彩模块已移除' }, 410);
    if (
      !KINDS.has(kind) ||
      (kind === 'preference' &&
        id !== 'home_shortcuts' &&
        id !== 'nav_appearance' &&
        !/^categories_(tool|resource|record|prompt)$/.test(id) &&
        !/^order_(tool|resource|prompt)$/.test(id)) ||
      typeof id !== 'string' ||
      !ID.test(id) ||
      !Number.isInteger(expected) ||
      expected < 0 ||
      !['save', 'delete'].includes(b.op)
    )
      return json({ ok: false, error: 'Invalid parameters' }, 400);
    const deleted = b.op === 'delete' ? 1 : 0;
    let data = deleted ? {} : clean(kind, b.data, id);
    if (kind === 'release' && !deleted) {
      const duplicate = await db
        .prepare(
          "SELECT id FROM studio_items_v2100 WHERE owner=? AND kind='release' AND deleted=0 AND id<>? AND json_extract(body,'$.releaseVersion')=? LIMIT 1"
        )
        .bind(owner, id, data.releaseVersion)
        .first();
      if (duplicate) return json({ ok: false, error: '这个版本号已经存在，请编辑原记录或使用其他版本号。' }, 409);
    }
    if (!deleted && expected > 0 && ['record', 'resource', 'tool'].includes(kind)) {
      const prior = await db
        .prepare('SELECT body FROM studio_items_v2100 WHERE owner=? AND kind=? AND id=? AND version=? AND deleted=0')
        .bind(owner, kind, id, expected)
        .first();
      if (prior) data = { ...JSON.parse(prior.body), ...data };
    }
    const body = JSON.stringify(data);
    let r;
    if (expected === 0) {
      r = await db
        .prepare('INSERT OR IGNORE INTO studio_items_v2100(owner,kind,id,body,version,deleted) VALUES(?,?,?,?,1,?)')
        .bind(owner, kind, id, body, deleted)
        .run();
    } else {
      r = await db
        .prepare(
          'UPDATE studio_items_v2100 SET body=?,version=version+1,deleted=?,updated_at=CURRENT_TIMESTAMP WHERE owner=? AND kind=? AND id=? AND version=?'
        )
        .bind(body, deleted, owner, kind, id, expected)
        .run();
    }
    if (Number(r.meta?.changes) !== 1) return json({ ok: false, error: '其他设备已修改该条目，请刷新后重试。' }, 409);
    if (kind === 'release') await trimReleaseHistory(db, owner);
    return json({ ok: true, item: { kind, id, version: expected + 1, deleted: !!deleted, data } });
  } catch (e) {
    return json({ ok: false, error: e.status ? e.message : '创意工作台数据服务暂不可用' }, e.status || 500);
  }
}

export { decodeCover, cleanPrompt, isRetiredPaletteRow, retiredPalettePending };
