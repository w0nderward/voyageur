// Ridgeline HTTP server. No third-party dependencies: Node's own http, crypto and sqlite.
import { createServer } from 'node:http';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { openDb, now } from './db.js';
import { createAuth } from './auth.js';
import { createStore, priorityOf, SOURCES } from './store.js';
import { createGarminClient, createGarminSync } from './garmin.js';
import { normalizeApplePayload } from './apple.js';
import { buildDashboard } from './stats.js';
import { buildWrapped } from './wrapped.js';
import {
  HttpError, RateLimiter, clientIp, readJson, securityHeaders, makeSealer, randomToken, sha256,
} from './security.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
};
const SPA_ROUTES = new Set(['/', '/activities', '/sync', '/settings', '/wrapped']);

function makeLogger(level) {
  const order = { debug: 0, info: 1, warn: 2, error: 3 };
  const min = order[level] ?? 1;
  const out = (lvl) => (...a) => { if (order[lvl] >= min) console[lvl === 'debug' ? 'log' : lvl](`[${lvl}]`, ...a); };
  return { debug: out('debug'), info: out('info'), warn: out('warn'), error: out('error') };
}

// Static files are loaded into memory once; only these exact paths can ever be served.
function loadStatic(dir) {
  const files = new Map();
  const walk = (d, prefix) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p, `${prefix}${name}/`);
      else if (TYPES[extname(name)]) files.set(`/${prefix}${name}`, { body: readFileSync(p), type: TYPES[extname(name)] });
    }
  };
  walk(dir, '');
  return files;
}

