let BUILTIN_SITES = [],
  CATEGORIES = [];

/* Stable storage + migration from previous versions */

const STORE = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  },
};
function parseStored(key, fallback) {
  const raw = STORE.get(key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}
function validHttpUrl(value) {
  try {
    const u = new URL(String(value || '').trim());
    return /^https?:$/.test(u.protocol) ? u : null;
  } catch {
    return null;
  }
}
function validIconValue(value) {
  const v = String(value || '').trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v.length <= 4096 ? v : '';
  if (/^\/api\//i.test(v)) return v.length <= 4096 ? v : '';
  if (/^data:image\/(?:png|jpe?g|webp|gif|x-icon|vnd\.microsoft\.icon);base64,/i.test(v)) return v.length <= 700000 ? v : '';
  return '';
}
function canonicalUrl(value) {
  const u = validHttpUrl(value);
  if (!u) return '';
  u.hash = '';
  if (u.pathname !== '/') u.pathname = u.pathname.replace(/\/+$/, '');
  return u.href;
}

const KEYS = {
  theme: 'fxnav_theme',
  favorites: 'fxnav_favorites',
  recents: 'fxnav_recents',
  custom: 'fxnav_custom',
  categoryOverrides: 'fxnav_category_overrides',
  iconOverrides: 'fxnav_icon_overrides',
  hiddenSites: 'fxnav_hidden_sites',
  siteEdits: 'fxnav_site_edits',
  customCategories: 'fxnav_custom_categories',
  categoryOrder: 'fxnav_category_order',
  categoryIconOverrides: 'fxnav_category_icon_overrides',
  siteOrder: 'fxnav_site_order',
};
const LEGACY = {
  theme: ['feitianxiaoxiang_theme_v5', 'dumbo_theme_v4', 'dumbo_theme_v3', 'dumbo_theme_v2', 'dumbo_theme'],
  favorites: ['feitianxiaoxiang_favorites_v5', 'dumbo_favorites'],
  recents: ['feitianxiaoxiang_recents_v5', 'dumbo_recents'],
  custom: ['feitianxiaoxiang_custom_v5', 'dumbo_custom'],
  categoryOverrides: [],
  iconOverrides: [],
  hiddenSites: [],
  siteEdits: [],
  customCategories: [],
  categoryOrder: [],
  categoryIconOverrides: [],
  siteOrder: [],
};
function migrateOne(key, legacy = []) {
  if (STORE.get(key) !== null) return;
  for (const old of legacy) {
    const v = STORE.get(old);
    if (v !== null) {
      STORE.set(key, v);
      break;
    }
  }
}
Object.keys(KEYS).forEach((k) => migrateOne(KEYS[k], LEGACY[k]));

const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
function storedList(key) {
  const value = parseStored(key, null);
  return Array.isArray(value) ? value : [];
}
function storedMap(key) {
  const value = parseStored(key, null);
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
const CAT_TITLE_KEY = 'fxnav_category_title_overrides_v18';
const DUP_IGNORE_KEY = 'fxnav_duplicate_ignore_v181';
const state = {
  categoryTitleOverrides: storedMap(CAT_TITLE_KEY),
  duplicateIgnoreKeys: new Set(storedList(DUP_IGNORE_KEY)),
  filter: 'all',
  query: '',
  pendingIconData: '',
  favorites: new Set(storedList(KEYS.favorites)),
  recents: storedList(KEYS.recents),
  custom: storedList(KEYS.custom),
  categoryOverrides: storedMap(KEYS.categoryOverrides),
  iconOverrides: storedMap(KEYS.iconOverrides),
  hiddenSites: new Set(storedList(KEYS.hiddenSites)),
  siteEdits: storedMap(KEYS.siteEdits),
  customCategories: storedList(KEYS.customCategories),
  categoryOrder: storedList(KEYS.categoryOrder),
  categoryIconOverrides: storedMap(KEYS.categoryIconOverrides),
  siteOrder: storedMap(KEYS.siteOrder),
  sortMode: false,
};

function storageBytes() {
  let chars = 0;
  Object.values(KEYS).forEach((k) => {
    const v = STORE.get(k);
    if (v) chars += v.length;
  });
  return chars * 2;
}
function updateStorageUsage() {
  const el = $('#storageUsage');
  if (!el) return;
  const bytes = storageBytes();
  const kb = bytes / 1024;
  el.className = kb > 3500 ? 'storage-danger' : kb > 2200 ? 'storage-warn' : 'storage-ok';
  el.textContent = `本地配置占用约 ${kb < 1024 ? kb.toFixed(0) + ' KB' : (kb / 1024).toFixed(2) + ' MB'}。图标上传过多时建议定期导出备份。`;
}

function safeDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}
function hashCode(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = str.charCodeAt(i) + ((h << 5) - h);
  return Math.abs(h);
}
function gradientFor(str) {
  const p = [
    ['#7084ff', '#9b5cf5'],
    ['#06b6d4', '#3b82f6'],
    ['#14b8a6', '#22c55e'],
    ['#f97316', '#ef4444'],
    ['#ec4899', '#8b5cf6'],
    ['#22c55e', '#15803d'],
    ['#eab308', '#f97316'],
    ['#0ea5e9', '#6366f1'],
  ];
  return p[hashCode(str) % p.length];
}
function iconSources(site) {
  const out = [];
  const seen = new Set();
  const add = (url, opts = {}) => {
    const clean = validIconValue(url);
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push({
      url: clean,
      minSize: Number(opts.minSize || 0),
      kind: String(opts.kind || 'auto'),
    });
  };

  const d = site.domain || safeDomain(site.url);
  if (!d) return out;

  // V15.6：外网高清图标优先。
  // 开 VPN 时优先拿更清晰的第三方图标；失败后继续尝试网站自身图标。
  add('https://www.google.com/s2/favicons?sz=256&domain_url=' + encodeURIComponent(site.url), {
    minSize: 64,
    kind: 'google-256',
  });
  add('https://icon.horse/icon/' + encodeURIComponent(d), { minSize: 48, kind: 'icon-horse' });
  add('https://icons.duckduckgo.com/ip3/' + encodeURIComponent(d) + '.ico', { minSize: 32, kind: 'duckduckgo' });

  try {
    const u = new URL(site.url);
    add(u.origin + '/apple-touch-icon.png', { minSize: 64, kind: 'apple-touch' });
    add(u.origin + '/apple-touch-icon-precomposed.png', { minSize: 64, kind: 'apple-touch' });
    add(u.origin + '/android-chrome-512x512.png', { minSize: 128, kind: 'android-512' });
    add(u.origin + '/android-chrome-192x192.png', { minSize: 96, kind: 'android-192' });
    add(u.origin + '/favicon-196x196.png', { minSize: 96, kind: 'favicon-196' });
    add(u.origin + '/favicon-128.png', { minSize: 64, kind: 'favicon-128' });
    add(u.origin + '/favicon.png', { minSize: 48, kind: 'favicon-png' });
    add(u.origin + '/favicon.ico', { minSize: 32, kind: 'favicon-ico' });
  } catch {}

  return out;
}

let __iconUpgradeObserver = null;
function getIconUpgradeObserver() {
  if (__iconUpgradeObserver) return __iconUpgradeObserver;
  if (!('IntersectionObserver' in window)) return null;

  __iconUpgradeObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const wrap = entry.target;
        if (!wrap.isConnected) {
          __iconUpgradeObserver.unobserve(wrap);
          continue;
        }
        if (!entry.isIntersecting) continue;
        __iconUpgradeObserver.unobserve(wrap);
        const run = wrap.__startIconUpgrade;
        if (typeof run === 'function') run();
      }
    },
    { rootMargin: '110px 0px' }
  );
  return __iconUpgradeObserver;
}

function createSiteIcon(site, className = 'site-icon') {
  const wrap = document.createElement('div');
  wrap.className = className;

  const fb = document.createElement('span');
  fb.className = 'site-fallback';

  const rawName = (site.name || site.domain || '?').trim();
  const d = (site.domain || safeDomain(site.url) || '').replace(/^www\./, '');
  const asciiInitial = (rawName.match(/[A-Za-z0-9]/) || [])[0];
  const label = (asciiInitial || rawName.charAt(0) || d.charAt(0) || '?').toUpperCase();

  const colors = gradientFor((d || '') + (rawName || ''));
  fb.textContent = label;
  fb.style.background = `linear-gradient(135deg,${colors[0]},${colors[1]})`;
  wrap.append(fb);

  wrap.classList.add('fallback-mode');
  wrap.dataset.iconQuality = 'vector';

  const override = validIconValue(state.iconOverrides?.[site.id]);
  const own = validIconValue(site.icon);
  const urlIcon = validIconValue(site.iconUrl);
  const id = String(site.id || '');
  const builtIn = id.startsWith('v15_');

  const img = document.createElement('img');
  img.alt = '';
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';
  img.loading = 'lazy';

  const showVector = () => {
    img.remove();
    fb.classList.remove('is-hidden');
    wrap.classList.remove('favicon-mode', 'icon-upgrading');
    wrap.classList.add('fallback-mode', 'is-lowres-rejected');
    wrap.dataset.iconQuality = 'vector';
    wrap.removeAttribute('data-icon-source');
  };

  const setImage = (url, quality = 'hd', minSize = 0, timeout = 2800) => {
    return new Promise((resolve) => {
      const probe = new Image();
      probe.decoding = 'async';
      probe.referrerPolicy = 'no-referrer';

      let settled = false;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        probe.onload = probe.onerror = null;
        resolve(v);
      };
      const timer = setTimeout(() => finish(false), timeout);

      probe.onload = () => {
        const natural = Math.max(probe.naturalWidth || 0, probe.naturalHeight || 0);
        if (quality !== 'custom' && minSize && natural < minSize) {
          finish(false);
          return;
        }

        img.onload = () => {
          fb.classList.add('is-hidden');
          wrap.classList.remove('fallback-mode', 'is-lowres-rejected', 'icon-upgrading');
          wrap.classList.add('favicon-mode');
          wrap.dataset.iconQuality = quality;
          finish(true);
        };
        img.onerror = () => finish(false);

        if (!img.isConnected) wrap.append(img);
        img.src = url;
      };

      probe.onerror = () => finish(false);
      probe.src = url;
    });
  };

  // 用户自己上传/指定的图标始终最高优先级。
  // V17 的同源图标代理不再一次性请求全部 191 个图标：进入视口附近后才加载，
  // 并且不再额外创建 probe Image 做二次解码，显著降低首屏和滚动抖动。
  const fixedIcon = override || urlIcon || (!builtIn ? own : '');
  if (fixedIcon) {
    const isV17Proxy = String(fixedIcon).startsWith('/api/data?mode=icon');
    const loadFixed = () => {
      if (isV17Proxy) {
        if (img.isConnected) return;
        img.loading = 'eager';
        img.fetchPriority = 'low';
        img.onload = () => {
          fb.classList.add('is-hidden');
          wrap.classList.remove('fallback-mode', 'is-lowres-rejected', 'icon-upgrading');
          wrap.classList.add('favicon-mode');
          wrap.dataset.iconQuality = site._customIcon ? 'custom' : 'cached-hd';
        };
        let customRetry = 0;
        const customRetryDelays = [700, 1400, 2800, 5600, 11200, 20000];
        img.onerror = () => {
          if (site._customIcon && customRetry < customRetryDelays.length && img.isConnected) {
            const delay = customRetryDelays[customRetry++];
            const separator = fixedIcon.includes('?') ? '&' : '?';
            setTimeout(() => {
              if (img.isConnected) img.src = fixedIcon + separator + 'retry=' + Date.now();
            }, delay);
            return;
          }
          showVector();
        };
        wrap.classList.add('icon-upgrading');
        wrap.append(img);
        img.src = fixedIcon;
      } else {
        setImage(fixedIcon, 'custom', 0, 2200).then((ok) => {
          if (!ok) showVector();
        });
      }
    };
    if (isV17Proxy) {
      wrap.__startIconUpgrade = loadFixed;
      const observer = getIconUpgradeObserver();
      if (observer) observer.observe(wrap);
      else setTimeout(loadFixed, 40);
    } else loadFixed();
    return wrap;
  }

  if (!navigator.onLine && !own) return wrap;
  let started = false;

  const startUpgrade = async () => {
    if (started || !wrap.isConnected) return;
    started = true;
    // 冷启动让同源缓存图标先到达，弱网时仍保留直接获取图标的降级路径。
    if (builtIn && !own && !V17.ready) {
      await new Promise((resolve) => setTimeout(resolve, 650));
      if (!wrap.isConnected || !navigator.onLine) return;
    }
    wrap.classList.add('icon-upgrading');

    // 1) 外网高清图标优先
    for (const current of iconSources(site)) {
      if (!wrap.isConnected) return;
      const ok = await setImage(current.url, 'hd', current.minSize || 32, 2600);
      if (ok) {
        wrap.dataset.iconSource = current.kind || 'auto';
        wrap.classList.remove('icon-upgrading');
        return;
      }
    }

    // 2) 全部外网/站点高清源失败后，使用收藏夹自带图标
    //    只要能显示就保底，避免不开 VPN 时出现空白。
    if (own) {
      const ok = await setImage(own, 'local', 0, 1200);
      if (ok) {
        wrap.dataset.iconSource = 'embedded-bookmark';
        wrap.classList.remove('icon-upgrading');
        return;
      }
    }

    // 3) 最后使用永远清晰的矢量字母
    wrap.classList.remove('icon-upgrading');
    showVector();
  };

  wrap.__startIconUpgrade = startUpgrade;
  const observer = getIconUpgradeObserver();
  if (observer) observer.observe(wrap);
  else setTimeout(startUpgrade, 60);

  return wrap;
}
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(window.__toast);
  window.__toast = setTimeout(() => el.classList.remove('show'), 1800);
}

/* V18.7 · shared context-menu helpers */
function createContextHeadIconV187(site) {
  const frame = document.createElement('div');
  frame.className = 'context-head-icon';
  const source = createSiteIcon(site, 'context-head-source');
  source.removeAttribute('title');
  source.querySelector('.longpress-ring')?.remove();
  frame.append(source);
  requestAnimationFrame(() => source.__startIconUpgrade?.());
  return frame;
}

function recordRecent(id) {
  const previous = [...state.recents];
  state.recents = [id, ...state.recents.filter((x) => x !== id)].slice(0, 30);
  try {
    const key = 'fxnav_usage_stats_v157';
    const stats = parseStored(key, {});
    const now = Date.now(),
      prev = stats[id] || { count: 0, last: 0 };
    stats[id] = { count: Math.min(99999, (Number(prev.count) || 0) + 1), last: now };
    STORE.set(key, JSON.stringify(stats));
  } catch {}
  const guest = typeof AUTH_V161 !== 'undefined' && !AUTH_V161?.authenticated;
  const recentKey = guest ? 'fxnav_guest_recents_v178' : KEYS.recents;
  if (!STORE.set(recentKey, JSON.stringify(state.recents))) {
    state.recents = previous;
    toast('最近访问记录未保存');
  } else if (!guest && window.__fxCloudSchedulePush) {
    setTimeout(() => window.__fxCloudSchedulePush?.(), 0);
  }
  requestAnimationFrame(updateCounts);
}
function toggleFavorite(id) {
  const wasFavorite = state.favorites.has(id);
  wasFavorite ? state.favorites.delete(id) : state.favorites.add(id);
  const guest = typeof AUTH_V161 !== 'undefined' && !AUTH_V161?.authenticated;
  const favoritesKey = guest ? 'fxnav_guest_favorites_v178' : KEYS.favorites;
  if (!STORE.set(favoritesKey, JSON.stringify([...state.favorites]))) {
    wasFavorite ? state.favorites.add(id) : state.favorites.delete(id);
    toast('收藏状态未保存');
    return;
  }
  if (!guest && window.__fxCloudSchedulePush) setTimeout(() => window.__fxCloudSchedulePush?.(), 0);
  if (state.filter === 'favorite') render();
  else {
    document.querySelectorAll(`.card[data-site-id="${CSS.escape(id)}"] .star`).forEach((star) => {
      const on = state.favorites.has(id);
      star.classList.toggle('on', on);
      star.textContent = on ? '★' : '☆';
      star.title = on ? '取消收藏' : '收藏';
      star.setAttribute('aria-label', star.title);
    });
    updateCounts();
  }
}
// 所有导航卡片共用事件。卡片移出页面后，WeakMap 不保留它或对应的网站。
const cardSites = new WeakMap();
function bindCardActions(container) {
  let press = null,
    suppressUntil = 0;
  const siteAt = (target) => cardSites.get(target.closest('.card'));
  function cancelPress(e) {
    if (!press || (e && e.pointerId !== press.pointer)) return;
    clearTimeout(press.timer);
    press.icon.classList.remove('longpressing');
    press = null;
  }
  container.addEventListener('click', (e) => {
    const control = e.target.closest('.card-link,.star,.card-more');
    if (!control) return;
    const site = siteAt(control);
    if (!site) return;
    if (control.classList.contains('card-link')) {
      if (Date.now() < suppressUntil) {
        e.preventDefault();
        return;
      }
      recordRecent(site.id);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (control.classList.contains('star')) return toggleFavorite(site.id);
    const r = control.getBoundingClientRect();
    openCategoryContext({ clientX: r.right - 6, clientY: r.bottom + 4 }, site);
  });
  container.addEventListener('contextmenu', (e) => {
    const icon = e.target.closest('.site-icon'),
      site = icon && siteAt(icon);
    if (!site) return;
    e.preventDefault();
    e.stopPropagation();
    cancelPress();
    if (e.pointerType === 'touch') suppressUntil = Date.now() + 700;
    openCategoryContext(e, site);
  });
  container.addEventListener('keydown', (e) => {
    if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return;
    const icon = e.target.closest('.card-link')?.querySelector('.site-icon'),
      site = icon && siteAt(icon);
    if (!site) return;
    e.preventDefault();
    const r = icon.getBoundingClientRect();
    openCategoryContext({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }, site);
  });
  container.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'touch') return;
      cancelPress();
      const icon = e.target.closest('.site-icon'),
        site = icon && siteAt(icon);
      if (!site || !e.isPrimary) return;
      const x = e.clientX,
        y = e.clientY;
      icon.classList.add('longpressing');
      const timer = setTimeout(() => {
        cancelPress();
        if (!icon.isConnected) return;
        suppressUntil = Date.now() + 700;
        openCategoryContext({ clientX: x, clientY: y }, site);
        navigator.vibrate?.(12);
      }, 520);
      press = { icon, x, y, pointer: e.pointerId, timer };
    },
    { passive: true }
  );
  container.addEventListener(
    'pointermove',
    (e) => {
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancelPress(e);
    },
    { passive: true }
  );
  for (const event of ['pointerup', 'pointercancel', 'pointerleave'])
    container.addEventListener(event, cancelPress, { passive: true });
}
bindCardActions(document.getElementById('content'));

function createCard(site) {
  const card = document.createElement('div');
  card.className = 'card glass';

  const link = document.createElement('a');
  link.className = 'card-link';
  link.href = site.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.referrerPolicy = 'no-referrer';
  link.title = site.fullTitle || site.name;
  cardSites.set(card, site);

  const siteIcon = createSiteIcon(site);
  siteIcon.title = '右键 / 长按：管理网站';
  const ring = document.createElement('span');
  ring.className = 'longpress-ring';
  siteIcon.append(ring);

  const copy = document.createElement('div');
  copy.className = 'site-copy';
  const n = document.createElement('div');
  n.className = 'site-name';
  n.textContent = site.name;
  const d = document.createElement('div');
  d.className = 'site-domain';
  d.textContent = site.domain || safeDomain(site.url);
  copy.append(n, d);
  link.append(siteIcon, copy);

  const star = document.createElement('button');
  star.type = 'button';
  star.className = 'star' + (state.favorites.has(site.id) ? ' on' : '');
  star.textContent = state.favorites.has(site.id) ? '★' : '☆';
  star.title = state.favorites.has(site.id) ? '取消收藏' : '收藏';
  star.setAttribute('aria-label', star.title);
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'card-more';
  more.textContent = '⋯';
  more.title = '更多操作';
  more.setAttribute('aria-label', `${site.name || '网站'}更多操作`);
  card.append(link, star, more);
  return card;
}
/* V19.92 Smart Search: shared matching for page search and quick launcher. */
const FX_SEARCH_CATEGORY_ALIASES_V192 = {
  '常用·搜索': '搜索 搜索引擎 search engine 浏览器 导航',
  'AI 助手·聚合': 'ai 人工智能 ai助手 ai对话 大模型 聊天 对话 助手 chatbot llm',
  'AI 图像·视频': '生图 ai生图 绘图 ai绘图 文生图 图片生成 ai图片 图像生成 ai图像 视频生成 ai视频 ai绘画',
  '设计·灵感': '设计 灵感 创意 平面设计 海报 排版 logo ui',
  '素材·字体·PPT': '素材 字体 字库 ppt 模板 ppt模板 矢量 图片素材 商用字体',
  '图片·文档工具': '抠图 图片抠图 去背景 图片去背景 图片处理 图片转换 pdf 文档 压缩 图片放大',
  '工具·导航': '工具 导航 网站导航 实用工具',
  '开发·技术': '代码 编程 开发 github 程序员 api 域名',
  '软件·系统': '软件 下载 windows 系统 应用',
  '网络·测速·IP': '测速 网速 ip 网络 延迟 丢包 网络检测',
  'VPN·代理': 'vpn 代理 节点 proxy 线路 机场',
  '影音·直播': '视频 音乐 影视 直播 电影 电视剧 影音',
  '游戏·资源': '游戏 游戏资源 game',
  '学习·知识': '学习 教育 教程 知识 课程',
  '政务·法律': '政务 法律 政府 公告 法院',
  '电商·购物': '电商 购物 网购 商城 买东西',
  '账号·订阅': '账号 订阅 充值 会员 支付',
  '生活·出行': '生活 出行 地图 天气 快递 交通',
  '社交·社区': '社交 社区 聊天 论坛 社群',
  '文件·下载·传输': '网盘 下载 上传 文件 传输 转换 文件传输 文件下载',
  其他收藏: '其他 收藏 其他网站',
};
function fxSearchNormalizeV192(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^https?:\/\//, ' ')
    .replace(/^www\./, ' ')
    .replace(/[^\w\u3400-\u9fff]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
function fxEditDistanceAtMostOneV192(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0,
    j = 0,
    edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}
function fxSearchTokenScoreV192(token, fields) {
  let best = 0;
  for (const field of fields) {
    if (!field) continue;
    if (field === token) best = Math.max(best, 34);
    else if (field.startsWith(token)) best = Math.max(best, 26);
    else if (field.includes(token)) best = Math.max(best, 19);
    if (best >= 34) continue;
    // One-character typo tolerance is limited to Latin/digit words to avoid false Chinese matches.
    if (/^[a-z0-9]{4,}$/i.test(token)) {
      for (const word of field.split(' ')) {
        if (word.length >= 4 && fxEditDistanceAtMostOneV192(token, word)) best = Math.max(best, 10);
      }
    }
  }
  return best;
}
function searchQueryV192(value) {
  const text = fxSearchNormalizeV192(value);
  return { text, tokens: text.split(' ').filter(Boolean) };
}
function fxSmartSearchScoreV192(site, { text: q, tokens }, usageStats, categoryOf) {
  const usage = usageStats[site.id] || {};
  const recency = Array.isArray(state.recents) ? state.recents.indexOf(site.id) : -1;
  let score =
    Math.log2((Number(usage.count) || 0) + 1) * 4 +
    (state.favorites?.has(site.id) ? 7 : 0) +
    (recency >= 0 ? Math.max(0, 8 - recency * 0.35) : 0);
  if (!q) return score;
  const category = categoryOf(site);
  const alias = FX_SEARCH_CATEGORY_ALIASES_V192[category] || '';
  const fields = [
    site.name,
    site.domain || safeDomain(site.url),
    site.fullTitle,
    category,
    state.categoryTitleOverrides?.[category] || '',
    site.url,
    alias,
  ].map(fxSearchNormalizeV192);
  let tokenTotal = 0;
  for (const token of tokens) {
    const part = fxSearchTokenScoreV192(token, fields);
    if (!part) return -9999;
    tokenTotal += part;
  }
  score += tokenTotal;
  const [name, domain, title] = fields;
  if (name === q) score += 120;
  else if (name.startsWith(q)) score += 85;
  else if (name.includes(q)) score += 58;
  if (domain.startsWith(q)) score += 45;
  else if (domain.includes(q)) score += 28;
  if (title.includes(q)) score += 12;
  if (category === q) score += 22;
  return score;
}
function fxDirectUrlV192(value) {
  const raw = String(value || '').trim();
  if (!raw || /\s/.test(raw) || raw.length > 2048) return '';
  let candidate = raw;
  if (!/^https?:\/\//i.test(candidate)) {
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{1,5})?(?:[/?#][^\s]*)?$/i.test(candidate)) return '';
    candidate = 'https://' + candidate;
  }
  try {
    const u = new URL(candidate);
    if (!/^https?:$/.test(u.protocol) || !u.hostname || u.username || u.password) return '';
    return u.href;
  } catch {
    return '';
  }
}

function filteredSites() {
  let arr = allSites();
  if (state.filter === 'favorite') arr = arr.filter((site) => state.favorites.has(site.id));
  else if (state.filter === 'recent') {
    const map = new Map(arr.map((site) => [site.id, site]));
    arr = state.recents.map((id) => map.get(id)).filter(Boolean);
  } else if (state.filter !== 'all') {
    const snapshot = categorySnapshotV2136();
    arr = arr.filter((site) => snapshot.of(site) === state.filter);
  }
  const query = String(state.query || '').trim();
  if (query) {
    const search = searchQueryV192(query),
      usageStats = getUsageStatsV157(),
      categoryOf = categorySnapshotV2136().of;
    arr = arr
      .map((site) => ({ site, score: fxSmartSearchScoreV192(site, search, usageStats, categoryOf) }))
      .filter((item) => item.score > -9000)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.site);
  }
  return arr;
}

function emptyBlock(text) {
  const e = document.createElement('div');
  e.className = 'empty glass';
  e.textContent = text;
  return e;
}

function updateNavCounts(counts = categoryCountsV2136()) {
  $$('#categoryNav .nav-btn').forEach((btn) => {
    const el = btn.querySelector('.nav-count'),
      value = String(counts.get(btn.dataset.filter) || 0);
    if (el && el.textContent !== value) el.textContent = value;
  });
}

function syncOverlayScroll() {
  const overlay = document.querySelector('#drawer.show,#siteEditorBackdrop.show,#commandBackdrop.show,#fxDialogV1821.show');
  document.body.classList.toggle('ui-overlay-open', !!overlay);
}
function closeDrawer() {
  $('#drawer').classList.remove('show');
  $('#backdrop').classList.remove('show');
  syncOverlayScroll();
}
function refreshIconPreview() {
  const box = $('#iconPreview');
  box.innerHTML = '';
  const name = $('#newName').value.trim(),
    url = $('#newUrl').value.trim(),
    iconUrl = $('#newIconUrl').value.trim();
  if (!url && !iconUrl && !state.pendingIconData) {
    box.innerHTML =
      '<svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m3 17 5-5 4 4 4-5 5 6"/></svg>';
    return;
  }
  box.append(
    createSiteIcon({ name, url, domain: safeDomain(url), icon: state.pendingIconData || '', iconUrl }, 'custom-mini-icon')
  );
}

function buildMoveSiteOptions() {
  if (!document.querySelector('#drawer.show .mgr54-move-overlay:not([hidden])')) return;
  const sel = $('#moveSiteSelect');
  if (!sel) return;
  const old = sel.value;
  const q = ($('#moveSearch')?.value || '').trim().toLowerCase();
  const category = categorySnapshotV2136().of;
  const collator = new Intl.Collator('zh-CN');
  const list = allSites()
    .filter((site) => {
      if (!q) return true;
      return `${site.name} ${site.domain} ${category(site)}`.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      const ca = category(a),
        cb = category(b);
      return collator.compare(ca, cb) || collator.compare(a.name, b.name);
    });

  sel.innerHTML = '';
  list.forEach((site) => {
    const o = document.createElement('option');
    o.value = site.id;
    o.textContent = `${site.name} · ${site.domain} 【${category(site)}】`;
    sel.append(o);
  });

  if (old && list.some((site) => site.id === old)) sel.value = old;
  if (!sel.value && list.length) sel.value = list[0].id;

  const selected = getMoveSite();
  if (selected && $('#moveCategorySelect')) $('#moveCategorySelect').value = category(selected);
  updateMovePreview();
}
function getMoveSite() {
  const id = $('#moveSiteSelect')?.value;
  return allSites().find((site) => site.id === id) || null;
}
function updateMovePreview() {
  const box = $('#movePreview');
  if (!box) return;
  const site = getMoveSite();

  if (!site) {
    box.innerHTML = '没有匹配的网站';
    return;
  }

  const current = effectiveCategory(site);
  const target = $('#moveCategorySelect')?.value || current;
  box.innerHTML = '';

  const line = document.createElement('div');
  line.className = 'move-line';

  const name = document.createElement('strong');
  name.textContent = site.name;

  const from = document.createElement('span');
  from.textContent = current;

  const arrow = document.createElement('span');
  arrow.className = 'move-arrow';
  arrow.textContent = '→';

  const to = document.createElement('strong');
  to.textContent = target;

  line.append(name, from, arrow, to);
  box.append(line);

  const note = document.createElement('div');
  note.className = 'move-note';
  note.textContent = state.categoryOverrides[site.id]
    ? `默认分类：${site.category} · 当前已手动调整`
    : `默认分类：${site.category}`;
  box.append(note);
}
function moveSelectedCategory() {
  const site = getMoveSite();
  if (!site) return toast('请先选择网站');
  const target = $('#moveCategorySelect').value;

  if (target === site.category) delete state.categoryOverrides[site.id];
  else state.categoryOverrides[site.id] = target;

  save();
  buildNav();
  render();
  buildMoveSiteOptions();

  toast(`「${site.name}」已移动到「${target}」`);
}
function restoreSelectedCategory() {
  const site = getMoveSite();
  if (!site) return toast('请先选择网站');

  if (state.categoryOverrides[site.id]) {
    delete state.categoryOverrides[site.id];
    save();
    buildNav();
    render();
    buildMoveSiteOptions();

    toast(`已恢复到默认分类「${site.category}」`);
  } else {
    $('#moveCategorySelect').value = site.category;
    updateMovePreview();
    toast('当前已经是默认分类');
  }
}

/* ===================== V10 · 前台右键分类 ===================== */
function closeCategoryContext() {
  const menu = $('#categoryContext');
  if (!menu) return;
  menu.classList.remove('show');
  menu.setAttribute('aria-hidden', 'true');
}

function positionCategoryContext(menu, x, y) {
  const gap = 10;
  menu.style.left = '0px';
  menu.style.top = '0px';
  menu.classList.add('show');
  menu.style.visibility = 'hidden';

  const rect = menu.getBoundingClientRect();
  let left = x + 6;
  let top = y + 6;

  if (left + rect.width + gap > window.innerWidth) left = x - rect.width - 6;
  if (top + rect.height + gap > window.innerHeight) top = y - rect.height - 6;

  left = Math.max(gap, Math.min(left, window.innerWidth - rect.width - gap));
  top = Math.max(gap, Math.min(top, window.innerHeight - rect.height - gap));

  menu.style.left = Math.round(left) + 'px';
  menu.style.top = Math.round(top) + 'px';
  menu.style.visibility = '';
}

function openCategoryContext(e, site) {
  try {
    const menu = $('#categoryContext');
    buildCategoryContext(site);
    menu.setAttribute('aria-hidden', 'false');
    positionCategoryContext(menu, Number(e?.clientX) || 24, Number(e?.clientY) || 24);
  } catch (err) {
    console.error('V18.7 context menu error', err);
    closeCategoryContext();
    toast('右键菜单加载失败，请刷新页面后重试');
  }
}

function applyContextCategoryForAdmin(site, target) {
  const from = effectiveCategory(site);

  if (target === site.category) delete state.categoryOverrides[site.id];
  else state.categoryOverrides[site.id] = target;

  save();
  closeCategoryContext();
  buildNav();
  render();

  if ($('#moveSiteSelect')) {
    buildMoveSiteOptions();
    const selected = getMoveSite();
    if (selected && $('#moveCategorySelect')) $('#moveCategorySelect').value = effectiveCategory(selected);
    updateMovePreview();
  }

  if (from === target) toast(`「${site.name}」已经在「${target}」`);
  else toast(`「${site.name}」：${from} → ${target}`);
}

function restoreContextCategoryForAdmin(site) {
  if (state.categoryOverrides[site.id]) delete state.categoryOverrides[site.id];

  save();
  closeCategoryContext();
  buildNav();
  render();

  if ($('#moveSiteSelect')) {
    buildMoveSiteOptions();
    updateMovePreview();
  }

  toast(`「${site.name}」已恢复到「${site.category}」`);
}

let pendingContextIconSiteId = '';

function chooseContextIconForAdmin(site) {
  pendingContextIconSiteId = site.id;
  closeCategoryContext();
  const input = $('#contextIconFile');
  input.value = '';
  input.click();
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('读取图标失败'));
    reader.readAsDataURL(file);
  });
}

function loadImageFromDataURL(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图标格式无法识别'));
    img.src = dataUrl;
  });
}

async function optimizeIconFile(file) {
  if (!file) throw new Error('没有选择文件');
  if (file.size > 12 * 1024 * 1024) throw new Error('图标文件不能超过 12MB');
  const allowed = new Set([
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'image/x-icon',
    'image/vnd.microsoft.icon',
  ]);
  const extOk = /\.ico$/i.test(file.name || '');
  if (file.type && !allowed.has(file.type) && !extOk) throw new Error('仅支持 PNG / JPG / WebP / GIF / ICO，不接受 SVG');

  const original = await readFileAsDataURL(file);
  const img = await loadImageFromDataURL(original);
  const nw = Number(img.naturalWidth) || 0,
    nh = Number(img.naturalHeight) || 0;
  if (!nw || !nh) throw new Error('图标尺寸无法识别');
  if (nw * nh > 60000000) throw new Error('图片像素过大，请先压缩后再上传');

  // 1) 用较小分析画布自动裁掉透明留白，让 Logo 主体尽量占满画布。
  const analysisMax = 1024;
  const aScale = Math.min(1, analysisMax / Math.max(nw, nh));
  const aw = Math.max(1, Math.round(nw * aScale));
  const ah = Math.max(1, Math.round(nh * aScale));
  const ac = document.createElement('canvas');
  ac.width = aw;
  ac.height = ah;
  const actx = ac.getContext('2d', { willReadFrequently: true });
  actx.clearRect(0, 0, aw, ah);
  actx.imageSmoothingEnabled = true;
  actx.imageSmoothingQuality = 'high';
  actx.drawImage(img, 0, 0, aw, ah);

  let sx = 0,
    sy = 0,
    sw = nw,
    sh = nh;
  try {
    const pixels = actx.getImageData(0, 0, aw, ah).data;
    let minX = aw,
      minY = ah,
      maxX = -1,
      maxY = -1,
      transparentSeen = false;
    for (let y = 0; y < ah; y++) {
      for (let x = 0; x < aw; x++) {
        const a = pixels[(y * aw + x) * 4 + 3];
        if (a < 250) transparentSeen = true;
        if (a > 14) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (transparentSeen && maxX >= minX && maxY >= minY) {
      const margin = Math.max(2, Math.round(Math.max(maxX - minX + 1, maxY - minY + 1) * 0.035));
      minX = Math.max(0, minX - margin);
      minY = Math.max(0, minY - margin);
      maxX = Math.min(aw - 1, maxX + margin);
      maxY = Math.min(ah - 1, maxY + margin);
      sx = Math.max(0, Math.floor(minX / aScale));
      sy = Math.max(0, Math.floor(minY / aScale));
      sw = Math.min(nw - sx, Math.ceil((maxX - minX + 1) / aScale));
      sh = Math.min(nh - sy, Math.ceil((maxY - minY + 1) / aScale));
    }
  } catch {}

  // 2) 先把超大图分阶段缩小，减少一次性超采样造成的发糊。
  const OUT = 512;
  const INNER = 456; // 约 11% 总留白，兼顾圆角和视觉饱满度
  const firstScale = Math.min(1, 2048 / Math.max(sw, sh));
  let stageW = Math.max(1, Math.round(sw * firstScale));
  let stageH = Math.max(1, Math.round(sh * firstScale));
  let stage = document.createElement('canvas');
  stage.width = stageW;
  stage.height = stageH;
  let sctx = stage.getContext('2d');
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(img, sx, sy, sw, sh, 0, 0, stageW, stageH);

  while (Math.max(stage.width, stage.height) > INNER * 2.1) {
    const nextW = Math.max(1, Math.round(stage.width * 0.5));
    const nextH = Math.max(1, Math.round(stage.height * 0.5));
    const next = document.createElement('canvas');
    next.width = nextW;
    next.height = nextH;
    const nctx = next.getContext('2d');
    nctx.imageSmoothingEnabled = true;
    nctx.imageSmoothingQuality = 'high';
    nctx.drawImage(stage, 0, 0, nextW, nextH);
    stage = next;
  }

  // 3) 输出统一 512×512 高清方形图标，并把图片内容裁成圆角。
  const canvas = document.createElement('canvas');
  canvas.width = OUT;
  canvas.height = OUT;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, OUT, OUT);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const ratio = Math.min(INNER / stage.width, INNER / stage.height);
  const w = Math.max(1, Math.round(stage.width * ratio));
  const h = Math.max(1, Math.round(stage.height * ratio));
  const x = Math.round((OUT - w) / 2),
    y = Math.round((OUT - h) / 2);
  const radius = Math.max(18, Math.round(Math.min(w, h) * 0.19));

  ctx.save();
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, radius);
  else {
    const r = Math.min(radius, w / 2, h / 2);
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
  }
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(stage, 0, 0, stage.width, stage.height, x, y, w, h);
  ctx.restore();

  // 4) WebP 高质量输出。512px 足够覆盖 2x/3x 高 DPI 显示；通常远低于 KV 1MB 限制。
  let out = canvas.toDataURL('image/webp', 0.96);
  if (!out || !out.startsWith('data:image/webp')) out = canvas.toDataURL('image/png');
  const approxBytes = Math.ceil(((out.length - (out.indexOf(',') + 1)) * 3) / 4);
  if (approxBytes > 950 * 1024) {
    out = canvas.toDataURL('image/webp', 0.9);
  }
  return out;
}

async function applyContextIconFile(file) {
  const siteId = pendingContextIconSiteId;
  pendingContextIconSiteId = '';
  const site = rawSites().find((x) => x.id === siteId);
  if (!site) return;
  try {
    const data = await optimizeIconFile(file);
    await ensureIconSiteCommittedV1966();
    await uploadDataUrlIconV17(site.id, data);
    await confirmIconFromD1V1966(site.id, true);
    closeCategoryContext();
    toast(`「${site.name}」图标已更新，并同步到 D1 / KV`);
  } catch (err) {
    alert(err?.message || '图标上传失败');
  }
}

async function resetContextIconForAdmin(site) {
  try {
    await ensureIconSiteCommittedV1966();
    const changed = await v17Request('reset-icon', 'POST', null, { site: site.id });
    if (changed?.ok !== true) throw new Error('恢复图标失败，D1 未确认修改');
    await confirmIconFromD1V1966(site.id, false);
    closeCategoryContext();
    toast(`「${site.name}」已恢复自动高清图标`);
  } catch (err) {
    alert(err?.message || '恢复图标失败');
  }
}

async function deleteContextSiteForAdmin(site) {
  closeCategoryContext();
  if (!(await uiConfirmV1821(`删除「${site.name}」？\n\n删除后会从导航中隐藏，可在“管理导航 → 回收站”里恢复。`))) return;

  state.hiddenSites.add(site.id);
  state.favorites.delete(site.id);
  state.recents = state.recents.filter((id) => id !== site.id);

  save();
  buildNav();
  render();

  renderDeletedList();
  buildMoveSiteOptions();
  toast(`已删除「${site.name}」`);
}

function restoreDeletedSite(siteId) {
  const site = rawSites().find((x) => x.id === siteId);
  if (!site) return;

  const target = canonicalUrl(site.url);
  const duplicate = allSites().find((x) => x.id !== siteId && canonicalUrl(x.url) === target);
  if (duplicate) {
    alert(
      `无法恢复「${site.name}」：当前有效网站「${duplicate.name}」已经使用相同网址。\n\n请先修改其中一个网站的网址，再恢复此记录。`
    );
    return;
  }

  state.hiddenSites.delete(siteId);
  if (!save()) {
    state.hiddenSites.add(siteId);
    return;
  }
  buildNav();
  render();

  renderDeletedList();
  buildMoveSiteOptions();
  toast(`已恢复「${site.name}」`);
}

let purgeBusyV1964 = false;
function renderDeletedList() {
  if (!document.querySelector('#drawer.show .manager-panel.active[data-panel="recycle"]')) return;
  const box = $('#deletedList');
  const count = $('#deletedCount');
  if (!box || !count) return;

  const deleted = rawSites().filter((site) => state.hiddenSites.has(site.id));
  count.textContent = deleted.length + ' 个';
  box.innerHTML = '';

  const restoreAll = document.getElementById('restoreAllDeletedBtn');
  const purgeAll = document.getElementById('purgeDeletedCustomBtn');
  if (restoreAll) restoreAll.disabled = !deleted.length;
  if (purgeAll) purgeAll.disabled = !deleted.length || purgeBusyV1964;
  box.classList.toggle('mgr2149-is-empty', !deleted.length);
  if (!deleted.length) {
    box.innerHTML = `<div class="mgr2149-empty" role="status"><div class="mgr2149-empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/></svg></div><strong>回收站为空</strong><p>没有已删除的网站。移入回收站的网站将在这里显示。</p><span class="mgr2149-empty-note">恢复或永久删除操作将在有记录时启用</span></div>`;
    return;
  }

  deleted.forEach((site) => {
    const row = document.createElement('div');
    row.className = 'deleted-item';

    row.append(createSiteIcon(site, 'custom-mini-icon'));

    const copy = document.createElement('div');
    copy.className = 'deleted-copy';
    const name = document.createElement('b');
    name.textContent = site.name;
    const meta = document.createElement('small');
    meta.textContent = `${effectiveCategory(site)} · ${site.domain || safeDomain(site.url)}`;
    copy.append(name, meta);

    const restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'restore-site-btn';
    restore.textContent = '恢复';
    restore.onclick = () => restoreDeletedSite(site.id);

    const purge = document.createElement('button');
    purge.type = 'button';
    purge.className = 'mini-btn danger purge-site-v1964';
    purge.textContent = '彻底删除';
    purge.title = '从 D1 数据库永久删除，无法从回收站恢复';
    purge.onclick = () => purgeDeletedSitesV1964([site.id]);

    const actions = document.createElement('div');
    actions.className = 'deleted-actions-v1964';
    actions.append(restore, purge);
    row.append(copy, actions);
    box.append(row);
  });
}

function syncNavActive() {
  $$('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.filter === state.filter);
  });
}

function applyTheme() {
  const saved = STORE.get(KEYS.theme);
  const allowed = new Set(['dark', 'light', 'liquid', 'neon', 'frosted']);
  const fallback = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const bootTheme = window.__FXNAV_BOOT_THEME__;
  const theme =
    window.__FXNAV_STUDIO_ENTRY__ || (allowed.has(saved) ? saved : allowed.has(bootTheme) ? bootTheme : fallback);
  if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme;
  updateThemeButton();
}
function themeSvgV1825(theme) {
  const common = 'class="theme-svg-v1825" viewBox="0 0 24 24" aria-hidden="true" focusable="false"';
  if (theme === 'auto')
    return `<svg ${common}><path d="M20 8a8 8 0 0 0-14-3L3 8m0-5v5h5 M4 16a8 8 0 0 0 14 3l3-3m0 5v-5h-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  if (theme === 'light')
    return `<svg ${common}><circle cx="12" cy="12" r="3.8" fill="none" stroke="currentColor" stroke-width="1.9"/><g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 2.4v2.2M12 19.4v2.2M4.93 4.93l1.55 1.55M17.52 17.52l1.55 1.55M2.4 12h2.2M19.4 12h2.2M4.93 19.08l1.55-1.55M17.52 6.48l1.55-1.55"/></g></svg>`;
  if (theme === 'liquid')
    return `<svg ${common}><path d="M12 4a8 8 0 0 0 0 16Z" fill="#8e99aa"/><path d="M12 4a8 8 0 0 1 0 16Z" fill="#ffffff"/><circle cx="12" cy="12" r="8" fill="none" stroke="#8290a5" stroke-width="1.15" opacity=".86"/></svg>`;
  if (theme === 'frosted')
    return `<svg ${common}><path d="M19.55 15.3A7.9 7.9 0 0 1 8.7 4.45 8.1 8.1 0 1 0 19.55 15.3Z" fill="currentColor"/><path d="m17 3 1.1 2.9L21 7l-2.9 1.1L17 11l-1.1-2.9L13 7l2.9-1.1Z" fill="currentColor"/></svg>`;
  if (theme === 'neon')
    return `<svg ${common}><path d="M12 3.1 14.15 9.85 20.9 12l-6.75 2.15L12 20.9l-2.15-6.75L3.1 12l6.75-2.15L12 3.1Z" fill="currentColor"/><circle cx="18.2" cy="5.8" r="1.15" fill="currentColor" opacity=".58"/></svg>`;
  return `<svg ${common}><path d="M19.55 15.3A7.9 7.9 0 0 1 8.7 4.45 8.1 8.1 0 1 0 19.55 15.3Z" fill="currentColor"/></svg>`;
}
function updateThemeButton() {
  const root = document.documentElement;
  const theme = root.dataset.theme || 'dark';
  // V19.68: keep Safari/Edge native color scheme in sync with the selected theme.
  // V19.68 only changed data-theme; the dark inline scheme from first paint remained.
  root.style.colorScheme = theme === 'light' || theme === 'liquid' ? 'light' : 'dark';
  const map = {
    dark: { name: '深色', color: '#09111f' },
    light: { name: '浅色', color: '#eff0f2' },
    liquid: { name: '液态玻璃', color: '#eef4ff' },
    neon: { name: '霓虹星球', color: '#020713' },
    frosted: { name: '夜间', color: '#15161a' },
  };
  const info = map[theme] || map.dark;
  const svg = themeSvgV1825(theme);
  const main = $('#themeBtn'),
    compact = $('#compactThemeBtn');
  [main, compact].forEach((btn) => {
    if (!btn) return;
    btn.innerHTML = svg;
    btn.title = `当前：${info.name}主题 · 点击选择`;
    btn.setAttribute('aria-label', `当前${info.name}主题，点击选择`);
    btn.dataset.themeIcon = theme;
  });
  const picker = document.getElementById('fx-theme-picker-v2108');
  if (picker)
    picker
      .querySelectorAll('[data-pick-theme]')
      .forEach((item) =>
        item.setAttribute('aria-checked', String(item.dataset.pickTheme === (window.FXAppearance?.choice() || theme)))
      );
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = info.color;
}

/* ===================== V13 · 核心数据层 ===================== */
let editingSiteId = '',
  editingCategoryIconName = '',
  categoryIconEditorReturnFocus = null,
  draggedCategoryName = '';
function builtinById(id) {
  return BUILTIN_SITES.find((s) => s.id === id) || null;
}
function isBuiltinSite(id) {
  return !!builtinById(id);
}
const FA47_ICON_NAMES = new Set(
  '500px address-book address-book-o address-card address-card-o adjust adn align-center align-justify align-left align-right amazon ambulance american-sign-language-interpreting anchor android angellist angle-double-down angle-double-left angle-double-right angle-double-up angle-down angle-left angle-right angle-up apple archive area-chart arrow-circle-down arrow-circle-left arrow-circle-o-down arrow-circle-o-left arrow-circle-o-right arrow-circle-o-up arrow-circle-right arrow-circle-up arrow-down arrow-left arrow-right arrow-up arrows arrows-alt arrows-h arrows-v asl-interpreting assistive-listening-systems asterisk at audio-description automobile backward balance-scale ban bandcamp bank bar-chart bar-chart-o barcode bars bath bathtub battery battery-0 battery-1 battery-2 battery-3 battery-4 battery-empty battery-full battery-half battery-quarter battery-three-quarters bed beer behance behance-square bell bell-o bell-slash bell-slash-o bicycle binoculars birthday-cake bitbucket bitbucket-square bitcoin black-tie blind bluetooth bluetooth-b bold bolt bomb book bookmark bookmark-o braille briefcase btc bug building building-o bullhorn bullseye bus buysellads cab calculator calendar calendar-check-o calendar-minus-o calendar-o calendar-plus-o calendar-times-o camera camera-retro car caret-down caret-left caret-right caret-square-o-down caret-square-o-left caret-square-o-right caret-square-o-up caret-up cart-arrow-down cart-plus cc cc-amex cc-diners-club cc-discover cc-jcb cc-mastercard cc-paypal cc-stripe cc-visa certificate chain chain-broken check check-circle check-circle-o check-square check-square-o chevron-circle-down chevron-circle-left chevron-circle-right chevron-circle-up chevron-down chevron-left chevron-right chevron-up child chrome circle circle-o circle-o-notch circle-thin clipboard clock-o clone close cloud cloud-download cloud-upload cny code code-fork codepen codiepie coffee cog cogs columns comment comment-o commenting commenting-o comments comments-o compass compress connectdevelop contao copy copyright creative-commons credit-card credit-card-alt crop crosshairs css3 cube cubes cut cutlery dashboard dashcube database deaf deafness dedent delicious desktop deviantart diamond digg dollar dot-circle-o download dribbble drivers-license drivers-license-o dropbox drupal edge edit eercast eject ellipsis-h ellipsis-v empire envelope envelope-o envelope-open envelope-open-o envelope-square envira eraser etsy eur euro exchange exclamation exclamation-circle exclamation-triangle expand expeditedssl external-link external-link-square eye eye-slash eyedropper fa facebook facebook-f facebook-official facebook-square fast-backward fast-forward fax feed female fighter-jet file file-archive-o file-audio-o file-code-o file-excel-o file-image-o file-movie-o file-o file-pdf-o file-photo-o file-picture-o file-powerpoint-o file-sound-o file-text file-text-o file-video-o file-word-o file-zip-o files-o film filter fire fire-extinguisher firefox first-order flag flag-checkered flag-o flash flask flickr floppy-o folder folder-o folder-open folder-open-o font font-awesome fonticons fort-awesome forumbee forward foursquare free-code-camp frown-o futbol-o gamepad gavel gbp ge gear gears genderless get-pocket gg gg-circle gift git git-square github github-alt github-square gitlab gittip glass glide glide-g globe google google-plus google-plus-circle google-plus-official google-plus-square google-wallet graduation-cap gratipay grav group h-square hacker-news hand-grab-o hand-lizard-o hand-o-down hand-o-left hand-o-right hand-o-up hand-paper-o hand-peace-o hand-pointer-o hand-rock-o hand-scissors-o hand-spock-o hand-stop-o handshake-o hard-of-hearing hashtag hdd-o header headphones heart heart-o heartbeat history home hospital-o hotel hourglass hourglass-1 hourglass-2 hourglass-3 hourglass-end hourglass-half hourglass-o hourglass-start houzz html5 i-cursor id-badge id-card id-card-o ils image imdb inbox indent industry info info-circle inr instagram institution internet-explorer intersex ioxhost italic joomla jpy jsfiddle key keyboard-o krw language laptop lastfm lastfm-square leaf leanpub legal lemon-o level-down level-up life-bouy life-buoy life-ring life-saver lightbulb-o line-chart link linkedin linkedin-square linode linux list list-alt list-ol list-ul location-arrow lock long-arrow-down long-arrow-left long-arrow-right long-arrow-up low-vision magic magnet mail-forward mail-reply mail-reply-all male map map-marker map-o map-pin map-signs mars mars-double mars-stroke mars-stroke-h mars-stroke-v maxcdn meanpath medium medkit meetup meh-o mercury microchip microphone microphone-slash minus minus-circle minus-square minus-square-o mixcloud mobile mobile-phone modx money moon-o mortar-board motorcycle mouse-pointer music navicon neuter newspaper-o object-group object-ungroup odnoklassniki odnoklassniki-square opencart openid opera optin-monster outdent pagelines paint-brush paper-plane paper-plane-o paperclip paragraph paste pause pause-circle pause-circle-o paw paypal pencil pencil-square pencil-square-o percent phone phone-square photo picture-o pie-chart pied-piper pied-piper-alt pied-piper-pp pinterest pinterest-p pinterest-square plane play play-circle play-circle-o plug plus plus-circle plus-square plus-square-o podcast power-off print product-hunt puzzle-piece qq qrcode question question-circle question-circle-o quora quote-left quote-right ra random ravelry rebel recycle reddit reddit-alien reddit-square refresh registered remove renren reorder repeat reply reply-all resistance retweet rmb road rocket rotate-left rotate-right rouble rss rss-square rub ruble rupee s15 safari save scissors scribd search search-minus search-plus sellsy send send-o server share share-alt share-alt-square share-square share-square-o shekel sheqel shield ship shirtsinbulk shopping-bag shopping-basket shopping-cart shower sign-in sign-language sign-out signal signing simplybuilt sitemap skyatlas skype slack sliders slideshare smile-o snapchat snapchat-ghost snapchat-square snowflake-o soccer-ball-o sort sort-alpha-asc sort-alpha-desc sort-amount-asc sort-amount-desc sort-asc sort-desc sort-down sort-numeric-asc sort-numeric-desc sort-up soundcloud space-shuttle spinner spoon spotify square square-o stack-exchange stack-overflow star star-half star-half-empty star-half-full star-half-o star-o steam steam-square step-backward step-forward stethoscope sticky-note sticky-note-o stop stop-circle stop-circle-o street-view strikethrough stumbleupon stumbleupon-circle subscript subway suitcase sun-o superpowers superscript support table tablet tachometer tag tags tasks taxi telegram television tencent-weibo terminal text-height text-width th th-large th-list themeisle thermometer thermometer-0 thermometer-1 thermometer-2 thermometer-3 thermometer-4 thermometer-empty thermometer-full thermometer-half thermometer-quarter thermometer-three-quarters thumb-tack thumbs-down thumbs-o-down thumbs-o-up thumbs-up ticket times times-circle times-circle-o times-rectangle times-rectangle-o tint toggle-down toggle-left toggle-off toggle-on toggle-right toggle-up trademark train transgender transgender-alt trash trash-o tree trello tripadvisor trophy truck try tty tumblr tumblr-square turkish-lira tv twitch twitter twitter-square umbrella underline undo universal-access university unlink unlock unlock-alt unsorted upload usb usd user user-circle user-circle-o user-md user-o user-plus user-secret user-times users vcard vcard-o venus venus-double venus-mars viacoin viadeo viadeo-square video-camera vimeo vimeo-square vine vk volume-control-phone volume-down volume-off volume-up warning wechat weibo weixin whatsapp wheelchair wheelchair-alt wifi wikipedia-w window-close window-close-o window-maximize window-minimize window-restore windows won wordpress wpbeginner wpexplorer wpforms wrench xing xing-square y-combinator y-combinator-square yahoo yc yc-square yelp yen yoast youtube youtube-play youtube-square'.split(
    ' '
  )
);
function parseCategoryFAIcon(value) {
  const raw = String(value || '')
    .trim()
    .replace(/\s+/g, ' ');
  const m = raw.match(/^(?:(?:fa|fas|far|fab|fa-solid|fa-regular|fa-brands)\s+)?(fa-[a-z0-9-]+)(?:\s+fa-fw)?$/i);
  if (!m) return null;
  const requested = m[1].toLowerCase();
  const rendered = requested === 'fa-robot' ? 'fa-android' : requested;
  if (!FA47_ICON_NAMES.has(rendered.slice(3))) return { invalid: true, requested };
  return { value: 'fa ' + requested, className: 'fa ' + rendered };
}
function looksLikeCategoryFAIcon(value) {
  const x = String(value || '').trim();
  return /^(?:(?:fa|fas|far|fab|fa-solid|fa-regular|fa-brands)\b|fa-[a-z0-9-]+\b)/i.test(x);
}
function normalizeCategoryIconInput(value) {
  const x = String(value || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!x) return { ok: true, value: '•' };
  const parsed = parseCategoryFAIcon(x);
  if (parsed && !parsed.invalid) return { ok: true, value: parsed.value };
  if (looksLikeCategoryFAIcon(x))
    return {
      ok: false,
      error: 'Font Awesome 图标代码无效。请使用已支持的代码，例如 fa fa-search、fa fa-code 或 fa fa-server。',
    };
  return { ok: true, value: Array.from(x).slice(0, 4).join('') || '•' };
}
function cleanCategoryGlyph(v) {
  const result = normalizeCategoryIconInput(v);
  return result.ok ? result.value : '•';
}
function renderCategoryIcon(target, value) {
  if (!target) return;
  target.replaceChildren();
  const normalized = normalizeCategoryIconInput(value);
  if (!normalized.ok) {
    target.textContent = '•';
    return;
  }
  const parsed = parseCategoryFAIcon(normalized.value);
  if (parsed && !parsed.invalid) {
    const glyph = document.createElement('i');
    glyph.className = parsed.className;
    glyph.setAttribute('aria-hidden', 'true');
    target.append(glyph);
    return;
  }
  target.textContent = normalized.value || '•';
}
/* V19.46 · Unified visual icon chooser; source of truth remains FA47_ICON_NAMES and original save handlers. */
const ICON_GROUPS_V1946 = {
  常用: 'search home star heart globe folder folder-open cog cloud server shield shopping-cart camera picture-o file-text-o play-circle-o music book desktop laptop code magic lightbulb-o paint-brush calendar map-marker download link user users github wrench database wifi',
  '网络·技术':
    'server cloud cloud-download cloud-upload wifi globe sitemap code code-fork terminal desktop laptop database shield lock unlock link chain-broken rss feed rss-square github github-alt git gitlab bitbucket bug microchip hdd-o wrench cogs sliders plug exchange network-wired',
  'AI·设计':
    'magic lightbulb-o picture-o camera camera-retro paint-brush crop eyedropper image photo film video-camera play-circle-o object-group object-ungroup font pencil pencil-square-o desktop file-image-o file-pdf-o file-powerpoint-o diamond cubes',
  '生活·工具':
    'shopping-cart shopping-bag credit-card gift coffee cutlery car train bus plane map-marker compass home building hospital-o graduation-cap book music headphones phone envelope calendar calendar-check-o clock-o calculator bookmark star heart gamepad suitcase ticket',
  '文档·办公':
    'file file-o files-o file-text file-text-o file-pdf-o file-word-o file-excel-o file-powerpoint-o file-code-o file-archive-o folder folder-open folder-o print save floppy-o copy clipboard paste upload download paperclip tasks list check-square-o table',
  '社交·媒体':
    'wechat weixin qq weibo twitter facebook facebook-square instagram youtube youtube-play twitch reddit reddit-square skype telegram whatsapp linkedin pinterest comments comment-o comments-o microphone microphone-slash volume-up video-camera play film',
  '安全·系统':
    'shield lock unlock key user-secret eye eye-slash fingerprint exclamation-triangle info-circle check-circle times-circle trash recycle cog cogs power-off archive database history refresh cloud-upload barcode qrcode',
};
const ICON_SEARCH_ALIASES_V1946 = {
  搜索: 'search search-plus search-minus globe',
  购物: 'shopping-cart shopping-bag cart-plus credit-card gift',
  商店: 'shopping-bag shopping-cart',
  电商: 'shopping-cart shopping-bag',
  人工智能: 'magic lightbulb-o android microchip',
  ai: 'magic lightbulb-o android microchip',
  绘图: 'paint-brush pencil picture-o',
  设计: 'paint-brush pencil diamond',
  视频: 'play video-camera film youtube-play',
  图片: 'picture-o image photo camera',
  摄影: 'camera camera-retro',
  文件: 'file file-o folder folder-open',
  文档: 'file-text-o file-pdf-o file-word-o',
  下载: 'download cloud-download',
  上传: 'upload cloud-upload',
  网站: 'globe sitemap',
  服务器: 'server database cloud',
  主机: 'server desktop',
  网络: 'wifi globe sitemap',
  代理: 'shield exchange globe',
  vpn: 'shield lock key',
  安全: 'shield lock key',
  社交: 'comments-o wechat users',
  聊天: 'comments-o comment-o wechat',
  音乐: 'music headphones',
  教育: 'graduation-cap book',
  学习: 'book graduation-cap',
  书籍: 'book bookmark',
  法律: 'balance-scale gavel',
  政府: 'university flag',
  生活: 'home coffee gift',
  旅游: 'plane map-marker suitcase',
  办公: 'briefcase file-text-o print',
  工具: 'wrench cog cogs',
  游戏: 'gamepad',
  汽车: 'car',
  云: 'cloud',
  日历: 'calendar calendar-check-o',
  收藏: 'star heart bookmark',
  其它: 'folder folder-open',
};
const ICON_LIBRARY_RECENT_KEY_V1946 = 'fxnav_icon_library_recent_v1946';
let iconLibraryTargetV1946 = null,
  iconLibraryPriorFocusV1946 = null,
  iconLibraryGroupV1946 = '常用',
  iconLibraryLimitV1946 = 105,
  iconLibraryQueryV1946 = '';
function getIconLibraryRecentV1946() {
  const xs = parseStored(ICON_LIBRARY_RECENT_KEY_V1946, []);
  return Array.isArray(xs) ? xs.filter((n) => FA47_ICON_NAMES.has(n)).slice(0, 24) : [];
}
function chooseIconLibraryTargetV1946(input) {
  const box = document.getElementById('fxIconLibraryBackdrop');
  if (!box || !input) return;
  iconLibraryTargetV1946 = input;
  iconLibraryPriorFocusV1946 = document.activeElement;
  iconLibraryGroupV1946 = '常用';
  iconLibraryLimitV1946 = 105;
  iconLibraryQueryV1946 = '';
  const field = document.getElementById('fxIconLibrarySearch');
  field.value = '';
  box.classList.add('show');
  box.setAttribute('aria-hidden', 'false');
  renderIconLibraryV1946();
  field.focus({ preventScroll: true });
}
function closeIconLibraryV1946() {
  const box = document.getElementById('fxIconLibraryBackdrop');
  box.classList.remove('show');
  box.setAttribute('aria-hidden', 'true');
  iconLibraryTargetV1946 = null;
  const prior = iconLibraryPriorFocusV1946;
  iconLibraryPriorFocusV1946 = null;
  if (prior?.isConnected) prior.focus({ preventScroll: true });
}
function filterIconLibraryV1946() {
  const query = iconLibraryQueryV1946.trim().toLowerCase();
  let names = Array.from(FA47_ICON_NAMES)
    .filter((x) => x !== 'fa')
    .sort();
  if (query) {
    const alias = Object.entries(ICON_SEARCH_ALIASES_V1946)
      .filter(([term]) => term.includes(query) || query.includes(term))
      .flatMap(([, names]) => names.split(' '));
    const aliasSet = new Set(alias);
    names = names.filter((name) => name.includes(query.replace(/^fa[ -]/, '').replace(/\s+/g, '-')) || aliasSet.has(name));
    names.sort((a, b) => Number(aliasSet.has(b)) - Number(aliasSet.has(a)));
  } else if (iconLibraryGroupV1946 === '最近使用') {
    names = getIconLibraryRecentV1946();
  } else if (iconLibraryGroupV1946 !== '全部') {
    const featured = (ICON_GROUPS_V1946[iconLibraryGroupV1946] || '')
      .split(/\s+/)
      .filter((name) => FA47_ICON_NAMES.has(name));
    names = [...new Set(featured)];
  }
  return names;
}
function renderIconLibraryV1946() {
  const tabs = document.getElementById('fxIconLibraryTabs');
  const grid = document.getElementById('fxIconLibraryGrid');
  tabs.replaceChildren();
  grid.replaceChildren();
  const recent = getIconLibraryRecentV1946();
  const groups = [
    '常用',
    '全部',
    ...(recent.length ? ['最近使用'] : []),
    ...Object.keys(ICON_GROUPS_V1946).filter((x) => x !== '常用'),
  ];
  groups.forEach((group) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = group;
    btn.className = iconLibraryGroupV1946 === group ? 'active' : '';
    btn.setAttribute('aria-pressed', String(iconLibraryGroupV1946 === group));
    btn.onclick = () => {
      iconLibraryGroupV1946 = group;
      iconLibraryQueryV1946 = '';
      document.getElementById('fxIconLibrarySearch').value = '';
      iconLibraryLimitV1946 = 105;
      renderIconLibraryV1946();
      document.getElementById('fxIconLibraryResults').scrollTop = 0;
    };
    tabs.append(btn);
  });
  const all = filterIconLibraryV1946();
  const selected = (iconLibraryTargetV1946?.value || '').trim().replace(/^fa\s+fa-/, '');
  const fragment = document.createDocumentFragment();
  all.slice(0, iconLibraryLimitV1946).forEach((name) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fx-icon-library-cell' + (name === selected ? ' selected' : '');
    btn.title = name;
    btn.setAttribute('aria-label', '选择 ' + name);
    btn.innerHTML = '<i class="fa fa-' + name + '" aria-hidden="true"></i>';
    const desc = document.createElement('span');
    desc.textContent = name;
    btn.append(desc);
    btn.onclick = () => {
      if (iconLibraryTargetV1946) {
        iconLibraryTargetV1946.value = 'fa fa-' + name;
        iconLibraryTargetV1946.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const prev = getIconLibraryRecentV1946();
      STORE.set(ICON_LIBRARY_RECENT_KEY_V1946, JSON.stringify([name, ...prev.filter((x) => x !== name)].slice(0, 24)));
      closeIconLibraryV1946();
    };
    fragment.append(btn);
  });
  grid.append(fragment);
  document.getElementById('fxIconLibraryCount').textContent = all.length
    ? '已显示 ' + Math.min(all.length, iconLibraryLimitV1946) + ' / ' + all.length + ' 个图标'
    : '没有匹配的图标，请换一个关键词';
  const more = document.getElementById('fxIconLibraryMore');
  more.hidden = all.length <= iconLibraryLimitV1946;
}
function bindIconLibraryV1946() {
  document
    .getElementById('openCategoryIconLibraryBtn')
    .addEventListener('click', () => chooseIconLibraryTargetV1946(document.getElementById('categoryIconEditorInput')));
  document
    .getElementById('openNewCategoryIconLibraryBtn')
    .addEventListener('click', () => chooseIconLibraryTargetV1946(document.getElementById('newCategoryGlyph')));
  document.getElementById('fxIconLibraryClose').addEventListener('click', closeIconLibraryV1946);
  document.getElementById('fxIconLibraryBackdrop').addEventListener('pointerdown', (e) => {
    if (e.target.id === 'fxIconLibraryBackdrop') closeIconLibraryV1946();
  });
  document.getElementById('fxIconLibrarySearch').addEventListener('input', (e) => {
    iconLibraryQueryV1946 = e.target.value;
    iconLibraryLimitV1946 = 105;
    renderIconLibraryV1946();
  });
  document.getElementById('fxIconLibraryMore').addEventListener('click', () => {
    iconLibraryLimitV1946 += 140;
    renderIconLibraryV1946();
  });
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && document.getElementById('fxIconLibraryBackdrop').classList.contains('show')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeIconLibraryV1946();
      }
    },
    true
  );
}

function updateNewCategoryGlyphPreview() {
  const preview = $('#newCategoryGlyphPreview');
  if (preview) renderCategoryIcon(preview, $('#newCategoryGlyph')?.value || '◆');
}
const RECOMMENDED_CATEGORY_ICONS = {
  '常用·搜索': 'fa fa-search',
  'AI 助手·聚合': 'fa fa-magic',
  'AI 图像·视频': 'fa fa-picture-o',
  '设计·灵感': 'fa fa-paint-brush',
  '素材·字体·PPT': 'fa fa-cubes',
  '图片·文档工具': 'fa fa-file-text-o',
  '工具·导航': 'fa fa-compass',
  '开发·技术': 'fa fa-code',
  '软件·系统': 'fa fa-cog',
  '网络·测速·IP': 'fa fa-tachometer',
  'VPN·代理': 'fa fa-shield',
  '影音·直播': 'fa fa-play-circle-o',
  '游戏·资源': 'fa fa-gamepad',
  '学习·知识': 'fa fa-book',
  '政务·法律': 'fa fa-balance-scale',
  '电商·购物': 'fa fa-shopping-cart',
  '账号·订阅': 'fa fa-id-card-o',
  '生活·出行': 'fa fa-paper-plane-o',
  '社交·社区': 'fa fa-comments-o',
  '文件·下载·传输': 'fa fa-download',
  其他收藏: 'fa fa-folder-open-o',
  电商网站: 'fa fa-shopping-bag',
  VPS服务器: 'fa fa-server',
};
/* V19.33 分类图标推荐：精确名称 > 关键词语义 > 所属网站关键词 > 通用图标。
   自定义分类不再必须与内置分类同名，所有分类均可一键匹配；
   用户仍可在“图标”中用搜索器逐个选择并覆盖结果。 */
const CATEGORY_ICON_KEYWORDS = [
  [/vps|服务器|主机|云服务|hosting|server|cloud|托管|域名|dns/i, 'fa fa-server'],
  [/测速|speedtest|带宽|网络测试|网络检测|ip检测|公网ip|ip定位|网络诊断/i, 'fa fa-tachometer'],
  [/vpn|代理|科学上网|翻墙|节点|v2ray|clash|proxy/i, 'fa fa-shield'],
  [/搜索|search|引擎|查找|检索/i, 'fa fa-search'],
  [/图像|图片|照片|相册|摄影|绘图|绘画|修图|画图|摄影|picture|photo|image/i, 'fa fa-picture-o'],
  [/视频|影视|电影|剪辑|媒体|影音|直播|音乐|bilibili|youtube|video|movie|music/i, 'fa fa-play-circle-o'],
  [/设计|创意|灵感|design|素材|字体|ppt|模板|icon|图标/i, 'fa fa-paint-brush'],
  [/ai|人工智能|模型|gpt|智能助手|机器学习|智能体/i, 'fa fa-magic'],
  [/开发|编程|代码|前端|后端|github|git|技术|dev|code|程序/i, 'fa fa-code'],
  [/软件|系统|windows|macos|mac|app|应用|工具箱/i, 'fa fa-cog'],
  [/办公|office|文档|word|pdf|表格|excel|文件处理/i, 'fa fa-file-text-o'],
  [/学习|知识|教育|读书|考试|school|learn|course|教程/i, 'fa fa-book'],
  [/下载|传输|网盘|upload|download|transfer|存储/i, 'fa fa-download'],
  [/购物|电商|商城|淘宝|京东|shop|store|买卖|商品/i, 'fa fa-shopping-cart'],
  [/旅行|出行|生活|地图|交通|车|travel|trip/i, 'fa fa-paper-plane-o'],
  [/社交|论坛|社区|论坛|博客|聊天|微信|telegram|discord/i, 'fa fa-comments-o'],
  [/游戏|电竞|game|steam|玩乐/i, 'fa fa-gamepad'],
  [/安全|隐私|加密|密码|security|防护/i, 'fa fa-lock'],
  [/账号|账户|订阅|会员|支付|金融|钱|财务/i, 'fa fa-id-card-o'],
  [/法律|政府|政务|律师|政策|法规/i, 'fa fa-balance-scale'],
  [/收藏|书签|常用|favorite|bookmark/i, 'fa fa-star'],
  [/导航|网站|网址|web|link/i, 'fa fa-compass'],
];
function recommendedCategoryIcon(name) {
  if (RECOMMENDED_CATEGORY_ICONS[name]) return RECOMMENDED_CATEGORY_ICONS[name];
  const label = String(name || '').trim();
  const normalized = label.replace(/[·・\-\s_]+/g, '').toLowerCase();
  const same = Object.entries(RECOMMENDED_CATEGORY_ICONS).find(
    ([k]) => k.replace(/[·・\-\s_]+/g, '').toLowerCase() === normalized
  );
  if (same) return same[1];
  const byName = CATEGORY_ICON_KEYWORDS.find(([pattern]) => pattern.test(label));
  if (byName) return byName[1];
  // 自定义标题可能不体现内容，允许通过分类内的网站名称/域名来推断。
  const linked = allSites()
    .filter((s) => effectiveCategory(s) === label)
    .slice(0, 25);
  const scores = new Map();
  linked.forEach((site) => {
    const hint = [site.name, site.domain].filter(Boolean).join(' ');
    CATEGORY_ICON_KEYWORDS.forEach(([p, icon]) => {
      if (p.test(hint)) scores.set(icon, (scores.get(icon) || 0) + 1);
    });
  });
  const ranked = [...scores].sort((a, b) => b[1] - a[1]);
  return ranked[0]?.[0] || 'fa fa-folder-open-o';
}
async function applyRecommendedCategoryIcons() {
  const changes = allCategories()
    .map((cat) => ({ cat, icon: recommendedCategoryIcon(cat.name) }))
    .filter((item) => item.icon !== cleanCategoryGlyph(item.cat.icon));
  if (!changes.length) {
    toast('全部分类已使用推荐图标，可通过“图标”按钮单独调整');
    return;
  }
  const generic = changes.filter((x) => x.icon === 'fa fa-folder-open-o').length;
  if (
    !(await uiConfirmV1821(
      `将为 ${changes.length} 个分类应用推荐图标（包括自定义分类）。\n\n按名称关键词和所属网站匹配；其中 ${generic} 个未识别的分类使用文件夹图标，之后可单独修改。\n仅修改分类图标，不修改网站或 D1 分类键。继续？`
    ))
  )
    return;
  for (const { cat, icon } of changes) {
    if (cat.builtin) state.categoryIconOverrides[cat.name] = icon;
    else {
      const item = state.customCategories.find((x) => x.name === cat.name);
      if (item) item.icon = icon;
    }
  }
  if (!save()) return;
  refreshCategoryUI();
  toast(`已匹配分类图标 · ${changes.length} 个（包含自定义分类）`);
}
function allCategories() {
  const base = CATEGORIES.map((c) => ({
    name: c.name,
    icon: cleanCategoryGlyph(state.categoryIconOverrides?.[c.name] || c.icon),
    builtin: true,
  }));
  const customs = (Array.isArray(state.customCategories) ? state.customCategories : [])
    .map((c) => ({ name: String(c.name || '').trim(), icon: cleanCategoryGlyph(c.icon), builtin: false }))
    .filter((c) => c.name);
  const map = new Map([...base, ...customs].map((c) => [c.name, c])),
    ordered = [],
    used = new Set();
  for (const name of state.categoryOrder || [])
    if (map.has(name) && !used.has(name)) {
      ordered.push(map.get(name));
      used.add(name);
    }
  for (const c of map.values()) if (!used.has(c.name)) ordered.push(c);
  return ordered;
}
function categoryByName(name) {
  return allCategories().find((c) => c.name === name) || null;
}
function defaultCategoryName() {
  return allCategories()[0]?.name || '常用入口';
}
function applySiteEdit(site) {
  const edit = state.siteEdits?.[site.id];
  if (!edit) return site;
  const u = validHttpUrl(edit.url) || validHttpUrl(site.url),
    name = String(edit.name || site.name).trim() || site.name;
  return {
    ...site,
    name,
    url: u ? u.href : site.url,
    domain: u ? u.hostname.replace(/^www\./, '') : site.domain,
    fullTitle: name,
    iconUrl: validIconValue(edit.iconUrl) || site.iconUrl || '',
  };
}
function rawSites() {
  return [...BUILTIN_SITES.map(applySiteEdit), ...state.custom];
}
function allSites() {
  return rawSites().filter((site) => !state.hiddenSites.has(site.id));
}
function effectiveCategory(site) {
  const cat = state.categoryOverrides[site.id] || site.category;
  return categoryByName(cat) ? cat : defaultCategoryName();
}
function categorySnapshotV2136() {
  const cats = allCategories(),
    names = new Set(cats.map((c) => c.name)),
    fallback = cats[0]?.name || '常用入口';
  return {
    cats,
    of: (site) => {
      const cat = state.categoryOverrides[site.id] || site.category;
      return names.has(cat) ? cat : fallback;
    },
  };
}
function categoryCountsV2136(sites = allSites(), snapshot = categorySnapshotV2136()) {
  const counts = new Map();
  for (const site of sites) {
    const cat = snapshot.of(site);
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  return counts;
}
function orderedSites(items, category) {
  const order = Array.isArray(state.siteOrder?.[category]) ? state.siteOrder[category] : [];
  if (!order.length) return [...items];
  const rank = new Map(order.map((id, i) => [id, i])),
    original = new Map(items.map((s, i) => [s.id, i]));
  return [...items].sort(
    (a, b) =>
      (rank.has(a.id) ? rank.get(a.id) : Number.MAX_SAFE_INTEGER) -
        (rank.has(b.id) ? rank.get(b.id) : Number.MAX_SAFE_INTEGER) || original.get(a.id) - original.get(b.id)
  );
}
function saveLocalState() {
  const entries = [
    [KEYS.favorites, JSON.stringify([...state.favorites])],
    [KEYS.recents, JSON.stringify(state.recents.slice(0, 30))],
    [KEYS.custom, JSON.stringify(state.custom)],
    [KEYS.categoryOverrides, JSON.stringify(state.categoryOverrides)],
    [KEYS.iconOverrides, JSON.stringify(state.iconOverrides)],
    [KEYS.hiddenSites, JSON.stringify([...state.hiddenSites])],
    [KEYS.siteEdits, JSON.stringify(state.siteEdits)],
    [KEYS.customCategories, JSON.stringify(state.customCategories)],
    [KEYS.categoryOrder, JSON.stringify(state.categoryOrder)],
    [KEYS.categoryIconOverrides, JSON.stringify(state.categoryIconOverrides)],
    [KEYS.siteOrder, JSON.stringify(state.siteOrder)],
  ];
  const previous = new Map(entries.map(([k]) => [k, STORE.get(k)]));
  try {
    for (const [k, v] of entries) if (!STORE.set(k, v)) throw new Error('storage');
    if ($('#drawer')?.classList.contains('show')) updateStorageUsage();
    return true;
  } catch {
    for (const [k, v] of previous) {
      if (v === null) STORE.remove(k);
      else STORE.set(k, v);
    }
    try {
      state.favorites = new Set(previous.get(KEYS.favorites) ? JSON.parse(previous.get(KEYS.favorites)) : []);
      state.recents = previous.get(KEYS.recents) ? JSON.parse(previous.get(KEYS.recents)) : [];
      state.custom = previous.get(KEYS.custom) ? JSON.parse(previous.get(KEYS.custom)) : [];
      state.categoryOverrides = previous.get(KEYS.categoryOverrides) ? JSON.parse(previous.get(KEYS.categoryOverrides)) : {};
      state.iconOverrides = previous.get(KEYS.iconOverrides) ? JSON.parse(previous.get(KEYS.iconOverrides)) : {};
      state.hiddenSites = new Set(previous.get(KEYS.hiddenSites) ? JSON.parse(previous.get(KEYS.hiddenSites)) : []);
      state.siteEdits = previous.get(KEYS.siteEdits) ? JSON.parse(previous.get(KEYS.siteEdits)) : {};
      state.customCategories = previous.get(KEYS.customCategories) ? JSON.parse(previous.get(KEYS.customCategories)) : [];
      state.categoryOrder = previous.get(KEYS.categoryOrder) ? JSON.parse(previous.get(KEYS.categoryOrder)) : [];
      state.categoryIconOverrides = previous.get(KEYS.categoryIconOverrides)
        ? JSON.parse(previous.get(KEYS.categoryIconOverrides))
        : {};
      state.siteOrder = previous.get(KEYS.siteOrder) ? JSON.parse(previous.get(KEYS.siteOrder)) : {};
    } catch {}
    toast('本地存储空间不足，修改未保存');
    updateStorageUsage();
    return false;
  }
}

function save() {
  if (!AUTH_V161.authenticated || !V17.ready || V17.snapshotAccess !== 'admin') return saveGuestStateV178();
  const ok = saveLocalState();
  if (ok && window.__fxCloudSchedulePush) window.__fxCloudSchedulePush();
  return ok;
}

/* ===================== V15 · 收藏夹数据迁移 =====================
   内置网站改用 URL 稳定 ID，避免旧版 b1/b2 顺序变化后把设置套到错误网站。
   保留：自建网站、自定义分类、收藏、隐藏状态、图标覆盖、网站编辑。
   重置：旧的内置分类覆盖与排序，以 V15 新功能分类为准。
*/
const V15_BUILTIN_DATA_KEY = 'fxnav_builtin_data_version';
const V15_BUILTIN_DATA_VERSION = 'v15-bookmarks-2026-08-26';
const V15_LEGACY_ID_MAP = {
  b1: 'v15_3774fcd95d',
  b2: 'v15_f18e241fb1',
  b3: 'v15_2dd6c1a3b2',
  b4: 'v15_f67f8b8080',
  b5: 'v15_b0fca655af',
  b6: 'v15_d7e222c8d7',
  b8: 'v15_238458cd8f',
  b9: 'v15_0c0ab0e03a',
  b10: 'v15_10e8bfa906',
  b11: 'v15_3bcdb123da',
  b12: 'v15_21bc77b9ea',
  b13: 'v15_6fffdc9514',
  b14: 'v15_1f3fae9498',
  b15: 'v15_3d988ff408',
  b16: 'v15_60b1cdcef1',
  b17: 'v15_ed62d3c574',
  b18: 'v15_2619869e23',
  b19: 'v15_0f9b62b493',
  b20: 'v15_9cb57a1f09',
  b21: 'v15_4a51fa3f11',
  b22: 'v15_bb4a43c385',
  b23: 'v15_713747d632',
  b24: 'v15_c26d242b25',
  b25: 'v15_20939f2d41',
  b26: 'v15_509899db69',
  b27: 'v15_e689ed2c54',
  b28: 'v15_4ae7142729',
  b29: 'v15_530a97d449',
  b30: 'v15_08f2a9e632',
  b31: 'v15_da0e0a3193',
  b32: 'v15_f757615729',
  b34: 'v15_af14d1cfa1',
  b35: 'v15_95fc2f7f3d',
  b36: 'v15_329962017f',
  b37: 'v15_7265eb16ef',
  b38: 'v15_9385d63047',
  b39: 'v15_2205c7e299',
  b41: 'v15_28e1659c3b',
  b42: 'v15_779b355126',
  b43: 'v15_bc6bc35614',
  b44: 'v15_647b034aa9',
  b46: 'v15_ac56019f94',
  b47: 'v15_d929c46f04',
  b48: 'v15_67c0520269',
  b49: 'v15_73ab9fa620',
  b51: 'v15_1ac486f0d1',
  b52: 'v15_622e75235e',
  b53: 'v15_f8a43cb3a8',
  b54: 'v15_5fb0124fd2',
  b55: 'v15_a33e97d31f',
  b56: 'v15_f606b77bcc',
  b59: 'v15_4c96d01c16',
  b60: 'v15_caa29d4fc1',
  b61: 'v15_a2e550e549',
  b62: 'v15_4db15fb229',
  b63: 'v15_cfab7b7206',
  b64: 'v15_93a2e32586',
  b65: 'v15_8d0a428770',
  b66: 'v15_4fdea5d0c2',
  b67: 'v15_a5f8287fde',
  b72: 'v15_8fc49afa83',
  b73: 'v15_fcef32e911',
  b74: 'v15_2745d121a5',
  b76: 'v15_f2c4f6d4ff',
  b77: 'v15_621c91e6c5',
  b78: 'v15_6ea6b77c10',
  b79: 'v15_e85141fda5',
  b84: 'v15_fdf0193c8c',
  b90: 'v15_d79f0b2134',
  b91: 'v15_c541a4da7d',
  b92: 'v15_302cf5a0b5',
  b93: 'v15_c41f65e75c',
  b94: 'v15_65b5584857',
  b96: 'v15_5ebdf48193',
  b98: 'v15_6808fa0476',
  b99: 'v15_fb73689031',
  b101: 'v15_340ba8bdaa',
  b102: 'v15_65d8645bd9',
  b103: 'v15_475f4aed0d',
  b105: 'v15_6dadb1402f',
  b106: 'v15_5d03533175',
  b107: 'v15_24917e5f58',
  b108: 'v15_a5199ca6fe',
  b109: 'v15_8be0f3b38d',
  b110: 'v15_a0da279638',
  b113: 'v15_f0ecad78b1',
  b114: 'v15_56aa5e91f7',
  b115: 'v15_ac5c08a100',
  b117: 'v15_797251ce7a',
  b119: 'v15_620aa5d881',
  b120: 'v15_bb69d8140d',
  b121: 'v15_901014290f',
  b123: 'v15_c5b5ba2df9',
  b129: 'v15_8fcce288ea',
  b130: 'v15_7075ec69da',
  b134: 'v15_b926e79cea',
  b136: 'v15_4efe95e1d8',
  b137: 'v15_71bef59ede',
  b138: 'v15_e14f7688ce',
  b139: 'v15_b1ee3c4f16',
  b140: 'v15_b3013b828e',
  b141: 'v15_759644f6a5',
  b143: 'v15_966a8a5165',
  b145: 'v15_b257ffc7a9',
  b146: 'v15_d981b88c86',
  b148: 'v15_7ae4d65063',
  b150: 'v15_7e4c04c55f',
  b151: 'v15_ce4e0910e7',
  b152: 'v15_c1b13d7284',
  b153: 'v15_52214a4180',
  b154: 'v15_f4804ec64e',
  b155: 'v15_4fa373a46d',
  b156: 'v15_656c0cf3f7',
  b158: 'v15_c2208abde9',
  b161: 'v15_a9f6522433',
  b164: 'v15_4f6b790193',
  b167: 'v15_3bc99c6deb',
  b168: 'v15_bcec880cef',
  b169: 'v15_04c83ff90f',
  b170: 'v15_60285ee8fb',
  b171: 'v15_1d88769cff',
  b172: 'v15_7baa80f041',
  b175: 'v15_d9c56ac5e7',
  b177: 'v15_656c0cf3f7',
  b178: 'v15_c2208abde9',
  b180: 'v15_1287e35cea',
  b181: 'v15_553f2b1043',
  b182: 'v15_2f0c3be05d',
  b183: 'v15_986427b30f',
  b184: 'v15_4bd7fe2b81',
  b185: 'v15_8279327d58',
  b186: 'v15_ce3683f17e',
  b187: 'v15_cbcc187526',
  b189: 'v15_a2fb03ef6b',
  b190: 'v15_05941361d1',
  b191: 'v15_6bad95e816',
  b192: 'v15_06e77e4f94',
  b193: 'v15_abe5ceef11',
  b199: 'v15_594646b889',
  b201: 'v15_c0d18064b7',
  b202: 'v15_50cfe8bdc6',
  b203: 'v15_fd0635f90f',
  b204: 'v15_aada9fa07b',
  b205: 'v15_3d8b59061a',
  b206: 'v15_6e40e8550c',
  b7: 'v15_71ac3b64ad',
  b33: 'v15_3ae75c87e1',
  b45: 'v15_643ca6899c',
  b50: 'v15_9d3ab2a14e',
  b75: 'v15_c71ffd1cc8',
  b80: 'v15_ede0af24d5',
  b81: 'v15_528cc2b5a4',
  b82: 'v15_7552b88148',
  b83: 'v15_25ac2f7686',
  b85: 'v15_bfc9aed50c',
  b95: 'v15_f91c13bb39',
  b104: 'v15_5442fd47f9',
  b112: 'v15_a146c38c86',
  b118: 'v15_76e1b0df51',
  b144: 'v15_b78a68a6c0',
  b165: 'v15_16df80577d',
  b174: 'v15_f31da3f8d1',
  b200: 'v15_22ad9b523a',
};

function migrateBuiltinDataV15() {
  if (STORE.get(V15_BUILTIN_DATA_KEY) === V15_BUILTIN_DATA_VERSION) return false;

  const mapId = (id) => V15_LEGACY_ID_MAP[id] || id;
  const mapSet = (set) => new Set([...set].map(mapId));
  const mapObject = (obj) => {
    const out = {};
    for (const [id, val] of Object.entries(obj || {})) out[mapId(id)] = val;
    return out;
  };

  state.favorites = mapSet(state.favorites);
  state.hiddenSites = mapSet(state.hiddenSites);
  state.recents = [...new Set((state.recents || []).map(mapId))];
  state.iconOverrides = mapObject(state.iconOverrides);
  state.siteEdits = mapObject(state.siteEdits);

  // V15 要使用新的功能分类，因此不继承旧版内置分类移动和旧排序
  state.categoryOverrides = {};
  state.categoryOrder = [];
  state.siteOrder = {};
  return true;
}

function sanitizeState() {
  const baseCategoryNames = new Set(CATEGORIES.map((c) => c.name)),
    seenCustomCats = new Set();
  state.customCategories = (Array.isArray(state.customCategories) ? state.customCategories : [])
    .map((c) => {
      const name = String(c?.name || '')
        .trim()
        .slice(0, 24);
      if (!name || baseCategoryNames.has(name) || seenCustomCats.has(name)) return null;
      seenCustomCats.add(name);
      return { name, icon: cleanCategoryGlyph(c.icon) };
    })
    .filter(Boolean);
  const categoryNames = new Set([...CATEGORIES.map((c) => c.name), ...state.customCategories.map((c) => c.name)]);
  state.categoryIconOverrides = Object.fromEntries(
    Object.entries(state.categoryIconOverrides || {})
      .filter(([name]) => baseCategoryNames.has(name))
      .map(([name, icon]) => [name, cleanCategoryGlyph(icon)])
  );
  state.categoryOrder = [...new Set(Array.isArray(state.categoryOrder) ? state.categoryOrder : [])].filter((n) =>
    categoryNames.has(n)
  );
  for (const name of categoryNames) if (!state.categoryOrder.includes(name)) state.categoryOrder.push(name);
  const builtinIds = new Set(BUILTIN_SITES.map((s) => s.id)),
    cleanEdits = {};
  for (const [id, edit] of Object.entries(state.siteEdits || {})) {
    if (!builtinIds.has(id) || !edit || typeof edit !== 'object') continue;
    const base = builtinById(id),
      u = validHttpUrl(edit.url || base.url),
      name = String(edit.name || base.name)
        .trim()
        .slice(0, 80);
    if (!u || !name) continue;
    const iconUrl = validIconValue(edit.iconUrl);
    if (name !== base.name || u.href !== validHttpUrl(base.url)?.href || iconUrl)
      cleanEdits[id] = { name, url: u.href, iconUrl };
  }
  state.siteEdits = cleanEdits;
  const used = new Set(builtinIds),
    cleanCustom = [];
  for (const item of Array.isArray(state.custom) ? state.custom : []) {
    if (!item || typeof item !== 'object') continue;
    const u = validHttpUrl(item.url),
      name = String(item.name || '')
        .trim()
        .slice(0, 80);
    if (!u || !name) continue;
    let id = String(item.id || '');
    if (!id || used.has(id)) id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    used.add(id);
    const category = categoryNames.has(String(item.category || '')) ? String(item.category) : defaultCategoryName();
    cleanCustom.push({
      ...item,
      id,
      name,
      url: u.href,
      domain: u.hostname.replace(/^www\./, ''),
      category,
      icon: validIconValue(item.icon),
      iconUrl: validIconValue(item.iconUrl),
    });
  }
  state.custom = cleanCustom;
  const ids = new Set([...builtinIds, ...state.custom.map((s) => s.id)]);
  state.hiddenSites = new Set([...state.hiddenSites].filter((id) => ids.has(id)));
  state.favorites = new Set([...state.favorites].filter((id) => ids.has(id) && !state.hiddenSites.has(id)));
  state.recents = [...new Set(state.recents)].filter((id) => ids.has(id) && !state.hiddenSites.has(id)).slice(0, 30);
  const baseById = new Map([...BUILTIN_SITES, ...state.custom].map((s) => [s.id, s])),
    cleanCats = {};
  for (const [id, cat] of Object.entries(state.categoryOverrides || {})) {
    const base = baseById.get(id);
    if (base && categoryNames.has(cat) && cat !== base.category) cleanCats[id] = cat;
  }
  state.categoryOverrides = cleanCats;
  const cleanIcons = {};
  for (const [id, val] of Object.entries(state.iconOverrides || {})) {
    if (ids.has(id)) {
      const safe = validIconValue(val);
      if (safe) cleanIcons[id] = safe;
    }
  }
  state.iconOverrides = cleanIcons;
  const cleanOrder = Object.create(null);
  for (const [cat, list] of Object.entries(state.siteOrder || {})) {
    if (!categoryNames.has(cat) || !Array.isArray(list)) continue;
    const clean = [...new Set(list)].filter((id) => ids.has(id));
    if (clean.length) cleanOrder[cat] = clean;
  }
  state.siteOrder = cleanOrder;
  if (state.filter !== 'all' && state.filter !== 'favorite' && state.filter !== 'recent' && !categoryNames.has(state.filter))
    state.filter = 'all';
}
function movedCount() {
  const ids = new Set(rawSites().map((s) => s.id));
  return Object.keys(state.categoryOverrides).filter((id) => ids.has(id)).length;
}

/* ===================== V15.3 UI Pro helpers ===================== */
function getUsageStatsV157() {
  const raw = parseStored('fxnav_usage_stats_v157', {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}
let __contentAnimRAF = 0;
function animateContentIn() {
  const content = $('#content');
  if (!content) return;
  content.classList.remove('view-transition-in');
  cancelAnimationFrame(__contentAnimRAF);
  __contentAnimRAF = requestAnimationFrame(() => content.classList.add('view-transition-in'));
}

function setSearchQuery(value, { focus = false, animate = false } = {}) {
  state.query = String(value || '');
  const main = $('#searchInput'),
    compact = $('#compactSearchInput'),
    clear = $('#clearSearch');
  if (main && main.value !== state.query) main.value = state.query;
  if (compact && compact.value !== state.query) compact.value = state.query;
  clear?.classList.toggle('show', !!state.query);
  document.body.classList.toggle('searching', !!state.query.trim());
  render();
  if (animate) animateContentIn();
  if (focus) {
    const target = $('#compactBar')?.classList.contains('show') ? compact : main;
    target?.focus();
    target?.select();
  }
}

function syncSortButtonV2159(button) {
  if (!button) return;
  const active = !!state.sortMode;
  button.classList.toggle('active', active);
  button.setAttribute('aria-pressed', String(active));
  button.title = active ? '完成排序' : '排序';
  button.setAttribute('aria-label', button.title);
  const path = button.querySelector('.sort-control-shape');
  if (path) path.setAttribute('d', active ? 'm4 12 5 5L20 6' : 'M7 20V4m-3 3 3-3 3 3M17 4v16m-3-3 3 3 3-3');
  const label = button.querySelector('.sort-label');
  if (label) label.textContent = button.title;
}
function syncCompactControls() {
  const count = $('#compactSiteCount');
  if (count) count.textContent = allSites().length;
  syncSortButtonV2159($('#compactSortBtn'));
  updateThemeButton();
}

/* ===================== V19.33 左右分类联动（取代旧 IntersectionObserver） ===================== */
let __sectionSpyTimer = 0,
  __sectionSpyRAF = 0,
  __sectionSpyBound = false;
let __lastSidebarAutoCategory = '',
  __lastSidebarAutoButton = null;
let __sidebarFollowDirtyV2166 = true;
const sidebarCategories = document.getElementById('sidebarCategories');
let sidebarRevealObserver = null,
  sidebarRevealTarget = null;
/* V22.04: one interruptible scroll driver for the category pane only. */
let sidebarScrollRAF2202 = 0,
  sidebarScrollTarget2202 = 0,
  sidebarScrollPos2202 = 0,
  sidebarScrollTime2202 = 0;
let sidebarScrollMode2202 = '',
  sidebarManual2202 = false;
const sidebarReduced2202 = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function stopSidebarScroll2202() {
  cancelAnimationFrame(sidebarScrollRAF2202);
  sidebarScrollRAF2202 = 0;
  sidebarScrollMode2202 = '';
}
function moveSidebarScroll2202(top, mode = 'follow') {
  const list = sidebarCategories;
  if (!list) return;
  top = Math.max(0, Math.min(list.scrollHeight - list.clientHeight, top));
  if (sidebarReduced2202()) {
    stopSidebarScroll2202();
    list.scrollTop = top;
    return;
  }
  if (!sidebarScrollRAF2202) {
    sidebarScrollPos2202 = list.scrollTop;
    sidebarScrollTime2202 = performance.now();
  }
  sidebarScrollTarget2202 = top;
  sidebarScrollMode2202 = mode;
  if (sidebarScrollRAF2202) return;
  function step(now) {
    const dt = Math.min(40, Math.max(1, now - sidebarScrollTime2202));
    sidebarScrollTime2202 = now;
    sidebarScrollPos2202 += (sidebarScrollTarget2202 - sidebarScrollPos2202) * (1 - Math.exp(-dt / 48));
    if (Math.abs(sidebarScrollTarget2202 - sidebarScrollPos2202) < 0.75) {
      list.scrollTop = sidebarScrollTarget2202;
      sidebarScrollRAF2202 = 0;
      sidebarScrollMode2202 = '';
      return;
    }
    list.scrollTop = sidebarScrollPos2202;
    sidebarScrollRAF2202 = requestAnimationFrame(step);
  }
  sidebarScrollRAF2202 = requestAnimationFrame(step);
}
function manualSidebarScroll2202() {
  sidebarManual2202 = true;
  __sidebarFollowDirtyV2166 = true;
  if (sidebarScrollMode2202 === 'follow') stopSidebarScroll2202();
  if (sidebarRevealTarget) {
    sidebarRevealObserver?.unobserve(sidebarRevealTarget);
    sidebarRevealTarget = null;
    sidebarRevealObserver?.takeRecords();
  }
}
sidebarCategories?.addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || !e.deltaY) return;
    manualSidebarScroll2202();
    // Preserve native precision touchpad scrolling; ease discrete wheel steps only.
    const coarse = e.deltaMode !== 0 || (Math.abs(e.deltaY) >= 80 && Number.isInteger(e.deltaY) && e.deltaY % 10 === 0);
    if (!coarse || !e.cancelable || sidebarReduced2202() || window.innerWidth <= 980) {
      stopSidebarScroll2202();
      return;
    }
    const list = sidebarCategories;
    if (list.scrollHeight <= list.clientHeight) return;
    e.preventDefault();
    const delta = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? list.clientHeight : 1);
    const base = sidebarScrollMode2202 === 'wheel' ? sidebarScrollTarget2202 : list.scrollTop;
    // Direction reversal starts at the actual position, not the old momentum target.
    const reversing = sidebarScrollMode2202 === 'wheel' && Math.sign(delta) !== Math.sign(base - list.scrollTop);
    moveSidebarScroll2202((reversing ? list.scrollTop : base) + delta, 'wheel');
  },
  { passive: false }
);
sidebarCategories?.addEventListener(
  'pointerdown',
  () => {
    manualSidebarScroll2202();
    stopSidebarScroll2202();
  },
  { passive: true }
);
sidebarCategories?.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Tab'].includes(e.key)) {
    manualSidebarScroll2202();
    stopSidebarScroll2202();
  }
});
// Only scrolling the main document releases the manual-browse lock.
window.addEventListener(
  'scroll',
  () => {
    if (sidebarManual2202) {
      sidebarManual2202 = false;
      if (sidebarScrollMode2202 === 'wheel') stopSidebarScroll2202();
      if (__lastSidebarAutoButton && state.filter === 'all' && !state.query.trim())
        revealSidebarCategory(__lastSidebarAutoButton);
    }
  },
  { passive: true }
);
let __spySectionsV2136 = null,
  __spyOffsetsV2155 = null,
  __spyMaxV2166 = 0;
let __spySectionResizeV2166 = null,
  __spyObservedV2166 = new Set();
const spyLiquidV2167 = () => document.documentElement.dataset.theme === 'liquid';
function releaseSpyObserversV2167() {
  __spySectionResizeV2166?.disconnect();
  __spyObservedV2166.clear();
}
function syncSpyObserversV2167() {
  invalidateSpyGeometryV2155();
  releaseSpyObserversV2167();
  if (typeof IntersectionObserver === 'function') bindLiquidSpy2168();
}
function observeSpySectionsV2166(sections) {
  if (!spyLiquidV2167() || typeof ResizeObserver !== 'function') return;
  if (!__spySectionResizeV2166) __spySectionResizeV2166 = new ResizeObserver(invalidateSpyGeometryV2155);
  const next = new Set(sections);
  for (const s of __spyObservedV2166) if (!next.has(s)) __spySectionResizeV2166.unobserve(s);
  for (const s of next) if (!__spyObservedV2166.has(s)) __spySectionResizeV2166.observe(s);
  __spyObservedV2166 = next;
}
let __spyIO2168 = null,
  __spyBottomIO2168 = null,
  __spyIOEntries2168 = new Map(),
  __spyIOSections2168 = [],
  __spyAtBottom2168 = false;
function disposeLiquidSpy2168() {
  __spyIO2168?.disconnect();
  __spyBottomIO2168?.disconnect();
  __spyIO2168 = null;
  __spyBottomIO2168 = null;
  __spyIOEntries2168.clear();
  __spyIOSections2168 = [];
  __spyAtBottom2168 = false;
}
function selectLiquidSpy2168() {
  if (state.filter !== 'all' || state.query.trim()) return;
  const sections = __spyIOSections2168;
  if (!sections.length || !__spyIOEntries2168.size) return;
  let selected = sections[0];
  // Entries are delivered after browser layout; no synchronous geometry read.
  for (const section of sections) {
    const entry = __spyIOEntries2168.get(section);
    if (entry?.isIntersecting) selected = section;
  }
  if (__spyAtBottom2168) selected = sections[sections.length - 1];
  // The cumulative band covers gaps; no intersecting category means hero/top.
  setScrollSpyCategory(selected.dataset.category);
}
function bindLiquidSpy2168() {
  disposeLiquidSpy2168();
  if (state.filter !== 'all' || state.query.trim()) return;
  const sections = $$('#content .section[data-category]').filter((s) => s.dataset.category);
  if (!sections.length) return;
  __spyIOSections2168 = sections;
  const height = window.innerHeight,
    marker = Math.min(height * 0.34, 290);
  __spyIO2168 = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) __spyIOEntries2168.set(entry.target, entry);
      selectLiquidSpy2168();
    },
    { rootMargin: `100000px 0px -${Math.max(0, height - marker)}px 0px`, threshold: 0 }
  );
  sections.forEach((s) => __spyIO2168.observe(s));
  const footer = document.querySelector('.footer');
  if (footer) {
    __spyBottomIO2168 = new IntersectionObserver(
      (entries) => {
        const e = entries[entries.length - 1];
        __spyAtBottom2168 = !!e?.isIntersecting && e.intersectionRatio >= 0.99;
        selectLiquidSpy2168();
      },
      { threshold: [0, 0.99, 1] }
    );
    __spyBottomIO2168.observe(footer);
  }
}
function invalidateSpySectionsV2136() {
  __spySectionsV2136 = null;
  __spyOffsetsV2155 = null;
}
function invalidateSpyGeometryV2155() {
  __spyOffsetsV2155 = null;
}
syncSpyObserversV2167();
window.addEventListener(
  'resize',
  () => {
    if (spyLiquidV2167()) invalidateSpyGeometryV2155();
  },
  { passive: true }
);
new MutationObserver(syncSpyObserversV2167).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-theme'],
});
document.fonts?.ready?.then(invalidateSpyGeometryV2155).catch(() => {});
document.getElementById('content')?.addEventListener('animationend', invalidateSpyGeometryV2155);
function clearSectionSpy() {
  const wasFollowing = document.body.classList.contains('scroll-spy-active');
  if (!wasFollowing && !__lastSidebarAutoCategory && !__lastSidebarAutoButton) return;
  if (wasFollowing) $$('.nav-btn.scroll-active').forEach((btn) => btn.classList.remove('scroll-active'));
  document.body.classList.remove('scroll-spy-active');
  __lastSidebarAutoCategory = '';
  __lastSidebarAutoButton = null;
  if (sidebarScrollMode2202 === 'follow') stopSidebarScroll2202();
  if (sidebarRevealTarget) sidebarRevealObserver.unobserve(sidebarRevealTarget);
  sidebarRevealTarget = null;
}
function resetSidebarCategoryTop(force = false) {
  if (!sidebarCategories || state.filter !== 'all' || state.query.trim() || (!force && sidebarManual2202)) return;
  if (force) {
    sidebarManual2202 = false;
    stopSidebarScroll2202();
  }
  if (sidebarRevealTarget) {
    sidebarRevealObserver?.unobserve(sidebarRevealTarget);
    sidebarRevealTarget = null;
  }
  sidebarRevealObserver?.takeRecords();
  if (force || sidebarCategories.scrollTop > 0 || sidebarScrollMode2202 === 'follow') moveSidebarScroll2202(0);
  __sidebarFollowDirtyV2166 = false;
}
function revealSidebarCategory(btn) {
  const list = sidebarCategories;
  if (!list || !btn || !list.contains(btn) || window.innerWidth <= 980 || sidebarManual2202) return;
  // The first row has a heading above it: revealing the row alone can crop it.
  if (btn === document.getElementById('categoryNav')?.firstElementChild) {
    resetSidebarCategoryTop();
    return;
  }
  if (sidebarRevealObserver) {
    if (sidebarRevealTarget === btn) return;
    if (sidebarRevealTarget) sidebarRevealObserver.unobserve(sidebarRevealTarget);
    sidebarRevealObserver.takeRecords();
    sidebarRevealTarget = btn;
    sidebarRevealObserver.observe(btn);
    return;
  }
  const bounds = list.getBoundingClientRect(),
    item = btn.getBoundingClientRect();
  if (bounds.height <= 0 || item.height <= 0) return;
  // Natural follow: reveal only when necessary, NEVER centre each row.
  // At the final category scrollTop is capped at the real list bottom, no empty after-space.
  const margin = 12;
  let delta = 0;
  if (item.top < bounds.top + margin) delta = item.top - (bounds.top + margin);
  else if (item.bottom > bounds.bottom - margin) delta = item.bottom - (bounds.bottom - margin);
  if (!delta) return;
  const max = Math.max(0, list.scrollHeight - list.clientHeight);
  const next = Math.max(0, Math.min(max, list.scrollTop + delta));
  if (Math.abs(next - list.scrollTop) > 1) moveSidebarScroll2202(next);
}

if (sidebarCategories && typeof IntersectionObserver === 'function') {
  sidebarRevealObserver = new IntersectionObserver(
    (entries) => {
      const entry = entries.find((item) => item.target === sidebarRevealTarget);
      if (!entry) return;
      sidebarRevealObserver.unobserve(entry.target);
      sidebarRevealTarget = null;
      const bounds = entry.rootBounds,
        item = entry.boundingClientRect;
      if (
        sidebarManual2202 ||
        entry.target !== __lastSidebarAutoButton ||
        !entry.target.isConnected ||
        !bounds?.height ||
        !item.height
      )
        return;
      const delta = item.top < bounds.top ? item.top - bounds.top : Math.max(0, item.bottom - bounds.bottom);
      if (Math.abs(delta) > 1) moveSidebarScroll2202(sidebarCategories.scrollTop + delta);
    },
    { root: sidebarCategories, rootMargin: '-12px 0px', threshold: 1 }
  );
}

function setScrollSpyCategory(cat) {
  if (state.filter !== 'all' || state.query.trim()) return clearSectionSpy();
  // Repeated scrolling within one category needs no class writes or nav scan.
  const previous = __lastSidebarAutoButton;
  if (
    cat === __lastSidebarAutoCategory &&
    previous?.isConnected &&
    previous.classList.contains('scroll-active') &&
    document.body.classList.contains('scroll-spy-active')
  ) {
    if (__sidebarFollowDirtyV2166) {
      __sidebarFollowDirtyV2166 = false;
      revealSidebarCategory(previous);
    }
    return;
  }
  let selected = null;
  if (sidebarScrollMode2202 === 'follow') stopSidebarScroll2202();
  if (typeof IntersectionObserver === 'function') {
    selected = $$('.nav-btn').find((btn) => btn.dataset.filter === cat) || null;
    if (previous && previous !== selected) previous.classList.remove('scroll-active');
    if (selected && !selected.classList.contains('scroll-active')) selected.classList.add('scroll-active');
    if (document.body.classList.contains('scroll-spy-active') !== !!selected)
      document.body.classList.toggle('scroll-spy-active', !!selected);
    __lastSidebarAutoButton = selected;
    __lastSidebarAutoCategory = selected ? cat : '';
    __sidebarFollowDirtyV2166 = false;
    if (selected) revealSidebarCategory(selected);
    return;
  }
  $$('.nav-btn').forEach((btn) => {
    const on = btn.dataset.filter === cat;
    btn.classList.toggle('scroll-active', on);
    if (on) selected = btn;
  });
  document.body.classList.toggle('scroll-spy-active', !!selected);
  __lastSidebarAutoButton = selected;
  if (selected) {
    __sidebarFollowDirtyV2166 = false;
    __lastSidebarAutoCategory = cat;
    // Also recover when a highlighted category has drifted outside the visible region.
    revealSidebarCategory(selected);
  }
}
function updateSectionSpyByScroll() {
  if (state.filter !== 'all' || state.query.trim()) {
    clearSectionSpy();
    return;
  }
  if (!__spySectionsV2136) {
    __spySectionsV2136 = $$('#content .section[data-category]').filter((s) => s.dataset.category);
    observeSpySectionsV2166(__spySectionsV2136);
  }
  const sections = __spySectionsV2136;
  if (!sections.length) {
    clearSectionSpy();
    return;
  }
  // V19.46: In All Sites, the first category is selected even at the hero/top.
  // Track the section under a stable viewport marker in BOTH scroll directions.
  // The three pinned shortcuts are never moved; only the category pane scrolls.
  const marker = Math.min(window.innerHeight * 0.34, 290);
  const scrollY = window.scrollY;
  const liquid = spyLiquidV2167();
  if (liquid && !__spyOffsetsV2155) {
    __spyOffsetsV2155 = sections.map((s) => s.getBoundingClientRect().top + scrollY);
    __spyMaxV2166 = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  }
  const maxScroll = liquid ? __spyMaxV2166 : Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  // Sections are in document order. Binary search preserves the same marker
  // rule while avoiding up to one layout query per category on every frame.
  let low = 0,
    high = sections.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if ((liquid ? __spyOffsetsV2155[mid] - scrollY : sections[mid].getBoundingClientRect().top) <= marker) low = mid;
    else high = mid - 1;
  }
  let selected = sections[low];
  if (maxScroll > 50 && window.scrollY >= maxScroll - 12) selected = sections[sections.length - 1];
  // Legacy fallback uses the same reset as the asynchronous path.
  if (window.scrollY <= 4) resetSidebarCategoryTop();
  setScrollSpyCategory(selected.dataset.category);
}
function scheduleSectionSpy() {
  invalidateSpySectionsV2136();
  disposeLiquidSpy2168();
  if (state.filter !== 'all' || state.query.trim()) clearSectionSpy();
  cancelAnimationFrame(__sectionSpyTimer);
  __sectionSpyTimer = requestAnimationFrame(() => {
    if (!__sectionSpyBound) {
      __sectionSpyBound = true;
      if (typeof IntersectionObserver !== 'function') {
        window.addEventListener(
          'scroll',
          () => {
            if (__sectionSpyRAF) return;
            __sectionSpyRAF = requestAnimationFrame(() => {
              __sectionSpyRAF = 0;
              updateSectionSpyByScroll();
            });
          },
          { passive: true }
        );
      }
      window.addEventListener(
        'resize',
        () => {
          invalidateSpyGeometryV2155();
          if (typeof IntersectionObserver === 'function') bindLiquidSpy2168();
          else updateSectionSpyByScroll();
        },
        { passive: true }
      );
    }
    if (typeof IntersectionObserver === 'function') bindLiquidSpy2168();
    else updateSectionSpyByScroll();
  });
}
const V157_DENSITY_KEY = 'fxnav_density_v157';
function applyDensityV157() {
  const compact = STORE.get(V157_DENSITY_KEY) === 'compact';
  document.body.classList.toggle('density-compact', compact);
  const btn = $('#densityBtn');
  if (btn)
    btn.innerHTML = compact
      ? '<span class="tool-glyph">▤</span><span>舒适</span>'
      : '<span class="tool-glyph">▦</span><span>紧凑</span>';
  const compactBtn = $('#compactDensityBtn');
  if (compactBtn) {
    compactBtn.textContent = compact ? '▤' : '▦';
    compactBtn.title = compact ? '切换舒适布局' : '切换紧凑布局';
  }
}
function toggleDensityV157() {
  const compact = !document.body.classList.contains('density-compact');
  STORE.set(V157_DENSITY_KEY, compact ? 'compact' : 'comfortable');
  applyDensityV157();
  toast(compact ? '已切换紧凑布局' : '已切换舒适布局');
}

function categoryDescription(cat) {
  const map = {
    '常用·搜索': '搜索入口与每天最常打开的基础工具',
    'AI 助手·聚合': 'AI 对话、模型聚合与智能助理',
    'AI 图像·视频': 'AI 绘图、视频生成与视觉创作',
    '设计·灵感': '设计平台、视觉参考与创意灵感',
    '素材·字体·PPT': '图片素材、字体、模板与演示资源',
    '图片·文档工具': '图片处理、格式转换与文档效率工具',
    '工具·导航': '在线工具集合、网址导航与效率入口',
    '开发·技术': '代码托管、开发工具与技术资源',
    '软件·系统': '软件下载、系统工具与桌面应用',
    '网络·测速·IP': 'IP 检测、网络质量、测速与诊断',
    'VPN·代理': '代理工具、节点检测与网络辅助',
    '影音·直播': '视频、影视、直播与音乐内容',
    '游戏·资源': '游戏相关资源与实用工具',
    '学习·知识': '知识平台、课程、资料与学习工具',
    '政务·法律': '政务服务、法律查询与公共信息',
    '电商·购物': '购物平台、商品服务与电商工具',
    '账号·订阅': '账号管理、订阅服务与价格信息',
    '生活·出行': '地图、物流、汽车与生活服务',
    '社交·社区': '社交平台、社区与内容交流',
    '文件·下载·传输': '文件传输、临时网盘与下载工具',
    // V20.08 修正：后续添加的分类同样需要与用途对应的说明。
    'VPS服务器·主机': '云服务器、VPS 管理与主机控制台',
    VPS服务器: '云服务器、VPS 管理与主机控制台',
    电商网站: '电商平台、店铺管理与购物服务',
    '视频·剪辑·转换': '视频剪辑、格式转换与媒体处理',
    搜索结果: '按名称、域名、标题与分类匹配',
    我的收藏: '你手动收藏的常用网站',
    最近访问: '按最近打开顺序排列',
  };
  const internal = String(cat || '').trim();
  if (Object.prototype.hasOwnProperty.call(map, internal)) return map[internal];
  // 自定义标题和原始分类键都可参与匹配；没有预设规则时显示该分类的名称，
  // 而不是把所有新增分类都写成没有信息量的“自定义收藏分类”。
  const display =
    String(
      typeof window.categoryDisplayNameV18 === 'function' ? window.categoryDisplayNameV18(internal) || internal : internal
    ).trim() || internal;
  const candidates = [display, internal];
  const rules = [
    [/VPS|云服务器|服务器|主机|运维|云主机|控制台/i, '云服务器、VPS 管理与主机控制台'],
    [/电商|店铺|商城|网购|购物/i, '电商平台、店铺管理与购物服务'],
    [/视频|剪辑|转码|转格式|格式转换|录屏|压制/i, '视频剪辑、格式转换与媒体处理'],
    [/AI|人工智能|模型|大模型/i, 'AI 服务、模型应用与智能工具'],
    [/设计|素材|图片|字体|绘图/i, '设计素材、视觉创作与效率工具'],
    [/学习|课程|知识|笔记/i, '学习课程、知识资料与实用工具'],
    [/社交|社区|社群|论坛/i, '社交平台、社区与内容交流'],
    [/软件|系统|应用|下载/i, '软件应用、系统工具与下载服务'],
    [/网络|测速|IP|DNS|代理/i, '网络诊断、测速、IP 与连接工具'],
    [/办公|文档|PPT|表格/i, '办公文档、演示和效率工具'],
    [/游戏|娱乐|影音|直播/i, '游戏娱乐、视频音乐与直播资源'],
  ];
  for (const [pattern, description] of rules) {
    if (candidates.some((name) => pattern.test(name))) return description;
  }
  return display ? `与「${display}」相关的网站和工具` : '分类网站与常用工具';
}
function sectionBlock(cat, items, icon) {
  const isRealCategory = !!categoryByName(cat),
    sorted = isRealCategory ? orderedSites(items, cat) : items;
  const sec = document.createElement('section');
  sec.className = 'section';
  sec.dataset.category = isRealCategory ? cat : '';

  const head = document.createElement('div');
  head.className = 'section-head';
  const title = document.createElement('div');
  title.className = 'section-title';
  const badge = document.createElement('span');
  badge.className = 'section-badge';
  renderCategoryIcon(badge, icon || '•');

  const copy = document.createElement('div');
  copy.className = 'section-heading-copy';
  const line = document.createElement('div');
  line.className = 'section-heading-line';
  const h = document.createElement('h2');
  h.textContent = isRealCategory ? categoryTitle(cat) : cat;
  const total = document.createElement('span');
  total.className = 'section-total';
  total.textContent = `${sorted.length} 个`;
  line.append(h, total);
  const desc = document.createElement('div');
  desc.className = 'section-desc';
  desc.textContent = categoryDescription(cat);
  copy.append(line, desc);
  title.append(badge, copy);
  head.append(title);
  sec.append(head);

  const grid = document.createElement('div');
  grid.className = 'grid';
  grid.dataset.category = isRealCategory ? cat : '';
  sorted.forEach((site) => {
    const card = createCard(site);
    card.dataset.siteId = site.id;
    if (isRealCategory && state.sortMode) {
      const handle = document.createElement('span');
      handle.className = 'sort-handle';
      handle.textContent = '⋮⋮';
      handle.title = '拖拽排序';
      card.append(handle);
      bindSiteDrag(card, grid, site);
    }
    grid.append(card);
  });
  sec.append(grid);
  return sec;
}
function render(opts = {}) {
  const content = $('#content');
  content.innerHTML = '';
  const visible = filteredSites();
  if (state.query.trim())
    content.append(visible.length ? sectionBlock('搜索结果', visible, '⌕') : emptyBlock('没有找到匹配的网站'));
  else if (state.filter === 'favorite')
    content.append(visible.length ? sectionBlock('我的收藏', visible, '★') : emptyBlock('还没有收藏网站'));
  else if (state.filter === 'recent')
    content.append(visible.length ? sectionBlock('最近访问', visible, '↺') : emptyBlock('还没有最近访问记录'));
  else if (state.filter !== 'all') {
    const c = categoryByName(state.filter);
    content.append(visible.length ? sectionBlock(state.filter, visible, c?.icon || '•') : emptyBlock('这个分类还没有网站'));
  } else {
    const snapshot = categorySnapshotV2136(),
      groups = new Map();
    for (const site of visible) {
      const cat = snapshot.of(site);
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(site);
    }
    for (const c of snapshot.cats) {
      const g = groups.get(c.name);
      if (g?.length) content.append(sectionBlock(c.name, g, c.icon));
    }
  }
  document.body.classList.toggle('sort-mode', !!state.sortMode);
  syncSortButtonV2159($('#sortModeBtn'));
  updateCounts();
  syncCompactControls();
  scheduleSectionSpy();
  if (opts.animate) animateContentIn();
}
function buildNav() {
  const box = $('#categoryNav');
  box.innerHTML = '';
  const snapshot = categorySnapshotV2136(),
    counts = categoryCountsV2136(allSites(), snapshot);
  snapshot.cats.forEach((c) => {
    const b = document.createElement('button');
    b.className = 'nav-btn';
    b.dataset.filter = c.name;
    const i = document.createElement('span');
    i.className = 'nav-icon';
    renderCategoryIcon(i, c.icon || '•');
    const n = document.createElement('span');
    n.className = 'nav-name';
    n.textContent = categoryTitle(c.name);
    const count = document.createElement('span');
    count.className = 'nav-count';
    count.textContent = counts.get(c.name) || 0;
    b.append(i, n, count);
    box.append(b);
  });
  $$('.nav-btn').forEach(
    (btn) =>
      (btn.onclick = () => {
        state.filter = btn.dataset.filter;
        state.query = '';
        if (state.filter === 'all') resetSidebarCategoryTop(true);
        $('#searchInput').value = '';
        const compact = $('#compactSearchInput');
        if (compact) compact.value = '';
        $('#clearSearch').classList.remove('show');
        document.body.classList.remove('searching');
        syncNavActive();
        render({ animate: true });
        setMobileSidebar(false, true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      })
  );
  syncNavActive();
}
function categoryTitle(name) {
  return String(state.categoryTitleOverrides?.[name] || name).trim() || name;
}
function fillCategorySelect(sel, current = '') {
  if (!sel) return;
  sel.innerHTML = '';
  allCategories().forEach((c) => {
    const o = document.createElement('option');
    o.value = c.name;
    o.textContent = categoryTitle(c.name);
    sel.append(o);
  });
  if (current && categoryByName(current)) sel.value = current;
}
function buildCategorySelect() {
  fillCategorySelect($('#newCategory'));
}
function buildMoveCategorySelect() {
  const sel = $('#moveCategorySelect');
  if (!sel) return;
  fillCategorySelect(sel, sel.value);
}
function openDrawerForAdmin() {
  const drawer = $('#drawer'),
    backdrop = $('#backdrop');
  if (!drawer || !backdrop) return;
  drawer.classList.add('show');
  backdrop.classList.add('show');
  syncOverlayScroll();
  window.mountNavigationManager();
  updateStorageUsage();
  refreshIconPreview();
}

/* V13 editor */
function openSiteEditorForAdmin(siteOrId) {
  const site = typeof siteOrId === 'string' ? rawSites().find((s) => s.id === siteOrId) : siteOrId;
  if (!site) return;
  closeCategoryContext();
  editingSiteId = site.id;
  $('#editSiteName').value = site.name || '';
  $('#editSiteUrl').value = site.url || '';
  $('#editSiteIconUrl').value = state.siteEdits?.[site.id]?.iconUrl || site.iconUrl || '';
  fillCategorySelect($('#editSiteCategory'), effectiveCategory(site));
  $('#siteEditorMeta').textContent = isBuiltinSite(site.id) ? '内置收藏 · 修改会以覆盖配置保存' : '自建网站 · 可直接修改';
  $('#restoreSiteInfoBtn').hidden = !isBuiltinSite(site.id) || !state.siteEdits[site.id];
  refreshSiteEditorPreview();
  $('#siteEditorBackdrop').classList.add('show');
  $('#siteEditorBackdrop').setAttribute('aria-hidden', 'false');
  syncOverlayScroll();
  setTimeout(() => $('#editSiteName').focus(), 20);
}
function closeSiteEditor() {
  editingSiteId = '';
  $('#siteEditorBackdrop').classList.remove('show');
  $('#siteEditorBackdrop').setAttribute('aria-hidden', 'true');
  syncOverlayScroll();
}
function refreshSiteEditorPreview() {
  const box = $('#editSitePreview');
  if (!box) return;
  box.innerHTML = '';
  const name = $('#editSiteName').value.trim() || '新',
    url = $('#editSiteUrl').value.trim(),
    iconUrl = validIconValue($('#editSiteIconUrl').value.trim()),
    original = rawSites().find((s) => s.id === editingSiteId);
  box.append(
    createSiteIcon(
      { id: editingSiteId || 'preview', name, url, domain: safeDomain(url), icon: original?.icon || '', iconUrl },
      'custom-mini-icon'
    )
  );
}
function saveSiteEditor() {
  const current = rawSites().find((s) => s.id === editingSiteId);
  if (!current) return;
  const name = $('#editSiteName').value.trim(),
    u = validHttpUrl($('#editSiteUrl').value.trim()),
    iconRaw = $('#editSiteIconUrl').value.trim(),
    iconUrl = iconRaw ? validIconValue(iconRaw) : '',
    category = $('#editSiteCategory').value;
  if (!name) return alert('网站名称不能为空');
  if (!u) return alert('请输入有效的 http/https 网址');
  if (iconRaw && !iconUrl) return alert('图标地址只支持 http/https 图片地址');
  if (!categoryByName(category)) return alert('分类无效');
  const duplicate = rawSites().find(
    (s) => s.id !== current.id && !state.hiddenSites.has(s.id) && canonicalUrl(s.url) === canonicalUrl(u.href)
  );
  if (duplicate) return alert(`这个网址已经存在：${duplicate.name}`);
  if (isBuiltinSite(current.id)) {
    const base = builtinById(current.id),
      edit = { name: name.slice(0, 80), url: u.href, iconUrl },
      unchanged = edit.name === base.name && edit.url === validHttpUrl(base.url)?.href && !edit.iconUrl;
    if (unchanged) delete state.siteEdits[current.id];
    else state.siteEdits[current.id] = edit;
    if (category === base.category) delete state.categoryOverrides[current.id];
    else state.categoryOverrides[current.id] = category;
  } else {
    const target = state.custom.find((s) => s.id === current.id);
    if (!target) return;
    target.name = name.slice(0, 80);
    target.url = u.href;
    target.domain = u.hostname.replace(/^www\./, '');
    target.fullTitle = target.name;
    target.iconUrl = iconUrl;
    if (category === target.category) delete state.categoryOverrides[target.id];
    else state.categoryOverrides[target.id] = category;
  }
  if (!save()) return;
  closeSiteEditor();
  buildNav();
  render();
  buildMoveSiteOptions();
  renderDeletedList();
  toast('网站信息已更新');
}
function restoreSiteInfo() {
  if (!editingSiteId || !isBuiltinSite(editingSiteId)) return;
  delete state.siteEdits[editingSiteId];
  if (!save()) return;
  const id = editingSiteId,
    site = rawSites().find((s) => s.id === id);
  if (site) openSiteEditor(site);
  buildNav();
  render();
  renderDeletedList();
  toast('已恢复原始名称和网址');
}
function updateCounts() {
  const sites = allSites(),
    snapshot = categorySnapshotV2136(),
    count = sites.length,
    catCount = snapshot.cats.length;
  const put = (id, value) => {
    const el = $(id),
      text = String(value);
    if (el && el.textContent !== text) el.textContent = text;
  };
  put('#allCount', count);
  put('#favCount', state.favorites.size);
  put('#recentCount', state.recents.length);
  put('#siteCount', count);
  put('#catCount', catCount);
  put('#deletedCount', state.hiddenSites.size + ' 个');
  if ($('#movedCount')) put('#movedCount', movedCount() + ' 个已调整');
  put('#categoryManageCount', catCount + ' 个分类');
  put('#compactSiteCount', count);
  updateNavCounts(categoryCountsV2136(sites, snapshot));
  window.refreshOpenManager?.();
}

/* V21.61 · Shared manager pagination helpers */
function managerPaginationMarkup(id, includeSize = false) {
  const sizeOptions = includeSize
    ? '<select class="manager-page-size" data-page-size aria-label="分类每页显示数量"><option value="auto" selected>自动适配</option><option value="8">每页 8 条</option><option value="12">每页 12 条</option><option value="16">每页 16 条</option><option value="20">每页 20 条</option></select>'
    : '';
  return `<nav class="manager-pagination" id="${id}" aria-label="分页导航">
    <span class="manager-pagination-summary" data-page-summary aria-live="polite">显示 0 / 0</span>
    <div class="manager-pagination-controls">
      ${sizeOptions}
      <button type="button" class="manager-page-btn" data-page-action="first" aria-label="首页" title="首页"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5v14m14-14-7 7 7 7"/></svg></button>
      <button type="button" class="manager-page-btn manager-page-prev" data-page-action="prev"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg><span>上一页</span></button>
      <label class="manager-page-jump"><input class="manager-page-input" type="number" min="1" max="1" value="1" inputmode="numeric" data-page-input aria-label="跳转到第几页"><span>/ <b data-page-total>1</b> 页</span></label>
      <button type="button" class="manager-page-btn" data-page-go>跳转</button>
      <button type="button" class="manager-page-btn manager-page-next" data-page-action="next"><span>下一页</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>
      <button type="button" class="manager-page-btn" data-page-action="last" aria-label="末页" title="末页"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 5v14M5 5l7 7-7 7"/></svg></button>
    </div>
  </nav>`;
}
function updateManagerPagination(pager, page, totalPages, startIndex, endIndex, total, noun) {
  if (!pager) return;
  const summary = pager.querySelector('[data-page-summary]');
  if (summary) summary.textContent = total ? `显示 ${startIndex + 1}–${endIndex} / ${total} ${noun}` : `显示 0 / 0 ${noun}`;
  const input = pager.querySelector('[data-page-input]');
  if (input) {
    input.value = String(page);
    input.max = String(totalPages);
    input.disabled = totalPages <= 1;
  }
  const totalNode = pager.querySelector('[data-page-total]');
  if (totalNode) totalNode.textContent = String(totalPages);
  const disabled = { first: page <= 1, prev: page <= 1, next: page >= totalPages, last: page >= totalPages };
  Object.entries(disabled).forEach(([key, value]) => {
    const button = pager.querySelector(`[data-page-action="${key}"]`);
    if (button) button.disabled = value;
  });
  const go = pager.querySelector('[data-page-go]');
  if (go) go.disabled = totalPages <= 1;
  pager.dataset.totalPages = String(totalPages);
}
function bindManagerPagination(pager, handlers = {}) {
  if (!pager || pager.dataset.paginationBound) return;
  pager.dataset.paginationBound = '1';
  pager.addEventListener('click', (event) => {
    const action = event.target.closest('[data-page-action]');
    if (action) {
      handlers.action?.(action.dataset.pageAction);
      return;
    }
    if (event.target.closest('[data-page-go]')) handlers.go?.(pager.querySelector('[data-page-input]')?.value);
  });
  pager.addEventListener('keydown', (event) => {
    if (event.target.matches('[data-page-input]') && event.key === 'Enter') {
      event.preventDefault();
      handlers.go?.(event.target.value);
    }
  });
  pager.addEventListener('change', (event) => {
    if (event.target.matches('[data-page-size]')) handlers.size?.(event.target.value);
  });
}
function managerVisiblePageCapacity(list, itemSelector, fallback = 20, reserve = 48, maxCount = 32) {
  const body = document.querySelector('#drawer .drawer-body'),
    drawer = document.getElementById('drawer');
  if (!body || !drawer || !list || !body.contains(list)) return fallback;
  const item = list.querySelector(itemSelector);
  if (!item) return fallback;
  const bodyRect = body.getBoundingClientRect(),
    drawerRect = drawer.getBoundingClientRect(),
    listRect = list.getBoundingClientRect();
  const visibleBottom = Math.min(bodyRect.bottom, drawerRect.bottom - 6);
  const visibleHeight = Math.max(0, visibleBottom - bodyRect.top);
  if (visibleHeight < 120) return fallback;
  const listTopContent = listRect.top - bodyRect.top + (body.scrollTop || 0);
  const bodyStyle = getComputedStyle(body),
    bottomPadding = Math.max(8, parseFloat(bodyStyle.paddingBottom) || 12);
  const listStyle = getComputedStyle(list),
    tracks = String(listStyle.gridTemplateColumns || '').trim();
  const columns = Math.max(1, tracks && tracks !== 'none' ? tracks.split(/\s+/).length : 1);
  const rowHeight = Math.max(1, item.getBoundingClientRect().height || fallback);
  const gap = Math.max(0, parseFloat(listStyle.rowGap) || parseFloat(listStyle.gap) || 7);
  const mobileReserve =
    window.matchMedia('(max-width:390px)').matches && list.id === 'categoryManagerList'
      ? 24
      : window.matchMedia('(max-width:560px)').matches
        ? 24
        : 0;
  const batch = document.getElementById('managerBatchBar');
  const batchReserve = batch?.classList.contains('show') ? (batch.getBoundingClientRect().height || 48) + 8 : 0;
  const remaining = Math.max(0, visibleHeight - listTopContent - bottomPadding - reserve - mobileReserve - batchReserve - 8);
  const rows = Math.max(1, Math.floor((remaining + gap) / (rowHeight + gap)));
  return Math.max(columns, Math.min(maxCount, rows * columns));
}

/* V13 categories · paginated, with full-order drag preservation */
function renderCategoryManager() {
  const box = $('#categoryManagerList');
  if (!box) return;
  const pagerState =
    window.__fxnavCategoryPager ||
    (window.__fxnavCategoryPager = { page: 1, mode: 'auto', pageSize: 12, totalPages: 1, fitQueued: false });
  const q = String($('#managerCategorySearch')?.value || '')
    .trim()
    .toLowerCase();
  const snapshot = categorySnapshotV2136();
  const counts = categoryCountsV2136(allSites(), snapshot);
  const cats = snapshot.cats.filter(
    (cat) =>
      !q ||
      String(cat.name).toLowerCase().includes(q) ||
      String(state.categoryTitleOverrides?.[cat.name] || '')
        .toLowerCase()
        .includes(q)
  );
  const count = $('#categoryManageCount');
  if (count) count.textContent = snapshot.cats.length + ' 个分类';
  const total = $('#managerCategoryTotal');
  if (total) total.textContent = `${cats.length} / ${snapshot.cats.length} 个分类`;

  const existingSize = $('#managerCategoryPageSize');
  const mode = existingSize?.value || pagerState.mode || 'auto';
  pagerState.mode = mode;
  const pageSize =
    mode === 'auto'
      ? managerVisiblePageCapacity(box, '.category-manager-item', 12, 48, 24)
      : Math.max(1, Math.min(20, Number(mode) || 12));
  pagerState.pageSize = pageSize;
  const totalPages = Math.max(1, Math.ceil(cats.length / pageSize));
  pagerState.totalPages = totalPages;
  pagerState.page = Math.max(1, Math.min(totalPages, Number(pagerState.page) || 1));
  const start = (pagerState.page - 1) * pageSize,
    end = Math.min(cats.length, start + pageSize);

  box.replaceChildren();
  cats.slice(start, end).forEach((cat) => {
    const row = document.createElement('div');
    row.className = 'category-manager-item';
    row.draggable = true;
    row.dataset.category = cat.name;
    const drag = document.createElement('span');
    drag.className = 'category-drag';
    drag.textContent = '⠿';
    drag.title = '拖动调整分类顺序';
    drag.setAttribute('aria-label', '拖动排序');
    const icon = document.createElement('span');
    icon.className = 'category-manager-icon';
    renderCategoryIcon(icon, cat.icon);
    const copy = document.createElement('div');
    copy.className = 'category-manager-copy';
    const b = document.createElement('b');
    b.textContent = cat.name;
    const sm = document.createElement('small');
    sm.textContent = `${counts.get(cat.name) || 0} 个网站`;
    copy.append(b, sm);
    const actions = document.createElement('div');
    actions.className = 'category-manager-actions';
    const iconBtn = document.createElement('button');
    iconBtn.type = 'button';
    iconBtn.className = 'cat-mini';
    iconBtn.innerHTML =
      '<svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m3 17 5-5 4 4 4-5 5 6"/></svg>';
    iconBtn.setAttribute('aria-label', '修改分类图标');
    iconBtn.title = '修改分类图标';
    iconBtn.onclick = () => editCategoryIcon(cat);
    actions.append(iconBtn);
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'cat-mini danger';
    del.innerHTML =
      '<svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7"/></svg>';
    del.setAttribute('aria-label', '删除分类');
    del.title = '先迁移该分类下的网站，不会删除网站';
    del.onclick = () => deleteCategorySafelyV1932(cat.name);
    actions.append(del);
    row.append(drag, icon, copy, actions);
    bindCategoryDrag(row);
    box.append(row);
  });
  if (!cats.length) box.innerHTML = '<div class="manager-empty">没有找到符合条件的分类。</div>';

  let pager = $('#managerCategoryPagination');
  if (!pager) {
    box.insertAdjacentHTML('afterend', managerPaginationMarkup('managerCategoryPagination'));
    pager = $('#managerCategoryPagination');
  } else if (pager.previousElementSibling !== box) box.after(pager);
  if (pager && !pager.dataset.paginationBound) {
    bindManagerPagination(pager, {
      action: (action) => {
        const current = pagerState.page,
          max = pagerState.totalPages;
        pagerState.page =
          action === 'first'
            ? 1
            : action === 'last'
              ? max
              : action === 'prev'
                ? Math.max(1, current - 1)
                : Math.min(max, current + 1);
        const body = document.querySelector('#drawer .drawer-body');
        if (body) body.scrollTop = 0;
        renderCategoryManager();
      },
      go: (value) => {
        const n = Number.parseInt(value, 10);
        if (!Number.isFinite(n)) return;
        pagerState.page = Math.max(1, Math.min(pagerState.totalPages, n));
        const body = document.querySelector('#drawer .drawer-body');
        if (body) body.scrollTop = 0;
        renderCategoryManager();
      },
      size: (value) => {
        pagerState.mode = value;
        pagerState.page = 1;
        renderCategoryManager();
      },
    });
  }
  const sizeSelect = $('#managerCategoryPageSize');
  if (sizeSelect) {
    if (sizeSelect.value !== mode) sizeSelect.value = mode;
    if (!sizeSelect.dataset.fitBound) {
      sizeSelect.dataset.fitBound = '1';
      sizeSelect.addEventListener('change', () => {
        pagerState.mode = sizeSelect.value;
        pagerState.page = 1;
        const body = document.querySelector('#drawer .drawer-body');
        if (body) body.scrollTop = 0;
        renderCategoryManager();
      });
    }
  }
  updateManagerPagination(pager, pagerState.page, totalPages, start, end, cats.length, '个分类');

  window.__fxnavRefreshCategoryPagination = () => {
    const currentPager = $('#managerCategoryPagination'),
      select = $('#managerCategoryPageSize');
    if (!currentPager || select?.value !== 'auto') return;
    const next = managerVisiblePageCapacity(box, '.category-manager-item', 12, 48, 24);
    if (next !== pagerState.pageSize) {
      pagerState.pageSize = next;
      renderCategoryManager();
    }
  };
  if (!pagerState.fitQueued) {
    pagerState.fitQueued = true;
    requestAnimationFrame(() => {
      pagerState.fitQueued = false;
      if (document.querySelector('.manager-tab.active')?.dataset.tab === 'categories')
        window.__fxnavRefreshCategoryPagination?.();
    });
  }
}
function addCustomCategory() {
  const name = $('#newCategoryName').value.trim().slice(0, 24),
    iconResult = normalizeCategoryIconInput($('#newCategoryGlyph').value);
  if (!name) return alert('请输入分类名称');
  if (categoryByName(name)) return alert('这个分类已经存在');
  if (!iconResult.ok) return alert(iconResult.error);
  const icon = iconResult.value;
  state.customCategories.push({ name, icon });
  state.categoryOrder.push(name);
  if (!save()) {
    state.customCategories = state.customCategories.filter((c) => c.name !== name);
    state.categoryOrder = state.categoryOrder.filter((n) => n !== name);
    return;
  }
  if (window.__fxnavCategoryPager) window.__fxnavCategoryPager.page = Number.MAX_SAFE_INTEGER;
  $('#newCategoryName').value = '';
  $('#newCategoryGlyph').value = '';
  updateNewCategoryGlyphPreview();
  const panel = $('#managerCategoryCreatePanel'),
    trigger = $('#managerCategoryAdd');
  if (panel) panel.hidden = true;
  if (trigger) {
    trigger.setAttribute('aria-expanded', 'false');
    trigger.textContent = '＋ 新增分类';
  }
  refreshCategoryUI();
  toast(`已新增分类「${name}」`);
}
function editCategoryIcon(cat) {
  openCategoryIconEditor(cat);
}
function openCategoryIconEditor(cat) {
  if (!cat) return;
  editingCategoryIconName = cat.name;
  categoryIconEditorReturnFocus = document.activeElement;
  $('#categoryIconEditorTitle').textContent = `修改「${cat.name}」图标`;
  $('#categoryIconEditorInput').value = cat.icon || '•';
  updateCategoryIconEditorPreview();
  const backdrop = $('#categoryIconEditorBackdrop');
  backdrop.classList.add('show');
  backdrop.setAttribute('aria-hidden', 'false');
  setTimeout(() => $('#categoryIconEditorInput')?.focus(), 30);
}
function closeCategoryIconEditor() {
  const backdrop = $('#categoryIconEditorBackdrop');
  if (!backdrop) return;
  backdrop.classList.remove('show');
  backdrop.setAttribute('aria-hidden', 'true');
  editingCategoryIconName = '';
  const target = categoryIconEditorReturnFocus;
  categoryIconEditorReturnFocus = null;
  if (target?.isConnected) setTimeout(() => target.focus({ preventScroll: true }), 0);
}
function updateCategoryIconEditorPreview() {
  const preview = $('#categoryIconEditorPreview');
  if (preview) renderCategoryIcon(preview, $('#categoryIconEditorInput')?.value || '•');
}
function saveCategoryIconEditor() {
  const cat = categoryByName(editingCategoryIconName);
  if (!cat) {
    closeCategoryIconEditor();
    return;
  }
  const result = normalizeCategoryIconInput($('#categoryIconEditorInput').value);
  if (!result.ok) {
    alert(result.error);
    return;
  }
  if (cat.builtin) state.categoryIconOverrides[cat.name] = result.value;
  else {
    const item = state.customCategories.find((c) => c.name === cat.name);
    if (item) item.icon = result.value;
  }
  if (!save()) return;
  closeCategoryIconEditor();
  refreshCategoryUI();
  toast('分类图标已更新');
}

/* V19.32: deleting categories is a data migration, never a website deletion.
   D1 deletion of built-in categories requires an explicitly marked server transaction. */
const pendingBuiltinCategoryDeletesV1932 = new Set();
async function deleteCategorySafelyV1932(name) {
  if (!AUTH_V161?.authenticated || !V17?.ready || V17?.suppress) {
    toast('D1 未就绪，禁止删除分类；请先登录并等待 D1 已同步');
    return;
  }
  const categories = allCategories();
  const cat = categories.find((c) => c.name === name);
  if (!cat) return;
  const target = categories.find((c) => c.name !== name)?.name;
  if (!target) {
    toast('必须保留至少一个分类');
    return;
  }
  const affected = rawSites().filter((site) => effectiveCategory(site) === name);
  const confirmation = `删除分类「${window.categoryDisplayNameV18?.(name) || name}」？

${affected.length} 个网站（包括隐藏的网站）将迁移到「${window.categoryDisplayNameV18?.(target) || target}」；不会删除网站、收藏或图标。

操作将写入 D1，其他设备同步后生效。`;
  if (!(await uiConfirmV1821(confirmation))) return;
  // A locally stored checkpoint lets us restore the state when the local write fails.
  const backup = {
    cats: [...CATEGORIES],
    customCats: state.customCategories.map((c) => ({ ...c })),
    order: [...state.categoryOrder],
    icons: { ...state.categoryIconOverrides },
    overrides: { ...state.categoryOverrides },
    custom: state.custom.map((site) => ({ ...site })),
    siteOrder: { ...state.siteOrder },
    filter: state.filter,
    titles: { ...(state.categoryTitleOverrides || {}) },
  };
  for (const site of affected) {
    if (isBuiltinSite(site.id)) state.categoryOverrides[site.id] = target;
    else {
      const original = state.custom.find((x) => x.id === site.id);
      if (original) original.category = target;
      delete state.categoryOverrides[site.id];
    }
  }
  for (const [id, oldCategory] of Object.entries(state.categoryOverrides))
    if (oldCategory === name) state.categoryOverrides[id] = target;
  // Preserve relative site ordering as much as possible when merging categories.
  const oldList = Array.isArray(state.siteOrder[name]) ? state.siteOrder[name] : [];
  const targetList = Array.isArray(state.siteOrder[target]) ? state.siteOrder[target] : [];
  state.siteOrder[target] = [...new Set([...targetList, ...oldList])];
  delete state.siteOrder[name];
  CATEGORIES = CATEGORIES.filter((c) => c.name !== name);
  state.customCategories = state.customCategories.filter((c) => c.name !== name);
  state.categoryOrder = state.categoryOrder.filter((n) => n !== name);
  delete state.categoryIconOverrides[name];
  if (state.categoryTitleOverrides) delete state.categoryTitleOverrides[name];
  if (state.filter === name) state.filter = 'all';
  if (cat.builtin) pendingBuiltinCategoryDeletesV1932.add(name);
  if (!save()) {
    CATEGORIES = backup.cats;
    state.customCategories = backup.customCats;
    state.categoryOrder = backup.order;
    state.categoryIconOverrides = backup.icons;
    state.categoryOverrides = backup.overrides;
    state.custom = backup.custom;
    state.siteOrder = backup.siteOrder;
    state.filter = backup.filter;
    state.categoryTitleOverrides = backup.titles;
    pendingBuiltinCategoryDeletesV1932.delete(name);
    return;
  }
  try {
    const titleStore = 'fxnav_category_title_overrides_v18';
    STORE.set(titleStore, JSON.stringify(state.categoryTitleOverrides || {}));
  } catch {}
  refreshCategoryUI();
  toast(`分类已移除，${affected.length} 个网站转到保留分类；D1 保存中`);
}
function refreshCategoryUI() {
  buildNav();
  buildCategorySelect();
  buildMoveCategorySelect();
  buildMoveSiteOptions();
  renderCategoryManager();
  render();
  if (editingSiteId) {
    const s = rawSites().find((x) => x.id === editingSiteId);
    if (s) fillCategorySelect($('#editSiteCategory'), effectiveCategory(s));
  }
}
function bindCategoryDrag(row) {
  row.addEventListener('dragstart', (e) => {
    draggedCategoryName = row.dataset.category;
    row.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', draggedCategoryName);
  });
  row.addEventListener('dragend', () => {
    row.classList.remove('dragging');
    draggedCategoryName = '';
  });
  row.addEventListener('dragover', (e) => {
    if (!draggedCategoryName || draggedCategoryName === row.dataset.category) return;
    e.preventDefault();
    const box = $('#categoryManagerList'),
      moving = [...box.children].find((x) => x.dataset.category === draggedCategoryName);
    if (!moving) return;
    const r = row.getBoundingClientRect();
    box.insertBefore(moving, e.clientY < r.top + r.height / 2 ? row : row.nextSibling);
  });
  row.addEventListener('drop', (e) => {
    if (!draggedCategoryName) return;
    e.preventDefault();
    const box = $('#categoryManagerList'),
      visible = [...box.querySelectorAll('.category-manager-item')].map((x) => x.dataset.category),
      visibleSet = new Set(visible),
      full = allCategories().map((c) => c.name),
      slots = full.map((name, index) => (visibleSet.has(name) ? index : -1)).filter((index) => index >= 0);
    slots.forEach((slot, index) => {
      if (visible[index]) full[slot] = visible[index];
    });
    state.categoryOrder = full;
    save();
    refreshCategoryUI();
  });
}

function toggleSortModeForAdmin() {
  state.sortMode = !state.sortMode;
  render();
  toast(state.sortMode ? '排序模式：拖动卡片可排序，也可拖到其他分类' : '排序已完成');
}
async function resetSiteOrder() {
  if (!Object.keys(state.siteOrder).length) return toast('当前没有自定义网站排序');
  if (!(await uiConfirmV1821('恢复所有网站的默认排序？\\n\\n分类移动不会受影响。'))) return;
  state.siteOrder = {};
  save();
  render();
  toast('网站排序已恢复');
}
function resetCategoryOrder() {
  state.categoryOrder = [...CATEGORIES.map((c) => c.name), ...state.customCategories.map((c) => c.name)];
  if (!save()) return;
  refreshCategoryUI();
  toast('分类排序已恢复');
}

/* V13 context menu */
function buildAdminCategoryContext(site) {
  const menu = $('#categoryContext');
  menu.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'context-head';
  const iconWrap = createContextHeadIconV187(site);
  const copy = document.createElement('div');
  copy.className = 'context-head-copy';
  const name = document.createElement('div');
  name.className = 'context-head-name';
  name.textContent = site.name;
  const cat = document.createElement('div');
  cat.className = 'context-head-category';
  cat.textContent = `当前分类：${categoryTitle(effectiveCategory(site))}`;
  copy.append(name, cat);
  head.append(iconWrap, copy);
  const label = document.createElement('div');
  label.className = 'context-label';
  label.textContent = '移动到分类';
  const grid = document.createElement('div');
  grid.className = 'context-grid';
  const current = effectiveCategory(site);
  allCategories().forEach((c) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'context-item' + (c.name === current ? ' current' : '');
    const ci = document.createElement('span');
    ci.className = 'context-cat-icon';
    renderCategoryIcon(ci, c.icon || '•');
    const cn = document.createElement('span');
    cn.className = 'context-cat-name';
    cn.textContent = categoryTitle(c.name);
    btn.append(ci, cn);
    if (c.name === current) {
      const check = document.createElement('span');
      check.className = 'context-check';
      check.textContent = '✓';
      btn.append(check);
    }
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      applyContextCategory(site, c.name);
    };
    grid.append(btn);
  });
  const footer = document.createElement('div');
  footer.className = 'context-footer';
  const restore = document.createElement('button');
  restore.type = 'button';
  restore.className = 'context-restore';
  restore.textContent = `恢复默认：${categoryTitle(site.category)}`;
  restore.hidden = !state.categoryOverrides[site.id];
  restore.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    restoreContextCategory(site);
  };
  const tip = document.createElement('span');
  tip.className = 'context-tip';
  tip.textContent = '右键 / 长按管理';
  footer.append(restore, tip);
  const tools = document.createElement('div');
  tools.className = 'context-tools';
  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'context-tool edit-site';
  editBtn.innerHTML = '<span class="context-tool-icon">✎</span><span>编辑网站信息</span>';
  editBtn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    openSiteEditor(site);
  };
  const iconBtn = document.createElement('button');
  iconBtn.type = 'button';
  iconBtn.className = 'context-tool';
  iconBtn.innerHTML = '<span class="context-tool-icon">▧</span><span>自定义图标</span>';
  iconBtn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    chooseContextIcon(site);
  };
  const resetIcon = document.createElement('button');
  resetIcon.type = 'button';
  resetIcon.className = 'context-tool';
  resetIcon.hidden = !(site._customIcon || state.iconOverrides[site.id]);
  if (resetIcon.hidden) iconBtn.classList.add('full');
  resetIcon.innerHTML = '<span class="context-tool-icon">↺</span><span>恢复默认图标</span>';
  resetIcon.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    resetContextIcon(site);
  };
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'context-tool copy-url';
  copyBtn.innerHTML = '<span class="context-tool-icon">⧉</span><span>复制网址</span>';
  copyBtn.onclick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(site.url);
      closeCategoryContext();
      toast('网址已复制');
    } catch {
      await uiPromptV1821('复制网址', site.url);
    }
  };
  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'context-tool danger full';
  deleteBtn.innerHTML = '<span class="context-tool-icon">×</span><span>删除网站</span>';
  deleteBtn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    deleteContextSite(site);
  };
  tools.append(editBtn, iconBtn, resetIcon, copyBtn, deleteBtn);
  menu.append(head, label, grid, footer, tools);
}

/* ===================== V17 · Data Driven Runtime ===================== */

/* V19.32 · One canonical glass-preference schema on the existing D1 settings channel.
 * The background image itself remains local in IndexedDB; only three numeric controls sync. */
const LIQUID_UI_SYNC_KEY = '__fxnavLiquidUI_v1927';
const LIQUID_UI_LOCAL_KEY = 'fxnav_liquid_ui_profile_v1927';
const LIQUID_UI_LEGACY_SYNC_KEY = '__fxnavLiquidUI_v1926';
const LIQUID_UI_LEGACY_LOCAL_KEY = 'fxnav_liquid_ui_profile_v1926';
function normalizeLiquidPrefsV1927(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const clamp = (val, min, max, def) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : def;
  };
  return {
    opacity: clamp(value.opacity, 0, 100, 32),
    clarity: clamp(value.clarity, 0, 100, 78),
    edge: clamp(value.edge, 0, 40, 8),
    updatedAt: Math.max(0, Number(value.updatedAt) || 0),
  };
}
function migrateLiquidPrefsV1926(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const opacity = Number(value.opacity),
    clarity = Number(value.clarity),
    edge = Number(value.edge);
  if (!Number.isFinite(opacity) && !Number.isFinite(clarity) && !Number.isFinite(edge)) return null;
  return normalizeLiquidPrefsV1927({
    opacity: Number.isFinite(opacity) ? opacity : 32,
    clarity: Number.isFinite(clarity) ? clarity : 78,
    edge: Number.isFinite(edge) ? Math.round(edge * 0.4) : 8,
    updatedAt: value.updatedAt || 0,
  });
}
function localLiquidPrefsV1927() {
  try {
    const current = normalizeLiquidPrefsV1927(JSON.parse(localStorage.getItem(LIQUID_UI_LOCAL_KEY) || 'null'));
    if (current) return current;
  } catch {}
  try {
    const previous = migrateLiquidPrefsV1926(JSON.parse(localStorage.getItem(LIQUID_UI_LEGACY_LOCAL_KEY) || 'null'));
    if (previous) {
      localStorage.setItem(LIQUID_UI_LOCAL_KEY, JSON.stringify(previous));
      return previous;
    }
  } catch {}
  /* One-time migration from the earlier independent slider keys. */
  try {
    const a = localStorage.getItem('fxnav_liquid_glass_opacity_v1913');
    const b = localStorage.getItem('fxnav_liquid_glass_clarity_v1923');
    const c = localStorage.getItem('fxnav_liquid_glass_edge_strength_v1922');
    if (a !== null || b !== null || c !== null) {
      const oldOpacity = a === null ? 32 : Number(a);
      const migrated = normalizeLiquidPrefsV1927({
        opacity: a === null ? 32 : oldOpacity <= 42 ? Math.round((oldOpacity / 42) * 100) : oldOpacity,
        clarity: b === null ? 78 : Number(b),
        edge: c === null ? 8 : Math.round(Number(c) * 0.4),
        updatedAt: 0,
      });
      localStorage.setItem(LIQUID_UI_LOCAL_KEY, JSON.stringify(migrated));
      return migrated;
    }
  } catch {}
  return null;
}
function writeLiquidPrefsV1927(value, refresh = true) {
  const clean = normalizeLiquidPrefsV1927(value);
  if (!clean) return;
  try {
    localStorage.setItem(LIQUID_UI_LOCAL_KEY, JSON.stringify(clean));
  } catch {}
  if (refresh) window.__fxLiquidRefreshV1927?.();
}
/* V19.84: Save the two visible glass sliders as administrator D1 UI settings.
 * Legacy per-browser keys migrate once; an existing cloud value wins over legacy
 * values because older versions never recorded edit timestamps. */
const LIQUID_MATERIAL_SYNC_KEY_V1984 = '__fxnavLiquidMaterial_v1984';
const LIQUID_MATERIAL_LOCAL_KEY_V1984 = 'fxnav_liquid_material_profile_v1984';
const LIQUID_TINT_LEGACY_KEY_V1984 = 'fxnav_liquid_tint_v1938';
const LIQUID_BLUR_LEGACY_KEY_V1984 = 'fxnav_liquid_blur_v1947';
function normalizeLiquidMaterialV1984(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (!Number.isFinite(Number(value.tint)) || !Number.isFinite(Number(value.blurClarity))) return null;
  const clamp = (n) => Math.max(0, Math.min(100, Math.round(Number(n))));
  return {
    tint: clamp(value.tint),
    blurClarity: clamp(value.blurClarity),
    updatedAt: Math.max(0, Number(value.updatedAt) || 0),
  };
}
function localLiquidMaterialV1984() {
  try {
    const current = normalizeLiquidMaterialV1984(
      JSON.parse(localStorage.getItem(LIQUID_MATERIAL_LOCAL_KEY_V1984) || 'null')
    );
    if (current) return current;
  } catch {}
  try {
    const tint = localStorage.getItem(LIQUID_TINT_LEGACY_KEY_V1984);
    const blur = localStorage.getItem(LIQUID_BLUR_LEGACY_KEY_V1984);
    if (tint !== null || blur !== null)
      return normalizeLiquidMaterialV1984({
        tint: tint !== null ? tint : 45,
        blurClarity: blur !== null ? blur : 45,
        updatedAt: 0,
      });
  } catch {}
  return null;
}
function writeLiquidMaterialV1984(value, apply = true) {
  const clean = normalizeLiquidMaterialV1984(value);
  if (!clean) return false;
  try {
    localStorage.setItem(LIQUID_MATERIAL_LOCAL_KEY_V1984, JSON.stringify(clean));
    localStorage.setItem(LIQUID_TINT_LEGACY_KEY_V1984, String(clean.tint));
    localStorage.setItem(LIQUID_BLUR_LEGACY_KEY_V1984, String(clean.blurClarity));
  } catch {}
  if (apply) window.__fxLiquidMaterialApplyV1984?.(clean);
  return true;
}
let liquidMaterialPushTimerV1984 = 0;
window.__fxLiquidMaterialChangedV1984 = function (value) {
  const clean = normalizeLiquidMaterialV1984({ ...value, updatedAt: Date.now() });
  if (!clean || !writeLiquidMaterialV1984(clean, false)) return;
  const stats = getUsageStatsV157();
  stats[LIQUID_MATERIAL_SYNC_KEY_V1984] = clean;
  STORE.set('fxnav_usage_stats_v157', JSON.stringify(stats));
  clearTimeout(liquidMaterialPushTimerV1984);
  // The browser can save locally without login. Only an authenticated administrator
  // may schedule D1 writes; never post on behalf of a public visitor.
  liquidMaterialPushTimerV1984 = setTimeout(() => {
    if (AUTH_V161.authenticated && V17.ready && !V17.suppress && !V17.conflict) window.__fxCloudSchedulePush?.();
  }, 450);
};

const V17_API = '/api/data';
const V17_CACHE_KEY = 'fxnav_v17_bootstrap_cache';
const V17_CONFLICT_KEY_V1971 = 'fxnav_sync_conflict_v1971';
const V17_PENDING_KEY_V1985 = 'fxnav_pending_d1_write_v1985';
const V17 = {
  revision: 0,
  ready: false,
  syncing: false,
  suppress: false,
  pushTimer: 0,
  retryTimer: 0,
  lastSnapshot: '',
  pullTimer: 0,
  lastWriteRows: 0,
  lastPullAt: 0,
  lastSuccessAt: 0,
  lastFailureAt: 0,
  lastError: '',
  pullInFlight: false,
  resumeInFlight: false,
  kvAvailable: null,
  conflict: !!STORE.get(V17_CONFLICT_KEY_V1971),
  networkFailures: 0,
  nextRetryAt: 0,
  pushQueued: false,
  pushQueuedForce: false,
  lastStatus: '',
};
window.V17 = V17;

const V17_REQUEST_TIMEOUTS = {
  healthz: 60000,
  bootstrap: 60000,
  sync: 45000,
  backups: 20000,
  'disaster-backup': 90000,
  'disaster-restore': 120000,
  maintenance: 25000,
  'refresh-icons': 45000,
};
function v17TimeoutFor(mode, method) {
  if (mode === 'sync' && method === 'POST') return V17_REQUEST_TIMEOUTS.sync;
  return V17_REQUEST_TIMEOUTS[mode] || 25000;
}
function noteV17NetworkFailure(err) {
  const status = Number(err?.status) || 0;
  V17.lastFailureAt = Date.now();
  V17.lastError = String(err?.message || '网络请求失败').slice(0, 240);
  window.__fxnavNotifyD1StatusV2002?.();
  if (status && status < 500 && status !== 408 && status !== 429) return 0;
  V17.networkFailures = Math.min(6, (Number(V17.networkFailures) || 0) + 1);
  const retryAfter = Math.max(0, Number(err?.retryAfter) || 0) * 1000;
  const delay = Math.max(retryAfter, Math.min(60000, 5000 * Math.pow(2, V17.networkFailures - 1)));
  V17.nextRetryAt = Date.now() + delay;
  return delay;
}
function noteV17NetworkSuccess() {
  V17.networkFailures = 0;
  V17.nextRetryAt = 0;
  V17.lastSuccessAt = Date.now();
  V17.lastError = '';
  if (V17.retryTimer) {
    clearTimeout(V17.retryTimer);
    V17.retryTimer = 0;
  }
  window.__fxnavNotifyD1StatusV2002?.();
}
function isV17TransientFailure(err) {
  const s = Number(err?.status) || 0;
  return !s || s === 408 || s === 429 || s >= 500;
}
function scheduleV17RetryV206() {
  if (!navigator.onLine || !AUTH_V161.authenticated || V17.conflict) return;
  if (V17.retryTimer) clearTimeout(V17.retryTimer);
  const delay = Math.max(1000, (Number(V17.nextRetryAt) || Date.now() + 5000) - Date.now());
  V17.retryTimer = setTimeout(async () => {
    V17.retryTimer = 0;
    if (!navigator.onLine || !AUTH_V161.authenticated || V17.conflict) return;
    await recoverV17OnResumeV206({ forceAuth: true, forcePull: true });
  }, delay);
}
function promotePendingV206() {
  if (V17.conflict) return true;
  if (V17.syncing || (V17.ready && AUTH_V161.authenticated)) return false;
  const pending = parseStored(V17_PENDING_KEY_V1985, null);
  if (!pending?.snapshot || !Array.isArray(pending.snapshot.sites) || !Array.isArray(pending.snapshot.categories))
    return false;
  const record = {
    createdAt: pending.createdAt || new Date().toISOString(),
    baseRevision: Number(pending.baseRevision) || 0,
    serverRevision: 0,
    snapshot: pending.snapshot,
    baseline: pending.baseline || null,
    kind: 'pending',
    error: '检测到上次关闭页面前尚未确认写入的本地修改',
  };
  STORE.set(V17_CONFLICT_KEY_V1971, JSON.stringify(record));
  V17.conflict = true;
  clearTimeout(V17.pushTimer);
  V17.pushTimer = 0;
  return true;
}
function v17Query(mode, extra = {}) {
  const u = new URL(V17_API, location.origin);
  u.searchParams.set('mode', mode);
  for (const [k, v] of Object.entries(extra || {})) if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
  return u.pathname + u.search;
}
async function v17Request(mode, method = 'GET', body = null, extra = {}) {
  const timeoutMs = v17TimeoutFor(mode, method),
    controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const opts = {
    method,
    headers: { Accept: 'application/json' },
    credentials: 'include',
    cache: 'no-store',
    signal: controller.signal,
  };
  if (body !== null && body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  try {
    const track =
      ['healthz', 'bootstrap', 'sync'].includes(mode) && (V17.lastStatus === 'syncing' || V17.pullInFlight || V17.syncing);
    if (track)
      window.FXSync26?.set(
        'syncing',
        2,
        mode === 'healthz' ? '等待云端版本检查' : mode === 'bootstrap' ? '等待云端目录返回' : '等待云端写入确认'
      );
    const res = await fetch(v17Query(mode, extra), opts);
    let data = null;
    try {
      data = await res.json();
    } catch {}
    if (!res.ok) {
      const err = new Error(data?.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.payload = data;
      err.retryAfter = Number(res.headers.get('Retry-After')) || 0;
      throw err;
    }
    if (!data || typeof data !== 'object') throw new Error('服务器返回了无效的同步数据。');
    if (track) window.FXSync26?.set('syncing', 3, '校验云端返回的数据');
    return data;
  } catch (err) {
    if (controller.signal.aborted || err?.name === 'AbortError') {
      const timeout = new Error(
        `D1 请求超时（${Math.round(timeoutMs / 1000)} 秒）。本机待同步修改已保留，网络恢复后会继续检查。`
      );
      timeout.status = 408;
      timeout.code = 'FXNAV_TIMEOUT';
      timeout.cause = err;
      throw timeout;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
function dataUrlToBlobV17(dataUrl) {
  const m = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/);
  if (!m) throw new Error('图标数据无效');
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] });
}
async function uploadDataUrlIconV17(siteId, dataUrl) {
  const blob = dataUrlToBlobV17(dataUrl);
  if (blob.size > 1024 * 1024) throw new Error('图标不能超过 1MB');
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(v17Query('upload-icon', { site: siteId }), {
      method: 'POST',
      body: blob,
      headers: { 'Content-Type': blob.type || 'image/webp' },
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
    });
    let data = null;
    try {
      data = await res.json();
    } catch {}
    if (!res.ok || data?.ok !== true) {
      const error =
        data?.error ||
        (res.status === 401
          ? '管理员登录已失效'
          : res.status === 404
            ? 'D1 中尚不存在该网站，请先完成保存'
            : `KV 图标上传失败 (HTTP ${res.status})`);
      const e = new Error(error);
      e.status = res.status;
      throw e;
    }
    return data;
  } catch (err) {
    if (controller.signal.aborted || err?.name === 'AbortError') {
      const e = new Error('图标上传超时；请稍后检查图标是否已经写入 D1/KV，再决定是否重试。');
      e.status = 408;
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
// V19.68: D1 must contain a site before its KV icon can be uploaded.
async function ensureIconSiteCommittedV1966() {
  if (!AUTH_V161.authenticated) throw new Error('请先登录管理员账号');
  if (V17.conflict) throw new Error('存在尚未解决的 D1 数据冲突，请先处理冲突后再修改图标。');
  if (!V17.ready || V17.cachedOffline || !navigator.onLine) throw new Error('D1 尚未连接，图标上传已取消');
  for (let i = 0; i < 125 && V17.syncing; i++) await new Promise((resolve) => setTimeout(resolve, 160));
  if (V17.syncing) throw new Error('D1 同步仍在进行，请稍后再试');
  if (JSON.stringify(makeV17Snapshot()) !== V17.lastSnapshot) {
    clearTimeout(V17.pushTimer);
    if (!(await pushV17({ force: true }))) throw new Error('网站记录未成功保存至 D1，图标上传已取消');
  }
}
async function confirmIconFromD1V1966(siteId, shouldBeCustom) {
  const payload = await v17Request('bootstrap');
  if (payload?.access === 'guest' || payload?.authenticated === false) {
    showLoginGateV161('管理员会话已过期，请重新登录后确认图标同步。');
    throw new Error('管理员会话已过期，图标已提交但当前页面尚未刷新。');
  }
  const row = (Array.isArray(payload?.sites) ? payload.sites : []).find((r) => String(r.id) === String(siteId));
  if (!row) throw new Error('D1 未找到该网站，无法确认图标上传');
  if (Boolean(row.has_custom_icon) !== Boolean(shouldBeCustom)) throw new Error('D1 尚未确认图标变更，请刷新后再检查');
  // A full bootstrap must never overwrite edits made while the icon request was in flight.
  const localDirty =
    AUTH_V161.authenticated &&
    V17.ready &&
    (V17.syncing || !!parseStored(V17_PENDING_KEY_V1985, null) || JSON.stringify(makeV17Snapshot()) !== V17.lastSnapshot);
  if (!localDirty) {
    if (!applyBootstrapV17(payload)) throw new Error('图标已写入 D1，但页面刷新失败');
  } else {
    // Leave the local edit queue untouched. The revision poll will fetch this
    // icon pointer and safely rebase any independent local edits.
    V17.lastPullAt = 0;
  }
  return row;
}
function warmNavPublicIconsV2225(payload) {
  if (!navigator.serviceWorker || !Array.isArray(payload?.sites)) return;
  const urls = payload.sites.filter((r) => !Number(r.is_deleted)).map(v17IconUrl);
  navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage({ type: 'warm-public-media', urls })).catch(() => {});
}
function v17IconUrl(row) {
  const stamp = row.icon_version || row.iconVersion || row.updated_at || row.updatedAt || Date.now();
  return `/api/data?mode=icon&site=${encodeURIComponent(row.id)}&v=${encodeURIComponent(stamp)}`;
}
function loadNavigationRows(cats, rows) {
  const byOrder = (a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
  CATEGORIES = cats
    .filter((c) => Number(c.is_builtin) !== 0)
    .sort(byOrder)
    .map((c) => ({ name: c.name, icon: c.icon || '•', count: 0 }));
  state.customCategories = cats
    .filter((c) => Number(c.is_builtin) === 0)
    .sort(byOrder)
    .map((c) => ({ name: c.name, icon: c.icon || '•' }));
  state.categoryOrder = cats
    .slice()
    .sort(byOrder)
    .map((c) => c.name);
  state.categoryIconOverrides = {};
  state.categoryOverrides = {};
  state.siteEdits = {};
  state.iconOverrides = {};
  const mapRow = (r) => ({
    id: r.id,
    name: r.name,
    url: r.url,
    category: r.category_name,
    domain: r.domain || safeDomain(r.url),
    fullTitle: r.full_title || r.name,
    icon: '',
    iconUrl: v17IconUrl(r),
    _sourceIconUrl: r.icon_url || '',
    _customIcon: !!(r.has_custom_icon || r.icon_key),
    _v17Updated: r.updated_at || '',
  });
  BUILTIN_SITES = rows.filter((r) => Number(r.is_custom) === 0).map(mapRow);
  state.custom = rows.filter((r) => Number(r.is_custom) !== 0).map(mapRow);
  state.hiddenSites = new Set(rows.filter((r) => Number(r.is_deleted) !== 0).map((r) => r.id));
  const grouped = Object.create(null);
  rows
    .slice()
    .sort(byOrder)
    .forEach((r) => {
      (grouped[r.category_name] ??= []).push(r.id);
    });
  state.siteOrder = grouped;
}
function applyBootstrapV17(payload, { cache = true, guestActivity = null } = {}) {
  if (
    !payload?.ok ||
    !Array.isArray(payload.categories) ||
    !Array.isArray(payload.sites) ||
    !payload.categories.length ||
    !Number.isSafeInteger(Number(payload.revision)) ||
    payload.sites.some((r) => !r?.id || !r?.url || !r?.category_name)
  )
    return false;
  V17.kvAvailable = typeof payload.kv === 'boolean' ? payload.kv : null;
  V17.suppress = true;
  try {
    const cats = Array.isArray(payload.categories) ? payload.categories : [];
    const rows = Array.isArray(payload.sites) ? payload.sites : [];
    const settings = payload.settings && typeof payload.settings === 'object' ? payload.settings : {};
    const titles = settings.categoryTitles;
    state.categoryTitleOverrides = titles && typeof titles === 'object' && !Array.isArray(titles) ? { ...titles } : {};
    if (!guestActivity)
      state.duplicateIgnoreKeys = new Set(Array.isArray(settings.duplicateIgnoreKeys) ? settings.duplicateIgnoreKeys : []);
    loadNavigationRows(cats, rows);
    state.favorites = guestActivity?.favorites ?? new Set(rows.filter((r) => Number(r.is_favorite) !== 0).map((r) => r.id));
    if (guestActivity) state.hiddenSites.clear();
    state.recents = guestActivity?.recents ?? (Array.isArray(settings.recents) ? settings.recents : []);
    // Admin theme is an account preference: read D1 before rendering. Guest themes remain device-local.
    if (
      payload.access !== 'guest' &&
      payload.authenticated !== false &&
      ['dark', 'light', 'neon', 'liquid', 'frosted'].includes(settings.theme)
    ) {
      window.__FXNAV_ACCOUNT_THEME__ = settings.theme;
      STORE.set(KEYS.theme, settings.theme);
      if (!window.__FXNAV_STUDIO_ENTRY__) document.documentElement.dataset.theme = settings.theme;
    }
    // Cloud is authoritative for any preference already saved in D1. A legacy
    // local glass profile migrates only if that cloud field has not been set.
    const __cloudStats =
      settings.usageStats && typeof settings.usageStats === 'object' && !Array.isArray(settings.usageStats)
        ? settings.usageStats
        : {};
    const __remoteUi =
      normalizeLiquidPrefsV1927(__cloudStats[LIQUID_UI_SYNC_KEY]) ||
      migrateLiquidPrefsV1926(__cloudStats[LIQUID_UI_LEGACY_SYNC_KEY]);
    const __localUi = localLiquidPrefsV1927();
    const __preferLocal = !!(__localUi && !__remoteUi);
    const __chosenUi = __preferLocal ? __localUi : __remoteUi;
    const __mergedStats = { ...__cloudStats };
    delete __mergedStats[LIQUID_UI_LEGACY_SYNC_KEY];
    if (__chosenUi) __mergedStats[LIQUID_UI_SYNC_KEY] = __chosenUi;
    const __isAdminMaterial = payload.access !== 'guest' && payload.authenticated !== false;
    const __remoteMaterial = __isAdminMaterial
      ? normalizeLiquidMaterialV1984(__cloudStats[LIQUID_MATERIAL_SYNC_KEY_V1984])
      : null;
    const __localMaterial = localLiquidMaterialV1984();
    const __preferLocalMaterial = !!(__isAdminMaterial && __localMaterial && !__remoteMaterial);
    const __chosenMaterial = __preferLocalMaterial ? __localMaterial : __remoteMaterial || __localMaterial;
    if (__chosenMaterial) __mergedStats[LIQUID_MATERIAL_SYNC_KEY_V1984] = __chosenMaterial;
    STORE.set('fxnav_usage_stats_v157', JSON.stringify(__mergedStats));
    if (__chosenUi) writeLiquidPrefsV1927(__chosenUi, true);
    if (__chosenMaterial) writeLiquidMaterialV1984(__chosenMaterial, true);
    sanitizeState();
    saveLocalState();
    applyTheme();
    if (typeof applyDensityV157 === 'function') applyDensityV157();
    buildNav();
    buildCategorySelect();
    render();
    document.body.classList.remove('fx-d1-waiting-v1946');
    V17.revision = Number(payload.revision) || 0;
    V17.ready = true;
    V17.snapshotAccess = payload.access || (payload.authenticated === false ? 'guest' : 'admin');
    if (cache) {
      V17.remoteRevision = V17.revision;
      STORE.set(V17_CACHE_KEY, JSON.stringify(payload));
      warmNavPublicIconsV2225(payload);
    }
    // Legacy preferences remain local until the administrator explicitly edits them. No automatic write on bootstrap.
    setCloudStatus(
      'synced',
      'D1 已同步',
      `Cloudflare D1 SQLite 数据库 · 数据版本 ${V17.revision} · ${V17.kvAvailable ? 'KV 图标已连接' : 'KV 图标未连接'}`
    );
    return true;
  } finally {
    V17.suppress = false;
  }
}
function makeV17Snapshot() {
  const { cats, of } = categorySnapshotV2136();
  const rows = rawSites(),
    builtinIds = new Set(BUILTIN_SITES.map((site) => site.id));
  const groups = new Map(cats.map((c) => [c.name, []])),
    rankByCat = new Map();
  for (const site of rows) groups.get(of(site))?.push(site);
  for (const [name, group] of groups) {
    orderedSites(group, name).forEach((site, i) => rankByCat.set(site.id, i));
  }
  const siteRows = rows.map((site) => {
    const iconUrl = String(site.iconUrl || '');
    const sourceIconUrl = iconUrl.startsWith('/api/') ? site._sourceIconUrl || '' : iconUrl;
    return {
      id: site.id,
      name: site.name,
      url: site.url,
      fullTitle: site.fullTitle || site.name,
      category: of(site),
      sortOrder: rankByCat.get(site.id) ?? 0,
      isFavorite: state.favorites.has(site.id),
      isDeleted: state.hiddenSites.has(site.id),
      isCustom: !builtinIds.has(site.id),
      iconUrl: sourceIconUrl,
    };
  });
  return {
    baseRevision: V17.revision,
    deleteBuiltinCategories: [...pendingBuiltinCategoryDeletesV1932],
    categories: cats.map((c, i) => ({ name: c.name, icon: c.icon || '•', sortOrder: i, isBuiltin: !!c.builtin })),
    sites: siteRows,
    settings: {
      recents: state.recents.slice(0, 30),
      usageStats: typeof getUsageStatsV157 === 'function' ? getUsageStatsV157() : {},
      theme:
        (window.__FXNAV_STUDIO_ENTRY__ && (window.__FXNAV_ACCOUNT_THEME__ || STORE.get(KEYS.theme) || 'light')) ||
        document.documentElement.dataset.theme ||
        'light',
      categoryTitles: { ...state.categoryTitleOverrides },
      duplicateIgnoreKeys: [...state.duplicateIgnoreKeys],
    },
  };
}
/* V19.81 · Distinguish a true stale D1 revision from unrelated HTTP 409 validation errors.
   Only rebase automatically when the complete remote navigation/settings match a known
   baseline. Never discard local unsynced edits merely to clear the warning. */
function isRevisionConflictV1981(err) {
  return (
    Number(err?.status) === 409 &&
    Number.isSafeInteger(Number(err?.payload?.revision)) &&
    err?.payload?.revision !== undefined &&
    err?.payload?.revision !== null &&
    /^Revision conflict\b/i.test(String(err?.payload?.error || err?.message || ''))
  );
}
function canonicalJsonV1981(value) {
  const walk = (v) =>
    Array.isArray(v)
      ? v.map(walk)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .filter((k) => v[k] !== undefined)
              .map((k) => [k, walk(v[k])])
          )
        : v;
  try {
    return JSON.stringify(walk(value));
  } catch {
    return '';
  }
}
function comparableV17SnapshotV1981(snap) {
  if (
    !snap ||
    !Array.isArray(snap.categories) ||
    !Array.isArray(snap.sites) ||
    !snap.settings ||
    typeof snap.settings !== 'object'
  )
    return null;
  const cats = snap.categories
    .map((c) => ({
      name: String(c.name || ''),
      icon: String(c.icon || '•'),
      sortOrder: Number(c.sortOrder) || 0,
      isBuiltin: !!c.isBuiltin,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const sites = snap.sites
    .map((r) => ({
      id: String(r.id || ''),
      name: String(r.name || ''),
      url: String(r.url || ''),
      fullTitle: String(r.fullTitle || r.name || ''),
      category: String(r.category || ''),
      sortOrder: Number(r.sortOrder) || 0,
      isFavorite: !!r.isFavorite,
      isDeleted: !!r.isDeleted,
      isCustom: !!r.isCustom,
      iconUrl: String(r.iconUrl || ''),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const settings = {
    recents: Array.isArray(snap.settings.recents) ? snap.settings.recents : [],
    usageStats: snap.settings.usageStats && typeof snap.settings.usageStats === 'object' ? snap.settings.usageStats : {},
    theme: String(snap.settings.theme || ''),
    categoryTitles:
      snap.settings.categoryTitles && typeof snap.settings.categoryTitles === 'object' ? snap.settings.categoryTitles : {},
    duplicateIgnoreKeys: [
      ...new Set(Array.isArray(snap.settings.duplicateIgnoreKeys) ? snap.settings.duplicateIgnoreKeys : []),
    ].sort(),
  };
  return { categories: cats, sites, settings };
}
function comparableV17BootstrapV1981(payload) {
  if (
    !payload?.ok ||
    payload.authenticated === false ||
    payload.access === 'guest' ||
    !Array.isArray(payload.categories) ||
    !Array.isArray(payload.sites)
  )
    return null;
  const sortedCats = payload.categories
    .slice()
    .sort(
      (a, b) =>
        (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || String(a.name || '').localeCompare(String(b.name || ''))
    );
  const categories = sortedCats.map((c, i) => ({
    name: String(c.name || ''),
    icon: String(c.icon || '•'),
    sortOrder: i,
    isBuiltin: Number(c.is_builtin) !== 0,
  }));
  const ranks = new Map(),
    counts = new Map();
  payload.sites
    .slice()
    .sort(
      (a, b) =>
        String(a.category_name || '').localeCompare(String(b.category_name || '')) ||
        (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) ||
        String(a.name || '').localeCompare(String(b.name || ''))
    )
    .forEach((r) => {
      const cat = String(r.category_name || '');
      ranks.set(String(r.id || ''), counts.get(cat) || 0);
      counts.set(cat, (counts.get(cat) || 0) + 1);
    });
  const sites = payload.sites.map((r) => ({
    id: String(r.id || ''),
    name: String(r.name || ''),
    url: String(r.url || ''),
    fullTitle: String(r.full_title || r.name || ''),
    category: String(r.category_name || ''),
    sortOrder: ranks.get(String(r.id || '')) || 0,
    isFavorite: Number(r.is_favorite) !== 0,
    isDeleted: Number(r.is_deleted) !== 0,
    isCustom: Number(r.is_custom) !== 0,
    iconUrl: String(r.icon_url || ''),
  }));
  const settings = payload.settings && typeof payload.settings === 'object' ? payload.settings : {};
  return comparableV17SnapshotV1981({
    categories,
    sites,
    settings: {
      recents: settings.recents,
      usageStats: settings.usageStats,
      theme: settings.theme,
      categoryTitles: settings.categoryTitles,
      duplicateIgnoreKeys: settings.duplicateIgnoreKeys,
    },
  });
}
function sameRemoteSnapshotV1981(remote, snapshot) {
  const a = comparableV17BootstrapV1981(remote),
    b = comparableV17SnapshotV1981(snapshot);
  return !!a && !!b && canonicalJsonV1981(a) === canonicalJsonV1981(b);
}

/* V19.86: cloud is the single source of truth, with safe three-way merging for
   distinct records. A local edit is applied over a newer remote snapshot only
   if that exact record was unchanged on the server since our baseline. */
function mergeCloudRecordsV1985(base, local, remote) {
  mergeCloudRecordsV1985.lastReason = '';
  const fail = (reason) => {
    mergeCloudRecordsV1985.lastReason = reason;
    return null;
  };
  if (!base || !local || !remote) return fail('缺少原始同步基准');
  const eq = (a, b) => canonicalJsonV1981(a) === canonicalJsonV1981(b);
  const clash = Symbol('conflict');
  function field(a, c, z) {
    if (eq(a, c)) return z;
    if (eq(a, z) || eq(c, z)) return c;
    return clash;
  }
  function byKey(b, l, r, key) {
    const label = key === 'id' ? '网站' : '分类';
    const bm = new Map(b.map((v) => [String(v[key]), v])),
      lm = new Map(l.map((v) => [String(v[key]), v])),
      rm = new Map(r.map((v) => [String(v[key]), v]));
    for (const k of new Set([...bm.keys(), ...lm.keys()])) {
      const a = bm.get(k),
        c = lm.get(k),
        z = rm.get(k);
      const content = (v) => (v ? Object.fromEntries(Object.entries(v).filter(([f]) => f !== 'sortOrder')) : v);
      if (eq(content(a), content(c))) continue;
      if (eq(content(a), content(z)) || eq(content(c), content(z))) {
        if (c === undefined) rm.delete(k);
        else rm.set(k, { ...c });
        continue;
      }
      if (!a || !c || !z) {
        // Never resurrect a physically purged site; an edit to a removed row is a real conflict.
        return fail(`${label}「${c?.name || z?.name || a?.name || k}」被另一个设备删除或重建`);
      }
      // Soft deletion versus editing is a real conflict, not an implicit restore.
      if (
        (c.isDeleted !== a.isDeleted &&
          z.isDeleted === a.isDeleted &&
          Object.keys(z).some((k) => k !== 'sortOrder' && k !== 'isDeleted' && !eq(z[k], a[k]))) ||
        (z.isDeleted !== a.isDeleted &&
          c.isDeleted === a.isDeleted &&
          Object.keys(c).some((k) => k !== 'sortOrder' && k !== 'isDeleted' && !eq(c[k], a[k])))
      )
        return fail(`${label}「${c.name || z.name || k}」同时发生删除与编辑`);
      const out = { ...z };
      for (const f of new Set([...Object.keys(a), ...Object.keys(c)])) {
        if (f === 'sortOrder') continue;
        const value = field(a[f], c[f], z[f]);
        if (value === clash) {
          const names = {
            name: '名称',
            fullTitle: '标题',
            url: '网址',
            category: '所属分类',
            isFavorite: '收藏状态',
            isDeleted: '删除状态',
            icon: '分类图标',
            iconUrl: '图标地址',
          };
          return fail(`${label}「${c.name || z.name || k}」的${names[f] || f}在两台设备中被改成不同值`);
        }
        out[f] = value;
      }
      rm.set(k, out);
    }
    return [...rm.values()].map((v) => ({ ...v }));
  }
  // Merge order separately from record contents. Adding/deleting a row shifts
  // numeric ranks but is not an intentional reorder of all remaining rows.
  function order(b, l, r, merged, key) {
    const ids = (rows) =>
      rows
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder || String(a[key]).localeCompare(String(b[key])))
        .map((x) => String(x[key]));
    const bi = ids(b),
      li = ids(l),
      ri = ids(r),
      valid = new Set(merged.map((x) => String(x[key])));
    const common = new Set(bi.filter((k) => li.includes(k) && ri.includes(k) && valid.has(k)));
    const shared = (xs) => xs.filter((k) => common.has(k));
    const lc = !eq(shared(bi), shared(li)),
      rc = !eq(shared(bi), shared(ri));
    if (lc && rc && !eq(shared(li), shared(ri))) return false;
    const primary = (lc ? li : ri).filter((k) => valid.has(k));
    const secondary = lc ? ri : li;
    for (let i = 0; i < secondary.length; i++) {
      const k = secondary[i];
      if (!valid.has(k) || primary.includes(k)) continue;
      const before = secondary
        .slice(0, i)
        .reverse()
        .find((x) => primary.includes(x));
      const after = secondary.slice(i + 1).find((x) => primary.includes(x));
      const at =
        before !== undefined ? primary.indexOf(before) + 1 : after !== undefined ? primary.indexOf(after) : primary.length;
      primary.splice(at, 0, k);
    }
    for (const k of valid) if (!primary.includes(k)) primary.push(k);
    const rank = new Map(primary.map((k, i) => [k, i]));
    merged.forEach((x) => (x.sortOrder = rank.get(String(x[key]))));
    return true;
  }
  const categories = byKey(base.categories, local.categories, remote.categories, 'name');
  if (!categories) return null;
  const sites = byKey(base.sites, local.sites, remote.sites, 'id');
  if (!sites) return null;
  if (!categories.length) return fail('分类为空，不能提交');
  if (!order(base.categories, local.categories, remote.categories, categories, 'name'))
    return fail('不同设备同时更改了分类排序');
  // A concurrent addition to a deleted category requires explicit resolution.
  const names = new Set(categories.map((x) => x.name));
  if (sites.some((x) => !names.has(x.category))) return fail('另一设备删除了仍有网站引用的分类');
  for (const { name } of categories) {
    const inCat = (a) => a.filter((x) => x.category === name);
    if (!order(inCat(base.sites), inCat(local.sites), inCat(remote.sites), inCat(sites), 'id'))
      return fail(`分类「${name}」中的网站排序同时被更改`);
  }
  const bs = base.settings || {},
    ls = local.settings || {},
    rs = remote.settings || {},
    settings = { ...rs };
  const mergeObject = (b, l, r, conflictValue) => {
    const out = { ...(r || {}) };
    for (const k of new Set([...Object.keys(b || {}), ...Object.keys(l || {})])) {
      let v = field(b?.[k], l?.[k], r?.[k]);
      if (v === clash) v = conflictValue(k, b?.[k], l?.[k], r?.[k]);
      if (v === clash) return clash;
      if (v === undefined) delete out[k];
      else out[k] = v;
    }
    return out;
  };
  const setMerge = (b, l, r) => {
    const out = new Set(r || []),
      prior = new Set(b || []),
      next = new Set(l || []);
    for (const k of prior) if (!next.has(k)) out.delete(k);
    for (const k of next) if (!prior.has(k)) out.add(k);
    return [...out].sort();
  };
  for (const k of new Set([...Object.keys(bs), ...Object.keys(ls)])) {
    if (eq(bs[k], ls[k])) continue;
    let v = field(bs[k], ls[k], rs[k]);
    if (v === clash) {
      if (k === 'theme')
        v = ls[k]; // Last submitted explicit preference, not structural data.
      else if (k === 'recents') v = [...new Set([...(ls[k] || []), ...(rs[k] || [])])].slice(0, 30);
      else if (k === 'duplicateIgnoreKeys') v = setMerge(bs[k], ls[k], rs[k]);
      else if (k === 'categoryTitles') v = mergeObject(bs[k], ls[k], rs[k], () => clash);
      else if (k === 'usageStats')
        v = mergeObject(bs[k], ls[k], rs[k], (key, a, c, z) => {
          if (!c || !z) return z ?? c;
          if (typeof c !== 'object' || typeof z !== 'object') return clash;
          if ('count' in c && 'count' in z && 'last' in c && 'last' in z) {
            return {
              ...z,
              ...c,
              count: Math.max(Number(c.count) || 0, Number(z.count) || 0),
              last: Math.max(Number(c.last) || 0, Number(z.last) || 0),
            };
          }
          const lt = Number(c?.updatedAt) || 0,
            rt = Number(z?.updatedAt) || 0;
          if (lt && rt) return lt >= rt ? c : z;
          return clash;
        });
    }
    if (v === clash) return fail(`同步设置「${k === 'categoryTitles' ? '分类标题' : k}」存在互不兼容的修改`);
    if (v === undefined) delete settings[k];
    else settings[k] = v;
  }
  // Remove stale display metadata for categories that were deleted.
  if (settings.categoryTitles)
    settings.categoryTitles = Object.fromEntries(Object.entries(settings.categoryTitles).filter(([k]) => names.has(k)));
  return {
    baseRevision: Number(remote.revision) || 0,
    deleteBuiltinCategories: (local.deleteBuiltinCategories || []).filter((n) => !names.has(n)),
    categories: categories.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    sites: sites.sort(
      (a, b) => a.category.localeCompare(b.category) || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)
    ),
    settings,
  };
}

function rebaseSnapshotV1985(baseSnapshot, localSnapshot, remotePayload) {
  const base = comparableV17SnapshotV1981(baseSnapshot);
  const local = comparableV17SnapshotV1981(localSnapshot);
  const remote = comparableV17BootstrapV1981(remotePayload);
  if (!base || !local || !remote) {
    mergeCloudRecordsV1985.lastReason = '缺少可验证的原始版本';
    return null;
  }
  remote.revision = Number(remotePayload.revision) || 0;
  return mergeCloudRecordsV1985(
    base,
    { ...local, deleteBuiltinCategories: localSnapshot.deleteBuiltinCategories || [] },
    remote
  );
}
function savePendingV1985(snap) {
  if (!AUTH_V161.authenticated || !V17.ready || V17.snapshotAccess !== 'admin' || V17.suppress || V17.conflict) return false;
  const prior = parseStored(V17_PENDING_KEY_V1985, null);
  let baseline = prior?.baseline || null;
  if (!baseline) {
    try {
      baseline = JSON.parse(V17.lastSnapshot || 'null');
    } catch {}
  }
  if (!baseline) {
    const cache = parseStored(V17_CACHE_KEY, null);
    if (Number(cache?.revision) === Number(snap.baseRevision)) baseline = cloudSnapshotV2009(cache);
  }
  const value = JSON.stringify({
    createdAt: prior?.createdAt || new Date().toISOString(),
    baseRevision: baseline?.baseRevision ?? V17.revision,
    baseline,
    snapshot: snap,
  });
  const saved = STORE.set(V17_PENDING_KEY_V1985, value);
  V17.pendingPersistFailed = !saved;
  if (!saved)
    setCloudStatus(
      'error',
      '本机保护失败',
      '浏览器未能保存待同步快照（可能是本地存储空间不足）。已暂停云端写入，避免无法恢复的修改。'
    );
  return saved;
}
function pendingSyncRecordV1981(snap, kind, error, serverRevision) {
  const record = {
    createdAt: new Date().toISOString(),
    baseRevision: Number(snap.baseRevision) || 0,
    serverRevision: Number(serverRevision) || 0,
    snapshot: snap,
    kind,
    error: String(error || '').slice(0, 300),
    baseline:
      parseStored(V17_PENDING_KEY_V1985, null)?.baseline ||
      (() => {
        try {
          return JSON.parse(V17.lastSnapshot || 'null');
        } catch {
          return null;
        }
      })(),
  };
  STORE.set(V17_CONFLICT_KEY_V1971, JSON.stringify(record));
  V17.conflict = true;
  clearTimeout(V17.pushTimer);
  V17.pushTimer = 0;
  if (kind === 'validation') {
    const msg = record.error || '数据校验未通过';
    setCloudStatus(
      'error',
      'D1 保存未完成',
      `本机修改已安全保留；服务端拒绝保存：${msg}。请先导出浏览器书签保留网址，再检查重复网址或已删除项目。`
    );
    toast(`D1 保存被拒绝：${msg}（本机数据尚未同步）`);
  } else {
    setCloudStatus(
      'conflict',
      'D1 版本冲突',
      '检测到云端数据版本变化。本机未同步修改已保留；已停止自动覆盖，请先导出浏览器书签保留网址。'
    );
    toast('云端内容确有差异：自动覆盖已暂停，本机修改仍保留');
  }
}
function cloudSnapshotV2009(payload) {
  const snap = comparableV17BootstrapV1981(payload);
  return snap ? { baseRevision: Number(payload.revision) || 0, deleteBuiltinCategories: [], ...snap } : null;
}
function snapshotPayloadV2009(snap, remote) {
  const meta = new Map((remote?.sites || []).map((r) => [String(r.id), r]));
  return {
    ...remote,
    ok: true,
    access: 'admin',
    authenticated: true,
    revision: Number(remote?.revision ?? snap.baseRevision) || 0,
    categories: snap.categories.map((c) => ({
      name: c.name,
      icon: c.icon,
      sort_order: c.sortOrder,
      is_builtin: c.isBuiltin ? 1 : 0,
    })),
    sites: snap.sites.map((r) => ({
      ...meta.get(String(r.id)),
      id: r.id,
      name: r.name,
      url: r.url,
      full_title: r.fullTitle,
      category_name: r.category,
      domain: safeDomain(r.url),
      sort_order: r.sortOrder,
      is_favorite: r.isFavorite ? 1 : 0,
      is_deleted: r.isDeleted ? 1 : 0,
      is_custom: r.isCustom ? 1 : 0,
      icon_url: r.iconUrl || '',
    })),
    settings: snap.settings,
  };
}
function sameLocalV2009(a, b) {
  return (
    canonicalJsonV1981(comparableV17SnapshotV1981(a)) === canonicalJsonV1981(comparableV17SnapshotV1981(b)) &&
    canonicalJsonV1981(a?.deleteBuiltinCategories || []) === canonicalJsonV1981(b?.deleteBuiltinCategories || [])
  );
}
function pendingSaveV2009(snap, baseline, prior) {
  const ok = STORE.set(
    V17_PENDING_KEY_V1985,
    JSON.stringify({
      createdAt: prior?.createdAt || new Date().toISOString(),
      baseRevision: Number(baseline?.baseRevision ?? snap.baseRevision) || 0,
      baseline: baseline || null,
      snapshot: snap,
    })
  );
  if (!ok) {
    V17.pendingPersistFailed = true;
    throw new Error('无法持久保存本机待同步数据，请导出浏览器书签保留网址后检查存储空间');
  }
  V17.pendingPersistFailed = false;
}
async function commitPendingV2009(original, baseline, { force = false } = {}) {
  // Always re-read the primary snapshot when the server detects a revision race.
  // The original edit intent stays constant across retries; no blind full overwrite.
  let sent = original;
  if (baseline && Number(baseline.baseRevision) !== Number(original.baseRevision)) {
    const remote = await v17Request('bootstrap');
    if (!cloudSnapshotV2009(remote)) {
      const e = new Error('管理员会话已失效');
      e.status = 401;
      throw e;
    }
    sent = rebaseSnapshotV1985(baseline, original, remote);
    if (!sent) {
      const e = new Error('待同步修改无法安全合并');
      e.status = 409;
      e.mergeConflictV2009 = true;
      e.payload = { revision: remote.revision };
      throw e;
    }
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return { result: await v17Request('sync', 'POST', { ...sent, force }), sent };
    } catch (err) {
      if (!isRevisionConflictV1981(err)) throw err;
      const remote = await v17Request('bootstrap');
      if (!cloudSnapshotV2009(remote)) {
        const e = new Error('管理员会话已失效');
        e.status = 401;
        throw e;
      }
      if (sameRemoteSnapshotV1981(remote, original))
        return { result: { revision: Number(remote.revision), writes: 0 }, sent: original };
      const merged = baseline ? rebaseSnapshotV1985(baseline, original, remote) : null;
      if (!merged) {
        err.mergeConflictV2009 = true;
        err.mergeReasonV2009 = mergeCloudRecordsV1985.lastReason || '缺少可验证的原始版本';
        throw err;
      }
      sent = merged;
      if (attempt === 4) {
        const e = new Error('云端正在处理其他设备修改，将自动重试');
        e.status = 503;
        throw e;
      }
    }
  }
}
async function pushV17({ force = false } = {}) {
  if (AUTH_V161.loggingOut) return false;
  if (!AUTH_V161.authenticated) return true;
  if (!V17.ready || V17.snapshotAccess !== 'admin' || V17.suppress || V17.conflict) return false;
  if (V17.syncing) {
    V17.pushQueued = true;
    V17.pushQueuedForce = V17.pushQueuedForce || force;
    return false;
  }
  if (!force && Date.now() < (Number(V17.nextRetryAt) || 0)) {
    clearTimeout(V17.pushTimer);
    V17.pushTimer = setTimeout(() => pushV17(), Math.max(350, V17.nextRetryAt - Date.now()));
    return false;
  }
  const snap = makeV17Snapshot(),
    prior = parseStored(V17_PENDING_KEY_V1985, null);
  if (!prior && JSON.stringify(snap) === V17.lastSnapshot) {
    clearTimeout(V17.pushTimer);
    V17.pushTimer = 0;
    return force ? await requestV17Refresh({ quiet: true, force: true }) : true;
  }
  if (!savePendingV1985(snap)) return false;
  const record = parseStored(V17_PENDING_KEY_V1985, null);
  let baseline = record?.baseline || null;
  V17.syncing = true;
  clearTimeout(V17.pushTimer);
  V17.pushTimer = 0;
  setCloudStatus('syncing', 'D1 保存中…', '正在写入云端，其他设备将在下一次检查时获取最新数据。');
  try {
    const { result, sent } = await commitPendingV2009(snap, baseline, { force });
    // Record acknowledgement BEFORE awaiting bootstrap; newer edits remain durable.
    // Use original local state as baseline (not merged server-only rows).
    const ackLocal = { ...snap, baseRevision: Number(result.revision), deleteBuiltinCategories: [] };
    for (const name of sent.deleteBuiltinCategories || []) pendingBuiltinCategoryDeletesV1932.delete(name);
    let latest = makeV17Snapshot();
    // Store the acknowledged edit baseline; on resumed request rebase against actual cloud.
    pendingSaveV2009(latest, ackLocal, record);
    V17.lastWriteRows = Math.max(0, Number(result.writes) || 0);
    const fresh = await v17Request('bootstrap');
    const actual = cloudSnapshotV2009(fresh);
    if (!actual) {
      const e = new Error('管理员会话已失效');
      e.status = 401;
      throw e;
    }
    if (actual.baseRevision < Number(result.revision)) {
      const e = new Error('云端版本尚未完成验证');
      e.status = 503;
      throw e;
    }
    latest = makeV17Snapshot();
    let next = null;
    if (!sameLocalV2009(ackLocal, latest)) {
      next = rebaseSnapshotV1985(ackLocal, latest, fresh);
      if (!next) {
        pendingSyncRecordV1981(latest, 'revision', '同一条内容在同步过程中被另一设备修改，已保留本机修改', fresh.revision);
        return false;
      }
      pendingSaveV2009(next, actual, record);
    }
    // No writes from applyBootstrap: only the verified data are cached, never synthetic local rows.
    pendingBuiltinCategoryDeletesV1932.clear();
    if (!applyBootstrapV17(fresh)) throw new Error('已保存，云端数据读取未完成');
    if (next) {
      const verifiedBaseline = V17.lastSnapshot;
      if (!applyBootstrapV17(snapshotPayloadV2009(next, fresh), { cache: false })) throw new Error('本机后续修改恢复失败');
      pendingBuiltinCategoryDeletesV1932.clear();
      (next.deleteBuiltinCategories || []).forEach((n) => pendingBuiltinCategoryDeletesV1932.add(n));
      V17.lastSnapshot = verifiedBaseline;
      pendingSaveV2009(makeV17Snapshot(), actual, record);
      V17.pushQueued = true;
    } else STORE.remove(V17_PENDING_KEY_V1985);
    V17.cachedOffline = false;
    noteV17NetworkSuccess();
    setCloudStatus(
      next ? 'syncing' : 'synced',
      next ? 'D1 继续保存…' : 'D1 已同步',
      `云端版本 ${V17.revision} · 本次写入 ${V17.lastWriteRows} 行`
    );
    return !next;
  } catch (err) {
    if (err.mergeConflictV2009 || Number(err.status) === 409) {
      pendingSyncRecordV1981(
        makeV17Snapshot(),
        err.mergeConflictV2009 ? 'revision' : 'validation',
        err.mergeConflictV2009
          ? err.mergeReasonV2009 || '同一条数据存在互不兼容的修改，或缺少可验证的原始版本'
          : err.message,
        err?.payload?.revision
      );
      return false;
    }
    noteV17NetworkFailure(err);
    if (Number(err.status) === 401) {
      AUTH_V161.authenticated = false;
      AUTH_V161.known = true;
      AUTH_V161.lastAuthErrorStatus = 401;
      showLoginGateV161('管理员会话已失效，登录后继续同步；本机修改已保留。');
      setCloudStatus('auth-required', '需要重新登录', '本机待同步修改已保留。');
    } else if (!navigator.onLine || isV17TransientFailure(err)) {
      setCloudStatus('offline', '等待 D1 重连', String(err.message || '网络异常') + '；本机待同步数据已保留，自动重试。');
      scheduleV17RetryV206();
    } else setCloudStatus('error', 'D1 同步未完成', String(err.message || '本机修改已保留'));
    return false;
  } finally {
    V17.syncing = false;
    if (V17.pushQueued) {
      const queuedForce = V17.pushQueuedForce;
      V17.pushQueued = false;
      V17.pushQueuedForce = false;
      if (V17.ready && !V17.conflict) {
        clearTimeout(V17.pushTimer);
        V17.pushTimer = setTimeout(
          () => pushV17({ force: queuedForce }),
          Math.max(350, (Number(V17.nextRetryAt) || 0) - Date.now())
        );
      }
    }
    window.__fxnavNotifyD1StatusV2002?.();
  }
}

function scheduleDataSyncV17() {
  if (!AUTH_V161.authenticated || !V17.ready || V17.snapshotAccess !== 'admin') {
    saveGuestStateV178();
    updateAccessUIV178();
    return;
  }
  if (V17.suppress) return;
  const snap = makeV17Snapshot();
  if (V17.conflict) {
    const record = parseStored(V17_CONFLICT_KEY_V1971, null);
    if (AUTH_V161.authenticated && record) {
      const updated = { ...record, snapshot: snap };
      if (!STORE.set(V17_CONFLICT_KEY_V1971, JSON.stringify(updated))) V17.pendingPersistFailed = true;
    }
    return;
  }
  if (JSON.stringify(snap) === V17.lastSnapshot && !parseStored(V17_PENDING_KEY_V1985, null)) return;
  if (AUTH_V161.authenticated && !savePendingV1985(snap)) return;
  clearTimeout(V17.pushTimer);
  setCloudStatus('syncing', 'D1 保存中…', '本机待同步修改已保存，准备提交云端');
  V17.pushTimer = setTimeout(() => pushV17(), 350);
}
window.__fxCloudSchedulePush = scheduleDataSyncV17;
async function refreshV17FromServer({ quiet = false, acceptRemote = false } = {}) {
  if ((V17.conflict || (!AUTH_V161.authenticated && !!parseStored(V17_PENDING_KEY_V1985, null))) && !acceptRemote) {
    if (!quiet) {
      const pending = parseStored(V17_CONFLICT_KEY_V1971, null);
      setCloudStatus(
        pending?.kind === 'validation' ? 'error' : 'conflict',
        pending?.kind === 'validation' ? 'D1 保存校验失败' : '存在未解决的同步问题',
        '请先导出浏览器书签；本机待同步修改不会被云端覆盖。'
      );
    }
    return false;
  }
  const beforeRefresh = acceptRemote && V17.ready ? makeV17Snapshot() : null;
  const authGeneration = AUTH_V161.generation;
  try {
    if (
      !acceptRemote &&
      AUTH_V161.authenticated &&
      V17.ready &&
      V17.snapshotAccess === 'admin' &&
      (V17.syncing || !!parseStored(V17_PENDING_KEY_V1985, null) || JSON.stringify(makeV17Snapshot()) !== V17.lastSnapshot)
    )
      return false;
    setCloudStatus('syncing', '后台同步中', '正在读取云端完整目录；本地内容保持可用');
    const payload = await v17Request('bootstrap');
    if (authGeneration !== AUTH_V161.generation) return false;
    if (!payload?.ok) throw new Error(payload?.error || 'D1 返回了无效数据');
    V17.cachedOffline = false;
    V17.noDataFailure = false;
    noteV17NetworkSuccess();
    if ((AUTH_V161.authenticated || acceptRemote) && (payload?.access === 'guest' || payload?.authenticated === false)) {
      AUTH_V161.authenticated = false;
      AUTH_V161.known = true;
      AUTH_V161.lastAuthCheckAt = Date.now();
      showLoginGateV161('管理员会话已过期，请重新登录；本机待同步数据已保留，不会用访客数据覆盖。');
      setCloudStatus('auth-required', '需要重新登录', 'D1 拒绝了当前管理员会话；本机数据和待同步队列已保留。');
      return false;
    }
    if (
      !acceptRemote &&
      AUTH_V161.authenticated &&
      V17.ready &&
      V17.snapshotAccess === 'admin' &&
      (V17.syncing || !!parseStored(V17_PENDING_KEY_V1985, null) || JSON.stringify(makeV17Snapshot()) !== V17.lastSnapshot)
    )
      return false;
    if (beforeRefresh && !sameLocalV2009(beforeRefresh, makeV17Snapshot())) {
      setCloudStatus('syncing', '本机修改待确认', '读取期间出现新的本机修改，已取消覆盖');
      return false;
    }
    if (acceptRemote || Number(payload.revision) !== V17.revision || !V17.ready || V17.snapshotAccess !== payload.access) {
      window.FXSync26?.set('syncing', 4, '更新本地目录与快照');
      if (!applyBootstrapV17(payload)) throw new Error('云端数据未能应用到当前页面');
    }
    if (AUTH_V161.authenticated || acceptRemote) {
      V17.conflict = false;
      STORE.remove(V17_CONFLICT_KEY_V1971);
      if (acceptRemote) {
        STORE.remove(V17_PENDING_KEY_V1985);
        pendingBuiltinCategoryDeletesV1932.clear();
        V17.lastSnapshot = JSON.stringify(makeV17Snapshot());
      }
    }
    setCloudStatus(
      'synced',
      AUTH_V161.authenticated ? 'D1 已同步' : '访客只读',
      `Cloudflare D1 SQLite 数据库 · 数据版本 ${V17.revision}`
    );
    return true;
  } catch (err) {
    if (authGeneration !== AUTH_V161.generation) return false;
    noteV17NetworkFailure(err);
    if (Number(err?.status) === 401) {
      AUTH_V161.authenticated = false;
      AUTH_V161.known = true;
      showLoginGateV161('管理员会话已过期，请重新登录。');
      setCloudStatus('auth-required', '需要重新登录', '本机待同步数据已保留。');
    } else if (isV17TransientFailure(err)) {
      setCloudStatus(
        'offline',
        '等待 D1 重连',
        `最近一次云端请求未成功；本机数据保持不变。${err.message ? ' · ' + err.message : ''}`
      );
      scheduleV17RetryV206();
    } else setCloudStatus('error', 'D1 读取失败', err.message || '无法读取 D1');
    return false;
  }
}
const V17_PULL_COOLDOWN = 4000;
const V17_LIVE_POLL_MS_V1985 = 30000;
async function requestV17Refresh({ quiet = true, force = false, locked = false } = {}) {
  if (quiet && !force && !locked && window.FXSync26)
    return FXSync26.backgroundLock('nav', () => requestV17Refresh({ quiet, force, locked: true }));
  if (!navigator.onLine) {
    setCloudStatus('offline', '网络离线', '浏览器当前没有网络连接；本机数据和待同步队列已保留。');
    return false;
  }
  if (V17.conflict || V17.syncing) return false;
  if (!force && document.visibilityState === 'hidden') return false;
  const now = Date.now();
  if (!force && now < (Number(V17.nextRetryAt) || 0)) return false;
  if (!force && now - V17.lastPullAt < V17_PULL_COOLDOWN) return false;
  if (V17.pullInFlight) return false;
  V17.pullInFlight = true;
  V17.lastPullAt = now;
  setCloudStatus('syncing', '后台同步中', '正在检查云端 revision；本地浏览不受影响');
  try {
    const status = await v17Request('healthz');
    if (status?.ok !== true || status?.db !== true) throw new Error(status?.error || 'D1 健康检查未通过');
    noteV17NetworkSuccess();
    V17.apiVersion = String(status?.apiVersion || '未知');
    V17.remoteRevision = Number(status?.revision);
    const remoteRev = V17.remoteRevision;
    if (!Number.isSafeInteger(remoteRev)) throw new Error('D1 返回了无效 revision');
    const dirty = !!(
      AUTH_V161.authenticated &&
      V17.ready &&
      V17.snapshotAccess === 'admin' &&
      !V17.suppress &&
      (!!parseStored(V17_PENDING_KEY_V1985, null) || JSON.stringify(makeV17Snapshot()) !== V17.lastSnapshot)
    );
    if (V17.ready && remoteRev === V17.revision && V17.snapshotAccess === (AUTH_V161.authenticated ? 'admin' : 'guest')) {
      if (dirty) return await pushV17();
      V17.lastConfirmedAt = Date.now();
      if (AUTH_V161.authenticated) STORE.set('fxnav_sync_confirmed_at_v2009', String(V17.lastConfirmedAt));
      if (V17.lastStatus !== 'synced')
        setCloudStatus(
          'synced',
          AUTH_V161.authenticated ? 'D1 已同步' : '访客只读',
          `Cloudflare D1 SQLite 数据库 · 数据版本 ${V17.revision}`
        );
      return true;
    }
    if (dirty) return await pushV17();
    return await refreshV17FromServer({ quiet });
  } catch (err) {
    noteV17NetworkFailure(err);
    if (Number(err?.status) === 401) {
      AUTH_V161.authenticated = false;
      AUTH_V161.known = true;
      showLoginGateV161('请重新登录后同步 D1');
      setCloudStatus('auth-required', '需要重新登录', '本机待同步数据已保留。');
    } else if (isV17TransientFailure(err)) {
      setCloudStatus(
        'offline',
        '等待 D1 重连',
        `云端检查暂时失败；本机数据未被覆盖。${err.message ? ' · ' + err.message : ''}`
      );
      scheduleV17RetryV206();
    } else setCloudStatus('error', 'D1 检查失败', String(err?.message || '检查云端失败'));
    return false;
  } finally {
    V17.pullInFlight = false;
  }
}
async function recoverV17OnResumeV206({ forcePull = false, forceAuth = false } = {}) {
  if (!navigator.onLine) {
    setCloudStatus('offline', '网络离线', '本机数据和待同步队列已保留；网络恢复后自动重试。');
    return false;
  }
  if (V17.resumeInFlight || V17.syncing) return false;
  V17.resumeInFlight = true;
  try {
    const last = Number(AUTH_V161.lastAuthCheckAt) || 0;
    if (forceAuth || !last || Date.now() - last > 60000) {
      setCloudStatus('syncing', '后台同步中', '正在验证管理员会话，不影响本地浏览');
      await silentAuthCheckV178({ force: true });
    }
    // A 401 can arrive after a write was queued. Preserve/promote that queue
    // before any guest refresh is allowed to run.
    if (!V17.conflict) promotePendingV206();
    if (V17.conflict) {
      if (!AUTH_V161.authenticated) {
        const record = parseStored(V17_CONFLICT_KEY_V1971, null);
        if (record?.kind === 'validation') return false;
        const restored = restorePendingConflictSnapshotV1971();
        AUTH_V161.authenticated = false;
        AUTH_V161.username = '';
        updateAccessUIV178();
        if (AUTH_V161.lastAuthErrorStatus === 401) {
          showLoginGateV161('管理员会话已过期。登录后可安全恢复本机待同步修改。');
          setCloudStatus('auth-required', '需要重新登录', '本机待同步数据已保留，尚未写入云端。');
        } else
          setCloudStatus(
            'offline',
            '等待验证管理员会话',
            restored
              ? '本机待同步数据已恢复；网络恢复后会重新验证，不会用访客数据覆盖。'
              : '本机待同步数据已保留；等待管理员会话验证。'
          );
        return false;
      }
      const record = parseStored(V17_CONFLICT_KEY_V1971, null);
      if (record?.kind === 'validation') return false;
      const recovered = await tryResolveSavedConflictV1981();
      if (!recovered) return false;
    }
    if (AUTH_V161.authenticated && V17.ready && V17.snapshotAccess === 'admin') {
      const pending = parseStored(V17_PENDING_KEY_V1985, null);
      const dirty = JSON.stringify(makeV17Snapshot()) !== V17.lastSnapshot;
      if (pending || dirty) {
        if (pending && !V17.conflict) promotePendingV206();
        if (V17.conflict) {
          const recovered = await tryResolveSavedConflictV1981();
          if (!recovered) return false;
        } else return await pushV17();
      }
    }
    return await requestV17Refresh({ quiet: true, force: forcePull });
  } finally {
    V17.resumeInFlight = false;
  }
}
function handleV17WindowFocus() {
  recoverV17OnResumeV206({ forceAuth: false });
}
function handleV17VisibilityChange() {
  if (document.visibilityState === 'visible') recoverV17OnResumeV206({ forceAuth: false });
}
function handleV17Online() {
  setTimeout(() => recoverV17OnResumeV206({ forcePull: true, forceAuth: true }), 120);
}
function handleV17Offline() {
  setCloudStatus('offline', '网络离线', '检测到网络断开；本机修改已保留，恢复后自动同步。');
}
function handleV17PageShow(e) {
  if (e.persisted) recoverV17OnResumeV206({ forcePull: true, forceAuth: true });
}
function restorePendingConflictSnapshotV1971() {
  const record = parseStored(V17_CONFLICT_KEY_V1971, null),
    snap = record?.snapshot;
  if (!snap || !Array.isArray(snap.categories) || !Array.isArray(snap.sites) || !snap.settings) return false;
  const cache = parseStored(V17_CACHE_KEY, null);
  const priorAuth = AUTH_V161.authenticated;
  const payload = snapshotPayloadV2009(snap, { ...(cache || {}), revision: Number(record.baseRevision) || 0 });
  if (!applyBootstrapV17(payload, { cache: false })) return false;
  AUTH_V161.authenticated = priorAuth;
  pendingBuiltinCategoryDeletesV1932.clear();
  (snap.deleteBuiltinCategories || []).forEach((n) => pendingBuiltinCategoryDeletesV1932.add(String(n)));
  V17.conflict = true;
  V17.revision = Number(record.baseRevision) || 0;
  V17.lastSnapshot = JSON.stringify(record.baseline || snap);
  return true;
}
async function tryResolveSavedConflictV1981() {
  const record = parseStored(V17_CONFLICT_KEY_V1971, null);
  if (!record?.snapshot || record.kind === 'validation' || !AUTH_V161.authenticated || V17.syncing) return false;
  let remote;
  try {
    remote = await v17Request('bootstrap');
  } catch (err) {
    noteV17NetworkFailure(err);
    setCloudStatus('offline', '等待 D1 重连', '已保留本机待同步修改，联网后继续');
    return false;
  }
  const actual = cloudSnapshotV2009(remote);
  if (!actual) return false;
  const current = parseStored(V17_CONFLICT_KEY_V1971, null) || record;
  const cached = parseStored(V17_CACHE_KEY, null);
  const baseline =
    current.baseline || (Number(cached?.revision) === Number(current.baseRevision) ? cloudSnapshotV2009(cached) : null);
  let merged = null;
  if (sameRemoteSnapshotV1981(remote, current.snapshot)) merged = actual;
  else if (baseline) merged = rebaseSnapshotV1985(baseline, current.snapshot, remote);
  else if (Number(current.baseRevision) === actual.baseRevision)
    merged = { ...current.snapshot, baseRevision: actual.baseRevision };
  if (!merged) {
    STORE.set(
      V17_CONFLICT_KEY_V1971,
      JSON.stringify({
        ...current,
        kind: 'revision',
        error: mergeCloudRecordsV1985.lastReason || '同一条数据存在互不兼容的修改，或缺少可验证的原始版本',
      })
    );
    setCloudStatus('conflict', 'D1 数据冲突', '本机修改已保留；需核对同一条数据后处理');
    return false;
  }
  // Persist rebased queue before releasing the conflict lock.
  try {
    pendingSaveV2009(merged, actual, current);
  } catch {
    return false;
  }
  V17.conflict = false;
  pendingBuiltinCategoryDeletesV1932.clear();
  if (!applyBootstrapV17(remote)) {
    V17.conflict = true;
    return false;
  }
  const verifiedBaseline = V17.lastSnapshot;
  if (sameLocalV2009(merged, actual)) {
    STORE.remove(V17_CONFLICT_KEY_V1971);
    STORE.remove(V17_PENDING_KEY_V1985);
    noteV17NetworkSuccess();
    setCloudStatus('synced', 'D1 已同步', '云端已包含本机待同步修改');
    return true;
  }
  if (!applyBootstrapV17(snapshotPayloadV2009(merged, remote), { cache: false })) {
    V17.conflict = true;
    return false;
  }
  pendingBuiltinCategoryDeletesV1932.clear();
  (merged.deleteBuiltinCategories || []).forEach((n) => pendingBuiltinCategoryDeletesV1932.add(n));
  V17.lastSnapshot = verifiedBaseline;
  STORE.remove(V17_CONFLICT_KEY_V1971);
  pendingSaveV2009(makeV17Snapshot(), actual, current);
  return await pushV17({ force: true });
}

async function initDataDrivenV17() {
  if (AUTH_V161.authenticated && !V17.conflict) {
    const pending = parseStored(V17_PENDING_KEY_V1985, null);
    if (pending?.snapshot && Array.isArray(pending.snapshot.sites) && Array.isArray(pending.snapshot.categories)) {
      STORE.set(
        V17_CONFLICT_KEY_V1971,
        JSON.stringify({
          createdAt: pending.createdAt || new Date().toISOString(),
          baseRevision: Number(pending.baseRevision) || 0,
          snapshot: pending.snapshot,
          baseline: pending.baseline || null,
          kind: 'pending',
          error: '浏览器关闭前有待保存的修改',
        })
      );
      V17.conflict = true;
    }
  }
  if (V17.conflict && AUTH_V161.authenticated) {
    const recovered = await tryResolveSavedConflictV1981();
    if (!recovered && V17.conflict) {
      const restored = restorePendingConflictSnapshotV1971();
      const kind = parseStored(V17_CONFLICT_KEY_V1971, null)?.kind;
      setCloudStatus(
        kind === 'validation' ? 'error' : kind === 'pending' ? 'offline' : 'conflict',
        kind === 'validation' ? 'D1 保存校验失败' : kind === 'pending' ? '本机修改待同步' : '存在未解决的数据冲突',
        restored
          ? '本机未同步数据已保留。请先导出浏览器书签，再检查云端版本或数据校验原因。'
          : '本机冲突标记存在但快照不完整，请先导出浏览器书签保留网址。'
      );
    }
    V17.lastPullAt = Date.now();
  } else if (!navigator.onLine) {
    V17.cachedOffline = true;
    V17.noDataFailure = !__localReadyV2000;
    V17.lastPullAt = Date.now();
    setCloudStatus(
      'offline',
      __cachedReadyV1946 ? '本地缓存' : __seedReadyV2000 ? '离线基础目录' : '网络离线',
      __cachedReadyV1946
        ? '已立即恢复最近一次完整 D1 快照；网络恢复后自动核对。'
        : __seedReadyV2000
          ? '已立即加载内置网站目录和本机设置；网络恢复后自动补齐 D1 数据。'
          : '网络离线，等待连接恢复。'
    );
  } else {
    setCloudStatus('syncing', '后台连接 D1…', '本地界面已经启动；正在后台验证 Cloudflare D1 数据');
    const ok = await refreshV17FromServer();
    V17.lastPullAt = Date.now();
    if (!ok) {
      const cached = parseStored(V17_CACHE_KEY, null);
      if (cached?.ok && Array.isArray(cached.sites) && cached.sites.length) {
        V17.cachedOffline = true;
        if (!__cachedReadyV1946) applyBootstrapV17({ ...cached, __fromLocalCache: true }, { cache: false });
        setCloudStatus('offline', '本地缓存', 'D1 暂时不可用；当前完整本地快照保持不变，网络恢复后自动重试');
      } else if (__seedReadyV2000) {
        V17.cachedOffline = true;
        V17.noDataFailure = false;
        setCloudStatus('offline', '本地基础目录', 'D1 暂时不可用；内置网站目录和本机设置保持可用，网络恢复后自动补齐');
      } else {
        V17.noDataFailure = true;
        const message = document.getElementById('fxD1LoadingV1946');
        if (message) message.textContent = 'D1 暂时不可用，请检查网络后重试。';
      }
    }
  }
  clearInterval(V17.pullTimer);
  V17.pullTimer = 0;
  window.removeEventListener('focus', handleV17WindowFocus);
  document.removeEventListener('visibilitychange', handleV17VisibilityChange);
  window.removeEventListener('online', handleV17Online);
  window.removeEventListener('pageshow', handleV17PageShow);
  window.addEventListener('focus', handleV17WindowFocus, { passive: true });
  document.addEventListener('visibilitychange', handleV17VisibilityChange, { passive: true });
  window.addEventListener('online', handleV17Online, { passive: true });
  window.addEventListener('offline', handleV17Offline, { passive: true });
  window.addEventListener('pageshow', handleV17PageShow, { passive: true });
  V17.pullTimer = setInterval(() => {
    if (document.visibilityState === 'hidden' || !navigator.onLine || Date.now() < (Number(V17.nextRetryAt) || 0)) return;
    if (V17.conflict) {
      recoverV17OnResumeV206({ forceAuth: false, forcePull: true }).catch(() => {});
      return;
    }
    if (Date.now() - (Number(AUTH_V161.lastAuthCheckAt) || 0) > 60000)
      recoverV17OnResumeV206({ forceAuth: true, forcePull: true }).catch(() => {});
    else requestV17Refresh({ quiet: true }).catch(() => {});
  }, V17_LIVE_POLL_MS_V1985);
}

/* ===================== V16.1 · Private Login Runtime ===================== */
const AUTH_API = '/api/state';
const AUTH_V161 = {
  authenticated: false,
  username: '',
  checking: false,
  loggingOut: false,
  generation: 0,
};

async function authFetchV161(mode, method = 'GET', body) {
  const url = AUTH_API + '?mode=' + encodeURIComponent(mode);
  const controller = new AbortController(),
    timeoutMs = mode === 'me' && method === 'GET' ? 60000 : 8000,
    timer = setTimeout(() => controller.abort(), timeoutMs);
  const opts = {
    method,
    headers: { Accept: 'application/json' },
    credentials: 'include',
    cache: 'no-store',
    signal: controller.signal,
  };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  try {
    const res = await fetch(url, opts);
    let payload = null;
    try {
      payload = await res.json();
    } catch {}
    if (!res.ok) {
      const err = new Error(payload?.error || 'HTTP ' + res.status);
      err.status = res.status;
      err.payload = payload;
      throw err;
    }
    return payload;
  } catch (err) {
    if (controller.signal.aborted || err?.name === 'AbortError') {
      const e = new Error('登录接口连接超时，请检查网络后重试。');
      e.status = 408;
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function showLoginGateV161(message = '') {
  const gate = $('#loginGate'),
    error = $('#loginError');
  if (!gate) return;
  document.body.classList.add('auth-locked');
  gate.classList.add('show');
  gate.setAttribute('aria-hidden', 'false');
  if (error) error.textContent = message || '';
  $('#logoutBtn')?.setAttribute('hidden', '');
  setCloudStatus('offline', '未登录', '登录后启用 D1 云同步');
  setTimeout(() => $('#loginUsername')?.focus(), 40);
}

function hideLoginGateV161() {
  const gate = $('#loginGate'),
    error = $('#loginError');
  document.body.classList.remove('auth-locked');
  if (gate) {
    gate.classList.remove('show');
    gate.setAttribute('aria-hidden', 'true');
  }
  if (error) error.textContent = '';
  $('#logoutBtn')?.removeAttribute('hidden');
}

async function authenticateAdminV161(username, password) {
  const btn = $('#loginSubmit'),
    error = $('#loginError');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '正在登录…';
  }
  if (error) error.textContent = '';
  try {
    const result = await authFetchV161('login', 'POST', { username, password });
    AUTH_V161.authenticated = true;
    AUTH_V161.username = result.username || username;
    hideLoginGateV161();
    setCloudStatus('syncing', '登录成功', '正在读取云端数据');
    await initDataDrivenV17();
    toast('登录成功，云同步已启用');
    return true;
  } catch (err) {
    let msg = err.payload?.error || '登录失败';
    if (err.status === 429) msg = '尝试次数过多，请稍后再试。';
    else if (err.status === 401) msg = '用户名或密码错误。';
    else if (err.status === 500) msg = '服务器登录变量未配置完整。';
    if (error) error.textContent = msg;
    setCloudStatus('error', '登录失败', msg);
    $('#loginPassword')?.focus();
    $('#loginPassword')?.select();
    return false;
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '登录并同步';
    }
  }
}

$('#loginForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const username = $('#loginUsername').value.trim();
  const password = $('#loginPassword').value;
  if (!username || !password) return;
  doLoginV161(username, password);
});

$('#toggleLoginPassword')?.addEventListener('click', () => {
  const input = $('#loginPassword');
  if (!input) return;
  const visible = input.type === 'password';
  input.type = visible ? 'text' : 'password';
  const button = $('#toggleLoginPassword');
  button.setAttribute('aria-label', visible ? '隐藏密码' : '显示密码');
  button.setAttribute('aria-pressed', visible ? 'true' : 'false');
  button.innerHTML = visible
    ? '<svg class="password-eye-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 6.2A10.7 10.7 0 0 1 12 6c6.1 0 9.5 6 9.5 6a16 16 0 0 1-3.1 3.7M6.2 6.2C3.8 7.8 2.5 12 2.5 12s3.4 6 9.5 6c1.1 0 2.1-.2 3-.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>'
    : '<svg class="password-eye-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.8"/></svg>';
  input.focus();
});

/* ===================== V18.7 · Cloud Status ===================== */
/* V20.03: connection health is independent of pending background writes.
 * V20.02: one verified D1 state drives every status indicator. These events
 * never send requests; the existing bounded 15s D1 health check does that. */
function notifyD1StatusV2002() {
  window.dispatchEvent(new Event('fxnav:d1-status-change'));
}
function getD1SignalV2002() {
  const v = V17,
    mode = String(v.lastStatus || ''),
    now = Date.now();
  const lastOk = Number(v.lastSuccessAt) || 0,
    lastFail = Number(v.lastFailureAt) || 0;
  const base = { code: 'connecting', label: 'PRIVATE NAV · CONNECTING', healthy: false, lastOk, mode };
  if (!navigator.onLine) return { ...base, code: 'offline', label: 'PRIVATE NAV · OFFLINE' };
  if (mode === 'auth-required') return { ...base, code: 'auth', label: 'PRIVATE NAV · LOGIN' };
  if (V17.conflict && parseStored(V17_CONFLICT_KEY_V1971, null)?.kind === 'pending')
    return { ...base, code: 'retrying', label: 'PRIVATE NAV · PENDING' };
  if (v.conflict || mode === 'conflict') return { ...base, code: 'conflict', label: 'PRIVATE NAV · CONFLICT' };
  if (mode === 'auth-required') return { ...base, code: 'auth', label: 'PRIVATE NAV · LOGIN' };
  if (mode === 'error') return { ...base, code: 'error', label: 'PRIVATE NAV · ERROR' };
  if (mode === 'offline') return { ...base, code: 'retrying', label: 'PRIVATE NAV · RETRYING' };
  // Connection health is distinct from a queued theme/bookmark write.
  // Do not turn the connectivity light amber merely because a save is pending.
  const recentVerified = !!(v.ready && lastOk > 0 && lastOk >= lastFail && now - lastOk < 45000);
  if (recentVerified) {
    const saving = !!(v.syncing || v.pushTimer || mode === 'syncing');
    return {
      ...base,
      code: saving ? 'healthy-saving' : 'healthy',
      label: saving ? 'PRIVATE NAV · CONNECTED · SYNCING' : 'PRIVATE NAV · HEALTHY',
      healthy: true,
      saving,
    };
  }
  if (v.cachedOffline) return { ...base, code: 'cached', label: 'PRIVATE NAV · CACHED' };
  if (v.syncing || v.pushTimer || mode === 'syncing') return { ...base, code: 'syncing', label: 'PRIVATE NAV · SYNCING' };
  // An old successful request does not prove ongoing connectivity.
  if (lastOk > 0 && lastOk >= lastFail) return { ...base, code: 'stale', label: 'PRIVATE NAV · VERIFYING' };
  return base;
}
window.__fxnavGetD1SignalV2002 = getD1SignalV2002;
window.__fxnavNotifyD1StatusV2002 = notifyD1StatusV2002;
// A stale verification must not leave the top-right badge green while the
// system console has already switched to amber. Preserve V17.lastStatus so
// the next real health-check can restore its server-confirmed state.
function reconcileD1BadgeV2002(signal) {
  const badge = document.getElementById('cloudStatus');
  const compact = document.getElementById('compactCloudStatus');
  const caption = document.getElementById('cloudStatusText');
  if (!badge || !signal) return;
  if (signal.code === 'stale' && badge.dataset.state === 'synced') {
    badge.dataset.state = 'stale';
    if (compact) compact.dataset.state = 'stale';
    if (caption) caption.textContent = 'D1 待验证';
    badge.title = '上次连接验证已过期，等待自动健康检查；未断定网络离线';
    window.FXSync26?.set('stale', 0, badge.title);
    if (compact && !window.FXSync26) compact.title = badge.title;
  } else if (signal.healthy && badge.dataset.state === 'stale') {
    badge.dataset.state = 'synced';
    if (compact) compact.dataset.state = 'synced';
    if (caption) caption.textContent = AUTH_V161.authenticated ? 'D1 已同步' : '访客只读';
    badge.title = 'Cloudflare D1 最近一次请求验证成功';
    window.FXSync26?.set(AUTH_V161.authenticated ? 'synced' : 'guest', 4, badge.title, Number(V17.lastConfirmedAt) || 0);
    if (compact && !window.FXSync26) compact.title = badge.title;
  }
}
window.__fxnavReconcileD1BadgeV2002 = reconcileD1BadgeV2002;
function setCloudStatus(mode, text, title = '') {
  if (window.V17) {
    window.V17.lastStatus = mode || '';
    // A successful health request does not mean pending data were uploaded.
    if (
      mode === 'synced' &&
      text === 'D1 已同步' &&
      AUTH_V161.authenticated &&
      !V17.conflict &&
      !parseStored(V17_PENDING_KEY_V1985, null) &&
      V17.ready &&
      V17.snapshotAccess === 'admin' &&
      V17.lastSuccessAt > 0
    ) {
      V17.lastConfirmedAt = Date.now();
      STORE.set('fxnav_sync_confirmed_at_v2009', String(V17.lastConfirmedAt));
    }
  }
  const el = $('#cloudStatus'),
    txt = $('#cloudStatusText'),
    compact = $('#compactCloudStatus');
  const detail = title || text || 'Cloudflare D1 SQLite 数据库';
  if (el) {
    el.dataset.state = mode || '';
    if (txt) txt.textContent = text || '';
    el.title = detail;
  }
  if (compact) {
    compact.dataset.state = mode || '';
    compact.title = detail;
  }
  const uiMode =
    mode === 'synced'
      ? !V17.lastSuccessAt
        ? 'stale'
        : AUTH_V161.authenticated && (V17.conflict || !!parseStored(V17_PENDING_KEY_V1985, null))
          ? 'syncing'
          : AUTH_V161.authenticated
            ? 'synced'
            : 'guest'
      : mode === 'syncing'
        ? 'syncing'
        : mode === 'offline'
          ? 'offline'
          : mode || 'stale';
  const confirmed =
    uiMode === 'synced' || uiMode === 'guest'
      ? Number(V17.lastConfirmedAt || V17.lastSuccessAt) || 0
      : Number(V17.lastConfirmedAt || STORE.get('fxnav_sync_confirmed_at_v2009') || 0);
  window.FXSync26?.set(
    uiMode,
    uiMode === 'syncing' ? 2 : uiMode === 'synced' || uiMode === 'guest' ? 4 : 0,
    detail,
    confirmed,
    ['error', 'conflict', 'auth-required'].includes(uiMode)
      ? text
      : uiMode === 'offline' && V17.noDataFailure
        ? '云端离线'
        : ''
  );
  notifyD1StatusV2002();
}

/* V19.46 · Hydrate a COMPLETE D1 snapshot before first render. No cloud write; V17.ready stays false. */
function primeD1CacheV1946() {
  if (STORE.get(V17_CONFLICT_KEY_V1971)) return false;
  const payload = parseStored(V17_CACHE_KEY, null);
  if (
    !payload?.ok ||
    !Array.isArray(payload.categories) ||
    !Array.isArray(payload.sites) ||
    !payload.categories.length ||
    !payload.sites.length
  )
    return false;
  // Full snapshot validation prevents an empty/partial response replacing the navigation.
  const cats = payload.categories,
    rows = payload.sites;
  if (cats.some((c) => !c || typeof c.name !== 'string') || rows.some((r) => !r || !r.id || !r.url || !r.category_name))
    return false;
  loadNavigationRows(cats, rows);
  // Guest favorites are kept in browser. No sync scheduling and no D1 revision claim.
  if (payload.access === 'guest' || payload.authenticated === false) state.hiddenSites = new Set();
  // Only an authenticated bootstrap may show the account's activity.
  const localFav = parseStored('fxnav_guest_favorites_v178', []),
    localRec = parseStored('fxnav_guest_recents_v178', []);
  state.favorites = new Set(Array.isArray(localFav) ? localFav : []);
  state.recents = Array.isArray(localRec) ? localRec.slice(0, 30) : [];
  document.documentElement.dataset.cachedSnapshotV1946 = 'true';
  return true;
}

function primeOfflineSeedV2000() {
  const seed = window.__FXNAV_OFFLINE_SEED_V2000__;
  if (
    !seed ||
    !Array.isArray(seed.categories) ||
    !Array.isArray(seed.sites) ||
    !seed.categories.length ||
    !seed.sites.length
  )
    return false;
  CATEGORIES = seed.categories
    .slice()
    .sort((a, b) => Number(a.sort) - Number(b.sort))
    .map((c) => ({ name: String(c.name || ''), icon: String(c.icon || '•'), count: 0 }));
  BUILTIN_SITES = seed.sites
    .slice()
    .sort((a, b) => Number(a.sort) - Number(b.sort))
    .map((site) => ({
      id: String(site.id),
      name: String(site.name || ''),
      url: String(site.url || ''),
      category: String(site.category || ''),
      domain: String(site.domain || safeDomain(site.url)),
      fullTitle: String(site.fullTitle || site.name || ''),
      icon: '',
      iconUrl: '',
      _sourceIconUrl: '',
      _customIcon: false,
      _v17Updated: '',
    }));
  if (!Array.isArray(state.categoryOrder) || !state.categoryOrder.length)
    state.categoryOrder = CATEGORIES.map((c) => c.name);
  const localFav = parseStored('fxnav_guest_favorites_v178', null),
    localRec = parseStored('fxnav_guest_recents_v178', null);
  if (Array.isArray(localFav)) state.favorites = new Set(localFav);
  if (Array.isArray(localRec)) state.recents = localRec.slice(0, 30);
  if (!state.siteOrder || !Object.keys(state.siteOrder).length) {
    const grouped = Object.create(null);
    seed.sites
      .slice()
      .sort((a, b) => Number(a.sort) - Number(b.sort))
      .forEach((site) => {
        (grouped[site.category] ??= []).push(String(site.id));
      });
    state.siteOrder = grouped;
  }
  return true;
}

// Recover a pending admin snapshot synchronously before any remote request can run.
promotePendingV206();
const __pendingRestoredV2000 = !!(V17.conflict && restorePendingConflictSnapshotV1971());
const __cachedReadyV1946 = __pendingRestoredV2000 || primeD1CacheV1946();
const __seedReadyV2000 = !__cachedReadyV1946 && primeOfflineSeedV2000();
const __localReadyV2000 = __cachedReadyV1946 || __seedReadyV2000;
if (!__localReadyV2000) document.body.classList.add('fx-d1-waiting-v1946');
const __v15Migrated = migrateBuiltinDataV15();
sanitizeState();
if (!__cachedReadyV1946 && __v15Migrated && saveLocalState()) STORE.set(V15_BUILTIN_DATA_KEY, V15_BUILTIN_DATA_VERSION);
applyTheme();
buildNav();
buildCategorySelect();
render();
setTimeout(initPublicAdminV178, 80);

let searchRenderRAF = 0;
function queueSearchRender(value) {
  state.query = value;
  const main = $('#searchInput'),
    compact = $('#compactSearchInput');
  if (main && main.value !== value) main.value = value;
  if (compact && compact.value !== value) compact.value = value;
  $('#clearSearch').classList.toggle('show', !!value);
  document.body.classList.toggle('searching', !!value.trim());
  cancelAnimationFrame(searchRenderRAF);
  searchRenderRAF = requestAnimationFrame(render);
}
$('#searchInput').addEventListener('input', (e) => queueSearchRender(e.target.value));
$('#compactSearchInput').addEventListener('input', (e) => queueSearchRender(e.target.value));

function handleSearchKeydown(e) {
  if (e.key === 'Escape' && state.query) {
    queueSearchRender('');
    e.currentTarget.value = '';
  } else if (e.key === 'Enter') {
    const results = filteredSites();
    if (results.length === 1) {
      recordRecent(results[0].id);
      window.open(results[0].url, '_blank', 'noopener');
    } else if (!results.length) {
      const direct = fxDirectUrlV192(e.currentTarget.value);
      if (direct) window.open(direct, '_blank', 'noopener,noreferrer');
    }
  }
}
$('#searchInput').addEventListener('keydown', handleSearchKeydown);
$('#compactSearchInput').addEventListener('keydown', handleSearchKeydown);
$('#clearSearch').onclick = () => {
  setSearchQuery('', { focus: true });
};

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    const target = $('#compactBar').classList.contains('show') ? $('#compactSearchInput') : $('#searchInput');
    target.focus();
    target.select();
  }
  if (e.key === 'Escape' && !document.activeElement.matches('#searchInput,#compactSearchInput')) {
    closeDrawer();
    setMobileSidebar(false, true);
  }
});

/* V19.73: admin theme preference syncs to D1; guests keep local theme. Density is device-local. */
function toggleThemeV153(next) {
  const root = document.documentElement;
  const current = root.dataset.theme || 'dark';
  if (!['auto', 'dark', 'light', 'neon', 'liquid', 'frosted'].includes(next)) return;
  if (window.FXAppearance) {
    if (next === 'light' || next === 'frosted') {
      try {
        localStorage.setItem('fxstudio_theme', next === 'light' ? 'light' : 'dark');
      } catch (e) {}
    }
    window.FXAppearance.select(next);
    toast(
      next === 'auto'
        ? '已跟随创意工作台'
        : '已固定' + { light: '浅色主题', dark: '深色主题', liquid: '液态玻璃', neon: '霓虹星球', frosted: '夜间主题' }[next]
    );
    return;
  }
  if (next === 'auto') next = 'light';
  if (next === current && !window.__FXNAV_STUDIO_ENTRY__) return;
  window.__FXNAV_STUDIO_ENTRY__ = '';
  /* V18.34: suppress every inherited/card transition before changing data-theme.
     This prevents 200+ cards from animating borders/shadows during a theme swap. */
  const seq = (toggleThemeV153._seq = (toggleThemeV153._seq || 0) + 1);
  root.classList.add('theme-switching');
  root.dataset.theme = next;
  STORE.set(KEYS.theme, next);
  // Persist chosen theme for this account when online; no server writes for guests.
  if (AUTH_V161.authenticated && V17.ready && !V17.conflict) window.__fxCloudSchedulePush?.();
  updateThemeButton();
  syncCompactControls();

  const activeBtn = document.activeElement?.id === 'compactThemeBtn' ? $('#compactThemeBtn') : $('#themeBtn');
  [$('#themeBtn'), $('#compactThemeBtn')].forEach((btn) => btn?.classList.remove('theme-tap-feedback'));

  /* Two paint frames are enough for the target theme to land. Then normal hover
     transitions are restored. Sequence guard keeps rapid repeated taps safe. */
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (seq !== toggleThemeV153._seq) return;
      root.classList.remove('theme-switching');
      if (activeBtn) {
        activeBtn.classList.add('theme-tap-feedback');
        clearTimeout(toggleThemeV153._feedbackTimer);
        toggleThemeV153._feedbackTimer = setTimeout(() => activeBtn.classList.remove('theme-tap-feedback'), 150);
      }
    })
  );

  const names = { dark: '深色主题', light: '浅色主题', liquid: '液态玻璃主题', neon: '霓虹星球主题', frosted: '夜间主题' };
  toast(`已切换${names[next]}`);
}
/* V21.49 — one shared, anchored theme picker for both toolbar variants. */
(function () {
  const triggers = [$('#themeBtn'), $('#compactThemeBtn')];
  const options = [
    ['auto', '跟随工作台'],
    ['light', '浅色主题'],
    ['dark', '深色主题'],
    ['liquid', '液态玻璃'],
    ['neon', '霓虹星球'],
    ['frosted', '夜间主题'],
  ];
  let menu = null,
    anchor = null;
  const rows = () => Array.from(menu.querySelectorAll('[data-pick-theme]'));
  function close(restore = false) {
    if (!anchor) return;
    const previous = anchor;
    anchor = null;
    menu.hidden = true;
    triggers.forEach((b) => b.setAttribute('aria-expanded', 'false'));
    if (restore && previous.getClientRects().length) previous.focus({ preventScroll: true });
  }
  function position() {
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect(),
      vw = document.documentElement.clientWidth,
      vh = window.innerHeight;
    if (
      !rect.width ||
      !rect.height ||
      rect.bottom < 0 ||
      rect.top > vh ||
      (anchor.id === 'compactThemeBtn' && !$('#compactBar').classList.contains('show'))
    ) {
      close();
      return;
    }
    const gap = 8,
      pad = 8;
    menu.style.maxHeight = Math.max(0, vh - 2 * pad) + 'px';
    const width = menu.offsetWidth,
      height = menu.offsetHeight;
    const below = vh - rect.bottom - gap - pad,
      above = rect.top - gap - pad;
    const useBelow = below >= height || below >= above;
    menu.style.maxHeight = Math.max(0, useBelow ? below : above) + 'px';
    menu.style.left = Math.max(pad, Math.min(rect.right - width, vw - width - pad)) + 'px';
    menu.style.top = Math.max(pad, useBelow ? rect.bottom + gap : rect.top - gap - menu.offsetHeight) + 'px';
  }
  function create() {
    menu = document.createElement('div');
    menu.id = 'fx-theme-picker-v2108';
    menu.hidden = true;
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', '选择主题');
    menu.innerHTML =
      '<div class="fx-tp-heading" aria-hidden="true">外观主题 <span>THEME</span></div>' +
      options
        .map(
          ([id, name]) =>
            `<button type="button" role="menuitemradio" aria-checked="false" tabindex="-1" data-pick-theme="${id}"><span class="fx-tp-icon">${themeSvgV1825(id)}</span><span class="fx-tp-name">${name}</span><svg class="fx-tp-check" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 10 3 3 7-7"/></svg></button>`
        )
        .join('');
    document.body.append(menu);
    menu.addEventListener('click', (e) => {
      const item = e.target.closest('[data-pick-theme]');
      if (!item) return;
      const target = item.dataset.pickTheme;
      close(true);
      toggleThemeV153(target);
    });
    menu.addEventListener('keydown', (e) => {
      const items = rows(),
        i = items.indexOf(document.activeElement);
      let next;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(true);
        return;
      }
      if (e.key === 'ArrowDown') next = (i + 1) % items.length;
      else if (e.key === 'ArrowUp') next = (i - 1 + items.length) % items.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = items.length - 1;
      if (next !== undefined) {
        e.preventDefault();
        items[next].focus({ preventScroll: true });
        items[next].scrollIntoView({ block: 'nearest' });
      }
      if (e.key === 'Tab') {
        close(true);
      }
    });
  }
  function open(btn) {
    if (anchor === btn) {
      close(true);
      return;
    }
    if (!menu) create();
    if (anchor) close();
    anchor = btn;
    rows().forEach((item) =>
      item.setAttribute(
        'aria-checked',
        String(item.dataset.pickTheme === (window.FXAppearance?.choice() || document.documentElement.dataset.theme))
      )
    );
    btn.setAttribute('aria-expanded', 'true');
    menu.hidden = false;
    position();
    if (anchor) (menu.querySelector('[aria-checked="true"]') || rows()[0]).focus({ preventScroll: true });
  }
  triggers.forEach((btn) => {
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-controls', 'fx-theme-picker-v2108');
    btn.setAttribute('aria-expanded', 'false');
    btn.onclick = () => open(btn);
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (anchor !== btn) open(btn);
      }
    });
  });
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (anchor && !menu.contains(e.target) && !triggers.some((btn) => btn.contains(e.target))) close();
    },
    { capture: true, passive: true }
  );
  document.addEventListener('focusin', (e) => {
    if (anchor && !menu.contains(e.target) && !triggers.some((btn) => btn.contains(e.target))) close();
  });
  window.addEventListener(
    'resize',
    () => {
      if (anchor) position();
    },
    { passive: true }
  );
  window.addEventListener(
    'scroll',
    () => {
      if (anchor) position();
    },
    { passive: true }
  );
})();
if (window.FXAppearance) {
  const applyAppearance = () => {
    const root = document.documentElement,
      next = FXAppearance.effective();
    window.__FXNAV_STUDIO_ENTRY__ = next;
    if (root.dataset.theme !== next) {
      root.classList.add('theme-switching');
      root.dataset.theme = next;
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
    }
    updateThemeButton();
    syncCompactControls();
  };
  addEventListener('fxnav:appearance', applyAppearance);
  applyAppearance();
  FXAppearance.start();
}
const mobileSidebarMedia = matchMedia('(max-width:1100px)');
function setMobileSidebar(open, moveFocus = false) {
  const sidebar = $('#sidebar'),
    trigger = $('#mobileMenuBtn'),
    mobile = mobileSidebarMedia.matches;
  const wasOpen = sidebar.classList.contains('show'),
    expanded = mobile && open;
  if (!expanded && mobile && ((moveFocus && wasOpen) || sidebar.contains(document.activeElement))) {
    trigger.focus({ preventScroll: true });
  }
  sidebar.classList.toggle('show', expanded);
  sidebar.inert = mobile && !expanded;
  trigger.setAttribute('aria-expanded', String(expanded));
  trigger.title = expanded ? '关闭分类菜单' : '打开分类菜单';
  if (expanded && moveFocus) sidebar.querySelector('.nav-btn')?.focus({ preventScroll: true });
}
$('#mobileMenuBtn').onclick = () => setMobileSidebar(!$('#sidebar').classList.contains('show'), true);
const resetMobileSidebar = () => setMobileSidebar(false);
if (mobileSidebarMedia.addEventListener) mobileSidebarMedia.addEventListener('change', resetMobileSidebar);
else mobileSidebarMedia.addListener(resetMobileSidebar);
resetMobileSidebar();
$('#closeDrawer').onclick = closeDrawer;
$('#backdrop').onclick = closeDrawer;
/* V18.8：Hero 右侧已改为日历 + 时钟。 */
$('#addCategoryBtn').onclick = addCustomCategory;
$('#applyRecommendedCategoryIconsBtn').onclick = applyRecommendedCategoryIcons;
$('#newCategoryGlyph').addEventListener('input', updateNewCategoryGlyphPreview);
updateNewCategoryGlyphPreview();
$('#categoryIconEditorInput').addEventListener('input', updateCategoryIconEditorPreview);
$('#saveCategoryIconEditorBtn').onclick = saveCategoryIconEditor;
bindIconLibraryV1946();
$('#cancelCategoryIconEditorBtn').onclick = closeCategoryIconEditor;
$('#closeCategoryIconEditor').onclick = closeCategoryIconEditor;
$('#categoryIconEditorBackdrop').addEventListener('pointerdown', (e) => {
  if (e.target === $('#categoryIconEditorBackdrop')) closeCategoryIconEditor();
});
$('#categoryIconEditorInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    saveCategoryIconEditor();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    closeCategoryIconEditor();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#categoryIconEditorBackdrop')?.classList.contains('show')) closeCategoryIconEditor();
});
$('#resetCategoryOrderBtn').onclick = resetCategoryOrder;
$('#resetSiteOrderBtn').onclick = resetSiteOrder;
$('#closeSiteEditor').onclick = closeSiteEditor;
$('#cancelSiteEditor').onclick = closeSiteEditor;
$('#restoreSiteInfoBtn').onclick = restoreSiteInfo;
$('#siteEditorBackdrop').addEventListener('pointerdown', (e) => {
  if (e.target === $('#siteEditorBackdrop')) closeSiteEditor();
});
['editSiteName', 'editSiteUrl', 'editSiteIconUrl'].forEach((id) =>
  $('#' + id).addEventListener('input', refreshSiteEditorPreview)
);
$('#moveSearch').addEventListener('input', buildMoveSiteOptions);
$('#moveSiteSelect').addEventListener('change', () => {
  const site = getMoveSite();
  if (site) $('#moveCategorySelect').value = effectiveCategory(site);
  updateMovePreview();
});
$('#moveCategorySelect').addEventListener('change', updateMovePreview);
$('#moveCategoryBtn').onclick = moveSelectedCategory;
$('#restoreCategoryBtn').onclick = restoreSelectedCategory;

$('#contextIconFile').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (file) applyContextIconFile(file);
  e.target.value = '';
});

['newName', 'newUrl', 'newIconUrl'].forEach((id) => $('#' + id).addEventListener('input', refreshIconPreview));
$('#newIconFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    state.pendingIconData = await optimizeIconFile(file);
    refreshIconPreview();
  } catch (err) {
    alert(err?.message || '图标处理失败');
  }
  e.target.value = '';
});
$('#addForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#newName').value.trim();
  const url = $('#newUrl').value.trim();
  const category = $('#newCategory').value;
  const iconUrlRaw = $('#newIconUrl').value.trim();
  try {
    const u = validHttpUrl(url);
    if (!u) throw new Error('请输入有效的 http:// 或 https:// 网址');
    const iconUrl = iconUrlRaw ? validIconValue(iconUrlRaw) : '';
    if (iconUrlRaw && !iconUrl) throw new Error('图标地址只支持 http/https 图片地址');
    const canon = canonicalUrl(u.href);
    const duplicate = allSites().find((s) => canonicalUrl(s.url) === canon);
    if (duplicate) throw new Error(`这个网址已经存在：${duplicate.name}`);
    const id = crypto?.randomUUID
      ? 'c' + crypto.randomUUID()
      : 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const pendingUpload = validIconValue(state.pendingIconData);
    const site = {
      id,
      name: name || u.hostname,
      url: u.href,
      category,
      domain: u.hostname.replace(/^www\./, ''),
      fullTitle: name || u.hostname,
      icon: '',
      iconUrl,
    };
    state.custom.push(site);
    if (!save()) {
      state.custom = state.custom.filter((x) => x.id !== id);
      return;
    }
    e.target.reset();
    state.pendingIconData = '';
    refreshIconPreview();
    buildNav();
    render();
    buildMoveSiteOptions();
    toast('已添加到导航');
    if (pendingUpload) {
      // Save the newly created site to D1 first; otherwise upload-icon returns 404.
      (async () => {
        try {
          await ensureIconSiteCommittedV1966();
          await uploadDataUrlIconV17(id, pendingUpload);
          await confirmIconFromD1V1966(id, true);
          toast('网站已添加，自定义图标已生效');
        } catch (err) {
          alert(`网站已添加，但自定义图标未完成：${err?.message || '图标上传失败'}`);
        }
      })();
    }
  } catch (err) {
    alert(err?.message || '添加失败');
  }
});
function exportBrowserBookmarksV1852() {
  const escapeBookmarkHtml = (value) =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const activeSites = (typeof allSites === 'function' ? allSites() : []).filter((site) => {
    try {
      const u = new URL(String(site?.url || ''));
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  });
  if (!activeSites.length) return toast('没有可导出的有效网站');
  const categories = typeof allCategories === 'function' ? allCategories() : [];
  const addDate = Math.floor(Date.now() / 1000);
  const lines = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>私人导航工具箱</TITLE>',
    '<H1>私人导航工具箱</H1>',
    '<DL><p>',
    `    <DT><H3 ADD_DATE="${addDate}" LAST_MODIFIED="${addDate}">私人导航工具箱</H3>`,
    '    <DL><p>',
  ];
  let exported = 0,
    folderCount = 0;
  const used = new Set();
  const appendCategory = (rawName, catSites) => {
    if (!catSites.length) return;
    const displayName =
      String(
        window.categoryDisplayNameV18?.(rawName) || state.categoryTitleOverrides?.[rawName] || rawName || '未分类'
      ).trim() || '未分类';
    lines.push(`        <DT><H3 ADD_DATE="${addDate}" LAST_MODIFIED="${addDate}">${escapeBookmarkHtml(displayName)}</H3>`);
    lines.push('        <DL><p>');
    catSites.forEach((site) => {
      const href = String(site.url || '').trim();
      const title = String(site.name || site.fullTitle || site.domain || safeDomain(href) || href).trim() || href;
      lines.push(
        `            <DT><A HREF="${escapeBookmarkHtml(href)}" ADD_DATE="${addDate}">${escapeBookmarkHtml(title)}</A>`
      );
      exported++;
      used.add(site.id);
    });
    lines.push('        </DL><p>');
    folderCount++;
  };
  categories.forEach((cat) => {
    const items = activeSites.filter((site) => effectiveCategory(site) === cat.name);
    appendCategory(cat.name, typeof orderedSites === 'function' ? orderedSites(items, cat.name) : items);
  });
  // Safety net for any valid site whose category is no longer present.
  const remaining = activeSites.filter((site) => !used.has(site.id));
  appendCategory('未分类', remaining);
  lines.push('    </DL><p>', '</DL><p>');
  const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  const d = new Date(),
    pad = (n) => String(n).padStart(2, '0'),
    ds = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  a.href = url;
  a.download = `private-nav-bookmarks-${ds}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 800);
  toast(`已导出 ${exported} 个网站 · ${folderCount} 个分类，可导入 Chrome / Edge`);
}

function cleanBookmarkCategoryV1860(value) {
  const text = String(value || '')
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (text || '浏览器书签').slice(0, 24);
}
function bookmarkFolderCategoryV1860(path) {
  const wrappers = new Set([
    'bookmarks',
    'bookmarks bar',
    'bookmarks menu',
    'bookmarks toolbar',
    'other bookmarks',
    'mobile bookmarks',
    '收藏夹',
    '收藏夹栏',
    '书签',
    '书签栏',
    '其他收藏夹',
    '移动设备书签',
    '私人导航工具箱',
  ]);
  const parts = (Array.isArray(path) ? path : []).map((v) => String(v || '').trim()).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    if (!wrappers.has(parts[i].toLowerCase())) return cleanBookmarkCategoryV1860(parts[i]);
  }
  return '浏览器书签';
}
function parseBrowserBookmarksV1860(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const root = doc.querySelector('dl');
  if (!root) throw new Error('没有识别到 Chrome / Edge 书签结构');
  const rows = [];
  const walk = (container, path = []) => {
    const children = [...container.children];
    for (let i = 0; i < children.length; i++) {
      const el = children[i];
      if (el.tagName === 'DT') {
        const direct = [...el.children];
        const h3 = direct.find((x) => x.tagName === 'H3') || null;
        const a = direct.find((x) => x.tagName === 'A') || null;
        if (a) {
          const href = String(a.getAttribute('href') || '').trim();
          try {
            const u = new URL(href);
            if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
            rows.push({
              name: String(a.textContent || u.hostname).trim() || u.hostname,
              url: u.href,
              category: bookmarkFolderCategoryV1860(path),
            });
          } catch {}
        }
        if (h3) {
          let nested = direct.find((x) => x.tagName === 'DL') || null;
          if (!nested) {
            const next = children[i + 1];
            if (next?.tagName === 'DL') {
              nested = next;
              i++;
            }
          }
          if (nested) walk(nested, [...path, String(h3.textContent || '').trim()]);
        } else {
          direct.filter((x) => x.tagName === 'DL').forEach((dl) => walk(dl, path));
        }
      } else if (el.tagName === 'DL') walk(el, path);
      else if (el.tagName === 'P') walk(el, path);
    }
  };
  walk(root, []);
  if (!rows.length) {
    // Fallback for browser-produced HTML that the parser normalized differently.
    doc.querySelectorAll('a[href]').forEach((a) => {
      const href = String(a.getAttribute('href') || '').trim();
      try {
        const u = new URL(href);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
        rows.push({ name: String(a.textContent || u.hostname).trim() || u.hostname, url: u.href, category: '浏览器书签' });
      } catch {}
    });
  }
  return rows;
}
function resolveImportCategoryV1860(name, createdMap) {
  const desired = cleanBookmarkCategoryV1860(name);
  if (createdMap.has(desired)) return createdMap.get(desired);
  const cats = allCategories();
  const exact = cats.find((c) => String(c.name) === desired);
  if (exact) {
    createdMap.set(desired, exact.name);
    return exact.name;
  }
  const byDisplay = cats.find((c) => String(window.categoryDisplayNameV18?.(c.name) || c.name).trim() === desired);
  if (byDisplay) {
    createdMap.set(desired, byDisplay.name);
    return byDisplay.name;
  }
  let actual = desired,
    n = 2;
  const names = new Set(cats.map((c) => String(c.name)));
  while (names.has(actual)) {
    actual = `${desired.slice(0, 20)} ${n++}`.slice(0, 24);
  }
  state.customCategories.push({ name: actual, icon: '◇' });
  if (!state.categoryOrder.includes(actual)) state.categoryOrder.push(actual);
  createdMap.set(desired, actual);
  return actual;
}
async function importBrowserBookmarksV1860(file) {
  if (!AUTH_V161.authenticated)
    return requestAdminV178(
      () => document.getElementById('importBookmarksFile')?.click(),
      '导入浏览器书签会写入 D1，请先登录管理员。'
    );
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) throw new Error('书签 HTML 超过 8MB，请拆分后再导入');
  const parsed = parseBrowserBookmarksV1860(await file.text());
  if (!parsed.length) throw new Error('没有找到可导入的 http/https 网站');
  const existing = new Set(
    allSites()
      .map((s) => canonicalUrl(s.url))
      .filter(Boolean)
  );
  const seen = new Set();
  const fresh = [];
  let duplicates = 0,
    invalid = 0;
  for (const item of parsed) {
    const canon = canonicalUrl(item.url);
    if (!canon) {
      invalid++;
      continue;
    }
    if (existing.has(canon) || seen.has(canon)) {
      duplicates++;
      continue;
    }
    seen.add(canon);
    fresh.push({ ...item, canonical: canon });
  }
  const uniqueFolders = [...new Set(fresh.map((x) => cleanBookmarkCategoryV1860(x.category)))];
  const msg = `检测到 ${parsed.length} 个浏览器书签。\n\n将新增：${fresh.length} 个网站\n自动跳过重复：${duplicates} 个\n分类：${uniqueFolders.length} 个${invalid ? `\n无效网址：${invalid} 个` : ''}\n\n导入后会写入 Cloudflare D1，继续？`;
  if (!fresh.length) {
    toast(`没有需要导入的新网站 · 已跳过 ${duplicates} 个重复项`);
    return;
  }
  if (!(await uiConfirmV1821(msg))) return;
  const createdMap = new Map(),
    added = [];
  for (const item of fresh) {
    const category = resolveImportCategoryV1860(item.category, createdMap);
    const u = new URL(item.url);
    const id = crypto?.randomUUID
      ? 'c' + crypto.randomUUID()
      : 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
    const site = {
      id,
      name:
        String(item.name || u.hostname)
          .trim()
          .slice(0, 120) || u.hostname,
      url: u.href,
      category,
      domain: u.hostname.replace(/^www\./, ''),
      fullTitle:
        String(item.name || u.hostname)
          .trim()
          .slice(0, 180) || u.hostname,
      icon: '',
      iconUrl: '',
    };
    state.custom.push(site);
    added.push(site);
  }
  sanitizeState();
  if (!save()) throw new Error('浏览器本地存储空间不足，导入未保存');
  refreshCategoryUI();
  renderDeletedList();
  buildMoveSiteOptions();
  updateStorageUsage();
  clearTimeout(V17.pushTimer);
  const synced = await pushV17({ force: true });
  if (synced) {
    await refreshV17FromServer({ quiet: true });
    toast(`已导入 ${added.length} 个网站 · 跳过 ${duplicates} 个重复项 · 图标将自动高清缓存`);
  } else toast(`已导入 ${added.length} 个网站到本机，但 D1 同步失败，请稍后点“立即同步”`);
}
function downloadJsonV1860(payload, filename) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// V21.49: same backup dialog and restore pipeline on all pages.
function assertUnifiedBackupReadyV2136() {
  if (!AUTH_V161.authenticated || !V17.ready || V17.snapshotAccess !== 'admin' || V17.cachedOffline || !navigator.onLine)
    throw new Error('请先登录并连接完整的 D1 数据。');
  if (
    V17.conflict ||
    V17.syncing ||
    parseStored(V17_PENDING_KEY_V1985, null) ||
    JSON.stringify(makeV17Snapshot()) !== V17.lastSnapshot
  )
    throw new Error('本机导航尚未同步，请先完成同步或解决冲突。');
}
function openUnifiedBackupV2136() {
  return requestAdminV178(() => {
    if (!window.FXFullBackup) {
      toast('备份组件尚未加载，请刷新页面');
      return;
    }
    window.FXFullBackup.open({ notify: toast, guard: assertUnifiedBackupReadyV2136 });
  }, '全站备份与恢复仅管理员可用。');
}

$('#importBookmarksFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  try {
    if (file) await importBrowserBookmarksV1860(file);
  } catch (err) {
    toast(err?.message || '浏览器书签导入失败');
  } finally {
    e.target.value = '';
  }
});
$('#restoreAllDeletedBtn').onclick = async () => {
  if (!state.hiddenSites.size) return toast('没有已删除的网站');
  const deleted = rawSites().filter((site) => state.hiddenSites.has(site.id));
  const urls = new Set(
    allSites()
      .map((site) => canonicalUrl(site.url))
      .filter(Boolean)
  );
  const restorable = [],
    blocked = [];
  for (const site of deleted) {
    const canon = canonicalUrl(site.url);
    if (canon && urls.has(canon)) {
      blocked.push(site);
      continue;
    }
    if (canon) urls.add(canon);
    restorable.push(site);
  }
  if (!restorable.length) {
    const first = blocked[0];
    return alert(`没有可恢复的网站。\n\n「${first?.name || '已删除记录'}」与当前有效网站网址重复，请先修改其中一个网址。`);
  }
  if (
    !(await uiConfirmV1821(
      `将恢复 ${restorable.length} 个网站${blocked.length ? `，另有 ${blocked.length} 个因网址重复而保留在回收站` : ''}？`
    ))
  )
    return;
  restorable.forEach((site) => state.hiddenSites.delete(site.id));
  if (!save()) {
    restorable.forEach((site) => state.hiddenSites.add(site.id));
    return;
  }
  buildNav();
  render();
  renderDeletedList();
  buildMoveSiteOptions();
  toast(blocked.length ? `已恢复 ${restorable.length} 个；${blocked.length} 个重复记录仍留在回收站` : '已全部恢复');
};
/* V19.68 · Real D1 recycle-bin purge (requires the server-side purge-sites endpoint).
   Never substitute a local-only removal for SQL DELETE, and never claim success
   until the D1 backend confirms the operation and bootstrap no longer returns it. */
async function purgeDeletedSitesV1964(rawIds) {
  const ids = [...new Set((Array.isArray(rawIds) ? rawIds : []).map(String))];
  const targets = rawSites().filter((site) => ids.includes(site.id) && state.hiddenSites.has(site.id));
  if (!targets.length) return toast('回收站中没有可彻底删除的网站');
  if (!AUTH_V161.authenticated) {
    requestAdminV178(() => purgeDeletedSitesV1964(ids), '彻底删除需要管理员登录，且会直接删除 D1 数据库记录。');
    return;
  }
  if (purgeBusyV1964) return toast('正在执行删除，请勿重复操作');
  if (!V17.ready || V17.snapshotAccess !== 'admin' || V17.cachedOffline || !navigator.onLine)
    return toast('D1 未连接，禁止离线彻底删除');
  if (V17.conflict) return toast('请先处理本机待同步修改，再彻底删除');
  if (V17.syncing || V17.pullInFlight) return toast('D1 正在同步，请同步完成后再删除');

  const label = targets.length === 1 ? `「${targets[0].name}」` : `这 ${targets.length} 个网站`;
  if (
    !(await uiConfirmV1821(
      `确认彻底删除${label}？\n\n将从 Cloudflare D1 数据库永久删除；此操作无法通过回收站恢复。建议先导出完整备份。`
    ))
  )
    return;

  purgeBusyV1964 = true;
  const controls = [
    document.getElementById('purgeDeletedCustomBtn'),
    ...document.querySelectorAll('.purge-site-v1964'),
  ].filter(Boolean);
  controls.forEach((btn) => (btn.disabled = true));
  try {
    // Persist unrelated pending site edits before the physical purge. Avoid the
    // previous stale snapshot resurrecting deleted records immediately afterward.
    clearTimeout(V17.pushTimer);
    if (parseStored(V17_PENDING_KEY_V1985, null) || JSON.stringify(makeV17Snapshot()) !== V17.lastSnapshot) {
      if (!(await pushV17({ force: true }))) throw new Error('待同步数据保存失败，彻底删除已取消');
    }
    // This operation is intentionally NOT emulated by the existing sync endpoint:
    // the old endpoint only has an isDeleted flag and may keep omitted rows.
    const result = await v17Request('purge-sites', 'POST', { ids: targets.map((s) => s.id), baseRevision: V17.revision });
    if (result?.ok !== true || !Array.isArray(result.deletedIds) || targets.some((s) => !result.deletedIds.includes(s.id))) {
      throw new Error('D1 后端未确认全部物理删除，未更新本地回收站');
    }
    // Require a fresh server read: a successful HTTP response alone is insufficient.
    const fresh = await v17Request('bootstrap');
    if (fresh?.ok !== true || !Array.isArray(fresh.sites)) throw new Error('无法验证 D1 删除结果，请刷新后核对');
    const remaining = new Set(fresh.sites.map((s) => String(s.id)));
    if (targets.some((s) => remaining.has(s.id))) throw new Error('D1 仍返回已删除记录，永久删除尚未完成');
    if (
      !V17.syncing &&
      !V17.conflict &&
      !parseStored(V17_PENDING_KEY_V1985, null) &&
      JSON.stringify(makeV17Snapshot()) === V17.lastSnapshot
    )
      applyBootstrapV17(fresh);
    else V17.lastPullAt = 0; // Next normal rebase incorporates the deletion and preserves other edits.
    toast(targets.length === 1 ? `「${targets[0].name}」已从 D1 永久删除` : `已从 D1 永久删除 ${targets.length} 个网站`);
  } catch (err) {
    const unsupported =
      [404, 405, 501].includes(Number(err?.status)) ||
      /unknown mode|unsupported mode|不支持.*(操作|模式)/i.test(String(err?.message || ''));
    const message = unsupported
      ? 'D1 后端尚未部署彻底删除接口，数据库未被删除'
      : String(err?.message || 'D1 删除失败，未更新本地回收站');
    toast(message);
  } finally {
    purgeBusyV1964 = false;
    controls.forEach(
      (btn) =>
        (btn.disabled = btn.id === 'purgeDeletedCustomBtn' && !rawSites().some((site) => state.hiddenSites.has(site.id)))
    );
  }
}
$('#purgeDeletedCustomBtn').onclick = () => purgeDeletedSitesV1964([...state.hiddenSites]);

const toTop = $('#toTop');
toTop.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#siteEditorBackdrop')?.classList.contains('show')) closeSiteEditor();
});

/* V15.1 · 单一 RAF 滚动监听
   每个动画帧最多更新一次 UI，避免多个 scroll handler 重复改 class / DOM。 */
let __fxCompactThresholdV171 = 300;
function refreshCompactThresholdV171() {
  const hero = $('#hero');
  if (hero) __fxCompactThresholdV171 = Math.max(180, hero.offsetTop + hero.offsetHeight - 72);
  if (typeof refreshLiquidControlMarker2168 === 'function') refreshLiquidControlMarker2168();
}
function getCompactThresholdV171() {
  return __fxCompactThresholdV171;
}
refreshCompactThresholdV171();
window.addEventListener('resize', () => requestAnimationFrame(refreshCompactThresholdV171), { passive: true });

let __fxScrollRAF = 0;
let __liquidScrolling2168 = false,
  __liquidQuiet2168 = new Set();
const pageScrollActive2171 = () => __liquidScrolling2168;
const liquidScrollActive2168 = () => pageScrollActive2171() && spyLiquidV2167();
const cardHoverArea = document.getElementById('content');
let hoveredCard = null,
  pointerPosition = null,
  hoverRestoreFrame = 0;
function setCardHover(card) {
  if (card === hoveredCard) return;
  const previous = hoveredCard;
  hoveredCard = card;
  previous?.classList.remove('fx-card-hover');
  card?.classList.add('fx-card-hover');
  if (spyLiquidV2167()) cardHoverArea.dispatchEvent(new CustomEvent('fxnav-card-hover', { detail: { previous, card } }));
}
function restoreCardHover() {
  if (!pointerPosition || document.hidden) return;
  const hit = document.elementFromPoint(pointerPosition[0], pointerPosition[1]);
  const card = hit?.closest('.card');
  setCardHover(card && cardHoverArea.contains(card) ? card : null);
}
function scheduleCardHoverRestore() {
  if (!pointerPosition || document.hidden) return;
  hoverRestoreFrame = requestAnimationFrame(() => {
    hoverRestoreFrame = requestAnimationFrame(() => {
      hoverRestoreFrame = 0;
      if (!pageScrollActive2171()) restoreCardHover();
    });
  });
}
function trackCardPointer(e) {
  if (e.pointerType === 'touch') return;
  pointerPosition = [e.clientX, e.clientY];
  if (pageScrollActive2171()) return;
  const card = e.target.closest?.('.card');
  setCardHover(card && cardHoverArea.contains(card) ? card : null);
}
cardHoverArea.addEventListener('pointerover', trackCardPointer, { passive: true });
cardHoverArea.addEventListener('pointermove', trackCardPointer, { passive: true });
cardHoverArea.addEventListener(
  'pointerout',
  (e) => {
    if (e.pointerType === 'touch') return;
    pointerPosition = [e.clientX, e.clientY];
    if (pageScrollActive2171()) return;
    const next = e.relatedTarget?.closest?.('.card');
    setCardHover(next && cardHoverArea.contains(next) ? next : null);
  },
  { passive: true }
);
cardHoverArea.addEventListener(
  'pointerleave',
  () => {
    pointerPosition = null;
    setCardHover(null);
  },
  { passive: true }
);
function quietLiquidNode2168(node) {
  if (!node || __liquidQuiet2168.has(node)) return;
  node.classList.add('fx-liquid-scroll-quiet');
  __liquidQuiet2168.add(node);
}
function clearLiquidQuiet2168() {
  for (const node of __liquidQuiet2168) node.classList.remove('fx-liquid-scroll-quiet');
  __liquidQuiet2168.clear();
}
function setLiquidScrolling2168(on) {
  if (__liquidScrolling2168 === on) return;
  __liquidScrolling2168 = on;
  if (on) {
    cancelAnimationFrame(hoverRestoreFrame);
    hoverRestoreFrame = 0;
    setCardHover(null);
    for (const node of document.querySelectorAll('.tool-btn,.compact-action')) quietLiquidNode2168(node);
  } else {
    clearLiquidQuiet2168();
    scheduleCardHoverRestore();
  }
  if (spyLiquidV2167()) document.dispatchEvent(new Event('fxnav-liquid-scroll-state'));
}
new MutationObserver(() => {
  setLiquidScrolling2168(false);
  document.documentElement.classList.remove('is-scrolling');
}).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
let __fxScrollIdleTimer = 0;
let __fxScrollIdleDeadlineV2136 = 0;
function settleWindowScrollV2136() {
  const remaining = __fxScrollIdleDeadlineV2136 - performance.now();
  if (remaining > 0) {
    __fxScrollIdleTimer = setTimeout(settleWindowScrollV2136, remaining);
    return;
  }
  __fxScrollIdleTimer = 0;
  if (__liquidScrolling2168) setLiquidScrolling2168(false);
  document.documentElement.classList.remove('is-scrolling');
  // Observer owns selection; no redundant correction at scroll end.
}
let __fxToTopVisible = false;
let __liquidControlsIO2168 = null;
function refreshLiquidControlMarker2168() {
  const marker = document.getElementById('fx-liquid-compact-marker');
  if (marker) marker.style.top = `min(${getCompactThresholdV171()}px, calc(100% - 1px))`;
}
function disposeLiquidControls2168() {
  __liquidControlsIO2168?.disconnect();
  __liquidControlsIO2168 = null;
  document.getElementById('fx-liquid-top-marker')?.remove();
  document.getElementById('fx-liquid-compact-marker')?.remove();
  document.getElementById('fx-sidebar-home-marker')?.remove();
}
function bindLiquidControls2168() {
  disposeLiquidControls2168();
  if (typeof IntersectionObserver !== 'function') return;
  const app = document.querySelector('.app');
  if (!app) return;
  const markers = [
    ['fx-liquid-top-marker', 500],
    ['fx-liquid-compact-marker', getCompactThresholdV171()],
    ['fx-sidebar-home-marker', 4],
  ].map(([id, y]) => {
    const el = document.createElement('span');
    el.id = id;
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = `position:absolute;left:1px;top:min(${y}px, calc(100% - 1px));width:1px;height:1px;opacity:0;pointer-events:none;`;
    app.appendChild(el);
    return el;
  });
  // Expanded observation area includes markers below the viewport; an exit at the top
  // changes their state even when the user jumps directly across the threshold.
  __liquidControlsIO2168 = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const show = e.boundingClientRect.bottom <= (e.rootBounds?.top ?? 0);
        if (e.target.id === 'fx-sidebar-home-marker') {
          if (e.isIntersecting) resetSidebarCategoryTop();
          continue;
        }
        if (e.target.id === 'fx-liquid-top-marker') {
          if (show !== __fxToTopVisible) {
            __fxToTopVisible = show;
            toTop.classList.toggle('show', show);
          }
        } else {
          const bar = $('#compactBar');
          if (bar) {
            if (bar.classList.contains('show') !== show) bar.classList.toggle('show', show);
            const hidden = String(!show);
            if (bar.getAttribute('aria-hidden') !== hidden) bar.setAttribute('aria-hidden', hidden);
          }
        }
      }
    },
    { rootMargin: '0px 0px 100000px 0px', threshold: 0 }
  );
  markers.forEach((el) => __liquidControlsIO2168.observe(el));
}
bindLiquidControls2168();
new MutationObserver(bindLiquidControls2168).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-theme'],
});
function handleWindowScroll() {
  if (__liquidControlsIO2168) {
    // No synchronous scrollY/layout reads on the liquid hot path.
    __fxScrollIdleDeadlineV2136 = performance.now() + 140;
    if (!__fxScrollIdleTimer) __fxScrollIdleTimer = setTimeout(settleWindowScrollV2136, 140);
    if (!pageScrollActive2171()) {
      setLiquidScrolling2168(true);
      const menu = $('#categoryContext');
      if (menu?.classList.contains('show')) closeCategoryContext();
    }
    return;
  }
  if (__fxScrollRAF) return;
  __fxScrollRAF = requestAnimationFrame(() => {
    __fxScrollRAF = 0;

    const shouldShowTop = window.scrollY > 500;
    if (shouldShowTop !== __fxToTopVisible) {
      __fxToTopVisible = shouldShowTop;
      toTop.classList.toggle('show', shouldShowTop);
    }

    const compactBar = $('#compactBar');
    const compactShouldShow = window.scrollY > getCompactThresholdV171();
    if (compactBar) {
      if (compactBar.classList.contains('show') !== compactShouldShow)
        compactBar.classList.toggle('show', compactShouldShow);
      const hidden = compactShouldShow ? 'false' : 'true';
      if (compactBar.getAttribute('aria-hidden') !== hidden) compactBar.setAttribute('aria-hidden', hidden);
    }

    const menu = $('#categoryContext');
    if (menu?.classList.contains('show')) closeCategoryContext();

    if (spyLiquidV2167()) setLiquidScrolling2168(true);
    else if (!document.documentElement.classList.contains('is-scrolling')) {
      document.documentElement.classList.add('is-scrolling');
    }

    __fxScrollIdleDeadlineV2136 = performance.now() + 140;
    if (!__fxScrollIdleTimer) __fxScrollIdleTimer = setTimeout(settleWindowScrollV2136, 140);
  });
}

window.addEventListener('scroll', handleWindowScroll, { passive: true });
window.addEventListener('resize', closeCategoryContext, { passive: true });

/* V17.5 management drawer scroll performance */
const __drawerBodyV171 = $('#drawer .drawer-body');
let __drawerIdleV171 = 0;
if (__drawerBodyV171) {
  __drawerBodyV171.addEventListener(
    'scroll',
    () => {
      const drawer = $('#drawer');
      if (drawer && !drawer.classList.contains('is-drawer-scrolling')) drawer.classList.add('is-drawer-scrolling');
      clearTimeout(__drawerIdleV171);
      __drawerIdleV171 = setTimeout(() => drawer?.classList.remove('is-drawer-scrolling'), 120);
    },
    { passive: true }
  );
}

/* V10/V15.1 context menu closing behavior */
document.addEventListener('pointerdown', (e) => {
  const menu = $('#categoryContext');
  if (menu?.classList.contains('show') && !e.target.closest('#categoryContext')) closeCategoryContext();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#categoryContext')?.classList.contains('show')) closeCategoryContext();
});

/* V15.3 delegated mouse-follow glow */
let __cardGlowRAF = 0,
  __cardGlowTarget = null,
  __cardGlowClientX = 0,
  __cardGlowClientY = 0;
if (window.matchMedia?.('(hover:hover) and (pointer:fine)').matches) {
  $('#content').addEventListener(
    'pointermove',
    (e) => {
      if (state.sortMode || document.body.classList.contains('sort-drag-active') || pageScrollActive2171()) return;
      const card = e.target.closest('.card');
      if (!card) return;
      __cardGlowTarget = card;
      __cardGlowClientX = e.clientX;
      __cardGlowClientY = e.clientY;
      if (__cardGlowRAF) return;
      __cardGlowRAF = requestAnimationFrame(() => {
        __cardGlowRAF = 0;
        const target = __cardGlowTarget;
        if (!target || state.sortMode || !target.isConnected || pageScrollActive2171()) return;
        const r = target.getBoundingClientRect();
        const x = (((__cardGlowClientX - r.left) / r.width) * 100).toFixed(1) + '%';
        const y = (((__cardGlowClientY - r.top) / r.height) * 100).toFixed(1) + '%';
        if (target.style.getPropertyValue('--mx') !== x) target.style.setProperty('--mx', x);
        if (target.style.getPropertyValue('--my') !== y) target.style.setProperty('--my', y);
      });
    },
    { passive: true }
  );
}

requestAnimationFrame(() => {
  document.body.classList.add('page-ready');
  syncCompactControls();
});

/* ===================== V15.7 · Command Launcher ===================== */
let __commandIndex = 0,
  __commandItems = [];

function getLauncherResults(q) {
  const query = String(q || '').trim();
  const search = searchQueryV192(query),
    usageStats = getUsageStatsV157(),
    categoryOf = categorySnapshotV2136().of;
  const sites = allSites()
    .map((site) => ({ type: 'site', site, score: fxSmartSearchScoreV192(site, search, usageStats, categoryOf) }))
    .filter((item) => item.score > -9000)
    .sort((a, b) => b.score - a.score)
    .slice(0, 9);
  const cats = query
    ? allCategories()
        .map((category) => {
          const aliases = FX_SEARCH_CATEGORY_ALIASES_V192[category.name] || '';
          const fields = [category.name, aliases].map(fxSearchNormalizeV192);
          const parts = search.tokens.map((token) => fxSearchTokenScoreV192(token, fields));
          return {
            type: 'category',
            category,
            score: parts.length && parts.every(Boolean) ? 70 + parts.reduce((a, b) => a + b, 0) : -9999,
          };
        })
        .filter((item) => item.score > -9000)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
    : [];
  const results = [...cats, ...sites];
  if (query && !results.length) {
    const direct = fxDirectUrlV192(query);
    if (direct) results.push({ type: 'url', url: direct, score: 1 });
  }
  return results;
}

function ensureCommandLauncher() {
  if ($('#commandBackdrop')) return;
  const shell = document.createElement('div');
  shell.id = 'commandBackdrop';
  shell.className = 'command-backdrop';
  shell.setAttribute('aria-hidden', 'true');
  shell.innerHTML = `
    <div class="command-panel" role="dialog" aria-modal="true" aria-label="快速启动">
      <div class="command-search">
        <span class="command-search-symbol">⌕</span>
        <input id="commandInput" autocomplete="off" spellcheck="false" placeholder="搜索名称、域名、用途关键词或网址…" aria-label="快速搜索">
        <span class="command-esc">ESC</span>
      </div>
      <div class="command-body" id="commandBody"></div>
      <div class="command-footer"><span>↑ ↓ 选择</span><span>Enter 打开</span><span>Ctrl / ⌘ + K</span></div>
    </div>`;
  document.body.append(shell);

  shell.addEventListener('pointerdown', (e) => {
    if (e.target === shell) closeCommandLauncher();
  });
  $('#commandInput').addEventListener('input', (e) => renderCommandLauncher(e.target.value));
  $('#commandInput').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveCommandSelection(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveCommandSelection(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      activateCommandSelection();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeCommandLauncher();
    }
  });
}

function renderCommandLauncher(q = '') {
  ensureCommandLauncher();
  const body = $('#commandBody');
  body.innerHTML = '';
  __commandItems = getLauncherResults(q);
  __commandIndex = Math.min(__commandIndex, Math.max(0, __commandItems.length - 1));
  const groupTitle = document.createElement('div');
  groupTitle.className = 'command-group-title';
  groupTitle.textContent = q.trim() ? '搜索结果' : '常用与最近';
  body.append(groupTitle);
  if (!__commandItems.length) {
    const empty = document.createElement('div');
    empty.className = 'command-empty';
    empty.textContent = '没有找到匹配的网站或分类。可尝试名称、域名或用途关键词。';
    body.append(empty);
    return;
  }
  __commandItems.forEach((item, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'command-item' + (index === __commandIndex ? ' active' : '');
    if (item.type === 'category') {
      const icon = document.createElement('span');
      icon.className = 'section-badge';
      renderCategoryIcon(icon, item.category.icon || '•');
      const copy = document.createElement('span');
      copy.className = 'command-copy';
      const name = document.createElement('span');
      name.className = 'command-name';
      name.textContent = item.category.name;
      const meta = document.createElement('span');
      meta.className = 'command-meta';
      meta.textContent = categoryDescription(item.category.name);
      const kind = document.createElement('span');
      kind.className = 'command-kind';
      kind.textContent = '分类';
      copy.append(name, meta);
      btn.append(icon, copy, kind);
    } else if (item.type === 'url') {
      const icon = document.createElement('span');
      icon.className = 'section-badge';
      icon.textContent = '↗';
      const copy = document.createElement('span');
      copy.className = 'command-copy';
      const name = document.createElement('span');
      name.className = 'command-name';
      name.textContent = '直接打开网址';
      const meta = document.createElement('span');
      meta.className = 'command-meta';
      meta.textContent = item.url;
      const kind = document.createElement('span');
      kind.className = 'command-kind';
      kind.textContent = '新标签页';
      copy.append(name, meta);
      btn.append(icon, copy, kind);
    } else {
      btn.append(createSiteIcon(item.site, 'custom-mini-icon'));
      const copy = document.createElement('span');
      copy.className = 'command-copy';
      const name = document.createElement('span');
      name.className = 'command-name';
      name.textContent = item.site.name;
      const meta = document.createElement('span');
      meta.className = 'command-meta';
      meta.textContent = `${effectiveCategory(item.site)} · ${item.site.domain || safeDomain(item.site.url)}`;
      const kind = document.createElement('span');
      kind.className = 'command-kind';
      kind.textContent = state.favorites.has(item.site.id) ? '★ 收藏' : '↗ 打开';
      copy.append(name, meta);
      btn.append(copy, kind);
    }
    btn.onmouseenter = () => {
      __commandIndex = index;
      refreshCommandActive();
    };
    btn.onclick = () => {
      __commandIndex = index;
      activateCommandSelection();
    };
    body.append(btn);
  });
}

function refreshCommandActive() {
  $$('#commandBody .command-item').forEach((el, i) => el.classList.toggle('active', i === __commandIndex));
  const active = $$('#commandBody .command-item')[__commandIndex];
  active?.scrollIntoView({ block: 'nearest' });
}
function moveCommandSelection(delta) {
  if (!__commandItems.length) return;
  __commandIndex = (__commandIndex + delta + __commandItems.length) % __commandItems.length;
  refreshCommandActive();
}
function activateCommandSelection() {
  const item = __commandItems[__commandIndex];
  if (!item) return;
  if (item.type === 'category') {
    state.filter = item.category.name;
    state.query = '';
    $('#searchInput').value = '';
    $('#compactSearchInput').value = '';
    document.body.classList.remove('searching');
    syncNavActive();
    render({ animate: true });
    closeCommandLauncher();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (item.type === 'url') {
    window.open(item.url, '_blank', 'noopener,noreferrer');
    closeCommandLauncher();
  } else {
    recordRecent(item.site.id);
    window.open(item.site.url, '_blank', 'noopener');
    closeCommandLauncher();
  }
}
function openCommandLauncher(seed = '') {
  ensureCommandLauncher();
  const shell = $('#commandBackdrop'),
    input = $('#commandInput');
  shell.classList.add('show');
  shell.setAttribute('aria-hidden', 'false');
  syncOverlayScroll();
  __commandIndex = 0;
  input.value = seed;
  renderCommandLauncher(seed);
  setTimeout(() => {
    input.focus();
    input.select();
  }, 20);
}
function closeCommandLauncher() {
  const shell = $('#commandBackdrop');
  if (!shell) return;
  shell.classList.remove('show');
  shell.setAttribute('aria-hidden', 'true');
  syncOverlayScroll();
}

function initV157() {
  applyDensityV157();
  ensureCommandLauncher();

  $('#densityBtn')?.addEventListener('click', toggleDensityV157);
  $('#compactDensityBtn')?.addEventListener('click', toggleDensityV157);

  document.addEventListener(
    'keydown',
    (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        e.stopImmediatePropagation();
        openCommandLauncher(state.query || '');
      } else if (e.key === 'Escape' && $('#commandBackdrop')?.classList.contains('show')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeCommandLauncher();
      }
    },
    true
  );

  scheduleSectionSpy();
}
initV157();

/* ===================== V15.8 · Sidebar press feedback ===================== */
const __sidebarV158 = $('#sidebar');
if (__sidebarV158) {
  __sidebarV158.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('.nav-btn');
    if (!btn || e.pointerType === 'touch') return;
    btn.classList.add('nav-press');
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) => {
    __sidebarV158.addEventListener(
      type,
      (e) => {
        const btn = e.target.closest?.('.nav-btn');
        if (btn) btn.classList.remove('nav-press');
        else $$('.nav-btn.nav-press').forEach((x) => x.classList.remove('nav-press'));
      },
      { passive: true }
    );
  });
}

/* ===================== V17.15 · Public View / Admin Mode Runtime ===================== */
const GUEST_FAVORITES_KEY_V178 = 'fxnav_guest_favorites_v178';
const GUEST_RECENTS_KEY_V178 = 'fxnav_guest_recents_v178';
let ADMIN_PENDING_V178 = null;

function guestFavoritesV178() {
  const v = parseStored(GUEST_FAVORITES_KEY_V178, []);
  return new Set(Array.isArray(v) ? v : []);
}
function guestRecentsV178() {
  const v = parseStored(GUEST_RECENTS_KEY_V178, []);
  return Array.isArray(v) ? v.slice(0, 30) : [];
}
function saveGuestStateV178() {
  STORE.set(GUEST_FAVORITES_KEY_V178, JSON.stringify([...state.favorites]));
  STORE.set(GUEST_RECENTS_KEY_V178, JSON.stringify(state.recents.slice(0, 30)));
  if ($('#drawer')?.classList.contains('show')) updateStorageUsage();
  return true;
}
function updateAccessUIV178() {
  const admin = !!AUTH_V161.authenticated;
  document.body.classList.toggle('admin-mode', admin);
  document.body.classList.toggle('guest-mode', !admin);
  const accessText = $('#accessModeText');
  if (accessText) accessText.textContent = admin ? '管理员 · 云端可编辑' : '访客 · 只读模式';
  const manage = $('#manageBtn');
  if (manage) {
    const glyph = manage.querySelector('.tool-glyph'),
      copy = manage.querySelector('span:last-child');
    if (glyph) glyph.textContent = admin ? '＋' : '⌁';
    if (copy) copy.textContent = '管理导航';
    manage.title = admin ? '打开管理导航' : '管理员登录后管理导航';
  }
  const compact = $('#compactManageBtn');
  if (compact) {
    compact.textContent = admin ? '＋' : '⌁';
    compact.title = admin ? '管理导航' : '管理员登录后管理导航';
  }
  const logout = $('#logoutBtn');
  if (logout) logout.hidden = !admin;
  if (V17.conflict) {
    const pending = parseStored(V17_CONFLICT_KEY_V1971, null);
    setCloudStatus(
      pending?.kind === 'validation' ? 'error' : pending?.kind === 'pending' ? 'offline' : 'conflict',
      pending?.kind === 'validation' ? 'D1 保存校验失败' : '本机修改待同步',
      pending?.kind === 'validation'
        ? `本机未同步数据已保留：${String(pending.error || '校验未通过').slice(0, 180)}。`
        : '检测到未完成的本机修改；登录并完成安全合并前，不会用云端旧数据覆盖。'
    );
  } else if (V17.cachedOffline)
    setCloudStatus(
      'offline',
      __cachedReadyV1946 ? '本地缓存' : __seedReadyV2000 ? '离线基础目录' : '本地离线模式',
      __cachedReadyV1946
        ? '当前显示最近一次完整 D1 快照；实时云端连接尚未验证'
        : __seedReadyV2000
          ? '当前显示内置目录和本机设置；实时 D1 连接尚未验证'
          : '当前使用本地可用数据；实时 D1 连接尚未验证'
    );
  else if (V17.noDataFailure) setCloudStatus('error', 'D1 不可用', '没有完整缓存，未显示不完整的本地分类');
  else if (V17.lastStatus === 'auth-required')
    setCloudStatus('auth-required', '需要重新登录', '本机数据已保留；请重新验证管理员会话');
  else if (V17.lastStatus === 'offline') setCloudStatus('offline', '等待 D1 重连', V17.lastError || '云端连接尚未成功验证');
  else if (V17.lastStatus === 'error') setCloudStatus('error', 'D1 状态异常', V17.lastError || '最近一次云端请求未成功');
  else if (V17.lastStatus === 'syncing') setCloudStatus('syncing', 'D1 连接中…', '正在验证云端连接');
  else if (!V17.ready)
    setCloudStatus(
      'syncing',
      __cachedReadyV1946 ? '检查云端更新…' : __seedReadyV2000 ? '本地基础目录已显示' : 'D1 连接中…',
      __cachedReadyV1946
        ? '已显示本机缓存，正在核对 D1'
        : __seedReadyV2000
          ? '内置目录已立即显示，正在后台补齐 D1 数据'
          : '正在连接 Cloudflare D1 数据'
    );
  else if (admin && (V17.syncing || !!parseStored(V17_PENDING_KEY_V1985, null)))
    setCloudStatus('syncing', 'D1 待确认', '本机待同步修改尚未获得云端确认');
  else if (V17.lastSuccessAt && Date.now() - V17.lastSuccessAt < 20000)
    setCloudStatus(
      'synced',
      admin ? 'D1 已同步' : '访客只读',
      admin ? `管理员模式 · D1 最近验证成功 · revision ${V17.revision}` : '公开导航读取成功；管理操作仅管理员可用'
    );
  else
    setCloudStatus(
      'stale',
      '等待云端验证',
      admin ? '本机数据已加载，但最近一次 D1 成功验证已过期' : '公开数据已加载，正在重新验证云端连接'
    );
}
function closeLoginGateV178() {
  if (AUTH_V161.authenticated) {
    hideLoginGateV161();
    updateAccessUIV178();
    return;
  }
  ADMIN_PENDING_V178 = null;
  hideLoginGateV161();
  updateAccessUIV178();
}
function requestAdminV178(action, message = '管理员登录后可继续此操作。') {
  if (AUTH_V161.authenticated && (!V17.ready || V17.snapshotAccess !== 'admin')) {
    toast('完整导航数据尚未就绪，当前仅开放浏览；D1 数据验证完成后即可管理。');
    return false;
  }
  if (AUTH_V161.authenticated) {
    action?.();
    return true;
  }
  ADMIN_PENDING_V178 = typeof action === 'function' ? action : null;
  showLoginGateV161(message);
  const btn = $('#loginSubmit');
  if (btn) btn.textContent = '登录管理';
  return false;
}
async function silentAuthCheckV178({ force = false } = {}) {
  if (AUTH_V161.checking) return AUTH_V161.authenticated;
  const previous = !!AUTH_V161.authenticated,
    generation = AUTH_V161.generation;
  AUTH_V161.checking = true;
  AUTH_V161.lastAuthCheckAt = Date.now();
  AUTH_V161.lastAuthErrorStatus = 0;
  AUTH_V161.lastAuthError = '';
  try {
    const result = await authFetchV161('me');
    if (generation !== AUTH_V161.generation) return AUTH_V161.authenticated;
    AUTH_V161.authenticated = !!result.authenticated;
    AUTH_V161.username = result.username || '';
    AUTH_V161.known = true;
    AUTH_V161.authUnavailable = false;
  } catch (err) {
    if (generation !== AUTH_V161.generation) return AUTH_V161.authenticated;
    AUTH_V161.lastAuthErrorStatus = Number(err?.status) || 0;
    AUTH_V161.lastAuthError = String(err?.message || '登录状态检查失败');
    if (Number(err?.status) === 401) {
      AUTH_V161.authenticated = false;
      AUTH_V161.username = '';
      AUTH_V161.known = true;
      AUTH_V161.authUnavailable = false;
    } else {
      // A timeout, proxy switch, DNS failure or 5xx is NOT proof of logout.
      AUTH_V161.authenticated = previous;
      AUTH_V161.authUnavailable = true;
    }
  } finally {
    AUTH_V161.checking = false;
  }
  updateAccessUIV178();
  return AUTH_V161.authenticated;
}
async function initPublicAdminV178() {
  setCloudStatus('syncing', '本地界面已启动', '正在后台验证管理员会话和 D1；不影响当前页面使用');
  // A queued local snapshot is a recovery asset. Promote it before any public
  // bootstrap can arrive, so guest data can never overwrite unsynced admin edits.
  promotePendingV206();
  if (navigator.onLine) await silentAuthCheckV178({ force: true });
  else {
    AUTH_V161.authUnavailable = true;
    AUTH_V161.lastAuthCheckAt = 0;
  }
  if (V17.conflict && !AUTH_V161.authenticated) {
    const restored = restorePendingConflictSnapshotV1971();
    // Restoring a local snapshot is not authentication. Keep server writes locked.
    AUTH_V161.authenticated = false;
    AUTH_V161.username = '';
    if (AUTH_V161.lastAuthErrorStatus === 401) {
      showLoginGateV161('管理员会话已过期。登录后可恢复本机尚未同步的修改。');
      setCloudStatus('auth-required', '需要重新登录', '本机待同步数据已保留；尚未覆盖云端数据。');
    } else
      setCloudStatus(
        'offline',
        '等待验证管理员会话',
        restored ? '本机待同步数据已恢复；网络恢复后重新验证管理员身份。' : '本机存在待同步标记；请勿清理缓存或覆盖数据。'
      );
    window.removeEventListener('online', handleV17Online);
    window.addEventListener('online', handleV17Online, { passive: true });
    window.removeEventListener('focus', handleV17WindowFocus);
    window.addEventListener('focus', handleV17WindowFocus, { passive: true });
    const pendingRecord = parseStored(V17_CONFLICT_KEY_V1971, null);
    if (AUTH_V161.authUnavailable && AUTH_V161.lastAuthErrorStatus !== 401 && pendingRecord?.kind !== 'validation') {
      clearInterval(window.__fxnavPendingRecoveryTimerV2000);
      window.__fxnavPendingRecoveryTimerV2000 = setInterval(() => {
        if (!V17.conflict) {
          clearInterval(window.__fxnavPendingRecoveryTimerV2000);
          window.__fxnavPendingRecoveryTimerV2000 = 0;
          return;
        }
        if (navigator.onLine && document.visibilityState === 'visible')
          recoverV17OnResumeV206({ forceAuth: true, forcePull: true }).catch(() => {});
      }, 15000);
    }
    updateAccessUIV178();
    return;
  }
  if (V17.conflict && AUTH_V161.authenticated) {
    await initDataDrivenV17();
    updateAccessUIV178();
    return;
  }
  // If this device has a complete admin snapshot and the session check succeeded,
  // promote that snapshot as the safe offline baseline before the D1 refresh.
  if (AUTH_V161.authenticated && __cachedReadyV1946 && !V17.ready) {
    const cached = parseStored(V17_CACHE_KEY, null);
    if (cached?.ok && (cached.access === 'admin' || cached.authenticated === true)) {
      V17.cachedOffline = true;
      applyBootstrapV17({ ...cached, __fromLocalCache: true }, { cache: false });
    }
  }
  await initDataDrivenV17();
  updateAccessUIV178();
}
// Keep guest favorites / recents private to that browser.
const __applyBootstrapBeforeV178 = applyBootstrapV17;
applyBootstrapV17 = function (payload, opts = {}) {
  const isGuest = payload?.access === 'guest' || payload?.authenticated === false;
  if (!payload?.__fromLocalCache) {
    AUTH_V161.known = true;
    AUTH_V161.authUnavailable = false;
    AUTH_V161.lastAuthErrorStatus = 0;
    AUTH_V161.lastAuthError = '';
  }
  if (isGuest) {
    const keepCurrent = V17.snapshotAccess !== 'admin' && !AUTH_V161.authenticated;
    const favorites =
      keepCurrent && STORE.get(GUEST_FAVORITES_KEY_V178) === null ? new Set(state.favorites) : guestFavoritesV178();
    const recents =
      keepCurrent && STORE.get(GUEST_RECENTS_KEY_V178) === null ? state.recents.slice(0, 30) : guestRecentsV178();
    opts = { ...opts, guestActivity: { favorites, recents } };
  }
  const ok = __applyBootstrapBeforeV178(payload, opts);
  if (!ok) return ok;
  AUTH_V161.authenticated = !isGuest;
  updateAccessUIV178();
  return ok;
};

// Login now only elevates permissions; public page remains visible without it.
async function doLoginV161(username, password) {
  const ok = await authenticateAdminV161(username, password);
  if (ok) {
    if (V17.conflict) restorePendingConflictSnapshotV1971();
    updateAccessUIV178();
    const pending = ADMIN_PENDING_V178;
    ADMIN_PENDING_V178 = null;
    if (pending) setTimeout(() => pending(), 60);
  }
  const btn = $('#loginSubmit');
  if (btn && !btn.disabled) btn.textContent = '登录管理';
  return ok;
}
async function logoutV161() {
  if (AUTH_V161.loggingOut) return;
  if (V17.syncing) {
    toast('正在保存修改，请在保存完成后退出');
    return;
  }
  AUTH_V161.loggingOut = true;
  const button = $('#logoutBtn');
  if (button) button.disabled = true;
  try {
    const result = await authFetchV161('logout', 'POST', {});
    if (result?.ok !== true || result.authenticated !== false) throw new Error('服务器未确认退出');
  } catch {
    toast('无法确认退出登录，请检查网络后重试');
    return;
  } finally {
    AUTH_V161.loggingOut = false;
    if (button) button.disabled = false;
  }
  AUTH_V161.generation++;
  AUTH_V161.authenticated = false;
  AUTH_V161.username = '';
  V17.ready = false;
  promotePendingV206();
  const visibleIds = new Set(allSites().map((site) => site.id));
  state.favorites = new Set([...guestFavoritesV178()].filter((id) => visibleIds.has(id)));
  state.recents = guestRecentsV178().filter((id) => visibleIds.has(id));
  clearTimeout(V17.pushTimer);
  closeDrawer();
  closeCategoryContext();
  closeSiteEditor();
  hideLoginGateV161();
  render();
  updateAccessUIV178();
  await refreshV17FromServer({ quiet: true });
  if (!AUTH_V161.authenticated) toast('已退出管理员模式，当前为访客只读');
  else toast('浏览器仍连接管理员会话，请重试退出');
}

$('#closeLoginGate')?.addEventListener('click', closeLoginGateV178);
$('#loginGate')?.addEventListener('pointerdown', (e) => {
  if (e.target === $('#loginGate')) closeLoginGateV178();
});
document.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Escape' && $('#loginGate')?.classList.contains('show') && !AUTH_V161.authenticated) {
      e.preventDefault();
      closeLoginGateV178();
    }
  },
  true
);

// 所有可能变更云端导航的入口先检查登录与快照状态。
function openDrawer() {
  return requestAdminV178(() => openDrawerForAdmin(), '管理导航仅管理员可用，请登录后继续。');
}
function toggleSortMode() {
  return requestAdminV178(() => toggleSortModeForAdmin(), '排序会修改云端导航，请先登录管理员。');
}
function openSiteEditor(siteOrId) {
  return requestAdminV178(() => openSiteEditorForAdmin(siteOrId), '编辑网站需要管理员权限。');
}
function chooseContextIcon(site) {
  return requestAdminV178(() => chooseContextIconForAdmin(site), '上传或修改 Logo 需要管理员权限。');
}
function deleteContextSite(site) {
  return requestAdminV178(() => deleteContextSiteForAdmin(site), '删除网站需要管理员权限。');
}
function applyContextCategory(site, target) {
  return requestAdminV178(() => applyContextCategoryForAdmin(site, target), '移动分类需要管理员权限。');
}
function restoreContextCategory(site) {
  return requestAdminV178(() => restoreContextCategoryForAdmin(site), '恢复分类需要管理员权限。');
}
function resetContextIcon(site) {
  return requestAdminV178(() => resetContextIconForAdmin(site), '恢复图标需要管理员权限。');
}

$('#manageBtn').onclick = openDrawer;
$('#compactManageBtn').onclick = openDrawer;
$('#sortModeBtn').onclick = toggleSortMode;
$('#compactSortBtn').onclick = toggleSortMode;
$('#logoutBtn')?.addEventListener(
  'click',
  async (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (AUTH_V161.authenticated && (await uiConfirmV1821('退出管理员模式？'))) logoutV161();
  },
  true
);

// Guest right-click menu: browse / local favorite / copy only. Admin gets full original menu.
function buildCategoryContext(site) {
  if (AUTH_V161.authenticated) return buildAdminCategoryContext(site);
  const menu = $('#categoryContext');
  menu.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'context-head';
  const iconWrap = createContextHeadIconV187(site);
  const copy = document.createElement('div');
  copy.className = 'context-head-copy';
  const name = document.createElement('div');
  name.className = 'context-head-name';
  name.textContent = site.name;
  const cat = document.createElement('div');
  cat.className = 'context-head-category';
  cat.textContent = `${categoryTitle(effectiveCategory(site))} · 访客只读`;
  copy.append(name, cat);
  head.append(iconWrap, copy);
  const tools = document.createElement('div');
  tools.className = 'context-tools';
  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'context-tool full';
  openBtn.innerHTML = '<span class="context-tool-icon">↗</span><span>打开网站</span>';
  openBtn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    recordRecent(site.id);
    closeCategoryContext();
    window.open(site.url, '_blank', 'noopener');
  };
  const favBtn = document.createElement('button');
  favBtn.type = 'button';
  favBtn.className = 'context-tool';
  favBtn.innerHTML = `<span class="context-tool-icon">${state.favorites.has(site.id) ? '★' : '☆'}</span><span>${state.favorites.has(site.id) ? '取消本机收藏' : '收藏到本机'}</span>`;
  favBtn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleFavorite(site.id);
    buildCategoryContext(site);
  };
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'context-tool';
  copyBtn.innerHTML = '<span class="context-tool-icon">⧉</span><span>复制网址</span>';
  copyBtn.onclick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(site.url);
      closeCategoryContext();
      toast('网址已复制');
    } catch {
      await uiPromptV1821('复制网址', site.url);
    }
  };
  const adminBtn = document.createElement('button');
  adminBtn.type = 'button';
  adminBtn.className = 'context-tool full admin-login';
  adminBtn.innerHTML = '<span class="context-tool-icon">⌁</span><span>管理员登录后编辑 / 换图标 / 删除</span>';
  adminBtn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const r = menu.getBoundingClientRect();
    closeCategoryContext();
    requestAdminV178(() => {
      buildAdminCategoryContext(site);
      menu.setAttribute('aria-hidden', 'false');
      positionCategoryContext(menu, Math.min(innerWidth - 20, r.left + 20), Math.min(innerHeight - 20, r.top + 20));
    }, '登录管理员后可编辑网站、移动分类、自定义 Logo 和删除。');
  };
  const note = document.createElement('div');
  note.className = 'context-guest-note';
  note.textContent = '访客只能浏览、复制和在本机收藏；所有云端修改接口均需要管理员会话。';
  tools.append(openBtn, favBtn, copyBtn, adminBtn);
  menu.append(head, tools, note);
}

// Prevent guest mutation through forms if a stale drawer somehow remains open.
document.getElementById('addForm')?.addEventListener(
  'submit',
  (e) => {
    if (!AUTH_V161.authenticated) {
      e.preventDefault();
      e.stopImmediatePropagation();
      requestAdminV178(() => openDrawer(), '添加网站需要管理员权限。');
    }
  },
  true
);

updateAccessUIV178();
/* ===================== V18.7 · Manager Center Runtime ===================== */
(function () {
  const MGR_TAB_KEY = 'fxnav_manager_tab_v18';
  const PAGE_SIZE = 20; // Safe fallback until the drawer geometry is measurable.
  let managerPageSize = PAGE_SIZE;
  let managerSitePage = 1;
  let managerAutoFitFrame = 0;
  let managerSiteSort = 'category';
  let managerSelection = new Set();
  let managerReady = false;

  function v18RootDomain(host) {
    const h = String(host || '')
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/\.$/, '');
    if (!h) return '';
    const parts = h.split('.').filter(Boolean);
    if (parts.length <= 2) return h;
    const multipart = new Set([
      'com.cn',
      'net.cn',
      'org.cn',
      'gov.cn',
      'edu.cn',
      'ac.cn',
      'co.uk',
      'org.uk',
      'gov.uk',
      'ac.uk',
      'com.au',
      'net.au',
      'org.au',
      'co.jp',
      'ne.jp',
      'or.jp',
      'com.hk',
      'com.tw',
      'com.sg',
      'com.br',
    ]);
    const last2 = parts.slice(-2).join('.');
    const last3 = parts.slice(-3).join('.');
    return multipart.has(last2) ? last3 : last2;
  }
  function v18UrlMeta(url) {
    try {
      const u = new URL(String(url || '').trim());
      return {
        href: u.href,
        host: u.hostname.toLowerCase().replace(/^www\./, ''),
        root: v18RootDomain(u.hostname),
        canonical: (
          u.protocol +
          '//' +
          u.hostname.toLowerCase().replace(/^www\./, '') +
          u.pathname.replace(/\/+$/, '') +
          (u.search || '')
        ).replace(/\/$/, ''),
      };
    } catch {
      return { href: '', host: '', root: '', canonical: '' };
    }
  }
  const displayCategory = categoryTitle;
  window.categoryDisplayNameV18 = displayCategory;

  function saveDuplicateIgnoreLocal() {
    STORE.set(DUP_IGNORE_KEY, JSON.stringify([...state.duplicateIgnoreKeys]));
  }

  function saveCategoryTitlesLocal() {
    return STORE.set(CAT_TITLE_KEY, JSON.stringify(state.categoryTitleOverrides || {}));
  }

  // D1 sync: category titles are public-safe UI metadata.
  const __applyBootstrapV18 = applyBootstrapV17;
  applyBootstrapV17 = function (payload, opts = {}) {
    const ok = __applyBootstrapV18(payload, opts);
    if (!ok) return ok;
    saveCategoryTitlesLocal();
    if (AUTH_V161.authenticated) saveDuplicateIgnoreLocal();
    refreshCategoryDisplayV18();
    if (managerReady && document.querySelector('#drawer.show')) updateManagerBadges();
    V17.snapshotAccess = payload?.access || (AUTH_V161.authenticated ? 'admin' : 'guest');
    // Baseline must be captured AFTER every bootstrap wrapper has applied category titles and ignored groups.
    V17.lastSnapshot = JSON.stringify(makeV17Snapshot());
    return ok;
  };

  function patchCategoryLabels() {
    document.querySelectorAll('.nav-btn[data-filter] .nav-name').forEach((el) => {
      const btn = el.closest('.nav-btn');
      const key = btn?.dataset.filter;
      if (key && !['all', 'favorite', 'recent'].includes(key)) el.textContent = displayCategory(key);
    });
    document.querySelectorAll('.section[data-category]').forEach((sec) => {
      const key = sec.dataset.category;
      const h = sec.querySelector('.section-heading-line h2');
      if (h && key) h.textContent = displayCategory(key);
    });
    document
      .querySelectorAll(
        '#newCategory option,#moveCategorySelect option,#editSiteCategory option,#managerCategoryFilter option,#managerBatchCategory option'
      )
      .forEach((o) => {
        if (o.value) o.textContent = displayCategory(o.value);
      });
  }
  function refreshCategoryDisplayV18() {
    patchCategoryLabels();
    if (managerReady) renderCategoryManager();
    if (managerReady) renderManagerSites();
  }

  // V20.08 统一分类管理：内置和新增分类都只用「标题」修改显示名称，
  // 分类内部键与网站归属不改变；categoryTitleOverrides 经现有 D1 settings 同步。
  const __renderCategoryManagerV18 = renderCategoryManager;
  renderCategoryManager = function () {
    if (!document.querySelector('#drawer.show .manager-panel.active[data-panel="categories"]')) return;
    const r = __renderCategoryManagerV18();
    document.querySelectorAll('#categoryManagerList .category-manager-item').forEach((row) => {
      const key = row.dataset.category;
      if (!key) return;
      const copy = row.querySelector('.category-manager-copy');
      const b = copy?.querySelector('b');
      if (b) b.textContent = displayCategory(key);
      const actions = row.querySelector('.category-manager-actions');
      if (actions) {
        if (!actions.querySelector('.manager-category-title-btn')) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'cat-mini manager-category-title-btn';
          btn.innerHTML =
            '<svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 5 5 5M4 20l5-1L20 8l-4-4L5 15z"/></svg>';
          btn.setAttribute('aria-label', '修改分类标题');
          btn.title = '修改分类标题，网站和分类归属不变；修改会同步到 D1';
          btn.onclick = async () => {
            const current = displayCategory(key);
            const next = await uiPromptV1821(`修改分类标题\n\n当前分类：${key}\n留空可恢复默认标题。`, current);
            if (next === null) return;
            const clean = String(next).trim().slice(0, 28);
            if (clean && allCategories().some((c) => c.name !== key && displayCategory(c.name) === clean)) {
              toast('已有同名分类，请使用其他名称');
              return;
            }
            const before = { ...(state.categoryTitleOverrides || {}) };
            if (!clean || clean === key) delete state.categoryTitleOverrides[key];
            else state.categoryTitleOverrides[key] = clean;
            if (!saveCategoryTitlesLocal()) {
              state.categoryTitleOverrides = before;
              toast('本地保存失败，分类标题未更改');
              return;
            }
            if (!save()) {
              state.categoryTitleOverrides = before;
              saveCategoryTitlesLocal();
              toast('保存失败，分类标题未更改');
              return;
            }
            buildNav();
            render();
            renderCategoryManager();
            buildCategorySelect();
            buildMoveCategorySelect();
            buildMoveSiteOptions();
            renderManagerSites();
            toast(clean && clean !== key ? `分类标题已修改为「${clean}」` : '分类标题已恢复默认');
          };
          const firstAction = actions.children[1] || null;
          actions.insertBefore(btn, firstAction);
        }
      }
    });
    patchCategoryLabels();
    return r;
  };

  function findTitleRow(text) {
    return (
      [...document.querySelectorAll('#drawer .custom-title-row')].find(
        (row) => row.querySelector('h3')?.textContent.trim() === text
      ) || null
    );
  }
  function moveBlockFromTitle(titleText, panel, stopTitleText) {
    const start = findTitleRow(titleText);
    if (!start) return;
    let node = start;
    while (node) {
      const next = node.nextElementSibling;
      if (
        node !== start &&
        node.classList?.contains('custom-title-row') &&
        node.querySelector('h3')?.textContent.trim() === stopTitleText
      )
        break;
      if (node.classList?.contains('admin-divider')) {
        node.remove();
        break;
      }
      panel.append(node);
      node = next;
    }
  }

  function setTab(tab) {
    const tabs = [...document.querySelectorAll('.manager-tab')];
    if (!tabs.some((x) => x.dataset.tab === tab)) tab = 'overview';
    STORE.set(MGR_TAB_KEY, tab);
    tabs.forEach((b) => {
      const active = b.dataset.tab === tab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    document.querySelectorAll('.manager-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === tab));
    const body = document.querySelector('#drawer .drawer-body');
    if (body) body.scrollTop = 0;
    if (tab === 'sites') {
      managerSitePage = 1;
      rebuildManagerCategorySelects();
      renderManagerSites();
      scheduleManagerAutoFit();
    }
    if (tab === 'categories') {
      renderCategoryManager();
      patchCategoryLabels();
      scheduleManagerAutoFit();
    }
    if (tab === 'recycle') renderDeletedList();
    if (tab === 'data') renderDataPanel();
    if (tab === 'duplicates') renderDuplicatesV18();
    if (tab === 'overview') updateManagerBadges();
  }
  window.setManagerTabV18 = setTab;

  let duplicateCount = 0;
  window.__fxnavDuplicateStatsV18 = () => ({
    scanned: true,
    count: duplicateCount,
    ignored: state.duplicateIgnoreKeys.size,
  });
  function updateManagerBadges(groups = duplicateGroupsV18()) {
    if (!managerReady || !document.querySelector('#drawer.show')) return;
    duplicateCount = groups.length;
    const count = document.getElementById('duplicateCount');
    if (count) count.textContent = duplicateCount + ' 组';
    if (document.querySelector('.manager-panel.active[data-panel="overview"]')) {
      renderManagerMetrics(groups);
      window.renderManagerOverviewV1831?.();
    }
  }
  function renderManagerMetrics(groups) {
    const box = document.getElementById('managerMetrics');
    if (!box) return;
    const visibleCustom = state.custom.filter((site) => !state.hiddenSites.has(site.id)).length;
    box.innerHTML = `
      <div class="metric-card"><span><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/></svg>全部网站</span><strong>${allSites().length}</strong></div>
      <div class="metric-card"><span><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>我的新增</span><strong>${visibleCustom}</strong></div>
      <div class="metric-card"><span><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7"/></svg>已删除/隐藏</span><strong>${state.hiddenSites.size}</strong></div>
      <div class="metric-card dup"><span><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 4H6a2 2 0 0 0-2 2v10"/></svg>重复分组</span><strong>${groups.length}</strong></div>
    `;
  }

  function makePanel(id) {
    const p = document.createElement('section');
    p.className = 'manager-panel';
    p.dataset.panel = id;
    return p;
  }

  function setupManagerCenter() {
    if (managerReady) return;
    const drawer = document.getElementById('drawer');
    const head = drawer?.querySelector('.drawer-head');
    const body = drawer?.querySelector('.drawer-body');
    if (!head || !body) return;

    const tabs = document.createElement('div');
    tabs.id = 'managerTabs';
    tabs.className = 'manager-tabs';
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', '导航管理页面');
    tabs.innerHTML = `
      <button class="manager-tab" type="button" data-tab="overview">概览</button>
      <button class="manager-tab" type="button" data-tab="sites">网站</button>
      <button class="manager-tab" type="button" data-tab="categories">分类</button>
      <button class="manager-tab" type="button" data-tab="duplicates">重复检测</button>
      <button class="manager-tab" type="button" data-tab="recycle">回收站</button>
      <button class="manager-tab" type="button" data-tab="data">数据</button>
    `;
    head.append(tabs);

    const overview = makePanel('overview');
    const sites = makePanel('sites');
    const categories = makePanel('categories');
    const duplicates = makePanel('duplicates');
    const recycle = makePanel('recycle');
    const data = makePanel('data');

    // Overview
    const firstNote = body.querySelector(':scope > .admin-note');
    const metrics = document.createElement('div');
    metrics.id = 'managerMetrics';
    metrics.className = 'manager-metrics';
    for (const id of ['addForm', 'movePreview', 'deletedList']) document.getElementById(id)?.classList.add('admin-surface');
    overview.innerHTML = `
      <div class="manager-quick-grid">
        <button class="manager-quick" type="button" data-go="sites" data-add="1"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><b>新增网站</b></button>
        <button class="manager-quick" type="button" data-go="duplicates" data-scan="1"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><b>扫描重复</b></button>
        <button class="manager-quick" type="button" data-go="categories"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5h7l2 3h9v12H3z"/></svg><b>分类设置</b></button>
        <button class="manager-quick" type="button" data-go="data"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 4 16 4 16 0V5M4 12v7c0 4 16 4 16 0v-7"/></svg><b>数据与备份</b></button>
      </div>
      <div class="manager-overview-dashboard" id="managerOverviewDashboard" aria-live="polite"></div>
    `;
    if (metrics) overview.insertBefore(metrics, overview.querySelector('.manager-quick-grid'));
    if (firstNote) overview.append(firstNote);

    // Sites
    sites.innerHTML = `
      <div class="manager-site-toolbar">
        <input id="managerSiteSearch" placeholder="搜索网站名称、域名或分类">
        <select id="managerCategoryFilter"><option value="">全部分类</option></select>
        <select id="managerSiteSort" aria-label="网站排序"><option value="category">分类顺序</option><option value="name">名称 A–Z</option><option value="name-desc">名称 Z–A</option></select>
        <select id="managerPageSize" aria-label="每页显示数量"><option value="auto" selected>自动适配</option><option value="12">每页 12 条</option><option value="20">每页 20 条</option><option value="30">每页 30 条</option></select>
        <button class="btn primary" type="button" id="managerToggleAdd" aria-expanded="false" aria-controls="managerAddWrap">＋ 新增网站</button>
      </div>
      <div class="manager-add-wrap" id="managerAddWrap"></div>
      <div class="mgr2150-list-head mgr54-list-head"><label><input type="checkbox" id="mgr54SelectShown"> 全选本页</label><span id="mgr54SiteCount" aria-live="polite"></span><div class="mgr54-view-toggle" role="group" aria-label="网站排列"><button type="button" id="mgr54Grid" aria-pressed="true" title="双列">▦</button><button type="button" id="mgr54List" aria-pressed="false" title="单列">☰</button></div></div>
      <div class="manager-site-list" id="managerSiteList"></div>
      ${managerPaginationMarkup('managerSitePagination', false)}
      <div class="manager-batch-bar" id="managerBatchBar">
        <span class="manager-batch-count" id="managerBatchCount">已选 0 项</span>
        <select id="managerBatchCategory"></select>
        <button class="btn" type="button" id="managerBatchMove">批量移动</button>
        <button class="btn" type="button" id="managerBatchRefreshIcons">刷新图标</button>
        <button class="btn" type="button" id="managerBatchFavorite">加入收藏</button>
        <button class="btn" type="button" id="managerBatchExport">导出选中</button>
        <button class="btn danger-text" type="button" id="managerBatchDelete">批量删除</button>
      </div>
    `;
    const siteList = sites.querySelector('#managerSiteList');
    function setSiteLayout(mode) {
      mode = mode === 'list' ? 'list' : 'grid';
      siteList.dataset.layout = mode;
      STORE.set('fxnav_manager_site_layout_v2154', mode);
      sites.querySelector('#mgr54Grid').setAttribute('aria-pressed', String(mode === 'grid'));
      sites.querySelector('#mgr54List').setAttribute('aria-pressed', String(mode === 'list'));
      managerSitePage = 1;
      requestAnimationFrame(() => renderManagerSites());
    }
    setSiteLayout(STORE.get('fxnav_manager_site_layout_v2154') || 'grid');
    sites.querySelector('#mgr54Grid').onclick = () => setSiteLayout('grid');
    sites.querySelector('#mgr54List').onclick = () => setSiteLayout('list');
    sites.querySelector('#mgr54SelectShown').onchange = (e) => {
      siteList.querySelectorAll('.manager-site-row').forEach((row) => {
        const check = row.querySelector('.manager-check');
        check.checked = e.target.checked;
        if (check.checked) managerSelection.add(row.dataset.siteId);
        else managerSelection.delete(row.dataset.siteId);
      });
      updateBatchBar();
    };
    const addWrap = sites.querySelector('#managerAddWrap');
    const addForm = document.getElementById('addForm');
    if (addForm) addWrap.append(addForm);

    // V19.98: one liquid toolbar; the create form opens only when requested.
    categories.innerHTML = `<div class="manager-category-toolbar">
      <input id="managerCategorySearch" type="search" placeholder="搜索分类名称" aria-label="搜索分类名称">
      <span class="manager-category-total" id="managerCategoryTotal" aria-live="polite">23 / 23 个分类</span>
      <select id="managerCategoryPageSize" aria-label="分类每页显示数量"><option value="auto" selected>自动适配</option><option value="8">每页 8 条</option><option value="12">每页 12 条</option><option value="16">每页 16 条</option><option value="20">每页 20 条</option></select>
      <button class="btn primary" type="button" id="managerCategoryAdd" aria-expanded="false" aria-controls="managerCategoryCreatePanel">＋ 新增分类</button>
    </div>`;
    moveBlockFromTitle('分类管理', categories, '分类移动');
    const categoryFields = categories.querySelector(':scope > .form-grid');
    const categoryActions = categories.querySelector(':scope > .admin-actions');
    if (categoryFields && categoryActions) {
      const createPanel = document.createElement('section');
      createPanel.className = 'manager-category-create';
      createPanel.id = 'managerCategoryCreatePanel';
      createPanel.hidden = true;
      createPanel.setAttribute('aria-label', '新增分类');
      const createActions = document.createElement('div');
      createActions.className = 'admin-actions';
      const createButton = categoryActions.querySelector('#addCategoryBtn');
      const chooseIcon = categoryActions.querySelector('#openNewCategoryIconLibraryBtn');
      if (createButton) {
        createButton.textContent = '创建分类';
        createActions.append(createButton);
      }
      if (chooseIcon) createActions.append(chooseIcon);
      createPanel.append(categoryFields, createActions);
      const tools = document.createElement('div');
      tools.className = 'manager-category-tools';
      ['applyRecommendedCategoryIconsBtn', 'resetCategoryOrderBtn', 'resetSiteOrderBtn'].forEach((id) => {
        const button = categoryActions.querySelector('#' + id);
        if (button) tools.append(button);
      });
      categoryActions.remove();
      const list = categories.querySelector('#categoryManagerList');
      categories.insertBefore(createPanel, list || null);
      if (list) list.after(tools);
      else categories.append(tools);
    }
    moveBlockFromTitle('分类移动', categories, '已删除网站');
    // 版本 V19.68：分类页不再出现重复标题及冗长说明。
    // “分类 23”已显示在顶部标签，保留隐藏的原分类数接口，避免影响计数逻辑。
    const redundantCategoryHeading = categories.querySelector(':scope > .custom-title-row');
    if (redundantCategoryHeading) {
      const countNode = redundantCategoryHeading.querySelector('#categoryManageCount');
      if (countNode) {
        countNode.hidden = true;
        categories.prepend(countNode);
      }
      redundantCategoryHeading.remove();
    }

    const moveHeading = [...categories.querySelectorAll(':scope > .custom-title-row')].find(
      (row) => row.querySelector('h3')?.textContent.trim() === '分类移动'
    );
    if (moveHeading) {
      const overlay = document.createElement('div');
      overlay.className = 'mgr54-move-overlay';
      overlay.hidden = true;
      const movePanel = document.createElement('section');
      movePanel.className = 'mgr54-move-panel';
      movePanel.setAttribute('role', 'dialog');
      movePanel.setAttribute('aria-labelledby', 'mgr54MoveTitle');
      const moveTitle = moveHeading.querySelector('h3');
      moveTitle.id = 'mgr54MoveTitle';
      moveTitle.textContent = '移动网站到分类';
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'btn icon mgr54-move-close';
      close.textContent = '×';
      close.setAttribute('aria-label', '关闭分类移动');
      moveHeading.append(close);
      let node = moveHeading;
      while (node) {
        const next = node.nextElementSibling;
        movePanel.append(node);
        node = next;
      }
      overlay.append(movePanel);
      drawer.append(overlay);
      const tools = categories.querySelector('.manager-category-tools');
      const toolsMenu = document.createElement('details');
      toolsMenu.className = 'mgr54-category-tools mgr60-tools';
      toolsMenu.innerHTML =
        '<summary aria-label="排序与图标工具" title="排序与图标工具"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.5"/></svg></summary>';
      if (tools) {
        toolsMenu.append(tools);
        categories.querySelector('.manager-category-toolbar').append(toolsMenu);
        tools.addEventListener('click', (e) => {
          if (e.target.closest('button')) toolsMenu.open = false;
        });
        document.addEventListener('pointerdown', (e) => {
          if (toolsMenu.open && !toolsMenu.contains(e.target)) toolsMenu.open = false;
        });
        document.addEventListener(
          'keydown',
          (e) => {
            if (e.key === 'Escape' && toolsMenu.open) {
              toolsMenu.open = false;
              e.stopImmediatePropagation();
              toolsMenu.querySelector('summary').focus();
            }
          },
          true
        );
      }
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'btn mgr54-move-open';
      open.innerHTML =
        '<svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h6l2 3h10v10H3zM12 3h8m-3-3 3 3-3 3"/></svg><span>移动网站</span>';
      categories.querySelector('.manager-category-toolbar').insertBefore(open, toolsMenu.parentElement ? toolsMenu : null);
      const hide = (restore = true) => {
        overlay.hidden = true;
        if (restore && open.isConnected && drawer.classList.contains('show')) open.focus({ preventScroll: true });
      };
      open.onclick = () => {
        toolsMenu.open = false;
        overlay.hidden = false;
        buildMoveCategorySelect();
        buildMoveSiteOptions();
        close.focus({ preventScroll: true });
      };
      close.onclick = () => hide();
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) hide();
      });
      document.addEventListener(
        'keydown',
        (e) => {
          if (
            e.key === 'Escape' &&
            !overlay.hidden &&
            !document.querySelector('.liquid-select-menu') &&
            !document.querySelector('.fx-dialog.show')
          ) {
            e.preventDefault();
            e.stopImmediatePropagation();
            hide();
          }
        },
        true
      );
      new MutationObserver(() => {
        if (!drawer.classList.contains('show') && !overlay.hidden) hide(false);
      }).observe(drawer, { attributes: true, attributeFilter: ['class'] });
    }
    // Duplicates
    const dupPanel = document.createElement('section');
    dupPanel.id = 'duplicatePanel';
    dupPanel.className = 'duplicate-panel';
    dupPanel.innerHTML = `          <div class="custom-title-row">
            <div><h3>重复检测</h3><p class="mgr2149-panel-help">检查相同网址及同域名的疑似重复网站。</p></div>
            <span class="custom-count" id="duplicateCount">0 组</span>
          </div>

          <div class="duplicate-toolbar">
            <button class="btn" type="button" id="scanDuplicatesBtn">扫描重复项</button>
            <button class="btn" type="button" id="jumpDeletedBtn">打开回收站</button>
          </div>
          <div class="duplicate-list" id="duplicateList"></div>
`;
    dupPanel.querySelector('#jumpDeletedBtn').onclick = () => setTab('recycle');
    duplicates.append(dupPanel);

    // Recycle
    recycle.innerHTML = `
    `;
    moveBlockFromTitle('已删除网站', recycle, '');

    // Data
    data.innerHTML = `
      <header class="mgr86-section-header mgr55-data-head">
        <div><span class="mgr86-kicker">DATA CENTER</span><h3>云端数据</h3><p>多设备自动同步与数据管理</p></div>
        <span class="mgr86-state-chip"><i aria-hidden="true"></i>云端优先</span>
      </header>
      <section class="manager-data-card mgr55-cloud" aria-label="云端同步中心">
        <div class="mgr55-cloud-head"><span class="mgr55-action-icon"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18a5 5 0 1 1 .8-9.9A6 6 0 0 1 19 11a3.5 3.5 0 0 1-.5 7H7Z"/><path d="m10 13 2 2 4-4"/></svg></span><div class="mgr55-cloud-title"><span>云端同步中心</span><b id="mgr91SyncState" aria-live="polite">等待验证</b></div><button class="btn mgr55-sync-button" type="button" id="mgr91SyncPush"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14-5L3 9m0-5v5h5M4 13a8 8 0 0 0 14 5l3-3m0 5v-5h-5"/></svg> 立即同步</button></div>
        <p id="managerD1Info">正在读取当前数据状态…</p>
        <div class="mgr55-stats" aria-live="polite">
          <div><span>D1 版本</span><b id="mgr91SyncRevision">—</b></div>
          <div><span>本机待同步</span><b id="mgr91SyncPending">检查中</b></div>
          <div><span>最近确认同步</span><b id="mgr91SyncLast">尚无记录</b></div>
        </div>
        <div class="mgr55-cloud-foot"><p id="mgr91SyncDetail">状态以实际 D1 请求结果为准；本地缓存不等于云端已连接。</p><button class="btn" type="button" id="mgr91SyncCheck">检查连接</button></div>
      </section>
      <h4 class="mgr55-section-label">数据管理 <span>MANAGEMENT</span></h4>
      <section class="manager-data-card mgr55-data-actions" aria-label="数据管理"><button type="button" class="btn mgr55-data-action" id="managerDisasterBackup"><span class="mgr55-action-icon"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 4 16 4 16 0V5M4 12v7c0 4 16 4 16 0v-7"/></svg></span><span class="mgr55-action-copy"><b>全站备份与恢复</b><small>导航、工作台、封面及壁纸 · 全站书签</small></span><span class="mgr55-action-arrow"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></span></button><button type="button" class="btn mgr55-data-action" id="managerExportBookmarks"><span class="mgr55-action-icon"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4V3Z"/></svg></span><span class="mgr55-action-copy"><b>导出浏览器书签</b><small>本机私人导航 · HTML 格式 · 支持离线</small></span><span class="mgr55-action-arrow"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></span></button><button type="button" class="btn mgr55-data-action" id="managerImportBookmarks"><span class="mgr55-action-icon"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/></svg></span><span class="mgr55-action-copy"><b>导入浏览器书签</b><small>从浏览器导入收藏网址</small></span><span class="mgr55-action-arrow"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></span></button><button type="button" class="btn mgr55-data-action" id="managerGoSites"><span class="mgr55-action-icon"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 6-6 4 4 3-3 5 5"/></svg></span><span class="mgr55-action-copy"><b>管理网站图标</b><small>进入网站管理，编辑或批量刷新图标</small></span><span class="mgr55-action-arrow"><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></span></button></section>

    `;

    body.replaceChildren(overview, sites, categories, duplicates, recycle, data);

    tabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.manager-tab');
      if (btn) setTab(btn.dataset.tab);
    });
    overview.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-go]');
      if (!btn) return;
      const tab = btn.dataset.go;
      setTab(tab);
      if (btn.dataset.add === '1')
        setTimeout(() => {
          if (!document.getElementById('managerAddWrap')?.classList.contains('show'))
            document.getElementById('managerToggleAdd')?.click();
          else document.getElementById('newName')?.focus();
        }, 30);
    });

    document.getElementById('managerToggleAdd')?.addEventListener('click', () => {
      const wrap = document.getElementById('managerAddWrap');
      const open = !!wrap?.classList.toggle('show');
      const button = document.getElementById('managerToggleAdd');
      if (button) {
        button.setAttribute('aria-expanded', String(open));
        button.textContent = open ? '收起新增' : '＋ 新增网站';
      }
      managerSitePage = 1;
      requestAnimationFrame(() => renderManagerSites());
      if (open) document.getElementById('newName')?.focus();
    });
    document.getElementById('managerCancelAdd')?.addEventListener('click', () => {
      if (document.getElementById('managerAddWrap')?.classList.contains('show')) {
        document.getElementById('managerToggleAdd')?.click();
        document.getElementById('managerToggleAdd')?.focus();
      }
    });
    document.getElementById('managerSiteSearch')?.addEventListener('input', () => {
      managerSitePage = 1;
      renderManagerSites();
    });
    document.getElementById('managerCategoryFilter')?.addEventListener('change', () => {
      managerSitePage = 1;
      renderManagerSites();
    });
    document.getElementById('managerSiteSort')?.addEventListener('change', (e) => {
      managerSiteSort = e.target.value;
      managerSitePage = 1;
      renderManagerSites();
    });
    document.getElementById('managerPageSize')?.addEventListener('change', () => {
      managerSitePage = 1;
      renderManagerSites();
    });
    const sitePager = document.getElementById('managerSitePagination');
    bindManagerPagination(sitePager, {
      action: (action) => {
        const max = managerSiteTotalPages(),
          current = managerSitePage;
        managerSitePage =
          action === 'first'
            ? 1
            : action === 'last'
              ? max
              : action === 'prev'
                ? Math.max(1, current - 1)
                : Math.min(max, current + 1);
        const body = document.querySelector('#drawer .drawer-body');
        if (body) body.scrollTop = 0;
        renderManagerSites();
      },
      go: (value) => {
        const n = Number.parseInt(value, 10);
        if (!Number.isFinite(n)) return;
        managerSitePage = Math.max(1, Math.min(managerSiteTotalPages(), n));
        const body = document.querySelector('#drawer .drawer-body');
        if (body) body.scrollTop = 0;
        renderManagerSites();
      },
    });
    document.getElementById('managerCategorySearch')?.addEventListener('input', () => {
      if (window.__fxnavCategoryPager) window.__fxnavCategoryPager.page = 1;
      renderCategoryManager();
    });
    document.getElementById('managerCategoryAdd')?.addEventListener('click', () => {
      const panel = document.getElementById('managerCategoryCreatePanel');
      const button = document.getElementById('managerCategoryAdd');
      if (!panel || !button) return;
      const open = panel.hidden;
      panel.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
      button.textContent = open ? '收起新增' : '＋ 新增分类';
      if (open) {
        document.getElementById('newCategoryName')?.focus();
        panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });
    document.getElementById('managerBatchMove')?.addEventListener('click', batchMoveV18);
    document.getElementById('managerBatchRefreshIcons')?.addEventListener('click', batchRefreshIconsV181);
    document.getElementById('managerBatchFavorite')?.addEventListener('click', batchToggleFavoriteV1991);
    document.getElementById('managerBatchExport')?.addEventListener('click', exportSelectedSitesV1991);
    document.getElementById('managerBatchDelete')?.addEventListener('click', batchDeleteV18);

    document.getElementById('mgr91SyncCheck')?.addEventListener('click', async () => {
      const btn = document.getElementById('mgr91SyncCheck');
      if (btn) {
        btn.disabled = true;
        btn.textContent = '检查中…';
      }
      renderSyncCenterV1991();
      try {
        await recoverV17OnResumeV206({ forcePull: true, forceAuth: true });
      } catch (err) {
        setCloudStatus('error', 'D1 检查失败', err?.message || '检查失败');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = '检查连接';
        }
        renderSyncCenterV1991();
      }
    });
    document.getElementById('mgr91SyncPush')?.addEventListener('click', async () => {
      const btn = document.getElementById('mgr91SyncPush');
      if (btn) btn.disabled = true;
      try {
        const ok = V17.conflict
          ? await recoverV17OnResumeV206({ forcePull: true, forceAuth: true })
          : await pushV17({ force: true });
        if (ok) toast('已完成同步');
      } finally {
        if (btn) btn.disabled = false;
        renderDataPanel();
      }
    });
    document.getElementById('managerExportBookmarks')?.addEventListener('click', exportBrowserBookmarksV1852);
    document
      .getElementById('managerImportBookmarks')
      ?.addEventListener('click', () => document.getElementById('importBookmarksFile')?.click());
    document.getElementById('managerDisasterBackup')?.addEventListener('click', openUnifiedBackupV2136);
    document.getElementById('managerGoSites')?.addEventListener('click', () => setTab('sites'));

    setupDuplicateV18();
    managerReady = true;
    if (!window.__fxnavManagerAutoFitV2158) {
      window.__fxnavManagerAutoFitV2158 = true;
      window.addEventListener('resize', scheduleManagerAutoFit, { passive: true });
      const fitBody = document.querySelector('#drawer .drawer-body');
      const fitToolbar = document.querySelector('#managerSiteList')?.parentElement?.querySelector('.manager-site-toolbar');
      const fitCategoryToolbar = document.querySelector('.manager-category-toolbar');
      const fitAdd = document.getElementById('managerAddWrap');
      const fitBatch = document.getElementById('managerBatchBar');
      const fitCategoryCreate = document.getElementById('managerCategoryCreatePanel');
      if (typeof ResizeObserver === 'function' && fitBody) {
        const fitObserver = new ResizeObserver(scheduleManagerAutoFit);
        fitObserver.observe(fitBody);
        if (fitToolbar) fitObserver.observe(fitToolbar);
        if (fitCategoryToolbar) fitObserver.observe(fitCategoryToolbar);
        if (fitAdd) fitObserver.observe(fitAdd);
        if (fitBatch) fitObserver.observe(fitBatch);
        if (fitCategoryCreate) fitObserver.observe(fitCategoryCreate);
        window.__fxnavManagerAutoFitObserverV2158 = fitObserver;
      }
    }
    const cloudStatusNode = document.getElementById('cloudStatus');
    if (cloudStatusNode && !cloudStatusNode.dataset.mgr91Observer) {
      cloudStatusNode.dataset.mgr91Observer = '1';
      const syncObserver = new MutationObserver(() => renderSyncCenterV1991());
      syncObserver.observe(cloudStatusNode, { attributes: true, childList: true, subtree: true });
      window.addEventListener('online', renderSyncCenterV1991, { passive: true });
      window.addEventListener('offline', renderSyncCenterV1991, { passive: true });
      document.addEventListener(
        'visibilitychange',
        () => {
          if (!document.hidden) renderSyncCenterV1991();
        },
        { passive: true }
      );
    }
  }

  function rebuildManagerCategorySelects() {
    const filter = document.getElementById('managerCategoryFilter');
    const batch = document.getElementById('managerBatchCategory');
    if (filter) {
      const current = filter.value;
      filter.innerHTML = '<option value="">全部分类</option>';
      allCategories().forEach((c) => {
        const o = document.createElement('option');
        o.value = c.name;
        o.textContent = displayCategory(c.name);
        filter.append(o);
      });
      filter.value = current;
    }
    if (batch) {
      const current = batch.value;
      batch.innerHTML = '';
      allCategories().forEach((c) => {
        const o = document.createElement('option');
        o.value = c.name;
        o.textContent = displayCategory(c.name);
        batch.append(o);
      });
      if (current && categoryByName(current)) batch.value = current;
    }
  }

  const siteCollator = new Intl.Collator('zh-Hans-CN');
  function managerFilteredSites() {
    const q = String(document.getElementById('managerSiteSearch')?.value || '')
      .trim()
      .toLowerCase();
    const cat = String(document.getElementById('managerCategoryFilter')?.value || '');
    const { cats: categories, of } = categorySnapshotV2136();
    const compare = siteCollator.compare;
    const rank = new Map(categories.map((c, i) => [c.name, i]));
    return rawSites()
      .filter((site) => !state.hiddenSites.has(site.id))
      .filter((site) => !cat || of(site) === cat)
      .filter((site) => {
        if (!q) return true;
        const effective = of(site);
        const hay = [site.name, site.domain, safeDomain(site.url), effective, displayCategory(effective), site.url]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        if (managerSiteSort === 'name') return compare(a.name, b.name);
        if (managerSiteSort === 'name-desc') return compare(b.name, a.name);
        const ca = rank.get(of(a)) ?? Number.MAX_SAFE_INTEGER;
        const cb = rank.get(of(b)) ?? Number.MAX_SAFE_INTEGER;
        return ca - cb || compare(a.name, b.name);
      });
  }

  function managerAutoFitCount() {
    const box = document.getElementById('managerSiteList');
    return managerVisiblePageCapacity(box, '.manager-site-row', PAGE_SIZE, 52, 32);
  }
  function managerSiteTotalPages() {
    const total = managerFilteredSites().length,
      chunk = managerPageChunk();
    return Math.max(1, Math.ceil(total / chunk));
  }

  function managerPageChunk() {
    const value = String(document.getElementById('managerPageSize')?.value || 'auto');
    if (value === 'auto') managerPageSize = managerAutoFitCount();
    else managerPageSize = Math.max(1, Math.min(100, Number(value) || PAGE_SIZE));
    return managerPageSize;
  }

  function scheduleManagerAutoFit() {
    if (managerAutoFitFrame) return;
    managerAutoFitFrame = requestAnimationFrame(() => {
      managerAutoFitFrame = 0;
      const drawer = document.getElementById('drawer');
      if (!drawer?.classList.contains('show')) return;
      const activeTab = document.querySelector('.manager-tab.active')?.dataset.tab;
      if (activeTab === 'categories') {
        window.__fxnavRefreshCategoryPagination?.();
        return;
      }
      const select = document.getElementById('managerPageSize');
      if (activeTab !== 'sites' || select?.value !== 'auto') return;
      const next = managerAutoFitCount();
      if (next !== managerPageSize) {
        managerPageSize = next;
        managerSitePage = Math.min(managerSitePage, managerSiteTotalPages());
        renderManagerSites();
      }
    });
  }

  function renderManagerSites() {
    if (!document.querySelector('#drawer.show .manager-panel.active[data-panel="sites"]')) return;
    const box = document.getElementById('managerSiteList');
    if (!box) return;
    const all = managerFilteredSites();
    const chunk = managerPageChunk();
    const totalPages = Math.max(1, Math.ceil(all.length / chunk));
    managerSitePage = Math.max(1, Math.min(totalPages, managerSitePage));
    const start = (managerSitePage - 1) * chunk;
    const shown = all.slice(start, start + chunk);
    const validIds = new Set(all.map((s) => s.id));
    managerSelection = new Set([...managerSelection].filter((id) => validIds.has(id)));
    const frag = document.createDocumentFragment();
    shown.forEach((site) => {
      const row = document.createElement('div');
      row.className = 'manager-site-row';
      row.dataset.siteId = site.id;
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.className = 'manager-check';
      check.checked = managerSelection.has(site.id);
      check.setAttribute('aria-label', `选择 ${site.name}`);
      check.addEventListener('change', () => {
        check.checked ? managerSelection.add(site.id) : managerSelection.delete(site.id);
        updateBatchBar();
      });
      const icon = createSiteIcon(site, 'custom-mini-icon');
      const copy = document.createElement('div');
      copy.className = 'manager-site-copy';
      const b = document.createElement('b');
      b.textContent = site.name;
      const sm = document.createElement('small');
      sm.textContent = site.domain || safeDomain(site.url);
      sm.title = site.url;
      const category = document.createElement('span');
      category.className = 'mgr54-site-category';
      category.textContent = displayCategory(effectiveCategory(site));
      b.title = site.name;
      const info = document.createElement('div');
      info.className = 'mgr55-site-info';
      info.append(sm, category);
      copy.append(b, info);
      const kind = document.createElement('span');
      kind.className = 'manager-site-kind';
      kind.textContent = isBuiltinSite(site.id) ? '内置' : '自建';
      const actions = document.createElement('div');
      actions.className = 'manager-site-actions';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'mini-btn manager-site-edit';
      edit.innerHTML =
        '<svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 5 5 5M4 20l5-1L20 8l-4-4L5 15z"/></svg>';
      edit.title = '编辑网站';
      edit.setAttribute('aria-label', `编辑网站：${site.name}`);
      edit.onclick = () => openSiteEditor(site);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'mini-btn manager-site-recycle';
      del.innerHTML =
        '<svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7"/></svg>';
      del.title = '移入回收站';
      del.setAttribute('aria-label', `移入回收站：${site.name}`);
      del.onclick = () => deleteOneV18(site);
      actions.append(edit, del);
      const meta = document.createElement('div');
      meta.className = 'mgr55-site-title';
      b.before(meta);
      meta.append(b, kind);
      row.append(check, icon, copy, actions);
      frag.append(row);
    });
    box.replaceChildren(frag);
    const count = document.getElementById('mgr54SiteCount');
    if (count) count.textContent = `当前页 ${shown.length} 条 · 共 ${all.length} 个网站`;
    if (!shown.length) box.innerHTML = '<div class="manager-empty">没有找到符合条件的网站。</div>';
    updateManagerPagination(
      document.getElementById('managerSitePagination'),
      managerSitePage,
      totalPages,
      start,
      start + shown.length,
      all.length,
      '个网站'
    );
    const selectShown = document.getElementById('mgr54SelectShown');
    if (selectShown) {
      const checks = [...box.querySelectorAll('.manager-check')];
      const selected = checks.filter((check) => check.checked).length;
      selectShown.checked = checks.length > 0 && selected === checks.length;
      selectShown.indeterminate = selected > 0 && selected < checks.length;
    }
    updateBatchBar();
    updateManagerBadges();
  }

  async function deleteOneV18(site) {
    if (!(await uiConfirmV1821(`删除「${site.name}」？\n\n网站会进入回收站，可恢复。`))) return;
    state.hiddenSites.add(site.id);
    state.favorites.delete(site.id);
    state.recents = state.recents.filter((id) => id !== site.id);
    managerSelection.delete(site.id);
    if (!save()) return;
    buildNav();
    render();
    renderDeletedList();
    buildMoveSiteOptions();
    renderManagerSites();
    updateManagerBadges();
    toast('网站已移入回收站');
  }
  function updateBatchBar() {
    const bar = document.getElementById('managerBatchBar');
    const count = document.getElementById('managerBatchCount');
    const n = managerSelection.size;
    bar?.classList.toggle('show', n > 0);
    if (count) count.textContent = `已选 ${n} 项`;
    const allCheck = document.getElementById('mgr54SelectShown');
    if (allCheck) {
      const rows = [...document.querySelectorAll('#managerSiteList .manager-check')];
      const checked = rows.filter((x) => x.checked).length;
      allCheck.disabled = !rows.length;
      allCheck.checked = rows.length > 0 && checked === rows.length;
      allCheck.indeterminate = checked > 0 && checked < rows.length;
    }
    const favBtn = document.getElementById('managerBatchFavorite');
    if (favBtn && n) {
      const allFav = [...managerSelection].every((id) => state.favorites.has(id));
      favBtn.textContent = allFav ? '取消收藏' : '加入收藏';
    }
  }
  function batchToggleFavoriteV1991() {
    const ids = [...managerSelection];
    if (!ids.length) return;
    const allFav = ids.every((id) => state.favorites.has(id));
    ids.forEach((id) => (allFav ? state.favorites.delete(id) : state.favorites.add(id)));
    if (!save()) return;
    window.__fxCloudSchedulePush?.();
    managerSelection.clear();
    buildNav();
    render();
    renderManagerSites();
    updateCounts();
    toast(allFav ? `已取消收藏 ${ids.length} 个网站` : `已收藏 ${ids.length} 个网站`);
  }
  function exportSelectedSitesV1991() {
    const ids = [...managerSelection];
    if (!ids.length) return;
    const selected = rawSites().filter((site) => ids.includes(site.id) && !state.hiddenSites.has(site.id));
    const payload = {
      format: 'private-nav-selected-sites',
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      appVersion: window.FXNAV_APP?.version || '20.07',
      sites: selected.map((site) => ({
        id: site.id,
        name: site.name,
        url: site.url,
        domain: site.domain || safeDomain(site.url),
        category: displayCategory(effectiveCategory(site)),
        favorite: state.favorites.has(site.id),
        builtin: isBuiltinSite(site.id),
        iconUrl: site._sourceIconUrl || site.iconUrl || '',
        hasCustomIcon: !!site._customIcon,
      })),
    };
    const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '');
    downloadJsonV1860(payload, `private-nav-selected-sites-${stamp}.json`);
    toast(`已导出 ${selected.length} 个网站信息；KV 图标文件不包含在此清单中`);
  }
  async function batchMoveV18() {
    const ids = [...managerSelection];
    const target = document.getElementById('managerBatchCategory')?.value;
    if (!ids.length || !target) return;
    if (!(await uiConfirmV1821(`把选中的 ${ids.length} 个网站移动到「${displayCategory(target)}」？`))) return;
    ids.forEach((id) => {
      const site = rawSites().find((s) => s.id === id);
      if (site) state.categoryOverrides[id] = target;
    });
    if (!save()) return;
    managerSelection.clear();
    buildNav();
    render();
    buildMoveSiteOptions();
    renderManagerSites();
    toast(`已批量移动 ${ids.length} 个网站`);
  }
  async function batchDeleteV18() {
    const ids = [...managerSelection];
    if (!ids.length) return;
    if (!(await uiConfirmV1821(`把选中的 ${ids.length} 个网站移入回收站？`))) return;
    ids.forEach((id) => {
      state.hiddenSites.add(id);
      state.favorites.delete(id);
      state.recents = state.recents.filter((x) => x !== id);
    });
    if (!save()) return;
    managerSelection.clear();
    buildNav();
    render();
    renderDeletedList();
    buildMoveSiteOptions();
    renderManagerSites();
    updateManagerBadges();
    toast(`已批量删除 ${ids.length} 个网站`);
  }

  async function batchRefreshIconsV181() {
    const ids = [...managerSelection];
    if (!ids.length) return toast('请先选择网站');
    if (!(await uiConfirmV1821(`重新抓取选中的 ${ids.length} 个网站高清图标？\n\n手动上传的自定义 Logo 会自动跳过。`)))
      return;
    const btn = document.getElementById('managerBatchRefreshIcons');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '刷新中…';
    }
    try {
      const result = await v17Request('refresh-icons', 'POST', { ids });
      toast(`图标刷新完成：${result.refreshed || 0} 个，跳过 ${result.skipped || 0} 个`);
      await refreshV17FromServer({ quiet: true });
      renderManagerSites();
    } catch (err) {
      alert(err?.message || '刷新图标失败');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '刷新图标';
      }
    }
  }

  function duplicateGroupsV18() {
    const rootMap = new Map();
    rawSites()
      .filter((site) => !state.hiddenSites.has(site.id))
      .forEach((site) => {
        const meta = v18UrlMeta(site.url);
        if (!meta.root) return;
        if (!rootMap.has(meta.root)) rootMap.set(meta.root, []);
        rootMap.get(meta.root).push({ ...site, __meta: meta });
      });
    return [...rootMap.entries()]
      .map(([root, sites]) => {
        const unique = [...new Map(sites.map((s) => [s.id, s])).values()];
        const canonicals = new Set(unique.map((s) => s.__meta.canonical));
        const hosts = new Set(unique.map((s) => s.__meta.host));
        const tier = canonicals.size === 1 ? 'exact' : hosts.size === 1 ? 'host' : 'root';
        const key = `${tier}:${tier === 'exact' ? [...canonicals][0] : tier === 'host' ? [...hosts][0] : root}`;
        return { root, sites: unique, tier, key };
      })
      .filter((g) => g.sites.length > 1 && !state.duplicateIgnoreKeys.has(g.key))
      .sort((a, b) => {
        const rank = { exact: 0, host: 1, root: 2 };
        return rank[a.tier] - rank[b.tier] || b.sites.length - a.sites.length || a.root.localeCompare(b.root);
      });
  }
  function keepScoreV18(site) {
    let n = 0;
    if (isBuiltinSite(site.id)) n += 80;
    if (state.favorites.has(site.id)) n += 40;
    if (!state.hiddenSites.has(site.id)) n += 15;
    const i = state.recents.indexOf(site.id);
    if (i >= 0) n += Math.max(12 - i, 1);
    return n;
  }
  function setupDuplicateV18() {
    const scan = document.getElementById('scanDuplicatesBtn');
    if (scan) {
      scan.addEventListener(
        'click',
        (e) => {
          e.preventDefault();
          e.stopImmediatePropagation();
          renderDuplicatesV18();
        },
        true
      );
    }
    const toolbar = document.querySelector('#duplicatePanel .duplicate-toolbar');
    if (toolbar && !document.getElementById('resetDuplicateIgnoreV181')) {
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.id = 'resetDuplicateIgnoreV181';
      reset.className = 'btn manager-ignore-reset';
      reset.textContent = '重置忽略';
      reset.title = '重新显示以前忽略的疑似重复组';
      reset.onclick = async () => {
        if (!state.duplicateIgnoreKeys.size) return toast('没有被忽略的重复组');
        if (!(await uiConfirmV1821(`重新启用 ${state.duplicateIgnoreKeys.size} 条忽略规则？`))) return;
        state.duplicateIgnoreKeys.clear();
        saveDuplicateIgnoreLocal();
        save();
        renderDuplicatesV18();
        toast('已重置重复忽略规则');
      };
      toolbar.append(reset);
    }
  }
  function renderDuplicatesV18() {
    const box = document.getElementById('duplicateList');
    const count = document.getElementById('duplicateCount');
    if (!box || !count) return;
    const groups = duplicateGroupsV18();
    duplicateCount = groups.length;
    count.textContent = `${groups.length} 组`;
    box.innerHTML = '';
    const ignored = state.duplicateIgnoreKeys.size;
    const reset = document.getElementById('resetDuplicateIgnoreV181');
    if (reset) reset.disabled = !ignored;
    if (!groups.length) {
      box.innerHTML = `<div class="duplicate-empty mgr2149-empty" role="status"><div class="mgr2149-empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m16 16 4 4m-12-9 2 2 4-4"/></svg></div><strong>没有待处理的重复项</strong><p>${ignored ? '当前没有未忽略的疑似重复组。' : '本次检查未发现疑似重复网站。'}</p><span class="mgr2149-empty-note">${ignored ? `已保存 ${ignored} 条忽略规则，可通过重置忽略重新检查。` : '新增或编辑网站时仍会进行重复网址校验。'}</span></div>`;
      updateManagerBadges(groups);
      return;
    }
    groups.forEach((group) => {
      const sites = group.sites
        .slice()
        .sort((a, b) => keepScoreV18(b) - keepScoreV18(a) || String(a.name).localeCompare(String(b.name), 'zh-Hans-CN'));
      const keep = sites[0];
      const tierText =
        group.tier === 'exact' ? '完全同网址' : group.tier === 'host' ? '同域名 · 路径不同' : '同主域名 · 疑似重复';
      const tierClass = group.tier === 'exact' ? 'dup-exact' : group.tier === 'host' ? 'dup-host' : 'dup-root';
      const wrap = document.createElement('div');
      wrap.className = 'duplicate-group';
      const head = document.createElement('div');
      head.className = 'duplicate-group-head';
      head.innerHTML = `
        <div class="duplicate-group-title">
          <strong>${group.root}</strong>
          <span class="dup-chip ${tierClass}">${tierText}</span>
          <span class="dup-chip">${sites.length} 个站点</span>
        </div>
        <div class="manager-dup-actions">
          <button class="btn dup-ignore-btn" type="button">忽略此组</button>
          <button class="btn dup-hide-btn" type="button">一键去重</button>
        </div>`;
      const buttons = head.querySelectorAll('button');
      buttons[0].onclick = () => ignoreDuplicateGroupV181(group);
      buttons[1].onclick = () => dedupeGroupV18(group.key, keep.id);
      const body = document.createElement('div');
      body.className = 'duplicate-items';
      sites.forEach((site) => {
        const row = document.createElement('div');
        row.className = 'dup-item';
        row.dataset.siteId = site.id;
        const icon = createSiteIcon(site, 'custom-mini-icon');
        const copy = document.createElement('div');
        copy.className = 'dup-item-copy';
        const b = document.createElement('b');
        b.textContent = site.name;
        const sm = document.createElement('small');
        sm.textContent = `${displayCategory(effectiveCategory(site))} · ${site.__meta.host} · ${site.url}`;
        copy.append(b, sm);
        const actions = document.createElement('div');
        actions.className = 'manager-dup-actions';
        const badge = document.createElement('span');
        badge.className = 'dup-chip' + (site.id === keep.id ? ' dup-keep' : '');
        badge.textContent = site.id === keep.id ? '建议保留' : isBuiltinSite(site.id) ? '内置' : '自建';
        const locate = document.createElement('button');
        locate.type = 'button';
        locate.className = 'mini-btn manager-locate-btn';
        locate.textContent = '定位';
        locate.onclick = () => locateSiteV18(site);
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'mini-btn';
        edit.textContent = '编辑';
        edit.onclick = () => openSiteEditor(site);
        actions.append(badge, locate, edit);
        row.append(icon, copy, actions);
        body.append(row);
      });
      wrap.append(head, body);
      box.append(wrap);
    });
    updateManagerBadges(groups);
  }
  function ignoreDuplicateGroupV181(group) {
    state.duplicateIgnoreKeys.add(group.key);
    saveDuplicateIgnoreLocal();
    save();
    renderDuplicatesV18();
    toast('已忽略此重复组，可通过“重置忽略”恢复');
  }
  async function dedupeGroupV18(groupKey, keepId) {
    const g = duplicateGroupsV18().find((x) => x.key === groupKey);
    if (!g) return;
    const targets = g.sites.filter((s) => s.id !== keepId);
    if (!targets.length) return;
    const keep = g.sites.find((s) => s.id === keepId);
    const level = g.tier === 'root' ? '注意：这些网址属于同一主域名，但可能是不同子服务。\n\n' : '';
    if (!(await uiConfirmV1821(`${level}保留「${keep?.name || '建议项'}」，其余 ${targets.length} 个移入回收站？`))) return;
    targets.forEach((site) => {
      state.hiddenSites.add(site.id);
      state.favorites.delete(site.id);
      state.recents = state.recents.filter((id) => id !== site.id);
    });
    if (!save()) return;
    buildNav();
    render();
    renderDeletedList();
    buildMoveSiteOptions();
    renderDuplicatesV18();
    renderManagerSites();
    toast(`已处理 ${targets.length} 个重复项`);
  }
  function locateSiteV18(site) {
    closeDrawer();
    state.filter = effectiveCategory(site);
    state.query = '';
    const s = document.getElementById('searchInput');
    if (s) s.value = '';
    buildNav();
    render();
    setTimeout(() => {
      const card = document.querySelector(`.card[data-site-id="${CSS.escape(site.id)}"]`);
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card.classList.add('manager-locate-flash');
        setTimeout(() => card.classList.remove('manager-locate-flash'), 1800);
      }
    }, 120);
  }

  function fmtSyncTimeV1991(value) {
    const n = Number(value) || 0;
    if (!n) return '尚无记录';
    const d = new Date(n);
    if (!Number.isFinite(d.getTime())) return '尚无记录';
    const now = new Date();
    return d.toDateString() === now.toDateString()
      ? d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
      : d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }) +
          ' ' +
          d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  function renderSyncCenterV1991() {
    const stateEl = document.getElementById('mgr91SyncState');
    if (!stateEl) return;
    const revisionEl = document.getElementById('mgr91SyncRevision'),
      pendingEl = document.getElementById('mgr91SyncPending'),
      lastEl = document.getElementById('mgr91SyncLast'),
      detailEl = document.getElementById('mgr91SyncDetail'),
      infoEl = document.getElementById('managerD1Info');
    const admin = !!AUTH_V161?.authenticated,
      online = navigator.onLine,
      ready = !!V17?.ready,
      conflict = !!V17?.conflict,
      syncing = !!V17?.syncing;
    const pendingRecord = parseStored(V17_PENDING_KEY_V1985, null),
      conflictRecord = parseStored(V17_CONFLICT_KEY_V1971, null);
    const protectFailed = !!V17?.pendingPersistFailed;
    const genuineConflict = !!(conflictRecord && conflictRecord.kind !== 'pending');
    let dirty = false;
    try {
      dirty = admin && ready && JSON.stringify(makeV17Snapshot()) !== V17.lastSnapshot;
    } catch {}
    const hasPending = !!pendingRecord || !!conflictRecord || conflict || dirty || protectFailed;
    let label = '等待验证',
      detail = '尚未取得本次 D1 请求的成功结果。';
    if (!online) {
      label = '当前离线';
      detail = '浏览器报告网络离线；本机数据保留，联网后自动重试。';
    } else if (protectFailed) {
      label = '本机保护失败';
      detail = '浏览器未能保存待同步快照；已暂停云端写入。请先导出浏览器书签并检查本机存储空间。';
    } else if (genuineConflict) {
      label = conflictRecord?.kind === 'validation' ? '保存校验未通过' : '存在实际数据冲突';
      detail = String(conflictRecord?.error || '本机待同步快照已保留；自动覆盖已暂停。请先导出浏览器书签并核对。');
    } else if ((pendingRecord || conflictRecord) && !admin) {
      label = '待管理员登录';
      detail = '检测到本机待同步快照；请重新登录管理员后安全恢复，不会以访客数据覆盖云端。';
    } else if (!admin) {
      label = '访客只读';
      detail = '当前浏览器未处于管理员会话；访客数据不会写入 D1。';
    } else if (syncing) {
      label = '正在同步';
      detail = '正在向 Cloudflare D1 提交或核对数据。';
    } else if (hasPending) {
      label = '本机待上传 · 自动同步';
      detail = '检测到本机修改或待写入快照；不会用旧云端数据覆盖本机内容。';
    } else if (window.__fxnavGetD1SignalV2002?.().healthy) {
      label = '云端已同步';
      detail = '当前本机没有待上传修改；最近一次 D1 请求验证成功。其他设备在线时定期核对云端版本。';
    } else if (V17?.lastSuccessAt) {
      label = '最近连接成功';
      detail = '上次请求成功，但当前连接尚未重新验证。点击“检查连接”执行实时验证。';
    } else if (V17?.lastError) {
      label = '连接待检查';
      detail = String(V17.lastError);
    }
    stateEl.textContent = label;
    stateEl.dataset.state = genuineConflict
      ? 'conflict'
      : !online
        ? 'offline'
        : hasPending
          ? 'pending'
          : admin && V17?.lastStatus === 'synced'
            ? 'ok'
            : 'idle';
    if (revisionEl) revisionEl.textContent = ready ? `rev ${Number(V17.revision) || 0}` : '未初始化';
    if (pendingEl)
      pendingEl.textContent = hasPending ? (genuineConflict ? '需核对' : '有待上传') : admin ? '无' : '访客本机';
    if (lastEl)
      lastEl.textContent = fmtSyncTimeV1991(V17?.lastConfirmedAt || Number(STORE.get('fxnav_sync_confirmed_at_v2009') || 0));
    if (detailEl)
      detailEl.textContent =
        detail +
        (V17?.lastError ? ` · 最近错误：${String(V17.lastError).slice(0, 180)}` : '') +
        (V17?.networkFailures ? ` · 连续失败 ${V17.networkFailures} 次` : '') +
        (V17?.nextRetryAt > Date.now()
          ? ` · 下次重试约 ${Math.max(1, Math.ceil((V17.nextRetryAt - Date.now()) / 1000))} 秒后`
          : '');
    if (infoEl)
      infoEl.textContent = `当前：${admin ? '管理员模式' : '访客模式'} · 本机 rev ${Number(V17?.revision) || 0}${Number.isSafeInteger(V17.remoteRevision) && V17.remoteRevision !== V17.revision ? ` / 云端 rev ${V17.remoteRevision}` : ''} · 最近写入 ${Number(V17?.lastWriteRows) || 0} 行 · ${online ? '网络在线' : '当前离线'}`;
  }
  window.__fxnavRenderSyncCenterV1991 = renderSyncCenterV1991;

  function renderDataPanel() {
    const d1 = document.getElementById('managerD1Info');
    if (d1)
      d1.textContent = `当前：${AUTH_V161?.authenticated ? '管理员模式' : '访客模式'} · D1 revision ${Number(V17?.revision) || 0} · 增量写入模式 · 上次写入 ${Number(V17?.lastWriteRows) || 0} 行 · ${navigator.onLine ? '网络在线' : '当前离线'}`;
    renderSyncCenterV1991();
  }

  window.mountNavigationManager = () => {
    setupManagerCenter();
    setTab(STORE.get(MGR_TAB_KEY) || 'overview');
  };
  // Schedule one refresh for mutations affecting the open manager.
  let managerFrame = 0;
  window.refreshOpenManager = () => {
    if (!managerReady || managerFrame || !document.querySelector('#drawer.show')) return;
    managerFrame = requestAnimationFrame(() => {
      managerFrame = 0;
      if (!document.querySelector('#drawer.show')) return;
      const active = document.querySelector('.manager-panel.active')?.dataset.panel;
      if (active === 'sites') renderManagerSites();
      if (active === 'overview') updateManagerBadges();
      if (active === 'recycle') renderDeletedList();
      if (active === 'duplicates') renderDuplicatesV18();
    });
  };

  /* ===================== V18.7 · Final Logic Runtime ===================== */
  (function () {
    let forceAddOnceV183 = false;
    let pendingDuplicateV183 = null;

    function normalizeUrlInputV183(value) {
      let raw = String(value || '').trim();
      if (!raw) return '';
      if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = 'https://' + raw;
      try {
        const u = new URL(raw);
        if (!/^https?:$/.test(u.protocol)) return raw;
        u.hostname = u.hostname.toLowerCase();
        return u.href;
      } catch {
        return raw;
      }
    }

    function duplicateMetaV183(url) {
      try {
        const u = new URL(normalizeUrlInputV183(url));
        u.hash = '';
        [...u.searchParams.keys()]
          .filter((k) => /^utm_/i.test(k) || ['from', 'ref', 'referrer', 'source', 'spm'].includes(k.toLowerCase()))
          .forEach((k) => u.searchParams.delete(k));
        if (u.pathname !== '/') u.pathname = u.pathname.replace(/\/+$/, '');
        const host = u.hostname.toLowerCase().replace(/^www\./, '');
        return {
          href: u.href,
          canonical:
            u.protocol + '//' + host + u.pathname + (u.searchParams.toString() ? '?' + u.searchParams.toString() : ''),
          host,
          root: v18RootDomain(host),
        };
      } catch {
        return { href: '', canonical: '', host: '', root: '' };
      }
    }

    function duplicateCandidateV183(url, excludeId = '') {
      const target = duplicateMetaV183(url);
      if (!target.root) return null;
      const list = rawSites()
        .filter((site) => site.id !== excludeId && !state.hiddenSites.has(site.id))
        .map((site) => ({ site, meta: duplicateMetaV183(site.url) }));

      let hit = list.find((x) => x.meta.canonical && x.meta.canonical === target.canonical);
      if (hit) return { ...hit, tier: 'exact', target };
      hit = list.find((x) => x.meta.host && x.meta.host === target.host);
      if (hit) return { ...hit, tier: 'host', target };
      hit = list.find((x) => x.meta.root && x.meta.root === target.root);
      return hit ? { ...hit, tier: 'root', target } : null;
    }

    function ensureDuplicateUIV183() {
      const form = document.getElementById('addForm');
      if (!form) return null;
      let box = document.getElementById('v183DuplicateWarning');
      if (box) return box;

      box = document.createElement('div');
      box.id = 'v183DuplicateWarning';
      box.className = 'v183-dup-warning';
      box.innerHTML = `
      <div class="v183-dup-title">
        <span>检测到已有网站</span>
        <span class="v183-dup-level" id="v183DupLevel">疑似重复</span>
      </div>
      <div class="v183-dup-copy" id="v183DupCopy"></div>
      <div class="v183-dup-actions">
        <button class="btn" type="button" id="v183LocateExisting">定位已有网站</button>
        <button class="btn v183-force-btn" type="button" id="v183ForceAdd">仍然强制添加</button>
      </div>
      <div class="v183-dup-ok" id="v183ForceNote">本次已允许强制添加；提交后仍会保留在重复检测候选中。</div>
    `;
      const actions = form.querySelector('.admin-actions');
      if (actions) actions.before(box);
      else form.append(box);

      box.querySelector('#v183LocateExisting').onclick = () => {
        const site = pendingDuplicateV183?.site;
        if (!site) return;
        locateSiteV18(site);
      };

      box.querySelector('#v183ForceAdd').onclick = () => {
        const dup = pendingDuplicateV183;
        if (!dup || dup.tier === 'exact') return;
        forceAddOnceV183 = true;
        box.querySelector('#v183ForceNote')?.classList.add('show');
        const btn = box.querySelector('#v183ForceAdd');
        if (btn) {
          btn.textContent = '正在强制添加…';
          btn.disabled = true;
        }
        document.getElementById('addForm')?.requestSubmit();
      };
      return box;
    }

    function renderDuplicateWarningV183(dup) {
      const box = ensureDuplicateUIV183();
      if (!box) return;
      pendingDuplicateV183 = dup || null;
      if (!dup) {
        box.classList.remove('show', 'exact');
        return;
      }
      box.classList.add('show');
      box.classList.toggle('exact', dup.tier === 'exact');

      const force = box.querySelector('#v183ForceAdd');
      if (force) {
        force.disabled = false;
        force.textContent = '仍然强制添加';
        force.hidden = dup.tier === 'exact';
      }
      box.querySelector('#v183ForceNote')?.classList.remove('show');

      const level =
        dup.tier === 'exact' ? '完全相同网址' : dup.tier === 'host' ? '同一域名 · 地址不同' : '同一主域名 · 不同服务';
      const desc =
        dup.tier === 'exact'
          ? '这是同一个网址，属于真正重复项，因此不能强制添加。'
          : dup.tier === 'host'
            ? '域名相同，但路径或参数不同。确认用途不同后可以强制添加。'
            : '例如 Google 与 Gmail：同属 google.com，但服务用途不同，可以强制添加。';

      box.querySelector('#v183DupLevel').textContent = level;
      box.querySelector('#v183DupCopy').textContent =
        `${desc} 已有：${dup.site.name} · ${displayCategory(effectiveCategory(dup.site))} · ${dup.site.url}`;
    }

    function inspectNewUrlV183() {
      const input = document.getElementById('newUrl');
      if (!input) return;
      const raw = input.value.trim();
      if (!raw) {
        renderDuplicateWarningV183(null);
        return;
      }
      renderDuplicateWarningV183(duplicateCandidateV183(raw));
    }

    const newUrl = document.getElementById('newUrl');
    if (newUrl) {
      newUrl.addEventListener('blur', (event) => {
        clearTimeout(newUrl.__v183Timer);
        const normalized = normalizeUrlInputV183(newUrl.value);
        if (normalized && normalized !== newUrl.value.trim()) newUrl.value = normalized;
        // 提交时同步校验，避免失焦后提示框撑开表单、移动鼠标下的按钮。
        if (!event.relatedTarget?.closest('#addForm button')) inspectNewUrlV183();
      });
      newUrl.addEventListener('input', () => {
        forceAddOnceV183 = false;
        if (pendingDuplicateV183) renderDuplicateWarningV183(null);
        clearTimeout(newUrl.__v183Timer);
        newUrl.__v183Timer = setTimeout(inspectNewUrlV183, 180);
      });
    }

    document.getElementById('addForm')?.addEventListener(
      'submit',
      (e) => {
        if (!AUTH_V161?.authenticated) return;
        const input = document.getElementById('newUrl');
        clearTimeout(input?.__v183Timer);
        if (input) {
          const normalized = normalizeUrlInputV183(input.value);
          if (normalized) input.value = normalized;
        }
        const dup = duplicateCandidateV183(input?.value || '');
        pendingDuplicateV183 = dup;

        if (!dup) {
          forceAddOnceV183 = false;
          renderDuplicateWarningV183(null);
          return;
        }
        if (dup.tier === 'exact') {
          e.preventDefault();
          e.stopImmediatePropagation();
          renderDuplicateWarningV183(dup);
          input?.focus();
          return false;
        }
        if (forceAddOnceV183) {
          forceAddOnceV183 = false;
          return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        renderDuplicateWarningV183(dup);
        return false;
      },
      true
    );

    const __saveSiteEditorV183 = saveSiteEditor;
    saveSiteEditor = async function () {
      const current = rawSites().find((s) => s.id === editingSiteId);
      const input = document.getElementById('editSiteUrl');
      if (input) {
        const normalized = normalizeUrlInputV183(input.value);
        if (normalized) input.value = normalized;
      }
      const dup = duplicateCandidateV183(input?.value || '', current?.id || '');
      if (dup) {
        if (dup.tier === 'exact') {
          alert(
            `这个网址已经存在：${dup.site.name}\n已有位置：${displayCategory(effectiveCategory(dup.site))}\n\n完全相同网址不能重复保存。`
          );
          return;
        }
        const label = dup.tier === 'host' ? '同一域名' : '同一主域名';
        if (
          !(await uiConfirmV1821(
            `检测到疑似重复：${dup.site.name}\n判定：${label}\n已有网址：${dup.site.url}\n\n如果两个网站用途确实不同，可以强制保存当前修改。\n\n仍然保存？`
          ))
        )
          return;
      }
      return __saveSiteEditorV183();
    };
    document.getElementById('saveSiteEditor').onclick = saveSiteEditor;

    function flushD1KeepaliveV183() {
      if (!AUTH_V161.authenticated || !V17.ready || V17.suppress || V17.conflict) return;
      const snap = makeV17Snapshot();
      if (JSON.stringify(snap) === V17.lastSnapshot && !parseStored(V17_PENDING_KEY_V1985, null)) return;
      // No parallel unacknowledged POST: keep the durable queue, and use the same revision-aware writer.
      if (savePendingV1985(snap) && navigator.onLine && !V17.syncing) void pushV17();
    }
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'hidden') flushD1KeepaliveV183();
      },
      { passive: true }
    );
    window.addEventListener('pagehide', flushD1KeepaliveV183, { passive: true });

    document.getElementById('addForm')?.addEventListener('reset', () => {
      clearTimeout(newUrl?.__v183Timer);
      pendingDuplicateV183 = null;
      forceAddOnceV183 = false;
      setTimeout(() => renderDuplicateWarningV183(null), 0);
    });

    ensureDuplicateUIV183();
  })();
})();
/* ===================== V18.7 · Precision Clock Calendar Runtime ===================== */
(function () {
  const $id = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const weekdayLong = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

  let calendarCursor = new Date();
  let calendarSelected = new Date();
  let userBrowsingMonth = false;
  let tickTimer = 0;
  let lastDateKey = '';
  let lastZoneKey = '';

  const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  function sameDate(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function sameMonth(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
  }

  function zoneLabel(now) {
    let zone = '';
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {}
    const offset = -now.getTimezoneOffset();
    const sign = offset >= 0 ? '+' : '-';
    const h = Math.floor(Math.abs(offset) / 60);
    const min = Math.abs(offset) % 60;
    const gmt = `GMT${sign}${h}${min ? ':' + pad(min) : ''}`;
    if (!zone) return gmt;
    const short = zone.split('/').pop()?.replaceAll('_', ' ') || zone;
    return `${short} · ${gmt}`;
  }

  // V21.98: official near-term month starts and normalized Intl fallback.
  // HKO Gregorian-Lunar Calendar Conversion Tables, 2026–2028.
  const lunarMonths = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'];
  const lunarDays = [
    '',
    '初一',
    '初二',
    '初三',
    '初四',
    '初五',
    '初六',
    '初七',
    '初八',
    '初九',
    '初十',
    '十一',
    '十二',
    '十三',
    '十四',
    '十五',
    '十六',
    '十七',
    '十八',
    '十九',
    '二十',
    '廿一',
    '廿二',
    '廿三',
    '廿四',
    '廿五',
    '廿六',
    '廿七',
    '廿八',
    '廿九',
    '三十',
  ];
  const lunarMonthStarts = [
    [2025, 12, 20, 11],
    [2026, 1, 19, 12],
    [2026, 2, 17, 1],
    [2026, 3, 19, 2],
    [2026, 4, 17, 3],
    [2026, 5, 17, 4],
    [2026, 6, 15, 5],
    [2026, 7, 14, 6],
    [2026, 8, 13, 7],
    [2026, 9, 11, 8],
    [2026, 10, 10, 9],
    [2026, 11, 9, 10],
    [2026, 12, 9, 11],
    [2027, 1, 8, 12],
    [2027, 2, 6, 1],
    [2027, 3, 8, 2],
    [2027, 4, 7, 3],
    [2027, 5, 6, 4],
    [2027, 6, 5, 5],
    [2027, 7, 4, 6],
    [2027, 8, 2, 7],
    [2027, 9, 1, 8],
    [2027, 9, 30, 9],
    [2027, 10, 29, 10],
    [2027, 11, 28, 11],
    [2027, 12, 28, 12],
    [2028, 1, 26, 1],
    [2028, 2, 25, 2],
    [2028, 3, 26, 3],
    [2028, 4, 25, 4],
    [2028, 5, 24, 5],
    [2028, 6, 23, -5],
    [2028, 7, 22, 6],
    [2028, 8, 20, 7],
    [2028, 9, 19, 8],
    [2028, 10, 18, 9],
    [2028, 11, 16, 10],
    [2028, 12, 16, 11],
  ].map(([y, m, d, n]) => [Date.UTC(y, m - 1, d), n]);
  const lunarFestivalFormatters = ['en-u-ca-chinese-nu-latn', 'zh-CN-u-ca-chinese-nu-latn']
    .map((locale) => {
      try {
        return new Intl.DateTimeFormat(locale, { calendar: 'chinese', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  function normalizeLunarParts(parts) {
    const rawMonth = (parts.find((p) => p.type === 'month')?.value || '').trim();
    const rawDay = (parts.find((p) => p.type === 'day')?.value || '').trim();
    const leap = /闰|閏|bis|leap/i.test(rawMonth);
    const clean = rawMonth.replace(/闰|閏|bis|leap|月|\s/gi, '');
    const aliases = {
      正: 1,
      一: 1,
      二: 2,
      三: 3,
      四: 4,
      五: 5,
      六: 6,
      七: 7,
      八: 8,
      九: 9,
      十: 10,
      冬: 11,
      十一: 11,
      腊: 12,
      臘: 12,
      十二: 12,
    };
    const month = /^\d+$/.test(clean) ? Number(clean) : aliases[clean];
    const d = rawDay.replace(/日|\s/g, '').replace(/^二十([一二三四五六七八九])$/, '廿$1');
    const day = /^\d+$/.test(d) ? Number(d) : lunarDays.indexOf(d);
    if (!Number.isInteger(month) || month < 1 || month > 12 || day < 1 || day > 30) return null;
    return { month: (leap ? '闰' : '') + lunarMonths[month - 1], day };
  }
  function lunarFestivalParts(date) {
    const civil = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    if (civil >= Date.UTC(2026, 0, 1) && civil < Date.UTC(2029, 0, 1)) {
      for (let i = lunarMonthStarts.length - 1; i >= 0; i--) {
        const [start, n] = lunarMonthStarts[i];
        if (civil >= start)
          return {
            month: (n < 0 ? '闰' : '') + lunarMonths[Math.abs(n) - 1],
            day: Math.round((civil - start) / 86400000) + 1,
          };
      }
    }
    for (const formatter of lunarFestivalFormatters) {
      try {
        if (formatter.resolvedOptions().calendar !== 'chinese') continue;
        const result = normalizeLunarParts(formatter.formatToParts(new Date(civil + 43200000)));
        if (result) return result;
      } catch {}
    }
    return null;
  }
  function lunarLabel(date) {
    const lunar = lunarFestivalParts(date);
    return lunar ? `农历 ${lunar.month}${lunarDays[lunar.day]}` : '';
  }

  function qingmingDay(year) {
    if (year < 2000 || year > 2099) return 4;
    const y = year % 100;
    return Math.floor(y * 0.2422 + 4.81) - Math.floor(y / 4);
  }

  function holidayInfo(date) {
    const names = [];
    const short = [];
    const month = date.getMonth() + 1;
    const day = date.getDate();

    const solarKey = `${month}-${day}`;
    const solar = {
      '1-1': ['元旦', '元旦'],
      '5-1': ['劳动节', '劳动'],
      '10-1': ['国庆节', '国庆'],
    };
    if (solar[solarKey]) {
      names.push(solar[solarKey][0]);
      short.push(solar[solarKey][1]);
    }
    if (month === 4 && day === qingmingDay(date.getFullYear())) {
      names.push('清明节');
      short.push('清明');
    }

    const lunar = lunarFestivalParts(date);
    if (lunar && !/^闰/.test(lunar.month)) {
      const lk = `${lunar.month}-${lunar.day}`;
      const festivals = {
        '正月-1': ['春节', '春节'],
        '正月-15': ['元宵节', '元宵'],
        '五月-5': ['端午节', '端午'],
        '八月-15': ['中秋节', '中秋'],
        '九月-9': ['重阳节', '重阳'],
        '腊月-8': ['腊八节', '腊八'],
        '腊月-23': ['小年', '小年'],
      };
      if (festivals[lk]) {
        names.push(festivals[lk][0]);
        short.push(festivals[lk][1]);
      }

      if (lunar.month === '腊月') {
        const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
        const np = lunarFestivalParts(next);
        if (np?.month === '正月' && np.day === 1) {
          names.push('除夕');
          short.push('除夕');
        }
      }
    }

    if (!names.length) return null;
    return {
      name: [...new Set(names)].join(' · '),
      short: [...new Set(short)].join('/'),
      major: names.some((n) => ['春节', '国庆节', '中秋节', '元旦', '劳动节', '清明节', '端午节'].includes(n)),
    };
  }

  function selectedInfoText(date) {
    const lunar = lunarLabel(date);
    const holiday = holidayInfo(date);
    return `${date.getMonth() + 1}月${date.getDate()}日 · ${weekdayLong[date.getDay()]}${holiday ? ' · ' + holiday.name : ''}${lunar ? ' · ' + lunar : ''}`;
  }

  function updateSelectedInfo() {
    const el = $id('calendarSelectedInfo');
    if (el) el.textContent = selectedInfoText(calendarSelected);

    const main = $id('selectedDateMain');
    if (main) {
      const holiday = holidayInfo(calendarSelected);
      const day = calendarSelected.getDay();
      const status = holiday?.name || (day === 0 || day === 6 ? '周末' : '工作日');
      main.textContent = status;
      main.dataset.kind = holiday ? 'holiday' : day === 0 || day === 6 ? 'weekend' : 'workday';
      main.title = holiday
        ? `${holiday.name} · ${calendarSelected.getMonth() + 1}月${calendarSelected.getDate()}日`
        : status;
    }
  }

  function updateTodayButton() {
    const btn = $id('calendarTodayBtn');
    if (!btn) return;
    const now = new Date();
    const atToday = sameDate(calendarSelected, now) && sameMonth(calendarCursor, now);
    btn.classList.toggle('is-today', atToday);
    btn.setAttribute('aria-pressed', atToday ? 'true' : 'false');
  }

  function updateClock() {
    const now = new Date();
    const put = (el, value) => {
      const text = String(value);
      if (el && el.textContent !== text) el.textContent = text;
    };
    const hm = $id('clockHourMinute');
    const sec = $id('clockSecond');
    const date = $id('clockDateText');
    const zone = $id('clockZoneText');

    if (hm) put(hm, `${pad(now.getHours())}:${pad(now.getMinutes())}`);
    if (sec) put(sec, pad(now.getSeconds()));
    if (date) {
      const holiday = holidayInfo(now);
      put(
        date,
        `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 · ${weekdayLong[now.getDay()]}${holiday ? ' · ' + holiday.name : ''}`
      );
    }

    const dayBig = $id('currentDayBig');
    const monthShort = $id('currentMonthShort');
    const yearText = $id('currentYearText');
    const weekdayText = $id('currentWeekdayText');
    if (dayBig) put(dayBig, pad(now.getDate()));
    if (monthShort) put(monthShort, `${now.getMonth() + 1}月`);
    if (yearText) put(yearText, now.getFullYear());
    if (weekdayText) put(weekdayText, weekdayLong[now.getDay()]);

    const hourDeg = ((now.getHours() % 12) + now.getMinutes() / 60) * 30;
    const minuteDeg = (now.getMinutes() + now.getSeconds() / 60) * 6;
    const secondDeg = (now.getSeconds() + now.getMilliseconds() / 1000) * 6;
    const hourHand = $id('analogHourHand'),
      minuteHand = $id('analogMinuteHand'),
      secondHand = $id('analogSecondHand');
    if (hourHand) hourHand.style.transform = `translateX(-50%) rotate(${hourDeg}deg)`;
    if (minuteHand) minuteHand.style.transform = `translateX(-50%) rotate(${minuteDeg}deg)`;
    if (secondHand) secondHand.style.transform = `translateX(-50%) rotate(${secondDeg}deg)`;

    const elapsed = (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) / 86400;
    const progress = Math.max(0, Math.min(100, elapsed * 100));
    const progressBar = $id('dayProgressBar'),
      progressText = $id('dayProgressText');
    if (progressBar) progressBar.style.width = `${progress.toFixed(2)}%`;
    if (progressText) put(progressText, `${Math.round(progress)}%`);

    const zk = `${now.getTimezoneOffset()}|${Intl.DateTimeFormat().resolvedOptions().timeZone || ''}`;
    if (zone && zk !== lastZoneKey) {
      zone.textContent = zoneLabel(now);
      lastZoneKey = zk;
    }

    const dk = dateKey(now);
    if (dk !== lastDateKey) {
      const wasViewingCurrentMonth = sameMonth(calendarCursor, new Date(now.getFullYear(), now.getMonth(), 1));
      lastDateKey = dk;

      if (!userBrowsingMonth && wasViewingCurrentMonth) {
        calendarSelected = new Date(now);
        calendarCursor = new Date(now.getFullYear(), now.getMonth(), 1);
        renderCalendar(false);
      } else {
        renderCalendar(false);
      }
      updateTodayButton();
    }
  }

  let clockVisible2173 = true;
  function scheduleTick() {
    clearTimeout(tickTimer);
    tickTimer = 0;
    if (document.hidden || !clockVisible2173) return;
    updateClock();
    const delay = 1000 - (Date.now() % 1000) + 8;
    tickTimer = setTimeout(scheduleTick, delay);
  }

  function animateCalendarChange() {
    const box = $id('calendarDays');
    if (!box) return;
    box.classList.add('is-changing');
    requestAnimationFrame(() => requestAnimationFrame(() => box.classList.remove('is-changing')));
  }

  function renderCalendar(animate = true) {
    const box = $id('calendarDays');
    if (!box) return;

    const y = calendarCursor.getFullYear();
    const m = calendarCursor.getMonth();
    const today = new Date();
    const first = new Date(y, m, 1);
    const mondayIndex = (first.getDay() + 6) % 7;
    const start = new Date(y, m, 1 - mondayIndex);

    const title = $id('calendarMonthTitle');
    const label = $id('calendarMonthLabel');
    if (title) title.textContent = `${y}年${m + 1}月`;
    if (label) label.textContent = `${m + 1}月日历`;
    box.setAttribute('aria-label', `${y}年${m + 1}月日历`);

    const frag = document.createDocumentFragment();

    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const el = document.createElement('button');
      const holiday = holidayInfo(d);
      el.type = 'button';
      el.className = 'calendar-day';
      if (holiday) {
        el.classList.add('has-holiday');
        if (holiday.major) el.classList.add('holiday-major');
        el.dataset.holiday = holiday.name;
        el.title = holiday.name;
      }
      const num = document.createElement('span');
      num.className = 'calendar-day-num';
      num.textContent = d.getDate();
      el.append(num);
      if (holiday) {
        const tag = document.createElement('span');
        tag.className = 'calendar-holiday-tag';
        tag.textContent = holiday.short;
        el.append(tag);
      }
      el.dataset.date = dateKey(d);
      el.setAttribute('role', 'gridcell');
      el.setAttribute(
        'aria-label',
        `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${weekdayLong[d.getDay()]}${holiday ? ' ' + holiday.name : ''}`
      );
      el.tabIndex = sameDate(d, calendarSelected) ? 0 : -1;

      if (d.getMonth() !== m) el.classList.add('outside');
      if (sameDate(d, today)) {
        el.classList.add('today');
        el.setAttribute('aria-current', 'date');
      }
      if (sameDate(d, calendarSelected)) {
        el.classList.add('selected');
        el.setAttribute('aria-selected', 'true');
      } else {
        el.setAttribute('aria-selected', 'false');
      }

      el.onclick = () => {
        calendarSelected = new Date(d);
        if (d.getMonth() !== m) {
          calendarCursor = new Date(d.getFullYear(), d.getMonth(), 1);
          userBrowsingMonth = !sameMonth(calendarCursor, new Date());
        }
        renderCalendar(true);
      };

      frag.append(el);
    }

    box.replaceChildren(frag);
    updateSelectedInfo();
    updateTodayButton();

    if (animate) animateCalendarChange();
  }

  function focusSelectedDay() {
    requestAnimationFrame(() => {
      $id('calendarDays')?.querySelector('.calendar-day[tabindex="0"]')?.focus({ preventScroll: true });
    });
  }

  function moveSelectedBy(days) {
    const next = new Date(calendarSelected);
    next.setDate(next.getDate() + days);
    calendarSelected = next;
    calendarCursor = new Date(next.getFullYear(), next.getMonth(), 1);
    userBrowsingMonth = !sameMonth(calendarCursor, new Date());
    renderCalendar(true);
    focusSelectedDay();
  }

  function changeMonth(delta) {
    const day = calendarSelected.getDate();
    const targetMonth = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth() + delta, 1);
    const maxDay = new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 0).getDate();
    calendarCursor = targetMonth;
    calendarSelected = new Date(targetMonth.getFullYear(), targetMonth.getMonth(), Math.min(day, maxDay));
    userBrowsingMonth = !sameMonth(calendarCursor, new Date());
    renderCalendar(true);
    focusSelectedDay();
  }

  function goToday() {
    const now = new Date();
    calendarSelected = new Date(now);
    calendarCursor = new Date(now.getFullYear(), now.getMonth(), 1);
    userBrowsingMonth = false;
    renderCalendar(true);
    updateClock();
    focusSelectedDay();
  }

  $id('calendarPrevBtn')?.addEventListener('click', () => changeMonth(-1));
  $id('calendarNextBtn')?.addEventListener('click', () => changeMonth(1));
  $id('calendarTodayBtn')?.addEventListener('click', goToday);

  $id('calendarDays')?.addEventListener('keydown', (e) => {
    const key = e.key;
    if (
      !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Enter', ' '].includes(key)
    )
      return;

    if (key === 'Enter' || key === ' ') {
      e.preventDefault();
      document.activeElement?.click();
      return;
    }

    e.preventDefault();

    if (key === 'ArrowLeft') return moveSelectedBy(-1);
    if (key === 'ArrowRight') return moveSelectedBy(1);
    if (key === 'ArrowUp') return moveSelectedBy(-7);
    if (key === 'ArrowDown') return moveSelectedBy(7);
    if (key === 'PageUp') return changeMonth(-1);
    if (key === 'PageDown') return changeMonth(1);

    const d = new Date(calendarSelected);
    const mondayIndex = (d.getDay() + 6) % 7;
    if (key === 'Home') return moveSelectedBy(-mondayIndex);
    if (key === 'End') return moveSelectedBy(6 - mondayIndex);
  });

  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) {
        clearTimeout(tickTimer);
        tickTimer = 0;
      } else {
        scheduleTick();
      }
    },
    { passive: true }
  );

  window.addEventListener('pagehide', () => clearTimeout(tickTimer), { passive: true });

  const now = new Date();
  calendarSelected = new Date(now);
  calendarCursor = new Date(now.getFullYear(), now.getMonth(), 1);
  lastDateKey = dateKey(now);
  renderCalendar(false);
  const clockHost2173 = document.querySelector('.home-layout>.hero-datetime');
  if (clockHost2173 && typeof IntersectionObserver === 'function') {
    const observer = new IntersectionObserver((entries) => {
      const visible = entries[entries.length - 1].isIntersecting;
      if (visible === clockVisible2173) return;
      clockVisible2173 = visible;
      if (visible) scheduleTick();
      else {
        clearTimeout(tickTimer);
        tickTimer = 0;
      }
    });
    observer.observe(clockHost2173);
  }
  scheduleTick();
})();
/* V19.78: the single search action is shared by all five themes.
   Live filtering is preserved; the button commits the query and reveals results. */
(() => {
  const btn = document.getElementById('liquidSearchBtn');
  const input = document.getElementById('searchInput');
  btn?.addEventListener('click', () => {
    if (!input) return;
    if (!input.value.trim()) {
      input.focus({ preventScroll: true });
      return;
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    requestAnimationFrame(() => {
      const results = document.getElementById('content');
      results?.scrollIntoView({
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth',
        block: 'start',
      });
    });
  });
})();

/* ===================== V18.15 · Interaction Performance / No Visual Change =====================
   UI CSS and all three theme effects are intentionally unchanged.
   Optimizations target click-frame storage work, manager hydration, drag listeners, and pointer layout reads.
*/
(() => {
  'use strict';
  let dialogState = null;
  function ensureDialogV1821() {
    let root = document.getElementById('fxDialogV1821');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'fxDialogV1821';
    root.className = 'fx-dialog-backdrop';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `<div class="fx-dialog" role="dialog" aria-modal="true" aria-labelledby="fxDialogTitleV1821"><div class="fx-dialog-accent"></div><div class="fx-dialog-body"><div class="fx-dialog-title-row"><div class="fx-dialog-icon">◇</div><h3 class="fx-dialog-title" id="fxDialogTitleV1821">提示</h3></div><div class="fx-dialog-message" id="fxDialogMessageV1821"></div><input class="fx-dialog-input" id="fxDialogInputV1821" hidden autocomplete="off"></div><div class="fx-dialog-actions"><button class="fx-dialog-btn" type="button" id="fxDialogCancelV1821">取消</button><button class="fx-dialog-btn primary" type="button" id="fxDialogOkV1821">确定</button></div></div>`;
    document.body.append(root);
    const cancel = root.querySelector('#fxDialogCancelV1821'),
      ok = root.querySelector('#fxDialogOkV1821'),
      input = root.querySelector('#fxDialogInputV1821');
    const finish = (value) => {
      if (!dialogState) return;
      const { resolve, previous } = dialogState;
      dialogState = null;
      root.classList.remove('show');
      root.setAttribute('aria-hidden', 'true');
      syncOverlayScroll();
      setTimeout(() => previous?.focus?.({ preventScroll: true }), 0);
      resolve(value);
    };
    cancel.addEventListener('click', () => finish(dialogState?.type === 'prompt' ? null : false));
    ok.addEventListener('click', () => finish(dialogState?.type === 'prompt' ? input.value : true));
    root.addEventListener('pointerdown', (e) => {
      if (e.target === root && dialogState?.cancelable !== false) finish(dialogState?.type === 'prompt' ? null : false);
    });
    document.addEventListener(
      'keydown',
      (e) => {
        if (!dialogState || !root.classList.contains('show')) return;
        if (e.key === 'Escape' && dialogState.cancelable !== false) {
          e.preventDefault();
          finish(dialogState.type === 'prompt' ? null : false);
        } else if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          finish(dialogState.type === 'prompt' ? input.value : true);
        }
      },
      true
    );
    return root;
  }
  function openDialogV1821({
    type = 'confirm',
    title = '确认操作',
    message = '',
    value = '',
    confirmText = '确定',
    cancelText = '取消',
    danger = false,
    cancelable = true,
  } = {}) {
    const root = ensureDialogV1821();
    if (dialogState) {
      dialogState.resolve(dialogState.type === 'prompt' ? null : false);
      dialogState = null;
    }
    const input = root.querySelector('#fxDialogInputV1821'),
      cancel = root.querySelector('#fxDialogCancelV1821'),
      ok = root.querySelector('#fxDialogOkV1821');
    root.querySelector('#fxDialogTitleV1821').textContent = title || '提示';
    root.querySelector('#fxDialogMessageV1821').textContent = String(message || '');
    input.hidden = type !== 'prompt';
    input.value = type === 'prompt' ? String(value ?? '') : '';
    cancel.hidden = type === 'alert';
    cancel.textContent = cancelText || '取消';
    ok.textContent = confirmText || (type === 'alert' ? '知道了' : '确定');
    const inferred = danger || /(删除|清理|覆盖|退出|去重|恢复.*版本)/.test(String(message || ''));
    ok.classList.toggle('danger', inferred);
    ok.classList.toggle('primary', !inferred);
    root.classList.add('show');
    root.setAttribute('aria-hidden', 'false');
    syncOverlayScroll();
    return new Promise((resolve) => {
      dialogState = { resolve, type, cancelable, previous: document.activeElement };
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          (type === 'prompt' ? input : ok).focus({ preventScroll: true });
          if (type === 'prompt') input.select();
        })
      );
    });
  }
  window.uiConfirmV1821 = (message, opts = {}) => openDialogV1821({ type: 'confirm', message, ...opts });
  window.uiAlertV1821 = (message, opts = {}) =>
    openDialogV1821({ type: 'alert', title: '提示', confirmText: '知道了', cancelable: false, message, ...opts });
  window.uiPromptV1821 = (message, value = '', opts = {}) =>
    openDialogV1821({ type: 'prompt', title: '输入内容', message, value, ...opts });
  window.alert = (message) => {
    window.uiAlertV1821(String(message ?? ''));
  };

  /* Smooth pointer sorting: one ghost + one placeholder, no native HTML5 drag image. */
  let drag = null,
    raf = 0,
    lastPointer = null,
    scrollRaf = 0;
  const sortAnimations = new Map();
  function cancelSortAnimations() {
    for (const anim of sortAnimations.values()) anim.cancel();
    sortAnimations.clear();
  }
  function cleanupDrag() {
    cancelSortAnimations();
    document.body.classList.remove('sort-drag-active');
    document.querySelectorAll('.grid.sort-over').forEach((g) => g.classList.remove('sort-over'));
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    window.removeEventListener('resize', invalidateDragGeometry);
    if (scrollRaf) {
      cancelAnimationFrame(scrollRaf);
      scrollRaf = 0;
    }
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }
  function restorePreview(commit) {
    if (!drag?.preview) return;
    const p = drag.preview;
    drag.preview = null;
    for (const [el, v] of p.styles) {
      if (v.value) el.style.setProperty('transform', v.value, v.priority);
      else el.style.removeProperty('transform');
    }
    if (commit) {
      const index = p.order.indexOf(drag.placeholder),
        anchor = p.order[index + 1] || null;
      if (drag.placeholder.nextElementSibling !== anchor) p.grid.insertBefore(drag.placeholder, anchor);
    }
  }
  function invalidateDragGeometry() {
    if (drag) {
      restorePreview(true);
      drag.geometry.clear();
      drag.gridBounds = null;
    }
  }
  function dragTargetGrid(px, py) {
    const grid = drag.placeholder.parentElement;
    const x = px + window.scrollX,
      y = py + window.scrollY;
    let b = drag.gridBounds;
    if (!b || b.grid !== grid) {
      const r = grid.getBoundingClientRect();
      b = drag.gridBounds = {
        grid,
        left: r.left + window.scrollX,
        right: r.right + window.scrollX,
        top: r.top + window.scrollY,
        bottom: r.bottom + window.scrollY,
      };
    }
    if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return grid;
    return document.elementFromPoint(px, py)?.closest?.('.grid[data-category]');
  }
  function gridSlots(grid) {
    if (drag.preview?.grid === grid) return drag.preview.slots.map((r, i) => ({ ...r, el: drag.preview.order[i] }));
    const children = [...grid.children].filter((el) => el === drag.placeholder || el.matches('.card[data-site-id]'));
    let slots = drag.geometry.get(grid);
    if (!slots || slots.length !== children.length) {
      const sx = window.scrollX,
        sy = window.scrollY;
      slots = children.map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left + sx + r.width / 2, y: r.top + sy + r.height / 2, w: r.width, h: r.height };
      });
      drag.geometry.set(grid, slots);
    }
    return slots.map((r, i) => ({ ...r, el: children[i] }));
  }
  function pickInsertion(grid, x, y) {
    const slots = gridSlots(grid);
    x += window.scrollX;
    y += window.scrollY;
    let best = null,
      dist = Infinity,
      current = null;
    for (const r of slots) {
      const dx = (x - r.x) / Math.max(r.w, 1),
        dy = (y - r.y) / Math.max(r.h, 1),
        d = dx * dx + dy * dy * 1.35;
      if (r.el === drag.placeholder) current = d;
      if (d < dist) {
        dist = d;
        best = r;
      }
    }
    if (!best) return { ref: null, before: true };
    if (best.el === drag.placeholder) return null;
    const same = drag.placeholder.parentElement === grid;
    // Small dead band prevents oscillation at slot boundaries.
    if (same && current !== null && current - dist < 0.1) return null;
    const before = same
      ? slots.indexOf(best) < slots.findIndex((r) => r.el === drag.placeholder)
      : y < best.y - best.h * 0.18 || (Math.abs(y - best.y) <= best.h * 0.38 && x < best.x);
    return { ref: best.el, before };
  }
  function previewLiquidSlots(grid, pos) {
    if (document.documentElement.dataset.theme !== 'liquid' || grid !== drag.placeholder.parentElement || !pos.ref)
      return false;
    let p = drag.preview;
    if (!p) {
      const slots = gridSlots(grid),
        original = slots.map((r) => r.el);
      // Only use transform-only sorting when the existing slots have matching
      // dimensions. Unequal rows retain the original DOM fallback.
      if (!slots.length || slots.some((r) => Math.abs(r.w - slots[0].w) > 1.5 || Math.abs(r.h - slots[0].h) > 1.5))
        return false;
      p = drag.preview = {
        grid,
        slots,
        original,
        order: original.slice(),
        styles: new Map(),
        index: new Map(original.map((el, i) => [el, i])),
      };
    }
    const from = p.order.indexOf(drag.placeholder);
    if (from < 0) return false;
    const next = p.order.slice();
    next.splice(from, 1);
    const at = next.indexOf(pos.ref);
    if (at < 0) return false;
    next.splice(at + (pos.before ? 0 : 1), 0, drag.placeholder);
    if (next.every((el, i) => el === p.order[i])) return true;
    p.order = next;
    next.forEach((el, i) => {
      const old = p.slots[p.index.get(el)],
        to = p.slots[i],
        dx = to.x - old.x,
        dy = to.y - old.y;
      if (!p.styles.has(el))
        p.styles.set(el, {
          value: el.style.getPropertyValue('transform'),
          priority: el.style.getPropertyPriority('transform'),
        });
      const original = p.styles.get(el);
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
        if (original.value) el.style.setProperty('transform', original.value, original.priority);
        else el.style.removeProperty('transform');
      } else el.style.setProperty('transform', `translate3d(${dx}px,${dy}px,0)`, 'important');
    });
    return true;
  }
  function movePlaceholder(grid, pos) {
    const placeholder = drag.placeholder,
      oldGrid = placeholder.parentElement;
    if (oldGrid === grid && previewLiquidSlots(grid, pos)) return;
    restorePreview(true);
    const anchor = pos.ref ? (pos.before ? pos.ref : pos.ref.nextElementSibling) : null;
    if (anchor === placeholder || (oldGrid === grid && placeholder.nextElementSibling === anchor)) return;
    const animate =
      document.documentElement.dataset.theme !== 'liquid' &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches &&
      typeof Element.prototype.animate === 'function';
    const cards = animate
      ? [...new Set([oldGrid, grid])].flatMap((g) => [...g.querySelectorAll('.card[data-site-id]')])
      : [];
    // Batch reads first, then DOM write, then batch final positions. No forced layout per card.
    const before = cards.map((el) => [el, el.getBoundingClientRect()]);
    cancelSortAnimations();
    grid.insertBefore(placeholder, anchor);
    if (oldGrid !== grid) {
      invalidateDragGeometry();
      document.dispatchEvent(new CustomEvent('fxnav-sort-grid-changed', { detail: { groups: [oldGrid, grid] } }));
    }
    const after = before.map(([el, r]) => [el, r, el.getBoundingClientRect()]);
    for (const [el, r0, r1] of after) {
      const dx = r0.left - r1.left,
        dy = r0.top - r1.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      const anim = el.animate([{ transform: `translate3d(${dx}px,${dy}px,0)` }, { transform: 'translate3d(0,0,0)' }], {
        duration: 150,
        easing: 'cubic-bezier(.2,.8,.2,1)',
      });
      sortAnimations.set(el, anim);
      anim.onfinish = () => {
        if (sortAnimations.get(el) === anim) sortAnimations.delete(el);
      };
    }
    if (oldGrid !== grid) {
      oldGrid.classList.remove('sort-over');
      grid.classList.add('sort-over');
    }
  }
  function positionGhost() {
    raf = 0;
    if (!drag || !lastPointer || drag.ending) return;
    const px = lastPointer.clientX,
      py = lastPointer.clientY;
    const liquid = document.documentElement.dataset.theme === 'liquid';
    const now = performance.now();
    // Liquid: target calculation runs once per display frame, not at 31Hz.
    // Do geometry reads BEFORE the ghost's compositor transform write.
    if (drag.forceTarget || liquid || now - (drag.lastTargetAt || 0) >= 32) {
      drag.lastTargetAt = now;
      const grid = liquid ? dragTargetGrid(px, py) : document.elementFromPoint(px, py)?.closest?.('.grid[data-category]');
      if (grid?.dataset.category) {
        const pos = pickInsertion(grid, px, py);
        if (pos) movePlaceholder(grid, pos);
      }
    }
    drag.ghost.style.transform = `translate3d(${px - drag.offsetX}px,${py - drag.offsetY}px,0) scale(1.018)`;
  }
  function scheduleDragScroll() {
    if (!scrollRaf) scrollRaf = requestAnimationFrame(autoScroll);
  }
  function onMove(e) {
    if (!drag || e.pointerId !== drag.pointerId || drag.ending) return;
    e.preventDefault();
    lastPointer = e;
    if (!raf) raf = requestAnimationFrame(positionGhost);
    if (document.documentElement.dataset.theme === 'liquid') scheduleDragScroll();
  }
  function autoScroll() {
    scrollRaf = 0;
    if (!drag || !lastPointer || drag.ending) return;
    const edge = Math.min(120, innerHeight * 0.16),
      y = lastPointer.clientY;
    let v = 0;
    if (y < edge) v = -Math.ceil(((edge - y) / edge) * 18);
    else if (y > innerHeight - edge) v = Math.ceil(((y - (innerHeight - edge)) / edge) * 18);
    if (v) {
      const previous = window.scrollY;
      window.scrollBy({ top: v, left: 0, behavior: 'instant' });
      if (!raf) raf = requestAnimationFrame(positionGhost);
      if (window.scrollY !== previous || document.documentElement.dataset.theme !== 'liquid') scheduleDragScroll();
    } else if (document.documentElement.dataset.theme !== 'liquid') scheduleDragScroll();
  }
  function finalizeDrag(commit) {
    if (!drag) return;
    restorePreview(commit);
    const d = drag;
    drag = null;
    cleanupDrag();
    if (!commit) {
      d.placeholder.replaceWith(d.card);
      d.ghost.remove();
      render();
      return;
    }
    const targetGrid = d.placeholder.closest('.grid'),
      targetCategory = targetGrid?.dataset.category || d.sourceCategory;
    d.placeholder.replaceWith(d.card);
    d.ghost.remove();
    for (const cat of Object.keys(state.siteOrder || {})) {
      state.siteOrder[cat] = (state.siteOrder[cat] || []).filter((id) => id !== d.site.id);
      if (!state.siteOrder[cat].length) delete state.siteOrder[cat];
    }
    if (targetCategory === d.site.category) delete state.categoryOverrides[d.site.id];
    else state.categoryOverrides[d.site.id] = targetCategory;
    state.siteOrder[targetCategory] = [...targetGrid.querySelectorAll('.card[data-site-id]')].map((el) => el.dataset.siteId);
    if (!save()) {
      render();
      return;
    }
    if (targetCategory !== d.sourceCategory) {
      buildNav();
      render();
      buildMoveSiteOptions();
    } else {
      if (typeof scheduleSectionSpy === 'function') scheduleSectionSpy();
      window.refreshOpenManager?.();
    }
    toast(`「${d.site.name}」排序已保存`);
  }
  function onUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    e.preventDefault();
    lastPointer = e;
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    drag.forceTarget = true;
    positionGhost();
    restorePreview(true);
    const d = drag;
    d.ending = true;
    const r = d.placeholder.getBoundingClientRect();
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    if (scrollRaf) {
      cancelAnimationFrame(scrollRaf);
      scrollRaf = 0;
    }
    d.ghost.style.transition = 'transform .14s cubic-bezier(.2,.8,.2,1),opacity .14s ease';
    d.ghost.style.transform = `translate3d(${Math.round(r.left)}px,${Math.round(r.top)}px,0) scale(1)`;
    d.ghost.style.opacity = '.72';
    setTimeout(() => finalizeDrag(true), 145);
  }
  function onCancel(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    finalizeDrag(false);
  }
  function startSort(e, card, site) {
    if (!state.sortMode || drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const r = card.getBoundingClientRect(),
      grid = card.closest('.grid');
    if (!grid) return;
    const placeholder = document.createElement('div');
    placeholder.className = 'sort-placeholder';
    placeholder.style.height = `${r.height}px`;
    const ghost = card.cloneNode(true);
    ghost.classList.remove('dragging');
    ghost.classList.add('sort-drag-ghost');
    ghost.style.width = `${Math.round(r.width)}px`;
    ghost.style.height = `${Math.round(r.height)}px`;
    ghost.querySelector('.sort-handle')?.remove();
    card.replaceWith(placeholder);
    document.body.append(ghost);
    drag = {
      pointerId: e.pointerId,
      card,
      site,
      sourceCategory: grid.dataset.category,
      placeholder,
      ghost,
      offsetX: e.clientX - r.left,
      offsetY: e.clientY - r.top,
      geometry: new Map(),
      ending: false,
    };
    lastPointer = e;
    window.addEventListener('resize', invalidateDragGeometry, { passive: true });
    document.body.classList.add('sort-drag-active');
    grid.classList.add('sort-over');
    window.addEventListener('pointermove', onMove, { capture: true, passive: false });
    window.addEventListener('pointerup', onUp, { capture: true, passive: false });
    window.addEventListener('pointercancel', onCancel, true);
    positionGhost();
    scrollRaf = requestAnimationFrame(autoScroll);
  }
  window.bindSiteDrag = function (card, grid, site) {
    card.draggable = false;
    card.removeAttribute('draggable');
    const handle = card.querySelector('.sort-handle');
    if (!handle) return;
    handle.textContent = '';
    handle.setAttribute('aria-label', `拖动排序：${site.name}`);
    handle.setAttribute('role', 'button');
    handle.addEventListener('pointerdown', (e) => startSort(e, card, site), { passive: false });
    handle.addEventListener('dragstart', (e) => e.preventDefault());
  };
})();
/* VisualViewport fallback for older mobile browsers and dynamic address bars. */
(() => {
  let raf = 0,
    last = 0;
  const apply = () => {
    raf = 0;
    const h = Math.round(window.visualViewport?.height || window.innerHeight || 0);
    if (h && Math.abs(h - last) > 1) {
      last = h;
      document.documentElement.style.setProperty('--fx-app-height', h + 'px');
    }
  };
  const queue = () => {
    if (!raf) raf = requestAnimationFrame(apply);
  };
  apply();
  window.addEventListener('resize', queue, { passive: true });
  window.addEventListener('orientationchange', () => setTimeout(queue, 80), { passive: true });
  window.visualViewport?.addEventListener('resize', queue, { passive: true });
})();
(() => {
  const ACT_KEY = 'fxnav_manager_activity_v1831';
  const MAINT_KEY = 'fxnav_manager_maintenance_cache_v1831';
  const SYNC_KEY = 'fxnav_manager_last_sync_v1831';
  const BACKUP_KEY = 'fxnav_manager_last_backup_v1831';
  const MAX_ACT = 80;
  const getJSON = (key, fallback) => {
    try {
      const v = JSON.parse(localStorage.getItem(key) || 'null');
      return v ?? fallback;
    } catch {
      return fallback;
    }
  };
  const setJSON = (key, val) => {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
  };
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmtTime = (t) => {
    if (!t) return '尚未记录';
    const d = new Date(Number(t));
    if (!Number.isFinite(d.getTime())) return '尚未记录';
    const now = new Date(),
      same = d.toDateString() === now.toDateString();
    return same
      ? d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
      : d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }) +
          ' ' +
          d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  };
  const dateKey = (t) => {
    const d = new Date(t),
      m = String(d.getMonth() + 1).padStart(2, '0'),
      day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
  };
  const activityType = (msg) => {
    /D1|同步|快照|版本|KV|图标刷新|状态检测|配置已导入|清理/.test(msg)
      ? 'data'
      : /分类|移动|排序/.test(msg)
        ? 'category'
        : /删除|回收/.test(msg)
          ? 'warn'
          : 'site';
  };
  const shouldLog = (msg) =>
    [
      /已添加到导航/,
      /网站信息已更新/,
      /已删除「/,
      /已恢复「/,
      /网站已移入回收站/,
      /已批量/,
      /已新增分类/,
      /分类图标已更新/,
      /已重命名为/,
      /分类已删除/,
      /分类标题已/,
      /排序已保存/,
      /排序已完成/,
      /排序已恢复/,
      /已请求立即同步/,
      /已从 D1 刷新/,
      /D1 快照已创建/,
      /历史版本已恢复/,
      /安全清理完成/,
      /图标刷新完成/,
      /状态检测完成/,
      /已处理 .*重复项/,
      /已保留「/,
      /图标已上传到 KV/,
      /已恢复自动高清图标/,
      /配置已导入/,
    ].some((r) => r.test(msg));
  const ACT_PENDING_KEY = 'fxnav_manager_activity_pending_v1';
  const newActivityId = () => {
    try {
      return crypto.randomUUID();
    } catch {
      return 'act_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12);
    }
  };
  function normalizeActivityRows(rows) {
    return (Array.isArray(rows) ? rows : [])
      .filter((r) => r && typeof r === 'object' && Number.isFinite(Number(r.t)) && String(r.text || '').trim())
      .map((r) => ({
        id: String(r.id || newActivityId()),
        t: Number(r.t),
        type: ['site', 'data', 'category', 'warn'].includes(r.type) ? r.type : 'site',
        text: String(r.text || '')
          .trim()
          .slice(0, 180),
      }))
      .slice(-MAX_ACT);
  }
  function mergeActivityRows(...groups) {
    const map = new Map();
    for (const group of groups)
      for (const row of normalizeActivityRows(group)) {
        const old = map.get(row.id);
        if (!old || row.t >= old.t) map.set(row.id, row);
      }
    return [...map.values()].sort((a, b) => a.t - b.t).slice(-MAX_ACT);
  }
  function pendingActivityRows() {
    return normalizeActivityRows(getJSON(ACT_PENDING_KEY, []));
  }
  function savePendingActivityRows(rows) {
    setJSON(ACT_PENDING_KEY, mergeActivityRows(rows));
  }
  function queueActivityRows(rows) {
    savePendingActivityRows([...pendingActivityRows(), ...normalizeActivityRows(rows)]);
  }
  function activities() {
    const raw = getJSON(ACT_KEY, []),
      rows = normalizeActivityRows(raw);
    if (JSON.stringify(raw) !== JSON.stringify(rows)) {
      setJSON(ACT_KEY, rows);
      queueActivityRows(rows);
    }
    return rows;
  }
  let activitySyncBusy = false,
    activitySyncTimer = 0,
    lastActivitySyncAt = 0;
  let cloudActivityRows = [],
    cloudActivityLoaded = false,
    cloudActivityError = '';
  const dashboardActivityRows = () => (AUTH_V161?.authenticated && cloudActivityLoaded ? cloudActivityRows : []);
  function scheduleActivitySync(force = false) {
    if (!AUTH_V161?.authenticated || !V17?.ready || !navigator.onLine) return;
    if (activitySyncBusy) return;
    if (!force && Date.now() - lastActivitySyncAt < 60000 && !pendingActivityRows().length) return;
    clearTimeout(activitySyncTimer);
    activitySyncTimer = setTimeout(() => syncActivityAcrossDevices(), 250);
  }
  async function syncActivityAcrossDevices() {
    if (activitySyncBusy || !AUTH_V161?.authenticated || !V17?.ready || !navigator.onLine) return;
    activitySyncBusy = true;
    try {
      const remote = await v17Request('activity');
      let cloud = normalizeActivityRows(remote?.rows || []);
      // As soon as the authenticated D1 read succeeds, the dashboard has an authoritative source.
      cloudActivityRows = mergeActivityRows(cloud);
      cloudActivityLoaded = true;
      cloudActivityError = '';
      window.__fxnavManagerActivityCloud = cloudActivityRows.slice();
      window.__fxnavManagerActivityCloudReady = true;
      window.dispatchEvent(new Event('fxnav:activity-cloud-updated'));
      // Migrate any older per-browser history once, but never render it as cloud data.
      const cloudIds = new Set(cloud.map((r) => r.id));
      const legacy = activities().filter((r) => !cloudIds.has(r.id));
      if (legacy.length) queueActivityRows(legacy);
      const pending = pendingActivityRows();
      if (pending.length) {
        const sending = pending.slice(0, 30);
        const saved = await v17Request('activity', 'POST', { events: sending });
        const savedRows = normalizeActivityRows(saved?.rows || []);
        const sentIds = new Set(sending.map((r) => r.id));
        savePendingActivityRows(pendingActivityRows().filter((r) => !sentIds.has(r.id)));
        cloud = savedRows.length ? savedRows : cloud;
      }
      cloudActivityRows = mergeActivityRows(cloud);
      cloudActivityLoaded = true;
      cloudActivityError = '';
      window.__fxnavManagerActivityCloud = cloudActivityRows.slice();
      window.__fxnavManagerActivityCloudReady = true;
      window.dispatchEvent(new Event('fxnav:activity-cloud-updated'));
      setJSON(ACT_KEY, cloudActivityRows);
      lastActivitySyncAt = Date.now();
      render();
      if (pendingActivityRows().length) setTimeout(() => scheduleActivitySync(true), 1200);
    } catch (err) {
      // Do not substitute browser-local history for D1. Keep queued writes protected.
      cloudActivityError = String(err?.message || 'D1 云端活动读取失败');
      if (cloudActivityLoaded) {
        window.__fxnavManagerActivityCloud = cloudActivityRows.slice();
        window.__fxnavManagerActivityCloudReady = true;
        window.dispatchEvent(new Event('fxnav:activity-cloud-updated'));
      }
      lastActivitySyncAt = Date.now();
      render();
      if (!cloudActivityLoaded) setTimeout(() => scheduleActivitySync(true), 15000);
    } finally {
      activitySyncBusy = false;
      if (pendingActivityRows().length && !cloudActivityError) setTimeout(() => scheduleActivitySync(true), 1200);
    }
  }
  function addActivity(msg) {
    msg = String(msg || '').trim();
    if (!msg || !shouldLog(msg)) return;
    let rows = activities();
    const last = rows.at(-1);
    if (last && last.text === msg && Date.now() - last.t < 1500) return;
    const row = { id: newActivityId(), t: Date.now(), type: activityType(msg), text: msg };
    rows = mergeActivityRows(rows, [row]);
    setJSON(ACT_KEY, rows);
    queueActivityRows([row]);
    if (/D1 快照已创建/.test(msg)) localStorage.setItem(BACKUP_KEY, String(Date.now()));
    render();
    scheduleActivitySync(true);
  }
  function localIconCount() {
    try {
      return rawSites().filter((s) => s?._customIcon || s?.has_custom_icon).length;
    } catch {
      return 0;
    }
  }
  function duplicateState() {
    const live = window.__fxnavDuplicateStatsV18?.();
    if (live && Number.isFinite(Number(live.count))) return { scanned: true, count: Math.max(0, Number(live.count) || 0) };
    const badge = document.querySelector('.manager-tab[data-tab="duplicates"] .manager-tab-badge');
    const scanned = badge && badge.textContent.trim() !== '·';
    let n = 0;
    if (scanned) {
      const m = badge.textContent.match(/\d+/);
      n = m ? Number(m[0]) : document.querySelectorAll('#duplicateList .duplicate-group').length;
    }
    return { scanned: !!scanned, count: n };
  }
  function maintenance() {
    const x = getJSON(MAINT_KEY, null);
    return x && typeof x === 'object' ? x : null;
  }
  function sevenDays(rows) {
    const out = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      out.push({ key: dateKey(d), label: `${d.getMonth() + 1}/${d.getDate()}`, count: 0 });
    }
    const map = new Map(out.map((x) => [x.key, x]));
    rows.forEach((r) => {
      const x = map.get(dateKey(r.t));
      if (x) x.count++;
    });
    return out;
  }
  function chart(days) {
    const vals = days.map((x) => x.count),
      w = 360,
      h = 100,
      pX = 9,
      pY = 12,
      max = Math.max(1, ...vals);
    const pts = vals.map((v, i) => {
      const x = pX + (i * (w - pX * 2)) / 6,
        y = h - pY - (v / max) * (h - pY * 2);
      return [x, y];
    });
    const poly = pts.map((p) => p.map((x) => x.toFixed(1)).join(',')).join(' ');
    const area = `M ${pts[0][0].toFixed(1)} ${h - pY} L ${pts.map((p) => p.map((x) => x.toFixed(1)).join(' ')).join(' L ')} L ${pts.at(-1)[0].toFixed(1)} ${h - pY} Z`;
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><defs><linearGradient id="managerActivityGradV1831" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#44d4ff"/><stop offset=".52" stop-color="#6f82ff"/><stop offset="1" stop-color="#c762dc"/></linearGradient><linearGradient id="managerActivityAreaV1831" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7587ff" stop-opacity=".18"/><stop offset="1" stop-color="#7587ff" stop-opacity="0"/></linearGradient></defs><path class="manager-activity-gridline" d="M9 28H351M9 55H351M9 82H351"/><path class="manager-activity-area" d="${area}"/><polyline class="manager-activity-line" points="${poly}"/>${pts.map((p) => `<circle class="manager-activity-point" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.5"/>`).join('')}</svg>`;
  }
  function render() {
    const box = document.querySelector('#drawer.show .manager-panel.active #managerOverviewDashboard');
    if (!box) return;
    const online = navigator.onLine,
      ready = !!V17?.ready,
      rev = Math.max(0, Number(V17?.revision) || 0),
      writes = Math.max(0, Number(V17?.lastWriteRows) || 0);
    const maint = maintenance(),
      dup = duplicateState(),
      hidden = Number(state?.hiddenSites?.size) || 0,
      sites = typeof allSites === 'function' ? allSites().length : 0,
      icons = Number(maint?.kv?.customKeys);
    const iconCount = Number.isFinite(icons) ? icons : localIconCount();
    const orphan = maint?.kv?.enabled ? Math.max(0, Number(maint?.kv?.orphanCustomKeys) || 0) : null;
    const backups = maint?.d1 ? Math.max(0, Number(maint.d1.backups) || 0) : null,
      keep = Math.max(1, Number(maint?.policy?.backupKeep) || 20),
      overBackups = backups === null ? null : Math.max(0, backups - keep);
    const issues = (dup.scanned ? dup.count : 0) + (orphan || 0) + (overBackups || 0);
    const fullyChecked = dup.scanned && !!maint;
    const healthText = issues > 0 ? `${issues} 项待处理` : fullyChecked ? '良好' : '待检查';
    const syncAt = Number(localStorage.getItem(SYNC_KEY) || 0),
      backupAt = Number(localStorage.getItem(BACKUP_KEY) || 0),
      rows = dashboardActivityRows(),
      days = sevenDays(rows),
      weekTotal = days.reduce((a, b) => a + b.count, 0),
      recent = rows.slice(-6).reverse();
    const activityCaption = !AUTH_V161?.authenticated
      ? '管理员登录后查看 D1 云端记录'
      : !cloudActivityLoaded
        ? cloudActivityError
          ? 'D1 读取失败 · 未使用本机数据'
          : '正在读取 D1 云端记录'
        : cloudActivityError
          ? 'D1 最近成功读取 · 待同步操作已保留'
          : !online
            ? '最近一次 D1 云端记录 · 当前离线'
            : 'D1 云端记录 · 多设备共享';
    const activityEmpty = !AUTH_V161?.authenticated
      ? '请先登录管理员账号，查看 D1 云端活动记录。'
      : !cloudActivityLoaded
        ? cloudActivityError
          ? 'D1 云端活动读取失败。恢复网络或重新登录后会自动重试；本机缓存不会冒充云端记录。'
          : '正在读取 D1 云端活动记录…'
        : 'D1 云端近 7 天暂无管理操作记录。';
    const d1Signal = window.__fxnavGetD1SignalV2002?.() || { code: 'connecting', healthy: false };
    const d1State = d1Signal.healthy
      ? ['D1 已连接', 'ok']
      : d1Signal.code === 'offline'
        ? ['当前离线', 'warn']
        : d1Signal.code === 'syncing'
          ? ['正在同步 D1', 'warn']
          : d1Signal.code === 'retrying'
            ? ['正在重连 D1', 'warn']
            : d1Signal.code === 'stale'
              ? ['D1 待验证', 'warn']
              : d1Signal.code === 'conflict'
                ? ['同步冲突', 'warn']
                : ['正在验证 D1', 'warn'];
    const kvState = maint?.kv?.enabled === false ? '未绑定' : maint?.kv?.enabled === true ? '正常' : '未扫描';
    box.innerHTML = `
      <section class="manager-live-card">
        <div class="manager-live-head"><b><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 4 16 4 16 0V5M4 12v7c0 4 16 4 16 0v-7"/></svg>D1 / KV 状态</b><small>事件驱动 · 不轮询</small></div>
        <div class="manager-status-line"><i class="manager-status-dot ${d1State[1] === 'warn' ? 'warn' : ''}"></i><div class="manager-status-copy"><strong>${d1State[0]}</strong><span>D1 revision ${ready ? rev : '—'} · ${online ? '网络在线' : '网络离线'} · KV ${kvState}</span></div></div>
        <div class="manager-kpi-row"><div class="manager-kpi"><span>最近写入</span><b>${writes} 行</b></div><div class="manager-kpi"><span>有效网站</span><b>${sites} 个</b></div><div class="manager-kpi"><span>KV 自定义图标</span><b>${iconCount} 个</b></div></div>
        <div class="manager-version-strip"><div class="manager-version-item"><span>最近同步</span><b>${fmtTime(syncAt)}</b></div><div class="manager-version-item"><span>数据版本</span><b>${ready ? `rev ${rev}` : '等待初始化'}</b></div><div class="manager-version-item"><span>最近快照</span><b>${fmtTime(backupAt)}</b></div><div class="manager-version-item"><span>最近维护</span><b>${fmtTime(maint?.savedAt || maint?.lastMaintenance)}</b></div></div>
      </section>
      <section class="manager-live-card">
        <div class="manager-live-head"><b><svg class="mgr54-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM8 12l3 3 5-6"/></svg>数据健康</b><button class="manager-live-action" type="button" id="managerOverviewHealthScan">检查</button></div>
        <div class="manager-status-line"><i class="manager-status-dot ${issues > 0 ? 'warn' : fullyChecked ? '' : 'warn'}"></i><div class="manager-status-copy"><strong>${healthText}</strong><span>${fullyChecked ? '最近维护结果 + 当前重复检测' : '点击“检查”执行一次安全扫描；不会删除数据'}</span></div></div>
        <div class="manager-health-list">
          <div class="manager-health-row"><span>重复分组</span><b class="${dup.scanned ? (dup.count ? 'warn' : 'ok') : 'idle'}">${dup.scanned ? dup.count + ' 组' : '未扫描'}</b></div>
          <div class="manager-health-row"><span>KV 孤儿图标</span><b class="${orphan === null ? 'idle' : orphan ? 'warn' : 'ok'}">${orphan === null ? '未扫描' : orphan + ' 个'}</b></div>
          <div class="manager-health-row"><span>超额旧快照</span><b class="${overBackups === null ? 'idle' : overBackups ? 'warn' : 'ok'}">${overBackups === null ? '未扫描' : overBackups + ' 个'}</b></div>
          <div class="manager-health-row"><span>回收站</span><b class="${hidden ? 'idle' : 'ok'}">${hidden} 个</b></div>
        </div>
      </section>
      <section class="manager-live-card wide">
        <div class="manager-live-head"><b>近 7 天活动</b><small>${esc(activityCaption)}</small></div>
        <div class="manager-activity-wrap">
          <div class="manager-activity-chart"><div class="manager-activity-summary"><strong>${weekTotal}</strong><span>7 天管理操作</span></div>${chart(days)}<div class="manager-day-labels">${days.map((d) => `<span>${d.label}</span>`).join('')}</div></div>
          <div class="manager-activity-list">${recent.length ? recent.map((r) => `<div class="manager-activity-item"><i class="manager-activity-type ${esc(r.type)}"></i><div class="manager-activity-copy" title="${esc(r.text)}">${esc(r.text)}</div><time class="manager-activity-time">${fmtTime(r.t)}</time></div>`).join('') : `<div class="manager-activity-empty">${esc(activityEmpty)}</div>`}</div>
        </div>
      </section>`;
    document.getElementById('managerOverviewHealthScan')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (!AUTH_V161?.authenticated) return;
      btn.disabled = true;
      try {
        const result = await v17Request('maintenance', 'GET');
        window.updateManagerMaintenanceTrendV1821?.(result);
        toast('数据检查完成（未删除数据）');
        render();
      } catch (err) {
        toast(err?.message || '数据检查失败');
      } finally {
        btn.disabled = false;
      }
    });
    scheduleActivitySync(false);
  }
  window.renderManagerOverviewV1831 = render;
  function updateOverviewD1V2002() {
    const card = document.querySelector('#managerOverviewDashboard .manager-live-card');
    if (!card) return;
    const line = card.querySelector('.manager-status-line'),
      signal = window.__fxnavGetD1SignalV2002?.();
    if (!line || !signal) return;
    const dot = line.querySelector('.manager-status-dot'),
      title = line.querySelector('strong');
    if (dot) dot.classList.toggle('warn', !signal.healthy);
    if (title)
      title.textContent = signal.healthy
        ? 'D1 已连接'
        : signal.code === 'offline'
          ? '当前离线'
          : signal.code === 'retrying'
            ? '正在重连 D1'
            : signal.code === 'syncing'
              ? '正在同步 D1'
              : signal.code === 'conflict'
                ? '同步冲突'
                : signal.code === 'stale'
                  ? 'D1 待验证'
                  : '正在验证 D1';
  }
  window.addEventListener('fxnav:d1-status-change', updateOverviewD1V2002, { passive: true });
  // Cache maintenance results only when the existing maintenance flow actually runs.
  window.updateManagerMaintenanceTrendV1821 = (result) => {
    if (result && typeof result === 'object') setJSON(MAINT_KEY, { ...result, savedAt: Date.now() });
    render();
  };
  // Record successful, user-visible management operations. No additional D1/KV traffic.
  if (typeof window.toast === 'function') {
    const oldToast = window.toast;
    window.toast = function (msg) {
      const out = oldToast.apply(this, arguments);
      addActivity(String(msg || ''));
      return out;
    };
  }
  // Track real D1 sync completion by observing the existing status setter, not by polling.
  if (typeof window.setCloudStatus === 'function') {
    const oldStatus = window.setCloudStatus;
    window.setCloudStatus = function (stateName, label, detail) {
      const out = oldStatus.apply(this, arguments);
      if (stateName === 'synced' && /数据版本/.test(String(detail || ''))) {
        localStorage.setItem(SYNC_KEY, String(Date.now()));
        render();
        scheduleActivitySync(false);
      }
      return out;
    };
  }
  window.addEventListener(
    'online',
    () => {
      render();
      scheduleActivitySync(true);
    },
    { passive: true }
  );
  window.addEventListener('offline', render, { passive: true });
  window.addEventListener('focus', () => scheduleActivitySync(true), { passive: true });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (!document.hidden) scheduleActivitySync(true);
    },
    { passive: true }
  );
  setTimeout(() => {
    render();
    scheduleActivitySync(true);
  }, 120);
})();
(() => {
  const $ = (id) => document.getElementById(id);
  const SYNC_KEY = 'fxnav_manager_last_sync_v1831';
  const fmtTime = (t) => {
    if (!t) return '--:--';
    try {
      return new Date(Number(t)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    } catch {
      return '--:--';
    }
  };
  const cacheKB = () => {
    try {
      let total = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        const v = localStorage.getItem(k) || '';
        total += (k.length + v.length) * 2;
      }
      return Math.max(0, Math.round(total / 1024));
    } catch {
      return 0;
    }
  };
  const activityCounts = () => {
    try {
      const rows =
        window.__fxnavManagerActivityCloudReady && Array.isArray(window.__fxnavManagerActivityCloud)
          ? window.__fxnavManagerActivityCloud
          : [];
      const now = Date.now(),
        bucket = 4 * 60 * 60 * 1000,
        vals = [0, 0, 0, 0, 0, 0];
      rows.forEach((r) => {
        const d = now - Number(r?.t || 0);
        if (d >= 0 && d < 24 * 60 * 60 * 1000) {
          const idx = 5 - Math.floor(d / bucket);
          if (idx >= 0 && idx < 6) vals[idx]++;
        }
      });
      return vals;
    } catch {
      return [0, 0, 0, 0, 0, 0];
    }
  };
  const buildWaveLoop = () => {
    const vals = activityCounts(),
      max = Math.max(1, ...vals),
      mid = 15,
      w = 180,
      h = 28;
    const norm = vals.map((v) => v / max);
    const shape = [
      [0, mid],
      [16, mid],
      [22, mid - 2],
      [28, mid],
      [35, mid],
      [42, mid - 3],
      [48, mid + 2],
      [55, mid - 8 - (norm[1] || 0) * 4],
      [60, mid + 7],
      [66, mid - 3],
      [72, mid],
      [87, mid],
      [98, mid - 2 - (norm[2] || 0) * 3],
      [106, mid],
      [118, mid],
      [127, mid - 5 - (norm[3] || 0) * 4],
      [133, mid + 4],
      [139, mid - 2],
      [147, mid],
      [158, mid],
      [166, mid - 3 - (norm[4] || 0) * 3],
      [174, mid],
      [180, mid],
    ];
    const points = [];
    for (let r = 0; r < 3; r++) {
      const base = r * w;
      shape.forEach(([x, y], i) => {
        if (r > 0 && i === 0) return;
        points.push([x + base, Math.max(2, Math.min(h - 2, y))]);
      });
    }
    const line = 'M ' + points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L ');
    const area =
      `M 0 ${h} L ` + points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L ') + ` L ${w * 3} ${h} Z`;
    return { line, area };
  };
  const drawWave = () => {
    const wave = buildWaveLoop();
    const line = $('consoleWaveLineA'),
      area = $('consoleWaveAreaA');
    if (line && line.getAttribute('d') !== wave.line) line.setAttribute('d', wave.line);
    if (area && area.getAttribute('d') !== wave.area) area.setAttribute('d', wave.area);
    ['consoleWaveLineB', 'consoleWaveAreaB'].forEach((id) => {
      const el = $(id);
      if (el && el.getAttribute('d') !== '') el.setAttribute('d', '');
    });
  };
  let consoleVisible2173 = true;
  const render = () => {
    const rev = Math.max(0, Number(window.V17?.revision) || 0);
    const sync = Number(localStorage.getItem(SYNC_KEY) || window.V17?.lastPullAt || 0);
    const signal = window.__fxnavGetD1SignalV2002?.() || {
      healthy: false,
      label: 'PRIVATE NAV · CONNECTING',
      code: 'connecting',
    };
    window.__fxnavReconcileD1BadgeV2002?.(signal);
    if (!consoleVisible2173) return;
    const healthy = signal.healthy;
    if ($('consoleRevision')) $('consoleRevision').textContent = window.V17?.ready ? String(rev) : '—';
    if ($('consoleSync')) $('consoleSync').textContent = fmtTime(sync);
    if ($('consoleCache')) $('consoleCache').textContent = cacheKB() + ' KB';
    const health = $('consoleHealthText');
    if (health) {
      health.textContent = signal.label;
      health.title = healthy
        ? `D1 最近验证成功：${new Date(signal.lastOk).toLocaleTimeString()}`
        : signal.code === 'stale'
          ? '最近一次 D1 验证已过期，等待自动检查'
          : 'D1 状态与右侧云同步指示灯来自同一份连接结果';
    }
    if ($('consolePulse')) {
      $('consolePulse').style.background = healthy ? 'var(--good)' : '#ffb86b';
      $('consolePulse').style.boxShadow = healthy ? '0 0 0 3px rgba(85,214,166,.10)' : '0 0 0 3px rgba(255,184,107,.10)';
    }
    drawWave();
  };
  const bind = () => {
    const host = $('systemConsole');
    if (host && typeof IntersectionObserver === 'function') {
      const observer = new IntersectionObserver((entries) => {
        const visible = entries[entries.length - 1].isIntersecting;
        if (visible === consoleVisible2173) return;
        consoleVisible2173 = visible;
        host.classList.toggle('fx-console-offscreen', !visible);
        if (visible) render();
      });
      observer.observe(host);
    }
    render();
    window.addEventListener('fxnav:d1-status-change', render, { passive: true });
    window.addEventListener('online', render, { passive: true });
    window.addEventListener('offline', render, { passive: true });
    window.addEventListener('pageshow', render, { passive: true });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (!document.hidden) render();
      },
      { passive: true }
    );
    window.addEventListener('fxnav:activity-cloud-updated', render, { passive: true });
    // Rendering only. Existing D1 live poll performs bounded 15s network checks.
    setInterval(() => {
      if (!document.hidden) render();
    }, 5000);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true });
  else bind();
})();
(() => {
  const CAL_KEY = 'fxnav_mobile_calendar_open_v1892';
  function ensureCalendarToggle() {
    const cal = document.querySelector('.hero-datetime');
    if (!cal || document.getElementById('mobileCalendarToggleV1892')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'mobileCalendarToggleV1892';
    btn.className = 'mobile-calendar-toggle';
    btn.setAttribute('aria-controls', 'calendarDays');
    const open = (() => {
      try {
        return localStorage.getItem(CAL_KEY) === '1';
      } catch {
        return false;
      }
    })();
    cal.classList.toggle('mobile-calendar-collapsed', !open);
    const sync = () => {
      const expanded = !cal.classList.contains('mobile-calendar-collapsed');
      btn.setAttribute('aria-expanded', String(expanded));
      btn.innerHTML = (expanded ? '收起月历' : '展开月历') + ' <span aria-hidden="true">⌄</span>';
    };
    btn.addEventListener('click', () => {
      cal.classList.toggle('mobile-calendar-collapsed');
      const expanded = !cal.classList.contains('mobile-calendar-collapsed');
      try {
        localStorage.setItem(CAL_KEY, expanded ? '1' : '0');
      } catch {}
      sync();
    });
    const top = cal.querySelector('.calendar-ref-top');
    if (top) top.after(btn);
    else cal.prepend(btn);
    sync();
  }

  function improveLabels() {
    const labels = {
      closeDrawer: '关闭管理中心',
      closeSiteEditor: '关闭网站编辑',
      manageBtn: '打开管理中心',
      compactManageBtn: '打开管理中心',
      sortModeBtn: '调整网站排序',
      compactSortBtn: '调整网站排序',
      densityBtn: '切换卡片密度',
      compactDensityBtn: '切换卡片密度',
      themeBtn: '切换主题',
      compactThemeBtn: '切换主题',
      mobileMenuBtn: '打开分类菜单',
    };
    Object.entries(labels).forEach(([id, label]) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', label);
      if (!el.getAttribute('title')) el.setAttribute('title', label);
    });
    const search = document.getElementById('searchInput');
    if (search && !search.getAttribute('aria-label')) search.setAttribute('aria-label', '搜索网站、域名或关键词');
    const close = document.getElementById('closeDrawer');
    if (close) close.textContent = '×';
  }

  function setup() {
    ensureCalendarToggle();
    improveLabels();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup, { once: true });
  else setup();
})();
(() => {
  'use strict';
  const root = document.documentElement;
  const BG_KEY = 'fxnav_liquid_background_v1920_raw';
  const BG_DB = 'fxnav_liquid_background_db';
  const BG_STORE = 'backgrounds',
    BG_RECORD = 'custom';
  const $ = (id) => document.getElementById(id);
  const panel = () => $('liquidGlassSettings');
  const bgInput = () => $('liquidBgInput');
  let dbPromise = null,
    currentObjectUrl = '';
  const toastSafe = (msg) => {
    try {
      if (typeof toast === 'function') toast(msg);
    } catch {}
  };
  // Materials are device-local. Cloud wallpapers use a separate D1 binding.
  const TINT_KEY = 'fxnav_liquid_tint_v1938';
  const BLUR_KEY = 'fxnav_liquid_blur_v1947';
  const clampTint = (n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  const clampBlur = (n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  let tint = 45,
    blurClarity = 45;
  try {
    const saved = localStorage.getItem(TINT_KEY);
    if (saved !== null && saved !== '' && Number.isFinite(Number(saved))) tint = clampTint(saved);
  } catch {}
  try {
    const saved = localStorage.getItem(BLUR_KEY);
    if (saved !== null && saved !== '' && Number.isFinite(Number(saved))) blurClarity = clampBlur(saved);
  } catch {}
  function applyBlurMaterial() {
    // Keep the saved/cloud blurClarity meaning (100 = clear); only reverse the visible slider.
    const frost = 100 - blurClarity;
    const blurPx = frost * 0.28;
    const opticalBlur = 18 * Math.pow(frost / 100, 1.35);
    root.style.setProperty('--lg-lens-blur', `${opticalBlur.toFixed(2)}px`);
    root.style.setProperty('--lg-card-blur', `${(opticalBlur * 0.64).toFixed(2)}px`);
    root.style.setProperty('--lg-blur', `${blurPx}px`);
    root.style.setProperty('--lg-blur-soft', `${Math.round(blurPx * 0.75)}px`);
    root.style.setProperty('--lg-blur-medium', `${Math.round(blurPx * 1.15)}px`);
    root.style.setProperty('--lg-blur-strong', `${Math.round(blurPx * 1.4)}px`);
    root.dataset.liquidClear = String(blurPx === 0 ? '1' : '0');
    const range = $('liquidBlurRange'),
      value = $('liquidBlurValue');
    if (range) {
      range.value = String(frost);
      range.style.setProperty('--blur-fill', `${frost}%`);
    }
    if (value) value.textContent = `${frost}%`;
    const a = $('liquidBlurFrosted'),
      b = $('liquidBlurClear');
    if (a) a.setAttribute('aria-pressed', String(blurClarity === 0));
    if (b) b.setAttribute('aria-pressed', String(blurClarity === 100));
  }
  function setBlur(value) {
    blurClarity = clampBlur(value);
    applyBlurMaterial();
    try {
      localStorage.setItem(BLUR_KEY, String(blurClarity));
    } catch {}
    window.__fxLiquidMaterialChangedV1984?.({ tint, blurClarity });
  }
  function applyMaterial() {
    root.dataset.glassRecipe = 'notification';
    root.style.setProperty('--lg-pane-alpha', (0.035 + tint * 0.00285).toFixed(3));
    root.style.setProperty('--lg-calendar-alpha', (0.04 + tint * 0.00285).toFixed(3));
    root.style.setProperty('--lg-side-alpha', (0.07 + tint * 0.0029).toFixed(3));
    root.style.setProperty('--lg-card-alpha', (0.045 + tint * 0.00275).toFixed(3));
    root.style.setProperty('--lg-float-alpha', (0.19 + tint * 0.0028).toFixed(3));
    applyBlurMaterial();
    const range = $('liquidTintRange'),
      value = $('liquidTintValue');
    if (range) {
      range.value = String(tint);
      range.style.setProperty('--tint-fill', `${tint}%`);
    }
    if (value) value.textContent = `${tint}%`;
    const a = $('liquidTintClear'),
      b = $('liquidTintTone');
    if (a) a.setAttribute('aria-pressed', String(tint === 0));
    if (b) b.setAttribute('aria-pressed', String(tint === 100));
  }
  function setTint(value) {
    tint = clampTint(value);
    applyMaterial();
    try {
      localStorage.setItem(TINT_KEY, String(tint));
    } catch {}
    window.__fxLiquidMaterialChangedV1984?.({ tint, blurClarity });
  }
  // Bootstrap and account switches use this hook to apply remote D1 values without
  // generating a second save or resetting the last-edited timestamp.
  window.__fxLiquidMaterialApplyV1984 = function (value) {
    const clean = value;
    if (!clean || !Number.isFinite(Number(clean.tint)) || !Number.isFinite(Number(clean.blurClarity))) return;
    tint = clampTint(clean.tint);
    blurClarity = clampBlur(clean.blurClarity);
    applyMaterial();
  };
  window.__fxLiquidRefreshV1927 = applyMaterial;
  try {
    const cached = localStorage.getItem('fxnav_liquid_material_profile_v1984');
    if (cached) window.__fxLiquidMaterialApplyV1984?.(JSON.parse(cached));
  } catch {}
  function openBgDb() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('indexeddb-unavailable'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(BG_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(BG_STORE)) req.result.createObjectStore(BG_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('indexeddb-open-failed'));
      req.onblocked = () => reject(new Error('indexeddb-blocked'));
    });
    return dbPromise;
  }
  async function readBgRecord() {
    const db = await openBgDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(BG_STORE, 'readonly'),
        req = tx.objectStore(BG_STORE).get(BG_RECORD);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('idb-read'));
    });
  }
  function dataUrlToBlob(dataUrl) {
    const m = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/.exec(dataUrl || '');
    if (!m) throw new Error('legacy-image-invalid');
    if (m[2]) {
      const binary = atob(m[3]),
        bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], { type: m[1] || 'image/png' });
    }
    return new Blob([decodeURIComponent(m[3])], { type: m[1] || 'image/png' });
  }
  function clearBlobUrl() {
    if (currentObjectUrl) {
      URL.revokeObjectURL(currentObjectUrl);
      currentObjectUrl = '';
    }
  }
  function applyBackgroundBlob(blob) {
    clearBlobUrl();
    if (blob && blob.size && String(blob.type || '').startsWith('image/')) {
      currentObjectUrl = URL.createObjectURL(blob);
      root.style.setProperty('--liquid-bg-image', `url("${currentObjectUrl}")`);
    } else root.style.removeProperty('--liquid-bg-image');
  }
  async function localWallpaperFallback() {
    // Only for a first visit with no confirmed cloud pointer, and only if cloud
    // state cannot be fetched. Never override a known cloud wallpaper.
    try {
      const old = await readBgRecord();
      if (old?.size && String(old.type).startsWith('image/')) {
        applyBackgroundBlob(old);
        return true;
      }
    } catch {}
    try {
      const data = localStorage.getItem(BG_KEY);
      if (data?.startsWith('data:image/')) {
        applyBackgroundBlob(dataUrlToBlob(data));
        return true;
      }
    } catch {}
    applyBackgroundBlob(null);
    return false;
  }
  const WP_API = '/api/wallpapers',
    WP_IMAGE = '/api/wallpaper-image',
    WP_MAX_BYTES = 1900000,
    WP_MAX_COUNT = 10;
  const WP_POINTER_KEY = 'fxnav_active_wallpaper_v2001';
  const bootPointer = window.__FXNAV_WALLPAPER_BOOT__ || null;
  let galleryBusy = false,
    wallpapers = [],
    activeWallpaper = bootPointer?.id || 'default',
    wallpaperVersion = bootPointer?.version || '',
    cloudOnline = false;
  let wallpaperRequestBusy = false,
    wallpaperGeneration = 0;
  function saveConfirmedPointer(id, version) {
    const clean = { id: String(id || 'default'), version: String(version || '1') };
    try {
      localStorage.setItem(WP_POINTER_KEY, JSON.stringify(clean));
    } catch {}
    window.__FXNAV_WALLPAPER_BOOT__ = clean;
  }
  const gallery = () => $('fxWallpaperOverlay');
  function wallpaperUrl(id, version) {
    return id === 'default' ? '' : `${WP_IMAGE}?id=${encodeURIComponent(id)}&v=${encodeURIComponent(version || '1')}`;
  }
  function readableSize(bytes) {
    return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${Math.round(bytes / 1024)} KB`;
  }
  function galleryStatus(message, kind = '') {
    const el = $('fxWallpaperState');
    if (el) {
      el.textContent = message;
      el.dataset.kind = kind;
    }
  }
  function galleryHint(message) {
    const el = $('fxWallpaperHint');
    if (el) el.textContent = message;
  }
  async function wpRequest(url, options = {}) {
    const method = String(options.method || 'GET').toUpperCase();
    const timeoutMs =
      Number(options.timeoutMs) ||
      (method === 'POST' && url.includes('action=upload') ? 60000 : method === 'DELETE' ? 25000 : 18000);
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), timeoutMs);
    const requestOptions = { credentials: 'same-origin', cache: 'no-store', ...options, signal: controller.signal };
    delete requestOptions.timeoutMs;
    try {
      const response = await fetch(url, requestOptions);
      let data = null;
      try {
        data = await response.json();
      } catch {}
      if (!response.ok || !data?.ok) {
        const error = new Error(data?.error || `请求失败（${response.status}）`);
        error.status = response.status;
        throw error;
      }
      return data;
    } catch (err) {
      if (controller.signal.aborted || err?.name === 'AbortError') {
        const e = new Error(`壁纸云端请求超时（${Math.round(timeoutMs / 1000)} 秒）。本机现有壁纸不会被删除。`);
        e.status = 408;
        throw e;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  function showWallpaperUrl(url) {
    clearBlobUrl();
    root.style.setProperty('--liquid-bg-image', `url("${url}")`);
  }
  async function preloadWallpaper(url) {
    return new Promise((resolve) => {
      const img = new Image();
      let ended = false,
        timer = 0;
      const done = () => {
        if (!ended) {
          ended = true;
          clearTimeout(timer);
          img.onload = null;
          img.onerror = null;
          resolve(!!(img.naturalWidth && img.naturalHeight));
        }
      };
      timer = setTimeout(done, 15000);
      img.onload = done;
      img.onerror = done;
      img.src = url;
      if (img.complete) done();
    });
  }
  async function applyCloudWallpaper(id, version, expectedGeneration = wallpaperGeneration) {
    id = String(id || 'default');
    version = String(version || '1');
    if (expectedGeneration !== wallpaperGeneration) return false;
    // A wallpaper's UUID identifies immutable bytes. A new D1 revision for the
    // same UUID must not repaint the image or make the page flicker.
    if (id === activeWallpaper && (bootPointer || wallpaperVersion)) {
      wallpaperVersion = version;
      saveConfirmedPointer(id, version);
      window.__FXNAV_WALLPAPER_NOTIFY__?.();
      return true;
    }
    const url = wallpaperUrl(id, version);
    // Decode before switching: never reveal the default, a stale legacy image,
    // or an unvalidated new file as an intermediate visual frame.
    if (id !== 'default' && !(await preloadWallpaper(url))) return false;
    if (expectedGeneration !== wallpaperGeneration) return false;
    if (id === 'default') applyBackgroundBlob(null);
    else showWallpaperUrl(url);
    activeWallpaper = id;
    wallpaperVersion = version;
    saveConfirmedPointer(id, version);
    window.__FXNAV_WALLPAPER_NOTIFY__?.();
    return true;
  }
  async function applySavedBackground() {
    // A previously confirmed pointer is restored synchronously in the head.
    // Do NOT replay the obsolete IndexedDB wallpaper before contacting D1.
    if (bootPointer) window.__FXNAV_WALLPAPER_NOTIFY__?.();
    await pollCloudWallpaper(true);
  }
  // Only one D1 selection request may be in flight. Selecting/deleting an image
  // increments an epoch so a delayed poll cannot overwrite the user's choice.
  let wallpaperFailures = 0,
    wallpaperNextRetryAt = 0;
  async function pollCloudWallpaper(startup = false) {
    if (root.dataset.theme !== 'liquid' && (!gallery() || gallery().hidden)) return false;
    if (wallpaperRequestBusy || galleryBusy || (!startup && (!navigator.onLine || document.visibilityState === 'hidden')))
      return false;
    if (!startup && Date.now() < wallpaperNextRetryAt) return false;
    wallpaperRequestBusy = true;
    const epoch = wallpaperGeneration;
    let applied = false;
    try {
      const remote = await wpRequest(`${WP_API}?mode=active`, { timeoutMs: startup ? 6500 : 10000 });
      cloudOnline = true;
      wallpaperFailures = 0;
      wallpaperNextRetryAt = 0;
      if (epoch !== wallpaperGeneration) return false;
      const id = remote.active || 'default',
        version = remote.version || '1';
      applied = await applyCloudWallpaper(id, version, epoch);
      if (applied && gallery() && !gallery().hidden && !galleryBusy) await refreshGallery();
      return applied;
    } catch {
      cloudOnline = false;
      wallpaperFailures = Math.min(5, wallpaperFailures + 1);
      wallpaperNextRetryAt = Date.now() + Math.min(60000, 5000 * Math.pow(2, wallpaperFailures - 1));
      return false;
    } finally {
      wallpaperRequestBusy = false;
      if (startup && !bootPointer && root.classList.contains('liquid-wallpaper-pending')) {
        // No prior confirmed selection (new browser). Only use a legacy local
        // fallback after a failed remote read, never before a successful one.
        if (!applied) await localWallpaperFallback();
        window.__FXNAV_WALLPAPER_NOTIFY__?.();
      }
    }
  }
  function wpTile(id, title, details, url, isDefault) {
    const selected = id === activeWallpaper;
    const item = document.createElement('article');
    item.className = 'fx-wp-card';
    item.dataset.selected = String(selected);
    item.dataset.default = String(isDefault);
    const image = document.createElement('img');
    image.alt = title;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.src = url;
    const frame = document.createElement('div');
    frame.className = 'fx-wp-image';
    frame.append(image);
    const kind = document.createElement('span');
    kind.className = 'fx-wp-kind';
    kind.textContent = isDefault ? '默认壁纸' : '云端原图';
    frame.append(kind);
    if (selected) {
      const state = document.createElement('span');
      state.className = 'fx-wp-selected-tag';
      state.textContent = '✓ 正在使用';
      frame.append(state);
    }
    const name = document.createElement('b');
    name.textContent = title;
    name.title = title;
    const meta = document.createElement('small');
    meta.textContent = details;
    const info = document.createElement('div');
    info.className = 'fx-wp-card-info';
    info.append(name, meta);
    const actions = document.createElement('div');
    actions.className = 'fx-wp-card-actions';
    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'fx-wp-apply';
    use.textContent = selected ? '✓ 已应用' : '设为壁纸';
    use.disabled = selected || galleryBusy || !cloudOnline;
    use.addEventListener('click', () => void selectWallpaper(id));
    actions.append(use);
    if (!isDefault) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'fx-wp-delete';
      del.textContent = '删除';
      del.disabled = galleryBusy || !cloudOnline;
      del.setAttribute('aria-label', `删除壁纸：${title}`);
      del.addEventListener('click', () => void deleteWallpaper(id, title));
      actions.append(del);
    }
    item.append(frame, info, actions);
    return item;
  }
  function drawGallery() {
    const grid = $('fxWallpaperGrid');
    if (!grid) return;
    grid.replaceChildren();
    for (const item of wallpapers)
      grid.append(
        wpTile(
          item.id,
          item.name || '自定义壁纸',
          `${readableSize(item.size)} · 原图`,
          wallpaperUrl(item.id, item.version),
          false
        )
      );
    const count = wallpapers.length;
    $('fxWallpaperCount').textContent = `${count} / ${WP_MAX_COUNT} 张`;
    const meter = $('fxWallpaperMeter');
    if (meter) meter.style.width = `${(count / WP_MAX_COUNT) * 100}%`;
    const add = $('fxWallpaperAdd');
    if (add) {
      add.disabled = galleryBusy || !cloudOnline || count >= WP_MAX_COUNT;
      add.title = count >= WP_MAX_COUNT ? '壁纸库已满，请删除自定义壁纸后再上传' : '';
    }
    if (count >= WP_MAX_COUNT) galleryHint('壁纸库已满（10/10）。先删除一张自定义壁纸，才能继续上传。');
    else galleryHint('原图不压缩、不转格式。单张不超过 1.9 MB；切换后其他设备刷新即可同步。');
    $('fxWallpaperDefault').disabled = galleryBusy || !cloudOnline || activeWallpaper === 'default';
  }
  async function refreshGallery() {
    try {
      const data = await wpRequest(`${WP_API}?mode=list`);
      cloudOnline = true;
      wallpapers = Array.isArray(data.items) ? data.items : [];
      // Gallery refresh never changes the selection variables without changing
      // the actual image. Otherwise its selected badge could disagree with CSS.
      if (!galleryBusy && (data.active !== activeWallpaper || String(data.version || '1') !== wallpaperVersion)) {
        await applyCloudWallpaper(data.active || 'default', data.version || '1');
      }
      galleryStatus('D1 已连接', 'ok');
    } catch (err) {
      wallpapers = [];
      galleryStatus(err.status === 401 ? '需要管理员登录' : '未连接独立 D1 壁纸数据库', 'error');
      galleryHint(
        err.status === 401
          ? '请先登录管理后台，才能上传或管理壁纸。'
          : '请按部署说明添加 WALLPAPER_DB 绑定。现有本地壁纸未被删除。'
      );
      cloudOnline = false;
    }
    drawGallery();
  }
  async function openGallery() {
    if (root.dataset.theme !== 'liquid') return;
    const el = gallery();
    if (!el) return;
    closePanel();
    el.hidden = false;
    document.body.classList.add('fx-wp-open');
    $('fxWallpaperClose')?.focus();
    await refreshGallery();
  }
  function closeGallery() {
    if (deleteDecision) {
      finishDeleteConfirmation(false);
      return;
    }
    const el = gallery();
    if (el) el.hidden = true;
    document.body.classList.remove('fx-wp-open');
  }
  async function selectWallpaper(id) {
    if (galleryBusy) return;
    galleryBusy = true;
    const epoch = ++wallpaperGeneration;
    drawGallery();
    galleryStatus('正在同步…');
    try {
      const result = await wpRequest(`${WP_API}?action=select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const applied = await applyCloudWallpaper(id, result.version || '', epoch);
      if (!applied) throw new Error('图片加载失败，请刷新后重试');
      galleryStatus('已同步', 'ok');
      toastSafe(id === 'default' ? '已关闭壁纸，纯色背景设置已同步' : '壁纸已云端保存；其他设备刷新后同步');
    } catch (err) {
      galleryStatus(err.message, 'error');
      toastSafe(err.message);
    } finally {
      galleryBusy = false;
      await refreshGallery();
    }
  }
  let deleteDecision = null,
    deleteReturnFocus = null;
  function finishDeleteConfirmation(accepted) {
    const layer = $('fxWallpaperConfirmLayer');
    if (layer) layer.hidden = true;
    const resolve = deleteDecision;
    deleteDecision = null;
    if (resolve) resolve(!!accepted);
    if (deleteReturnFocus?.isConnected) deleteReturnFocus.focus({ preventScroll: true });
    deleteReturnFocus = null;
  }
  function askDeleteConfirmation(id, title) {
    if (galleryBusy || deleteDecision) return Promise.resolve(false);
    const layer = $('fxWallpaperConfirmLayer');
    if (!layer) return Promise.resolve(false);
    deleteReturnFocus = document.activeElement;
    $('fxWallpaperConfirmName').textContent = title;
    const target = wallpapers.find((item) => String(item.id) === String(id));
    const img = $('fxWallpaperConfirmPreview');
    if (img) img.src = wallpaperUrl(id, target?.version);
    layer.hidden = false;
    $('fxWallpaperCancelDelete')?.focus({ preventScroll: true });
    return new Promise((resolve) => {
      deleteDecision = resolve;
    });
  }
  async function deleteWallpaper(id, title) {
    if (galleryBusy || !(await askDeleteConfirmation(id, title))) return;
    if (galleryBusy) return;
    galleryBusy = true;
    const epoch = ++wallpaperGeneration;
    drawGallery();
    galleryStatus('正在删除…');
    try {
      const response = await wpRequest(`${WP_API}?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      await applyCloudWallpaper(response.active || 'default', response.version || '', epoch);
      toastSafe('壁纸已删除');
    } catch (err) {
      galleryStatus(err.message, 'error');
      toastSafe(err.message);
    } finally {
      galleryBusy = false;
      await refreshGallery();
    }
  }
  async function resetBackground() {
    if (!cloudOnline) {
      await openGallery();
      return;
    }
    await selectWallpaper('default');
  }
  // V19.68: verify the ORIGINAL image can decode on this browser before upload.
  // No canvas export or compression: the exact source File is sent to D1.
  async function validateWallpaperDecodeV1968(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      if (typeof img.decode === 'function') await img.decode();
      else
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = () => reject(new Error('图片解码失败'));
          if (img.complete) img.naturalWidth ? resolve() : reject(new Error('图片解码失败'));
        });
      if (!img.naturalWidth || !img.naturalHeight) throw new Error('图片没有有效的宽高');
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  async function handleUpload(file) {
    if (!file || galleryBusy) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      galleryStatus('只支持 PNG、JPG、WebP 原图', 'error');
      return;
    }
    if (file.size > WP_MAX_BYTES) {
      galleryStatus(`文件 ${readableSize(file.size)} 超出 1.9 MB 限制；不压缩原图，请换一张较小的图片`, 'error');
      return;
    }
    if (!file.size) {
      galleryStatus('不能上传空文件', 'error');
      return;
    }
    if (wallpapers.length >= WP_MAX_COUNT) {
      galleryStatus('已满 10 张，请先删除一张自定义壁纸再上传', 'error');
      return;
    }
    galleryBusy = true;
    drawGallery();
    galleryStatus('正在上传原始文件…');
    try {
      await validateWallpaperDecodeV1968(file);
      const data = await wpRequest(`${WP_API}?action=upload`, {
        method: 'POST',
        headers: { 'Content-Type': file.type, 'X-Wallpaper-Name': encodeURIComponent(file.name || '自定义壁纸') },
        body: file,
      });
      galleryStatus('原图已存储', 'ok');
      galleryBusy = false;
      await refreshGallery();
      if (data.id) await selectWallpaper(data.id); // newly uploaded image becomes current across devices
      toastSafe('原图上传成功，无压缩；已加入壁纸库');
    } catch (err) {
      galleryStatus(err.status === 409 ? '已满 10 张，请删除后上传' : err.message, 'error');
      toastSafe(err.message);
    } finally {
      galleryBusy = false;
      await refreshGallery();
    }
  }
  let lastPanelAnchor = null;
  function placePanel() {
    const p = panel();
    if (!p || p.hidden) return;
    const r = lastPanelAnchor?.getBoundingClientRect?.();
    const gap = 12,
      w = p.offsetWidth || 318,
      h = p.offsetHeight || 380;
    // The popover scrolls within the viewport; never shrink the UI controls or labels.
    p.style.transform = '';
    const preferredRight = r ? r.right : window.innerWidth - gap;
    const left = Math.max(gap, Math.min(window.innerWidth - w - gap, preferredRight - w));
    const preferredTop = r ? r.bottom + 9 : gap;
    const top = Math.max(gap, Math.min(window.innerHeight - h - gap, preferredTop));
    p.style.left = `${left}px`;
    p.style.top = `${top}px`;
  }
  function openPanel(anchor) {
    const p = panel();
    if (!p) return;
    lastPanelAnchor = anchor || null;
    p.hidden = false;
    requestAnimationFrame(placePanel);
  }
  function closePanel() {
    const p = panel();
    if (p) {
      p.hidden = true;
      p.style.transform = '';
    }
    lastPanelAnchor = null;
  }
  function togglePanel(anchor) {
    const p = panel();
    if (!p) return;
    p.hidden ? openPanel(anchor) : closePanel();
  }
  function bindTrigger(el) {
    if (!el || el.dataset.liquidGlassBound) return;
    el.dataset.liquidGlassBound = '1';
    el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      togglePanel(el);
    });
  }

  const WALLPAPER_FIT_KEY = 'fxnav_liquid_wallpaper_fit_v1950';
  function applyWallpaperFit(value, save) {
    const fit = value === 'cover' ? 'cover' : 'contain';
    root.dataset.fxWallpaperFit = fit;
    document.querySelectorAll('[data-fx-wallpaper-fit]').forEach((button) => {
      const active = button.getAttribute('data-fx-wallpaper-fit') === fit;
      button.setAttribute('aria-pressed', String(active));
    });
    if (save) {
      try {
        localStorage.setItem(WALLPAPER_FIT_KEY, fit);
      } catch {}
    }
  }
  function init() {
    let chosenFit = 'contain';
    try {
      chosenFit = localStorage.getItem(WALLPAPER_FIT_KEY) || 'contain';
    } catch {}
    applyWallpaperFit(chosenFit, false);
    document.querySelectorAll('.fx-wallpaper-fit [data-fx-wallpaper-fit]').forEach((button) => {
      button.addEventListener('click', () => applyWallpaperFit(button.dataset.fxWallpaperFit, true));
    });
    /* Keep original background bytes: packaged 1920×1080 PNG stays untouched; custom files use IndexedDB. */
    try {
      localStorage.removeItem('fxnav_liquid_background_v1912');
    } catch {}
    if (root.dataset.theme === 'liquid') void applySavedBackground();
    window.addEventListener('focus', () => void pollCloudWallpaper(), { passive: true });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'visible') void pollCloudWallpaper();
      },
      { passive: true }
    );
    window.addEventListener('online', () => void pollCloudWallpaper(), { passive: true });
    setInterval(() => {
      if (root.dataset.theme === 'liquid' || (gallery() && !gallery().hidden)) void pollCloudWallpaper();
    }, 30000);
    let lastWallpaperTheme = root.dataset.theme;
    new MutationObserver(() => {
      const next = root.dataset.theme;
      if (next !== lastWallpaperTheme) {
        lastWallpaperTheme = next;
        if (next === 'liquid') void applySavedBackground();
      }
    }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    if (root.dataset.theme !== 'liquid') window.__FXNAV_WALLPAPER_NOTIFY__?.();
    applyMaterial();
    bindTrigger($('liquidBgBtn'));
    bindTrigger($('compactLiquidBgBtn'));
    $('liquidGlassClose')?.addEventListener('click', closePanel);
    window.addEventListener(
      'resize',
      () => {
        if (!panel()?.hidden) requestAnimationFrame(placePanel);
      },
      { passive: true }
    );
    $('liquidTintRange')?.addEventListener('input', (e) => setTint(e.target.value));
    $('liquidTintClear')?.addEventListener('click', () => setTint(0));
    $('liquidTintTone')?.addEventListener('click', () => setTint(100));
    $('liquidBlurRange')?.addEventListener('input', (e) => setBlur(100 - clampBlur(e.target.value)));
    $('liquidBlurFrosted')?.addEventListener('click', () => setBlur(0));
    $('liquidBlurClear')?.addEventListener('click', () => setBlur(100));
    $('liquidGlassUpload')?.addEventListener('click', () => void openGallery());
    $('fxWallpaperClose')?.addEventListener('click', closeGallery);
    $('fxWallpaperAdd')?.addEventListener('click', () => bgInput()?.click());
    $('fxWallpaperDefault')?.addEventListener('click', () => void resetBackground());
    $('fxWallpaperCancelDelete')?.addEventListener('click', () => finishDeleteConfirmation(false));
    $('fxWallpaperConfirmDelete')?.addEventListener('click', () => finishDeleteConfirmation(true));
    $('fxWallpaperConfirmLayer')?.addEventListener('click', (e) => {
      if (e.target === $('fxWallpaperConfirmLayer')) finishDeleteConfirmation(false);
    });
    gallery()?.addEventListener('click', (e) => {
      if (e.target === gallery()) closeGallery();
    });
    document.addEventListener('keydown', (e) => {
      if (gallery()?.hidden) return;
      if (deleteDecision) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finishDeleteConfirmation(false);
          return;
        }
        if (e.key === 'Tab') {
          const first = $('fxWallpaperCancelDelete'),
            last = $('fxWallpaperConfirmDelete');
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }
      if (e.key === 'Escape') closeGallery();
    });
    const input = bgInput();
    if (input && !input.dataset.v1927Bound) {
      input.dataset.v1927Bound = '1';
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (file) await handleUpload(file);
        input.value = '';
      });
    }
    document.addEventListener(
      'pointerdown',
      (e) => {
        const p = panel();
        if (!p || p.hidden) return;
        if (p.contains(e.target) || e.target.closest?.('#liquidBgBtn,#compactLiquidBgBtn')) return;
        closePanel();
      },
      { passive: true }
    );
    const themeObs = new MutationObserver(() => {
      if (root.dataset.theme !== 'liquid') {
        closePanel();
        closeGallery();
      }
    });
    themeObs.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
(() => {
  'use strict';
  // A large number of per-card backdrop layers is especially expensive on old
  // CPUs/iPads. Only near-screen cards receive the blur; all cards use the same
  // tint variables so the slider never affects just the search box.
  const init = () => {
    const area = document.getElementById('content');
    if (!area) return;
    const cards = new Set();
    let scheduled = false;
    const masked = () => document.documentElement.classList.contains('fx-card-frost-canvas-v2026');
    const suspendNear = () => masked() || document.documentElement.dataset.theme !== 'liquid';
    let suspended = suspendNear();
    const io =
      'IntersectionObserver' in window
        ? new IntersectionObserver(
            (items) => {
              if (suspended) return;
              for (const item of items)
                if (cards.has(item.target) && area.contains(item.target))
                  item.target.classList.toggle('fx-lg-near', item.isIntersecting);
            },
            { root: null, rootMargin: '240px 0px 240px 0px', threshold: 0 }
          )
        : null;
    const scan = () => {
      scheduled = false;
      // IntersectionObserver holds observed nodes even after render() replaces them.
      // Release detached cards; retain exactly the original near-viewport blur policy.
      for (const el of cards)
        if (!area.contains(el)) {
          io?.unobserve(el);
          cards.delete(el);
        }
      for (const el of area.querySelectorAll('.card.glass')) {
        if (cards.has(el)) continue;
        cards.add(el);
        if (io) {
          if (!suspended) io.observe(el);
        } else el.classList.add('fx-lg-near');
      }
    };
    const queue = () => {
      if (!scheduled) {
        scheduled = true;
        requestAnimationFrame(scan);
      }
    };
    new MutationObserver((records) => {
      let cardTreeChanged = false;
      const containsCard = (node) =>
        node.nodeType === 1 && (node.matches('.card.glass') || !!node.querySelector('.card.glass'));
      for (const record of records) {
        // Icon loading and text updates inside a card do not change the card set.
        for (const node of record.addedNodes)
          if (containsCard(node) && (!node.matches?.('.card.glass') || !cards.has(node))) cardTreeChanged = true;
        for (const node of record.removedNodes) {
          if (containsCard(node) && !area.contains(node)) cardTreeChanged = true;
          if (node.nodeType !== 1 || node.isConnected) continue;
          if (typeof __iconUpgradeObserver !== 'undefined' && __iconUpgradeObserver) {
            if (node.__startIconUpgrade) __iconUpgradeObserver.unobserve(node);
            for (const el of node.querySelectorAll('.site-icon'))
              if (el.__startIconUpgrade) __iconUpgradeObserver.unobserve(el);
          }
        }
      }
      if (cardTreeChanged) queue();
    }).observe(area, { childList: true, subtree: true });
    new MutationObserver(() => {
      const next = suspendNear();
      if (next === suspended) return;
      suspended = next;
      if (suspended) io?.disconnect();
      else if (io) for (const el of cards) if (area.contains(el)) io.observe(el);
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    scan();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
(() => {
  let loading = false,
    ready = false;
  function loadManagerAssets() {
    if (loading || ready) return;
    loading = true;
    const loadScript = () => {
      if (document.querySelector('script[data-fxnav-manager-runtime="v1998"]')) {
        ready = true;
        return;
      }
      const script = document.createElement('script');
      script.src = '/assets/runtime/manager-ui-v1998.js?v=2241c1';
      script.async = true;
      script.dataset.fxnavManagerRuntime = 'v1998';
      script.onload = () => {
        ready = true;
        loading = false;
      };
      script.onerror = () => {
        script.remove();
        loading = false;
      };
      document.head.append(script);
    };
    if (document.querySelector('link[data-fxnav-manager-style="v1998"]')) {
      loadScript();
      return;
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/assets/runtime/manager-ui-v1998.css?v=2149-theme-sync';
    link.dataset.fxnavManagerStyle = 'v1998';
    link.onload = loadScript;
    link.onerror = () => {
      link.remove();
      loading = false;
    };
    document.head.append(link);
  }
  window.__fxnavLoadManagerAssetsV2000 = loadManagerAssets;
  const drawer = document.getElementById('drawer');
  if (drawer) {
    const observer = new MutationObserver(() => {
      if (drawer.classList.contains('show')) loadManagerAssets();
    });
    observer.observe(drawer, { attributes: true, attributeFilter: ['class'] });
    if (drawer.classList.contains('show')) loadManagerAssets();
  }
  document.addEventListener(
    'click',
    (event) => {
      if (event.target?.closest?.('#manageBtn,#compactManageBtn')) loadManagerAssets();
    },
    true
  );
})();
(() => {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const register = () => navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {});
  const schedule = () => setTimeout(register, 1200);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule, { once: true });
  else schedule();
})();
(() => {
  'use strict';
  // V21.66: cache the exact V20.27 blur texture. The document-space
  // compositor clip scrolls with the cards; no per-scroll canvas redraw.
  const root = document.documentElement;
  const area = document.getElementById('content');
  if (!area || !document.createElement('canvas').getContext || !CSS.supports('clip-path', 'path("M0 0 L1 1 Z")')) return;
  const canvas = document.createElement('canvas');
  canvas.id = 'fx-card-frost-plane-v2026';
  canvas.setAttribute('aria-hidden', 'true');
  const app = document.querySelector('body>.app');
  const mask = document.createElement('div');
  mask.id = 'fx-frost-document-mask';
  mask.setAttribute('aria-hidden', 'true');
  mask.append(canvas);
  document.body.insertBefore(mask, app || document.body.firstChild);
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;
  const finePointer = window.matchMedia('(hover:hover) and (pointer:fine)');
  const desktop = () => window.innerWidth > 1100 && finePointer.matches;
  const enabled = () =>
    root.dataset.theme === 'liquid' &&
    !root.classList.contains('fx-glass-fallback') &&
    desktop() &&
    !root.classList.contains('theme-booting') &&
    !root.classList.contains('liquid-wallpaper-pending') &&
    !matchMedia('(prefers-reduced-transparency:reduce)').matches;
  let source = '',
    image = null,
    blurred = null,
    ready = false,
    loadVersion = 0;
  let width = 0,
    height = 0,
    usedBlur = -1,
    redrawPending = false,
    rebuildPending = false;
  // Geometry changes only on layout, drag structure or hover transitions.
  let sectionDirty = true,
    hoverUntil = 0;

  const getSource = () => {
    const plane = document.querySelector('body>.fx-responsive-wallpaper');
    const bodyImage = getComputedStyle(document.body).backgroundImage;
    const value =
      bodyImage === 'none' && root.classList.contains('fx-card-frost-canvas-v2026') && plane
        ? getComputedStyle(plane).backgroundImage
        : bodyImage;
    if (!value || value === 'none' || !value.startsWith('url(')) return '';
    let url = value.slice(4, -1).trim();
    if ((url[0] === '"' && url[url.length - 1] === '"') || (url[0] === "'" && url[url.length - 1] === "'"))
      url = url.slice(1, -1);
    return url;
  };
  const blurValue = () => {
    if (root.dataset.liquidClear === '1') return 0;
    const value = parseFloat(getComputedStyle(root).getPropertyValue('--lg-card-blur'));
    return Number.isFinite(value) ? Math.max(0, Math.min(value, 30)) : 3;
  };
  function markGeometry() {
    sectionDirty = true;
  }
  function disable() {
    if (!ready && !root.classList.contains('fx-card-frost-canvas-v2026') && !canvas.width) return;
    sidebarGeneration++;
    root.classList.remove('fx-sidebar-cache-v2166');
    if (sidebarBitmap) URL.revokeObjectURL(sidebarBitmap);
    sidebarBitmap = '';
    const side = document.getElementById('sidebar');
    for (const key of ['--fx-sidebar-frost-v2166', '--fx-sidebar-size-v2166', '--fx-sidebar-pos-v2166'])
      side?.style.removeProperty(key);
    ready = false;
    root.classList.remove('fx-card-frost-canvas-v2026');
    hoverUntil = 0;
    markGeometry();
    if (canvas.width && canvas.height) ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.style.display = 'none';
    mask.style.maskImage = 'none';
    mask.style.clipPath = '';
    mask.style.height = '0';
    lastPath = '';
    slots = [];
    movingCards.clear();
    canvas.width = 0;
    canvas.height = 0;
    blurred = null;
  }
  // Static document-coordinate mask; browser scrolls it with the page.
  // The fixed blurred texture is painted only when wallpaper/size/blur changes.
  let slots = [],
    lastPath = '',
    movingCards = new Set();
  function rectPath(x, y, w, h) {
    const n = (v) => Math.round(v * 100) / 100;
    x = n(x);
    y = n(y);
    w = n(w);
    h = n(h);
    const r = Math.min(18, w / 2, h / 2),
      R = x + w,
      B = y + h;
    return `M${x + r} ${y}H${R - r}A${r} ${r} 0 0 1 ${R} ${y + r}V${B - r}A${r} ${r} 0 0 1 ${R - r} ${B}H${x + r}A${r} ${r} 0 0 1 ${x} ${B - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
  }
  // Document-space vector clip: no per-scroll canvas refresh and no full-page raster mask.
  let sidebarBitmap = '',
    sidebarGeneration = 0;
  function writeMask(path) {
    if (path !== lastPath) {
      mask.style.clipPath = `path('${path || 'M0 0Z'}')`;
      lastPath = path;
    }
  }
  function draw() {
    redrawPending = false;
    if (!enabled() || !ready || !blurred) {
      if (ready) disable();
      return;
    }
    if (innerWidth !== width || innerHeight !== height) {
      scheduleRebuild();
      return;
    }
    const fresh = !root.classList.contains('fx-card-frost-canvas-v2026');
    if (fresh) {
      root.classList.add('fx-card-frost-canvas-v2026');
      canvas.style.display = 'block';
      sectionDirty = true;
    }
    const origin = mask.getBoundingClientRect();
    if (sectionDirty) {
      const sorting = document.body.classList.contains('sort-drag-active');
      slots = Array.from(area.querySelectorAll(sorting ? '.card.glass,.sort-placeholder' : '.card.glass'), (card) => {
        const r = card.getBoundingClientRect();
        let dx = 0,
          dy = 0;
        try {
          const t = getComputedStyle(card).transform;
          if (t !== 'none') {
            const m = new DOMMatrixReadOnly(t);
            dx = m.m41;
            dy = m.m42;
          }
        } catch {}
        return {
          card,
          p: r.width && r.height ? rectPath(r.left - origin.left - dx, r.top - origin.top - dy, r.width, r.height) : '',
        };
      });
      sectionDirty = false;
      movingCards = new Set([...movingCards].filter((c) => area.contains(c)));
    }
    const motion = !liquidScrollActive2168() && !document.body.classList.contains('sort-mode');
    writeMask(
      slots
        .map((s) => {
          if (!motion || !movingCards.has(s.card)) return s.p;
          const r = s.card.getBoundingClientRect();
          return rectPath(r.left - origin.left, r.top - origin.top, r.width, r.height);
        })
        .join(' ')
    );
    if (motion && performance.now() < hoverUntil) scheduleDraw();
    else {
      hoverUntil = 0;
      for (const c of movingCards) if (!motion || !c.classList.contains('fx-card-hover')) movingCards.delete(c);
    }
  }
  function scheduleDraw() {
    if (!ready || !enabled() || document.hidden) return;
    if (
      !sectionDirty &&
      !movingCards.size &&
      !hoverUntil &&
      lastPath &&
      root.classList.contains('fx-card-frost-canvas-v2026')
    )
      return;
    if (!redrawPending) {
      redrawPending = true;
      requestAnimationFrame(draw);
    }
  }
  function blurWallpaper() {
    root.classList.remove('fx-sidebar-cache-v2166');
    sidebarGeneration++;
    if (!enabled() || !image || !image.complete || !image.naturalWidth) {
      disable();
      return;
    }
    const vw = window.innerWidth,
      vh = window.innerHeight,
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
    if (vw < 1 || vh < 1) return;
    width = vw;
    height = vh;
    const scratch = document.createElement('canvas');
    scratch.width = Math.ceil(vw * dpr);
    scratch.height = Math.ceil(vh * dpr);
    const sc = scratch.getContext('2d', { alpha: false });
    if (!sc) {
      disable();
      return;
    }
    sc.setTransform(dpr, 0, 0, dpr, 0, 0);
    const scale = Math.max(vw / image.naturalWidth, vh / image.naturalHeight);
    const iw = image.naturalWidth * scale,
      ih = image.naturalHeight * scale;
    const radius = blurValue();
    sc.filter = radius > 0 ? `blur(${radius}px)` : 'none';
    sc.drawImage(image, (vw - iw) / 2, (vh - ih) / 2, iw, ih);
    sc.filter = 'none';
    blurred = scratch;
    usedBlur = radius;
    canvas.width = scratch.width;
    canvas.height = scratch.height;
    canvas.style.width = vw + 'px';
    canvas.style.height = vh + 'px';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(scratch, 0, 0);
    ready = true;
    markGeometry();
    scheduleDraw();
    const token = ++sidebarGeneration;
    const side = document.getElementById('sidebar');
    if (side) {
      scratch.toBlob((blob) => {
        if (!blob || token !== sidebarGeneration || !enabled()) return;
        const url = URL.createObjectURL(blob);
        const pre = new Image();
        pre.onload = () => {
          if (token !== sidebarGeneration || !enabled()) {
            URL.revokeObjectURL(url);
            return;
          }
          const old = sidebarBitmap;
          sidebarBitmap = url;
          const r = side.getBoundingClientRect();
          const cs = getComputedStyle(side);
          const x = r.left + (parseFloat(cs.borderLeftWidth) || 0),
            y = r.top + (parseFloat(cs.borderTopWidth) || 0);
          side.style.setProperty('--fx-sidebar-frost-v2166', `url("${url}")`);
          side.style.setProperty('--fx-sidebar-size-v2166', `${vw}px ${vh}px`);
          side.style.setProperty('--fx-sidebar-pos-v2166', `${-x}px ${-y}px`);
          root.classList.add('fx-sidebar-cache-v2166');
          if (old) URL.revokeObjectURL(old);
        };
        pre.onerror = () => URL.revokeObjectURL(url);
        pre.src = url;
      }, 'image/png');
    }
  }
  function scheduleRebuild() {
    if (rebuildPending) return;
    rebuildPending = true;
    requestAnimationFrame(() => {
      rebuildPending = false;
      sync();
    });
  }
  function sync() {
    if (!enabled()) {
      disable();
      return;
    }
    const url = getSource();
    if (!url) {
      disable();
      source = '';
      image = null;
      return;
    }
    if (url !== source) {
      sidebarGeneration++;
      root.classList.remove('fx-sidebar-cache-v2166');
      source = url;
      image = null;
      blurred = null;
      ready = false;
      root.classList.remove('fx-card-frost-canvas-v2026');
      const token = ++loadVersion;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (token !== loadVersion) return;
        image = img;
        blurWallpaper();
      };
      img.onerror = () => {
        if (token !== loadVersion) return;
        disable();
      };
      img.src = url;
      return;
    }
    if (!image) return;
    const radius = blurValue();
    if (
      !ready ||
      !blurred ||
      Math.abs(radius - usedBlur) > 0.05 ||
      window.innerWidth !== width ||
      window.innerHeight !== height
    )
      blurWallpaper();
    else scheduleDraw();
  }
  finePointer.addEventListener?.('change', scheduleRebuild);
  document.addEventListener('fxnav-sort-grid-changed', () => {
    markGeometry();
    scheduleDraw();
  });
  // No scroll-driven paint or geometry work in the frost engine.
  window.addEventListener(
    'resize',
    () => {
      markGeometry();
      scheduleRebuild();
    },
    { passive: true }
  );
  window.addEventListener(
    'load',
    () => {
      markGeometry();
      scheduleDraw();
    },
    { once: true, passive: true }
  );
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) scheduleRebuild();
  });
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => {
      markGeometry();
      scheduleDraw();
    });
    observer.observe(area);
    const home = document.querySelector('.home-layout');
    if (home) observer.observe(home);
  }
  document.fonts?.ready
    ?.then(() => {
      markGeometry();
      scheduleDraw();
    })
    .catch(() => {});
  area.addEventListener('animationend', () => {
    markGeometry();
    scheduleDraw();
  });
  let bodyMode =
    document.body.classList.contains('density-compact') +
    '|' +
    document.body.classList.contains('sort-mode') +
    '|' +
    document.body.classList.contains('sort-drag-active');
  new MutationObserver(() => {
    const next =
      document.body.classList.contains('density-compact') +
      '|' +
      document.body.classList.contains('sort-mode') +
      '|' +
      document.body.classList.contains('sort-drag-active');
    if (next !== bodyMode) {
      bodyMode = next;
      markGeometry();
      scheduleDraw();
    }
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  // Only transitions between cards animate the one displaced rectangle.
  function followHover() {
    if (!enabled() || !ready || liquidScrollActive2168() || document.body.classList.contains('sort-mode')) return;
    hoverUntil = performance.now() + 240;
    scheduleDraw();
  }
  area.addEventListener('fxnav-card-hover', (e) => {
    if (!enabled() || !ready || liquidScrollActive2168()) return;
    const { previous, card } = e.detail || {};
    if (previous && area.contains(previous)) movingCards.add(previous);
    if (card && area.contains(card)) movingCards.add(card);
    followHover();
  });
  let lastMode =
    root.dataset.theme +
    '|' +
    root.classList.contains('fx-glass-fallback') +
    '|' +
    root.classList.contains('liquid-wallpaper-pending') +
    '|' +
    root.classList.contains('theme-booting') +
    '|' +
    root.dataset.liquidClear;
  const opticalKey = () => ['--liquid-bg-image', '--lg-card-blur'].map((k) => root.style.getPropertyValue(k)).join('|');
  let lastOptical = opticalKey(),
    lastScroll = liquidScrollActive2168();
  const onFrostState2168 = () => {
    const scrolling = liquidScrollActive2168();
    if (root.dataset.theme !== 'liquid') {
      lastScroll = scrolling;
      const mode =
        root.dataset.theme +
        '|' +
        root.classList.contains('fx-glass-fallback') +
        '|' +
        root.classList.contains('liquid-wallpaper-pending') +
        '|' +
        root.classList.contains('theme-booting') +
        '|' +
        root.dataset.liquidClear;
      lastMode = mode;
      if (ready || root.classList.contains('fx-card-frost-canvas-v2026')) disable();
      return;
    }
    if (scrolling !== lastScroll) {
      lastScroll = scrolling;
      if (scrolling) {
        if (movingCards.size || hoverUntil) {
          movingCards.clear();
          hoverUntil = 0;
          lastPath = '';
          scheduleDraw();
        }
      } else {
        const c = area.querySelector('.card.glass.fx-card-hover');
        if (c) {
          movingCards.add(c);
          followHover();
        }
      }
    }
    const mode =
      root.dataset.theme +
      '|' +
      root.classList.contains('fx-glass-fallback') +
      '|' +
      root.classList.contains('liquid-wallpaper-pending') +
      '|' +
      root.classList.contains('theme-booting') +
      '|' +
      root.dataset.liquidClear;
    const changed = mode !== lastMode;
    lastMode = mode;
    const optical = opticalKey(),
      opticalChanged = optical !== lastOptical;
    lastOptical = optical;
    if (changed) {
      markGeometry();
      scheduleRebuild();
    } else if (enabled() && opticalChanged) scheduleRebuild();
  };
  new MutationObserver(onFrostState2168).observe(root, {
    attributes: true,
    attributeFilter: ['data-theme', 'class', 'style', 'data-liquid-clear'],
  });
  document.addEventListener('fxnav-liquid-scroll-state', onFrostState2168);
  const affectsCards = (node) =>
    node.nodeType === 1 &&
    (node.matches('.card.glass,.section,.sort-placeholder') ||
      !!node.querySelector('.card.glass,.section,.sort-placeholder'));
  new MutationObserver((records) => {
    if (root.dataset.theme !== 'liquid') return;
    const changed = records.some(
      (record) => record.type === 'childList' && [...record.addedNodes, ...record.removedNodes].some(affectsCards)
    );
    if (changed) {
      markGeometry();
      scheduleDraw();
    }
  }).observe(area, { childList: true, subtree: true });
  sync();
})();
