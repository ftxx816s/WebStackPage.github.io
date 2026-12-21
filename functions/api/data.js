const API_VERSION = '20.09';
import { V17_CATEGORIES, V17_SITES } from '../../assets/nav/builtins.js';
import { json, requireAuth, sameOrigin, verifySession, normalizeUsername } from '../_shared/auth.js';

const BACKUP_KEEP = 20,
  MAX_ICON_BYTES = 1024 * 1024,
  AUTO_MAINTENANCE_MS = 7 * 24 * 60 * 60 * 1000,
  KV_ORPHAN_DELETE_LIMIT = 100,
  MAX_PURGE_SITES_V1964 = 500;

function bookmarkUrls(value) {
  try {
    const parsed = new URL(String(value));
    if (!/^https?:$/.test(parsed.protocol)) return null;
    const { href: url, origin } = parsed;
    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase();
    if (parsed.pathname !== '/') parsed.pathname = parsed.pathname.replace(/\/+$/, '');
    return { url, normalizedUrl: parsed.href, origin };
  } catch {
    return null;
  }
}
function normalizeUrl(value) {
  return bookmarkUrls(value)?.normalizedUrl || '';
}
function domainOf(value) {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}
function rootDomain(host) {
  const clean = String(host || '')
    .toLowerCase()
    .replace(/^www\./, '');
  const p = clean.split('.').filter(Boolean);
  if (p.length <= 2) return clean;
  const s = p.slice(-2).join('.'),
    special = new Set([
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
  return special.has(s) && p.length >= 3 ? p.slice(-3).join('.') : p.slice(-2).join('.');
}
// Only a completed synchronous flag is retained; never retain a request-owned Promise.
let schemaReadyV2009 = false;
async function ensureSchema(env) {
  if (!env?.DB) throw new Error('Missing D1 binding: DB');
  if (schemaReadyV2009) return;
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS categories_v17(name TEXT PRIMARY KEY,icon TEXT NOT NULL DEFAULT '•',sort_order INTEGER NOT NULL DEFAULT 0,is_builtin INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS sites_v17(id TEXT PRIMARY KEY,name TEXT NOT NULL,url TEXT NOT NULL,normalized_url TEXT NOT NULL UNIQUE,domain TEXT NOT NULL,root_domain TEXT NOT NULL,full_title TEXT,category_name TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,is_favorite INTEGER NOT NULL DEFAULT 0,is_deleted INTEGER NOT NULL DEFAULT 0,is_custom INTEGER NOT NULL DEFAULT 0,icon_url TEXT,icon_key TEXT,icon_cache_version TEXT,visit_count INTEGER NOT NULL DEFAULT 0,last_visited_at TEXT,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`
  ).run();
  // Additive-only migration for existing D1 databases; never rebuild or clear user tables.
  const siteColumns = (await env.DB.prepare(`PRAGMA table_info(sites_v17)`).all()).results || [];
  if (!siteColumns.some((column) => String(column.name) === 'icon_cache_version')) {
    try {
      await env.DB.prepare(`ALTER TABLE sites_v17 ADD COLUMN icon_cache_version TEXT`).run();
    } catch (error) {
      if (!/duplicate column name/i.test(String(error?.message || error))) throw error;
    }
  }
  await env.DB.prepare(
    `CREATE INDEX IF NOT EXISTS idx_sites_v17_category_sort ON sites_v17(category_name,sort_order)`
  ).run();
  await env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_sites_v17_root_domain ON sites_v17(root_domain)`).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS settings_v17(owner TEXT NOT NULL,key TEXT NOT NULL,value TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(owner,key))`
  ).run();
  // V19.90 Repair 08: shared admin activity is append-only metadata in its own table.
  // This is additive; it does not alter navigation rows, settings_v17, or the D1 revision.
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS manager_activity_v1(owner TEXT NOT NULL,event_id TEXT NOT NULL,event_time INTEGER NOT NULL,event_type TEXT NOT NULL,message TEXT NOT NULL,PRIMARY KEY(owner,event_id))`
  ).run();
  await env.DB.prepare(
    `CREATE INDEX IF NOT EXISTS idx_manager_activity_v1_time ON manager_activity_v1(owner,event_time DESC)`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS backups_v17(id INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT NOT NULL,revision INTEGER NOT NULL,snapshot TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`
  ).run();
  // Permanent deletion markers prevent older devices and restored snapshots from reviving purged IDs.
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS purged_sites_v1964(owner TEXT NOT NULL,id TEXT NOT NULL,deleted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(owner,id))`
  ).run();
  // V19.68: CHECK constraint turns a stale revision into a SQL failure inside the atomic D1 batch.
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS sync_revision_guard_v1968(owner TEXT PRIMARY KEY,expected INTEGER NOT NULL,actual INTEGER NOT NULL,CONSTRAINT sync_revision_guard_v1968 CHECK(expected=actual))`
  ).run();

  schemaReadyV2009 = true;
}
async function getSetting(env, owner, key, db = env.DB) {
  const r = await db.prepare(`SELECT value FROM settings_v17 WHERE owner=? AND key=?`).bind(owner, key).first();
  return r?.value ?? null;
}
async function setSetting(env, owner, key, value) {
  await env.DB.prepare(
    `INSERT INTO settings_v17(owner,key,value,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP`
  )
    .bind(owner, key, String(value))
    .run();
}
async function getRevision(env, owner, db = env.DB) {
  return Number(await getSetting(env, owner, 'revision', db)) || 0;
}
// V19.87: every D1 mutation that changes client-visible data advances the
// revision in the SAME transaction. Retry only revision races; never blind-write.
async function commitRevisionMutationV1987(env, owner, build, { retries = 3 } = {}) {
  let lastConflict = null;
  for (let attempt = 0; attempt < retries; attempt++) {
    const current = await getRevision(env, owner),
      next = current + 1;
    const built = await build(current, next);
    if (built?.unchanged) return { revision: current, unchanged: true, ...(built.result || {}) };
    const statements = [
      ...(built?.statements || []),
      env.DB.prepare(
        `INSERT INTO settings_v17(owner,key,value,updated_at) VALUES(?,'revision',?,CURRENT_TIMESTAMP) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP`
      ).bind(owner, String(next)),
    ];
    try {
      await commitAtomicV1968(env, owner, current, statements);
      return { revision: next, ...(built?.result || {}) };
    } catch (err) {
      if (err?.status === 409 && attempt + 1 < retries) {
        lastConflict = err;
        continue;
      }
      throw err;
    }
  }
  throw lastConflict || new Error('D1 revision changed repeatedly; retry the operation.');
}
async function seedIfNeeded(env, owner) {
  const row = await env.DB.prepare(`SELECT 1 AS present FROM sites_v17 LIMIT 1`).first();
  if (row || (await getSetting(env, owner, 'revision')) !== null) return;

  const sites = V17_SITES.map((site) => {
    const domain = domainOf(site.url);
    return { ...site, normalizedUrl: normalizeUrl(site.url), domain, rootDomain: rootDomain(domain) };
  });
  const statements = [
    env.DB.prepare(
      `INSERT OR IGNORE INTO categories_v17(name,icon,sort_order,is_builtin)
      SELECT json_extract(value,'$.name'),json_extract(value,'$.icon'),json_extract(value,'$.sort'),1
      FROM json_each(?)`
    ).bind(JSON.stringify(V17_CATEGORIES)),
    env.DB.prepare(
      `INSERT OR IGNORE INTO sites_v17(id,name,url,normalized_url,domain,root_domain,full_title,category_name,sort_order,is_custom)
      SELECT json_extract(value,'$.id'),json_extract(value,'$.name'),json_extract(value,'$.url'),
        json_extract(value,'$.normalizedUrl'),json_extract(value,'$.domain'),json_extract(value,'$.rootDomain'),
        json_extract(value,'$.fullTitle'),json_extract(value,'$.category'),json_extract(value,'$.sort'),0
      FROM json_each(?)`
    ).bind(JSON.stringify(sites)),
    env.DB.prepare(`INSERT INTO settings_v17(owner,key,value) VALUES(?,'revision','1')`).bind(owner),
  ];
  // Publish the seed and its initial revision together so readers never see a partial catalog.
  try {
    await commitAtomicV1968(env, owner, 0, statements);
  } catch (error) {
    if (error?.status !== 409) throw error;
  }
}
function dataUrlParts(v) {
  const m = String(v || '').match(/^data:(image\/(?:png|jpeg|jpg|webp|gif|x-icon|vnd\.microsoft\.icon));base64,(.+)$/i);
  if (!m) return null;
  try {
    const raw = atob(m[2]),
      bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    return { type: m[1].replace('image/jpg', 'image/jpeg'), bytes };
  } catch {
    return null;
  }
}
async function migrateFromV16(env, owner) {
  if (await getSetting(env, owner, 'migrated_v16')) return 'already';
  let source = 'seed-only';
  let old = null;
  try {
    old = await env.DB.prepare(`SELECT data FROM nav_state WHERE owner=? LIMIT 1`).bind(owner).first();
  } catch (err) {
    if (
      !String(err?.message || err)
        .toLowerCase()
        .includes('no such table: nav_state')
    )
      throw err;
  }
  if (old?.data) {
    const d = JSON.parse(old.data);
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('V16 migration source is not a valid object.');
    source = 'nav_state';
    if (Array.isArray(d.customCategories)) {
      for (let i = 0; i < d.customCategories.length; i++) {
        const c = d.customCategories[i];
        if (c?.name)
          await env.DB.prepare(`INSERT OR IGNORE INTO categories_v17(name,icon,sort_order,is_builtin) VALUES(?,?,?,0)`)
            .bind(String(c.name), String(c.icon || '•'), 100 + i)
            .run();
      }
    }
    if (Array.isArray(d.custom)) {
      for (const site of d.custom) {
        const urls = bookmarkUrls(site?.url);
        if (!urls) continue;
        const domain = domainOf(urls.url),
          cat = String(d.categoryOverrides?.[site.id] || site.category || V17_CATEGORIES[0].name);
        await env.DB.prepare(
          `INSERT OR IGNORE INTO sites_v17(id,name,url,normalized_url,domain,root_domain,full_title,category_name,sort_order,is_custom,icon_url) VALUES(?,?,?,?,?,?,?,?,?,1,?)`
        )
          .bind(
            String(site.id),
            String(site.name || domain),
            urls.url,
            urls.normalizedUrl,
            domain,
            rootDomain(domain),
            String(site.fullTitle || site.name || domain),
            cat,
            999,
            String(site.iconUrl || '')
          )
          .run();
      }
    }
    if (d.siteEdits && typeof d.siteEdits === 'object' && !Array.isArray(d.siteEdits)) {
      for (const [id, e] of Object.entries(d.siteEdits)) {
        const urls = bookmarkUrls(e?.url);
        if (!urls) continue;
        const domain = domainOf(urls.url);
        await env.DB.prepare(
          `UPDATE sites_v17 SET name=?,url=?,normalized_url=?,domain=?,root_domain=?,full_title=?,icon_url=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`
        )
          .bind(
            String(e?.name || domain),
            urls.url,
            urls.normalizedUrl,
            domain,
            rootDomain(domain),
            String(e?.name || domain),
            String(e?.iconUrl || ''),
            id
          )
          .run();
      }
    }
    if (d.categoryOverrides && typeof d.categoryOverrides === 'object' && !Array.isArray(d.categoryOverrides)) {
      for (const [id, cat] of Object.entries(d.categoryOverrides))
        await env.DB.prepare(`UPDATE sites_v17 SET category_name=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
          .bind(String(cat), id)
          .run();
    }
    if (Array.isArray(d.favorites))
      for (const id of d.favorites)
        await env.DB.prepare(`UPDATE sites_v17 SET is_favorite=1 WHERE id=?`).bind(String(id)).run();
    if (Array.isArray(d.hiddenSites))
      for (const id of d.hiddenSites)
        await env.DB.prepare(`UPDATE sites_v17 SET is_deleted=1 WHERE id=?`).bind(String(id)).run();
    if (Array.isArray(d.categoryOrder))
      for (let i = 0; i < d.categoryOrder.length; i++)
        await env.DB.prepare(`UPDATE categories_v17 SET sort_order=? WHERE name=?`)
          .bind(i, String(d.categoryOrder[i]))
          .run();
    if (d.categoryIconOverrides && typeof d.categoryIconOverrides === 'object' && !Array.isArray(d.categoryIconOverrides)) {
      for (const [name, icon] of Object.entries(d.categoryIconOverrides))
        await env.DB.prepare(`UPDATE categories_v17 SET icon=? WHERE name=?`)
          .bind(String(icon || '•'), String(name))
          .run();
    }
    if (d.siteOrder && typeof d.siteOrder === 'object' && !Array.isArray(d.siteOrder)) {
      for (const [cat, ids] of Object.entries(d.siteOrder)) {
        if (!Array.isArray(ids)) continue;
        for (let i = 0; i < ids.length; i++)
          await env.DB.prepare(`UPDATE sites_v17 SET sort_order=?,category_name=? WHERE id=?`)
            .bind(i, String(cat), String(ids[i]))
            .run();
      }
    }
    const ui = {
      recents: Array.isArray(d.recents) ? d.recents : [],
      usageStats: d.usageStats && typeof d.usageStats === 'object' && !Array.isArray(d.usageStats) ? d.usageStats : {},
      density: d.density || 'comfortable',
      theme: d.theme || 'dark',
    };
    await setSetting(env, owner, 'ui', JSON.stringify(ui));
    if (env.KV && d.iconOverrides && typeof d.iconOverrides === 'object' && !Array.isArray(d.iconOverrides)) {
      for (const [id, val] of Object.entries(d.iconOverrides)) {
        const icon = dataUrlParts(val);
        if (!icon || icon.bytes.byteLength > MAX_ICON_BYTES) continue;
        const key = `custom:${owner}:${id}:${crypto.randomUUID()}`;
        await env.KV.put(key, icon.bytes, { metadata: { contentType: icon.type, kind: 'custom', createdAt: Date.now() } });
        await env.DB.prepare(`UPDATE sites_v17 SET icon_key=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(key, id).run();
      }
    }
  }
  // Set the migration marker only after every source read and write completed.
  // A real V16 import also advances the shared revision so every open device
  // notices the imported D1 rows/settings instead of treating the old revision
  // as unchanged. The import steps remain idempotent if a request is interrupted.
  if (source === 'nav_state') {
    await commitRevisionMutationV1987(env, owner, async () => ({
      statements: [
        env.DB.prepare(
          `INSERT INTO settings_v17(owner,key,value,updated_at) VALUES(?,'migrated_v16','1',CURRENT_TIMESTAMP) ON CONFLICT(owner,key) DO UPDATE SET value='1',updated_at=CURRENT_TIMESTAMP`
        ).bind(owner),
      ],
    }));
  } else {
    await setSetting(env, owner, 'migrated_v16', '1');
  }
  return source;
}
async function buildBootstrap(env, owner, migrationSource, { publicView = false } = {}) {
  // Start at the primary, then keep all reads in one sequentially-consistent
  // D1 session. Revision-before/after detects writes interleaved with snapshot
  // construction, so a device never accepts a mixed-revision bootstrap.
  const db = typeof env.DB.withSession === 'function' ? env.DB.withSession('first-primary') : env.DB;
  const sql = publicView
    ? `SELECT id,name,url,normalized_url,domain,root_domain,full_title,category_name,sort_order,0 AS is_favorite,0 AS is_deleted,is_custom,icon_url,CASE WHEN icon_key IS NOT NULL THEN 1 ELSE 0 END AS has_custom_icon,CASE WHEN icon_key IS NOT NULL THEN substr(icon_key,-36) ELSE COALESCE(NULLIF(icon_cache_version,''),updated_at) END AS icon_version,visit_count,last_visited_at,updated_at,created_at FROM sites_v17 WHERE is_deleted=0 ORDER BY category_name,sort_order,name`
    : `SELECT id,name,url,normalized_url,domain,root_domain,full_title,category_name,sort_order,is_favorite,is_deleted,is_custom,icon_url,CASE WHEN icon_key IS NOT NULL THEN 1 ELSE 0 END AS has_custom_icon,CASE WHEN icon_key IS NOT NULL THEN substr(icon_key,-36) ELSE COALESCE(NULLIF(icon_cache_version,''),updated_at) END AS icon_version,visit_count,last_visited_at,updated_at,created_at FROM sites_v17 ORDER BY category_name,sort_order,name`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const revisionBefore = await getRevision(env, owner, db);
    const cats = (await db.prepare(`SELECT * FROM categories_v17 ORDER BY sort_order,name`).all()).results || [];
    const sites = (await db.prepare(sql).all()).results || [];
    let settings = {};
    try {
      const ui = JSON.parse((await getSetting(env, owner, 'ui', db)) || '{}') || {};
      settings = publicView
        ? {
            categoryTitles:
              ui.categoryTitles && typeof ui.categoryTitles === 'object' && !Array.isArray(ui.categoryTitles)
                ? ui.categoryTitles
                : {},
          }
        : ui;
    } catch {
      settings = {};
    }
    const revisionAfter = await getRevision(env, owner, db);
    if (revisionBefore === revisionAfter) {
      return {
        ok: true,
        revision: revisionAfter,
        migrationSource,
        categories: cats,
        sites,
        settings,
        iconStore: 'kv',
        kv: !!env.KV,
        access: publicView ? 'guest' : 'admin',
        authenticated: !publicView,
      };
    }
  }
  const error = new Error('D1 data changed repeatedly while building the latest snapshot. Please retry the read.');
  error.status = 503;
  error.code = 'D1_SNAPSHOT_BUSY';
  throw error;
}
async function backupSnapshot(env, owner) {
  const snap = await buildBootstrap(env, owner, 'backup');
  const revision = Number(snap.revision) || 0;
  await env.DB.prepare(`INSERT INTO backups_v17(owner,revision,snapshot,created_at) VALUES(?,?,?,CURRENT_TIMESTAMP)`)
    .bind(owner, revision, JSON.stringify(snap))
    .run();
  await env.DB.prepare(
    `DELETE FROM backups_v17 WHERE owner=? AND id NOT IN (SELECT id FROM backups_v17 WHERE owner=? ORDER BY id DESC LIMIT ?)`
  )
    .bind(owner, owner, BACKUP_KEEP)
    .run();
  return revision;
}

async function listBackups(env, owner) {
  const rows =
    (
      await env.DB.prepare(`SELECT id,revision,snapshot,created_at FROM backups_v17 WHERE owner=? ORDER BY id DESC LIMIT ?`)
        .bind(owner, BACKUP_KEEP)
        .all()
    ).results || [];
  const backups = rows.map((row) => {
    let siteCount = 0,
      categoryCount = 0;
    try {
      const snap = JSON.parse(row.snapshot || '{}');
      siteCount = Array.isArray(snap.sites) ? snap.sites.length : 0;
      categoryCount = Array.isArray(snap.categories) ? snap.categories.length : 0;
    } catch {}
    return { id: Number(row.id), revision: Number(row.revision) || 0, createdAt: row.created_at, siteCount, categoryCount };
  });
  return json({ ok: true, backups });
}
function backupToSyncBody(snapshot, currentRevision) {
  const cats = (Array.isArray(snapshot?.categories) ? snapshot.categories : []).map((c) => ({
    name: String(c?.name || ''),
    icon: String(c?.icon || '•'),
    sortOrder: Number(c?.sort_order ?? c?.sortOrder) || 0,
    isBuiltin: Number(c?.is_builtin ?? c?.isBuiltin) !== 0,
  }));
  const sites = (Array.isArray(snapshot?.sites) ? snapshot.sites : []).map((s) => ({
    id: String(s?.id || ''),
    name: String(s?.name || ''),
    url: String(s?.url || ''),
    fullTitle: String(s?.full_title ?? s?.fullTitle ?? s?.name ?? ''),
    category: String(s?.category_name ?? s?.category ?? ''),
    sortOrder: Number(s?.sort_order ?? s?.sortOrder) || 0,
    isFavorite: Number(s?.is_favorite ?? s?.isFavorite) !== 0,
    isDeleted: Number(s?.is_deleted ?? s?.isDeleted) !== 0,
    isCustom: Number(s?.is_custom ?? s?.isCustom) !== 0,
    iconUrl: String(s?.icon_url ?? s?.iconUrl ?? ''),
  }));
  return {
    baseRevision: currentRevision,
    force: true,
    categories: cats,
    sites,
    settings: snapshot?.settings && typeof snapshot.settings === 'object' ? snapshot.settings : {},
  };
}
async function restoreBackup(env, owner, id, expectedRevision) {
  const row = await env.DB.prepare(`SELECT snapshot FROM backups_v17 WHERE owner=? AND id=? LIMIT 1`)
    .bind(owner, id)
    .first();
  if (!row?.snapshot) return json({ ok: false, error: 'Backup not found.' }, 404);
  let snap = null;
  try {
    snap = JSON.parse(row.snapshot);
  } catch {
    return json({ ok: false, error: 'Backup is corrupted.' }, 500);
  }
  const current = await getRevision(env, owner);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== current)
    return json({ ok: false, error: 'Revision conflict. Refresh D1 before restoring this backup.', revision: current }, 409);
  return await syncSnapshot(env, owner, backupToSyncBody(snap, current), { allowSiteDeletes: true });
}
// V19.72: reject loopback, private, link-local, reserved IPv4 and all literal IPv6
// for untrusted server-side fetches. URL.hostname includes brackets for IPv6.
// Bounded JSON parser protects D1 sync and recovery endpoints against oversized bodies.
async function readBoundedJsonV1972(request, maxBytes) {
  const length = request.headers.get('content-length');
  if (length !== null && Number(length) > maxBytes) {
    const e = new Error('Request body exceeds safe size limit.');
    e.status = 413;
    throw e;
  }
  if (!request.body) return {};
  const reader = request.body.getReader(),
    parts = [];
  let count = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > maxBytes) {
        await reader.cancel().catch(() => {});
        const e = new Error('Request body exceeds safe size limit.');
        e.status = 413;
        throw e;
      }
      parts.push(value);
    }
    const bytes = new Uint8Array(count);
    let pos = 0;
    for (const part of parts) {
      bytes.set(part, pos);
      pos += part.byteLength;
    }
    try {
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      const e = new Error('Invalid JSON body.');
      e.status = 400;
      throw e;
    }
  } finally {
    reader.releaseLock();
  }
}
function privateHost(host) {
  const h = String(host || '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  if (
    !h ||
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.lan') ||
    h.endsWith('.test') ||
    h.endsWith('.invalid')
  )
    return true;
  // A literal IPv6 destination can contain embedded IPv4 and local interfaces;
  // conservative denial avoids normalization and mapped-address bypasses.
  if (h.startsWith('[') || h.includes(':')) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b, c, d] = m.slice(1).map(Number);
    if ([a, b, c, d].some((x) => x > 255)) return true;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // carrier NAT
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && (b === 168 || (b === 0 && c === 0) || (b === 0 && c === 2) || (b === 88 && c === 99))) return true;
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if ((a === 192 && b === 168) || (a === 192 && b === 0 && c === 0)) return true;
    return false;
  }
  // Non-canonical numeric hosts (URL parser normalizes most of them to dotted IPv4).
  if (/^\d+(?:\.\d+)*$/.test(h)) return true;
  return false;
}
function checkedRemoteUrl(input) {
  try {
    const u = new URL(input);
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || privateHost(u.hostname)) return null;
    // No direct access to arbitrary service ports from image probes.
    if (u.port && !['443', '80'].includes(u.port)) return null;
    return u;
  } catch {
    return null;
  }
}
async function refreshIcons(env, owner, ids) {
  if (!env.KV) return json({ ok: false, error: 'Missing KV binding: KV' }, 500);
  const clean = [...new Set((Array.isArray(ids) ? ids : []).map(String))].slice(0, 12);
  let refreshed = 0,
    skipped = 0,
    failed = 0,
    next = 0;
  const refreshedRecords = [];
  async function worker() {
    while (next < clean.length) {
      const id = clean[next++];
      try {
        const site = await env.DB.prepare(
          `SELECT name,url,domain,root_domain,icon_url,icon_key,icon_cache_version FROM sites_v17 WHERE id=? LIMIT 1`
        )
          .bind(id)
          .first();
        if (!site || (site.icon_key && String(site.icon_key).startsWith('custom:'))) {
          skipped++;
          continue;
        }
        const oldKey = faviconCacheKeyV186(site),
          legacyKey = legacyFaviconKeyV186(site);
        // A unique versioned key prevents an old KV edge cache entry from being
        // served under the newly refreshed browser URL.
        const version = crypto.randomUUID();
        const freshSite = { ...site, icon_cache_version: version };
        await serveIcon(env, freshSite, { bypassCache: true });
        refreshedRecords.push({ id, version, newKey: faviconCacheKeyV186(freshSite), oldKey, legacyKey });
        refreshed++;
      } catch {
        failed++;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, clean.length) }, worker));
  let revision = await getRevision(env, owner),
    kvCleanupPending = 0;
  if (refreshedRecords.length) {
    try {
      const committed = await commitRevisionMutationV1987(env, owner, async () => {
        const ids = refreshedRecords.map((item) => item.id),
          marks = ids.map(() => '?').join(',');
        const rows =
          (
            await env.DB.prepare(`SELECT id,icon_key FROM sites_v17 WHERE id IN (${marks})`)
              .bind(...ids)
              .all()
          ).results || [];
        const byId = new Map(rows.map((row) => [String(row.id), row]));
        const eligible = refreshedRecords.filter((item) => {
          const row = byId.get(item.id);
          return !!row && !String(row.icon_key || '').startsWith('custom:');
        });
        if (!eligible.length) return { unchanged: true, result: { committedIds: [] } };
        const stamp = new Date().toISOString();
        return {
          statements: eligible.map((item) =>
            env.DB.prepare(
              `UPDATE sites_v17 SET icon_cache_version=?,updated_at=? WHERE id=? AND (icon_key IS NULL OR icon_key NOT LIKE 'custom:%')`
            ).bind(item.version, stamp, item.id)
          ),
          result: { committedIds: eligible.map((item) => item.id) },
        };
      });
      revision = committed.revision;
      const committedIds = new Set(committed.committedIds || []);
      refreshed = committedIds.size;
      for (const item of refreshedRecords) {
        if (!committedIds.has(item.id)) {
          if (item.newKey)
            try {
              await env.KV.delete(item.newKey);
            } catch {
              kvCleanupPending++;
            }
          continue;
        }
        for (const key of [item.oldKey, item.legacyKey]) {
          if (key && key !== item.newKey)
            try {
              await env.KV.delete(key);
            } catch {
              kvCleanupPending++;
            }
        }
      }
    } catch (error) {
      for (const item of refreshedRecords)
        if (item.newKey)
          try {
            await env.KV.delete(item.newKey);
          } catch {
            kvCleanupPending++;
          }
      throw error;
    }
  }
  return json({
    ok: true,
    refreshed,
    skipped,
    failed,
    truncated: Array.isArray(ids) && ids.length > 12,
    revision,
    kvCleanupPending,
  });
}
function validateSnapshot(body) {
  const fail = (error) => ({ cats: [], sites: [], dups: [], error });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('Snapshot must be a JSON object.');
  if (!Array.isArray(body.categories) || !Array.isArray(body.sites))
    return fail('Snapshot must include complete categories and sites arrays.');
  if (body.categories.length < 1 || body.categories.length > 200)
    return fail('Snapshot category count is invalid (expected 1–200).');
  if (body.sites.length > 5000) return fail('Snapshot contains too many sites (maximum 5000).');
  if (!body.settings || typeof body.settings !== 'object' || Array.isArray(body.settings))
    return fail('Snapshot must include a complete settings object.');
  const cats = [],
    sites = [],
    categoryNames = new Set(),
    siteIds = new Set(),
    seenUrls = new Map(),
    dups = [];
  for (let i = 0; i < body.categories.length; i++) {
    const c = body.categories[i],
      name = String(c?.name || '').trim();
    if (!c || typeof c !== 'object' || !name || name.length > 64) return fail(`Invalid category at position ${i + 1}.`);
    if (categoryNames.has(name)) return fail(`Duplicate category name: ${name}`);
    if (c.icon !== undefined && String(c.icon).length > 128) return fail(`Category icon is too long: ${name}`);
    const sort = Number(c.sortOrder ?? c.sort_order ?? 0);
    if (!Number.isFinite(sort) || Math.abs(sort) > 1000000) return fail(`Invalid category sort order: ${name}`);
    const builtin = c.isBuiltin ?? c.is_builtin;
    if (builtin !== undefined && ![true, false, 0, 1].includes(builtin)) return fail(`Invalid built-in flag: ${name}`);
    categoryNames.add(name);
    cats.push(c);
  }
  for (let i = 0; i < body.sites.length; i++) {
    const site = body.sites[i],
      id = String(site?.id || '').trim(),
      url = normalizeUrl(site?.url),
      category = String(site?.category_name ?? site?.category ?? '').trim();
    if (!site || typeof site !== 'object' || !id || id.length > 180) return fail(`Invalid site ID at position ${i + 1}.`);
    if (siteIds.has(id)) return fail(`Duplicate site ID: ${id}`);
    if (!url) return fail(`Invalid HTTP/HTTPS URL for site ${id}.`);
    if (String(site?.name || '').length > 240 || String(site?.fullTitle ?? site?.full_title ?? '').length > 500)
      return fail(`Site text is too long: ${id}`);
    if (!category || !categoryNames.has(category)) return fail(`Site ${id} references a missing category.`);
    const sort = Number(site.sortOrder ?? site.sort_order ?? 0);
    if (!Number.isFinite(sort) || Math.abs(sort) > 1000000) return fail(`Invalid site sort order: ${id}`);
    for (const [camel, snake] of [
      ['isFavorite', 'is_favorite'],
      ['isDeleted', 'is_deleted'],
      ['isCustom', 'is_custom'],
    ]) {
      const flagValue = site[camel] ?? site[snake];
      if (flagValue !== undefined && ![true, false, 0, 1].includes(flagValue))
        return fail(`Invalid ${camel} flag for site ${id}.`);
    }
    const deletedFlag = site.isDeleted ?? site.is_deleted;
    if (!(deletedFlag === true || deletedFlag === 1)) {
      if (seenUrls.has(url)) dups.push({ url, a: seenUrls.get(url), b: id });
      else seenUrls.set(url, id);
    }
    siteIds.add(id);
    sites.push(site);
  }
  return { cats, sites, dups, error: '' };
}
function incomingCategory(c) {
  const name = String(c?.name || '').trim();
  if (!name) return null;
  return {
    name,
    icon: String(c?.icon || '•'),
    sort_order: Number(c?.sortOrder ?? c?.sort_order) || 0,
    is_builtin: (c?.isBuiltin ?? c?.is_builtin) ? 1 : 0,
  };
}
function incomingSite(s) {
  const id = String(s?.id || '').trim(),
    urls = bookmarkUrls(s?.url);
  if (!id || !urls) return null;
  const domain = domainOf(urls.url),
    deleted = (s?.isDeleted ?? s?.is_deleted) ? 1 : 0;
  return {
    id,
    name: String(s?.name || domain),
    url: urls.url,
    normalized_url: deleted ? `deleted:${id}` : urls.normalizedUrl,
    domain,
    root_domain: rootDomain(domain),
    full_title: String(s?.fullTitle ?? s?.full_title ?? s?.name ?? domain),
    category_name: String(s?.category_name ?? s?.category ?? V17_CATEGORIES[0].name),
    sort_order: Number(s?.sortOrder ?? s?.sort_order) || 0,
    is_favorite: (s?.isFavorite ?? s?.is_favorite) ? 1 : 0,
    is_deleted: deleted,
    is_custom: (s?.isCustom ?? s?.is_custom) ? 1 : 0,
    icon_url: String(s?.iconUrl ?? s?.icon_url ?? ''),
  };
}
function sameCategory(a, b) {
  return (
    !!a &&
    String(a.icon || '•') === b.icon &&
    Number(a.sort_order || 0) === b.sort_order &&
    Number(a.is_builtin || 0) === b.is_builtin
  );
}
function sameSite(a, b) {
  return (
    !!a &&
    String(a.name || '') === b.name &&
    String(a.url || '') === b.url &&
    String(a.normalized_url || '') === b.normalized_url &&
    String(a.domain || '') === b.domain &&
    String(a.root_domain || '') === b.root_domain &&
    String(a.full_title || '') === b.full_title &&
    String(a.category_name || '') === b.category_name &&
    Number(a.sort_order || 0) === b.sort_order &&
    Number(a.is_favorite || 0) === b.is_favorite &&
    Number(a.is_deleted || 0) === b.is_deleted &&
    Number(a.is_custom || 0) === b.is_custom &&
    String(a.icon_url || '') === b.icon_url
  );
}
// V19.68: an optimistic revision gate executes inside the SAME D1 batch as all writes.
// A concurrent save changes settings_v17.revision and causes a CHECK failure,
// rolling back the whole batch instead of accepting a stale diff.
function revisionGateV1968(env, owner, expected) {
  return env.DB.prepare(
    `INSERT INTO sync_revision_guard_v1968(owner,expected,actual)
    VALUES(?,?,COALESCE((SELECT CAST(value AS INTEGER) FROM settings_v17 WHERE owner=? AND key='revision'),0))
    ON CONFLICT(owner) DO UPDATE SET expected=excluded.expected,actual=excluded.actual`
  ).bind(owner, expected, owner);
}
async function commitAtomicV1968(env, owner, expected, statements) {
  try {
    return await env.DB.batch([revisionGateV1968(env, owner, expected), ...statements]);
  } catch (err) {
    if (String(err?.message || err).includes('sync_revision_guard_v1968')) {
      const conflict = new Error('Revision conflict. Refresh from D1.');
      conflict.status = 409;
      conflict.revision = await getRevision(env, owner);
      throw conflict;
    }
    throw err;
  }
}
async function planSnapshotDiff(env, owner, cats, sites, ui, options = {}) {
  const dbCats = (await env.DB.prepare(`SELECT name,icon,sort_order,is_builtin FROM categories_v17`).all()).results || [];
  const dbSites =
    (
      await env.DB.prepare(
        `SELECT id,name,url,normalized_url,domain,root_domain,full_title,category_name,sort_order,is_favorite,is_deleted,is_custom,icon_url,icon_key FROM sites_v17`
      ).all()
    ).results || [];
  const catMap = new Map(dbCats.map((r) => [String(r.name), r])),
    siteMap = new Map(dbSites.map((r) => [String(r.id), r]));
  const inCats = cats.map(incomingCategory).filter(Boolean),
    inSites = sites.map(incomingSite).filter(Boolean);
  const purged = (await env.DB.prepare(`SELECT id FROM purged_sites_v1964 WHERE owner=?`).bind(owner).all()).results || [];
  const purgedSet = new Set(purged.map((r) => String(r.id)));
  const forbiddenIds = [...new Set(inSites.filter((s) => purgedSet.has(s.id)).map((s) => s.id))];
  const inCatNames = new Set(inCats.map((r) => r.name)),
    inSiteIds = new Set(inSites.map((r) => r.id));
  const categoryUpserts = inCats.filter((r) => !sameCategory(catMap.get(r.name), r));
  const authorizedBuiltinDeletes = new Set(
    (Array.isArray(options?.deleteBuiltinCategories) ? options.deleteBuiltinCategories : []).map(String)
  );
  // A regular sync never physically deletes omitted sites. Keep a category if an
  // omitted site would otherwise be left pointing at a category we remove.
  const omittedSiteCategoryRefs =
    options.allowSiteDeletes === true
      ? new Set()
      : new Set(dbSites.filter((r) => !inSiteIds.has(String(r.id))).map((r) => String(r.category_name || '')));
  const categoryDeletes = dbCats.filter(
    (r) =>
      !inCatNames.has(String(r.name)) &&
      !omittedSiteCategoryRefs.has(String(r.name)) &&
      (Number(r.is_builtin) === 0 || authorizedBuiltinDeletes.has(String(r.name)))
  );
  const siteUpserts = inSites.filter((r) => !sameSite(siteMap.get(r.id), r));
  const siteDeletes =
    options.allowSiteDeletes === true
      ? dbSites.filter((r) => Number(r.is_custom) !== 0 && !inSiteIds.has(String(r.id)))
      : [];
  const uiJson = JSON.stringify(ui || {}),
    oldUi = await getSetting(env, owner, 'ui');
  // Key ordering is not an actual settings modification. Array order remains meaningful.
  const stable = (v) =>
    Array.isArray(v)
      ? v.map(stable)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, stable(v[k])])
          )
        : v;
  let settingsChanged = true;
  try {
    settingsChanged = JSON.stringify(stable(JSON.parse(oldUi || 'null'))) !== JSON.stringify(stable(ui || {}));
  } catch {}
  const urlReleases = siteUpserts.filter(
    (r) => siteMap.has(r.id) && String(siteMap.get(r.id).normalized_url) !== r.normalized_url
  );
  return {
    categoryUpserts,
    categoryDeletes,
    siteUpserts,
    siteDeletes,
    urlReleases,
    forbiddenIds,
    uiJson,
    settingsChanged,
    structuralChanged:
      categoryUpserts.length > 0 || categoryDeletes.length > 0 || siteUpserts.length > 0 || siteDeletes.length > 0,
  };
}
async function syncSnapshot(env, owner, body, { allowSiteDeletes = false } = {}) {
  const { cats, sites, dups, error: validationError } = validateSnapshot(body);
  if (validationError) return json({ ok: false, error: validationError }, 400);
  if (dups.length) return json({ ok: false, error: 'Duplicate URL detected.', duplicates: dups }, 409);
  // Never remove categories when the incoming snapshot is empty or still references them.
  const names = new Set(cats.map((c) => String(c?.name || '').trim()).filter(Boolean));
  if (!names.size) return json({ ok: false, error: 'At least one category must remain.' }, 400);
  if (sites.some((s) => !names.has(String(s?.category_name ?? s?.category ?? ''))))
    return json(
      { ok: false, error: 'A site references a deleted category; migrate sites before deleting the category.' },
      400
    );
  const current = await getRevision(env, owner),
    base = Number(body?.baseRevision);
  if (!Number.isInteger(base) || base < 0)
    return json({ ok: false, error: 'A valid baseRevision is required.', revision: current }, 400);
  if (base !== current)
    return json({ ok: false, error: 'Revision conflict. Refresh from D1 before saving.', revision: current }, 409);
  const ui = body.settings;
  const uiJson = JSON.stringify(ui);
  if (new TextEncoder().encode(uiJson).byteLength > 1800000)
    return json({ ok: false, error: 'Snapshot settings exceed the safe 1.8MB D1 row limit.' }, 413);
  const plan = await planSnapshotDiff(env, owner, cats, sites, ui, { ...body, allowSiteDeletes });
  if (plan.forbiddenIds.length)
    return json(
      {
        ok: false,
        error: 'Permanently deleted site IDs cannot be restored by an old snapshot. Refresh from D1.',
        revision: current,
        purgedIds: plan.forbiddenIds,
      },
      409
    );
  if (!plan.structuralChanged && !plan.settingsChanged)
    return json({ ok: true, revision: current, unchanged: true, writes: 0 });
  // A single D1 batch is one SQL transaction. No KV/backup side effects before commit.
  // The recovery snapshot and retention pruning must be inside that same transaction.
  const stmts = [];
  if (plan.structuralChanged) {
    const backup = await buildBootstrap(env, owner, 'backup');
    stmts.push(
      env.DB.prepare(`INSERT INTO backups_v17(owner,revision,snapshot,created_at) VALUES(?,?,?,CURRENT_TIMESTAMP)`).bind(
        owner,
        current,
        JSON.stringify(backup)
      )
    );
    stmts.push(
      env.DB.prepare(
        `DELETE FROM backups_v17 WHERE owner=? AND id NOT IN (SELECT id FROM backups_v17 WHERE owner=? ORDER BY id DESC LIMIT ?)`
      ).bind(owner, owner, BACKUP_KEEP)
    );
  }
  // Soft-deleted rows remain in D1 for recovery, but must not reserve their old URL.
  // This additive update preserves the existing UNIQUE constraint while allowing an active site
  // to reuse a URL held only by a recycle-bin record. Restore writes the canonical URL again.
  stmts.push(
    env.DB.prepare(
      `UPDATE sites_v17 SET normalized_url='deleted:'||id WHERE is_deleted=1 AND normalized_url NOT LIKE 'deleted:%'`
    )
  );
  for (const r of plan.siteDeletes) stmts.push(env.DB.prepare(`DELETE FROM sites_v17 WHERE id=?`).bind(r.id));
  for (const r of plan.categoryDeletes) stmts.push(env.DB.prepare(`DELETE FROM categories_v17 WHERE name=?`).bind(r.name));
  for (const c of plan.categoryUpserts) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO categories_v17(name,icon,sort_order,is_builtin,updated_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(name) DO UPDATE SET icon=excluded.icon,sort_order=excluded.sort_order,is_builtin=excluded.is_builtin,updated_at=CURRENT_TIMESTAMP`
      ).bind(c.name, c.icon, c.sort_order, c.is_builtin)
    );
  }
  // Release old URL claims for rows whose URL/soft-delete state changes.
  // Temporary keys exist only inside the atomic revision-gated transaction.
  for (const r of plan.urlReleases)
    stmts.push(
      env.DB.prepare(`UPDATE sites_v17 SET normalized_url='pending:'||id WHERE id=? AND normalized_url<>?`).bind(
        r.id,
        r.normalized_url
      )
    );
  for (const s of plan.siteUpserts) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO sites_v17(id,name,url,normalized_url,domain,root_domain,full_title,category_name,sort_order,is_favorite,is_deleted,is_custom,icon_url,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP WHERE NOT EXISTS (SELECT 1 FROM purged_sites_v1964 WHERE owner=? AND id=?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,url=excluded.url,normalized_url=excluded.normalized_url,domain=excluded.domain,root_domain=excluded.root_domain,full_title=excluded.full_title,category_name=excluded.category_name,sort_order=excluded.sort_order,is_favorite=excluded.is_favorite,is_deleted=excluded.is_deleted,is_custom=excluded.is_custom,icon_url=excluded.icon_url,updated_at=CURRENT_TIMESTAMP`
      ).bind(
        s.id,
        s.name,
        s.url,
        s.normalized_url,
        s.domain,
        s.root_domain,
        s.full_title,
        s.category_name,
        s.sort_order,
        s.is_favorite,
        s.is_deleted,
        s.is_custom,
        s.icon_url,
        owner,
        s.id
      )
    );
  }
  if (plan.settingsChanged)
    stmts.push(
      env.DB.prepare(
        `INSERT INTO settings_v17(owner,key,value,updated_at) VALUES(?,'ui',?,CURRENT_TIMESTAMP) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP`
      ).bind(owner, plan.uiJson)
    );
  const revision = current + 1;
  stmts.push(
    env.DB.prepare(
      `INSERT INTO settings_v17(owner,key,value,updated_at) VALUES(?,'revision',?,CURRENT_TIMESTAMP) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP`
    ).bind(owner, String(revision))
  );
  try {
    await commitAtomicV1968(env, owner, current, stmts);
  } catch (err) {
    if (err.status === 409) return json({ ok: false, error: err.message, revision: err.revision }, 409);
    throw err;
  }
  // KV is not part of D1's transaction. Clean old icons ONLY after the commit;
  // maintenance can safely retry if an individual KV delete fails.
  let pendingKvDeletes = 0;
  if (env.KV)
    for (const r of plan.siteDeletes) {
      const key = String(r.icon_key || '');
      if (key.startsWith(`custom:${owner}:`))
        try {
          await env.KV.delete(key);
        } catch {
          pendingKvDeletes++;
        }
    }
  const writes =
    plan.categoryUpserts.length +
    plan.categoryDeletes.length +
    plan.siteUpserts.length +
    plan.siteDeletes.length +
    (plan.settingsChanged ? 1 : 0) +
    1 +
    (plan.structuralChanged ? 1 : 0);
  return json({
    ok: true,
    revision,
    writes,
    kvCleanupPending: pendingKvDeletes,
    changed: {
      sites: plan.siteUpserts.length,
      siteDeletes: plan.siteDeletes.length,
      categories: plan.categoryUpserts.length,
      categoryDeletes: plan.categoryDeletes.length,
      settings: plan.settingsChanged,
      backup: plan.structuralChanged,
    },
  });
}
/* V19.64 · Hard-delete only items already in the recycle bin.
   D1's transactional batch records tombstones, removes records and scrubs D1
   historical snapshot copies together. Old full-state syncs cannot revive IDs. */
function removePurgedUiRefsV1964(ui, ids) {
  if (!ui || typeof ui !== 'object' || Array.isArray(ui)) return {};
  const copy = { ...ui };
  if (Array.isArray(copy.recents)) copy.recents = copy.recents.filter((id) => !ids.has(String(id)));
  if (copy.usageStats && typeof copy.usageStats === 'object' && !Array.isArray(copy.usageStats)) {
    copy.usageStats = { ...copy.usageStats };
    for (const id of ids) delete copy.usageStats[id];
  }
  return copy;
}
async function purgeDeletedSitesV1964(env, owner, body) {
  const ids = body?.ids;
  if (
    !Array.isArray(ids) ||
    ids.length < 1 ||
    ids.length > MAX_PURGE_SITES_V1964 ||
    ids.some((id) => typeof id !== 'string' || !id.trim() || id.length > 256) ||
    new Set(ids).size !== ids.length
  ) {
    return json({ ok: false, error: 'Provide 1-500 distinct valid site IDs.' }, 400);
  }
  const expected = Number(body?.baseRevision);
  if (!Number.isSafeInteger(expected) || expected < 0 || body?.baseRevision === undefined || body?.baseRevision === null) {
    return json({ ok: false, error: 'Valid baseRevision is required.' }, 400);
  }
  const current = await getRevision(env, owner);
  if (expected !== current)
    return json({ ok: false, error: 'Revision conflict. Refresh D1 before permanently deleting.', revision: current }, 409);

  const existing = [];
  for (let i = 0; i < ids.length; i += 80) {
    const part = ids.slice(i, i + 80),
      marks = part.map(() => '?').join(',');
    existing.push(
      ...((
        await env.DB.prepare(`SELECT id,is_deleted,icon_key FROM sites_v17 WHERE id IN (${marks})`)
          .bind(...part)
          .all()
      ).results || [])
    );
  }
  const found = new Map(existing.map((row) => [String(row.id), row]));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length)
    return json(
      { ok: false, error: 'Some sites are no longer present in D1. Refresh before deleting.', missingIds: missing },
      404
    );
  const active = ids.filter((id) => Number(found.get(id).is_deleted) !== 1);
  if (active.length)
    return json(
      { ok: false, error: 'Only sites already in the recycle bin can be permanently deleted.', activeIds: active },
      409
    );

  // Remove copies from D1-backed historical backups, not just the live sites table.
  // Existing exported backup files and Cloudflare's platform-level snapshots cannot be changed here.
  const erased = new Set(ids);
  const backupRows =
    (await env.DB.prepare(`SELECT id,snapshot FROM backups_v17 WHERE owner=?`).bind(owner).all()).results || [];
  const backupUpdates = [];
  for (const row of backupRows) {
    let snapshot;
    try {
      snapshot = JSON.parse(row.snapshot);
    } catch {
      return json({ ok: false, error: `Cannot safely purge: D1 backup ${row.id} is invalid JSON.` }, 409);
    }
    if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.sites)) {
      return json({ ok: false, error: `Cannot safely purge: D1 backup ${row.id} is malformed.` }, 409);
    }
    snapshot.sites = snapshot.sites.filter((site) => !erased.has(String(site?.id)));
    snapshot.settings = removePurgedUiRefsV1964(snapshot.settings, erased);
    const next = JSON.stringify(snapshot);
    if (next !== row.snapshot)
      backupUpdates.push(
        env.DB.prepare(`UPDATE backups_v17 SET snapshot=? WHERE owner=? AND id=?`).bind(next, owner, row.id)
      );
  }

  const uiText = await getSetting(env, owner, 'ui');
  let ui = {};
  try {
    ui = JSON.parse(uiText || '{}') || {};
  } catch {
    return json({ ok: false, error: 'Cannot safely purge: current D1 settings are invalid JSON.' }, 409);
  }
  const nextUi = JSON.stringify(removePurgedUiRefsV1964(ui, erased));
  const statements = [];
  for (let i = 0; i < ids.length; i += 40) {
    const part = ids.slice(i, i + 40);
    const values = part.map(() => '(?,?,CURRENT_TIMESTAMP)').join(',');
    statements.push(
      env.DB.prepare(`INSERT OR IGNORE INTO purged_sites_v1964(owner,id,deleted_at) VALUES ${values}`).bind(
        ...part.flatMap((id) => [owner, id])
      )
    );
    statements.push(
      env.DB.prepare(`DELETE FROM sites_v17 WHERE is_deleted=1 AND id IN (${part.map(() => '?').join(',')})`).bind(...part)
    );
  }
  statements.push(...backupUpdates);
  if (nextUi !== uiText)
    statements.push(
      env.DB.prepare(
        `INSERT INTO settings_v17(owner,key,value,updated_at) VALUES(?, 'ui', ?,CURRENT_TIMESTAMP) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP`
      ).bind(owner, nextUi)
    );
  const revision = current + 1;
  statements.push(
    env.DB.prepare(
      `INSERT INTO settings_v17(owner,key,value,updated_at) VALUES(?, 'revision', ?,CURRENT_TIMESTAMP) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP`
    ).bind(owner, String(revision))
  );
  // D1 .batch() is transactional. A failing SQL statement rolls back deletion and markers.
  try {
    await commitAtomicV1968(env, owner, current, statements);
  } catch (err) {
    if (err.status === 409) return json({ ok: false, error: err.message, revision: err.revision }, 409);
    throw err;
  }
  // Do not rely exclusively on meta query introspection; verify the committed result.
  const remaining = [];
  for (let i = 0; i < ids.length; i += 80) {
    const part = ids.slice(i, i + 80);
    remaining.push(
      ...((
        await env.DB.prepare(`SELECT id FROM sites_v17 WHERE id IN (${part.map(() => '?').join(',')})`)
          .bind(...part)
          .all()
      ).results || [])
    );
  }
  if (remaining.length)
    return json(
      {
        ok: false,
        error: 'D1 deletion verification failed; reload data and inspect the affected IDs.',
        remainingIds: remaining.map((r) => r.id),
      },
      500
    );
  let kvCleanupPending = 0;
  if (env.KV) {
    for (const id of ids) {
      const key = String(found.get(id)?.icon_key || '');
      if (key.startsWith(`custom:${owner}:`)) {
        try {
          await env.KV.delete(key);
        } catch {
          kvCleanupPending++;
        }
      }
    }
  }
  return json({
    ok: true,
    deletedIds: ids,
    revision,
    deletedCount: ids.length,
    kvCleanupPending,
    historyBackupsScrubbed: backupUpdates.length,
  });
}

async function listKvPrefix(env, prefix, maxKeys = 5000) {
  if (!env.KV) return { keys: [], complete: true };
  let cursor = undefined,
    keys = [],
    complete = false;
  do {
    const page = await env.KV.list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}) });
    keys.push(...(page.keys || []));
    complete = !!page.list_complete;
    cursor = page.cursor || undefined;
    if (keys.length >= maxKeys) break;
  } while (!complete && cursor);
  return { keys: keys.slice(0, maxKeys), complete: complete || keys.length < maxKeys };
}
async function maintenanceReport(env, owner, { clean = false, auto = false } = {}) {
  const stats =
    (await env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM sites_v17) AS sites,(SELECT COUNT(*) FROM sites_v17 WHERE is_custom<>0) AS custom_sites,(SELECT COUNT(*) FROM sites_v17 WHERE is_deleted<>0) AS hidden_sites,(SELECT COUNT(*) FROM categories_v17) AS categories,(SELECT COUNT(*) FROM backups_v17 WHERE owner=?) AS backups`
    )
      .bind(owner)
      .first()) || {};
  const duplicates =
    (
      await env.DB.prepare(
        `SELECT normalized_url,COUNT(*) AS c FROM sites_v17 WHERE is_deleted=0 GROUP BY normalized_url HAVING COUNT(*)>1 ORDER BY c DESC LIMIT 20`
      ).all()
    ).results || [];
  const ownerPrefix = `custom:${owner}:`;
  const refs =
    (
      await env.DB.prepare(
        `SELECT id,icon_key,updated_at FROM sites_v17 WHERE icon_key IS NOT NULL AND substr(icon_key,1,?)=?`
      )
        .bind(ownerPrefix.length, ownerPrefix)
        .all()
    ).results || [];
  const validCustomKeys = new Set(refs.map((r) => String(r.icon_key || '')).filter((k) => k.startsWith(ownerPrefix)));
  const listed = await listKvPrefix(env, ownerPrefix);
  const listedNames = new Set(listed.keys.map((k) => String(k.name || '')).filter(Boolean));
  const now = Date.now(),
    orphanGraceMs = 120_000;
  const orphanEntries = listed.keys.filter((item) => !validCustomKeys.has(String(item.name || '')));
  const pendingOrphanKeys = orphanEntries
    .filter((item) => {
      const created = Number(item?.metadata?.createdAt) || 0;
      return created > 0 && now - created < orphanGraceMs;
    })
    .map((item) => String(item.name));
  const pendingOrphanSet = new Set(pendingOrphanKeys);
  const orphanKeys = orphanEntries.map((item) => String(item.name || '')).filter((k) => k && !pendingOrphanSet.has(k));
  const absentReferencedKeys = env.KV && listed.complete ? [...validCustomKeys].filter((k) => !listedNames.has(k)) : [];
  // KV namespace listing is eventually consistent. Treat a just-written
  // pointer as propagation-pending for 90s instead of reporting a false loss.
  const propagationGraceMs = 90_000;
  const refsByKey = new Map();
  for (const row of refs) {
    const key = String(row.icon_key || '');
    if (!refsByKey.has(key)) refsByKey.set(key, []);
    refsByKey.get(key).push(row);
  }
  const pendingReferencedKeys = absentReferencedKeys.filter((key) =>
    (refsByKey.get(key) || []).some((row) => {
      const updated = Date.parse(String(row.updated_at || ''));
      return Number.isFinite(updated) && now - updated < propagationGraceMs;
    })
  );
  const pendingKeySet = new Set(pendingReferencedKeys);
  const missingReferencedKeys = absentReferencedKeys.filter((key) => !pendingKeySet.has(key));
  const missingKeySet = new Set(missingReferencedKeys);
  const missingIconSiteIds = refs
    .filter((row) => missingKeySet.has(String(row.icon_key || '')))
    .map((row) => String(row.id));
  const pendingIconSiteIds = refs
    .filter((row) => pendingKeySet.has(String(row.icon_key || '')))
    .map((row) => String(row.id));
  const backupCount = Number(stats.backups) || 0,
    extraBackups = Math.max(0, backupCount - BACKUP_KEEP);
  let deletedBackups = 0,
    deletedOrphanIcons = 0;
  if (clean) {
    if (extraBackups) {
      const res = await env.DB.prepare(
        `DELETE FROM backups_v17 WHERE owner=? AND id NOT IN (SELECT id FROM backups_v17 WHERE owner=? ORDER BY id DESC LIMIT ?)`
      )
        .bind(owner, owner, BACKUP_KEEP)
        .run();
      deletedBackups = Number(res?.meta?.changes) || extraBackups;
    }
    if (env.KV && orphanKeys.length) {
      for (const key of orphanKeys.slice(0, KV_ORPHAN_DELETE_LIMIT)) {
        try {
          await env.KV.delete(key);
          deletedOrphanIcons++;
        } catch {}
      }
    }
    await setSetting(env, owner, 'maintenance_last', new Date().toISOString());
  }
  const revision = await getRevision(env, owner);
  return {
    ok: true,
    auto,
    cleaned: clean,
    revision,
    policy: {
      backupKeep: BACKUP_KEEP,
      customIconDeleteLimit: KV_ORPHAN_DELETE_LIMIT,
      faviconTtlDays: 30,
      kvReadCacheTtlSeconds: 30,
      kvPropagationGraceSeconds: 90,
      autoMaintenanceDays: 7,
    },
    d1: {
      sites: Number(stats.sites) || 0,
      customSites: Number(stats.custom_sites) || 0,
      hiddenSites: Number(stats.hidden_sites) || 0,
      categories: Number(stats.categories) || 0,
      backups: backupCount,
      extraBackups,
      exactDuplicateUrls: duplicates.length,
      duplicates: duplicates.map((r) => ({ url: r.normalized_url, count: Number(r.c) || 0 })),
    },
    kv: {
      enabled: !!env.KV,
      customKeys: listed.keys.length,
      referencedCustomKeys: validCustomKeys.size,
      orphanCustomKeys: orphanKeys.length,
      pendingOrphanCustomIcons: pendingOrphanKeys.length,
      missingReferencedIcons: env.KV && listed.complete ? missingReferencedKeys.length : null,
      pendingReferencedIcons: env.KV && listed.complete ? pendingReferencedKeys.length : null,
      missingIconSiteIds: env.KV && listed.complete ? missingIconSiteIds : [],
      pendingIconSiteIds: env.KV && listed.complete ? pendingIconSiteIds : [],
      listComplete: listed.complete,
      consistent:
        !!env.KV &&
        listed.complete &&
        orphanKeys.length === 0 &&
        missingReferencedKeys.length === 0 &&
        pendingReferencedKeys.length === 0,
      deletedOrphanIcons,
    },
    deletedBackups,
    lastMaintenance: (clean ? new Date().toISOString() : await getSetting(env, owner, 'maintenance_last')) || '',
  };
}
async function maybeAutoMaintenance(context, env, owner) {
  try {
    const last = Date.parse((await getSetting(env, owner, 'maintenance_last')) || '') || 0;
    if (Date.now() - last < AUTO_MAINTENANCE_MS) return;
    const job = maintenanceReport(env, owner, { clean: true, auto: true }).catch(() => {});
    if (typeof context?.waitUntil === 'function') context.waitUntil(job);
    else await job;
  } catch {}
}
function kvIconResponse(value, metadata = {}) {
  const type = metadata?.contentType || 'image/png';
  return new Response(value, {
    headers: {
      'Content-Type': type,
      'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
function fallbackSvg(name) {
  const ch =
    String(name || '?')
      .trim()
      .charAt(0)
      .toUpperCase() || '?';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#7187ff"/><stop offset="1" stop-color="#a45cf6"/></linearGradient></defs><rect width="128" height="128" rx="28" fill="url(#g)"/><text x="64" y="80" text-anchor="middle" font-family="Arial,sans-serif" font-size="64" font-weight="700" fill="white">${ch.replace(/[<>&]/g, '')}</text></svg>`;
}
async function fetchCandidate(url) {
  // Recheck every redirect target; never let fetch() auto-follow to a private host.
  const ctl = new AbortController(),
    timer = setTimeout(() => ctl.abort(), 3500);
  try {
    let current = checkedRemoteUrl(url);
    if (!current) return null;
    for (let hop = 0; hop <= 3; hop++) {
      const response = await fetch(current.href, {
        redirect: 'manual',
        signal: ctl.signal,
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'image/png,image/jpeg,image/webp,image/gif,image/x-icon,*/*;q=0.1' },
      });
      if (response.status >= 300 && response.status < 400) {
        const next = response.headers.get('location');
        if (!next || hop === 3) {
          try {
            await response.body?.cancel();
          } catch {}
          return null;
        }
        const target = checkedRemoteUrl(new URL(next, current).href);
        try {
          await response.body?.cancel();
        } catch {}
        if (!target) return null;
        current = target;
        continue;
      }
      if (!response.ok) return null;
      const ct = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/x-icon', 'image/vnd.microsoft.icon'].includes(ct))
        return null;
      const declared = Number(response.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > MAX_ICON_BYTES) return null;
      if (!response.body) return null;
      const reader = response.body.getReader(),
        chunks = [];
      let count = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        count += value.byteLength;
        if (count > MAX_ICON_BYTES) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
      if (count < 100) return null;
      const out = new Uint8Array(count);
      let offset = 0;
      for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return { buf: out.buffer, type: ct };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
function faviconHost(site) {
  return (
    domainOf(site?.url) ||
    String(site?.domain || '')
      .toLowerCase()
      .replace(/^www\./, '')
  );
}
function faviconCacheKeyV186(site) {
  const host = faviconHost(site),
    version = String(site?.icon_cache_version || '').trim();
  return host ? (version ? `favicon:v3:${host}:${version}` : `favicon:v2:${host}`) : '';
}
function legacyFaviconKeyV186(site) {
  const root = site?.root_domain || rootDomain(site?.domain);
  return root ? `favicon:${root}` : '';
}
async function getKvIcon(env, key) {
  if (!env.KV) return null;
  const got = await env.KV.getWithMetadata(key, { type: 'arrayBuffer', cacheTtl: 30 });
  if (!got?.value) return null;
  return { value: got.value, metadata: got.metadata || {} };
}
async function serveIcon(env, site, { bypassCache = false } = {}) {
  if (!env.KV)
    return new Response(fallbackSvg(site.name), {
      headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  if (site.icon_key) {
    const custom = await getKvIcon(env, site.icon_key);
    if (custom) return kvIconResponse(custom.value, custom.metadata);
    if (String(site.icon_key).startsWith('custom:')) {
      // KV is eventually consistent across locations. A missing read must not
      // be cached as a generic favicon under the custom icon's versioned URL.
      return new Response('Custom icon is syncing or missing.', {
        status: 503,
        headers: {
          'Cache-Control': 'no-store, max-age=0',
          'Retry-After': '2',
          'X-FXNAV-Icon-State': 'custom-pending',
        },
      });
    }
  }

  const host = faviconHost(site),
    key = faviconCacheKeyV186(site);
  if (key && !bypassCache) {
    const cached = await getKvIcon(env, key);
    if (cached) return kvIconResponse(cached.value, cached.metadata);
  }

  /* Backward compatibility only when hostname itself is the root domain.
     Subdomains such as mail.google.com must not inherit google.com favicon cache. */
  const root = site.root_domain || rootDomain(site.domain);
  if (!bypassCache && host && root && host === root) {
    const legacyKey = legacyFaviconKeyV186(site),
      legacy = legacyKey ? await getKvIcon(env, legacyKey) : null;
    if (legacy) {
      if (key)
        await env.KV.put(key, legacy.value, {
          expirationTtl: 60 * 60 * 24 * 30,
          metadata: { ...(legacy.metadata || {}), domain: host, migrated: 'v18.6' },
        });
      return kvIconResponse(legacy.value, legacy.metadata);
    }
  }

  const sources = [];
  if (site.icon_url && /^https?:\/\//i.test(site.icon_url)) {
    try {
      const u = new URL(site.icon_url);
      if (checkedRemoteUrl(u.href)) sources.push(u.href);
    } catch {}
  }
  const origin = bookmarkUrls(site.url)?.origin;
  if (origin) sources.push(`https://www.google.com/s2/favicons?sz=256&domain_url=${encodeURIComponent(origin)}`);
  sources.push(
    `https://icon.horse/icon/${encodeURIComponent(host || site.domain)}`,
    `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host || site.domain)}.ico`
  );

  for (const u of sources) {
    const got = await fetchCandidate(u);
    if (!got) continue;
    if (key)
      await env.KV.put(key, got.buf, {
        expirationTtl: 60 * 60 * 24 * 30,
        metadata: { contentType: got.type, kind: 'favicon', source: u, domain: host },
      });
    return kvIconResponse(got.buf, { contentType: got.type });
  }
  return new Response(fallbackSvg(site.name), {
    headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
}

const MAX_DISASTER_EXPORT_BYTES = 12 * 1024 * 1024;
function arrayBufferToBase64V1860(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) binary += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(binary);
}
async function buildDisasterBackupV1860(env, owner) {
  const snap = await buildBootstrap(env, owner, 'disaster-backup', { publicView: false });
  const rows =
    (
      await env.DB.prepare(
        `SELECT id,icon_key FROM sites_v17 WHERE icon_key IS NOT NULL AND icon_key LIKE 'custom:%' ORDER BY id`
      ).all()
    ).results || [];
  const customIcons = [];
  let totalBytes = 0,
    missingIcons = 0;
  if (env.KV) {
    for (const row of rows) {
      const key = String(row?.icon_key || '');
      if (!key) continue;
      const got = await env.KV.getWithMetadata(key, { type: 'arrayBuffer' });
      if (!got?.value) {
        missingIcons++;
        continue;
      }
      const bytes = got.value.byteLength || 0;
      totalBytes += bytes;
      if (totalBytes > MAX_DISASTER_EXPORT_BYTES) {
        const err = new Error('Custom icon backup is larger than 12MB. Clean unused custom icons and try again.');
        err.status = 413;
        throw err;
      }
      customIcons.push({
        siteId: String(row.id || ''),
        contentType: String(got.metadata?.contentType || 'image/png'),
        byteLength: bytes,
        dataBase64: arrayBufferToBase64V1860(got.value),
      });
    }
  }
  const finalRevision = await getRevision(env, owner);
  if (finalRevision !== Number(snap.revision || 0)) {
    const error = new Error('D1 changed while the disaster backup was being assembled. Please create the backup again.');
    error.status = 409;
    throw error;
  }
  return {
    ok: true,
    format: 'private-nav-disaster-backup',
    version: API_VERSION,
    createdAt: new Date().toISOString(),
    revision: Number(snap.revision) || 0,
    d1: { categories: snap.categories || [], sites: snap.sites || [], settings: snap.settings || {} },
    kv: {
      enabled: !!env.KV,
      customIconCount: customIcons.length,
      missingCustomIcons: missingIcons,
      totalBytes,
      customIcons,
      autoFaviconCacheIncluded: false,
    },
    notes: [
      'This backup contains the current D1 navigation state and custom KV icons.',
      'Automatic favicon cache is intentionally excluded because it can be regenerated.',
    ],
  };
}

const MAX_DISASTER_IMPORT_BYTES_V1971 = 20 * 1024 * 1024;
function decodeDisasterIconV1971(item) {
  const allowed = new Set([
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'image/x-icon',
    'image/vnd.microsoft.icon',
  ]);
  const type = String(item?.contentType || '').toLowerCase();
  if (!allowed.has(type)) throw new Error(`Unsupported custom icon type: ${type || 'unknown'}`);
  const encoded = String(item?.dataBase64 || '');
  if (
    !encoded ||
    encoded.length > Math.ceil((MAX_ICON_BYTES * 4) / 3) + 8 ||
    encoded.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)
  )
    throw new Error('Custom icon base64 data is invalid.');
  let binary;
  try {
    binary = atob(encoded);
  } catch {
    throw new Error('Custom icon base64 data cannot be decoded.');
  }
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  if (!bytes.length || bytes.length > MAX_ICON_BYTES) throw new Error('Each custom icon must be 1MB or smaller.');
  if (Number(item?.byteLength) !== bytes.length) throw new Error('Custom icon byte length does not match its data.');
  const b = bytes;
  const png =
    b.length >= 8 &&
    b[0] === 137 &&
    b[1] === 80 &&
    b[2] === 78 &&
    b[3] === 71 &&
    b[4] === 13 &&
    b[5] === 10 &&
    b[6] === 26 &&
    b[7] === 10;
  const jpeg = b.length >= 3 && b[0] === 255 && b[1] === 216 && b[2] === 255;
  const webp =
    b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP';
  const gif = b.length >= 6 && ['GIF87a', 'GIF89a'].includes(String.fromCharCode(...b.slice(0, 6)));
  const ico = b.length >= 4 && b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0;
  const valid =
    (type === 'image/png' && png) ||
    (type === 'image/jpeg' && jpeg) ||
    (type === 'image/webp' && webp) ||
    (type === 'image/gif' && gif) ||
    ((type === 'image/x-icon' || type === 'image/vnd.microsoft.icon') && ico);
  if (!valid) throw new Error(`Custom icon signature does not match ${type}.`);
  return { type, bytes };
}
function bulkCategoryInsertV1971(env, rows) {
  if (!rows.length) return [];
  // One JSON binding avoids D1's 100 bound-parameter-per-query ceiling.
  return [
    env.DB.prepare(
      `INSERT INTO categories_v17(name,icon,sort_order,is_builtin,updated_at)
    SELECT json_extract(value,'$.name'),COALESCE(json_extract(value,'$.icon'),'•'),COALESCE(json_extract(value,'$.sort_order'),0),COALESCE(json_extract(value,'$.is_builtin'),0),CURRENT_TIMESTAMP
    FROM json_each(?)`
    ).bind(JSON.stringify(rows)),
  ];
}
function bulkSiteInsertV1971(env, rows) {
  if (!rows.length) return [];
  // The full site array is passed as one JSON value; D1 applies its row limits,
  // while the restore handler checks the encoded size before building the batch.
  return [
    env.DB.prepare(
      `INSERT INTO sites_v17(id,name,url,normalized_url,domain,root_domain,full_title,category_name,sort_order,is_favorite,is_deleted,is_custom,icon_url,icon_key,visit_count,last_visited_at,created_at,updated_at)
    SELECT json_extract(value,'$.id'),json_extract(value,'$.name'),json_extract(value,'$.url'),json_extract(value,'$.normalized_url'),json_extract(value,'$.domain'),json_extract(value,'$.root_domain'),json_extract(value,'$.full_title'),json_extract(value,'$.category_name'),COALESCE(json_extract(value,'$.sort_order'),0),COALESCE(json_extract(value,'$.is_favorite'),0),COALESCE(json_extract(value,'$.is_deleted'),0),COALESCE(json_extract(value,'$.is_custom'),0),COALESCE(json_extract(value,'$.icon_url'),''),json_extract(value,'$.icon_key'),COALESCE(json_extract(value,'$.visit_count'),0),json_extract(value,'$.last_visited_at'),COALESCE(json_extract(value,'$.created_at'),CURRENT_TIMESTAMP),CURRENT_TIMESTAMP
    FROM json_each(?)`
    ).bind(JSON.stringify(rows)),
  ];
}
async function restoreDisasterBackupV1971(env, owner, body) {
  if (!body || typeof body !== 'object' || body.format !== 'private-nav-disaster-backup')
    return json({ ok: false, error: 'This is not a supported full disaster backup.' }, 400);
  const d1 = body.d1,
    kv = body.kv;
  if (
    !d1 ||
    typeof d1 !== 'object' ||
    !Array.isArray(d1.categories) ||
    !Array.isArray(d1.sites) ||
    !d1.settings ||
    typeof d1.settings !== 'object' ||
    Array.isArray(d1.settings)
  )
    return json({ ok: false, error: 'Full backup is missing required D1 data.' }, 400);
  if (!kv || typeof kv !== 'object' || Array.isArray(kv) || !Array.isArray(kv.customIcons))
    return json({ ok: false, error: 'Full backup is missing required KV icon data.' }, 400);
  const rawIcons = kv.customIcons;
  if (rawIcons.length > 5000) return json({ ok: false, error: 'Too many custom icons in backup.' }, 413);
  const cats = d1.categories.map((c) => ({
    name: c?.name,
    icon: c?.icon,
    sortOrder: c?.sort_order ?? c?.sortOrder,
    isBuiltin: Number(c?.is_builtin ?? c?.isBuiltin) !== 0,
  }));
  const sites = d1.sites.map((site) => ({
    id: site?.id,
    name: site?.name,
    url: site?.url,
    fullTitle: site?.full_title ?? site?.fullTitle,
    category: site?.category_name ?? site?.category,
    sortOrder: site?.sort_order ?? site?.sortOrder,
    isFavorite: Number(site?.is_favorite ?? site?.isFavorite) !== 0,
    isDeleted: Number(site?.is_deleted ?? site?.isDeleted) !== 0,
    isCustom: Number(site?.is_custom ?? site?.isCustom) !== 0,
    iconUrl: site?.icon_url ?? site?.iconUrl,
  }));
  const validation = validateSnapshot({ categories: cats, sites, settings: d1.settings });
  if (validation.error) return json({ ok: false, error: `Backup validation failed: ${validation.error}` }, 400);
  if (validation.dups.length)
    return json({ ok: false, error: 'Backup contains duplicate URLs.', duplicates: validation.dups }, 409);
  const siteIds = new Set(validation.sites.map((x) => String(x.id)));
  const iconMap = new Map();
  let totalIconBytes = 0;
  for (const item of rawIcons) {
    const siteId = String(item?.siteId || '');
    if (!siteId || !siteIds.has(siteId))
      return json({ ok: false, error: `Custom icon references an unknown site: ${siteId || '(empty)'}` }, 400);
    if (iconMap.has(siteId)) return json({ ok: false, error: `Duplicate custom icon entry for site ${siteId}.` }, 400);
    let decoded;
    try {
      decoded = decodeDisasterIconV1971(item);
    } catch (err) {
      return json({ ok: false, error: err.message || 'Invalid custom icon.' }, 400);
    }
    totalIconBytes += decoded.bytes.byteLength;
    if (totalIconBytes > MAX_DISASTER_EXPORT_BYTES)
      return json({ ok: false, error: 'Custom icon data exceeds the 12MB restore limit.' }, 413);
    iconMap.set(siteId, decoded);
  }
  const expectedCustomIcons = d1.sites.filter((site) => !!(site?.has_custom_icon || site?.hasCustomIcon)).length;
  const missingIcons = Number(kv.missingCustomIcons),
    declaredBytes = Number(kv.totalBytes);
  if (!Number.isInteger(missingIcons) || missingIcons < 0 || !Number.isInteger(declaredBytes) || declaredBytes < 0)
    return json({ ok: false, error: 'Custom icon manifest totals are invalid.' }, 400);
  if (
    Number(kv.customIconCount) !== rawIcons.length ||
    iconMap.size + missingIcons !== expectedCustomIcons ||
    declaredBytes !== totalIconBytes
  )
    return json(
      { ok: false, error: 'Custom icon manifest is incomplete or inconsistent; refusing a partial restore.' },
      400
    );
  if (expectedCustomIcons && !kv.enabled)
    return json(
      { ok: false, error: 'The backup reports custom icons but KV was not included; export a new complete backup.' },
      400
    );
  if (iconMap.size && !env.KV)
    return json({ ok: false, error: 'This deployment has no KV binding; custom icons cannot be restored.' }, 503);
  const current = await getRevision(env, owner),
    base = Number(body.baseRevision);
  if (!Number.isInteger(base) || base < 0)
    return json({ ok: false, error: 'A current baseRevision is required for safe restore.' }, 400);
  if (base !== current)
    return json({ ok: false, error: 'Revision conflict. Refresh D1 before restoring this backup.', revision: current }, 409);
  const allIds = [...siteIds];
  const purgedRows = allIds.length
    ? (
        await env.DB.prepare(`SELECT id FROM purged_sites_v1964 WHERE owner=? AND id IN (SELECT value FROM json_each(?))`)
          .bind(owner, JSON.stringify(allIds))
          .all()
      ).results || []
    : [];
  const purgedIds = purgedRows.map((r) => String(r.id));
  if (purgedIds.length)
    return json(
      { ok: false, error: 'This backup contains permanently deleted site IDs and cannot revive them.', purgedIds },
      409
    );
  const categoryRows = validation.cats.map((c) => incomingCategory(c)).filter(Boolean);
  const siteRows = validation.sites.map((s) => {
    const r = incomingSite(s);
    const source = d1.sites.find((x) => String(x?.id) === r.id) || {};
    return {
      ...r,
      icon_key: null,
      visit_count: Math.max(0, Number(source.visit_count) || 0),
      last_visited_at: source.last_visited_at ? String(source.last_visited_at) : null,
      created_at: source.created_at ? String(source.created_at) : new Date().toISOString(),
    };
  });
  const categoryJson = JSON.stringify(categoryRows),
    siteJson = JSON.stringify(siteRows),
    settingsJson = JSON.stringify(d1.settings);
  const categoryJsonBytes = new TextEncoder().encode(categoryJson).byteLength;
  const siteJsonBytes = new TextEncoder().encode(siteJson).byteLength;
  const settingsJsonBytes = new TextEncoder().encode(settingsJson).byteLength;
  if (categoryJsonBytes > 1800000 || siteJsonBytes > 1800000 || settingsJsonBytes > 1800000)
    return json({ ok: false, error: 'D1 restore data exceeds the safe 1.8MB per-table payload limit.' }, 413);
  const backup = await buildBootstrap(env, owner, 'pre-disaster-restore');
  if (new TextEncoder().encode(JSON.stringify(backup)).byteLength > 1800000)
    return json(
      {
        ok: false,
        error:
          'Current D1 state is too large for an automatic pre-restore snapshot; export a full backup and reduce the data size before retrying.',
      },
      413
    );
  if (body.validateOnly === true)
    return json({
      ok: true,
      validated: true,
      revision: current,
      restored: { sites: siteRows.length, categories: categoryRows.length, customIcons: iconMap.size },
    });
  const oldRows =
    (await env.DB.prepare(`SELECT icon_key FROM sites_v17 WHERE icon_key IS NOT NULL AND icon_key LIKE 'custom:%'`).all())
      .results || [];
  const oldKeys = oldRows.map((r) => String(r.icon_key || '')).filter(Boolean),
    newKeys = [],
    keyBySite = new Map();
  try {
    for (const [siteId, icon] of iconMap) {
      const key = `custom:${owner}:${siteId}:${crypto.randomUUID()}`;
      await env.KV.put(key, icon.bytes, { metadata: { contentType: icon.type, kind: 'custom', createdAt: Date.now() } });
      newKeys.push(key);
      keyBySite.set(siteId, key);
    }
  } catch (err) {
    if (env.KV)
      for (const key of newKeys)
        try {
          await env.KV.delete(key);
        } catch {}
    return json({ ok: false, error: `KV icon restore failed before D1 changes: ${String(err?.message || err)}` }, 500);
  }
  for (const row of siteRows) row.icon_key = keyBySite.get(row.id) || null;
  if (new TextEncoder().encode(JSON.stringify(siteRows)).byteLength > 1800000) {
    if (env.KV)
      for (const key of newKeys)
        try {
          await env.KV.delete(key);
        } catch {}
    return json({ ok: false, error: 'Restored site rows exceed the safe 1.8MB D1 payload limit.' }, 413);
  }
  const nextRevision = current + 1,
    stmts = [
      revisionGateV1968(env, owner, current),
      env.DB.prepare(`INSERT INTO backups_v17(owner,revision,snapshot,created_at) VALUES(?,?,?,CURRENT_TIMESTAMP)`).bind(
        owner,
        current,
        JSON.stringify(backup)
      ),
      env.DB.prepare(
        `DELETE FROM backups_v17 WHERE owner=? AND id NOT IN (SELECT id FROM backups_v17 WHERE owner=? ORDER BY id DESC LIMIT ?)`
      ).bind(owner, owner, BACKUP_KEEP),
      env.DB.prepare(`DELETE FROM sites_v17`),
      env.DB.prepare(`DELETE FROM categories_v17`),
      ...bulkCategoryInsertV1971(env, categoryRows),
      ...bulkSiteInsertV1971(env, siteRows),
      env.DB.prepare(
        `INSERT INTO settings_v17(owner,key,value,updated_at) VALUES(?,'ui',?,CURRENT_TIMESTAMP) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP`
      ).bind(owner, settingsJson),
      env.DB.prepare(
        `INSERT INTO settings_v17(owner,key,value,updated_at) VALUES(?,'revision',?,CURRENT_TIMESTAMP) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP`
      ).bind(owner, String(nextRevision)),
    ];
  try {
    await env.DB.batch(stmts);
  } catch (err) {
    if (env.KV)
      for (const key of newKeys)
        try {
          await env.KV.delete(key);
        } catch {}
    if (String(err?.message || err).includes('sync_revision_guard_v1968'))
      return json(
        {
          ok: false,
          error: 'Revision conflict. Refresh D1 before restoring this backup.',
          revision: await getRevision(env, owner),
        },
        409
      );
    return json({ ok: false, error: `D1 restore failed; transaction rolled back: ${String(err?.message || err)}` }, 500);
  }
  let kvCleanupPending = 0;
  if (env.KV)
    for (const key of oldKeys)
      if (!newKeys.includes(key))
        try {
          await env.KV.delete(key);
        } catch {
          kvCleanupPending++;
        }
  return json({
    ok: true,
    revision: nextRevision,
    restored: {
      sites: siteRows.length,
      categories: categoryRows.length,
      customIcons: keyBySite.size,
      missingCustomIcons: Number(kv?.missingCustomIcons) || 0,
    },
    kvCleanupPending,
    preRestoreBackup: true,
  });
}

async function readManagerActivityV1990(env, owner) {
  const since = Date.now() - 8 * 24 * 60 * 60 * 1000; // Covers seven local calendar dates across time zones.
  const rows =
    (
      await env.DB.prepare(
        `SELECT event_id,event_time,event_type,message FROM manager_activity_v1 WHERE owner=? AND event_time>=? ORDER BY event_time DESC,event_id DESC LIMIT 80`
      )
        .bind(owner, since)
        .all()
    ).results || [];
  return rows.map((r) => ({
    id: String(r.event_id),
    t: Number(r.event_time) || 0,
    type: String(r.event_type || 'site'),
    text: String(r.message || ''),
  }));
}
async function appendManagerActivityV1990(env, owner, body) {
  const incoming = Array.isArray(body?.events) ? body.events.slice(0, 30) : [];
  const now = Date.now(),
    minTime = now - 30 * 24 * 60 * 60 * 1000,
    maxTime = now + 5 * 60 * 1000;
  const allowed = new Set(['site', 'data', 'category', 'warn']),
    statements = [];
  for (const item of incoming) {
    const id = String(item?.id || '').slice(0, 100),
      t = Number(item?.t),
      type = String(item?.type || 'site'),
      message = String(item?.text || '')
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .trim()
        .slice(0, 180);
    if (
      !/^[a-zA-Z0-9_-]{8,100}$/.test(id) ||
      !Number.isSafeInteger(t) ||
      t < minTime ||
      t > maxTime ||
      !allowed.has(type) ||
      !message
    )
      continue;
    statements.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO manager_activity_v1(owner,event_id,event_time,event_type,message) VALUES(?,?,?,?,?)`
      ).bind(owner, id, t, type, message)
    );
  }
  if (statements.length) await env.DB.batch(statements);
  // Keep a bounded 30-day history; the dashboard reads seven local calendar dates from this window.
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM manager_activity_v1 WHERE owner=? AND event_time<?`).bind(
      owner,
      now - 30 * 24 * 60 * 60 * 1000
    ),
    env.DB.prepare(
      `DELETE FROM manager_activity_v1 WHERE owner=? AND event_id NOT IN (SELECT event_id FROM manager_activity_v1 WHERE owner=? ORDER BY event_time DESC,event_id DESC LIMIT 200)`
    ).bind(owner, owner),
  ]);
  return { ok: true, rows: await readManagerActivityV1990(env, owner), accepted: statements.length };
}

export async function onRequest(context) {
  const { request, env } = context;
  try {
    const url = new URL(request.url),
      mode = String(url.searchParams.get('mode') || '');
    if (mode === 'healthz' && request.method === 'GET') {
      if (!env?.DB) return json({ ok: false, db: false, kv: !!env?.KV, error: 'Missing D1 binding: DB' }, 500);
      await ensureSchema(env);
      const db = typeof env.DB.withSession === 'function' ? env.DB.withSession('first-primary') : env.DB;
      const revision = await getRevision(env, normalizeUsername(env.NAV_USERNAME || 'admin'), db);
      return json({ ok: true, db: true, kv: !!env.KV, revision, apiVersion: API_VERSION });
    }
    await ensureSchema(env);
    const owner = normalizeUsername(env.NAV_USERNAME || 'admin');
    // Public read endpoints: no password required.
    if (mode === 'bootstrap' && request.method === 'GET') {
      await seedIfNeeded(env, owner);
      let session = null;
      try {
        session = await verifySession(request, env);
      } catch {}
      if (session) {
        const source = await migrateFromV16(env, owner);
        const payload = await buildBootstrap(env, owner, source, { publicView: false });
        await maybeAutoMaintenance(context, env, owner);
        return json(payload);
      }
      return json(await buildBootstrap(env, owner, 'public', { publicView: true }));
    }
    if (mode === 'icon' && request.method === 'GET') {
      const id = String(url.searchParams.get('site') || '');
      const site = await env.DB.prepare(
        `SELECT name,url,domain,root_domain,icon_url,icon_key,icon_cache_version FROM sites_v17 WHERE id=? LIMIT 1`
      )
        .bind(id)
        .first();
      if (!site) return json({ ok: false, error: 'Site not found.' }, 404);
      return await serveIcon(env, site);
    }

    // Everything below mutates cloud state and therefore requires admin auth.
    const auth = await requireAuth(request, env);
    if (auth.error) return auth.error;
    if (mode === 'activity' && request.method === 'GET') {
      return json({ ok: true, rows: await readManagerActivityV1990(env, auth.owner) });
    }
    if (mode === 'activity' && request.method === 'POST') {
      if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid origin.' }, 403);
      return json(await appendManagerActivityV1990(env, auth.owner, await readBoundedJsonV1972(request, 32 * 1024)));
    }
    // V21.41: merge one visit into the existing UI settings under the normal revision guard.
    if (mode === 'record-recent' && request.method === 'POST') {
      if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid origin.' }, 403);
      const body = await readBoundedJsonV1972(request, 4096),
        id = body?.id;
      if (typeof id !== 'string' || !id || id.length > 200) return json({ ok: false, error: 'Invalid site ID.' }, 400);
      const committed = await commitRevisionMutationV1987(env, auth.owner, async () => {
        const site = await env.DB.prepare(`SELECT id FROM sites_v17 WHERE id=? AND is_deleted=0`).bind(id).first();
        if (!site) throw Object.assign(new Error('网站已删除或不存在。'), { status: 404 });
        const raw = await getSetting(env, auth.owner, 'ui');
        const ui = raw ? JSON.parse(raw) : {};
        if (!ui || typeof ui !== 'object' || Array.isArray(ui)) throw new Error('Invalid UI settings; no changes saved.');
        ui.recents = [
          ...new Set([id, ...(Array.isArray(ui.recents) ? ui.recents.filter((x) => typeof x === 'string') : [])]),
        ].slice(0, 30);
        const stats =
          ui.usageStats && typeof ui.usageStats === 'object' && !Array.isArray(ui.usageStats) ? { ...ui.usageStats } : {};
        const prev = Object.prototype.hasOwnProperty.call(stats, id) ? stats[id] : null;
        Object.defineProperty(stats, id, {
          value: { count: Math.min(99999, Math.max(0, Number(prev?.count) || 0) + 1), last: Date.now() },
          enumerable: true,
          configurable: true,
          writable: true,
        });
        ui.usageStats = stats;
        return {
          statements: [
            env.DB.prepare(
              `INSERT INTO settings_v17(owner,key,value,updated_at) VALUES(?,'ui',?,CURRENT_TIMESTAMP) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP`
            ).bind(auth.owner, JSON.stringify(ui)),
          ],
        };
      });
      return json({ ok: true, ...committed });
    }
    // V21.38: append one explicitly selected workspace URL without replacing the navigation snapshot.
    if (mode === 'add-studio-link' && request.method === 'POST') {
      if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid origin.' }, 403);
      const body = await readBoundedJsonV1972(request, 16 * 1024);
      const raw = typeof body?.url === 'string' ? body.url.trim() : '',
        name = typeof body?.name === 'string' ? body.name.trim() : '',
        category = typeof body?.category === 'string' ? body.category.trim() : '',
        urls = bookmarkUrls(raw);
      if (!urls || raw.length > 2000 || !name || name.length > 120 || !category || category.length > 64)
        return json({ ok: false, error: '网站名称、网址或分类无效。' }, 400);
      const committed = await commitRevisionMutationV1987(env, auth.owner, async () => {
        const existing = await env.DB.prepare(
          `SELECT id,name,category_name FROM sites_v17 WHERE normalized_url=? AND is_deleted=0`
        )
          .bind(urls.normalizedUrl)
          .first();
        if (existing) return { unchanged: true, result: { status: 'exists', site: existing } };
        const deleted =
          (await env.DB.prepare(`SELECT id,name,url,category_name FROM sites_v17 WHERE is_deleted=1`).all()).results || [];
        const recycled = deleted.find((row) => normalizeUrl(row.url) === urls.normalizedUrl);
        if (recycled)
          return {
            unchanged: true,
            result: {
              status: 'recycled',
              site: { id: recycled.id, name: recycled.name, category_name: recycled.category_name },
            },
          };
        if (!(await env.DB.prepare(`SELECT name FROM categories_v17 WHERE name=?`).bind(category).first()))
          throw Object.assign(new Error('分类已不存在，请刷新后重新选择。'), { status: 409 });
        const count = await env.DB.prepare(`SELECT COUNT(*) AS n FROM sites_v17`).first();
        if (Number(count?.n) >= 5000) throw Object.assign(new Error('私人导航已达到5000条上限。'), { status: 409 });
        const row = await env.DB.prepare(
          `SELECT COALESCE(MAX(sort_order),-1) AS last FROM sites_v17 WHERE category_name=? AND is_deleted=0`
        )
          .bind(category)
          .first();
        const sort = Number(row?.last ?? -1) + 1;
        if (!Number.isFinite(sort) || sort > 1000000)
          throw Object.assign(new Error('分类排序已达上限，请先整理分类。'), { status: 409 });
        const id = 'custom_' + crypto.randomUUID(),
          domain = domainOf(urls.url);
        return {
          statements: [
            env.DB.prepare(
              `INSERT INTO sites_v17(id,name,url,normalized_url,domain,root_domain,full_title,category_name,sort_order,is_custom) VALUES(?,?,?,?,?,?,?,?,?,1)`
            ).bind(id, name, urls.url, urls.normalizedUrl, domain, rootDomain(domain), name, category, sort),
          ],
          result: { status: 'added', site: { id, name, category_name: category } },
        };
      });
      return json({ ok: true, ...committed });
    }
    if (mode === 'sync' && request.method === 'POST') {
      if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid origin.' }, 403);
      return await syncSnapshot(env, auth.owner, await readBoundedJsonV1972(request, 2 * 1024 * 1024));
    }
    if (mode === 'purge-sites' && request.method === 'POST') {
      if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid origin.' }, 403);
      return await purgeDeletedSitesV1964(env, auth.owner, await readBoundedJsonV1972(request, 512 * 1024));
    }
    if (mode === 'backups' && request.method === 'GET') {
      return await listBackups(env, auth.owner);
    }
    if (mode === 'disaster-backup' && request.method === 'GET') {
      try {
        return json(await buildDisasterBackupV1860(env, auth.owner));
      } catch (err) {
        if (Number(err?.status) === 413) return json({ ok: false, error: String(err.message || err) }, 413);
        throw err;
      }
    }
    if (mode === 'maintenance' && request.method === 'GET') {
      return json(await maintenanceReport(env, auth.owner, { clean: false }));
    }
    if (mode === 'maintenance' && request.method === 'POST') {
      if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid origin.' }, 403);
      return json(await maintenanceReport(env, auth.owner, { clean: true }));
    }
    if (mode === 'backup-now' && request.method === 'POST') {
      if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid origin.' }, 403);
      const rev = await backupSnapshot(env, auth.owner);
      return json({ ok: true, revision: rev });
    }
    if (mode === 'restore-backup' && request.method === 'POST') {
      if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid origin.' }, 403);
      const body = await readBoundedJsonV1972(request, 512 * 1024);
      return await restoreBackup(env, auth.owner, Number(body?.id) || 0, body?.baseRevision);
    }
    if (mode === 'disaster-restore' && request.method === 'POST') {
      if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid origin.' }, 403);
      const body = await readBoundedJsonV1972(request, MAX_DISASTER_IMPORT_BYTES_V1971);
      return await restoreDisasterBackupV1971(env, auth.owner, body);
    }
    if (mode === 'refresh-icons' && request.method === 'POST') {
      if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid origin.' }, 403);
      const body = await readBoundedJsonV1972(request, 512 * 1024);
      return await refreshIcons(env, auth.owner, body?.ids);
    }
    if (mode === 'upload-icon' && request.method === 'POST') {
      if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid origin.' }, 403);
      if (!env.KV) return json({ ok: false, error: 'Missing KV binding: KV' }, 500);
      const id = String(url.searchParams.get('site') || '');
      if (!id) return json({ ok: false, error: 'Site ID is required.' }, 400);
      const exists = await env.DB.prepare(`SELECT id FROM sites_v17 WHERE id=? LIMIT 1`).bind(id).first();
      if (!exists) return json({ ok: false, error: 'Site not found.' }, 404);
      const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const allowed = new Set([
        'image/png',
        'image/jpeg',
        'image/webp',
        'image/gif',
        'image/x-icon',
        'image/vnd.microsoft.icon',
      ]);
      if (!allowed.has(type)) return json({ ok: false, error: 'Only PNG/JPG/WebP/GIF/ICO are allowed.' }, 415);
      const rawLength = request.headers.get('content-length');
      if (rawLength !== null && Number(rawLength) > MAX_ICON_BYTES)
        return json({ ok: false, error: 'Icon must be 1MB or smaller.' }, 413);
      const reader = request.body?.getReader();
      if (!reader) return json({ ok: false, error: 'Missing icon data.' }, 400);
      const chunks = [];
      let n = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          n += value.byteLength;
          if (n > MAX_ICON_BYTES) {
            await reader.cancel().catch(() => {});
            return json({ ok: false, error: 'Icon must be 1MB or smaller.' }, 413);
          }
          chunks.push(value);
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {}
      }
      if (!n) return json({ ok: false, error: 'Missing icon data.' }, 400);
      const bytes = new Uint8Array(n);
      let pos = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, pos);
        pos += chunk.byteLength;
      }
      const key = `custom:${auth.owner}:${id}:${crypto.randomUUID()}`;
      await env.KV.put(key, bytes.buffer, { metadata: { contentType: type, kind: 'custom', createdAt: Date.now() } });
      let committed;
      try {
        committed = await commitRevisionMutationV1987(env, auth.owner, async () => {
          const site = await env.DB.prepare(`SELECT id,icon_key FROM sites_v17 WHERE id=? LIMIT 1`).bind(id).first();
          if (!site) throw Object.assign(new Error('Site not found.'), { status: 404 });
          return {
            statements: [
              env.DB.prepare(`UPDATE sites_v17 SET icon_key=?,updated_at=? WHERE id=?`).bind(
                key,
                new Date().toISOString(),
                id
              ),
            ],
            result: { oldKey: String(site.icon_key || '') },
          };
        });
      } catch (error) {
        try {
          await env.KV.delete(key);
        } catch {}
        throw error;
      }
      let kvCleanupPending = 0;
      const oldKey = String(committed.oldKey || '');
      if (oldKey.startsWith(`custom:${auth.owner}:`) && oldKey !== key) {
        try {
          await env.KV.delete(oldKey);
        } catch {
          kvCleanupPending++;
        }
      }
      return json({ ok: true, revision: committed.revision, kvCleanupPending });
    }
    if (mode === 'reset-icon' && request.method === 'POST') {
      if (!sameOrigin(request)) return json({ ok: false, error: 'Invalid origin.' }, 403);
      const id = String(url.searchParams.get('site') || '');
      if (!id) return json({ ok: false, error: 'Site ID is required.' }, 400);
      const committed = await commitRevisionMutationV1987(env, auth.owner, async () => {
        const site = await env.DB.prepare(`SELECT id,icon_key FROM sites_v17 WHERE id=? LIMIT 1`).bind(id).first();
        if (!site) throw Object.assign(new Error('Site not found.'), { status: 404 });
        const oldKey = String(site.icon_key || '');
        if (!oldKey) return { unchanged: true, result: { oldKey: '' } };
        return {
          statements: [
            env.DB.prepare(`UPDATE sites_v17 SET icon_key=NULL,updated_at=? WHERE id=? AND icon_key=?`).bind(
              new Date().toISOString(),
              id,
              oldKey
            ),
          ],
          result: { oldKey },
        };
      });
      let kvCleanupPending = 0;
      const oldKey = String(committed.oldKey || '');
      if (oldKey.startsWith(`custom:${auth.owner}:`)) {
        if (env.KV) {
          try {
            await env.KV.delete(oldKey);
          } catch {
            kvCleanupPending++;
          }
        } else kvCleanupPending++;
      }
      return json({ ok: true, revision: committed.revision, unchanged: !!committed.unchanged, kvCleanupPending });
    }
    return json({ ok: false, error: 'Not found.' }, 404);
  } catch (e) {
    const status = Number(e?.status);
    return json(
      { ok: false, error: 'V' + API_VERSION + ' API error: ' + String(e?.message || e) },
      [400, 401, 403, 404, 409, 413, 415, 429, 503].includes(status) ? status : 500
    );
  }
}