export function createApp(cfg, { log = makeLogger(cfg.logLevel), db = openDb(cfg.dataDir) } = {}) {
  const auth = createAuth(cfg, db, log);
  const store = createStore(db);
  const sealer = makeSealer(cfg.secretKey);
  const garmin = createGarminClient(cfg, log);
  const statics = loadStatic(join(ROOT, 'public'));
  const headers = securityHeaders(cfg);

  db.prepare("UPDATE garmin_accounts SET status = 'ok' WHERE status = 'syncing'").run();

  const q = {
    settings: db.prepare('SELECT settings FROM users WHERE id = ?'),
    saveSettings: db.prepare('UPDATE users SET settings = ? WHERE id = ?'),
    activitiesRange: db.prepare('SELECT * FROM activities WHERE user_id = ? AND local_date >= ? AND local_date <= ? ORDER BY start_utc'),
    activitiesPage: db.prepare(`SELECT id, start_utc, local_date, sport, sport_raw, name, duration_s, distance_m, elevation_m, avg_hr, kcal, sources
      FROM activities WHERE user_id = ? AND local_date >= ? AND local_date <= ? AND (? = '' OR sport = ?) ORDER BY start_utc DESC LIMIT ? OFFSET ?`),
    years: db.prepare('SELECT DISTINCT substr(local_date,1,4) AS y FROM activities WHERE user_id = ? ORDER BY y DESC'),
    garminAcct: db.prepare('SELECT status, last_error, last_sync_at, last_full_sync_at, created_at FROM garmin_accounts WHERE user_id = ?'),
    garminUpsert: db.prepare(`INSERT INTO garmin_accounts (user_id, key_enc, status, created_at) VALUES (?,?,'new',?)
      ON CONFLICT(user_id) DO UPDATE SET key_enc = excluded.key_enc, status = 'new', last_error = NULL`),
    garminDelete: db.prepare('DELETE FROM garmin_accounts WHERE user_id = ?'),
    syncLog: db.prepare('SELECT source, at, ok, summary FROM sync_log WHERE user_id = ? ORDER BY at DESC LIMIT 15'),
    sourceCounts: db.prepare('SELECT source, COUNT(*) AS n FROM activity_sources WHERE user_id = ? GROUP BY source'),
    dailyCounts: db.prepare('SELECT source, COUNT(*) AS n, MAX(date) AS latest FROM daily_values WHERE user_id = ? GROUP BY source'),
    mergedCount: db.prepare("SELECT COUNT(*) AS n FROM activities WHERE user_id = ? AND sources LIKE '%,%'"),
    tokens: db.prepare('SELECT id, label, prefix, created_at, last_used_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC'),
    tokenCount: db.prepare('SELECT COUNT(*) AS n FROM api_tokens WHERE user_id = ?'),
    addToken: db.prepare('INSERT INTO api_tokens (user_id, token_hash, label, prefix, created_at) VALUES (?,?,?,?,?) RETURNING id'),
    delToken: db.prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?'),
    tokenLookup: db.prepare('SELECT id, user_id FROM api_tokens WHERE token_hash = ?'),
    tokenUsed: db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?'),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
    exportActivities: db.prepare('SELECT * FROM activities WHERE user_id = ? ORDER BY start_utc'),
    exportSources: db.prepare('SELECT activity_id, source, external_id, data FROM activity_sources WHERE user_id = ?'),
    exportDaily: db.prepare('SELECT date, metric, source, value FROM daily_values WHERE user_id = ? ORDER BY date'),
    log: db.prepare('INSERT INTO sync_log (user_id, source, at, ok, summary) VALUES (?,?,?,?,?)'),
  };

  const settingsOf = (userId) => {
    try { return JSON.parse(q.settings.get(userId)?.settings || '{}'); } catch { return {}; }
  };
  const priorityFor = (userId) => priorityOf(settingsOf(userId));
  const sync = createGarminSync({ cfg, db, store, garmin, sealer, log, priorityFor });

  const limits = {
    global: new RateLimiter(600, 60_000),
    auth: new RateLimiter(30, 60_000),
    ingest: new RateLimiter(120, 60_000),
    garminKey: new RateLimiter(10, 3600_000),
    manualSync: new RateLimiter(6, 3600_000),
  };

  function send(res, status, body, extra = {}) {
    const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
    res.writeHead(status, {
      ...headers,
      'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extra,
    });
    res.end(isJson ? JSON.stringify(body) : body);
  }

  const requireSession = (req) => {
    const s = auth.session(req);
    if (!s) throw new HttpError(401, 'Not signed in');
    return s;
  };
  const mutating = (req) => {
    const s = requireSession(req);
    auth.requireCsrf(req, s);
    return s;
  };
  const yearParam = (url) => {
    const y = Number(url.searchParams.get('year') || new Date().getUTCFullYear());
    if (!Number.isInteger(y) || y < 1990 || y > 2100) throw new HttpError(400, 'Invalid year');
    return y;
  };
  const isoToday = () => new Date().toISOString().slice(0, 10);

  async function api(req, res, url, ip) {
    const p = url.pathname;
    const m = req.method;

    if (p === '/api/me' && m === 'GET') {
      const s = requireSession(req);
      return send(res, 200, {
        user: { name: s.name, email: s.email, isAdmin: s.isAdmin },
        csrf: s.csrf,
        settings: { units: s.settings.units === 'mi' ? 'mi' : 'km', priority: priorityOf(s.settings) },
        years: q.years.all(s.userId).map((r) => Number(r.y)),
      });
    }

    if (p === '/api/settings' && m === 'PUT') {
      const s = mutating(req);
      const b = await readJson(req, 4096);
      const next = { ...s.settings };
      if (b.units !== undefined) {
        if (!['km', 'mi'].includes(b.units)) throw new HttpError(400, 'units must be km or mi');
        next.units = b.units;
      }
      let reprioritise = false;
      if (b.priority !== undefined) {
        if (!Array.isArray(b.priority) || b.priority.length !== SOURCES.length || !SOURCES.every((x) => b.priority.includes(x))) {
          throw new HttpError(400, `priority must list ${SOURCES.join(' and ')}`);
        }
        reprioritise = JSON.stringify(b.priority) !== JSON.stringify(priorityOf(s.settings));
        next.priority = b.priority;
      }
      q.saveSettings.run(JSON.stringify(next), s.userId);
      if (reprioritise) store.recomputeAll(s.userId, priorityOf(next));
      return send(res, 200, { ok: true });
    }

    if (p === '/api/dashboard' && m === 'GET') {
      const s = requireSession(req);
      const year = yearParam(url);
      const prio = priorityOf(s.settings);
      const activities = q.activitiesRange.all(s.userId, `${year}-01-01`, `${year}-12-31`);
      const prevActivities = q.activitiesRange.all(s.userId, `${year - 1}-01-01`, `${year - 1}-12-31`);
      const daily = store.daily(s.userId, `${year - 1}-11-01`, `${year}-12-31`, prio);
      return send(res, 200, buildDashboard({ year, today: isoToday(), activities, prevActivities, daily }));
    }

    if (p === '/api/wrapped' && m === 'GET') {
      const s = requireSession(req);
      const year = yearParam(url);
      const activities = q.activitiesRange.all(s.userId, `${year}-01-01`, `${year}-12-31`);
      const prevActivities = q.activitiesRange.all(s.userId, `${year - 1}-01-01`, `${year - 1}-12-31`);
      const daily = store.daily(s.userId, `${year}-01-01`, `${year}-12-31`, priorityOf(s.settings));
      return send(res, 200, { name: s.name, ...buildWrapped({ year, today: isoToday(), activities, prevActivities, daily }) });
    }

    if (p === '/api/activities' && m === 'GET') {
      const s = requireSession(req);
      const year = yearParam(url);
      const sport = (url.searchParams.get('sport') || '').slice(0, 20);
      const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 50));
      const offset = Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0));
      return send(res, 200, { items: q.activitiesPage.all(s.userId, `${year}-01-01`, `${year}-12-31`, sport, sport, limit, offset) });
    }

    if (p === '/api/sources' && m === 'GET') {
      const s = requireSession(req);
      const acct = q.garminAcct.get(s.userId);
      return send(res, 200, {
        garmin: acct ? { connected: true, ...acct, running: sync.isRunning(s.userId) } : { connected: false },
        activityRecords: Object.fromEntries(q.sourceCounts.all(s.userId).map((r) => [r.source, r.n])),
        dailyRecords: Object.fromEntries(q.dailyCounts.all(s.userId).map((r) => [r.source, { n: r.n, latest: r.latest }])),
        merged: q.mergedCount.get(s.userId).n,
        log: q.syncLog.all(s.userId),
      });
    }

    if (p === '/api/garmin' && m === 'PUT') {
      const s = mutating(req);
      if (!limits.garminKey.take(`u${s.userId}`)) throw new HttpError(429, 'Too many attempts. Try again later.');
      const b = await readJson(req, 4096);
      const key = typeof b.apiKey === 'string' ? b.apiKey.trim() : '';
      if (key.length < 10 || key.length > 512 || /\s/.test(key)) throw new HttpError(400, 'That does not look like a Garmin personal API key');
      try {
        await garmin.check(s.userId, key);
      } catch (e) {
        throw new HttpError(400, `Garmin did not accept this key: ${e.message}`);
      }
      q.garminUpsert.run(s.userId, sealer.seal(key, `garmin:${s.userId}`), now());
      sync.syncUser(s.userId, { full: true });
      return send(res, 200, { ok: true, message: 'Key saved. The first sync has started and can take several minutes.' });
    }

    if (p === '/api/garmin' && m === 'DELETE') {
      const s = mutating(req);
      q.garminDelete.run(s.userId);
      garmin.forget(s.userId);
      if (url.searchParams.get('purge') === '1') store.deleteSource(s.userId, 'garmin', priorityOf(s.settings));
      return send(res, 200, { ok: true });
    }

    if (p === '/api/garmin/sync' && m === 'POST') {
      const s = mutating(req);
      if (!q.garminAcct.get(s.userId)) throw new HttpError(400, 'Garmin is not connected');
      if (!limits.manualSync.take(`u${s.userId}`)) throw new HttpError(429, 'Too many manual syncs. Try again later.');
      const b = await readJson(req, 1024).catch(() => ({}));
      sync.syncUser(s.userId, { full: b.full === true });
      return send(res, 202, { ok: true });
    }

    if (p === '/api/apple/import' && m === 'POST') {
      const s = mutating(req);
      const body = await readJson(req, 8 * 1024 * 1024);
      const norm = normalizeApplePayload(body);
      const counts = store.ingest(s.userId, 'apple', priorityOf(s.settings), norm);
      if (body.final === true) q.log.run(s.userId, 'apple', now(), 1, String(body.summary || 'Apple Health export imported').slice(0, 300));
      return send(res, 200, { ok: true, counts, rejected: norm.rejected });
    }

    if (p === '/api/apple' && m === 'DELETE') {
      const s = mutating(req);
      store.deleteSource(s.userId, 'apple', priorityOf(s.settings));
      return send(res, 200, { ok: true });
    }

    if (p === '/api/ingest/apple' && m === 'POST') {
      // Machine endpoint for iOS Shortcuts: bearer token only, cookies are ignored.
      const h = String(req.headers.authorization || '');
      const tok = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
      if (!limits.ingest.take(`ip${ip}`)) throw new HttpError(429, 'Too many requests');
      const row = tok && tok.length < 200 ? q.tokenLookup.get(sha256(tok)) : null;
      if (!row) throw new HttpError(401, 'Invalid token');
      q.tokenUsed.run(now(), row.id);
      const norm = normalizeApplePayload(await readJson(req, 8 * 1024 * 1024));
      const counts = store.ingest(row.user_id, 'apple', priorityFor(row.user_id), norm);
      q.log.run(row.user_id, 'apple', now(), 1, `Shortcut: ${norm.activities.length} workouts, ${counts.daily} daily values`);
      return send(res, 200, { ok: true, counts, rejected: norm.rejected });
    }

    if (p === '/api/tokens' && m === 'GET') {
      const s = requireSession(req);
      return send(res, 200, { items: q.tokens.all(s.userId) });
    }
    if (p === '/api/tokens' && m === 'POST') {
      const s = mutating(req);
      const b = await readJson(req, 2048);
      const label = (typeof b.label === 'string' ? b.label : '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60) || 'iOS Shortcut';
      if (q.tokenCount.get(s.userId).n >= 10) throw new HttpError(400, 'You already have 10 tokens. Revoke one first.');
      const token = `rl_${randomToken(32)}`;
      const id = q.addToken.get(s.userId, sha256(token), label, token.slice(0, 9), now()).id;
      return send(res, 201, { id, token, label });
    }
    const tm = p.match(/^\/api\/tokens\/(\d{1,12})$/);
    if (tm && m === 'DELETE') {
      const s = mutating(req);
      q.delToken.run(Number(tm[1]), s.userId);
      return send(res, 200, { ok: true });
    }

    if (p === '/api/export' && m === 'GET') {
      const s = requireSession(req);
      const body = {
        exported_at: new Date().toISOString(),
        activities: q.exportActivities.all(s.userId),
        activity_sources: q.exportSources.all(s.userId).map((r) => ({ ...r, data: JSON.parse(r.data) })),
        daily_values: q.exportDaily.all(s.userId),
      };
      return send(res, 200, body, { 'Content-Disposition': 'attachment; filename="ridgeline-export.json"' });
    }

    if (p === '/api/account' && m === 'DELETE') {
      const s = mutating(req);
      garmin.forget(s.userId);
      q.deleteUser.run(s.userId);
      await auth.logout(null, res);
      return send(res, 200, { ok: true });
    }

    if (p === '/auth/logout' && m === 'POST') {
      const s = auth.session(req);
      if (s) auth.requireCsrf(req, s);
      const redirect = await auth.logout(s, res);
      return send(res, 200, { redirect });
    }

    throw new HttpError(404, 'Not found');
  }

  async function handle(req, res) {
    const ip = clientIp(req, cfg.trustProxy);
    let url;
    try {
      url = new URL(req.url, cfg.appUrl);
    } catch {
      return send(res, 400, 'Bad request');
    }
    try {
      if (!limits.global.take(ip)) throw new HttpError(429, 'Too many requests');
      const p = url.pathname;
      if (p === '/healthz') return send(res, 200, { ok: true });

      if (p === '/auth/login' || p === '/auth/callback') {
        if (req.method !== 'GET') throw new HttpError(405, 'Method not allowed');
        if (!limits.auth.take(ip)) throw new HttpError(429, 'Too many sign-in attempts');
        for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
        return p === '/auth/login' ? await auth.login(req, res) : await auth.callback(req, res, url);
      }

      if (p.startsWith('/api/') || p === '/auth/logout') return await api(req, res, url, ip);

      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
      const file = statics.get(SPA_ROUTES.has(p) ? '/index.html' : p);
      if (!file) throw new HttpError(404, 'Not found');
      const noCache = file.type.startsWith('text/html') || p === '/sw.js' || p.endsWith('.webmanifest');
      res.writeHead(200, {
        ...headers,
        'Content-Type': file.type,
        'Cache-Control': noCache ? 'no-cache' : 'public, max-age=3600',
      });
      res.end(req.method === 'HEAD' ? undefined : file.body);
    } catch (e) {
      if (res.headersSent) { res.destroy(); return; }
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      log.error('unhandled error', req.method, url.pathname, e);
      return send(res, 500, { error: 'Something went wrong' });
    }
  }

  const server = createServer({ requestTimeout: 120_000, headersTimeout: 20_000, maxHeaderSize: 16 * 1024 }, handle);
  return { server, db, sync, store, close: () => { server.close(); db.close(); } };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let cfg;
  try {
    cfg = loadConfig();
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  const app = createApp(cfg);
  app.sync.startScheduler();
  app.server.listen(cfg.port, cfg.host, () => console.log(`[info] Ridgeline listening on http://${cfg.host}:${cfg.port} (public URL ${cfg.appUrl})`));
  const stop = () => { app.server.close(() => { app.db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
