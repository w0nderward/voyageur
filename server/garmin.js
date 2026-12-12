// Garmin Personal API client (read-only) and sync job.
// The user's personal API key is stored encrypted; short-lived access tokens live only in memory.
import { now } from './db.js';
import { normalizeSport } from './sports.js';
import { createFileSync } from './garmin-routes.js';

const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';
const ACTIVITIES_PATH = '/activitylist-service/activities/search/activities';
// The daily summaries are needed for a sync to count; the others are skipped with a warning when Garmin
// will not give them.
const RANGES = [
  { name: 'daily', path: (s, e) => ['/usersummary-service/v2/dailysummaries', { startDate: s, endDate: e }], maxDays: 60, core: true },
  { name: 'sleep', path: (s, e) => ['/sleep-service/sleep/dailySleepSummariesByDate', { startDate: s, endDate: e }], maxDays: 31 },
  { name: 'hrv', path: (s, e) => [`/hrv-service/hrv/daily/${s}/${e}`, {}], maxDays: 31 },
  { name: 'weight', path: (s, e) => [`/weight-service/weight/range/${s}/${e}`, {}], maxDays: 60 },
  { name: 'vo2', path: (s, e) => [`/metrics-service/metrics/maxmet/daily/${s}/${e}`, {}], maxDays: 366 },
];
const TOKEN_TTL_MS = 20 * 3600 * 1000;
// Once a day a scheduled sync looks this far back, for workouts a watch uploads late (after a trip, say).
export const WIDE_DAYS = 30;
const UA = 'Voyageur (self-hosted, personal use)';

export class GarminAuthError extends Error {}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DATE_KEYS = ['calendarDate', 'summaryDate', 'date', 'calendarDateString', 'startDate', 'day'];

export function parseToken(text) {
  const t = String(text).replace(/^﻿/, '').trim();
  if (!t) return null;
  if (t.startsWith('{')) {
    try {
      const j = JSON.parse(t);
      return j.access_token || j.accessToken || j.token || null;
    } catch { return null; }
  }
  if (t.startsWith('"')) {
    try { return JSON.parse(t) || null; } catch { return null; }
  }
  return /^[\w.\-~+/=]+$/.test(t) ? t : null;
}

export function dateOf(item, deep = true) {
  if (!item || typeof item !== 'object') return null;
  for (const k of DATE_KEYS) {
    const v = item[k];
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
    if (typeof v === 'number' && v > 1e11) return new Date(v).toISOString().slice(0, 10);
  }
  if (deep) {
    for (const v of Object.values(item)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const d = dateOf(v, false);
        if (d) return d;
      }
    }
  }
  return null;
}

// Garmin wraps lists in different envelopes per service; find the list of dated records.
export function records(payload) {
  if (payload == null) return [];
  if (Array.isArray(payload)) return payload.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
  if (typeof payload !== 'object') return [];
  for (const v of Object.values(payload)) {
    if (Array.isArray(v) && v.length && v[0] && typeof v[0] === 'object' && dateOf(v[0])) return v.filter((x) => x && typeof x === 'object');
  }
  if (Object.values(payload).some(Array.isArray) && !dateOf(payload, false)) return [];
  return dateOf(payload) ? [payload] : [];
}

const get = (o, path) => path.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
const first = (o, ...paths) => {
  for (const p of paths) {
    const v = get(o, p);
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0) return v;
  }
  return null;
};

function garminUtc(a) {
  if (typeof a.beginTimestamp === 'number') return Math.floor(a.beginTimestamp / 1000);
  const s = a.startTimeGMT || a.startTimeGmt;
  if (typeof s === 'string') {
    const ms = Date.parse(s.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? '' : 'Z'));
    if (Number.isFinite(ms)) return Math.floor(ms / 1000);
  }
  return null;
}

