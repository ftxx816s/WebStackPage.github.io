(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s),
    $$ = (s, r = document) => [...r.querySelectorAll(s)],
    esc = (s) =>
      String(s ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
      ),
    url = (s) => {
      if (typeof s !== 'string' || !s.trim()) return '';
      try {
        const u = new URL(s, location.origin);
        return ['https:', 'http:'].includes(u.protocol) ? u.href : '';
      } catch {
        return '';
      }
    },
    cover = (s) =>
      /^(?:data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+|\/api\/studio\?mode=cover&kind=(?:resource|tool)&id=[a-zA-Z0-9_-]{1,100}&v=[1-9][0-9]*(?:&access=public)?)$/.test(
        s || ''
      )
        ? s
        : '',
    stored = (k, d) => {
      try {
        return JSON.parse(localStorage.getItem(k)) ?? d;
      } catch {
        return d;
      }
    },
    put = (k, v) => {
      try {
        localStorage.setItem(k, JSON.stringify(v));
        return true;
      } catch {
        return false;
      }
    };
  const BUILD_VERSION = 'V22.45';
  const RELEASE_CURRENT_ROW = {
    releaseVersion: BUILD_VERSION,
    releaseDate: '2026-12-26',
    changes: '三个模块分类栏单行自适应收纳，分类管理独立固定并支持排序\n移除创意资源重复的探索记录线入口，首页入口保留\n设计工具与创意资源批量移动工具栏合并、圆形勾选和等宽细描边',
    note: '',
  };

  let releaseSeedAttempted = false;
  const paths = {
      home: '/',
      time: '/time/',
      prompts: '/prompts/',
      utilities: '/design/',
      resource: '/resource/fonts/',
      nav: '/cn/',
    },
    path = location.pathname.toLowerCase(),
    page = path.startsWith('/design')
      ? 'utilities'
      : path.startsWith('/time')
        ? 'time'
        : path.startsWith('/prompts')
          ? 'prompts'
          : path.startsWith('/resource')
            ? 'resource'
            : 'home',
    kind = { time: 'release', prompts: 'prompt', resource: 'resource', utilities: 'tool' }[page];
  const cats = { tool: ['全部'], resource: ['全部'], release: ['全部'], prompt: ['全部'] };
  let tab = '全部',
    query = '',
    onlyFav = false,
    admin = false,
    cloud = false,
    cloudState = 'checking',
    authName = '',
    items = [],
    publicItems = [],
    snapshotScope = 'none',
    toastTimer = 0,
    refreshing = false,
    refreshTask = null,
    mutationEpoch = 0,
    lastRefresh = 0;
  const RELEASE_HISTORY_LIMIT = 5;
  let catalogPage = 1,
    catalogPageCount = 1,
    catalogPageSize = catalogPageSizeForViewport();
  function focusPageAndReturnToTop(action) {
    $(`[data-action="${action}"][aria-current=page]`)?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }
  function catalogPageSizeForViewport() {
    const width = window.innerWidth || document.documentElement.clientWidth;
    if (width <= 599) return 4;
    if (width <= 899) return 8;
    if (width <= 1199) return 12;
    return 16;
  }

  const glyph = {
    design: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 17h6 M17 14v6',
    home: 'M3 10 12 3l9 7v10H3z M9 20v-7h6v7',
    time: 'M12 7v5l3 2 M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5',
    palette:
      'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1-4c-1-1 0-2 1-2h2a4 4 0 0 0 4-4c0-4-4-8-9-8z M7 10h.01 M11 7h.01 M16 8h.01 M7 15h.01',
    folder: 'M3 6h7l2 3h9v11H3z',
    nav: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M15 9l-2 4-4 2 2-4z',
    search: 'M10.8 4a6.8 6.8 0 1 0 0 13.6 6.8 6.8 0 0 0 0-13.6z M16 16l4 4',
    moon: 'M20 15a9 9 0 1 1-11-11 9 9 0 0 0 11 11z',
    sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
    user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M4 21v-2a8 8 0 0 1 16 0v2',
    star: 'm12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4L12 17.5l-5.7 3.1 1.1-6.4L2.8 9.7l6.4-.9z',
    copy: 'M8 8h12v12H8z M16 8V4H4v12h4',
    edit: 'M4 20l4-.7L20 7l-3-3L5 16z M15 6l3 3',
    trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 10v7m4-7v7',
    external: 'M13 4h7v7 M20 4l-9 9 M10 4H4v16h16v-6',
    plus: 'M12 5v14M5 12h14',
    close: 'M5 5l14 14M19 5 5 19',
    refresh: 'M20 8a8 8 0 0 0-14-3L3 8m0-5v5h5 M4 16a8 8 0 0 0 14 3l3-3m0 5v-5h-5',
    file: 'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7m-7 4h7',
    image: 'M3 4h18v16H3z M3 17l5-5 4 4 3-3 6 5 M8 8h.01',
    type: 'M4 5h16M12 5v14m-4 0h8',
    download: 'M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4',
    arrow: 'M5 12h14m-6-6 6 6-6 6',
    lock: 'M6 11h12v10H6z M8 11V7a4 4 0 0 1 8 0v4',
  };
  glyph.more = 'M5 12h.1 M12 12h.1 M19 12h.1';
  glyph.move = 'M3 7h7l2 3h9v11H3z M14 4h7 M18 1l3 3-3 3';
  glyph.check = 'M5 12l4 4L19 6';
  let orderBusy = false;
  let moveMode = false,
    moveSelection = new Map(),
    visibleRows = [],
    moveBusy = false;
  const icon = (n) =>
    `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${glyph[n] || glyph.folder}"/></svg>`;
  const btn = (name, action, title, extra = '') =>
    `<button type="button" class="iconbtn" data-action="${esc(action)}" title="${esc(title)}" aria-label="${esc(title)}" ${extra}>${icon(name)}</button>`;
  function notify(text) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      notify('已复制：' + text.slice(0, 65));
    } catch {
      const input = document.createElement('textarea');
      input.value = text;
      document.body.append(input);
      input.select();
      const ok = document.execCommand('copy');
      input.remove();
      notify(ok ? '已复制' : '复制失败，请手动复制');
    }
  }
  // Never render starter data until authoritative D1 overrides (including tombstones) arrive.
  async function request(endpoint, opts = {}) {
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 15000);
    try {
      const r = await fetch(endpoint, { credentials: 'same-origin', cache: 'no-store', ...opts, signal: controller.signal });
      let b;
      try {
        b = await r.json();
      } catch {
        throw Object.assign(new Error('云端接口不可用'), { status: r.status });
      }
      if (!r.ok || !b.ok) throw Object.assign(new Error(b.error || '操作失败'), { status: r.status });
      return b;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('云端请求超时，请重试');
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  function visibleRowsSnapshot() {
    return snapshotScope === 'public' ? publicItems : items;
  }
  function visiblePreference(id) {
    return visibleRowsSnapshot().find((row) => row.kind === 'preference' && row.id === id && !row.deleted)?.data;
  }
  function all(k) {
    if (snapshotScope === 'none') return [];
    const rows = visibleRowsSnapshot();
    if (snapshotScope === 'public' && k === 'release')
      return rows.filter((r) => r.kind === k && !r.deleted).map((r) => ({ ...r.data, id: r.id, version: r.version }));
    const seeds = window.STUDIO_CATALOG[k] || [],
      lookup = new Map(seeds.map((x) => [x.id, x]));
    const base = new Map(
      seeds.filter((x) => k !== 'resource' || !/^font_\d+$/.test(x.id)).map((x) => [x.id, { ...x, version: 0 }])
    );
    for (const r of rows)
      if (r.kind === k) {
        if (r.deleted) base.delete(r.id);
        else base.set(r.id, { ...lookup.get(r.id), ...r.data, id: r.id, version: r.version });
      }
    return [...base.values()];
  }
  const isOldPaletteFavorite = (t) => typeof t === 'string' && t.startsWith('palette_');
  function cleanGuestPaletteFavorites() {
    const old = stored('fxstudio_guest_favorites', []);
    if (Array.isArray(old)) {
      const next = old.filter((t) => !isOldPaletteFavorite(t));
      if (next.length !== old.length) put('fxstudio_guest_favorites', next);
    }
  }
  cleanGuestPaletteFavorites();
  function favorites() {
    if (admin && snapshotScope === 'admin')
      return new Set(items.filter((x) => x.kind === 'favorite' && !x.deleted).map((x) => x.data.target));
    const saved = stored('fxstudio_guest_favorites', []);
    return new Set(Array.isArray(saved) ? saved.filter((t) => !isOldPaletteFavorite(t)) : []);
  }
  function current(k, id) {
    return all(k).find((x) => x.id === id);
  }
  function clearSnapshot() {
    if ($('#dialog')?.open && $('#dialog').dataset.variant === 'free-order') {
      const fd = $('#dialog');
      fd.close();
      fd.replaceChildren();
    }
    resetStudioTag();
    snapshotScope = 'none';
    items = [];
    publicItems = [];
    admin = false;
    cloud = false;
    authName = '';
    moveMode = false;
    moveSelection.clear();
    visibleRows = [];
  }
  function checkedRows(b) {
    if (
      !Array.isArray(b.items) ||
      b.items.some(
        (r) =>
          !r ||
          typeof r.id !== 'string' ||
          typeof r.kind !== 'string' ||
          !Number.isInteger(r.version) ||
          (!r.deleted && (!r.data || typeof r.data !== 'object' || Array.isArray(r.data)))
      )
    )
      throw new Error('云端返回的数据不完整');
    return b.items;
  }

  const LOCAL_CATALOG_KEY = 'fxstudio_public_catalog_v2225';
  const LOCAL_FIELDS = {
    tool: ['title', 'url', 'category', 'description', 'cover', 'label', 'license', 'font'],
    resource: ['title', 'url', 'category', 'description', 'cover', 'label', 'license', 'font'],
    release: ['releaseVersion', 'releaseDate', 'changes', 'note'],
  };
  const LOCAL_PREFS = {
    categories_tool: 'categories',
    categories_resource: 'categories',
    order_tool: 'ids',
    order_resource: 'ids',
    home_shortcuts: 'shortcuts',
  };
  function publicCacheRows(rows) {
    return rows
      .filter((r) => Object.hasOwn(LOCAL_FIELDS, r.kind) || (r.kind === 'preference' && Object.hasOwn(LOCAL_PREFS, r.id)))
      .map((r) => {
        const out = { kind: r.kind, id: r.id, version: r.version, deleted: !!r.deleted };
        if (out.deleted) return out;
        const fields = r.kind === 'preference' ? [LOCAL_PREFS[r.id]] : LOCAL_FIELDS[r.kind];
        out.data = Object.fromEntries(fields.filter((k) => Object.hasOwn(r.data || {}, k)).map((k) => [k, r.data[k]]));
        if (r.kind === 'tool' || r.kind === 'resource') {
          const c = out.data.cover;
          if (typeof c === 'string' && c.startsWith('data:image/') && r.version > 0)
            out.data.cover = '/api/studio?mode=cover&kind=' + r.kind + '&id=' + r.id + '&v=' + r.version + '&access=public';
          else if (typeof c === 'string' && c.startsWith('/api/studio?mode=cover&') && !c.endsWith('&access=public'))
            out.data.cover = c + '&access=public';
        }
        return out;
      });
  }
  function restorePublicCache() {
    try {
      const saved = stored(LOCAL_CATALOG_KEY, null);
      if (!saved || saved.schema !== 1) return false;
      publicItems = publicCacheRows(checkedRows(saved));
      snapshotScope = 'public';
      cloudState = 'offline';
      return true;
    } catch {
      return false;
    }
  }
  function cachePublicCatalog(rows) {
    try {
      const safe = publicCacheRows(rows);
      put(LOCAL_CATALOG_KEY, { schema: 1, items: safe });
      if ('serviceWorker' in navigator) {
        const urls = safe
          .filter((r) => !r.deleted && ['tool', 'resource'].includes(r.kind))
          .map((r) => r.data.cover)
          .filter((x) => typeof x === 'string' && x.startsWith('/api/studio?mode=cover&') && x.endsWith('&access=public'));
        navigator.serviceWorker.ready
          .then((reg) => reg.active?.postMessage({ type: 'warm-public-media', urls }))
          .catch(() => {});
      }
    } catch {}
  }
  let studioETag = '',
    studioETagScope = '',
    studioFailures = 0,
    studioNextRetry = 0,
    studioLastConfirmed = Number(stored('fxstudio_sync_confirmed_v2226', 0)) || 0,
    studioWrites = 0;
  function studioProgress(mode, stage = 0, detail = '') {
    if (studioWrites > 0 && (mode === 'synced' || mode === 'guest')) {
      mode = 'syncing';
      stage = 3;
      detail = '云端写入尚未全部确认';
    }
    window.FXSync26?.set(
      mode,
      stage,
      detail,
      studioLastConfirmed,
      mode === 'offline' && snapshotScope === 'none' ? '云端离线' : ''
    );
  }
  function studioConfirmed() {
    studioLastConfirmed = Date.now();
    put('fxstudio_sync_confirmed_v2226', studioLastConfirmed);
  }
  function resetStudioTag() {
    studioETag = '';
    studioETagScope = '';
  }
  async function studioSnapshot(scope) {
    const endpoint =
      scope === 'admin'
        ? '/api/studio?covers=deferred&view=workspace'
        : '/api/studio?mode=catalog&covers=deferred&view=workspace';
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 60000);
    try {
      const headers = { Accept: 'application/json' };
      if (studioETag && studioETagScope === scope && snapshotScope === scope) headers['If-None-Match'] = studioETag;
      const res = await fetch(endpoint, {
        credentials: scope === 'public' ? 'omit' : 'same-origin',
        cache: 'no-store',
        headers,
        signal: controller.signal,
      });
      if (res.status === 304 && headers['If-None-Match']) return { unchanged: true, tag: studioETag };
      let b;
      try {
        b = await res.json();
      } catch {}
      if (!res.ok || !b?.ok) throw Object.assign(new Error(b?.error || '云端接口不可用'), { status: res.status });
      return { body: b, tag: res.headers.get('ETag') || '' };
    } finally {
      clearTimeout(timer);
    }
  }

  function paintSnapshot() {
    header();
    renderShortcuts();
    if (page === 'home') refreshHomeSlides();
    const searchInput = $('#global-input');
    if ($('#dialog').open && searchInput) searchInput.dispatchEvent(new Event('input'));
    if (kind) renderGrid();
    if (favoriteDialogOpen()) paintHomeFavorites();
  }
  async function refresh({ quiet = false, force = false, locked = false } = {}) {
    if (refreshing) {
      if (!force) return refreshTask;
      await refreshTask;
      return refresh({ quiet, force: true, locked: true });
    }
    if (quiet && !force && !locked && lastRefresh && window.FXSync26)
      return FXSync26.backgroundLock('studio', () => refresh({ quiet, force, locked: true }));
    if (!force && quiet && (Date.now() - lastRefresh < 12000 || Date.now() < studioNextRetry)) return;
    if (!navigator.onLine) {
      cloud = false;
      cloudState = 'offline';
      paintSnapshot();
      studioProgress('offline', 0, '网络离线；保留已有公开目录');
      return;
    }
    refreshing = true;
    studioProgress('syncing', 2, '本地页面可用；正在等待云端返回');
    const before = { snapshotScope, admin, cloud, cloudState, authName, items, publicItems },
      epoch = mutationEpoch;
    refreshTask = (async () => {
      lastRefresh = Date.now();
      try {
        let result;
        try {
          result = await studioSnapshot('admin');
          studioProgress('syncing', 3, '校验云端返回及版本');
          if (result.body?.retiredPalettePending === true) {
            resetStudioTag();
            await request('/api/studio', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ op: 'purge-retired-palette' }),
            });
            result = await studioSnapshot('admin');
            if (result.body?.retiredPalettePending === true) throw new Error('旧色彩数据清理尚未完成');
          }
        } catch (e) {
          if (e.status !== 401) throw e;
          if (epoch !== mutationEpoch) return;
          if (admin || snapshotScope === 'admin') {
            clearSnapshot();
            resetStudioTag();
            restorePublicCache();
            put('fxstudio_recent_search', []);
            clearDialog();
            paintSnapshot();
          }
          studioProgress('syncing', 2, '管理员未登录，正在获取公开目录');
          const pub = await studioSnapshot('public');
          if (epoch !== mutationEpoch) return;
          studioProgress('syncing', 3, '校验公开目录');
          if (!pub.unchanged) {
            const rows = checkedRows(pub.body);
            studioProgress('syncing', 4, '更新公开目录与本地缓存');
            publicItems = rows;
            cachePublicCatalog(publicItems);
          }
          studioETag = pub.tag;
          studioETagScope = 'public';
          snapshotScope = 'public';
          cloudState = 'guest';
          studioFailures = 0;
          studioNextRetry = 0;
          studioConfirmed();
          studioProgress('guest', 4, '公开目录已验证；管理需登录');
          return;
        }
        if (epoch !== mutationEpoch) return;
        if (!result.unchanged) {
          const b = result.body,
            rows = checkedRows(b);
          studioProgress('syncing', 4, '更新已验证内容与公开缓存');
          items = rows;
          authName = b.username || '管理员';
          cachePublicCatalog(items);
        }
        if (publicItems.length) publicItems = [];
        admin = true;
        snapshotScope = 'admin';
        cloud = navigator.onLine;
        cloudState = cloud ? 'connected' : 'offline';
        studioETag = result.tag;
        studioETagScope = 'admin';
        studioFailures = 0;
        studioNextRetry = 0;
        studioConfirmed();
        studioProgress(
          cloud ? 'synced' : 'offline',
          4,
          result.unchanged ? '云端版本未变化；无需重复下载' : '云端目录已验证并更新'
        );
      } catch (e) {
        if (epoch !== mutationEpoch) return;
        cloud = false;
        cloudState = 'offline';
        studioFailures = Math.min(5, studioFailures + 1);
        studioNextRetry = Date.now() + Math.min(120000, 15000 * 2 ** (studioFailures - 1));
        studioProgress('offline', 0, '本轮云端读取失败；保留已有内容并自动重试');
        if (!quiet) notify(snapshotScope === 'none' ? '云端不可用，请重试' : '云端不可用，保留本次已验证内容');
      } finally {
        refreshing = false;
        if (epoch !== mutationEpoch) {
          studioProgress(
            cloudState === 'connected' ? 'stale' : cloudState === 'guest' ? 'guest' : 'offline',
            0,
            '数据状态已改变，等待下一轮校验'
          );
        }
        const changed =
          before.snapshotScope !== snapshotScope ||
          before.admin !== admin ||
          before.cloud !== cloud ||
          before.cloudState !== cloudState ||
          before.authName !== authName ||
          before.items !== items ||
          before.publicItems !== publicItems;
        if (changed || snapshotScope === 'none' || (!quiet && document.querySelector('[data-cover-failed]')))
          paintSnapshot();
      }
    })();
    const task = refreshTask;
    try {
      return await task;
    } finally {
      if (refreshTask === task) refreshTask = null;
    }
  }
  // 合并服务端已确认的变更。批量操作仅遍历一次原列表，未改动的条目保持顺序。
  function applyStudioRows(rows) {
    if (!admin || snapshotScope !== 'admin') throw new Error('登录状态已变化，请重新核对云端数据');
    const key = (x) => x.kind + '\0' + x.id;
    const replacements = new Map(rows.map((r) => [key(r), r]));
    items = items.filter((x) => !replacements.has(key(x)));
    items.push(...replacements.values());
    mutationEpoch++;
    resetStudioTag();
    if (
      rows.some((r) => Object.hasOwn(LOCAL_FIELDS, r.kind) || (r.kind === 'preference' && Object.hasOwn(LOCAL_PREFS, r.id)))
    )
      cachePublicCatalog(items);
  }
  let writeFailed = false;
  function beginStudioWrite(message) {
    if (!admin || !cloud || snapshotScope !== 'admin') throw new Error('请先登录并连接云端');
    if (!studioWrites) writeFailed = false;
    mutationEpoch++;
    resetStudioTag();
    studioWrites++;
    studioProgress('syncing', 2, message);
  }
  function finishStudioWrite(success) {
    if (!success) writeFailed = true;
    studioWrites = Math.max(0, studioWrites - 1);
    if (studioWrites || refreshing) return;
    if (!admin || snapshotScope !== 'admin') {
      studioProgress(cloudState === 'guest' ? 'guest' : 'offline', 0);
    } else if (!cloud || !navigator.onLine) {
      studioProgress('offline', 0, '网络已断开，等待重新验证');
    } else if (writeFailed) {
      lastRefresh = 0;
      studioProgress('stale', 0, '有修改未得到确认，等待核对云端版本');
    } else {
      studioConfirmed();
      studioProgress('synced', 4, '云端已确认修改');
    }
  }
  async function submitStudioChange(payload, validate, message) {
    beginStudioWrite(message);
    let confirmed = false;
    try {
      const result = await request('/api/studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const rows = validate(result);
      applyStudioRows(rows);
      confirmed = true;
      if (payload.kind === 'release') await refresh({ quiet: true, force: true });
      if (
        ['tool', 'resource'].includes(payload.kind) ||
        (payload.kind === 'preference' && ['order_tool', 'order_resource'].includes(payload.id))
      )
        signalHomeSlides();
      return result;
    } catch (e) {
      if (e.status === 409) await refresh({ quiet: true, force: true });
      if (e.status === 401) {
        mutationEpoch++;
        clearSnapshot();
        restorePublicCache();
        cloudState = 'checking';
        put('fxstudio_recent_search', []);
        paintSnapshot();
        refresh({ quiet: true, force: true });
      }
      throw e;
    } finally {
      finishStudioWrite(confirmed);
    }
  }
  async function mutate(k, id, data, op = 'save', expected) {
    const existing = items.find((x) => x.kind === k && x.id === id),
      version = expected ?? existing?.version ?? 0;
    const result = await submitStudioChange(
      { kind: k, id, version, op, data },
      ({ item }) => {
        if (item?.kind !== k || item.id !== id || item.version !== version + 1)
          throw new Error('云端未确认修改，请刷新核对');
        return [item];
      },
      '正在提交修改，等待云端确认'
    );
    return result.item;
  }
  async function toggleFavorite(k, id) {
    const target = k + '_' + id,
      fav = favorites().has(target);
    try {
      if (admin) await mutate('favorite', target, { target }, fav ? 'delete' : 'save');
      else {
        const f = favorites();
        fav ? f.delete(target) : f.add(target);
        if (!put('fxstudio_guest_favorites', [...f])) throw new Error('本机存储不可用');
      }
      notify(fav ? '已取消收藏' : admin ? '已云端收藏' : '已本机收藏');
      renderGrid();
    } catch (e) {
      notify(e.message);
    }
  }
  glyph.prompt =
    'M12 2.8c.8 4.6 2.6 6.4 7.2 7.2-4.6.8-6.4 2.6-7.2 7.2-.8-4.6-2.6-6.4-7.2-7.2 4.6-.8 6.4-2.6 7.2-7.2z M5 16v4m-2-2h4 M19 16h2 M17 20h4';
  glyph.upload = 'M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5';
  const navItems = [
    ['home', '首页'],
    ['utilities', '设计工具'],
    ['prompts', 'AI指令库'],
    ['resource', '创意资源'],
    ['nav', '私人导航'],
  ];
  function header() {
    const dark = document.documentElement.dataset.studioTheme === 'dark';
    $('#header').innerHTML =
      `<a class="brand" href="/"><img src="/assets/runtime/brand-mark-c8629aa2.png" alt=""><div><strong>私人导航<span class="brand-divider" aria-hidden="true"></span><span class="brand-studio">创意工作台</span></strong><small>PRIVATE NAV / STUDIO</small></div></a><nav class="nav" aria-label="主导航">${navItems.map(([k, n]) => `<a href="${paths[k]}" class="${k === page ? 'active' : ''}" ${k === page ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</nav><div class="actions"><span id="studioSyncStatus" class="status fxsync27" data-state="${cloudState}" role="status" title="${cloudState === 'connected' ? '已连接 D1，和原导航共用账号' : cloudState === 'checking' ? '正在验证云端' : cloudState === 'offline' ? '云端暂不可用' : '访客 · 只读浏览'}"><i aria-hidden="true"></i><span class="fxsync27-label">${{ connected: '云端已连接', checking: '云端同步中', offline: snapshotScope === 'none' ? '云端离线' : '本地缓存', guest: '访客只读' }[cloudState]}</span></span>${btn('search', 'global-search', '全站搜索')}${btn(dark ? 'sun' : 'moon', 'theme', '切换深浅色')}${btn('user', 'account', admin ? '管理员账号' : '管理员登录')}</div>`;
    window.FXSync26?.draw();
  }
  function home() {
    const entries = [
      ['utilities', 'UTILITIES', '设计工具', '常用网站 · 在线设计工具', 'design'],
      ['prompts', 'PROMPT', 'AI指令库', '收集 · 管理 · 收藏 · 复用', 'prompt'],
      ['resource', 'RESOURCES', '创意资源', '工具 · 素材 · 设计资源', 'folder'],
      ['nav', 'TOOLBOX', '私人导航', '网站收藏 · 效率空间', 'nav'],
    ];
    $('#main').innerHTML =
      `<section class="hero"><div><div class="eyebrow"><span class="dot"></span> PERSONAL CREATIVE WORKSPACE / 2026</div><h1 aria-label="Find more. Create better."><span class="headline-line first"><span class="headline-ink">Find more<i class="hero-period" aria-hidden="true"></i></span></span><br><span class="headline-line second"><span class="headline-ink">Create better<i class="hero-period" aria-hidden="true"></i></span></span></h1><p class="intro"><b>让发现更有价值，让创造更加出色。</b><br>连接灵感、设计资源与日常工作，<span>打造属于自己的创意空间。</span></p><div class="hero-links"><a class="btn primary" href="/cn/">进入私人导航 ${icon('arrow')}</a><a class="btn" href="/time/">探索记录线</a></div></div><div class="visual" aria-label="互动展示"><i class="orbit"></i><i class="orbit"></i><i class="orbit"></i><a class="visual-card" id="feature"><span class="sub" id="feature-desc">等待同步工作台封面</span></a><div class="slide-controls" aria-label="展示卡片切换"></div><div class="visual-index" aria-label="轮播进度"><div class="visual-count"><b id="feature-index">00</b><span class="visual-total">/ 00</span></div><div id="feature-label">PRIVATE NAV</div><div class="visual-progress" aria-hidden="true"></div></div><div id="baozi-home-slot"></div></div></section><div class="sectionline"><h2>WORKSPACE &nbsp; / &nbsp; 创意空间</h2><span>设计 · 创造 · 效率</span></div><section class="entry-grid">${entries.map(([p, en, cn, desc, i], n) => `<a class="entry" href="${paths[p]}"><div class="entry-top">${icon(i)}<span class="entry-no">0${n + 1} /</span></div><strong>${en}</strong><p><b>${cn}</b><span>${desc}</span></p><span class="arrow">↗</span></a>`).join('')}</section><div class="quickline"><div class="pills" id="home-shortcuts"></div><span class="tag">STAY CURIOUS. ALWAYS MAKING.</span></div>`;
    initSlides();
    renderShortcuts();
  }
  const shortcutOptions = [
    ['print', '设计工具', '/design/', 'design'],
    ['image', '在线工具', '/design/', 'image'],
    ['gradient', 'AI指令库', '/prompts/', 'prompt'],
    ['records', '探索记录线', '/time/', 'time'],
    ['nav', '最近访问', '', 'time'],
    ['favorites', '我的收藏', '', 'star'],
  ];
  const defaultShortcuts = ['nav', 'favorites'];
  function shortcutKeys() {
    const v = visiblePreference('home_shortcuts')?.shortcuts ?? defaultShortcuts;
    return Array.isArray(v)
      ? [...new Set(v)].filter((k) => shortcutOptions.some((o) => o[0] === k)).slice(0, 5)
      : defaultShortcuts;
  }
  const appearanceOptions = [
    ['auto', '跟随工作台', 'refresh'],
    ['light', '浅色主题', 'sun'],
    ['dark', '深色主题', 'moon'],
    ['liquid', '液态玻璃', 'liquid'],
    ['neon', '霓虹星球', 'neon'],
    ['frosted', '夜间主题', 'night'],
  ];
  glyph.liquid = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 3v18';
  glyph.neon = 'M12 2l2.7 7.3L22 12l-7.3 2.7L12 22l-2.7-7.3L2 12l7.3-2.7z';
  glyph.night = glyph.moon + ' M18 3v5m-2.5-2.5h5';
  glyph.chevron = 'm7 10 5 5 5-5';
  let appearanceMenu = null,
    appearanceAnchor = null;
  function appearanceButton() {
    const c = appearanceOptions.find((o) => o[0] === (window.FXAppearance?.choice() || 'auto')) || appearanceOptions[0];
    return `<button type="button" class="pill appearance-trigger" id="nav-appearance-trigger" aria-haspopup="menu" aria-expanded="false" aria-controls="studio-appearance-menu" title="私人导航主题：${c[1]}" data-action="nav-appearance">${icon(c[2])}<span>${c[1]}</span>${icon('chevron')}</button>`;
  }
  function closeAppearance(restore = false) {
    if (!appearanceMenu) return;
    appearanceMenu.hidden = true;
    const a = appearanceAnchor;
    appearanceAnchor = null;
    a?.setAttribute('aria-expanded', 'false');
    if (restore && a?.isConnected) a.focus({ preventScroll: true });
  }
  function positionAppearance() {
    if (!appearanceAnchor?.isConnected) {
      closeAppearance();
      return;
    }
    const a = appearanceAnchor.getBoundingClientRect(),
      m = appearanceMenu,
      w = document.documentElement.clientWidth,
      h = innerHeight;
    const top = a.top - 8,
      below = h - a.bottom - 8;
    m.style.maxHeight = Math.max(80, Math.max(top - 8, below - 8)) + 'px';
    const mh = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(a.left, w - m.offsetWidth - 8)) + 'px';
    m.style.top = Math.max(8, top >= mh || top >= below ? top - mh : a.bottom + 8) + 'px';
  }
  function openAppearance() {
    const a = $('#nav-appearance-trigger');
    if (!a || !window.FXAppearance) return;
    if (appearanceAnchor) {
      closeAppearance(true);
      return;
    }
    if (!appearanceMenu) {
      appearanceMenu = document.createElement('div');
      appearanceMenu.id = 'studio-appearance-menu';
      appearanceMenu.setAttribute('role', 'menu');
      appearanceMenu.setAttribute('aria-label', '导航外观');
      document.body.append(appearanceMenu);
      appearanceMenu.addEventListener('click', (e) => {
        const b = e.target.closest('[data-appearance]');
        if (!b) return;
        closeAppearance();
        FXAppearance.select(b.dataset.appearance);
        $('#nav-appearance-trigger')?.focus({ preventScroll: true });
        notify('导航主题已选择');
      });
      appearanceMenu.addEventListener('keydown', (e) => {
        const rows = $$('button', appearanceMenu),
          i = rows.indexOf(document.activeElement);
        if (e.key === 'Escape') {
          e.preventDefault();
          closeAppearance(true);
        } else if (e.key === 'Tab') {
          closeAppearance(true);
        } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
          e.preventDefault();
          rows[
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? rows.length - 1
                : (i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
          ].focus();
        }
      });
    }
    appearanceAnchor = a;
    appearanceMenu.innerHTML =
      `<div class="appearance-heading">${icon('palette')}<b>导航外观</b><small>THEME</small></div>` +
      appearanceOptions
        .map(
          ([v, n, i]) =>
            `<button type="button" role="menuitemradio" aria-checked="${FXAppearance.choice() === v}" data-appearance="${v}">${icon(i)}<span>${n}${v === 'auto' ? '<small>同步工作台白天与夜间模式</small>' : ''}</span>${icon('check')}</button>`
        )
        .join('');
    appearanceMenu.hidden = false;
    a.setAttribute('aria-expanded', 'true');
    positionAppearance();
    (appearanceMenu.querySelector('[aria-checked="true"]') || appearanceMenu.querySelector('button')).focus({
      preventScroll: true,
    });
  }
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (appearanceAnchor && !appearanceMenu.contains(e.target) && !appearanceAnchor.contains(e.target)) closeAppearance();
    },
    { capture: true, passive: true }
  );
  addEventListener('resize', () => {
    if (appearanceAnchor) positionAppearance();
  });
  addEventListener(
    'scroll',
    () => {
      if (appearanceAnchor) positionAppearance();
    },
    { passive: true }
  );
  addEventListener('fxnav:appearance', () => {
    if (page === 'home') renderShortcuts();
    syncStudioNavLinks();
  });
  // V21.49: share the navigation recent IDs, never copy account history into guest storage.
  let recentToken = 0,
    recentAnchor = null,
    recentSnapshot = null,
    recentExpanded = false,
    recentWrite = Promise.resolve();
  const recentGuestKey = 'fxnav_guest_recents_v178';
  function recentIds(value) {
    return Array.isArray(value) ? [...new Set(value.filter((x) => typeof x === 'string'))].slice(0, 30) : [];
  }
  function recentRows(payload, ids) {
    const map = new Map(
      (Array.isArray(payload?.sites) ? payload.sites : [])
        .filter(
          (x) =>
            x && typeof x.id === 'string' && !Number(x.is_deleted) && /^https?:\/\//i.test(String(x.url || '')) && url(x.url)
        )
        .map((x) => [x.id, x])
    );
    return recentIds(ids)
      .map((id) => map.get(id))
      .filter(Boolean);
  }
  function recentDialogOpen() {
    const d = $('#dialog');
    return d.open && d.dataset.variant === 'recent';
  }
  function positionRecent() {
    if (!recentDialogOpen()) return;
    const d = $('#dialog');
    if (matchMedia('(max-width:600px)').matches) {
      d.style.removeProperty('--recent-left');
      d.style.removeProperty('--recent-top');
      d.style.removeProperty('--recent-height');
      return;
    }
    const a = recentAnchor?.isConnected ? recentAnchor : $('[data-action="recent-nav"]');
    const r = a?.getBoundingClientRect(),
      w = document.documentElement.clientWidth,
      h = window.innerHeight;
    if (!r) return;
    const topSpace = r.top - 10,
      belowSpace = h - r.bottom - 10,
      above = topSpace >= belowSpace;
    d.style.setProperty('--recent-height', Math.max(80, (above ? topSpace : belowSpace) - 10) + 'px');
    const width = d.offsetWidth,
      height = d.offsetHeight;
    d.style.setProperty('--recent-left', Math.max(10, Math.min(r.left + r.width / 2 - width / 2, w - width - 10)) + 'px');
    d.style.setProperty(
      '--recent-top',
      Math.max(10, Math.min(above ? r.top - height - 8 : r.bottom + 8, h - height - 10)) + 'px'
    );
  }
  function paintRecent() {
    if (!recentDialogOpen() || !recentSnapshot) return;
    const { rows, account } = recentSnapshot,
      limit = recentExpanded ? 30 : 8;
    $('#recent-count').textContent = rows.length + ' 项 · ' + (account ? '云端' : '本机');
    $('#recent-list').innerHTML = rows.length
      ? rows
          .slice(0, limit)
          .map((x) => {
            const stamp = x.icon_version || x.updated_at || '';
            return `<a class="recent-site" href="${esc(url(x.url))}" target="_blank" rel="noopener noreferrer" data-recent-id="${esc(x.id)}" title="${esc(x.name + ' · ' + x.url)}"><span class="recent-icon"><span aria-hidden="true">${esc(
              String(x.name || x.domain || '?')
                .trim()
                .slice(0, 1) || '?'
            )}</span><img src="/api/data?mode=icon&amp;site=${encodeURIComponent(x.id)}&amp;v=${encodeURIComponent(stamp)}" alt="" decoding="async" referrerpolicy="no-referrer"></span><span class="recent-name">${esc(x.name || x.domain || x.url)}</span></a>`;
          })
          .join('')
      : `<div class="recent-empty">${icon('time')}<strong>暂无最近访问</strong><span>从私人导航打开网站后，将在这里显示。</span><a class="btn" href="/cn/">进入私人导航 ${icon('arrow')}</a></div>`;
    $$('.recent-icon img', $('#recent-list')).forEach((img) => {
      const fail = () => img.remove();
      img.addEventListener('error', fail, { once: true });
      if (img.complete && !img.naturalWidth) fail();
    });
    const more = $('#recent-more');
    more.hidden = rows.length <= 8;
    more.textContent = recentExpanded ? '收起记录' : '查看全部 ' + rows.length + ' 项';
    positionRecent();
  }
  async function loadRecent(token) {
    const local = stored('fxnav_v17_bootstrap_cache', null);
    if (local?.ok && token === recentToken && recentDialogOpen()) {
      recentSnapshot = { account: false, rows: recentRows(local, stored(recentGuestKey, [])) };
      paintRecent();
    }
    if (!navigator.onLine) return;
    try {
      await recentWrite;
      if (token !== recentToken || !recentDialogOpen()) return;
      const b = await request('/api/data?mode=bootstrap');
      if (token !== recentToken || !recentDialogOpen()) return;
      const account = b.authenticated === true && b.access === 'admin';
      const ids = account ? b.settings?.recents : stored(recentGuestKey, []);
      recentSnapshot = { account, rows: recentRows(b, ids) };
      paintRecent();
    } catch (e) {
      if (token !== recentToken || !recentDialogOpen()) return;
      if (recentSnapshot) {
        $('#recent-count').textContent = recentSnapshot.rows.length + ' 项 · 本机缓存';
        return;
      }
      $('#recent-count').textContent = '读取失败';
      $('#recent-list').innerHTML =
        `<div class="recent-empty"><strong>暂时无法读取记录</strong><span>${esc(e.message)}</span><button class="btn" type="button" data-action="recent-retry">重试</button></div>`;
      positionRecent();
    }
  }
  function openRecent(anchor) {
    closeAppearance();
    recentAnchor = anchor;
    recentExpanded = false;
    recentSnapshot = null;
    const token = ++recentToken;
    dialog(
      '最近访问',
      `<div class="recent-meta"><span id="recent-count">正在读取…</span><span>PRIVATE NAV / HISTORY</span></div><div class="recent-grid" id="recent-list" aria-live="polite"><div class="recent-empty">正在读取最近访问…</div></div><button type="button" class="recent-more" id="recent-more" data-action="recent-more" hidden></button>`,
      'recent'
    );
    anchor?.setAttribute('aria-expanded', 'true');
    positionRecent();
    loadRecent(token);
  }
  function recordPanelRecent(e) {
    const a = e.target.closest('a[data-recent-id]');
    if (
      !a ||
      !recentDialogOpen() ||
      !recentSnapshot ||
      (e.type === 'auxclick' && e.button !== 1) ||
      (e.type === 'click' && e.button !== 0)
    )
      return;
    const id = a.dataset.recentId,
      snapshot = recentSnapshot,
      site = snapshot.rows.find((x) => x.id === id);
    if (!site) return;
    snapshot.rows = [site, ...snapshot.rows.filter((x) => x.id !== id)];
    if (snapshot.account) {
      recentWrite = recentWrite
        .catch(() => {})
        .then(() =>
          request('/api/data?mode=record-recent', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id }),
            keepalive: true,
          })
        )
        .catch(() => notify('网站已打开，云端访问记录未保存'));
    } else if (!put(recentGuestKey, [id, ...recentIds(stored(recentGuestKey, [])).filter((x) => x !== id)].slice(0, 30)))
      notify('网站已打开，本机访问记录未保存');
    setTimeout(() => {
      if (recentDialogOpen() && recentSnapshot === snapshot) {
        paintRecent();
        const current = $$('[data-recent-id]', $('#recent-list')).find((x) => x.dataset.recentId === id);
        current?.focus({ preventScroll: true });
      }
    }, 0);
  }
  // V22.08: read existing favorites only; no duplicate favorite records or attachment storage.
  let favoriteToken = 0,
    favoriteRows = [],
    favoriteTab = 'all',
    favoriteAnchor = null,
    favoriteLoading = false,
    favoriteError = '',
    favoriteIconSites = new Map();
  function favoriteDialogOpen() {
    const d = $('#dialog');
    return d.open && d.dataset.variant === 'home-favorites';
  }
  const favoriteGroups = [
    ['all', '全部'],
    ['nav', '私人导航'],
    ['tool', '设计工具'],
    ['resource', '创意资源'],
    ['prompt', 'AI指令库'],
  ];
  function studioFavoriteRows() {
    const f = favorites();
    return ['tool', 'resource', 'prompt']
      .flatMap((k) =>
        all(k)
          .filter((x) => f.has(k + '_' + x.id))
          .map((x) => ({
            key: k + '_' + x.id,
            group: k,
            name: String(x.title || x.label || '未命名'),
            href: url(x.url),
            cover: cover(x.cover),
            id: x.id,
          }))
      )
      .filter((x) => x.href || x.group === 'prompt');
  }
  function favoriteHost(href) {
    try {
      return new URL(href).hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      return '';
    }
  }
  function favoriteIconPath(x) {
    return (
      '/api/data?mode=icon&site=' +
      encodeURIComponent(x.id) +
      '&v=' +
      encodeURIComponent(x.stamp || x.icon_version || x.updated_at || '')
    );
  }
  function favoriteIconCandidates(x) {
    if (x.group === 'nav') return [favoriteIconPath(x)];
    if (x.group === 'prompt') return [];
    const result = [],
      match = favoriteIconSites.get('url:' + x.href) || favoriteIconSites.get('host:' + favoriteHost(x.href));
    if (match) result.push(favoriteIconPath(match));
    try {
      const u = new URL(x.href);
      if (u.protocol === 'https:') result.push(u.origin + '/favicon.ico');
    } catch {}
    if (x.cover) result.push(x.cover);
    return [...new Set(result)];
  }
  function positionHomeFavorites() {
    if (!favoriteDialogOpen() || matchMedia('(max-width:600px)').matches) return;
    const d = $('#dialog'),
      a = favoriteAnchor?.isConnected ? favoriteAnchor : $('[data-action="home-favorites"]'),
      r = a?.getBoundingClientRect();
    if (!r) return;
    const w = document.documentElement.clientWidth,
      h = window.innerHeight,
      above = r.top >= h - r.bottom,
      space = (above ? r.top : h - r.bottom) - 18;
    d.style.setProperty('--favorite-height', Math.max(100, space) + 'px');
    const dw = d.offsetWidth,
      dh = d.offsetHeight;
    d.style.setProperty('--favorite-left', Math.max(10, Math.min(r.left + r.width / 2 - dw / 2, w - dw - 10)) + 'px');
    d.style.setProperty('--favorite-top', Math.max(10, Math.min(above ? r.top - dh - 8 : r.bottom + 8, h - dh - 10)) + 'px');
  }
  function paintHomeFavorites() {
    if (!favoriteDialogOpen()) return;
    const list = $('#home-favorite-list'),
      q = ($('#home-favorite-query')?.value || '').trim().toLowerCase();
    const rows = [...favoriteRows, ...studioFavoriteRows()];
    const shown = rows.filter(
      (x) =>
        (favoriteTab === 'all' || x.group === favoriteTab) &&
        (!q || [x.name, x.href, favoriteGroups.find((g) => g[0] === x.group)?.[1]].join(' ').toLowerCase().includes(q))
    );
    $('#home-favorite-count').textContent =
      (favoriteLoading ? '同步中 · ' : favoriteError ? '导航收藏读取失败 · ' : '') + rows.length + ' 项收藏';
    $('#home-favorite-tabs').innerHTML = favoriteGroups
      .map(
        ([k, n]) =>
          `<button type="button" class="pill ${k === favoriteTab ? 'active' : ''}" data-action="home-favorite-tab" data-group="${k}" aria-pressed="${k === favoriteTab}">${n} <small>${rows.filter((x) => k === 'all' || x.group === k).length}</small></button>`
      )
      .join('');
    list.innerHTML = shown.length
      ? shown
          .map((x, i) => {
            const name = esc(x.name),
              group = esc(favoriteGroups.find((g) => g[0] === x.group)?.[1] || ''),
              symbol =
                x.group === 'prompt'
                  ? icon('prompt')
                  : `<span class="favorite-initial" aria-hidden="true">${esc(Array.from(x.name.trim())[0]?.toUpperCase() || '?')}</span>`;
            const body = `<span class="recent-icon" data-favorite-icon="${i}">${symbol}</span><span class="recent-name">${name}</span><small>${group}</small>`;
            return x.href
              ? `<a class="recent-site" href="${esc(x.href)}" target="_blank" rel="noopener noreferrer" title="${name}">${body}</a>`
              : `<a class="recent-site" href="/prompts/?fav=1&amp;q=${encodeURIComponent(x.name)}" title="${name}">${body}</a>`;
          })
          .join('')
      : `<div class="recent-empty">${icon('star')}<strong>${favoriteLoading ? '正在读取收藏…' : q ? '没有匹配的收藏' : '暂无收藏'}</strong><span>${favoriteError ? esc(favoriteError) : '收藏的网站和提示词会在这里显示。'}</span></div>`;
    if (!favoriteLoading)
      $$('[data-favorite-icon]', list).forEach((slot) => {
        const row = shown[Number(slot.dataset.favoriteIcon)],
          candidates = favoriteIconCandidates(row);
        let next = 0;
        const load = () => {
          if (!slot.isConnected || next >= candidates.length) return;
          const src = candidates[next++],
            img = document.createElement('img');
          img.alt = '';
          img.decoding = 'async';
          img.loading = 'lazy';
          img.referrerPolicy = 'no-referrer';
          if (src === row.cover) img.className = 'favorite-cover-thumb';
          img.addEventListener(
            'error',
            () => {
              img.remove();
              load();
            },
            { once: true }
          );
          slot.append(img);
          img.src = src;
        };
        load();
      });
    $('#home-favorite-retry').hidden = !favoriteError;
    positionHomeFavorites();
  }
  async function loadHomeFavorites(token) {
    try {
      const b = await request('/api/data?mode=bootstrap');
      if (token !== favoriteToken || !favoriteDialogOpen()) return;
      const account = b.authenticated === true && b.access === 'admin';
      const ids = new Set(account ? [] : stored('fxnav_guest_favorites_v178', []));
      favoriteIconSites = new Map();
      for (const site of Array.isArray(b.sites) ? b.sites : []) {
        const host = favoriteHost(site?.url);
        if (host && typeof site.id === 'string' && !Number(site.is_deleted)) {
          favoriteIconSites.set('url:' + url(site.url), site);
          const key = 'host:' + host,
            prior = favoriteIconSites.get(key);
          if (!prior || (Number(prior.has_custom_icon) && !Number(site.has_custom_icon))) favoriteIconSites.set(key, site);
        }
      }
      favoriteRows = (Array.isArray(b.sites) ? b.sites : [])
        .filter(
          (x) =>
            x &&
            typeof x.id === 'string' &&
            !Number(x.is_deleted) &&
            url(x.url) &&
            (account ? Number(x.is_favorite) === 1 : ids.has(x.id))
        )
        .map((x) => ({
          key: 'nav_' + x.id,
          group: 'nav',
          id: x.id,
          name: String(x.name || x.domain || x.url),
          href: url(x.url),
          stamp: x.icon_version || x.updated_at || '',
        }));
    } catch (e) {
      if (token !== favoriteToken || !favoriteDialogOpen()) return;
      favoriteError = e.message;
    } finally {
      if (token === favoriteToken && favoriteDialogOpen()) {
        favoriteLoading = false;
        paintHomeFavorites();
      }
    }
  }
  function openHomeFavorites(anchor) {
    closeAppearance();
    favoriteAnchor = anchor;
    favoriteRows = [];
    favoriteIconSites = new Map();
    favoriteTab = 'all';
    favoriteError = '';
    favoriteLoading = true;
    const token = ++favoriteToken;
    dialog(
      '我的收藏',
      `<div class="recent-meta"><span id="home-favorite-count">正在读取…</span><span>PRIVATE NAV / FAVORITES</span></div><label class="search favorite-search">${icon('search')}<input id="home-favorite-query" type="search" autocomplete="off" placeholder="搜索收藏名称或网址…" aria-label="搜索收藏"></label><div class="pills favorite-tabs" id="home-favorite-tabs"></div><div class="recent-grid favorite-grid" id="home-favorite-list" aria-live="polite"></div><button class="btn" type="button" id="home-favorite-retry" data-action="home-favorite-retry" hidden>重试连接</button>`,
      'home-favorites'
    );
    anchor?.setAttribute('aria-expanded', 'true');
    $('#home-favorite-query').addEventListener('input', paintHomeFavorites);
    paintHomeFavorites();
    loadHomeFavorites(token);
  }
  function renderShortcuts() {
    const el = $('#home-shortcuts');
    if (!el) return;
    closeAppearance();
    el.innerHTML =
      shortcutKeys()
        .map((k) => {
          const [, n, h, i] = shortcutOptions.find((o) => o[0] === k);
          return ['nav', 'favorites'].includes(k)
            ? `<button type="button" class="pill" data-action="${k === 'nav' ? 'recent-nav' : 'home-favorites'}" aria-haspopup="dialog" aria-controls="dialog" aria-expanded="${k === 'nav' ? recentDialogOpen() : favoriteDialogOpen()}">${icon(i)} ${n}</button>`
            : `<a class="pill" href="${h}">${icon(i)} ${n}</a>`;
        })
        .join('') +
      appearanceButton() +
      (admin
        ? `<button class="pill shortcut-edit" data-action="shortcuts" title="编辑快捷入口" aria-label="编辑快捷入口" ${cloud ? '' : 'disabled'}>${icon('edit')}</button>`
        : '');
  }
  function editShortcuts() {
    if (!admin || !cloud) return;
    let keys = shortcutKeys();
    dialog(
      '快捷入口',
      `<p class="mini">最多五项。点击添加，使用上下箭头调整顺序。保存后会更新工作台首页。</p><div id="shortcut-list"></div><div id="shortcut-add" class="pills"></div><button class="btn primary" id="save-shortcuts">保存快捷入口</button>`,
      'shortcuts'
    );
    const draw = () => {
      $('#shortcut-list').innerHTML = keys
        .map(
          (k, i) =>
            `<div class="shortcut-row"><span>${shortcutOptions.find((o) => o[0] === k)[1]}</span><button type="button" data-order="${i},-1" ${i === 0 ? 'disabled' : ''} aria-label="上移">↑</button><button type="button" data-order="${i},1" ${i === keys.length - 1 ? 'disabled' : ''} aria-label="下移">↓</button><button type="button" data-drop="${i}" aria-label="移除">×</button></div>`
        )
        .join('');
      $('#shortcut-add').innerHTML = shortcutOptions
        .filter((o) => !keys.includes(o[0]))
        .map(
          (o) => `<button class="pill" data-add-shortcut="${o[0]}" ${keys.length >= 5 ? 'disabled' : ''}>＋ ${o[1]}</button>`
        )
        .join('');
      $$('[data-order]').forEach(
        (b) =>
          (b.onclick = () => {
            const [i, d] = b.dataset.order.split(',').map(Number);
            [keys[i], keys[i + d]] = [keys[i + d], keys[i]];
            draw();
          })
      );
      $$('[data-drop]').forEach(
        (b) =>
          (b.onclick = () => {
            keys.splice(+b.dataset.drop, 1);
            draw();
          })
      );
      $$('[data-add-shortcut]').forEach(
        (b) =>
          (b.onclick = () => {
            if (keys.length < 5) keys.push(b.dataset.addShortcut);
            draw();
          })
      );
    };
    draw();
    $('#save-shortcuts').onclick = async (e) => {
      e.currentTarget.disabled = true;
      try {
        await mutate('preference', 'home_shortcuts', { shortcuts: keys });
        renderShortcuts();
        closeDialog();
        notify('快捷入口已保存');
      } catch (e) {
        notify(e.message);
      } finally {
        const b = $('#save-shortcuts');
        if (b) b.disabled = false;
      }
    };
  }
  // Homepage uses the same authoritative snapshot and ordering as the two workbench grids.
  let refreshHomeSlides = () => {};
  function signalHomeSlides() {
    put('fxstudio_home_cover_revision', `${Date.now()}-${Math.random()}`);
  }
  function catalogCover(x) {
    const c = cover(x.cover);
    return c.startsWith('/api/studio?mode=cover&') && /kind=(tool|resource)&/.test(c) && !c.endsWith('&access=public')
      ? c + '&access=public'
      : c;
  }
  function homeCoverSlides() {
    return ['tool', 'resource'].flatMap((k) =>
      ordered(k)
        .slice(0, 4)
        .map((x) => ({
          key: k + ':' + x.id,
          title: String(x.title || '未命名'),
          category: String(x.category || 'WEB LINK'),
          label: k === 'tool' ? 'DESIGN TOOLS' : 'CREATIVE RESOURCES',
          href: url(x.url) || paths[k === 'tool' ? 'utilities' : 'resource'],
          image: catalogCover(x),
          gradient: defaultCoverGradient(x),
        }))
    );
  }
  function initSlides() {
    let card = $('#feature');
    const visual = $('.visual'),
      controlBox = $('.slide-controls'),
      progress = $('.visual-progress'),
      motion = matchMedia('(prefers-reduced-motion: reduce)');
    const desc = $('#feature-desc'),
      count = $('#feature-index'),
      total = $('.visual-total'),
      label = $('#feature-label');
    const duration = 5000,
      transitionDuration = 800,
      transitionEase = 'cubic-bezier(.22, .61, .36, 1)';
    let slides = [],
      signature = '',
      idx = 0,
      animation = null,
      pointerHeld = false,
      focusHeld = false,
      requestId = 0,
      shown = null,
      shownScope = 'none',
      shownImage = null,
      shownLayer = null,
      transition = null,
      scope = 'none',
      cache = new Map();
    function syncPause() {
      if (!animation) return;
      if (
        document.hidden ||
        pointerHeld ||
        focusHeld ||
        document.documentElement.classList.contains('studio-booting') ||
        document.documentElement.classList.contains('studio-entering')
      )
        animation.pause();
      else animation.play();
    }
    function stop() {
      if (animation) {
        animation.cancel();
        animation = null;
      }
    }
    function preload(src) {
      if (!src) return Promise.resolve(null);
      if (cache.has(src)) return cache.get(src);
      const task = new Promise((resolve) => {
        const img = new Image();
        img.className = 'feature-cover-image';
        img.alt = '';
        img.decoding = 'async';
        img.draggable = false;
        let settled = false;
        const finish = (value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          img.onload = img.onerror = null;
          resolve(value);
        };
        const timer = setTimeout(() => finish(null), 12000);
        img.onerror = () => finish(null);
        img.onload = async () => {
          try {
            if (img.decode) await img.decode();
            finish(img.naturalWidth ? img : null);
          } catch {
            finish(null);
          }
        };
        img.src = src;
      });
      cache.set(src, task);
      return task;
    }
    // A transition owns at most two complete cards. Settle to the committed incoming card
    // before another selection, including rapid clicks and permission changes.
    function settleTransition() {
      if (!transition) return;
      const t = transition;
      transition = null;
      t.animations.forEach((a) => a.cancel());
      t.outgoing.remove();
      t.resolve();
    }
    function clearCard(message) {
      settleTransition();
      shownLayer?.remove();
      shownLayer = null;
      shown = null;
      shownScope = 'none';
      shownImage = null;
      card.removeAttribute('href');
      card.removeAttribute('target');
      card.removeAttribute('rel');
      card.removeAttribute('aria-label');
      card.style.background = '';
      card.classList.remove('has-cover');
      card.append(desc);
      desc.hidden = false;
      desc.textContent = message;
      count.textContent = '00';
      label.textContent = 'PRIVATE NAV';
    }
    function makeLayer(s, img) {
      const layer = document.createElement('div');
      layer.className = 'feature-cover-layer';
      layer.setAttribute('aria-hidden', 'true');
      if (img) {
        layer.classList.add('is-image');
        const coverImg = img.cloneNode(false);
        coverImg.className = 'feature-cover-image';
        coverImg.alt = '';
        coverImg.decoding = 'async';
        coverImg.draggable = false;
        layer.append(coverImg);
      } else {
        layer.style.background = s.gradient;
        const top = document.createElement('span'),
          title = document.createElement('h2'),
          sub = document.createElement('span'),
          ring = document.createElement('span');
        top.className = 'micro';
        top.textContent = s.label;
        title.textContent = s.title;
        sub.className = 'sub';
        sub.textContent = s.category;
        ring.className = 'ring';
        layer.append(top, title, sub, ring);
      }
      return layer;
    }
    function updateSlideWindow(direction = 0) {
      const n = slides.length,
        buttons = $$('[data-slide]', controlBox);
      const windowIndices = n > 2 ? [(idx + n - 1) % n, idx, (idx + 1) % n] : slides.map((_, i) => i);
      const animate = direction !== 0 && !motion.matches && !document.hidden && controlBox.getClientRects().length > 0;
      const previous = buttons.map((b) => ({
        index: Number(b.dataset.slide),
        active: b.classList.contains('on'),
        color: getComputedStyle(b.firstElementChild).backgroundColor,
      }));
      buttons.forEach((b, j) => {
        const i = windowIndices[j];
        if (i === undefined) return;
        const mark = b.firstElementChild;
        mark.getAnimations().forEach((a) => a.cancel());
        b.dataset.slide = String(i);
        b.classList.toggle('on', idx === i);
        b.setAttribute('aria-pressed', String(idx === i));
        b.setAttribute('aria-label', `展示 ${i + 1}：${slides[i].title}`);
        if (!animate) return;
        // The previous/next marks enter from the correct side; the old active capsule
        // shrinks into its neighbouring dot while the new dot grows into the capsule.
        const from = n > 2 ? j + direction : j,
          old = previous[from],
          matched = old?.index === i;
        const endActive = i === idx,
          endWidth = endActive ? 18 : 7;
        const startWidth = matched && old.active ? 18 : 7;
        const shift = n > 2 ? direction * 25 : 0;
        const endColor = getComputedStyle(mark).backgroundColor;
        mark.animate(
          [
            {
              transform: `translateX(${shift}px) scaleX(${startWidth / endWidth})`,
              opacity: matched ? (old.active ? 1 : 0.45) : 0,
              backgroundColor: matched ? old.color : endColor,
            },
            { transform: 'translateX(0) scaleX(1)', opacity: endActive ? 1 : 0.45, backgroundColor: endColor },
          ],
          { duration: 580, easing: 'cubic-bezier(.22,.75,.22,1)' }
        );
      });
    }
    function syncControls(direction = 0) {
      count.textContent = String(idx + 1).padStart(2, '0');
      label.textContent = shown.label;
      updateSlideWindow(direction);
      const bars = $$('.visual-progress span', progress);
      bars.forEach((b, j) => {
        b.classList.toggle('past', j < idx);
        b.classList.toggle('current', j === idx);
      });
      if (motion.matches || slides.length < 2) return;
      animation = bars[idx].firstElementChild.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
        duration,
        easing: 'linear',
        fill: 'forwards',
      });
      const current = animation;
      current.onfinish = () => {
        if (animation === current) go(idx + 1);
      };
      syncPause();
    }
    async function go(i) {
      stop();
      const token = ++requestId;
      if (!slides.length) return;
      const target = (i + slides.length) % slides.length,
        s = slides[target],
        targetScope = scope;
      // Keep the current decoded cover on screen until the requested cover is ready.
      const img = await preload(s.image);
      if (motion.matches) settleTransition();
      if (transition) await transition.done;
      if (token !== requestId || slides[target] !== s || scope !== targetScope || !card.isConnected) return;
      // Move the entire tilted card, including its rim, shadow and sheen, not its image.
      const sameVisual =
        shownLayer &&
        (img
          ? shownImage === img
          : !shownImage &&
            shown?.key === s.key &&
            shown.title === s.title &&
            shown.category === s.category &&
            shown.label === s.label &&
            shown.gradient === s.gradient);
      if (!sameVisual) {
        const outgoing = shownLayer ? card : null,
          incoming = makeLayer(s, img);
        const animate =
          outgoing &&
          !motion.matches &&
          !document.hidden &&
          !document.documentElement.classList.contains('studio-booting') &&
          !document.documentElement.classList.contains('studio-entering');
        let restoreFocus = false;
        if (outgoing) {
          restoreFocus = document.activeElement === outgoing;
          card = document.createElement('a');
          card.className = 'visual-card';
          outgoing.removeAttribute('id');
          outgoing.inert = true;
          outgoing.setAttribute('aria-hidden', 'true');
          outgoing.removeAttribute('href');
          card.id = 'feature';
          visual.insertBefore(card, controlBox);
        }
        card.append(incoming);
        desc.hidden = true;
        card.style.background = '';
        // Image covers use one rounded clip without a contrasting backing or rim.
        card.classList.toggle('has-cover', !!img);
        shownLayer = incoming;
        shownImage = img;
        if (animate) {
          // Resolve the existing responsive resting angle (desktop -7°, mobile -6°).
          const matrix = new DOMMatrixReadOnly(getComputedStyle(card).transform);
          const angle = (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI;
          const appleTouch =
            /iPad|iPhone|iPod/.test(navigator.userAgent) ||
            (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 0);
          // iPadOS desktop-mode UA still has touch points. Keep the tilt in 2D on Apple touch devices.
          const pose = (x, y, r, tilt, scale) =>
            appleTouch
              ? `translate(${x}px,${y}px) rotate(${angle + r}deg) scale(${scale})`
              : `perspective(900px) translate3d(${x}px,${y}px,0) rotate(${angle + r}deg) rotateY(${tilt}deg) scale(${scale})`;
          const rest = pose(0, 0, 0, 0, 1),
            opts = { duration: transitionDuration, easing: transitionEase, fill: 'both' };
          const animations = [
            card.animate(
              [
                { opacity: 0, transform: pose(30, 8, 4, -9, 0.94) },
                { opacity: 1, transform: rest, offset: 0.82 },
                { opacity: 1, transform: rest },
              ],
              opts
            ),
            outgoing.animate(
              [
                { opacity: 1, transform: rest },
                { opacity: 1, transform: pose(-8, -2, -0.8, 2, 0.99), offset: 0.24 },
                { opacity: 0, transform: pose(-30, -8, -3, 8, 0.96) },
              ],
              opts
            ),
          ];
          let resolve;
          const done = new Promise((r) => {
            resolve = r;
          });
          const t = { outgoing, animations, done, resolve };
          transition = t;
          animations[0].onfinish = () => {
            if (transition === t) settleTransition();
          };
        } else outgoing?.remove();
        if (restoreFocus) {
          card.tabIndex = 0;
          card.focus({ preventScroll: true });
          card.removeAttribute('tabindex');
        }
      }
      card.href = s.href;
      card.target = '_blank';
      card.rel = 'noopener noreferrer';
      card.setAttribute('aria-label', '打开 ' + s.title);
      const direction =
        shown && target !== idx
          ? i < 0 || (target === (idx + slides.length - 1) % slides.length && i !== idx + 1)
            ? -1
            : 1
          : 0;
      idx = target;
      shown = s;
      shownScope = targetScope;
      syncControls(direction);
    }
    refreshHomeSlides = () => {
      const next = homeCoverSlides(),
        nextScope = snapshotScope,
        nextSignature = JSON.stringify([nextScope, next]);
      if (nextSignature === signature && next.length) return;
      stop();
      settleTransition();
      ++requestId;
      const previous = shown?.key;
      scope = nextScope;
      slides = next;
      signature = nextSignature;
      // Release obsolete images and never retain a cover across a permission change.
      const sources = new Set(slides.map((s) => s.image));
      for (const src of cache.keys()) if (!sources.has(src) || shownScope !== scope) cache.delete(src);
      if (shownScope !== scope || !slides.some((s) => s.key === previous)) clearCard('正在同步封面…');
      const arrow = (step) =>
        `<button type="button" class="slide-arrow" data-slide-step="${step}" aria-label="${step < 0 ? '上一张' : '下一张'}"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${step < 0 ? 'M10 3.5 5.5 8 10 12.5' : 'M6 3.5 10.5 8 6 12.5'}"/></svg></button>`;
      controlBox.innerHTML =
        slides.length > 1
          ? arrow(-1) +
            '<div class="slide-track">' +
            slides
              .slice(0, 3)
              .map(
                (_, i) =>
                  `<button type="button" class="slide-dot" data-slide="${i}" aria-pressed="false"><span class="slide-mark" aria-hidden="true"></span></button>`
              )
              .join('') +
            '</div>' +
            arrow(1)
          : '';
      progress.innerHTML = slides.map(() => '<span><i></i></span>').join('');
      total.textContent = '/ ' + String(slides.length).padStart(2, '0');
      if (!slides.length) {
        clearCard(
          scope !== 'none' ? '暂无设计工具或创意资源' : cloudState === 'offline' ? '云端暂不可用' : '等待同步工作台封面'
        );
        return;
      }
      const retained = slides.findIndex((s) => s.key === previous);
      const target = retained < 0 ? 0 : retained;
      // Start the requested cover first, then warm all remaining covers once per snapshot.
      preload(slides[target].image);
      for (const s of slides) preload(s.image);
      idx = target;
      updateSlideWindow();
      if (shown) count.textContent = String(idx + 1).padStart(2, '0');
      go(target);
    };
    controlBox.addEventListener('click', (e) => {
      const step = e.target.closest('[data-slide-step]');
      if (step) {
        go(idx + Number(step.dataset.slideStep));
        return;
      }
      const b = e.target.closest('[data-slide]');
      if (b) go(Number(b.dataset.slide));
    });
    visual.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'touch') {
        pointerHeld = true;
        syncPause();
      }
    });
    visual.addEventListener('pointerleave', () => {
      pointerHeld = false;
      syncPause();
    });
    visual.addEventListener('focusin', (e) => {
      focusHeld = e.target.matches(':focus-visible');
      syncPause();
    });
    visual.addEventListener('focusout', () => {
      queueMicrotask(() => {
        focusHeld = visual.contains(document.activeElement) && document.activeElement.matches(':focus-visible');
        syncPause();
      });
    });
    document.addEventListener('visibilitychange', syncPause);
    document.addEventListener('studio:entered', syncPause, { once: true });
    if (motion.addEventListener) motion.addEventListener('change', () => go(idx));
    else motion.addListener(() => go(idx));
    refreshHomeSlides();
  }
  const pageNames = {
    prompts: ['PROMPT / AI COMMANDS', 'AI指令库', '整理、收藏与复用常用 AI 指令。'],
    utilities: ['UTILITIES / LINKS', '设计工具', '收藏常用设计网站，点击直达。'],
    time: ['DESIGN / ARCHIVE', '探索记录线', '记录每一次升级的版本号与修改内容。'],
    resource: ['RESOURCES / CREATIVE LIBRARY', '创意资源', '从字体到规范，从灵感到实用资源。'],
  };
  function pageShell() {
    if (kind === 'prompt') {
      promptShell();
      return;
    }
    const [en, title, sub] = pageNames[page];
    document.title = title + ' · 私人导航 ' + BUILD_VERSION;
    $('#main').className = 'page' + (['utilities', 'resource'].includes(page) ? ' catalog-page' : '');
    if (page === 'time') {
      $('#main').innerHTML =
        `<section class="page-head release-page-head"><div><div class="eyebrow"><span class="dot"></span> ${en}</div><h1>${title}</h1><p>${sub}</p></div></section><section class="release-overview"><div class="release-current" id="release-current"><span>RUNNING VERSION</span><strong>${BUILD_VERSION}</strong><small>当前运行版本</small></div><div class="release-storage-note"><span class="dot"></span>仅保存文字记录 · D1 最多5条 · 不存储附件</div></section><div class="release-toolbar"><label class="search page-search-box" for="page-search">${icon('search')}<input type="text" id="page-search" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="搜索版本号或修改内容…" aria-label="搜索版本记录" value="${esc(query)}"></label><div class="release-actions" id="admin-tools"></div></div><div class="release-meta"><span class="count" id="count"></span><span>当前版本优先 · 最近记录</span></div><div id="notice" class="notice release-notice"></div><div id="grid" class="release-list"></div>`;
    } else {
      $('#main').innerHTML =
        `<section class="page-head"><div><div class="eyebrow"><span class="dot"></span> ${en}</div><h1>${title}</h1><p>${sub}</p></div></section><div class="page-filterbar"><div class="tabs" id="tabs"></div><label class="search page-search-box" for="page-search">${icon('search')}<input type="text" id="page-search" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="输入关键词搜索…" aria-label="搜索${title}" value="${esc(query)}"></label></div><div class="toolbar catalog-normal-toolbar"><div class="left"><span class="count" id="count"></span><button class="btn" data-action="favorites" id="fav-filter">${icon('star')} 我的收藏</button></div><div class="right" id="admin-tools"></div></div><div id="move-toolbar" hidden></div><div id="notice" class="notice"></div><div id="grid"></div>`;
    }
    const field = $('#page-search');
    let pendingFrame = 0;
    const update = () => {
      const next = field.value;
      if (next === query) return;
      query = next;

      if (['utilities', 'resource'].includes(page)) catalogPage = 1;
      moveSelection.clear();
      if (!pendingFrame)
        pendingFrame = requestAnimationFrame(() => {
          pendingFrame = 0;
          if (field.isConnected) renderGrid();
        });
    };
    field.addEventListener('input', (e) => {
      if (!e.isComposing) update();
    });
    field.addEventListener('compositionend', update);
    renderGrid();
  }
  function customCategories(k = kind) {
    const categories = visiblePreference('categories_' + k)?.categories;
    return (Array.isArray(categories) ? categories : []).filter((c) => typeof c === 'string' && c && c !== '全部');
  }
  async function saveCategories(list, k = kind, expected) {
    return mutate('preference', 'categories_' + k, { categories: list }, 'save', expected);
  }
  async function renameStudioCategories(k, list, renames, version) {
    const result = await submitStudioChange(
      { op: 'rename-categories', kind: k, version, categories: list, renames },
      ({ items }) => {
        if (!Array.isArray(items) || !items.some((x) => x.kind === 'preference' && x.id === 'categories_' + k))
          throw new Error('云端未确认分类修改，请刷新核对');
        return items;
      },
      '正在保存分类及所属内容'
    );
    return result.count;
  }
  function categoryManager() {
    if (!admin || !cloud) {
      account();
      return;
    }
    const k = kind,
      canRename = ['tool', 'prompt', 'resource'].includes(k),
      original = [...customCategories(k)];
    let list = original.map((name) => ({ name, original: name })),
      editing = -1;
    const version = items.find((x) => x.kind === 'preference' && x.id === 'categories_' + k)?.version || 0;
    dialog(
      '分类管理',
      `<form id="category-form" class="category-editor"><p class="notice">${canRename ? '拖动名称或使用上下箭头调整显示顺序。修改名称会同步更新分类内的内容；移除分类不会删除内容。' : '只显示自己创建的分类。移除分类不会删除其中的内容，仍可在“全部”查看。'}</p><div class="row"><input type="text" id="category-name" maxlength="40" placeholder="输入分类名称" aria-label="分类名称"><button type="button" class="btn" id="category-add">${icon('plus')} 添加</button></div><div id="category-list"></div><p id="category-error" class="notice" role="alert"></p><div class="row link-editor-actions"><button type="button" class="btn" data-action="close">取消</button><button class="btn primary" type="submit">保存分类</button></div></form>`,
      'link-editor'
    );
    const form = $('#category-form'),
      error = $('#category-error', form),
      field = $('#category-name', form),
      valid = (name, i) =>
        name &&
        name !== '全部' &&
        name.length <= 40 &&
        !list.some((x, j) => j !== i && x.name === name) &&
        !original.some((n) => n === name && n !== list[i]?.original);
    function apply() {
      if (editing < 0) return true;
      const name = $('#category-rename', form).value.trim();
      if (!valid(name, editing)) {
        error.textContent = '请输入未重复的分类名称（最多40字）。';
        $('#category-rename', form).focus();
        return false;
      }
      list[editing].name = name;
      editing = -1;
      error.textContent = '';
      return true;
    }
    function render() {
      $('#category-list', form).innerHTML = list.length
        ? list
            .map(
              (c, i) =>
                `<div class="category-row${editing === i ? ' is-editing' : ''}" data-cat-row="${i}">${editing === i ? `<input type="text" id="category-rename" maxlength="40" aria-label="修改分类名称" value="${esc(c.name)}">` : `<span class="category-row-name" draggable="true" data-cat-drag="${i}" title="拖动调整分类顺序">${esc(c.name)}</span>`}<div class="category-row-actions"><button type="button" class="iconbtn cat-order" data-cat-up="${i}" aria-label="上移 ${esc(c.name)}" ${i===0 ? 'disabled' : ''}>↑</button><button type="button" class="iconbtn cat-order" data-cat-down="${i}" aria-label="下移 ${esc(c.name)}" ${i===list.length-1 ? 'disabled' : ''}>↓</button>${canRename ? (editing === i ? `<button type="button" class="iconbtn category-apply" data-cat-apply aria-label="确认修改">${icon('check')}</button><button type="button" class="iconbtn" data-cat-cancel aria-label="取消修改">${icon('close')}</button>` : `<button type="button" class="iconbtn" data-cat-edit="${i}" aria-label="编辑 ${esc(c.name)}">${icon('edit')}</button>`) : ''}<button type="button" class="iconbtn" data-cat-remove="${i}" aria-label="移除 ${esc(c.name)}">${icon('trash')}</button></div></div>`
            )
            .join('')
        : '<div class="empty">还没有自定义分类</div>';
      function reorder(from, to) {
        if (from === to || to < 0 || to >= list.length || !apply()) return;
        list.splice(to, 0, list.splice(from, 1)[0]);
        render();
      }
      $$('[data-cat-up]', form).forEach(b=>b.onclick=()=>reorder(+b.dataset.catUp,+b.dataset.catUp-1));
      $$('[data-cat-down]', form).forEach(b=>b.onclick=()=>reorder(+b.dataset.catDown,+b.dataset.catDown+1));
      let dragging = -1;
      $$('[data-cat-drag]', form).forEach(el=>{
        el.ondragstart=e=>{dragging=+el.dataset.catDrag; e.dataTransfer.effectAllowed='move'; e.dataTransfer.setData('text/plain',el.dataset.catDrag);};
        el.ondragend=()=>{dragging=-1; $$('.cat-drop',form).forEach(x=>x.classList.remove('cat-drop'));};
      });
      $$('[data-cat-row]',form).forEach(row=>{
        row.ondragover=e=>{if(dragging>=0){e.preventDefault(); row.classList.add('cat-drop');}};
        row.ondragleave=()=>row.classList.remove('cat-drop');
        row.ondrop=e=>{if(dragging>=0){e.preventDefault(); const from=dragging; dragging=-1; reorder(from,+row.dataset.catRow);}};
      });
      $$('[data-cat-edit]', form).forEach(
        (b) =>
          (b.onclick = () => {
            if (!apply()) return;
            editing = +b.dataset.catEdit;
            render();
            const input = $('#category-rename', form);
            input.focus();
            input.select();
          })
      );
      $('[data-cat-apply]', form)?.addEventListener('click', () => {
        if (apply()) render();
      });
      $('[data-cat-cancel]', form)?.addEventListener('click', () => {
        editing = -1;
        error.textContent = '';
        render();
      });
      $('#category-rename', form)?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          if (apply()) render();
        }
        if (e.key === 'Escape' && !e.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          editing = -1;
          error.textContent = '';
          render();
        }
      });
      $$('[data-cat-remove]', form).forEach(
        (b) =>
          (b.onclick = () => {
            const i = +b.dataset.catRemove;
            if (editing !== i && !apply()) return;
            editing = -1;
            list.splice(i, 1);
            error.textContent = '';
            render();
          })
      );
    }
    function add() {
      if (!apply()) return;
      const name = field.value.trim();
      if (!valid(name, -1) || list.length >= 60) {
        error.textContent = '请输入未重复的分类名称（最多60个分类）。';
        render();
        return;
      }
      list.push({ name, original: null });
      field.value = '';
      error.textContent = '';
      render();
    }
    $('#category-add', form).onclick = add;
    field.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        add();
      }
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (moveBusy || !apply()) return;
      render();
      const names = list.map((x) => x.name),
        renames = list.filter((x) => x.original && x.original !== x.name).map((x) => ({ from: x.original, to: x.name }));
      const controls = $$('button,input', $('#dialog'));
      controls.forEach((x) => (x.disabled = true));
      moveBusy = true;
      try {
        let count = 0;
        if (renames.length) count = await renameStudioCategories(k, names, renames, version);
        else await saveCategories(names, k, version);
        const renamed = renames.find((x) => x.from === tab);
        if (renamed) tab = renamed.to;
        moveBusy = false;
        closeDialog();
        renderTabs();
        renderGrid();
        notify(renames.length ? `分类已修改，${count} 项内容已同步` : '分类已保存');
        if (renames.length) refresh({ quiet: true, force: true });
      } catch (err) {
        error.textContent = err.message + (err.status === 409 ? '；请关闭窗口后重新打开分类管理。' : '');
      } finally {
        moveBusy = false;
        controls.forEach((x) => (x.disabled = false));
      }
    };
    render();
  }
  // One adaptive category strip for all three library pages. Original indices remain stable.
  let categoryObserver;
  function layoutCategoryTabs() {
    const strip = $('#tabs .category-strip'), more = $('#tabs .category-more');
    if (!strip || !more) return;
    const buttons = $$('.category-inline', strip), panel = $('.category-overflow', more), trigger = $('.category-more-trigger', more);
    const wasOpen = more.open, focused = document.activeElement;
    buttons.forEach(b => b.hidden = false);
    more.hidden = false;
    trigger.textContent = '更多 ' + buttons.length;
    const gap = parseFloat(getComputedStyle(strip).columnGap) || 0;
    const available = strip.clientWidth;
    const widths = buttons.map(b => b.getBoundingClientRect().width);
    const total = widths.reduce((a,b)=>a+b,0) + Math.max(0, buttons.length-1)*gap;
    if (total <= available + .25) {
      more.open = false; more.hidden = true; panel.replaceChildren(); delete panel.dataset.signature; return;
    }
    const budget = Math.max(0, available - trigger.getBoundingClientRect().width - gap - 1);
    let used = 0;
    const shown = new Set();
    const active = buttons.findIndex(b => b.classList.contains('active'));
    const priority = [...new Set([0, active, ...buttons.map((_,i)=>i)])].filter(i=>i>=0);
    for (const i of priority) {
      const need = widths[i] + (shown.size ? gap : 0);
      if (used + need <= budget) { shown.add(i); used += need; }
    }
    const hidden = buttons.filter((b,i)=>{ b.hidden = !shown.has(i); return b.hidden; });
    trigger.textContent = '更多 ' + hidden.length;
    trigger.setAttribute('aria-label', '更多分类，' + hidden.length + ' 项');
    const hiddenActive = hidden.find(b=>b.classList.contains('active'));
    trigger.classList.toggle('has-active', !!hiddenActive);
    trigger.title = hiddenActive ? '当前分类：' + hiddenActive.textContent : '展开更多分类';
    const stripRect = strip.getBoundingClientRect();
    const panelWidth = Math.min(innerWidth - 32, innerWidth <= 760 ? 260 : 320);
    panel.style.left = Math.max(0, Math.min(trigger.getBoundingClientRect().right - stripRect.left - panelWidth, innerWidth - stripRect.left - panelWidth - 8)) + 'px';
    const signature = hidden.map(b=>b.dataset.tab).join(',');
    if (panel.dataset.signature !== signature) {
      panel.dataset.signature = signature;
      panel.replaceChildren(...hidden.map(b=>{const clone=b.cloneNode(true); clone.classList.remove('category-inline'); clone.hidden=false; return clone;}));
    }
    more.open = wasOpen;
    if (focused?.classList.contains('category-inline') && focused.hidden) trigger.focus({preventScroll:true});
  }
  function renderTabs() {
    const host = $('#tabs');
    if (!kind || !host) return;
    cats[kind] = ['全部', ...customCategories()];
    if (!cats[kind].includes(tab)) tab = '全部';
    host.innerHTML = `<div class="category-strip">${cats[kind].map((c,i)=>
      `<button type="button" class="tab category-inline ${tab === c ? 'active' : ''}" data-tab="${i}" aria-pressed="${tab === c}" title="${esc(c)}">${esc(c)}</button>`).join('')}<details class="category-more" hidden><summary class="btn category-more-trigger">更多</summary><div class="category-overflow" role="group" aria-label="更多分类"></div></details></div>` +
      (admin ? `<button type="button" class="btn category-manage" data-action="categories" ${cloud ? '' : 'disabled'}>${icon('plus')} 分类管理</button>` : '');
    categoryObserver?.disconnect();
    layoutCategoryTabs();
    if (typeof ResizeObserver !== 'undefined') {
      let width = host.querySelector('.category-strip').clientWidth;
      categoryObserver = new ResizeObserver(()=>{
        const next = host.querySelector('.category-strip')?.clientWidth;
        if (next !== undefined && next !== width) { width = next; layoutCategoryTabs(); }
      });
      categoryObserver.observe(host.querySelector('.category-strip'));
    }
  }
  document.addEventListener('click', e => {
    const more = $('#tabs .category-more[open]');
    if (more && !more.contains(e.target)) more.open = false;
  });
  document.addEventListener('keydown', e => {
    const more = $('#tabs .category-more[open]');
    if (more && e.key === 'Escape') { more.open = false; $('summary', more).focus({preventScroll:true}); }
  });
  function changeTab(c) {
    promptPage = 1;
    moveSelection.clear();
    tab = c || '全部';
    onlyFav = false;
    catalogPage = 1;
    renderGrid();
  }
  const match = (x) =>
    !query ||
    [x.title, x.url, x.description, x.category, x.label, x.license, x.font, ...(x.tags || [])].some((v) =>
      String(v || '')
        .toLowerCase()
        .includes(query.toLowerCase().trim())
    );
  const orderable = () => ['tool', 'resource'].includes(kind);
  function ordered(k) {
    const list = all(k),
      ids = visiblePreference('order_' + k)?.ids;
    if (!Array.isArray(ids)) return list;
    const rank = new Map(ids.map((id, i) => [id, i]));
    return list.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || 0);
  }
  glyph.reorder = 'M8 3v18m-4-4 4 4 4-4M16 21V3m-4 4 4-4 4 4';
  let catalogResizeFrame = 0;
  addEventListener(
    'resize',
    () => {
      if (!['tool', 'resource'].includes(kind) || catalogResizeFrame) return;
      catalogResizeFrame = requestAnimationFrame(() => {
        catalogResizeFrame = 0;
        const next = catalogPageSizeForViewport();
        if (next !== catalogPageSize) {
          catalogPageSize = next;
          catalogPage = 1;
          renderGrid();
        }
      });
    },
    { passive: true }
  );
  function catalogPageTokens(current, total, compact = false, tight = false) {
    const windowSize = tight ? (current <= 2 || current >= total - 1 ? 2 : 1) : compact ? 3 : 5;
    if (total <= (compact ? 5 : 7)) return Array.from({ length: total }, (_, i) => i + 1);
    let start = Math.max(1, current - Math.floor(windowSize / 2)),
      end = Math.min(total, start + windowSize - 1);
    start = Math.max(1, end - windowSize + 1);
    const tokens = [];
    if (start > 1) {
      tokens.push(1);
      if (start > 2) tokens.push('gap');
    }
    for (let n = start; n <= end; n++) tokens.push(n);
    if (end < total) {
      if (end < total - 1) tokens.push('gap');
      tokens.push(total);
    }
    return tokens;
  }
  function catalogPaginationMarkup(total, current, totalPages, pageSize) {
    const from = (current - 1) * pageSize + 1,
      to = Math.min(current * pageSize, total);
    const compact = matchMedia('(max-width:760px)').matches,
      tight = matchMedia('(max-width:360px)').matches;
    const tokens = catalogPageTokens(current, totalPages, compact, tight);
    const numbers = tokens
      .map((token) =>
        token === 'gap'
          ? '<span class="release-page-gap" aria-hidden="true">···</span>'
          : `<button type="button" class="release-page-btn release-page-number" data-action="catalog-page" data-page="${token}" ${token === current ? 'aria-current="page" aria-label="第 ' + token + ' 页，当前页"' : 'aria-label="第 ' + token + ' 页"'}>${token}</button>`
      )
      .join('');
    const fmt = (n) => String(n).padStart(2, '0');
    return `<nav class="release-pagination catalog-pagination" aria-label="${kind === 'tool' ? '设计工具' : '创意资源'}分页"><div class="release-pagination-summary" aria-live="polite"><span>显示 <b>${fmt(from)}–${fmt(to)}</b></span><i></i><span>共 <b>${fmt(total)}</b> 项</span></div><div class="release-pagination-controls"><button type="button" class="release-page-btn release-page-direction release-page-prev" data-action="catalog-page" data-page="prev" aria-label="上一页" title="上一页" ${current <= 1 ? 'disabled' : ''}><span class="release-page-arrow">${icon('arrow')}</span><span class="release-page-direction-label">上一页</span></button><div class="release-page-numbers">${numbers}</div><button type="button" class="release-page-btn release-page-direction release-page-next" data-action="catalog-page" data-page="next" aria-label="下一页" title="下一页" ${current >= totalPages ? 'disabled' : ''}><span class="release-page-direction-label">下一页</span><span class="release-page-arrow">${icon('arrow')}</span></button></div></nav>`;
  }
  function renderReleaseGrid() {
    const grid = $('#grid');
    if (!grid) return;
    grid.className = 'release-list';
    moveMode = false;
    moveSelection.clear();
    const currentVersion = BUILD_VERSION,
      canManage = admin && cloud && snapshotScope === 'admin';
    const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
    const recent = all('release').sort((a, b) =>
      Number(b.releaseVersion === currentVersion) - Number(a.releaseVersion === currentVersion) ||
      String(b.releaseDate || '').localeCompare(String(a.releaseDate || '')) ||
      collator.compare(String(b.releaseVersion || ''), String(a.releaseVersion || '')) ||
      String(b.id).localeCompare(String(a.id))
    ).slice(0, RELEASE_HISTORY_LIMIT);
    const data = recent.filter((x) => !query || [x.releaseVersion, x.releaseDate, x.changes, x.note].some((v) =>
      String(v || '').toLowerCase().includes(query.toLowerCase().trim())
    ));
    $('#release-current').innerHTML =
      `<span>RUNNING VERSION</span><strong>${currentVersion}</strong><small>当前运行版本 · 本次部署</small>`;
    $('#count').textContent = `${data.length} 条版本记录${query ? ' · 搜索结果' : ''}`;
    $('#admin-tools').innerHTML = canManage
      ? `<button class="btn" data-action="refresh">${icon('refresh')} 刷新</button><button class="btn primary" data-action="new">${icon('plus')} 新增版本</button>`
      : admin
        ? `<button class="btn" data-action="refresh">${icon('refresh')} 重试连接</button>`
        : `<button class="btn" data-action="account">${icon('lock')} 管理员登录</button>`;
    $('#notice').textContent = canManage
      ? '每条记录仅保存版本号、升级日期、修改内容和备注；最多保留5条。'
      : admin
        ? '云端连接中断，当前记录只读显示。'
        : '版本记录为只读展示，仅显示已发布的文字更新记录。';
    if (snapshotScope === 'none') {

      grid.innerHTML =
        cloudState === 'offline'
          ? '<div class="release-empty"><strong>暂时无法读取云端版本记录</strong><span>请检查网络后重试。</span></div>'
          : '<div class="release-empty"><span class="studio-data-spinner" aria-hidden="true"></span><strong>正在同步版本记录</strong><span>正在读取 D1 文字记录。</span></div>';
      return;
    }
    if (!data.length) {

      grid.innerHTML = query
        ? '<div class="release-empty"><strong>没有匹配的版本记录</strong><span>试试版本号，例如 V22.02。</span></div>'
        : canManage
          ? '<div class="release-empty"><strong>暂无版本记录</strong><span>可以新增第一条版本记录。</span><button class="btn primary" data-action="new">' +
            icon('plus') +
            ' 新增版本</button></div>'
          : admin
            ? '<div class="release-empty"><strong>云端连接中断</strong><span>连接恢复后即可管理版本记录。</span></div>'
            : '<div class="release-empty"><strong>暂无版本记录</strong><span>管理员发布更新记录后，会显示在这里。</span></div>';
      return;
    }
    const cards = data
      .map((x) => {
        const id = esc(x.id),
          version = esc(x.releaseVersion || ''),
          date = esc(x.releaseDate || ''),
          isCurrent = x.releaseVersion === currentVersion;
        const lines = String(x.changes || '')
          .split(/\r?\n/)
          .map((v) => v.trim())
          .filter(Boolean);
        return `<article class="release-card ${isCurrent ? 'is-current' : ''}"><div class="release-card-version"><span class="release-version">${version}</span>${isCurrent ? '<span class="release-current-tag">当前版本</span>' : ''}<time datetime="${date}">${date}</time></div><div class="release-card-content"><ul class="release-changes">${lines.map((line) => `<li>${esc(line.replace(/^[-•·]\s*/, ''))}</li>`).join('')}</ul>${x.note ? `<p class="release-note">${esc(x.note)}</p>` : ''}</div>${canManage ? `<div class="release-card-actions"><button type="button" class="iconbtn" data-action="edit" data-id="${id}" title="编辑版本记录" aria-label="编辑 ${version}">${icon('edit')}</button><button type="button" class="iconbtn" data-action="delete" data-id="${id}" title="删除版本记录" aria-label="删除 ${version}">${icon('trash')}</button></div>` : ''}</article>`;
      })
      .join('');
    grid.innerHTML = cards;
  }
  function editRelease(id) {
    if (!admin || !cloud) {
      account();
      return;
    }
    const x = id ? current('release', id) : null,
      expected = x?.version || 0;
    const today = new Date().toISOString().slice(0, 10);
    dialog(
      id ? '编辑版本记录' : '新增版本记录',
      `<form id="release-form" class="release-form"><label>版本号<input name="releaseVersion" type="text" required maxlength="24" value="${esc(x?.releaseVersion || '')}" placeholder="例如 V22.03" autocomplete="off"></label><label>升级日期<input name="releaseDate" type="date" required value="${esc(x?.releaseDate || today)}"></label><label>修改记录<textarea name="changes" rows="6" maxlength="2000" required placeholder="每行填写一项修改内容">${esc(x?.changes || '')}</textarea><small>最多2000字，建议每行填写一项修改。</small></label><label>备注（选填）<textarea name="note" rows="2" maxlength="200" placeholder="补充说明，最多200字">${esc(x?.note || '')}</textarea></label><p class="release-form-hint">仅保存文字信息，不支持上传压缩包、源码、图片或附件。D1 最多保留5条记录。</p><p id="release-error" class="notice" role="alert"></p><div class="row link-editor-actions"><button type="button" class="btn" data-action="close">取消</button><button type="submit" class="btn primary">保存版本记录</button></div></form>`,
      'link-editor'
    );
    const form = $('#release-form'),
      error = $('#release-error', form);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const submit = $('[type=submit]', form);
      const fd = new FormData(form);
      let releaseVersion = String(fd.get('releaseVersion') || '')
        .trim()
        .toUpperCase();
      if (/^\d/.test(releaseVersion)) releaseVersion = 'V' + releaseVersion;
      const releaseDate = String(fd.get('releaseDate') || '').trim(),
        changes = String(fd.get('changes') || '')
          .replace(/\r\n?/g, '\n')
          .trim(),
        note = String(fd.get('note') || '').trim();
      if (!/^V\d{1,3}\.\d{1,3}$/.test(releaseVersion)) {
        error.textContent = '版本号格式应为 V22.03。';
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) {
        error.textContent = '请选择有效升级日期。';
        return;
      }
      if (!changes) {
        error.textContent = '请填写修改记录。';
        return;
      }
      const data = { releaseVersion, releaseDate, changes, note };
      submit.disabled = true;
      try {
        const recordId =
          id ||
          'release_' + crypto.getRandomValues(new Uint8Array(10)).reduce((a, b) => a + b.toString(16).padStart(2, '0'), '');
        await mutate('release', recordId, data, 'save', expected);
        closeDialog();
        query = '';

        const field = $('#page-search');
        if (field) field.value = '';
        renderGrid();
        notify(id ? '版本记录已更新' : '版本记录已保存');
      } catch (err) {
        error.textContent = err.message;
      } finally {
        submit.disabled = false;
      }
    };
  }
  function deleteRelease(id) {
    if (!admin || !cloud) return;
    const x = current('release', id);
    if (!x) return;
    dialog(
      '删除版本记录',
      `<div class="delete-summary">${icon('trash')}<div><strong>${esc(x.releaseVersion)}</strong><p>确认删除这条版本记录？删除后不再显示，其他历史版本不受影响。</p></div></div><div class="row"><button class="btn" data-action="close">取消</button><button id="confirm-release-delete" class="btn danger">确认删除</button></div>`,
      'confirm'
    );
    $('#confirm-release-delete').onclick = async (e) => {
      e.currentTarget.disabled = true;
      try {
        await mutate('release', id, {}, 'delete', x.version);
        closeDialog();
        renderGrid();
        notify('版本记录已删除');
      } catch (err) {
        notify(err.message);
        closeDialog();
        renderGrid();
      }
    };
  }
  async function seedReleaseHistoryIfNeeded() {
    if (page !== 'time' || !admin || !cloud || releaseSeedAttempted) return;
    releaseSeedAttempted = true;
    try {
      if (!items.some((x) => x.kind === 'release') || items.filter((x) => x.kind === 'release').length > RELEASE_HISTORY_LIMIT) {
        await request('/api/studio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'seed-releases' }),
        });
        await refresh({ quiet: true, force: true });
      }
      const currentExists = items.some(
        (x) => x.kind === 'release' && !x.deleted && x.data?.releaseVersion === BUILD_VERSION
      );
      const currentId = 'release_' + BUILD_VERSION.replace(/\D/g, '');
      const idAlreadyUsed = items.some((x) => x.kind === 'release' && x.id === currentId);
      if (!currentExists && !idAlreadyUsed) await mutate('release', currentId, RELEASE_CURRENT_ROW, 'save', 0);
    } catch (error) {
      if (error.status === 409) {
        await refresh({ quiet: true, force: true });
        if (items.some((x) => x.kind === 'release' && !x.deleted && x.data?.releaseVersion === BUILD_VERSION)) return;
      }
      releaseSeedAttempted = false;
      notify('当前版本记录写入失败：' + error.message);
    }
  }

  function renderGrid() {
    closeTileMenu();
    if (!kind || !$('#grid')) return;
    if (kind === 'release') {
      renderReleaseGrid();
      return;
    }
    if (kind === 'prompt') {
      renderPrompts();
      return;
    }
    renderTabs();
    const grid = $('#grid');
    if (snapshotScope === 'none') {
      visibleRows = [];
      moveMode = false;
      moveSelection.clear();
      renderMoveToolbar();
      $('#count').textContent = '';
      $('#fav-filter').disabled = true;
      $('#admin-tools').innerHTML =
        cloudState === 'offline'
          ? '<button class="btn" data-action="refresh">' + icon('refresh') + ' 重试连接</button>'
          : '';
      $('#notice').textContent = '';
      grid.className = kind + '-grid';
      grid.innerHTML =
        cloudState === 'offline'
          ? '<div class="studio-data-state" role="status"><strong>暂时无法读取云端内容</strong><span>不会载入旧示例。请重试连接。</span></div>'
          : '<div class="studio-data-state" role="status"><span class="studio-data-spinner" aria-hidden="true"></span><strong>正在同步云端内容</strong><span>正在确认最新分类与资源</span></div>';
      return;
    }
    $('#fav-filter').disabled = false;
    const fav = favorites();
    let data = ordered(kind).filter(
      (x) => match(x) && (onlyFav ? fav.has(kind + '_' + x.id) : tab === '全部' || x.category === tab)
    );
    visibleRows = data;
    if (!admin || !cloud) {
      moveMode = false;
      moveSelection.clear();
    }
    const visibleIds = new Set(data.map((x) => x.id));
    for (const id of moveSelection.keys()) if (!visibleIds.has(id)) moveSelection.delete(id);
    $('#count').textContent = `${data.length} 项${onlyFav ? '收藏' : ''}`;
    $('#fav-filter').classList.toggle('primary', onlyFav);
    $('#admin-tools').innerHTML = admin
      ? `<button class="btn" data-action="order-mode" ${cloud ? '' : 'disabled'} aria-haspopup="dialog">${icon('reorder')} 调整顺序</button><button class="btn" data-action="move-mode" ${cloud ? '' : 'disabled'} aria-pressed="${moveMode}">${icon('check')} ${moveMode ? '退出批量' : '批量移动'}</button><button class="btn" data-action="refresh">${icon('refresh')} 刷新</button><button class="btn primary" data-action="new" ${cloud ? '' : 'disabled'}>${icon('plus')} 新增链接</button>`
      : `<button class="btn" data-action="account">${icon('lock')} 管理员登录</button>`;
    $('#notice').textContent = moveMode ? '点击卡片选择，支持跨页选择。' : '点击封面或名称打开网站。';
    grid.className = kind + '-grid';
    renderMoveToolbar();
    if (!data.length) {
      catalogPage = 1;
      catalogPageCount = 1;
      grid.innerHTML = '<div class="empty">暂无链接。可切换分类、搜索，或登录后新增链接。</div>';
      return;
    }
    const nextSize = catalogPageSizeForViewport();
    if (nextSize !== catalogPageSize) {
      catalogPageSize = nextSize;
      catalogPage = 1;
    }
    catalogPageCount = Math.max(1, Math.ceil(data.length / catalogPageSize));
    catalogPage = Math.max(1, Math.min(catalogPage, catalogPageCount));
    const start = (catalogPage - 1) * catalogPageSize;
    const displayedRows = data.slice(start, start + catalogPageSize);
    const pager =
      catalogPageCount > 1 ? catalogPaginationMarkup(data.length, catalogPage, catalogPageCount, catalogPageSize) : '';
    grid.innerHTML = `<div class="grid">${displayedRows.map((x) => tile(x, fav)).join('')}</div>${pager}`;
  }
  function renderMoveToolbar() {
    const el = $('#move-toolbar');
    if (!el) return;
    el.hidden = !moveMode;
    $('.catalog-normal-toolbar').hidden = moveMode;
    if (!moveMode) {
      el.innerHTML = '';
      return;
    }
    el.innerHTML = `<div class="move-controls"><button type="button" class="btn" data-action="move-all" ${visibleRows.length ? '' : 'disabled'}>${icon('check')} <span id="move-all-label">全选当前结果</span></button><span class="move-count" aria-live="polite" id="move-count"></span><button type="button" class="btn move-clear" data-action="move-clear">清空</button><button type="button" class="btn primary" data-action="move-batch">${icon('move')} 移动到分类</button><button type="button" class="btn move-exit" data-action="move-mode" aria-label="退出批量移动" title="退出批量移动">${icon('close')} 退出</button></div>`;
    syncMoveSelection();
  }
  function syncMoveSelection() {
    if (!moveMode) return;
    const n = moveSelection.size;
    $('#move-count').textContent = `已选 ${n} 项`;
    $('#move-all-label').textContent =
      visibleRows.length && visibleRows.every((x) => moveSelection.has(x.id)) ? '取消全选' : '全选当前结果';
    $('[data-action="move-batch"]').disabled = !n;
    $('[data-action="move-clear"]').disabled = !n;
    for (const tile of $$('[data-move-id]')) {
      const selected = moveSelection.has(tile.dataset.moveId);
      tile.classList.toggle('move-selected', selected);
      $('.move-check', tile)?.setAttribute('aria-pressed', String(selected));
    }
  }
  function toggleMove(id) {
    if (!moveMode) return;
    const x = visibleRows.find((x) => x.id === id);
    if (!x) return;
    if (moveSelection.has(id)) moveSelection.delete(id);
    else moveSelection.set(id, x.version || 0);
    syncMoveSelection();
  }
  function moveDialog(rows) {
    if (!admin || !cloud || moveBusy || orderBusy || !rows.length) return;
    const k = kind,
      cross = orderable(),
      modules = cross ? ['tool', 'resource'] : [k],
      names = { tool: '设计工具', resource: '创意资源' };
    let targetKind = k,
      category = null;
    dialog(
      rows.length === 1 ? '移动到分类' : `批量移动 · ${rows.length} 项`,
      `<form id="move-form" class="move-form"><div class="move-summary">${icon('move')}<div><strong>${rows.length === 1 ? esc(current(k, rows[0].id)?.title || '当前条目') : `已选择 ${rows.length} 项`}</strong><small>保留封面、链接、描述及收藏。移动后不保留原位置副本。</small></div></div>${cross ? `<div class="move-field"><span class="move-label">目标页面</span><div class="move-modules" role="group" aria-label="目标页面">${modules.map((m) => `<button type="button" data-module="${m}" aria-pressed="${m === k}">${icon(m === 'tool' ? 'design' : 'folder')}<span>${names[m]}</span>${m === k ? '<small>当前</small>' : ''}</button>`).join('')}</div></div>` : ''}<div class="move-field"><span class="move-label">目标分类</span><div id="move-target" class="move-targets" role="group" aria-label="目标分类"></div></div><p id="move-status" class="notice" role="status" aria-live="polite"></p><div class="row link-editor-actions"><button type="button" class="btn" data-action="close">取消</button><button type="submit" class="btn primary" disabled>${icon('move')} 确认移动</button></div></form>`,
      'move'
    );
    const form = $('#move-form'),
      status = $('#move-status'),
      list = $('#move-target'),
      submit = $('[type=submit]', form),
      d = $('#dialog');
    function paintTargets() {
      category = null;
      submit.disabled = true;
      const targets = [...customCategories(targetKind), ''];
      list.innerHTML = targets
        .map(
          (c, i) =>
            `<button type="button" class="move-target" data-target="${i}" aria-pressed="false">${icon('folder')}<span>${esc(c || '未分类')}</span>${c ? '' : '<small>仅在全部中显示</small>'}<span class="move-tick">${icon('check')}</span></button>`
        )
        .join('');
      $$('[data-target]', list).forEach(
        (b) =>
          (b.onclick = () => {
            category = targets[+b.dataset.target];
            $$('[data-target]', list).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
            submit.disabled = false;
          })
      );
    }
    $$('[data-module]', form).forEach(
      (b) =>
        (b.onclick = () => {
          targetKind = b.dataset.module;
          $$('[data-module]', form).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          paintTargets();
        })
    );
    paintTargets();
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (moveBusy || category === null) return;
      moveBusy = true;
      const buttons = $$('button', d);
      buttons.forEach((b) => (b.disabled = true));
      const prior = new Map(all(k).map((item) => [item.id, item]));
      let done = 0,
        started = false;
      try {
        beginStudioWrite('正在移动所选条目');
        started = true;
        for (let i = 0; i < rows.length; i += 200) {
          const batch = rows.slice(i, i + 200);
          status.textContent = `正在移动 ${done} / ${rows.length} 项…`;
          mutationEpoch++;
          const crossMove = targetKind !== k;
          const result = await request('/api/studio', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ op: crossMove ? 'transfer' : 'move', kind: k, targetKind, category, rows: batch }),
          });
          const moved = result.items;
          if (!Array.isArray(moved) || moved.length !== batch.length) throw new Error('服务器未确认全部条目');
          const updates = [];
          if (crossMove) {
            const changes = result.changed;
            if (!Array.isArray(changes)) throw new Error('服务器未返回移动结果');
            const byNew = new Map(moved.map((x) => [x.newId, x.id]));
            for (const entry of changes) {
              let data = {};
              if (!entry.deleted) {
                if (entry.kind === targetKind) {
                  data = { ...prior.get(byNew.get(entry.id)), category };
                  delete data.id;
                  delete data.version;
                  if (typeof data.cover === 'string' && data.cover.startsWith('/api/studio?mode=cover&'))
                    data.cover = '/api/studio?mode=cover&kind=' + targetKind + '&id=' + entry.id + '&v=' + entry.version;
                } else if (entry.kind === 'favorite') data = { target: entry.id };
              }
              updates.push({ kind: entry.kind, id: entry.id, version: entry.version, deleted: !!entry.deleted, data });
            }
          } else
            for (const entry of moved) {
              const data = { ...prior.get(entry.id), category };
              delete data.id;
              delete data.version;
              if (typeof data.cover === 'string' && data.cover.startsWith('/api/studio?mode=cover&'))
                data.cover = data.cover.replace(/&v=\d+/, '&v=' + entry.version);
              updates.push({ kind: k, id: entry.id, version: entry.version, deleted: false, data });
            }
          applyStudioRows(updates);
          if (['tool', 'resource'].includes(k) || ['tool', 'resource'].includes(targetKind)) signalHomeSlides();
          done += moved.length;
        }
        moveMode = false;
        moveSelection.clear();
        query = '';
        $('#page-search').value = '';
        onlyFav = false;
        tab = targetKind === k ? category || '全部' : tab;
        catalogPage = 1;
        moveBusy = false;
        closeDialog();
        renderGrid();
        notify(`已移动 ${done} 项至${names[targetKind]} · ${category || '未分类'}`);
      } catch (err) {
        mutationEpoch++;
        await refresh({ quiet: true, force: true });
        moveMode = false;
        moveSelection.clear();
        moveBusy = false;
        status.textContent = `已确认移动 ${done} / ${rows.length} 项。${err.message}；请关闭并刷新后核对剩余条目。`;
        for (const b of buttons) if (b.dataset.action === 'close') b.disabled = false;
        notify('移动未全部确认，请核对云端数据');
      } finally {
        moveBusy = false;
        if (started) finishStudioWrite(done === rows.length);
      }
    };
  }
  document.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || !img.matches('.tile .cover img')) return;
      const tile = img.closest('.tile'),
        parent = img.parentElement;
      if (!tile || !parent) return;
      const title = document.createElement('span');
      title.className = 'cover-text';
      title.textContent = img.alt || tile.querySelector('.tile-title')?.textContent || '封面暂不可用';
      const note = document.createElement('small');
      note.textContent = '封面暂不可用 · 刷新重试';
      parent.dataset.coverFailed = 'true';
      img.replaceWith(title, note);
    },
    true
  );
  function defaultCoverGradient(x) {
    const backgrounds = [
      'linear-gradient(125deg,#24293c,#58679c)',
      'linear-gradient(125deg,#464b68,#9390b1)',
      'linear-gradient(125deg,#34425b,#7d95b8)',
      'linear-gradient(125deg,#333653,#7775b4)',
      'linear-gradient(125deg,#394d50,#789995)',
      'linear-gradient(125deg,#42394f,#987f9d)',
    ];
    const seed = [...String(x.title || x.id)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0);
    return backgrounds[seed % backgrounds.length];
  }
  // V21.49: reuse the authenticated navigation API; never overwrite a whole snapshot.
  glyph.addnav = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 8v8 M8 12h8';
  function navEligible(x) {
    return typeof x?.url === 'string' && /^https?:\/\//i.test(x.url.trim()) && !!url(x.url);
  }
  async function addNavDialog(x) {
    if (!admin || !cloud || !navEligible(x) || moveBusy) return;
    dialog(
      '加入私人导航',
      `<form id="add-nav-form" class="link-editor"><div class="move-summary">${icon('addnav')}<div><strong>${esc(x.title)}</strong><small>${esc(x.url)}</small></div></div><label>私人导航分类<select id="add-nav-category" required disabled><option value="">正在读取分类…</option></select></label><p class="notice">只添加网站名称和网址，保留工作台原卡片及封面，不会覆盖私人导航已有条目。</p><p id="add-nav-status" class="notice" role="status" aria-live="polite"></p><div class="row link-editor-actions"><button type="button" class="btn" data-action="close">关闭</button><button type="submit" class="btn primary" disabled>${icon('addnav')} 确认添加</button></div></form>`,
      'link-editor'
    );
    const form = $('#add-nav-form'),
      select = $('#add-nav-category'),
      status = $('#add-nav-status'),
      submit = $('[type=submit]', form);
    let labels = {};
    try {
      const b = await request('/api/data?mode=bootstrap');
      if (!form.isConnected || !$('#dialog').open) return;
      if (b.access !== 'admin' || !Array.isArray(b.categories)) throw new Error('请重新登录后再添加');
      labels = b.settings?.categoryTitles || {};
      select.innerHTML =
        '<option value="">请选择分类</option>' +
        b.categories.map((c) => `<option value="${esc(c.name)}">${esc(labels[c.name] || c.name)}</option>`).join('');
      const match = b.categories.find((c) => c.name === x.category || labels[c.name] === x.category);
      if (match) select.value = match.name;
      select.disabled = false;
      submit.disabled = false;
      if (!b.categories.length) {
        status.textContent = '私人导航尚无分类，请先创建分类。';
        submit.disabled = true;
      }
    } catch (err) {
      if (form.isConnected) status.textContent = err.message;
      return;
    }
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (moveBusy || !select.value) return;
      const category = select.value;
      moveBusy = true;
      submit.disabled = true;
      select.disabled = true;
      status.textContent = '正在写入私人导航…';
      try {
        const result = await request('/api/data?mode=add-studio-link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: x.title, url: x.url, category }),
        });
        if (!['added', 'exists', 'recycled'].includes(result.status)) throw new Error('服务器未确认添加结果');
        const cat = result.site?.category_name || category,
          label = labels[cat] || cat;
        status.textContent =
          result.status === 'added'
            ? '已添加至私人导航 · ' + label
            : result.status === 'exists'
              ? '私人导航已存在该网址 · ' + label + '，未重复添加。'
              : '该网址在私人导航回收站中，请到回收站手动恢复。';
        notify(status.textContent);
        submit.textContent = result.status === 'added' ? '已添加' : result.status === 'exists' ? '已存在' : '回收站中';
      } catch (err) {
        status.textContent = err.message + '；可重试，已存在的网址不会重复添加。';
        submit.disabled = false;
        select.disabled = false;
      } finally {
        moveBusy = false;
      }
    };
  }
  function tile(x, fav) {
    const id = esc(x.id),
      isFav = fav.has(kind + '_' + x.id),
      favorite = btn(
        'star',
        'favorite',
        isFav ? '取消收藏' : '收藏',
        `data-id="${id}" style="${isFav ? 'color:#b38a36;background:var(--soft)' : ''}"`
      ),
      manage = admin
        ? (navEligible(x) ? btn('addnav', 'add-nav', '加入私人导航', `data-id="${id}" ${cloud ? '' : 'disabled'}`) : '') +
          btn(
            'more',
            'tile-more',
            '更多管理操作',
            `data-id="${id}" aria-haspopup="menu" aria-controls="studio-tile-menu" aria-expanded="false"`
          )
        : '',
      href = url(x.url),
      open = href
        ? `<a class="iconbtn" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="打开网页" aria-label="打开网页">${icon('external')}</a>`
        : '';
    const compact = !!href;
    const art = `${cover(x.cover) ? `<img src="${catalogCover(x)}" loading="lazy" decoding="async" alt="${esc(x.title)}">` : `<span class="cover-text">${esc(x.title)}</span><small>${esc(x.category || 'WEB LINK')}</small>`}`;
    const visual = href
      ? `<a class="cover link-cover" style="background:${defaultCoverGradient(x)}" href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="打开 ${esc(x.title)}">${art}</a>`
      : `<div class="cover link-cover" style="background:${defaultCoverGradient(x)}">${art}</div>`;
    const sub = `<div class="tile-sub" ${compact ? `title="${esc((x.category || '未分类') + (x.license ? ' · ' + x.license : ''))}"` : ''}>${esc(x.category || '未分类')}${x.license ? ' · ' + esc(x.license) : ''}</div>`;
    const title = href
      ? `<a class="link-title" ${compact ? `title="${esc(x.title)}"` : ''} href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a>`
      : esc(x.title);
    return `<article data-move-id="${id}" class="tile covered-link-tile ${compact ? 'compact-web-tile' : ''} ${moveMode && moveSelection.has(x.id) ? 'move-selected' : ''}">${moveMode ? `<button type="button" class="move-check" data-action="move-select" data-id="${id}" aria-label="选择 ${esc(x.title)}" aria-pressed="${moveSelection.has(x.id)}">${icon('check')}</button>` : ''}${moveMode ? `<div class="move-visual" inert>${visual}</div>` : visual}<div class="tile-body" ${moveMode ? 'inert' : ''}><div class="tile-title">${title}</div>${compact ? `<div class="compact-link-meta">${sub}<span class="compact-link-dot" aria-hidden="true">·</span><div class="link-domain" title="${esc(new URL(href).hostname)}">${esc(new URL(href).hostname)}</div></div>` : `${sub}${href ? `<div class="link-domain">${esc(new URL(href).hostname)}</div>` : ''}`}${x.description ? `<p class="link-note" ${compact ? `title="${esc(x.description)}"` : ''}>${esc(x.description)}</p>` : ''}<div class="tile-actions"><div class="right">${favorite}${open}${manage}</div></div></div></article>`;
  }
  // V21.49: one non-modal, viewport-clamped menu shared by every collection card.
  let tileMenu = null,
    tileMenuAnchor = null;
  function closeTileMenu(restore = false) {
    const a = tileMenuAnchor;
    tileMenuAnchor = null;
    if (a) a.setAttribute('aria-expanded', 'false');
    if (tileMenu) {
      tileMenu.remove();
      tileMenu = null;
    }
    if (restore && a?.isConnected) a.focus({ preventScroll: true });
  }
  function positionTileMenu() {
    if (!tileMenu || !tileMenuAnchor) return;
    if (!tileMenuAnchor.isConnected) {
      closeTileMenu();
      return;
    }
    const a = tileMenuAnchor.getBoundingClientRect(),
      v = window.visualViewport,
      left = v?.offsetLeft || 0,
      top = v?.offsetTop || 0,
      w = v?.width || innerWidth,
      h = v?.height || innerHeight,
      pad = 8,
      gap = 6;
    if (a.bottom < top || a.top > top + h || a.right < left || a.left > left + w) {
      closeTileMenu();
      return;
    }
    const below = top + h - pad - a.bottom - gap,
      above = a.top - top - pad - gap;
    tileMenu.style.maxHeight = Math.max(40, Math.max(below, above)) + 'px';
    const m = tileMenu.getBoundingClientRect();
    const x = Math.max(left + pad, Math.min(a.right - m.width, left + w - pad - m.width));
    const y = below >= m.height || below >= above ? a.bottom + gap : a.top - gap - m.height;
    tileMenu.style.left = x + 'px';
    tileMenu.style.top = Math.max(top + pad, Math.min(y, top + h - pad - m.height)) + 'px';
  }
  function tileMore(id, anchor) {
    const x = current(kind, id);
    if (!admin || !x || !anchor?.isConnected) return;
    if (tileMenuAnchor === anchor) {
      closeTileMenu(true);
      return;
    }
    closeTileMenu();
    tileMenuAnchor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    const key = esc(id);
    tileMenu = document.createElement('div');
    tileMenu.id = 'studio-tile-menu';
    tileMenu.setAttribute('role', 'menu');
    tileMenu.setAttribute('aria-label', '管理 ' + x.title);
    tileMenu.innerHTML = `<button type="button" role="menuitem" tabindex="-1" class="tile-menu-action" data-action="move-one" data-id="${key}" ${cloud ? '' : 'disabled'}>${icon('move')}<span>移动到分类</span></button><button type="button" role="menuitem" tabindex="-1" class="tile-menu-action" data-action="edit" data-id="${key}" ${cloud ? '' : 'disabled'}>${icon('edit')}<span>编辑条目</span></button><button type="button" role="menuitem" tabindex="-1" class="tile-menu-action tile-menu-delete" data-action="delete" data-id="${key}" ${cloud ? '' : 'disabled'}>${icon('trash')}<span>删除条目</span></button>`;
    document.body.append(tileMenu);
    positionTileMenu();
    tileMenu?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (tileMenu && !tileMenu.contains(e.target) && !tileMenuAnchor?.contains(e.target)) closeTileMenu();
    },
    { capture: true, passive: true }
  );
  document.addEventListener('focusin', (e) => {
    if (tileMenu && !tileMenu.contains(e.target) && e.target !== tileMenuAnchor) closeTileMenu();
  });
  document.addEventListener(
    'keydown',
    (e) => {
      if (!tileMenu) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeTileMenu(true);
        return;
      }
      if (e.key === 'Tab') {
        closeTileMenu(true);
        return;
      }
      if (!tileMenu.contains(e.target) && e.target !== tileMenuAnchor) return;
      const rows = $$('button:not(:disabled)', tileMenu),
        i = rows.indexOf(document.activeElement);
      if (!rows.length) return;
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
        e.preventDefault();
        rows[
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? rows.length - 1
              : e.key === 'ArrowDown'
                ? (i + 1) % rows.length
                : i < 0
                  ? rows.length - 1
                  : (i + rows.length - 1) % rows.length
        ].focus({ preventScroll: true });
      }
    },
    true
  );
  addEventListener('resize', positionTileMenu);
  addEventListener(
    'scroll',
    (e) => {
      if (tileMenu && !tileMenu.contains(e.target)) positionTileMenu();
    },
    { capture: true, passive: true }
  );
  window.visualViewport?.addEventListener('resize', positionTileMenu);
  window.visualViewport?.addEventListener('scroll', positionTileMenu);
  addEventListener('pagehide', () => closeTileMenu());

  // V22.21: native dialog focus remains accessible; distinguish touch from keyboard.
  const studioInputRoot = document.documentElement;
  function markStudioPointer(e) {
    studioInputRoot.dataset.studioInput = e.pointerType === 'touch' || e.pointerType === 'pen' ? 'touch' : 'pointer';
  }
  document.addEventListener('pointerdown', markStudioPointer, { capture: true, passive: true });
  document.addEventListener(
    'touchstart',
    () => {
      studioInputRoot.dataset.studioInput = 'touch';
    },
    { capture: true, passive: true }
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        ['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(e.key)
      )
        studioInputRoot.dataset.studioInput = 'keyboard';
    },
    true
  );
  function dialog(title, body, type = 'standard') {
    closeTileMenu();
    const d = $('#dialog');
    d.dataset.variant = type;
    d.setAttribute('aria-label', title);
    d.innerHTML = `<div class="dialog-inner"><div class="dialog-head"><div><span class="dialog-kicker">PRIVATE NAV / STUDIO</span><h2>${esc(title)}</h2></div>${btn('close', 'close', '关闭')}</div>${body}</div>`;
    if (!d.open) d.showModal();
  }
  function closeDialog() {
    if (moveBusy) return;
    if ($('#dialog').open) $('#dialog').close();
  }
  function clearDialog() {
    const d = $('#dialog');
    if (d.open) d.close();
    d.replaceChildren();
    d.removeAttribute('aria-label');
  }
  function account() {
    if (admin) {
      const modules = [
        ['design', '工具管理', '在线设计网站', '/design/'],
        ['prompt', '指令管理', '私密指令与分类', '/prompts/'],
        ['folder', '资源管理', '字体与设计素材', '/resource/fonts/'],
        ['nav', '导航管理', '网站与分类', '/cn/'],
        ['time', '探索记录线', '版本号与修改记录', '/time/'],
      ];
      dialog(
        '管理中心',
        `<div class="admin-profile"><div class="admin-avatar">${icon('user')}</div><div class="admin-name"><small>ADMINISTRATOR</small><strong>${esc(authName || '管理员')}</strong><span>统一账号 · 创意工作台</span></div><span class="admin-cloud ${cloud ? 'online' : ''}"><i></i>${cloud ? '云端已连接' : '云端离线'}</span></div><div class="modal-section-label">WORKSPACE / 工作台管理</div><div class="admin-grid">${modules.map(([i, n, d, h]) => `<a class="admin-module" href="${h}"><span class="module-icon">${icon(i)}</span><strong>${n}</strong><small>${d}</small><span class="module-arrow">${icon('external')}</span></a>`).join('')}<button type="button" class="admin-module admin-backup-module" data-action="backup-studio" ${cloud ? '' : 'disabled'} title="数据备份与恢复 · 导航、工作台、封面、壁纸 · JSON"><span class="module-icon">${icon('download')}</span><strong>备份与恢复</strong><small>全站数据 · JSON</small></button></div><div class="admin-footer"><span>与私人导航共用登录会话</span><button class="logout-link" data-action="logout">${icon('lock')} 退出登录</button></div>`,
        'account'
      );
      return;
    }
    dialog(
      '管理员登录',
      `<div class="login-intro"><div class="admin-avatar">${icon('lock')}</div><div><strong>欢迎回到工作台</strong><span>使用原私人导航管理员账号</span></div></div><form id="login-form" class="dialog-inner" style="padding:0"><label>用户名<input type="text" name="username" autocomplete="username" required></label><label>密码<input type="password" name="password" autocomplete="current-password" required></label><button class="btn primary" type="submit">登录工作台 ${icon('arrow')}</button><span class="notice" id="login-error" role="status"></span></form>`,
      'login'
    );
    $('#login-form').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.currentTarget,
        b = $('button[type=submit]', f);
      b.disabled = true;
      try {
        await request('/api/state?mode=login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.fromEntries(new FormData(f))),
        });
        closeDialog();
        await refresh({ force: true });
        await seedReleaseHistoryIfNeeded();
        notify(admin ? '登录成功' : '登录状态尚未确认');
      } catch (e) {
        const err = $('#login-error', f);
        if (err) err.textContent = e.message;
      } finally {
        b.disabled = false;
      }
    };
  }
  function edit(id) {
    if (!admin || !cloud) {
      account();
      return;
    }
    const x = id ? current(kind, id) : {},
      orig = kind,
      version = x?.version || 0,
      category = x?.category || (tab === '全部' ? '' : tab),
      options = customCategories(orig);
    let changedCover,
      pending = false;
    dialog(
      id ? '编辑网页链接' : '新增网页链接',
      `<form id="edit-form" class="link-editor cover-editor"><label>名称 <input type="text" name="title" required maxlength="120" value="${esc(x?.title || '')}" placeholder="网站名称"></label><label>网页地址 <input name="url" type="url" required maxlength="2000" value="${esc(url(x?.url) || '')}" placeholder="https://..."></label><label>分类（选填）<input type="text" name="category" maxlength="40" list="link-categories" value="${esc(category)}" placeholder="选择或输入自定义名称"><datalist id="link-categories">${options.map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist></label><div class="cover-field"><span class="field-caption">卡片封面（选填）</span><div id="cover-preview" class="crop-viewport" tabindex="0" aria-label="封面裁剪预览，拖动调整位置">${cover(x?.cover) ? `<img src="${cover(x.cover)}" alt="当前封面">` : `<span>${icon('image')}<b>自动生成渐变封面</b><small>未上传时使用网站名称</small></span>`}<canvas id="crop-canvas" width="990" height="600" hidden></canvas></div><div class="row cover-commands"><label class="btn cover-upload">${icon('image')} 选择封面<input type="file" id="cover-file" accept="image/png,image/jpeg,image/webp" aria-label="选择封面"></label><button class="btn" type="button" id="cover-remove">移除封面</button><span class="mini" id="cover-size">990 × 600 · 1.65:1</span></div><div class="crop-controls" id="crop-controls" hidden><label>缩放 <input type="range" id="crop-zoom" min="1" max="4" step=".01" value="1"></label><label>横向 <input type="range" id="crop-x" min="0" max="100" value="50"></label><label>纵向 <input type="range" id="crop-y" min="0" max="100" value="50"></label></div><p class="mini">拖动封面或使用滑块调整裁剪位置。停下后显示实际保存效果；优先 30–60 KB，最多 100 KB。</p></div><label>备注（选填）<textarea name="description" maxlength="500" rows="2" placeholder="简短用途说明">${esc((x?.description || '').slice(0, 500))}</textarea></label><label class="link-privacy"><input type="checkbox" name="add_nav"> 保存后加入私人导航（选择导航分类）</label><p id="edit-error" role="alert" class="notice"></p><div class="row link-editor-actions"><button type="button" class="btn" data-action="close">取消</button><button class="btn primary" type="submit">保存到云端</button></div></form>`,
      'link-editor'
    );
    const form = $('#edit-form'),
      error = $('#edit-error', form),
      preview = $('#cover-preview', form),
      canvas = $('#crop-canvas', form),
      ctx = canvas.getContext('2d'),
      controls = $('#crop-controls', form),
      size = $('#cover-size', form),
      zoom = $('#crop-zoom', form),
      cx = $('#crop-x', form),
      cy = $('#crop-y', form);
    let bitmap = null,
      loadToken = 0,
      drag = null,
      encodeToken = 0,
      encodeTimer = 0,
      encoded = null;
    const submit = $('[type=submit]', form);
    function invalidateEncode() {
      clearTimeout(encodeTimer);
      encodeToken++;
      encoded = null;
    }
    function setReady(ready) {
      submit.disabled = !ready;
    }
    function renderCrop() {
      if (!bitmap) return;
      invalidateEncode();
      setReady(false);
      error.textContent = '';
      preview.querySelector('.encoded-preview')?.remove();
      canvas.hidden = false;
      const w = bitmap.width,
        h = bitmap.height,
        scale = Math.max(990 / w, 600 / h) * Number(zoom.value),
        dw = w * scale,
        dh = h * scale;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 990, 600);
      ctx.drawImage(bitmap, (-(dw - 990) * Number(cx.value)) / 100, (-(dh - 600) * Number(cy.value)) / 100, dw, dh);
      size.textContent = '990 × 600 · 正在生成保存预览';
      const token = encodeToken;
      encodeTimer = setTimeout(() => prepareCover(token), 220);
    }
    async function encodeCover(token) {
      const tmp = document.createElement('canvas');
      let best = null;
      for (const [w, h] of [
        [990, 600],
        [792, 480],
      ]) {
        tmp.width = w;
        tmp.height = h;
        const c = tmp.getContext('2d');
        c.imageSmoothingEnabled = true;
        c.imageSmoothingQuality = 'high';
        c.drawImage(canvas, 0, 0, w, h);
        for (const q of [0.95, 0.92, 0.89, 0.86, 0.85]) {
          if (token !== encodeToken) return null;
          const blob = await new Promise((resolve) => tmp.toBlob(resolve, 'image/webp', q));
          if (!blob || blob.type !== 'image/webp')
            throw new Error('当前浏览器不支持 WebP 编码，请使用新版 Edge、Chrome 或 Safari。');
          if (blob.size <= 100000 && !best) best = { blob, w, h, q };
          if (blob.size <= 60000) {
            best = { blob, w, h, q };
            break;
          }
        }
        if (best) break;
      }
      if (!best) throw new Error('该封面细节较多，无法在 100 KB 内保持目标画质。请缩小裁剪范围或更换图片。');
      if (token !== encodeToken) return null;
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('封面编码失败'));
        reader.readAsDataURL(best.blob);
      });
      return { ...best, data };
    }
    async function prepareCover(token) {
      try {
        const result = await encodeCover(token);
        if (!result || token !== encodeToken || !form.isConnected) return;
        const img = document.createElement('img');
        img.className = 'encoded-preview';
        img.alt = '实际保存封面';
        img.src = result.data;
        await img.decode();
        if (token !== encodeToken || !form.isConnected) return;
        preview.querySelector('.encoded-preview')?.remove();
        preview.append(img);
        canvas.hidden = true;
        encoded = result;
        size.textContent = `${result.w} × ${result.h} · ${(result.blob.size / 1000).toFixed(1)} KB · WebP`;
        setReady(!pending);
      } catch (err) {
        if (token === encodeToken && form.isConnected) {
          error.textContent = err.message;
          size.textContent = '未达到保存画质要求';
          setReady(false);
        }
      }
    }
    [zoom, cx, cy].forEach((el) => (el.oninput = renderCrop));
    $('#cover-file', form).onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const token = ++loadToken;
      pending = true;
      invalidateEncode();
      setReady(false);
      error.textContent = '';
      let next;
      try {
        if (file.size > 15 * 1024 * 1024) throw new Error('请选择15 MB以内的图片');
        next = await createImageBitmap(file);
        if (token !== loadToken) {
          next.close();
          return;
        }
        if (next.width * next.height > 40000000) {
          next.close();
          throw new Error('图片超过4000万像素，请先缩小');
        }
        bitmap?.close();
        bitmap = next;
        changedCover = undefined;
        preview.querySelectorAll(':scope > :not(canvas)').forEach((n) => n.remove());
        canvas.hidden = false;
        controls.hidden = false;
        zoom.value = 1;
        cx.value = 50;
        cy.value = 50;
        renderCrop();
      } catch (err) {
        if (token === loadToken) error.textContent = err.message;
      } finally {
        if (token === loadToken) {
          pending = false;
          if (!bitmap || encoded) setReady(true);
          else if (!error.textContent) {
          } else renderCrop();
        }
        e.target.value = '';
      }
    };
    $('#cover-remove', form).onclick = () => {
      loadToken++;
      invalidateEncode();
      pending = false;
      setReady(true);
      error.textContent = '';
      bitmap?.close();
      bitmap = null;
      changedCover = '';
      canvas.hidden = true;
      controls.hidden = true;
      preview.querySelectorAll(':scope > :not(canvas)').forEach((n) => n.remove());
      preview.insertAdjacentHTML(
        'afterbegin',
        `<span>${icon('image')}<b>自动生成渐变封面</b><small>未上传时使用网站名称</small></span>`
      );
      size.textContent = '990 × 600 · 1.65:1';
    };
    preview.onpointerdown = (e) => {
      if (!bitmap) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, cx: +cx.value, cy: +cy.value };
      preview.setPointerCapture(e.pointerId);
    };
    preview.onpointermove = (e) => {
      if (!drag || drag.id !== e.pointerId || !bitmap) return;
      const scale = Math.max(990 / bitmap.width, 600 / bitmap.height) * Number(zoom.value),
        r = preview.getBoundingClientRect();
      const dx = ((bitmap.width * scale - 990) * r.width) / 990,
        dy = ((bitmap.height * scale - 600) * r.height) / 600;
      if (dx > 0) cx.value = Math.max(0, Math.min(100, drag.cx - ((e.clientX - drag.x) / dx) * 100));
      if (dy > 0) cy.value = Math.max(0, Math.min(100, drag.cy - ((e.clientY - drag.y) / dy) * 100));
      renderCrop();
    };
    preview.onpointerup = preview.onpointercancel = () => (drag = null);
    $('#dialog').addEventListener(
      'close',
      () => {
        loadToken++;
        invalidateEncode();
        bitmap?.close();
        bitmap = null;
      },
      { once: true }
    );
    form.onsubmit = async (e) => {
      e.preventDefault();
      const b = $('[type=submit]', form),
        fd = new FormData(form),
        d = {
          title: String(fd.get('title')).trim(),
          url: String(fd.get('url')).trim(),
          category: String(fd.get('category')).trim(),
          description: String(fd.get('description')).trim(),
        };
      if (pending) {
        error.textContent = '封面正在读取，请稍后再保存。';
        return;
      }
      if (d.category === '全部') {
        error.textContent = '“全部”为系统筛选项，请输入其他名称。';
        return;
      }
      b.disabled = true;
      try {
        if (bitmap) {
          if (!encoded) throw new Error('请等待实际保存预览完成');
          d.cover = encoded.data;
        } else if (changedCover !== undefined) d.cover = changedCover;
        const cats = customCategories(orig);
        if (d.category && d.category !== x?.category && !cats.includes(d.category)) {
          if (cats.length >= 60) throw new Error('最多60个自定义分类');
          await saveCategories([...cats, d.category], orig);
        }
        await mutate(
          orig,
          id ||
            'link_' + crypto.getRandomValues(new Uint8Array(12)).reduce((s, b) => s + b.toString(16).padStart(2, '0'), ''),
          d,
          'save',
          version
        );
        closeDialog();
        query = '';
        $('#page-search').value = '';
        onlyFav = false;
        catalogPage = 1;
        changeTab(d.category);
        notify('链接已保存');
        if (fd.has('add_nav')) addNavDialog(d);
      } catch (err) {
        error.textContent = err.message;
      } finally {
        b.disabled = false;
      }
    };
  }
  function globalSearch() {
    if ($('#dialog').open && $('#dialog').dataset.variant === 'search') {
      $('#global-input')?.focus();
      return;
    }
    dialog(
      '全站搜索',
      `<div class="command-search">${icon('search')}<input type="text" id="global-input" autocomplete="off" placeholder="搜索网站、提示词、资源、版本记录…" aria-label="全站搜索"><kbd>ESC</kbd></div><div id="global-results" class="command-results" aria-label="搜索结果"></div><div class="command-footer"><span><kbd>↑</kbd><kbd>↓</kbd> 选择 <kbd>↵</kbd> 打开</span><span class="command-esc-hint">ESC 关闭</span></div>`,
      'search'
    );
    const input = $('#global-input'),
      root = $('#global-results');
    let nav = null,
      failed = false,
      selected = 0,
      rows = [];
    const quick = [
      ['design', '设计工具', '常用设计网站', '/design/'],
      ['nav', '私人导航工具箱', '网站与收藏', '/cn/'],
      ['prompt', 'AI指令库', '指令与创作', '/prompts/'],
      ['folder', '创意资源', '设计资源与收藏', '/resource/fonts/'],
      ['time', '探索记录线', '版本号与修改记录', '/time/'],
    ];
    const historyKey = 'fxstudio_recent_search';
    const recent = () => {
      const h = stored(historyKey, []);
      return Array.isArray(h) ? h.filter((t) => typeof t === 'string').slice(0, 5) : [];
    };
    function remember() {
      const q = input.value.trim().slice(0, 100);
      if (q) put(historyKey, [q, ...recent().filter((t) => t !== q)].slice(0, 5));
    }
    function select(i, scroll = false) {
      if (!rows.length) return;
      selected = (i + rows.length) % rows.length;
      rows.forEach((a, j) => a.classList.toggle('chosen', j === selected));
      if (scroll) rows[selected].scrollIntoView({ block: 'nearest' });
    }
    function run() {
      if (!root.isConnected || !$('#dialog').open) return;
      const q = input.value.trim().toLowerCase(),
        groups = [];
      selected = 0;
      const hit = (...v) =>
        v.some((t) =>
          String(t ?? '')
            .toLowerCase()
            .includes(q)
        );
      const line = (i, n, d, h, ext = false) =>
        `<a class="command-row" href="${esc(h)}" ${ext ? 'target="_blank" rel="noopener noreferrer"' : ''}><span class="command-icon ${i}">${icon(i)}</span><span class="command-copy"><b>${esc(n)}</b><small>${esc(d)}</small></span>${icon(ext ? 'external' : 'arrow')}</a>`;
      if (!q) {
        const h = recent();
        if (h.length)
          groups.push(
            `<div class="command-section"><span>最近搜索</span><button type="button" id="clear-search-history">清除</button></div><div class="recent-searches">${h.map((t) => `<button type="button" data-recent="${esc(t)}">${icon('time')}${esc(t)}</button>`).join('')}</div>`
          );
        groups.push('<div class="command-section">快速访问</div>' + quick.map((v) => line(...v)).join(''));
      } else {
        for (const [k, p, i, n] of [
          ['tool', '/design/', 'design', '设计工具'],
          ['release', '/time/', 'time', '探索记录线'],
          ['prompt', '/prompts/', 'prompt', 'AI指令库'],
          ['resource', '/resource/', 'folder', '设计资源'],
        ]) {
          const found = all(k)
            .filter((x) =>
              hit(
                x.title,
                x.url,
                x.description,
                x.category,
                x.label,
                x.releaseVersion,
                x.releaseDate,
                x.changes,
                x.note,
                x.positive,
                x.negative,
                x.platform,
                ...(x.tags || [])
              )
            )
            .slice(0, 7);
          if (found.length)
            groups.push(
              `<div class="command-section">${n}<span>${found.length}</span></div>` +
                found
                  .map((x) => {
                    if (url(x.url)) return line(i, x.title, x.category, url(x.url), true);
                    const label = k === 'release' ? x.releaseVersion : x.title,
                      description = k === 'release' ? x.releaseDate : x.category;
                    return line(i, label, description, p + '?q=' + encodeURIComponent(label || ''));
                  })
                  .join('')
            );
        }
        const found = (nav || []).filter((x) => hit(x.name, x.domain, x.category_name, x.url) && url(x.url)).slice(0, 8);
        if (found.length)
          groups.push(
            `<div class="command-section">导航网站<span>${found.length}</span></div>` +
              found.map((x) => line('nav', x.name, x.category_name || x.domain || x.url, url(x.url), true)).join('')
          );
        if (!groups.length)
          groups.push(
            `<div class="command-empty">${icon('search')}<b>${snapshotScope === 'none' && cloudState !== 'offline' ? '正在同步工作台内容' : snapshotScope === 'none' ? '工作台云端暂不可用' : '没有匹配结果'}</b><span>试试网站名称、分类或指令标签。</span></div>`
          );
      }
      if (nav === null) groups.push('<div class="command-note">正在读取导航索引…</div>');
      else if (failed) groups.push('<div class="command-note">导航索引暂不可用，可进入完整导航。</div>');
      root.innerHTML = groups.join('');
      rows = $$('.command-row', root);
      rows.forEach((a, i) => {
        a.onpointerenter = () => select(i);
        a.onclick = remember;
      });
      select(0);
      const clear = $('#clear-search-history', root);
      if (clear)
        clear.onclick = () => {
          put(historyKey, []);
          run();
        };
      $$('[data-recent]', root).forEach(
        (b) =>
          (b.onclick = () => {
            input.value = b.dataset.recent;
            run();
            input.focus();
          })
      );
    }
    input.oninput = run;
    input.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        select(selected + (e.key === 'ArrowDown' ? 1 : -1), true);
      } else if (e.key === 'Enter' && rows[selected]) {
        e.preventDefault();
        rows[selected].click();
      }
    };
    run();
    input.focus();
    request('/api/data?mode=bootstrap')
      .then((b) => {
        nav = (b.sites || []).filter((x) => !Number(x.is_deleted));
        run();
      })
      .catch(() => {
        nav = [];
        failed = true;
        run();
      });
  }
  function handleClick(e) {
    const target = e.target.closest('button[data-action],button[data-copy],button[data-tab]');
    if (!target) return;
    if (target.dataset.copy !== undefined) {
      copy(target.dataset.copy);
      return;
    }
    if (target.dataset.tab !== undefined) {
      const index = target.dataset.tab;
      changeTab(cats[kind][+index]);
      const next = $(`#tabs .category-inline[data-tab="${index}"]:not([hidden])`) || $('#tabs .category-more-trigger');
      next?.focus({preventScroll:true});
      return;
    }
    const a = target.dataset.action,
      id = target.dataset.id;
    if (tileMenu?.contains(target)) {
      if (!admin || !cloud || target.disabled) {
        closeTileMenu(true);
        return;
      }
      closeTileMenu(true);
    }
    switch (a) {
      case 'theme': {
        const v = document.documentElement.dataset.studioTheme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.studioTheme = v;
        try {
          localStorage.setItem('fxstudio_theme', v);
        } catch {}
        const restoreFocus = document.activeElement === target;
        header();
        syncStudioNavLinks();
        if (restoreFocus) $('[data-action="theme"]')?.focus({ preventScroll: true });
        break;
      }
      case 'recent-nav':
        openRecent(target);
        break;
      case 'home-favorites':
        openHomeFavorites(target);
        break;
      case 'home-favorite-tab':
        favoriteTab = target.dataset.group;
        paintHomeFavorites();
        $('[data-action=home-favorite-tab][data-group="' + favoriteTab + '"]')?.focus({ preventScroll: true });
        break;
      case 'home-favorite-retry':
        favoriteError = '';
        favoriteLoading = true;
        paintHomeFavorites();
        loadHomeFavorites(++favoriteToken);
        break;
      case 'recent-more':
        recentExpanded = !recentExpanded;
        paintRecent();
        break;
      case 'recent-retry':
        openRecent($('[data-action="recent-nav"]'));
        break;
      case 'nav-appearance':
        openAppearance();
        break;
      case 'shortcuts':
        editShortcuts();
        break;
      case 'global-search':
        globalSearch();
        break;
      case 'account':
        account();
        break;
      case 'close':
        closeDialog();
        break;
      case 'backup-studio':
        if (admin && window.FXFullBackup) {
          closeDialog();
          window.FXFullBackup.open({
            notify,
            guard: () => {
              if (!admin || !cloud) throw new Error('请先登录并连接云端');
              if (moveBusy) throw new Error('请先完成当前操作');
            },
          });
        } else notify('请先登录并刷新页面');
        break;
      case 'logout':
        request('/api/state?mode=logout', { method: 'POST' })
          .then(() => {
            mutationEpoch++;
            clearSnapshot();
            restorePublicCache();
            cloudState = 'checking';
            studioProgress('stale', 0, '登录状态已变化，等待验证公开目录');
            put('fxstudio_recent_search', []);
            clearDialog();
            paintSnapshot();
            refresh({ quiet: true, force: true });
            notify('已退出登录');
          })
          .catch((e) => notify(e.message));
        break;
      case 'favorites':
        promptPage = 1;
        moveSelection.clear();
        onlyFav = !onlyFav;
        catalogPage = 1;
        renderGrid();
        break;
      case 'favorite':
        toggleFavorite(kind, id);
        break;
      case 'refresh':
        refresh();
        break;
      case 'categories':
        categoryManager();
        break;
      case 'order-mode':
        openFreeOrder();
        break;
      case 'move-mode':
        if (orderBusy) break;
        moveMode = !moveMode;
        moveSelection.clear();
        renderGrid();
        $(moveMode ? '[data-action="move-all"]' : '.catalog-normal-toolbar [data-action="move-mode"]')?.focus({preventScroll:true});
        break;
      case 'move-select':
        toggleMove(id);
        break;
      case 'move-all': {
        const allSelected = visibleRows.length && visibleRows.every((x) => moveSelection.has(x.id));
        moveSelection.clear();
        if (!allSelected) for (const x of visibleRows) moveSelection.set(x.id, x.version || 0);
        syncMoveSelection();
        break;
      }
      case 'move-clear':
        moveSelection.clear();
        syncMoveSelection();
        break;
      case 'add-nav': {
        const x = current(kind, id);
        if (x) addNavDialog(x);
        break;
      }
      case 'tile-more':
        tileMore(id, target);
        break;
      case 'move-one': {
        const x = current(kind, id);
        if (x) moveDialog([{ id: x.id, version: x.version || 0 }]);
        break;
      }
      case 'move-batch':
        moveDialog([...moveSelection].map(([id, version]) => ({ id, version })));
        break;
      case 'catalog-page': {
        if (!['tool', 'resource'].includes(kind)) break;
        const value = target.dataset.page;
        const next = value === 'prev' ? catalogPage - 1 : value === 'next' ? catalogPage + 1 : Number(value);
        if (!Number.isInteger(next) || next < 1 || next > catalogPageCount || next === catalogPage) break;
        catalogPage = next;
        renderGrid();
        focusPageAndReturnToTop('catalog-page');
        break;
      }
      case 'new':
        if (kind === 'release') editRelease();
        else edit();
        break;
      case 'edit':
        if (kind === 'release') editRelease(id);
        else edit(id);
        break;
      case 'delete': {
        if (kind === 'release') {
          deleteRelease(id);
          break;
        }
        if (!admin || !cloud) break;
        const x = current(kind, id);
        if (!x) return;
        dialog(
          '删除条目',
          `<div class="delete-summary">${icon('trash')}<div><strong>${esc(x.title)}</strong><p>删除后将同步至其他设备，不影响原导航数据。</p></div></div><div class="row"><button class="btn" data-action="close">取消</button><button id="confirm-delete" class="btn danger">确认删除</button></div>`,
          'confirm'
        );
        $('#confirm-delete').onclick = async (e) => {
          e.currentTarget.disabled = true;
          try {
            await mutate(kind, id, {}, 'delete', x.version);
            closeDialog();
            renderGrid();
            notify('已删除');
          } catch (e) {
            notify(e.message);
            closeDialog();
            renderGrid();
          }
        };
        break;
      }
    }
  }
  function startStudioEntrance() {
    const root = document.documentElement,
      cover = $('.studio-intro'),
      motion = matchMedia('(prefers-reduced-motion: reduce)');
    if (!cover || !root.classList.contains('studio-booting') || motion.matches || document.hidden) {
      root.classList.remove('studio-booting');
      cover?.remove();
      document.dispatchEvent(new Event('studio:entered'));
      return;
    }
    let timer = 0;
    function finish() {
      clearTimeout(timer);
      root.classList.remove('studio-entering', 'studio-booting');
      cover.remove();
      document.removeEventListener('pointerdown', finish, true);
      document.removeEventListener('keydown', finish, true);
      document.removeEventListener('visibilitychange', onVisibility);
      motion.removeEventListener?.('change', finish);
      document.dispatchEvent(new Event('studio:entered'));
    }
    function onVisibility() {
      if (document.hidden) finish();
    }
    // The pre-render cover prevents a flash of the completed page on reload.
    root.classList.add('studio-entering');
    root.classList.remove('studio-booting');
    timer = setTimeout(finish, 4350);
    document.addEventListener('pointerdown', finish, true);
    document.addEventListener('keydown', finish, true);
    document.addEventListener('visibilitychange', onVisibility);
    motion.addEventListener?.('change', finish);
  }
  // V21.32: show a restrained feedback line only if opening the navigation takes time.
  let navFeedbackTimer = 0,
    navFeedbackExpiry = 0;
  function clearNavFeedback() {
    clearTimeout(navFeedbackTimer);
    clearTimeout(navFeedbackExpiry);
    document.documentElement.classList.remove('studio-nav-pending');
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (
      !a ||
      e.defaultPrevented ||
      e.button !== 0 ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      e.altKey ||
      (a.target && a.target !== '_self') ||
      a.hasAttribute('download')
    )
      return;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin || !['/cn/', '/cn', '/cn/index.html'].includes(u.pathname)) return;
    clearNavFeedback();
    try {
      sessionStorage.setItem('fxnav_brand_entry_v2236', JSON.stringify({ at: Date.now(), path: u.pathname }));
    } catch {}
    navFeedbackTimer = setTimeout(() => document.documentElement.classList.add('studio-nav-pending'), 180);
    navFeedbackExpiry = setTimeout(clearNavFeedback, 10000);
  });
  addEventListener('pageshow', clearNavFeedback);
  addEventListener('pagehide', clearNavFeedback);
  addEventListener('focus', clearNavFeedback);
  // V21.32: same-origin navigation links carry the current workspace appearance, including new-tab actions.
  function syncStudioNavLink(anchor, mode) {
    try {
      const url = new URL(anchor.getAttribute('href'), location.href);
      if (
        url.origin !== location.origin ||
        !['/cn', '/cn/', '/cn/index.html'].includes(url.pathname) ||
        url.searchParams.get('studioTheme') === mode
      )
        return;
      url.searchParams.set('studioTheme', mode);
      anchor.setAttribute('href', url.pathname + url.search + url.hash);
    } catch {}
  }
  const studioLinkMode = () => (document.documentElement.dataset.studioTheme === 'dark' ? 'dark' : 'light');
  function syncStudioNavLinks() {
    const mode = studioLinkMode();
    $$('a[href^="/cn"]').forEach((anchor) => syncStudioNavLink(anchor, mode));
  }
  // Links generated by search and account dialogs are synchronized at activation.
  function prepareNavLink(e) {
    const a = e.target.closest?.('a[href]');
    if (a) syncStudioNavLink(a, studioLinkMode());
  }
  for (const event of ['pointerdown', 'click', 'focusin', 'contextmenu'])
    document.addEventListener(event, prepareNavLink, true);
  addEventListener('pageshow', () => {
    try {
      const mode = localStorage.getItem('fxstudio_theme');
      if ((mode === 'light' || mode === 'dark') && mode !== document.documentElement.dataset.studioTheme) {
        document.documentElement.dataset.studioTheme = mode;
        header();
      }
    } catch {}
    syncStudioNavLinks();
  });
  let promptPage = 1,
    promptSelected = '';
  const PROMPT_SIZE = 6;
  function promptShell() {
    document.title = 'AI指令库 · 私人导航 ' + BUILD_VERSION;
    $('#main').className = 'page prompt-page';
    $('#main').innerHTML =
      `<section class="page-head"><div><div class="eyebrow"><span class="dot"></span> PROMPT / AI COMMANDS</div><h1>AI指令库</h1><p>整理、收藏与复用常用 AI 指令。</p></div><span class="prompt-eyebrow">02 / SPLIT WORKSPACE</span></section><div class="page-filterbar"><div id="tabs" class="tabs"></div><label class="search page-search-box">${icon('search')}<input id="page-search" type="search" placeholder="搜索名称、内容或标签…" aria-label="搜索提示词" value="${esc(query)}"></label></div><div class="toolbar"><div class="left"><span id="count" class="count"></span></div><div class="right" id="admin-tools"></div></div><div id="grid"></div>`;
    const input = $('#page-search');
    const update = () => {
      query = input.value;
      promptPage = 1;
      promptSelected = '';
      renderPrompts();
    };
    input.addEventListener('input', (e) => {
      if (!e.isComposing) update();
    });
    input.addEventListener('compositionend', update);
    renderPrompts();
  }
  function filteredPrompts() {
    const fav = favorites(),
      q = query.trim().toLowerCase();
    return ordered('prompt').filter(
      (x) =>
        (tab === '全部' || x.category === tab) &&
        (!onlyFav || fav.has('prompt_' + x.id)) &&
        (!q ||
          [x.title, x.category, x.platform, x.positive, x.negative, ...(x.tags || [])].some((v) =>
            String(v || '')
              .toLowerCase()
              .includes(q)
          ))
    );
  }
  function renderPrompts() {
    const grid = $('#grid');
    if (!grid) return;
    renderTabs();
    const controls = $('#admin-tools'),
      count = $('#count');
    if (!admin || snapshotScope !== 'admin') {
      promptSelected = '';
      count.textContent = '私密指令库';
      controls.innerHTML = `<button class="btn" data-action="${snapshotScope === 'none' ? 'refresh' : 'account'}">${icon(snapshotScope === 'none' ? 'refresh' : 'lock')} ${snapshotScope === 'none' ? '刷新' : '管理员登录'}</button>`;
      grid.innerHTML = `<div class="empty prompt-empty">${snapshotScope === 'none' ? '正在读取云端状态…' : '登录管理员账号后查看私人提示词。'}</div>`;
      return;
    }
    const fav = favorites();
    const data = filteredPrompts();
    const q = query.trim().toLowerCase();
    const pages = Math.max(1, Math.ceil(data.length / PROMPT_SIZE));
    promptPage = Math.max(1, Math.min(promptPage, pages));
    const start = (promptPage - 1) * PROMPT_SIZE,
      rows = data.slice(start, start + PROMPT_SIZE);
    if (!rows.some((x) => x.id === promptSelected)) promptSelected = rows[0]?.id || '';
    const x = rows.find((x) => x.id === promptSelected);
    count.textContent = `${data.length} 项提示词 · 我的指令库 · 私密`;
    controls.innerHTML = `<button class="btn ${onlyFav ? 'primary' : ''}" data-action="favorites" aria-pressed="${onlyFav}">${icon('star')} 我的收藏</button><button class="btn" data-action="prompt-sort" ${cloud ? '' : 'disabled'} aria-haspopup="dialog">${icon('reorder')} 调整顺序</button><button class="btn" data-action="refresh">${icon('refresh')} 刷新</button><button class="btn primary" data-action="prompt-new" ${cloud ? '' : 'disabled'}>${icon('plus')} 新增指令</button>`;
    if (!x) {
      grid.innerHTML =
        '<div class="empty prompt-empty">' +
        (q || onlyFav || tab !== '全部' ? '没有匹配的指令。' : '暂无指令，点击“新增指令”开始创建。') +
        '</div>';
      return;
    }
    const list = rows
      .map(
        (r, i) =>
          `<div class="prompt-list-row ${r.id === promptSelected ? 'selected' : ''}"><button type="button" class="prompt-select" data-action="prompt-select" data-id="${esc(r.id)}" aria-pressed="${r.id === promptSelected}"><span class="prompt-index">${String(start + i + 1).padStart(2, '0')}</span><span class="prompt-label"><strong>${esc(r.title)}</strong><small>${esc(r.category || '未分类')} · ${esc(r.platform || '通用')}</small></span></button><button class="iconbtn prompt-star ${fav.has('prompt_' + r.id) ? 'is-favorite' : ''}" data-action="favorite" data-id="${esc(r.id)}" aria-label="${fav.has('prompt_' + r.id) ? '取消收藏' : '收藏'}" aria-pressed="${fav.has('prompt_' + r.id)}">${icon('star')}</button></div>`
      )
      .join('');
    grid.innerHTML = `<div class="prompt-split"><div class="prompt-list">${list}</div><article class="prompt-detail"><span class="prompt-category">${esc(x.category || '未分类')}</span><h2>${esc(x.title)}</h2><p class="prompt-meta">${esc([x.platform || '通用', ...(x.tags || [])].join(' · '))}</p><div class="prompt-text-label">正向提示词</div><div class="prompt-content" tabindex="0">${esc(x.positive)}</div>${x.negative ? `<div class="prompt-text-label">负向提示词</div><div class="prompt-negative" tabindex="0">${esc(x.negative)}</div>` : ''}<div class="prompt-actions"><button class="btn prompt-copy" data-action="prompt-copy" data-mode="all">${icon('copy')} 复制指令</button>${x.negative ? '<button class="btn" data-action="prompt-copy" data-mode="positive">复制正向</button><button class="btn" data-action="prompt-copy" data-mode="negative">复制负向</button>' : ''}<button class="btn" data-action="prompt-edit" ${cloud ? '' : 'disabled'}>${icon('edit')} 编辑</button><button class="btn" data-action="prompt-delete" ${cloud ? '' : 'disabled'}>${icon('trash')} 删除</button></div></article></div>${catalogPaginationMarkup(data.length, promptPage, pages, PROMPT_SIZE).replaceAll('catalog-page', 'prompt-page').replace('创意资源分页', '提示词分页')}`;
  }
  function promptEditor(id) {
    if (!admin || !cloud) {
      account();
      return;
    }
    const x = id ? current('prompt', id) : null;
    if (id && !x) return;
    const choices = [...new Set([...customCategories('prompt'), x?.category].filter(Boolean))];
    dialog(
      id ? '编辑指令' : '新增指令',
      `<form id="prompt-form" class="prompt-form refined-prompt-form"><p class="prompt-dialog-intro">整理 AI 指令，随时调用。<span>${icon('lock')} 私密 · 仅自己可见</span></p><label><span class="prompt-field-title">指令名称 <i>必填</i></span><input type="text" name="title" maxlength="120" required placeholder="例如：电商产品精修" value="${esc(x?.title || '')}"></label><div class="prompt-form-row"><label><span class="prompt-field-title">分类</span><select name="category"><option value="">未分类</option>${choices.map((c) => `<option ${c === (x?.category || (tab === '全部' ? '' : tab)) ? 'selected' : ''} value="${esc(c)}">${esc(c)}</option>`).join('')}</select></label><label><span class="prompt-field-title">适用平台</span><input type="text" name="platform" maxlength="40" placeholder="通用 / ChatGPT / Muse" value="${esc(x?.platform || '通用')}"></label></div><label><span class="prompt-field-title">标签 <small>逗号分隔，最多 10 个</small></span><input type="text" name="tags" placeholder="产品精修，商业摄影" value="${esc((x?.tags || []).join('，'))}"></label><div class="prompt-editor-divider"></div><label><span class="prompt-field-title">正向提示词 <small data-counter="positive"></small></span><textarea name="positive" required maxlength="10000" rows="5" placeholder="输入完整的 AI 指令…">${esc(x?.positive || '')}</textarea></label><label><span class="prompt-field-title">负向提示词 <small data-counter="negative"></small></span><textarea name="negative" maxlength="4000" rows="3" placeholder="需要避免的内容（选填）">${esc(x?.negative || '')}</textarea></label><p class="notice prompt-form-status" id="prompt-error" role="alert"></p><div class="row prompt-dialog-actions"><button type="button" class="btn" data-action="close">取消</button><button class="btn primary" type="submit">${icon('check')} 保存指令</button></div></form>`,
      'prompt-editor'
    );
    const f = $('#prompt-form');
    const count = () => {
      for (const n of ['positive', 'negative']) {
        const el = f.elements[n];
        $('[data-counter=' + n + ']', f).textContent =
          el.value.length.toLocaleString() + ' / ' + el.maxLength.toLocaleString();
      }
    };
    f.addEventListener('input', count);
    count();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const b = $('[type=submit]', f),
        d = Object.fromEntries(new FormData(f));
      d.tags = d.tags
        .split(/[,，]/)
        .map((t) => t.trim())
        .filter(Boolean);
      b.disabled = true;
      try {
        const row = await mutate('prompt', id || 'prompt_' + crypto.randomUUID(), d, 'save', x?.version || 0);
        promptSelected = row.id;
        tab = '全部';
        onlyFav = false;
        query = '';
        promptPage = Math.max(1, Math.floor(ordered('prompt').findIndex((p) => p.id === row.id) / PROMPT_SIZE) + 1);
        $('#page-search').value = '';
        closeDialog();
        renderPrompts();
        notify('已保存提示词');
      } catch (err) {
        $('#prompt-error', f).textContent = err.message;
      } finally {
        b.disabled = false;
      }
    };
  }
  function promptDelete() {
    const x = current('prompt', promptSelected);
    if (!x || !admin || !cloud) return;
    dialog(
      '删除指令',
      `<p>确定删除「${esc(x.title)}」？删除将同步至其他设备。</p><div class="row"><button class="btn" data-action="close">取消</button><button class="btn primary" id="prompt-confirm-delete">确认删除</button></div><p class="notice" id="prompt-delete-error"></p>`
    );
    $('#prompt-confirm-delete').onclick = async (e) => {
      e.currentTarget.disabled = true;
      try {
        await mutate('prompt', x.id, {}, 'delete', x.version);
        closeDialog();
        renderPrompts();
        notify('已删除');
      } catch (err) {
        $('#prompt-delete-error').textContent = err.message;
        e.currentTarget.disabled = false;
      }
    };
  }
  // Prompt actions are isolated from existing card management actions.
  document.addEventListener(
    'click',
    (e) => {
      const b = e.target.closest('button[data-action^="prompt-"]');
      if (kind !== 'prompt' || !b || b.disabled) return;
      const a = b.dataset.action;
      switch (a) {
        case 'prompt-select':
          promptSelected = b.dataset.id;
          renderPrompts();
          if (matchMedia('(max-width:760px)').matches)
            $('.prompt-detail')?.scrollIntoView({
              block: 'start',
              behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
            });
          else $('.prompt-select[aria-pressed=true]')?.focus({ preventScroll: true });
          break;
        case 'prompt-page': {
          const next = b.dataset.page === 'prev' ? promptPage - 1 : b.dataset.page === 'next' ? promptPage + 1 : Number(b.dataset.page);
          const pages = Math.max(1, Math.ceil(filteredPrompts().length / PROMPT_SIZE));
          if (!Number.isInteger(next) || next < 1 || next > pages || next === promptPage) break;
          promptPage = next;
          promptSelected = '';
          renderPrompts();
          focusPageAndReturnToTop('prompt-page');
          break;
        }
        case 'prompt-new':
          promptEditor();
          break;
        case 'prompt-edit':
          promptEditor(promptSelected);
          break;
        case 'prompt-delete':
          promptDelete();
          break;
        case 'prompt-copy': {
          const x = current('prompt', promptSelected);
          if (x)
            copy(
              b.dataset.mode === 'negative'
                ? x.negative
                : b.dataset.mode === 'positive'
                  ? x.positive
                  : x.positive + (x.negative ? '\n\n负向提示词：\n' + x.negative : '')
            );
          break;
        }
        case 'prompt-sort':
          openFreeOrder();
          break;
      }
    },
    true
  );

  // V22.41: one virtual sorting workspace shared by tools, resources and private prompts.
  function openFreeOrder() {
    if (
      !['tool', 'resource', 'prompt'].includes(kind) ||
      !admin ||
      !cloud ||
      snapshotScope !== 'admin' ||
      orderBusy ||
      moveBusy
    )
      return;
    const rows = ordered(kind),
      initial = rows.map((x) => x.id),
      lookup = new Map(rows.map((x) => [x.id, x]));
    if (!rows.length) {
      notify('暂无可排序的内容');
      return;
    }
    if (rows.length > 1000) {
      notify('当前排序接口最多支持1000项，请先减少条目数量。');
      return;
    }
    const prefId = 'order_' + kind,
      baseVersion = items.find((x) => x.kind === 'preference' && x.id === prefId)?.version || 0;
    let ids = initial.slice(),
      selected = ids[0],
      busy = false,
      drag = null,
      frame = 0,
      scrollFrame = 0,
      observer = null,
      disposed = false,
      metrics = { cols: 1, w: 1, h: 150, gap: 10 };
    moveMode = false;
    moveSelection.clear();
    renderGrid();
    const label = { tool: '设计工具', resource: '创意资源', prompt: 'AI指令库' }[kind];
    dialog(
      '自由排序',
      `<div class="fo-summary"><span>${esc(label)} <i> / </i> 共 <b>${ids.length}</b> 项 · 全部分类</span><span id="fo-dirty" role="status">顺序未修改</span></div><div class="fo-controls"><label class="fo-search">${icon('search')}<input id="fo-search" type="search" placeholder="搜索卡片名称或分类…" aria-label="搜索定位卡片" autocomplete="off"></label><select id="fo-results" aria-label="搜索结果" hidden></select><button class="btn" id="fo-find" type="button">定位</button></div><div class="fo-tip">按住卡片拖动调整位置；拖至边缘自动滚动。触屏可长按拖动图标。</div><div id="fo-viewport" tabindex="0" aria-label="全部卡片排序区域"><div id="fo-spacer"></div></div><div class="fo-selection"><div class="fo-selected"><small>当前选中</small><strong id="fo-name"></strong><span id="fo-index"></span></div><div class="fo-quick"><button class="btn" id="fo-first" type="button">置顶</button><button class="btn" id="fo-last" type="button">置底</button><label class="fo-position"><input type="number" id="fo-pos" min="1" max="${ids.length}" inputmode="numeric" aria-label="目标排列位置"></label><button class="btn" id="fo-go" type="button">移动</button></div></div><div id="fo-error" role="alert"></div><div class="fo-footer"><button class="btn" id="fo-reset" type="button">恢复原顺序</button><span></span><button class="btn" id="fo-cancel" type="button">取消</button><button class="btn primary" id="fo-save" type="button">${icon('check')} 完成排序</button></div>`,
      'free-order'
    );
    const d = $('#dialog'),
      vp = $('#fo-viewport'),
      sp = $('#fo-spacer'),
      search = $('#fo-search'),
      results = $('#fo-results'),
      pos = $('#fo-pos'),
      nodes = new Map();
    const changed = () => ids.some((id, i) => id !== initial[i]);
    const motion = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const setError = (s) => {
      const node = $('#fo-error');
      if (node) node.textContent = s;
    };
    function updateSelection() {
      const n = ids.indexOf(selected),
        dirty = changed();
      $('#fo-name').textContent = lookup.get(selected)?.title || '';
      $('#fo-index').textContent = `第 ${n + 1} / ${ids.length} 位`;
      pos.value = n + 1;
      $('#fo-dirty').textContent = dirty ? '有未保存的调整' : '顺序未修改';
      $('#fo-first').disabled = busy || n === 0;
      $('#fo-last').disabled = busy || n === ids.length - 1;
      $('#fo-save').disabled = busy || !dirty;
      $('#fo-reset').disabled = busy || !dirty;
      $('#fo-go').disabled = busy;
      for (const [id, node] of nodes) {
        node.classList.toggle('fo-selected-card', id === selected);
        node.setAttribute('aria-pressed', String(id === selected));
      }
    }
    function makeCard(id) {
      const x = lookup.get(id),
        el = document.createElement('div');
      el.className = 'fo-card';
      el.dataset.foId = id;
      el.setAttribute('role', 'button');
      el.tabIndex = 0;
      el.setAttribute('aria-label', x.title || id);
      const art =
        kind === 'prompt'
          ? `<div class="fo-art fo-prompt-art">${icon('prompt')}<span>${esc((x.positive || '').slice(0, 120))}</span></div>`
          : `<div class="fo-art" style="background:${defaultCoverGradient(x)}">${cover(x.cover) ? `<img src="${esc(catalogCover(x))}" alt="" draggable="false" decoding="async">` : `<span class="fo-art-title">${esc(x.title)}</span>`}</div>`;
      el.innerHTML = `${art}<div class="fo-card-caption"><strong>${esc(x.title || id)}</strong><small>${esc(x.category || '未分类')}</small></div><span class="fo-rank"></span><span class="fo-handle" aria-hidden="true"><svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><circle cx="5" cy="4" r="1.3"/><circle cx="11" cy="4" r="1.3"/><circle cx="5" cy="8" r="1.3"/><circle cx="11" cy="8" r="1.3"/><circle cx="5" cy="12" r="1.3"/><circle cx="11" cy="12" r="1.3"/></svg></span>`;
      return el;
    }
    function measure() {
      const width = vp.clientWidth - 16;
      const cols = Math.max(2, Math.min(8, Math.floor((width + 10) / (width < 500 ? 125 : 150))));
      const w = (width - (cols - 1) * 10) / cols;
      metrics = { cols, w, h: width < 500 ? 132 : 154, gap: 10 };
      sp.style.height = Math.ceil(ids.length / cols) * metrics.h + 8 + 'px';
    }
    function render(animate = false) {
      if (disposed) return;
      const { cols, w, h, gap } = metrics,
        first = Math.max(0, (Math.floor(vp.scrollTop / h) - 2) * cols),
        last = Math.min(ids.length, (Math.ceil((vp.scrollTop + vp.clientHeight) / h) + 2) * cols);
      const needed = new Set(ids.slice(first, last));
      for (const [id, node] of nodes) {
        if (!needed.has(id)) {
          node.remove();
          nodes.delete(id);
        }
      }
      for (let i = first; i < last; i++) {
        const id = ids[i];
        let el = nodes.get(id);
        if (!el) {
          el = makeCard(id);
          nodes.set(id, el);
          sp.append(el);
        }
        const x = (i % cols) * (w + gap),
          y = Math.floor(i / cols) * h;
        el.style.width = w + 'px';
        el.style.height = h - 10 + 'px';
        el.style.transition = animate && motion() ? 'transform 180ms cubic-bezier(.2,.75,.3,1)' : 'none';
        el.style.transform = `translate3d(${x}px,${y}px,0)`;
        if (el.dataset.rank !== String(i + 1)) {
          el.dataset.rank = String(i + 1);
          el.querySelector('.fo-rank').textContent = String(i + 1).padStart(2, '0');
        }
        el.classList.toggle('fo-drag-source', !!drag?.active && id === drag.id);
        el.classList.toggle('fo-selected-card', id === selected);
        el.setAttribute('aria-pressed', String(id === selected));
      }
    }
    function locate(id) {
      if (!lookup.has(id)) return;
      selected = id;
      const i = ids.indexOf(id);
      vp.scrollTop = Math.max(0, Math.floor(i / metrics.cols) * metrics.h - (vp.clientHeight - metrics.h) / 2);
      render();
      updateSelection();
      nodes.get(id)?.focus({ preventScroll: true });
    }
    function move(id, to, scroll = true) {
      if (busy) return;
      const from = ids.indexOf(id);
      if (from < 0 || !Number.isInteger(to) || to < 0 || to >= ids.length) return;
      if (from !== to) {
        ids.splice(from, 1);
        ids.splice(to, 0, id);
        render(true);
      }
      selected = id;
      updateSelection();
      if (scroll) locate(id);
    }
    function searchMatches() {
      const q = search.value.trim().toLowerCase();
      return q
        ? ids.filter((id) => {
            const x = lookup.get(id);
            return [x.title, x.category, x.platform, x.url, ...(x.tags || [])].some((s) =>
              String(s || '')
                .toLowerCase()
                .includes(q)
            );
          })
        : [];
    }
    function updateSearch() {
      const list = searchMatches();
      results.hidden = !search.value.trim();
      results.replaceChildren(new Option(list.length ? `找到 ${list.length} 项 · 请选择` : '无匹配结果', ''));
      for (const id of list) {
        const x = lookup.get(id);
        results.add(new Option(`${ids.indexOf(id) + 1} · ${x.title}`, id));
      }
      $('#fo-find').disabled = !list.length;
    }
    search.addEventListener('input', updateSearch);
    results.addEventListener('change', () => {
      if (results.value) locate(results.value);
    });
    $('#fo-find').onclick = () => {
      const matches = searchMatches();
      if (matches.length) locate(matches.includes(results.value) ? results.value : matches[0]);
    };
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        $('#fo-find').click();
      }
    });
    $('#fo-first').onclick = () => move(selected, 0);
    $('#fo-last').onclick = () => move(selected, ids.length - 1);
    $('#fo-go').onclick = () => {
      const v = Number(pos.value);
      if (!Number.isInteger(v) || v < 1 || v > ids.length) {
        setError(`请输入 1 至 ${ids.length} 的整数位置。`);
        return;
      }
      setError('');
      move(selected, v - 1);
      updateSearch();
    };
    pos.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        $('#fo-go').click();
      }
    });
    $('#fo-reset').onclick = () => {
      if (busy) return;
      ids = initial.slice();
      setError('');
      locate(selected);
      updateSearch();
    };
    function endDrag(cancel = false) {
      if (!drag) return;
      clearTimeout(drag.timer);
      cancelAnimationFrame(frame);
      frame = 0;
      const old = drag;
      drag = null;
      old.anchor?.remove();
      try {
        if (vp.hasPointerCapture(old.pointer)) vp.releasePointerCapture(old.pointer);
      } catch {}
      if (cancel && old.before) ids = old.before;
      vp.classList.remove('fo-dragging');
      render();
      updateSelection();
      updateSearch();
    }
    function startDrag() {
      if (!drag || drag.active || busy) return;
      const node = nodes.get(drag.id);
      if (!node) {
        endDrag();
        return;
      }
      drag.active = true;
      drag.before = ids.slice();
      drag.dx = drag.sx - drag.rect.left;
      drag.dy = drag.sy - drag.rect.top;
      const anchor = document.createElement('div');
      anchor.className = 'fo-ghost-anchor';
      const ghost = node.cloneNode(true);
      ghost.className = 'fo-card fo-ghost';
      ghost.removeAttribute('tabindex');
      ghost.removeAttribute('role');
      ghost.removeAttribute('aria-pressed');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.style.width = node.offsetWidth + 'px';
      ghost.style.height = node.offsetHeight + 'px';
      ghost.style.transition = 'none';
      ghost.style.transform = 'none';
      anchor.append(ghost);
      d.append(anchor);
      drag.anchor = anchor;
      drag.ghost = ghost;
      vp.classList.add('fo-dragging');
      vp.setPointerCapture(drag.pointer);
      render();
      tick();
    }
    function positionGhost() {
      const a = drag.anchor.getBoundingClientRect(),
        sx = a.width || 1,
        sy = a.height || 1;
      drag.ghost.style.transform = `translate3d(${(drag.x - drag.dx - a.left) / sx}px,${(drag.y - drag.dy - a.top) / sy}px,0)`;
    }
    function queueDrag() {
      if (drag?.active && !frame) frame = requestAnimationFrame(tick);
    }
    function tick(final = false) {
      frame = 0;
      if (!drag?.active || disposed) return;
      const r = vp.getBoundingClientRect(),
        edge = 55;
      const dy =
        final === true
          ? 0
          : drag.y < r.top + edge
            ? -Math.min(22, (r.top + edge - drag.y) * 0.32)
            : drag.y > r.bottom - edge
              ? Math.min(22, (drag.y - r.bottom + edge) * 0.32)
              : 0;
      const before = vp.scrollTop;
      if (dy) vp.scrollTop += dy;
      const scrolled = vp.scrollTop !== before,
        sr = sp.getBoundingClientRect();
      const col = Math.max(0, Math.min(metrics.cols - 1, Math.floor((drag.x - sr.left) / (metrics.w + metrics.gap))));
      const row = Math.max(0, Math.floor((drag.y - sr.top) / metrics.h));
      const target = Math.min(ids.length - 1, row * metrics.cols + col),
        from = ids.indexOf(drag.id);
      positionGhost();
      if (drag.x >= r.left - 25 && drag.x <= r.right + 25 && target !== from) {
        ids.splice(from, 1);
        ids.splice(target, 0, drag.id);
        render(true);
        updateSelection();
      } else if (scrolled || drag.viewportChanged) render(true);
      drag.viewportChanged = false;
      if (scrolled) queueDrag();
    }
    vp.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('[data-fo-id]');
      if (!el || busy || drag || e.button !== 0) return;
      selected = el.dataset.foId;
      updateSelection();
      if (e.pointerType !== 'mouse' && !e.target.closest('.fo-handle')) return;
      drag = {
        id: selected,
        pointer: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        sx: e.clientX,
        sy: e.clientY,
        rect: el.getBoundingClientRect(),
        active: false,
      };
      if (e.pointerType === 'mouse') {
        e.preventDefault();
        vp.setPointerCapture(e.pointerId);
      } else {
        e.preventDefault();
        vp.setPointerCapture(e.pointerId);
        drag.timer = setTimeout(startDrag, 180);
      }
    });
    vp.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.pointer) return;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (!drag.active && e.pointerType === 'mouse' && Math.hypot(drag.x - drag.sx, drag.y - drag.sy) > 5) startDrag();
      else queueDrag();
    });
    vp.addEventListener('pointerup', (e) => {
      if (drag?.pointer !== e.pointerId) return;
      if (drag.active) {
        cancelAnimationFrame(frame);
        drag.x = e.clientX;
        drag.y = e.clientY;
        tick(true);
      }
      endDrag();
    });
    vp.addEventListener('pointercancel', () => endDrag(true));
    vp.addEventListener('lostpointercapture', () => {
      if (drag) endDrag(true);
    });
    vp.addEventListener('keydown', (e) => {
      const node = e.target.closest('[data-fo-id]');
      if (!node) return;
      if (['Enter', ' '].includes(e.key)) {
        e.preventDefault();
        selected = node.dataset.foId;
        updateSelection();
      }
      if (e.altKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        const i = ids.indexOf(node.dataset.foId),
          offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -metrics.cols, ArrowDown: metrics.cols }[e.key];
        move(node.dataset.foId, Math.max(0, Math.min(ids.length - 1, i + offset)));
      }
    });
    vp.addEventListener(
      'scroll',
      () => {
        if (drag?.active) {
          drag.viewportChanged = true;
          queueDrag();
          return;
        }
        if (scrollFrame) return;
        scrollFrame = requestAnimationFrame(() => {
          scrollFrame = 0;
          if (!drag?.active) render();
        });
      },
      { passive: true }
    );
    observer = new ResizeObserver(() => {
      measure();
      render();
      queueDrag();
    });
    observer.observe(vp);
    const closeGuard = (e) => {
      if (busy) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    const closeClick = (e) => {
      if (e.target.closest('[data-action="close"]')) closeGuard(e);
    };
    function cleanup() {
      if (drag) {
        clearTimeout(drag.timer);
        drag.anchor?.remove();
        drag = null;
        cancelAnimationFrame(frame);
      }
      disposed = true;
      observer?.disconnect();
      cancelAnimationFrame(scrollFrame);
      d.removeEventListener('cancel', closeGuard);
      d.removeEventListener('click', closeClick, true);
    }
    d.addEventListener('cancel', closeGuard);
    d.addEventListener('click', closeClick, true);
    d.addEventListener('close', cleanup, { once: true });
    $('#fo-cancel').onclick = () => {
      if (!busy) closeDialog();
    };
    $('#fo-save').onclick = async () => {
      if (busy || drag || !changed()) return;
      setError('');
      if (admin && !cloud && snapshotScope === 'admin' && navigator.onLine) {
        busy = true;
        orderBusy = true;
        updateSelection();
        $('#fo-cancel').disabled = true;
        $('#fo-save').textContent = '正在重新连接…';
        try {
          await refresh({ quiet: true, force: true });
        } finally {
          busy = false;
          orderBusy = false;
          if (!disposed && d.open) {
            $('#fo-cancel').disabled = false;
            $('#fo-save').innerHTML = icon('check') + ' 完成排序';
            updateSelection();
          }
        }
      }
      if (disposed) return;
      if (!admin || !cloud || snapshotScope !== 'admin') {
        setError('云端尚未连接，调整暂时保留，请恢复连接后再保存。');
        return;
      }
      const now = ordered(kind).map((x) => x.id);
      if (
        now.length !== initial.length ||
        now.some((id, i) => id !== initial[i]) ||
        (items.find((x) => x.kind === 'preference' && x.id === prefId)?.version || 0) !== baseVersion
      ) {
        setError('其他设备已修改列表，请取消并重新进入排序，避免覆盖。');
        return;
      }
      busy = true;
      orderBusy = true;
      updateSelection();
      $('#fo-cancel').disabled = true;
      $('#fo-save').textContent = '正在保存…';
      try {
        await mutate('preference', prefId, { ids: ids.slice() }, 'save', baseVersion);
        notify('顺序已保存');
        busy = false;
        closeDialog();
      } catch (err) {
        if (!disposed)
          setError(err.status === 409 ? '其他设备已修改排序，请取消并重新进入。' : err.message || '保存失败，请重试。');
      } finally {
        orderBusy = false;
        busy = false;
        if (!disposed && d.open) {
          $('#fo-cancel').disabled = false;
          $('#fo-save').innerHTML = icon('check') + ' 完成排序';
          updateSelection();
        }
      }
    };
    measure();
    render();
    updateSelection();
    updateSearch();
    search.focus({ preventScroll: true });
  }

  const localCatalogReady = restorePublicCache();
  studioProgress('syncing', 1, localCatalogReady ? '本地公开目录已读取' : '页面已启动，等待首次云端目录');
  header();
  if (page === 'home') {
    home();
    startStudioEntrance();
  } else {
    const params = new URLSearchParams(location.search);
    query = params.get('q') || '';
    onlyFav = params.get('fav') === '1';
    pageShell();
  }
  if (localCatalogReady) paintSnapshot();
  document.addEventListener(
    'click',
    (e) => {
      if (!moveMode) return;
      const tile = e.target.closest('[data-move-id]');
      if (!tile) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      toggleMove(tile.dataset.moveId);
    },
    true
  );
  $('#dialog').addEventListener('cancel', (e) => {
    if (moveBusy) e.preventDefault();
  });
  document.addEventListener('click', handleClick);
  $('#dialog').addEventListener('close', () => {
    if ($('#dialog').dataset.variant === 'home-favorites') {
      favoriteToken++;
      favoriteRows = [];
      favoriteIconSites.clear();
      favoriteAnchor = null;
      const a = $('[data-action="home-favorites"]');
      a?.setAttribute('aria-expanded', 'false');
      a?.focus({ preventScroll: true });
    }
    if ($('#dialog').dataset.variant === 'recent') {
      recentToken++;
      recentSnapshot = null;
      recentAnchor = null;
      const a = $('[data-action="recent-nav"]');
      a?.setAttribute('aria-expanded', 'false');
      a?.focus({ preventScroll: true });
    }
    if (kind && !['search', 'account', 'detail'].includes($('#dialog').dataset.variant)) renderGrid();
  });
  $('#dialog').addEventListener('click', recordPanelRecent);
  $('#dialog').addEventListener('auxclick', recordPanelRecent);
  $('#dialog').addEventListener('click', (e) => {
    if (e.target !== $('#dialog') || !(recentDialogOpen() || favoriteDialogOpen())) return;
    const r = e.target.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDialog();
  });
  addEventListener('resize', () => {
    if (recentDialogOpen()) positionRecent();
    if (favoriteDialogOpen()) positionHomeFavorites();
  });
  addEventListener('pageshow', (e) => {
    if (e.persisted) {
      mutationEpoch++;
      clearSnapshot();
      restorePublicCache();
      cloudState = 'checking';
      paintSnapshot();
      refresh({ quiet: true, force: true });
    }
  });
  addEventListener('pagehide', (e) => {
    if (e.persisted) {
      mutationEpoch++;
      clearSnapshot();
      restorePublicCache();
      cloudState = 'checking';
      clearDialog();
      paintSnapshot();
    }
  });
  addEventListener('focus', () => {
    if (!$('#dialog').open) refresh({ quiet: true, force: false });
  });
  addEventListener('storage', (e) => {
    if (page === 'home' && e.key === 'fxstudio_home_cover_revision' && !document.hidden && !$('#dialog').open)
      refresh({ quiet: true, force: true });
  });
  addEventListener('offline', () => {
    cloud = false;
    cloudState = 'offline';
    studioProgress('offline', 0, '网络离线；保留已有内容');
    paintSnapshot();
  });
  addEventListener('online', () => {
    studioNextRetry = 0;
    if (!$('#dialog').open) refresh({ quiet: true, force: true }).then(() => seedReleaseHistoryIfNeeded());
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !$('#dialog').open) refresh({ quiet: true, force: false });
  });
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (!$('#dialog').open || $('#dialog').dataset.variant === 'search') globalSearch();
    }
  });
  refresh({ quiet: true }).then(() => seedReleaseHistoryIfNeeded());
  window.FXAppearance?.start();
  setInterval(() => {
    if (
      !document.hidden &&
      navigator.onLine &&
      !$('#dialog').open &&
      !refreshing &&
      !studioWrites &&
      Date.now() >= studioNextRetry &&
      Date.now() - lastRefresh >= (studioFailures ? 15000 : 45000)
    )
      refresh({ quiet: true }).then(() => seedReleaseHistoryIfNeeded());
  }, 10000);
  if ('serviceWorker' in navigator && window.isSecureContext)
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {});
})();
