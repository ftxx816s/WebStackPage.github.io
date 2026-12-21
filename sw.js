/* V22.41: local-first public shell, bounded public media, never cache private APIs. */
const SW_VERSION = 'fxnav-shell-v2241-clean1';
const SHELL_CACHE = SW_VERSION + '-shell',
  STATIC_CACHE = SW_VERSION + '-static';
const MEDIA_CACHE = 'fxnav-public-media-v2225';
const SHELLS = ['/', '/cn/', '/design/', '/prompts/', '/resource/', '/time/'];
const CORE_STATIC_URLS = [
  '/assets/nav/builtins.js?v=2241c1',
  '/assets/nav/base.css?v=2241c1',
  '/assets/nav/themes.css?v=2241c1',
  '/assets/nav/navigation.js?v=2241c1',
  '/assets/runtime/brand-mark-c8629aa2.png',
  '/assets/runtime/favicon-985ed977.png',
  '/assets/runtime/fontawesome-2adefcbc.woff2',
  '/assets/runtime/neon-reference-bg-1fb3c28a.webp',
  '/assets/runtime/manager-ui-v1998.css?v=2149-theme-sync',
  '/assets/runtime/manager-ui-v1998.js?v=2241c1',
  '/assets/studio-v2100/sync-ui.css?v=2241c1',
  '/assets/studio-v2100/sync-ui.js?v=2241c1',
  '/assets/studio-v2100/studio.css?v=2241c1',
  '/assets/studio-v2100/studio.js?v=2241c1',
  '/assets/studio-v2100/backup.js?v=2212',
  '/assets/studio-v2100/backup.css?v=2149',
  '/assets/studio-v2100/baozi.js?v=2241c1',
  '/assets/studio-v2100/appearance.js?v=2149',
  '/assets/studio-v2100/catalog.js?v=2241c1',
];
async function boundedFetch(input, timeout = 12000, options = {}) {
  const c = new AbortController(),
    timer = setTimeout(() => c.abort(), timeout);
  try {
    return await fetch(input, { ...options, signal: c.signal });
  } finally {
    clearTimeout(timer);
  }
}
async function validShell(response, key) {
  if (!response?.ok || response.type !== 'basic') return false;
  const html = await response.clone().text();
  if (!html.includes('baozi.js?v=2241c1')) return false;
  return key === '/cn/'
    ? html.includes('build:"V22.41"') &&
        html.includes('builtins.js?v=2241c1') &&
        html.includes('navigation.js?v=2241c1') &&
        html.includes('themes.css?v=2241c1')
    : html.includes('BUILD V22.41') && html.includes('studio.js?v=2241c1') && html.includes('studio.css?v=2241c1');
}
async function pool(items, limit, fn) {
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        await fn(items[cursor++]);
      }
    })
  );
}
self.addEventListener('install', (e) =>
  e.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL_CACHE),
        statics = await caches.open(STATIC_CACHE);
      await pool(SHELLS, 3, async (path) => {
        const res = await boundedFetch(path, 60000, { cache: 'reload', credentials: 'same-origin' });
        if (!(await validShell(res, path))) throw Error('Invalid V22.41 shell ' + path);
        await shell.put(path, res);
      });
      await pool(CORE_STATIC_URLS, 4, async (path) => {
        const res = await boundedFetch(path, 60000, { cache: 'reload', credentials: 'same-origin' });
        if (!res.ok || res.type !== 'basic' || /text\/html/i.test(res.headers.get('Content-Type') || ''))
          throw Error('Missing core ' + path);
        await statics.put(path, res);
      });
      await self.skipWaiting();
    })()
  )
);
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      // Preserve one older generation for tabs opened before the update. Never serve its HTML as V22.41.
      const names = (await caches.keys()).filter(
        (n) => n.startsWith('fxnav-shell-') && ![SHELL_CACHE, STATIC_CACHE].includes(n)
      );
      const keep = new Set(names.slice(-2));
      await Promise.all(names.filter((n) => !keep.has(n)).map((n) => caches.delete(n)));
      await self.clients.claim();
    })()
  )
);
function shellKey(path) {
  path = path.replace(/\/index\.html$/, '/');
  if (path === '/index.html') path = '/';
  if (path === '/cn' || path === '/toolbox' || path === '/toolbox/') return '/cn/';
  if (path === '/en' || path === '/en/') return '/';
  if (/^\/resource(?:\/(?:ai|assets|documents|fonts|heritage|icons|inspiration|mockups|other|templates))?\/?$/.test(path))
    return '/resource/';
  if (/^\/(cn|design|prompts|time)\/?$/.test(path)) return path.replace(/\/?$/, '/');
  return path === '/' ? '/' : null;
}
// Only already-public, immutable-version image URLs; no record images, JSON, credentials, or writes.
function publicMedia(url) {
  if (url.origin !== self.location.origin) return false;
  const q = url.searchParams,
    keys = [...q.keys()];
  if (url.pathname === '/api/studio')
    return (
      keys.length === 5 &&
      q.get('mode') === 'cover' &&
      ['tool', 'resource'].includes(q.get('kind')) &&
      q.get('access') === 'public' &&
      /^[a-zA-Z0-9_-]{1,100}$/.test(q.get('id') || '') &&
      /^[1-9]\d*$/.test(q.get('v') || '')
    );
  if (url.pathname === '/api/data')
    return (
      keys.length === 3 &&
      q.get('mode') === 'icon' &&
      /^[a-zA-Z0-9_-]{1,200}$/.test(q.get('site') || '') &&
      !!q.get('v') &&
      q.get('v').length <= 100
    );
  return false;
}
const mediaInFlight = new Map();
async function getMedia(url) {
  const key = url.href;
  const cache = await caches.open(MEDIA_CACHE),
    hit = await cache.match(key);
  if (hit) return hit;
  if (mediaInFlight.has(key)) return (await mediaInFlight.get(key)).clone();
  const job = (async () => {
    const res = await boundedFetch(key, 30000, { credentials: 'omit', cache: 'no-store' });
    if (
      res.ok &&
      res.type === 'basic' &&
      /^image\/(png|jpeg|webp|gif|svg\+xml|x-icon|vnd.microsoft.icon|avif)(?:;|$)/i.test(
        res.headers.get('Content-Type') || ''
      )
    ) {
      try {
        const size = Number(res.headers.get('Content-Length')) || 0;
        if (size <= 512 * 1024) {
          const bytes = await res.clone().arrayBuffer();
          if (bytes.byteLength <= 512 * 1024) {
            await cache.put(key, res.clone());
            const keys = await cache.keys();
            if (keys.length > 360) await Promise.all(keys.slice(0, keys.length - 360).map((k) => cache.delete(k)));
          }
        }
      } catch (_) {}
    }
    return res;
  })();
  mediaInFlight.set(key, job);
  try {
    return (await job).clone();
  } finally {
    mediaInFlight.delete(key);
  }
}
let warming = false;
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'warm-public-media' || !Array.isArray(e.data.urls) || warming) return;
  const urls = [...new Set(e.data.urls.slice(0, 360))]
    .map((s) => {
      try {
        return new URL(s, self.location.origin);
      } catch {
        return null;
      }
    })
    .filter((u) => u && publicMedia(u));
  warming = true;
  e.waitUntil(
    (async () => {
      const start = Date.now();
      await pool(urls, 2, async (u) => {
        if (Date.now() - start > 90000) return;
        try {
          await getMedia(u);
        } catch {}
      });
    })().finally(() => (warming = false))
  );
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (publicMedia(url) && req.destination === 'image') {
    event.respondWith(getMedia(url).catch(() => Response.error()));
    return;
  }
  if (url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    const key = shellKey(url.pathname);
    if (!key) return;
    if (/^\/(toolbox|en)(?:\/index\.html|\/)?$/.test(url.pathname)) {
      event.respondWith(Response.redirect(new URL(key + url.search, self.location.origin).href, 302));
      return;
    }
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE),
          hit = await cache.match(key);
        if (hit) return hit;
        try {
          const fresh = await boundedFetch(req, 60000, { cache: 'no-cache' });
          if (await validShell(fresh, key)) {
            await cache.put(key, fresh.clone());
            return fresh;
          }
        } catch {}
        return new Response('首次访问需要联网下载完整页面；请联网后刷新。', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      })()
    );
    return;
  }
  if (url.pathname.startsWith('/assets/'))
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE),
          hit = await cache.match(req);
        if (hit) return hit;
        const res = await boundedFetch(req, 60000);
        if (res.ok && res.type === 'basic')
          try {
            await cache.put(req, res.clone());
          } catch {}
        return res;
      })()
    );
});