// Which fields on a raw activity might hold an effort rating. Names, and short values only for those.
export function effortHints(a) {
  if (!a || typeof a !== 'object') return null;
  const keys = Object.keys(a);
  const hit = keys.filter((k) => /rpe|feel|exert|effort|eval|rating|perceiv/i.test(k)).map((k) => [k, a[k]]).filter(([, v]) => v == null || ['number', 'string', 'boolean'].includes(typeof v));
  return { fields: keys.length, hits: hit.map(([k, v]) => `${k.slice(0, 40)}=${v == null ? 'null' : String(v).slice(0, 20)}`) };
}

// Garmin's perceived-effort rating as a whole number from 1 to 10, or null. Connect shows 1 to 10 and
// (as far as we can tell) stores it in tens, so anything above 10 is divided down.
export function effortOf(a) {
  const v = Number(a?.directWorkoutRpe ?? a?.workoutRpe ?? a?.rpe);
  if (!Number.isFinite(v) || v <= 0) return null;
  const n = Math.round(v > 10 ? v / 10 : v);
  return n >= 1 && n <= 10 ? n : null;
}

const garminId = (a) => `ga_${String(a.activityId).replace(/[^\w-]/g, '').slice(0, 40)}`;

// A problem that may pass by itself (throttling, a server error, a timeout), as opposed to a refusal.
export const passing = (e) => !e.status || e.status === 429 || e.status >= 500;

export function mapActivity(a) {
  if (!a || a.activityId == null) return null;
  const start = garminUtc(a);
  if (start == null) return null;
  const duration = first(a, 'duration', 'elapsedDuration', 'movingDuration') || 0;
  const elapsed = first(a, 'elapsedDuration', 'duration') || duration;
  const typeKey = typeof a.activityType === 'string' ? a.activityType : (a.activityType?.typeKey || a.activityTypeKey || a.sportType || 'other');
  const local = typeof a.startTimeLocal === 'string' ? a.startTimeLocal.slice(0, 10) : new Date(start * 1000).toISOString().slice(0, 10);
  const clamp = (v, max) => (v == null || v < 0 || v > max ? null : v);
  return {
    external_id: garminId(a),
    rec: {
      start_utc: start,
      end_utc: start + Math.max(1, Math.round(elapsed)),
      local_date: local,
      local_time: typeof a.startTimeLocal === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(a.startTimeLocal) ? a.startTimeLocal.slice(11, 16) : null,
      sport: normalizeSport(typeKey),
      sport_raw: String(typeKey).slice(0, 80),
      name: typeof a.activityName === 'string' ? a.activityName.slice(0, 120) : null,
      duration_s: clamp(duration, 7 * 86400),
      distance_m: clamp(first(a, 'distance'), 2_000_000),
      elevation_m: clamp(first(a, 'elevationGain'), 30_000),
      avg_hr: clamp(first(a, 'averageHR', 'avgHr'), 250),
      kcal: clamp(first(a, 'calories'), 50_000),
      effort: effortOf(a),
      device_id: a.deviceId != null && /^[\w-]{1,40}$/.test(String(a.deviceId)) ? String(a.deviceId) : null,
    },
  };
}

