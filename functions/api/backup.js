// V21.32 — authenticated, bounded, separately transactional backup sections.
import { json, requireAuth, sameOrigin } from '../_shared/auth.js';
import { init as initWallpaper, validImageV1968 } from './wallpapers.js';
import { decodeCover, cleanPrompt, isRetiredPaletteRow, retiredPalettePending, releaseTrimStatement } from './studio.js';
const ID = /^[a-zA-Z0-9_-]{1,100}$/,
  KINDS = new Set(['tool', 'resource', 'record', 'release', 'preference', 'favorite', 'prompt']);
const enc = new TextEncoder(),
  MAX = 32 * 1024 * 1024;
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const bytesOf = (v) => enc.encode(JSON.stringify(v)).length;
const b64 = (b) => {
  let s = '';
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return btoa(s);
};
const un64 = (s) => {
  if (typeof s !== 'string' || s.length > 2533340 || s.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s))
    fail('壁纸 Base64 无效');
  try {
    return Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
  } catch {
    fail('壁纸 Base64 无效');
  }
};
const hash = async (b) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), (x) => x.toString(16).padStart(2, '0')).join('');
async function read(req) {
  const reader = req.body?.getReader();
  if (!reader) fail('缺少备份内容');
  let n = 0;
  const parts = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > MAX) {
        await reader.cancel();
        fail('单模块备份超过32 MiB安全上限', 413);
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(await new Blob(parts).text());
  } catch {
    fail('备份 JSON 无效');
  }
}
async function studioInit(db) {
  await db
    .prepare(
      'CREATE TABLE IF NOT EXISTS studio_items_v2100(owner TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,body TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,deleted INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(owner,kind,id))'
    )
    .run();
}
async function guardInit(db) {
  await db
    .prepare(
      'CREATE TABLE IF NOT EXISTS restore_guard_v2132(scope TEXT PRIMARY KEY, matched INTEGER NOT NULL CONSTRAINT restore_guard_v2132_match CHECK(matched=1))'
    )
    .run();
}
async function studioSnapshot(db, owner) {
  const rows =
    (
      await db
        .prepare('SELECT kind,id,body,version,deleted FROM studio_items_v2100 WHERE owner=? ORDER BY kind,id')
        .bind(owner)
        .all()
    ).results || [];
  return {
    rows: rows.map((r) => ({ kind: r.kind, id: r.id, version: r.version, deleted: r.deleted, data: JSON.parse(r.body) })),
  };
}
const studioManifest = (s) => s.rows.map(({ kind, id, version, deleted }) => ({ kind, id, version, deleted }));
function validateStudio(s) {
  if (!s || !Array.isArray(s.rows) || s.rows.length > 5000 || bytesOf(s) > MAX) fail('工作台备份格式或大小无效');
  if (s.rows.filter((r) => r?.kind === 'release').length > 100) fail('版本记录超过100条安全上限');
  const seen = new Set();
  for (const r of s.rows) {
    if (isRetiredPaletteRow(r)) fail('旧备份包含已移除的色彩数据，请先移除这些条目再恢复。');
    if (
      !r ||
      !KINDS.has(r.kind) ||
      typeof r.id !== 'string' ||
      !ID.test(r.id) ||
      !Number.isSafeInteger(r.version) ||
      r.version < 1 ||
      r.version >= Number.MAX_SAFE_INTEGER - 2 ||
      ![0, 1].includes(r.deleted) ||
      !r.data ||
      typeof r.data !== 'object' ||
      Array.isArray(r.data) ||
      bytesOf(r.data) > 1800000
    )
      fail('工作台条目无效');
    const k = r.kind + ':' + r.id;
    if (seen.has(k)) fail('备份存在重复条目');
    seen.add(k);
    if (
      r.kind === 'preference' &&
      ![
        'home_shortcuts',
        'nav_appearance',
        'categories_tool',
        'categories_resource',
        'categories_record',
        'categories_prompt',
        'order_tool',
        'order_resource',
        'order_prompt',
      ].includes(r.id)
    )
      fail('未知偏好条目');
    const d = r.data;
    if (r.kind === 'prompt') {
      if (r.deleted) {
        if (Object.keys(d).length) fail('已删除提示词不能包含内容');
      } else cleanPrompt(d);
    }
    if (r.kind === 'release' && !r.deleted) {
      if (
        Object.keys(d).some((k) => !['releaseVersion', 'releaseDate', 'changes', 'note'].includes(k)) ||
        typeof d.releaseVersion !== 'string' ||
        !/^V\d{1,3}\.\d{1,3}$/.test(d.releaseVersion) ||
        typeof d.releaseDate !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(d.releaseDate) ||
        typeof d.changes !== 'string' ||
        !d.changes.trim() ||
        d.changes.length > 2000 ||
        typeof (d.note ?? '') !== 'string' ||
        String(d.note ?? '').length > 200
      )
        fail('版本记录格式无效');
    }
    if (
      d.colors !== undefined &&
      (!Array.isArray(d.colors) ||
        d.colors.length > 50 ||
        d.colors.some((c) => typeof c !== 'string' || !/^#[0-9a-f]{6}$/i.test(c)))
    )
      fail('色卡颜色无效');
    if (
      d.stops !== undefined &&
      (!Array.isArray(d.stops) || d.stops.some((x) => typeof x !== 'number' || !Number.isFinite(x) || x < 0 || x > 100))
    )
      fail('渐变位置无效');
    if (d.tags !== undefined && (!Array.isArray(d.tags) || d.tags.some((x) => typeof x !== 'string'))) fail('记录标签无效');
    if (d.gallery !== undefined && (!Array.isArray(d.gallery) || d.gallery.some((x) => typeof x !== 'string')))
      fail('记录图片列表无效');
    if (!r.deleted && r.kind === 'preference') {
      if (r.id === 'nav_appearance' && !['auto', 'light', 'dark', 'liquid', 'neon', 'frosted'].includes(d.choice))
        fail('主题偏好无效');
      if (
        r.id.startsWith('categories_') &&
        (!Array.isArray(d.categories) ||
          d.categories.length > 60 ||
          d.categories.some((x) => typeof x !== 'string' || !x.trim() || x.length > 40 || x === '全部') ||
          new Set(d.categories).size !== d.categories.length)
      )
        fail('分类偏好无效');
      if (
        /^order_(tool|resource|prompt)$/.test(r.id) &&
        (!Array.isArray(d.ids) ||
          d.ids.length > 1000 ||
          d.ids.some((x) => typeof x !== 'string' || !ID.test(x)) ||
          new Set(d.ids).size !== d.ids.length)
      )
        fail('排序偏好无效');
      if (r.id === 'home_shortcuts' && (!Array.isArray(d.shortcuts) || d.shortcuts.some((x) => typeof x !== 'string')))
        fail('快捷入口无效');
    }
    if (r.data.url && typeof r.data.url !== 'string') fail('网址无效');
    if (r.data.url && !/^https?:\/\/|^\/(?!\/)/i.test(r.data.url)) fail('网址协议无效');
    if (r.data.cover && typeof r.data.cover !== 'string') fail('封面格式无效');
    if (typeof r.data.cover === 'string' && r.data.cover.startsWith('data:') && !decodeCover(r.data.cover))
      fail('封面编码无效');
    if (Array.isArray(d.gallery) && d.gallery.some((x) => x.startsWith('data:') && !decodeCover(x)))
      fail('记录图片编码无效');
  }
}
function chunks(rows) {
  const out = [];
  let batch = [],
    size = 2;
  for (const r of rows) {
    const n = bytesOf(r) + 1;
    if (n > 1800000) fail('单条备份超过安全限制', 413);
    if (size + n > 1800000) {
      out.push(batch);
      batch = [];
      size = 2;
    }
    batch.push(r);
    size += n;
  }
  if (batch.length) out.push(batch);
  if (out.length > 25) fail('备份过大，无法安全事务恢复', 413);
  return out;
}
function guard(db, scope, sql, args) {
  return db
    .prepare(
      `INSERT INTO restore_guard_v2132(scope,matched) SELECT ?,CASE WHEN (${sql}) THEN 1 ELSE 0 END ON CONFLICT(scope) DO UPDATE SET matched=excluded.matched`
    )
    .bind(scope, ...args);
}
async function studioRestore(db, owner, b) {
  validateStudio(b.snapshot);
  if (!Array.isArray(b.expected) || b.expected.length > 5000) fail('缺少当前版本清单');
  const current = await studioSnapshot(db, owner);
  if (JSON.stringify(studioManifest(current)) !== JSON.stringify(b.expected))
    fail('工作台已被其他设备修改，重新备份后重试', 409);
  const groups = chunks(b.snapshot.rows);
  if (b.validateOnly) return { count: b.snapshot.rows.length };
  await guardInit(db);
  const manifest = JSON.stringify(b.expected),
    scope = 'studio:' + owner;
  const stmts = [
    guard(
      db,
      scope,
      `(SELECT COUNT(*) FROM studio_items_v2100 WHERE owner=?)=json_array_length(?) AND NOT EXISTS(SELECT 1 FROM json_each(?) e LEFT JOIN studio_items_v2100 s ON s.owner=? AND s.kind=json_extract(e.value,'$.kind') AND s.id=json_extract(e.value,'$.id') WHERE s.id IS NULL OR s.version<>json_extract(e.value,'$.version') OR s.deleted<>json_extract(e.value,'$.deleted'))`,
      [owner, manifest, manifest, owner]
    ),
    db
      .prepare(
        "UPDATE studio_items_v2100 SET deleted=1,body='{}',version=version+1,updated_at=CURRENT_TIMESTAMP WHERE owner=?"
      )
      .bind(owner),
  ];
  for (const group of groups)
    stmts.push(
      db
        .prepare(
          `INSERT INTO studio_items_v2100(owner,kind,id,body,version,deleted) SELECT ?,json_extract(value,'$.kind'),json_extract(value,'$.id'),json_extract(value,'$.data'),json_extract(value,'$.version')+1,json_extract(value,'$.deleted') FROM json_each(?) WHERE 1 ON CONFLICT(owner,kind,id) DO UPDATE SET body=excluded.body,deleted=excluded.deleted,version=MAX(studio_items_v2100.version,excluded.version)+1,updated_at=CURRENT_TIMESTAMP`
        )
        .bind(owner, JSON.stringify(group))
    );
  stmts.push(releaseTrimStatement(db, owner), db.prepare('DELETE FROM restore_guard_v2132 WHERE scope=?').bind(scope));
  await db.batch(stmts);
  return { count: b.snapshot.rows.length };
}
async function wallSnapshot(db) {
  const r = await db.batch([
    db.prepare('SELECT id,name,mime,size_bytes,data,sha256,created_at FROM wallpaper_items ORDER BY id'),
    db.prepare("SELECT value,updated_at FROM wallpaper_state WHERE name='active'"),
  ]);
  const rows = [];
  for (const x of r[0].results || []) {
    const raw = new Uint8Array(x.data);
    if (raw.length !== x.size_bytes || (await hash(raw)) !== x.sha256) fail('壁纸数据校验失败', 500);
    rows.push({
      id: x.id,
      name: x.name,
      mime: x.mime,
      size: x.size_bytes,
      sha256: x.sha256,
      createdAt: x.created_at,
      data: b64(raw),
    });
  }
  const state = r[1].results?.[0];
  return { rows, active: state?.value || 'default', version: state?.updated_at || '' };
}
const wallManifest = (s) => ({
  rows: s.rows.map(({ id, sha256 }) => ({ id, sha256 })),
  active: s.active,
  version: s.version,
});
async function wallRestore(db, b) {
  const s = b.snapshot;
  if (!s || !Array.isArray(s.rows) || s.rows.length > 10 || !b.expected || !Array.isArray(b.expected.rows))
    fail('壁纸备份格式无效');
  const seen = new Set(),
    hashes = new Set(),
    rows = [];
  for (const r of s.rows) {
    if (
      !r ||
      typeof r.id !== 'string' ||
      !/^[0-9a-f-]{36}$/.test(r.id) ||
      seen.has(r.id) ||
      typeof r.name !== 'string' ||
      !r.name ||
      r.name.length > 90 ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(r.mime) ||
      !Number.isInteger(r.size) ||
      r.size < 1 ||
      r.size > 1900000 ||
      !/^[a-f0-9]{64}$/.test(r.sha256) ||
      hashes.has(r.sha256)
    )
      fail('壁纸条目无效');
    const bytes = un64(r.data);
    if (bytes.length !== r.size || (await hash(bytes)) !== r.sha256 || !(await validImageV1968(bytes, r.mime)))
      fail('壁纸原图校验失败');
    seen.add(r.id);
    hashes.add(r.sha256);
    rows.push({ ...r, bytes });
  }
  if (s.active !== 'default' && !seen.has(s.active)) fail('当前壁纸不存在于备份');
  const current = await wallSnapshot(db);
  if (JSON.stringify(wallManifest(current)) !== JSON.stringify(b.expected)) fail('壁纸库已变化，重新备份后重试', 409);
  if (b.validateOnly) return { count: rows.length };
  await guardInit(db);
  const m = JSON.stringify(b.expected.rows),
    scope = 'wallpaper';
  const stmts = [
    guard(
      db,
      scope,
      `(SELECT COUNT(*) FROM wallpaper_items)=json_array_length(?) AND NOT EXISTS(SELECT 1 FROM json_each(?) e LEFT JOIN wallpaper_items w ON w.id=json_extract(e.value,'$.id') WHERE w.id IS NULL OR w.sha256<>json_extract(e.value,'$.sha256')) AND COALESCE((SELECT value FROM wallpaper_state WHERE name='active'),'default')=? AND COALESCE((SELECT updated_at FROM wallpaper_state WHERE name='active'),'')=?`,
      [m, m, b.expected.active, b.expected.version]
    ),
    db.prepare('DELETE FROM wallpaper_items'),
  ];
  for (const r of rows)
    stmts.push(
      db
        .prepare('INSERT INTO wallpaper_items(id,name,mime,size_bytes,data,sha256,created_at) VALUES(?,?,?,?,?,?,?)')
        .bind(
          r.id,
          r.name,
          r.mime,
          r.size,
          r.bytes,
          r.sha256,
          typeof r.createdAt === 'string' ? r.createdAt.slice(0, 40) : new Date().toISOString()
        )
    );
  stmts.push(
    db
      .prepare(
        "INSERT INTO wallpaper_state(name,value,updated_at) VALUES('active',?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value,updated_at=CAST(MAX(CAST(wallpaper_state.updated_at AS INTEGER)+1,CAST(excluded.updated_at AS INTEGER)) AS TEXT)"
      )
      .bind(s.active, String(Date.now())),
    db.prepare('DELETE FROM restore_guard_v2132 WHERE scope=?').bind(scope)
  );
  await db.batch(stmts);
  return { count: rows.length };
}
export async function onRequest({ request, env }) {
  try {
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    const section = new URL(request.url).searchParams.get('section');
    if (!['studio', 'wallpaper'].includes(section)) fail('未知备份模块');
    if (!['GET', 'POST'].includes(request.method)) fail('Method not allowed', 405);
    if (request.method === 'POST' && !sameOrigin(request)) fail('请求来源不匹配', 403);
    const raw = section === 'studio' ? env.DB : env.WALLPAPER_DB;
    if (!raw) fail('缺少壁纸数据库绑定', 503);
    if (section === 'studio') await studioInit(raw);
    else await initWallpaper(env);
    const db = raw.withSession ? raw.withSession('first-primary') : raw;
    if (section === 'studio' && (await retiredPalettePending(db, auth.owner)))
      fail('请先进入创意工作台完成旧色彩数据清理，再进行备份或恢复。', 409);
    if (request.method === 'GET') {
      const snapshot = section === 'studio' ? await studioSnapshot(db, auth.owner) : await wallSnapshot(db);
      if (bytesOf(snapshot) > MAX) fail('备份超过单模块安全上限', 413);
      return json({
        ok: true,
        snapshot,
        manifest: section === 'studio' ? studioManifest(snapshot) : wallManifest(snapshot),
      });
    }
    const b = await read(request);
    if (!b || typeof b.validateOnly !== 'boolean') fail('缺少恢复操作标记');
    return json({ ok: true, ...(await (section === 'studio' ? studioRestore(db, auth.owner, b) : wallRestore(db, b))) });
  } catch (e) {
    const conflict = String(e.message).includes('restore_guard_v2132_match');
    return json(
      {
        ok: false,
        error: conflict
          ? '数据已变化，事务未提交，请重新备份。'
          : e.status
            ? e.message
            : '备份服务失败，当前模块未确认提交，请重新读取检查。',
      },
      conflict ? 409 : e.status || 500
    );
  }
}