export function mapDaily(kind, payload) {
  const out = [];
  const push = (date, metric, v) => { if (date && v != null && Number.isFinite(v)) out.push({ date, metric, value: v }); };
  for (const r of records(payload)) {
    const date = dateOf(r);
    if (kind === 'daily') {
      push(date, 'resting_hr', first(r, 'heartRate.restingValue', 'restingHeartRate', 'currentDayRestingHeartRate'));
      push(date, 'steps', first(r, 'movement.steps.value', 'totalSteps'));
      push(date, 'active_kcal', first(r, 'activeKilocalories', 'wellnessActiveKilocalories', 'calories.active'));
      const st = first(r, 'stress.avgLevel', 'averageStressLevel');
      if (st != null && st > 0) push(date, 'stress', st);
    } else if (kind === 'sleep') {
      push(date, 'sleep_s', first(r, 'sleepTimeSeconds', 'dailySleepDTO.sleepTimeSeconds'));
    } else if (kind === 'hrv') {
      push(date, 'hrv_rmssd', first(r, 'lastNightAvg', 'hrvSummary.lastNightAvg'));
    } else if (kind === 'weight') {
      let w = first(r, 'latestWeight.weight', 'weight');
      if (w != null && w > 1000) w /= 1000;
      push(date, 'weight_kg', w != null ? Math.round(w * 10) / 10 : null);
    } else if (kind === 'vo2') {
      const sport = String(get(r, 'generic.sport') || 'running').toLowerCase();
      if (sport === 'running' || sport === 'generic') push(date, 'vo2max', first(r, 'generic.vo2MaxPreciseValue', 'generic.vo2MaxValue', 'vo2MaxValue'));
    }
  }
  return out;
}

const iso = (d) => d.toISOString().slice(0, 10);
export function chunks(fromDate, toDate, maxDays) {
  const out = [];
  let s = new Date(`${fromDate}T00:00:00Z`);
  const end = new Date(`${toDate}T00:00:00Z`);
  while (s <= end) {
    const e = new Date(Math.min(end.getTime(), s.getTime() + (maxDays - 1) * 86400_000));
    out.push([iso(s), iso(e)]);
    s = new Date(e.getTime() + 86400_000);
  }
  return out;
}

export function createGarminClient(cfg, log) {
  const tokens = new Map(); // userId -> { token, at }
  const base = new URL(cfg.garminBase);

  async function request(method, url, headers, body, attempts) {
    let lastErr;
    for (let i = 0; i < attempts; i++) {
      let res;
      try {
        res = await fetch(url, { method, headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', ...headers }, body, redirect: 'manual', signal: AbortSignal.timeout(60_000) });
      } catch (e) {
        lastErr = e;
        if (i < 3) { await sleep(3000 * (i + 1)); continue; }
        throw e;
      }
      if ([429, 502, 503, 504].includes(res.status) || (method === 'POST' && res.status === 500)) {
        const ra = Number(res.headers.get('retry-after'));
        await res.arrayBuffer().catch(() => {});
        lastErr = new Error(`Garmin HTTP ${res.status}`);
        lastErr.status = res.status;
        if (i < attempts - 1) await sleep(ra >= 1 && ra <= 300 ? ra * 1000 : Math.min(60, 5 * 2 ** i) * 1000);
        continue;
      }
      return res;
    }
    throw lastErr;
  }

  async function token(userId, apiKey, force = false) {
    const c = tokens.get(userId);
    if (!force && c && Date.now() - c.at < TOKEN_TTL_MS) return c.token;
    const res = await request('POST', new URL(TOKEN_PATH, base), { Authorization: `ApiKey ${apiKey}`, 'Content-Type': 'application/x-www-form-urlencoded' }, new Uint8Array(), 5);
    const text = await res.text();
    if ([400, 401, 403].includes(res.status)) throw new GarminAuthError('Garmin rejected the API key (it may be wrong or revoked).');
    if (!res.ok) throw new Error(`Garmin token request failed (HTTP ${res.status})`);
    const t = parseToken(text);
    if (!t) throw new Error('Garmin token response was not understood');
    tokens.set(userId, { token: t, at: Date.now() });
    return t;
  }

  async function apiGet(userId, apiKey, path, params = {}, { binary = false } = {}) {
    let url = new URL(path, base);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    let renewed = false;
    for (let hop = 0; hop < 5; hop++) {
      const t = await token(userId, apiKey);
      const res = await request('GET', url, { Authorization: `Bearer ${t}` }, undefined, 6);
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        const next = new URL(res.headers.get('location'), url);
        await res.arrayBuffer().catch(() => {});
        if (next.origin !== base.origin) {
          // A file may be served from another Garmin address. It is fetched there without credentials.
          if (!(binary && next.protocol === 'https:' && next.hostname.endsWith('.garmin.com'))) throw new Error('Garmin redirected to another host; refusing to forward credentials');
          const file = await request('GET', next, {}, undefined, 3);
          if (!file.ok) throw Object.assign(new Error(`Garmin file download failed (HTTP ${file.status})`), { status: file.status });
          return bounded(file);
        }
        url = next;
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        await res.arrayBuffer().catch(() => {});
        if (renewed) throw Object.assign(new GarminAuthError('Garmin refused access with a fresh token.'), { status: res.status });
        await token(userId, apiKey, true);
        renewed = true;
        continue;
      }
      if (res.status === 404 || res.status === 204) { await res.arrayBuffer().catch(() => {}); return null; }
      if (!res.ok) {
        await res.arrayBuffer().catch(() => {});
        const e = new Error(`Garmin HTTP ${res.status} for ${new URL(path, base).pathname}`);
        e.status = res.status;
        throw e;
      }
      if (binary) return bounded(res);
      const text = await res.text();
      if (text.length > 50 * 1024 * 1024) throw new Error('Garmin response too large');
      return text ? JSON.parse(text) : null;
    }
    throw new Error('Too many redirects from Garmin');
  }

  async function bounded(res) {
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > 60 * 1024 * 1024) throw Object.assign(new Error('Garmin file too large'), { status: 413 });
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function fetchRange(userId, apiKey, ds, s, e) {
    const [path, params] = ds.path(s, e);
    try {
      return [await apiGet(userId, apiKey, path, params)];
    } catch (err) {
      if (err.status === 500 && s !== e) {
        const [[a1, a2], [b1, b2]] = splitRange(s, e);
        await sleep(cfg.garminPauseMs);
        const left = await fetchRange(userId, apiKey, ds, a1, a2);
        await sleep(cfg.garminPauseMs);
        return left.concat(await fetchRange(userId, apiKey, ds, b1, b2));
      }
      if (err.status === 500) return [];
      throw err;
    }
  }

  return {
    forget(userId) { tokens.delete(userId); },

    // The original activity file (a ZIP holding a FIT), or null if Garmin has none.
    file(userId, apiKey, activityId) {
      return apiGet(userId, apiKey, `/download-service/files/activity/${encodeURIComponent(activityId)}`, {}, { binary: true });
    },

    async check(userId, apiKey) {
      tokens.delete(userId);
      await token(userId, apiKey, true);
      await apiGet(userId, apiKey, ACTIVITIES_PATH, { start: 0, limit: 1 });
    },

    // Downloads everything newer than `sinceDate` and returns normalised records, with `warnings` for daily
    // metrics Garmin would not give and `listed`, the ids of every activity the list showed. If it fails part
    // way, the error carries what was fetched before as `partial`.
    async pull(userId, apiKey, sinceDate, untilDate) {
      const activities = [];
      const daily = [];
      const warnings = [];
      const listed = new Set();
      let hints = null;
      try {
        const sinceUtc = Date.parse(`${sinceDate}T00:00:00Z`) / 1000 - 86400;
        let limit = 20;
        for (let start = 0; start < 20000;) {
          let page;
          try {
            page = await apiGet(userId, apiKey, ACTIVITIES_PATH, { start, limit });
          } catch (e) {
            if (e.status === 500 && limit > 1) { limit = Math.max(1, Math.floor(limit / 2)); continue; }
            throw e;
          }
          const list = Array.isArray(page) ? page : records(page);
          let older = false;
          if (!hints && list.length) hints = effortHints(list[0]);
          for (const a of list) {
            if (a?.activityId != null) listed.add(garminId(a));
            const m = mapActivity(a);
            if (!m) continue;
            if (m.rec.start_utc < sinceUtc) { older = true; continue; }
            activities.push(m);
          }
          if (older || list.length < limit) break;
          start += list.length;
          await sleep(cfg.garminPauseMs);
        }
        for (const ds of RANGES) {
          try {
            for (const [s, e] of chunks(sinceDate, untilDate, ds.maxDays)) {
              await sleep(cfg.garminPauseMs);
              for (const payload of await fetchRange(userId, apiKey, ds, s, e)) daily.push(...mapDaily(ds.name, payload));
            }
          } catch (e) {
            // A refusal of the key itself (no status: the token request) is never one metric's problem.
            if (ds.core || (e instanceof GarminAuthError && !e.status)) throw e;
            warnings.push({ text: `${ds.name}: ${e.message}`, passing: passing(e) });
          }
        }
      } catch (e) {
        e.partial = { activities, daily };
        throw e;
      }
      return { activities, daily, hints, warnings, listed };
    },
  };
}

function splitRange(s, e) {
  const a = Date.parse(`${s}T00:00:00Z`);
  const b = Date.parse(`${e}T00:00:00Z`);
  const mid = a + Math.floor((b - a) / 86400_000 / 2) * 86400_000;
  return [[s, iso(new Date(mid))], [iso(new Date(mid + 86400_000)), e]];
}

export function createGarminSync({ cfg, db, store, garmin, sealer, log, priorityFor }) {
  const running = new Set();
  const tried = new Map(); // userId -> when a sync last began, so a failing account is not retried every tick
  const wideAt = new Map(); // userId -> when a sync last looked WIDE_DAYS back
  const fetchFiles = createFileSync({ cfg, db, garmin, log });
  const q = {
    account: db.prepare('SELECT * FROM garmin_accounts WHERE user_id = ?'),
    due: db.prepare(`SELECT user_id FROM garmin_accounts WHERE status != 'auth_error' AND (last_sync_at IS NULL OR last_sync_at < ?)`),
    setStatus: db.prepare('UPDATE garmin_accounts SET status = ?, last_error = ?, last_sync_at = COALESCE(?, last_sync_at), last_full_sync_at = COALESCE(?, last_full_sync_at) WHERE user_id = ?'),
    log: db.prepare('INSERT INTO sync_log (user_id, source, at, ok, summary) VALUES (?,?,?,?,?)'),
  };

  // last_sync_at is where the next sync starts from, so it only moves forward when everything up to now
  // was fetched. A failed sync leaves it where it was, and the next one asks for the same days again.
  async function syncUser(userId, { full = false } = {}) {
    if (running.has(userId)) return { skipped: 'already running' };
    const acct = q.account.get(userId);
    if (!acct) return { skipped: 'not connected' };
    running.add(userId);
    tried.set(userId, now());
    // Still the connection this sync began with: not removed, nor removed and made again.
    const still = () => q.account.get(userId)?.key_enc === acct.key_enc;
    try {
      q.setStatus.run('syncing', null, null, null, userId);
      const apiKey = sealer.open(acct.key_enc, `garmin:${userId}`);
      const today = new Date();
      const until = iso(new Date(today.getTime() + 86400_000));
      const firstRun = !acct.last_full_sync_at;
      const whole = full || firstRun;
      const wide = !whole && Date.now() - (wideAt.get(userId) || 0) > 86400_000;
      const since = whole
        ? iso(new Date(today.getTime() - cfg.garminHistoryDays * 86400_000))
        : iso(new Date(Math.min(acct.last_sync_at * 1000 - 3 * 86400_000, wide ? today.getTime() - WIDE_DAYS * 86400_000 : Infinity)));
      const data = await garmin.pull(userId, apiKey, since, until);
      if (!still()) return { skipped: 'disconnected' };
      const counts = store.ingest(userId, 'garmin', priorityFor(userId), data);
      // A whole re-read lists every activity Garmin still has, so ones deleted in Garmin Connect are hidden here.
      const gone = whole ? store.hideGone(userId, 'garmin', data.listed, Date.parse(`${since}T00:00:00Z`) / 1000) : null;
      const t = now();
      // A metric skipped for a passing problem is asked for again next time; a refused one is not waited for.
      const advance = !data.warnings.some((w) => w.passing);
      const skipped = data.warnings.length ? `Some data was skipped: ${data.warnings.map((w) => w.text).join('; ')}`.slice(0, 300) : null;
      q.setStatus.run('ok', skipped, advance || firstRun ? t : null, whole && advance ? t : null, userId);
      if (advance) wideAt.set(userId, Date.now());
      let summary = `${data.activities.length} activities (${counts.created} new, ${counts.merged} matched Apple Health, ${counts.updated} updated), ${counts.daily} daily values since ${since}`;
      if (gone?.hidden) summary += `. ${gone.hidden} deleted in Garmin Connect, hidden here`;
      if (gone?.held) summary += `. ${gone.held} no longer listed by Garmin, left as they are because that is too many to be deletions`;
      if (skipped) summary += `. ${skipped}`;
      if (data.hints) summary += `. Effort fields on the newest activity (${data.hints.fields} fields): ${data.hints.hits.length ? data.hints.hits.join(', ') : 'none found'}`;
      // Routes and sets come after the numbers are saved, and a problem with them never fails the sync.
      try {
        const files = await fetchFiles(userId, apiKey, still);
        if (files) summary += `. ${files}`;
      } catch (e) { log.warn(`garmin files user=${userId} failed: ${e.message}`); }
      q.log.run(userId, 'garmin', t, 1, summary);
      log.info(`garmin sync user=${userId}: ${summary}`);
      return { ok: true, summary, counts };
    } catch (e) {
      const auth = e instanceof GarminAuthError;
      garmin.forget(userId);
      let msg = String(e.message).slice(0, 300);
      // The account or the person may be gone by now, so nothing here may throw.
      try {
        // What came before the problem is kept. The cursor stays, so the next sync asks for it again anyway.
        const part = e.partial;
        if (part && (part.activities.length || part.daily.length) && still()) {
          const c = store.ingest(userId, 'garmin', priorityFor(userId), part);
          msg = `${msg} (kept ${part.activities.length} activities and ${c.daily} daily values fetched before it)`.slice(0, 300);
        }
      } catch (x) { log.warn(`garmin sync user=${userId}: could not keep what was fetched: ${x.message}`); }
      try {
        q.setStatus.run(auth ? 'auth_error' : 'error', msg, null, null, userId);
        if (still()) q.log.run(userId, 'garmin', now(), 0, msg);
      } catch (x) { log.warn(`garmin sync user=${userId}: could not record the failure: ${x.message}`); }
      log.warn(`garmin sync user=${userId} failed: ${msg}`);
      return { ok: false, error: e.message };
    } finally {
      running.delete(userId);
    }
  }

  // Accounts a scheduled sync should run for: not synced lately, and not tried lately either.
  function dueNow() {
    const cutoff = now() - cfg.garminSyncHours * 3600;
    return q.due.all(cutoff).map((r) => r.user_id).filter((u) => (tried.get(u) || 0) < cutoff);
  }

  function startScheduler() {
    // A restart cuts off any sync in progress; without this the account would still say it is syncing.
    db.prepare("UPDATE garmin_accounts SET status = CASE WHEN last_sync_at IS NULL THEN 'new' ELSE 'ok' END WHERE status = 'syncing'").run();
    if (!cfg.garminSyncHours) return;
    const tick = async () => {
      for (const userId of dueNow()) {
        await syncUser(userId);
        await sleep(5000);
      }
    };
    const run = () => tick().catch((e) => log.warn(`garmin scheduled sync failed: ${e.message}`));
    setTimeout(run, 30_000 + Math.random() * 30_000).unref();
    setInterval(run, 15 * 60_000).unref();
  }

  return { syncUser, startScheduler, dueNow, isRunning: (u) => running.has(u) };
}
