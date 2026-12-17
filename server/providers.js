// Strava, Google Health (Fitbit and Pixel Watch), Oura, Polar and WHOOP, connected with OAuth 2.0.
// The admin enters one client id and secret per service (kept sealed, like the SMTP password); each person
// then signs in to their own account. Tokens are stored sealed and refreshed when they run out.
// Everything here uses node:https through fetch and node:crypto only.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { now } from './db.js';
import { normalizeSport } from './sports.js';
import { chunks, passing } from './garmin.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (d) => d.toISOString().slice(0, 10);
const num = (v) => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const clamp = (v, max) => (v == null || v < 0 || v > max ? null : v);
const pad = (n) => String(n).padStart(2, '0');
const secs = (s) => { const n = parseFloat(String(s ?? '').replace(/s$/, '')); return Number.isFinite(n) ? n : 0; };
const cleanId = (s) => String(s).replace(/[^\w-]/g, '').slice(0, 60);

export class ProviderAuthError extends Error {}

function localParts(utcSeconds, offsetSeconds) {
  const d = new Date((utcSeconds + offsetSeconds) * 1000);
  return { date: iso(d), time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` };
}

// ---- Strava -------------------------------------------------------------------------------------------

export function mapStrava(a) {
  if (!a || a.id == null) return null;
  const start = Date.parse(a.start_date) / 1000;
  if (!Number.isFinite(start)) return null;
  const elapsed = num(a.elapsed_time) || num(a.moving_time) || 0;
  const local = typeof a.start_date_local === 'string' ? a.start_date_local : null;
  const type = a.sport_type || a.type || 'other';
  return {
    external_id: `st_${cleanId(a.id)}`,
    rec: {
      start_utc: Math.round(start),
      end_utc: Math.round(start) + Math.max(1, Math.round(elapsed)),
      local_date: local ? local.slice(0, 10) : iso(new Date(start * 1000)),
      local_time: local && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(local) ? local.slice(11, 16) : null,
      sport: normalizeSport(type),
      sport_raw: String(type).slice(0, 80),
      name: typeof a.name === 'string' ? a.name.slice(0, 120) : null,
      duration_s: clamp(num(a.moving_time) || elapsed, 7 * 86400),
      distance_m: clamp(num(a.distance), 2_000_000),
      elevation_m: clamp(num(a.total_elevation_gain), 30_000),
      avg_hr: clamp(num(a.average_heartrate), 250),
      kcal: clamp(num(a.calories), 50_000),
    },
  };
}

async function pullStrava(call, since, until) {
  const activities = [];
  const after = Math.floor(Date.parse(`${since}T00:00:00Z`) / 1000);
  const before = Math.floor(Date.parse(`${until}T00:00:00Z`) / 1000);
  for (let page = 1; page <= 30; page++) {
    const list = await call(`https://www.strava.com/api/v3/athlete/activities?after=${after}&before=${before}&per_page=100&page=${page}`);
    if (!Array.isArray(list) || !list.length) break;
    for (const a of list) { const m = mapStrava(a); if (m) activities.push(m); }
    if (list.length < 100) break;
  }
  return { activities, daily: [] };
}

// ---- Oura ---------------------------------------------------------------------------------------------

export function mapOuraWorkout(w) {
  if (!w || w.id == null) return null;
  const start = Date.parse(w.start_datetime) / 1000;
  const end = Date.parse(w.end_datetime) / 1000;
  if (!Number.isFinite(start)) return null;
  const duration = Number.isFinite(end) && end > start ? Math.round(end - start) : null;
  return {
    external_id: `ou_${cleanId(w.id)}`,
    rec: {
      start_utc: Math.round(start),
      end_utc: Math.round(start) + Math.max(1, duration || 1),
      local_date: typeof w.start_datetime === 'string' ? w.start_datetime.slice(0, 10) : iso(new Date(start * 1000)),
      local_time: typeof w.start_datetime === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(w.start_datetime) ? w.start_datetime.slice(11, 16) : null,
      sport: normalizeSport(w.activity),
      sport_raw: String(w.activity || 'other').slice(0, 80),
      name: typeof w.label === 'string' ? w.label.slice(0, 120) : null,
      duration_s: clamp(duration, 7 * 86400),
      distance_m: clamp(num(w.distance), 2_000_000),
      elevation_m: null,
      avg_hr: null,
      kcal: clamp(num(w.calories), 50_000),
    },
  };
}

export function mapOuraDaily(kind, items) {
  const out = [];
  const push = (date, metric, value) => { if (date && value != null && Number.isFinite(value)) out.push({ date, metric, value }); };
  if (kind === 'sleep') {
    const total = new Map();
    for (const s of items) {
      if (!s?.day || s.type === 'deleted') continue;
      total.set(s.day, (total.get(s.day) || 0) + (num(s.total_sleep_duration) || 0));
      if (s.type === 'long_sleep') {
        push(s.day, 'hrv_rmssd', num(s.average_hrv));
        push(s.day, 'resting_hr', num(s.lowest_heart_rate));
      }
    }
    for (const [day, sec] of total) if (sec > 0) push(day, 'sleep_s', sec);
  } else if (kind === 'activity') {
    for (const a of items) { push(a?.day, 'steps', num(a?.steps)); push(a?.day, 'active_kcal', num(a?.active_calories)); }
  } else if (kind === 'vo2') {
    for (const v of items) push(v?.day, 'vo2max', num(v?.vo2_max));
  }
  return out;
}

async function ouraAll(call, path, since, until) {
  const out = [];
  let next = null;
  for (let i = 0; i < 40; i++) {
    const url = `https://api.ouraring.com/v2/usercollection/${path}?start_date=${since}&end_date=${until}${next ? `&next_token=${encodeURIComponent(next)}` : ''}`;
    const r = await call(url);
    if (Array.isArray(r?.data)) out.push(...r.data);
    next = r?.next_token || null;
    if (!next) break;
  }
  return out;
}

async function pullOura(call, since, until, warn) {
  const activities = [];
  const daily = [];
  const run = async (label, fn) => { try { await fn(); } catch (e) { if (e instanceof ProviderAuthError) throw e; warn(`${label}: ${e.message}`, e); } };
  await run('workouts', async () => { for (const w of await ouraAll(call, 'workout', since, until)) { const m = mapOuraWorkout(w); if (m) activities.push(m); } });
  await run('sleep', async () => { daily.push(...mapOuraDaily('sleep', await ouraAll(call, 'sleep', since, until))); });
  await run('steps', async () => { daily.push(...mapOuraDaily('activity', await ouraAll(call, 'daily_activity', since, until))); });
  await run('vo2', async () => { daily.push(...mapOuraDaily('vo2', await ouraAll(call, 'vO2_max', since, until))); });
  return { activities, daily };
}

// ---- Google Health ------------------------------------------------------------------------------------

const camel = (t) => t.replace(/-(\w)/g, (_, c) => c.toUpperCase());
const gDate = (d) => (d && d.year ? `${d.year}-${pad(d.month)}-${pad(d.day)}` : null);

export function mapGoogleExercise(dp) {
  const e = dp?.exercise;
  const iv = e?.interval;
  if (!iv) return null;
  const start = Date.parse(iv.startTime) / 1000;
  const end = Date.parse(iv.endTime) / 1000;
  if (!Number.isFinite(start)) return null;
  const off = secs(iv.startUtcOffset);
  const local = localParts(start, off);
  const m = e.metricsSummary || {};
  const id = String(dp.name || dp.dataPointName || '').split('/').pop() || `t${Math.round(start)}`;
  const type = e.exerciseType || 'other';
  const duration = secs(e.activeDuration) || (Number.isFinite(end) ? end - start : 0);
  const mm = (v) => (num(v) == null ? null : num(v) / 1000);
  return {
    external_id: `gh_${cleanId(id)}`,
    rec: {
      start_utc: Math.round(start),
      end_utc: Number.isFinite(end) && end > start ? Math.round(end) : Math.round(start) + Math.max(1, Math.round(duration)),
      local_date: local.date,
      local_time: local.time,
      sport: normalizeSport(type),
      sport_raw: String(type).slice(0, 80),
      name: typeof e.displayName === 'string' ? e.displayName.slice(0, 120) : null,
      duration_s: clamp(duration || null, 7 * 86400),
      distance_m: clamp(mm(m.distanceMillimeters), 2_000_000),
      elevation_m: clamp(mm(m.elevationGainMillimeters), 30_000),
      avg_hr: clamp(num(m.averageHeartRateBeatsPerMinute), 250),
      kcal: clamp(num(m.caloriesKcal), 50_000),
    },
  };
}

export function mapGoogleDaily(kind, dps) {
  const out = [];
  const push = (date, metric, value) => { if (date && value != null && Number.isFinite(value)) out.push({ date, metric, value }); };
  const sampleDay = (s) => {
    const t = s?.physicalTime ? Date.parse(s.physicalTime) / 1000 : NaN;
    return Number.isFinite(t) ? localParts(t, secs(s.utcOffset)).date : gDate(s?.civilTime?.date);
  };
  if (kind === 'steps') {
    for (const r of dps) push(gDate(r.civilStartTime?.date), 'steps', num(r.steps?.countSum));
  } else if (kind === 'sleep') {
    const total = new Map();
    for (const dp of dps) {
      const s = dp?.sleep;
      if (!s?.interval || s.metadata?.nap) continue;
      const end = Date.parse(s.interval.endTime) / 1000;
      if (!Number.isFinite(end)) continue;
      const day = localParts(end, secs(s.interval.endUtcOffset)).date;
      const minutes = num(s.summary?.minutesAsleep);
      if (minutes != null) total.set(day, (total.get(day) || 0) + minutes * 60);
    }
    for (const [day, sec] of total) push(day, 'sleep_s', sec);
  } else if (kind === 'resting') {
    for (const dp of dps) push(gDate(dp.dailyRestingHeartRate?.date), 'resting_hr', num(dp.dailyRestingHeartRate?.beatsPerMinute));
  } else if (kind === 'hrv') {
    for (const dp of dps) push(gDate(dp.dailyHeartRateVariability?.date), 'hrv_rmssd', num(dp.dailyHeartRateVariability?.averageHeartRateVariabilityMilliseconds));
  } else if (kind === 'weight') {
    for (const dp of dps) { const g = num(dp.weight?.weightGrams); push(sampleDay(dp.weight?.sampleTime), 'weight_kg', g == null ? null : Math.round(g / 100) / 10); }
  } else if (kind === 'vo2') {
    for (const dp of dps) push(sampleDay(dp.vo2Max?.sampleTime), 'vo2max', num(dp.vo2Max?.vo2Max));
  }
  return out;
}

async function pullGoogle(call, since, until, warn) {
  const base = 'https://health.googleapis.com/v4/users/me/dataTypes';
  const sinceT = `${since}T00:00:00`;
  // Lists newest data first or last depending on the type, so a filter is asked for and, if Google
  // does not accept it, the first pages are read and cut by date here.
  const list = async (type, field) => {
    const key = camel(type);
    const size = type === 'exercise' || type === 'sleep' ? 25 : 1000;
    const pull = async (filter) => {
      const out = [];
      let token = '';
      for (let i = 0; i < 40; i++) {
        const q = `page_size=${size}${filter ? `&filter=${encodeURIComponent(filter)}` : ''}${token ? `&page_token=${encodeURIComponent(token)}` : ''}`;
        const r = await call(`${base}/${type}/dataPoints?${q}`);
        out.push(...(r?.dataPoints || []));
        token = r?.nextPageToken || '';
        if (!token) break;
      }
      return out;
    };
    try { return await pull(`${key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}.${field} >= "${sinceT}"`); } catch (e) {
      if (e instanceof ProviderAuthError || e.status !== 400) throw e;
      return pull(null);
    }
  };
  const activities = [];
  const daily = [];
  const run = async (label, fn) => { try { await fn(); } catch (e) { if (e instanceof ProviderAuthError) throw e; warn(`${label}: ${e.message}`, e); } };
  await run('exercise', async () => { for (const dp of await list('exercise', 'interval.civil_start_time')) { const m = mapGoogleExercise(dp); if (m && m.rec.local_date >= since) activities.push(m); } });
  await run('steps', async () => {
    for (const [from, to] of chunks(since, until, 90)) {
      const d = (s) => { const [y, m, dd] = s.split('-').map(Number); return { date: { year: y, month: m, day: dd }, time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 } }; };
      const r = await call(`${base}/steps/dataPoints:dailyRollUp`, { method: 'POST', body: { range: { start: d(from), end: d(to) }, windowSizeDays: 1, dataSourceFamily: 'users/me/dataSourceFamilies/all-sources' } });
      daily.push(...mapGoogleDaily('steps', r?.rollupDataPoints || []));
    }
  });
  await run('sleep', async () => { daily.push(...mapGoogleDaily('sleep', await list('sleep', 'interval.civil_end_time'))); });
  await run('resting heart rate', async () => { daily.push(...mapGoogleDaily('resting', (await list('daily-resting-heart-rate', 'date')).filter((d) => (gDate(d.dailyRestingHeartRate?.date) || '') >= since))); });
  await run('HRV', async () => { daily.push(...mapGoogleDaily('hrv', (await list('daily-heart-rate-variability', 'date')).filter((d) => (gDate(d.dailyHeartRateVariability?.date) || '') >= since))); });
  await run('weight', async () => { daily.push(...mapGoogleDaily('weight', await list('weight', 'sample_time.physical_time')).filter((d) => d.date >= since)); });
  await run('VO2 max', async () => { daily.push(...mapGoogleDaily('vo2', await list('vo2-max', 'sample_time.physical_time')).filter((d) => d.date >= since)); });
  return { activities, daily };
}

// ---- Polar --------------------------------------------------------------------------------------------

const isoSeconds = (d) => {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?)?$/.exec(String(d || ''));
  return m ? (Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3] || 0) * 60 + Number(m[4] || 0)) : null;
};

export function mapPolarExercise(e) {
  if (!e || e.id == null || typeof e.start_time !== 'string') return null;
  const off = Number(e.start_time_utc_offset) || 0; // minutes east of UTC
  const start = Date.parse(`${e.start_time.slice(0, 19)}Z`) / 1000 - off * 60;
  if (!Number.isFinite(start)) return null;
  const duration = isoSeconds(e.duration);
  const type = e.detailed_sport_info || e.sport || 'other';
  return {
    external_id: `po_${cleanId(e.id)}`,
    rec: {
      start_utc: Math.round(start),
      end_utc: Math.round(start) + Math.max(1, Math.round(duration || 1)),
      local_date: e.start_time.slice(0, 10),
      local_time: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(e.start_time) ? e.start_time.slice(11, 16) : null,
      sport: normalizeSport(type),
      sport_raw: String(type).slice(0, 80),
      name: null,
      duration_s: clamp(duration, 7 * 86400),
      distance_m: clamp(num(e.distance), 2_000_000),
      elevation_m: null,
      avg_hr: clamp(num(e.heart_rate?.average), 250),
      kcal: clamp(num(e.calories), 50_000),
    },
  };
}

async function pullPolar(call, since) {
  const list = await call('https://www.polaraccesslink.com/v3/exercises');
  const activities = [];
  for (const e of Array.isArray(list) ? list : []) { const m = mapPolarExercise(e); if (m && m.rec.local_date >= since) activities.push(m); }
  return { activities, daily: [] };
}

// Polar needs the person registered with the app once, right after they sign in.
async function registerPolar({ fetchImpl, token, userId }) {
  const res = await fetchImpl('https://www.polaraccesslink.com/v3/users', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ 'member-id': `voyageur-${userId}` }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok && res.status !== 409) throw new Error(`Polar would not register this account (HTTP ${res.status})`);
}

// ---- WHOOP --------------------------------------------------------------------------------------------

const WHOOP_API = 'https://api.prod.whoop.com/developer/v2';
const offsetSeconds = (tz) => {
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(String(tz || ''));
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3]) * 60) : 0; // "Z" and anything odd count as UTC
};

export function mapWhoopWorkout(w) {
  if (!w || w.id == null) return null;
  const start = Date.parse(w.start) / 1000;
  const end = Date.parse(w.end) / 1000;
  if (!Number.isFinite(start)) return null;
  const local = localParts(start, offsetSeconds(w.timezone_offset));
  const duration = Number.isFinite(end) && end > start ? Math.round(end - start) : null;
  const sc = w.score_state === 'SCORED' && w.score ? w.score : {}; // numbers exist only once WHOOP has scored the workout
  const kj = num(sc.kilojoule);
  const type = w.sport_name || 'other';
  return {
    external_id: `wh_${cleanId(w.id)}`,
    rec: {
      start_utc: Math.round(start),
      end_utc: Math.round(start) + Math.max(1, duration || 1),
      local_date: local.date,
      local_time: local.time,
      sport: normalizeSport(type),
      sport_raw: String(type).slice(0, 80),
      name: null,
      duration_s: clamp(duration, 7 * 86400),
      distance_m: clamp(num(sc.distance_meter), 2_000_000),
      elevation_m: clamp(num(sc.altitude_gain_meter), 30_000),
      avg_hr: clamp(num(sc.average_heart_rate), 250),
      kcal: clamp(kj == null ? null : Math.round(kj / 4.184), 50_000),
    },
  };
}

// The day a night belongs to is the day you woke up, in the time zone you were in.
const whoopWakeDay = (s) => {
  const end = Date.parse(s?.end) / 1000;
  return Number.isFinite(end) ? localParts(end, offsetSeconds(s.timezone_offset)).date : null;
};

// `sleepDays` maps a sleep id to the day it ended, so a recovery lands on the day of its night.
export function mapWhoopDaily(kind, items, sleepDays = new Map()) {
  const out = [];
  const push = (date, metric, value) => { if (date && value != null && Number.isFinite(value)) out.push({ date, metric, value }); };
  if (kind === 'sleep') {
    const total = new Map();
    for (const s of items) {
      if (!s || s.nap || s.score_state !== 'SCORED' || !s.score?.stage_summary) continue;
      const st = s.score.stage_summary;
      const ms = (num(st.total_light_sleep_time_milli) || 0) + (num(st.total_slow_wave_sleep_time_milli) || 0) + (num(st.total_rem_sleep_time_milli) || 0);
      const day = whoopWakeDay(s);
      if (day && ms > 0) total.set(day, (total.get(day) || 0) + ms / 1000);
    }
    for (const [day, sec] of total) push(day, 'sleep_s', Math.round(sec));
  } else if (kind === 'recovery') {
    for (const r of items) {
      if (!r || r.score_state !== 'SCORED' || !r.score) continue;
      const day = sleepDays.get(String(r.sleep_id)) || (typeof r.created_at === 'string' ? r.created_at.slice(0, 10) : null);
      push(day, 'resting_hr', num(r.score.resting_heart_rate));
      push(day, 'hrv_rmssd', num(r.score.hrv_rmssd_milli));
    }
  }
  return out;
}

async function whoopAll(call, path, since, until) {
  const out = [];
  let next = null;
  for (let i = 0; i < 80; i++) {
    const url = `${WHOOP_API}/${path}?limit=25&start=${encodeURIComponent(`${since}T00:00:00.000Z`)}&end=${encodeURIComponent(`${until}T00:00:00.000Z`)}${next ? `&nextToken=${encodeURIComponent(next)}` : ''}`;
    const r = await call(url);
    if (Array.isArray(r?.records)) out.push(...r.records);
    next = r?.next_token || null;
    if (!next || !r?.records?.length) break;
  }
  return out;
}

async function pullWhoop(call, since, until, warn) {
  const activities = [];
  const daily = [];
  const run = async (label, fn) => { try { await fn(); } catch (e) { if (e instanceof ProviderAuthError) throw e; warn(`${label}: ${e.message}`, e); } };
  const sleepDays = new Map();
  await run('sleep', async () => {
    const sleeps = await whoopAll(call, 'activity/sleep', since, until);
    for (const s of sleeps) { const d = whoopWakeDay(s); if (d && s.id != null) sleepDays.set(String(s.id), d); }
    daily.push(...mapWhoopDaily('sleep', sleeps));
  });
  await run('recovery', async () => { daily.push(...mapWhoopDaily('recovery', await whoopAll(call, 'recovery', since, until), sleepDays)); });
  await run('workouts', async () => { for (const w of await whoopAll(call, 'activity/workout', since, until)) { const m = mapWhoopWorkout(w); if (m) activities.push(m); } });
  return { activities, daily };
}

// WHOOP signs each webhook: base64 HMAC-SHA256 of the timestamp header followed by the raw body, keyed with the app's client secret.
export function verifyWhoopWebhook(secret, headers, raw) {
  const ts = String(headers['x-whoop-signature-timestamp'] || '');
  const sig = String(headers['x-whoop-signature'] || '');
  if (!secret || !ts || !sig) return false;
  const want = Buffer.from(createHmac('sha256', secret).update(ts + raw).digest('base64'));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

// ---- Withings -----------------------------------------------------------------------------------------

// Withings wraps every answer as { status, body }; status 0 is success. A measure is value x 10^unit.
const WITHINGS_TYPES = { 1: ['weight_kg', 1], 123: ['vo2max', 1] };
const dayIn = (seconds, zone) => {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: zone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(seconds * 1000)); } catch { return iso(new Date(seconds * 1000)); }
};

export function mapWithingsMeasures(body) {
  const latest = new Map(); // metric+date -> { at, value }: several readings in a day keep the last one
  for (const g of Array.isArray(body?.measuregrps) ? body.measuregrps : []) {
    if (!g || (g.category != null && g.category !== 1) || !Number.isFinite(Number(g.date))) continue; // category 2 is a goal, not a reading
    const date = dayIn(Number(g.date), body.timezone);
    for (const m of Array.isArray(g.measures) ? g.measures : []) {
      const def = WITHINGS_TYPES[m?.type];
      const v = Number(m?.value) * 10 ** Number(m?.unit);
      if (!def || !Number.isFinite(v)) continue;
      const key = `${def[0]}|${date}`;
      const value = Math.round(v * 10) / 10;
      if (!latest.has(key) || latest.get(key).at < Number(g.date)) latest.set(key, { at: Number(g.date), date, metric: def[0], value });
    }
  }
  return [...latest.values()].map(({ date, metric, value }) => ({ date, metric, value }));
}

async function pullWithings(call, since, until) {
  const daily = [];
  const start = Math.floor(Date.parse(`${since}T00:00:00Z`) / 1000);
  const end = Math.floor(Date.parse(`${until}T00:00:00Z`) / 1000);
  let offset = 0;
  for (let page = 0; page < 20; page++) {
    const r = await call('https://wbsapi.withings.net/measure', { form: { action: 'getmeas', startdate: start, enddate: end, meastypes: Object.keys(WITHINGS_TYPES).join(','), ...(offset ? { offset } : {}) } });
    if (r?.status !== 0) throw (r?.status === 401 || r?.status === 100 ? new ProviderAuthError('Withings refused the sign-in. Connect it again.') : new Error(`Withings answered status ${r?.status}`));
    daily.push(...mapWithingsMeasures(r.body));
    if (!r.body?.more || !r.body?.offset) break;
    offset = r.body.offset;
  }
  return { activities: [], daily };
}

// ---- Webhooks the server registers itself (Oura, Polar) ------------------------------------------------

// Oura: signed with the app secret (uppercase hex HMAC-SHA256 of the timestamp followed by the raw body); a new
// subscription is first checked with a GET that must echo a challenge when the token matches.
const ouraToken = (cred) => createHmac('sha256', cred.clientSecret).update('voyageur-oura-webhook').digest('hex').slice(0, 32);
const safeEq = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
export function verifyOuraWebhook(secret, headers, raw) {
  const ts = String(headers['x-oura-timestamp'] || '');
  const sig = String(headers['x-oura-signature'] || '');
  if (!secret || !ts || !sig) return false;
  return safeEq(createHmac('sha256', secret).update(ts + raw).digest('hex').toUpperCase(), sig.toUpperCase());
}
const OURA_HOOKS = 'https://api.ouraring.com/v2/webhook/subscription';
const OURA_HOOK_TYPES = ['sleep', 'daily_activity', 'workout'];

async function setupOuraWebhooks({ fetchImpl, cred, url }) {
  const headers = { 'x-client-id': cred.clientId, 'x-client-secret': cred.clientSecret, 'Content-Type': 'application/json', Accept: 'application/json' };
  const go = async (u, init = {}) => {
    const res = await fetchImpl(u, { ...init, headers, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Oura answered HTTP ${res.status} for its webhooks`);
    const text = await res.text();
    return text ? JSON.parse(text) : {};
  };
  const listed = await go(OURA_HOOKS);
  const subs = Array.isArray(listed) ? listed : listed.data || [];
  for (const type of OURA_HOOK_TYPES) {
    const mine = subs.find((x) => x.callback_url === url && x.data_type === type && x.event_type === 'create');
    if (!mine) await go(OURA_HOOKS, { method: 'POST', body: JSON.stringify({ callback_url: url, verification_token: ouraToken(cred), event_type: 'create', data_type: type }) });
    else if (Date.parse(mine.expiration_time) - Date.now() < 7 * 86400_000) await go(`${OURA_HOOKS}/renew/${encodeURIComponent(mine.id)}`, { method: 'PUT' }); // subscriptions run out
  }
}

// Polar: one webhook per app. Polar returns its signing key once, so it is kept sealed. Each delivery carries a hex
// HMAC-SHA256 of the body. The PING Polar sends while creating the webhook arrives before the key is known, so it is only answered.
export function verifyPolarWebhook(secret, headers, raw) {
  const sig = String(headers['polar-webhook-signature'] || '');
  return !!secret && !!sig && safeEq(createHmac('sha256', secret).update(raw).digest('hex'), sig.toLowerCase());
}

async function setupPolarWebhook({ fetchImpl, cred, url, loadSecret, saveSecret }) {
  if (loadSecret()) return;
  const res = await fetchImpl('https://www.polaraccesslink.com/v3/webhooks', {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${cred.clientId}:${cred.clientSecret}`).toString('base64')}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ events: ['EXERCISE'], url }),
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 409) throw new Error('Polar already has a webhook for this app (it allows one). Delete it at admin.polaraccesslink.com and Voyageur will add its own.');
  if (!res.ok) throw new Error(`Polar would not create the webhook (HTTP ${res.status})`);
  const body = await res.json().catch(() => ({}));
  const key = body?.data?.signature_secret_key || body?.signature_secret_key;
  if (!key) throw new Error('Polar did not return a signing key for the webhook');
  saveSecret(String(key));
}

// ---- The services -------------------------------------------------------------------------------------

export const PROVIDERS = {
  strava: {
    label: 'Strava',
    authorize: 'https://www.strava.com/oauth/authorize',
    token: 'https://www.strava.com/oauth/token',
    scope: 'read,activity:read_all',
    authExtra: { approval_prompt: 'auto' },
    scopeSep: ',',
    setup: 'https://www.strava.com/settings/api',
    help: 'You make your own Strava app, which needs a paid Strava subscription. In Strava, open Settings → My API Application and create an app. Set Authorization Callback Domain to the address you open Voyageur at (for example voyageur.example.com). Paste its client ID and secret here, then connect. Anything you sync from COROS, Suunto, Polar, Wahoo or Zwift to Strava comes through here too.',
    pull: pullStrava,
  },
  google_health: {
    label: 'Google Health (Fitbit)',
    shared: true,
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: [
      'https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly',
      'https://www.googleapis.com/auth/googlehealth.sleep.readonly',
      'https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly',
    ].join(' '),
    authExtra: { access_type: 'offline', prompt: 'consent' },
    scopeSep: ' ',
    setup: 'https://developers.google.com/health/setup',
    help: 'In Google Cloud Console create a project, enable the Google Health API and make an OAuth client of type Web application. Add the redirect address shown below. Then publish the app (it can stay unverified, up to 100 users): in Testing mode Google ends the sign-in every 7 days. Fitbit accounts must be moved to a Google account first.',
    pull: pullGoogle,
  },
  polar: {
    label: 'Polar',
    authorize: 'https://flow.polar.com/oauth2/authorization',
    token: 'https://polarremote.com/v2/oauth2/token',
    scope: 'accesslink.read_all',
    authExtra: {},
    tokenAuth: 'basic',
    setup: 'https://admin.polaraccesslink.com',
    help: 'You make your own client. At admin.polaraccesslink.com sign in with your Polar Flow account, create a client, enable exercise data, and add the redirect address shown below as the authorization redirect URL. Polar only keeps about the last 30 days of workouts available, so history before you connect cannot be fetched. It reads workouts only.',
    afterAuth: registerPolar,
    webhook: {
      ack: (headers) => String(headers['polar-webhook-event'] || '').toUpperCase() === 'PING',
      verify: (cred, headers, raw, ctx) => verifyPolarWebhook(ctx.stored, headers, raw),
      setup: setupPolarWebhook,
    },
    pull: pullPolar,
  },
  oura: {
    label: 'Oura',
    authorize: 'https://cloud.ouraring.com/oauth/authorize',
    token: 'https://api.ouraring.com/oauth/token',
    scope: 'email personal daily heartrate workout session',
    authExtra: {},
    scopeSep: ' ',
    setup: 'https://cloud.ouraring.com/oauth/applications',
    help: 'You make your own app. At cloud.ouraring.com/oauth/applications create an application and add the redirect address shown below. You need an Oura account; a Gen3 or Ring 4 also needs an active Oura membership to have any data.',
    webhook: {
      verify: (cred, headers, raw) => verifyOuraWebhook(cred.clientSecret, headers, raw),
      handshake: (cred, query) => (query.get('verification_token') && safeEq(query.get('verification_token'), ouraToken(cred)) ? { challenge: query.get('challenge') } : null),
      setup: setupOuraWebhooks,
    },
    pull: pullOura,
  },
  whoop: {
    label: 'WHOOP',
    authorize: 'https://api.prod.whoop.com/oauth/oauth2/auth',
    token: 'https://api.prod.whoop.com/oauth/oauth2/token',
    scope: 'offline read:workout read:sleep read:recovery read:cycles read:profile',
    authExtra: {},
    scopeSep: ' ',
    stateLength: 8, // WHOOP asks for an eight-character state
    setup: 'https://developer.whoop.com',
    help: 'You make your own app. At developer.whoop.com sign in with your WHOOP account, create an app, request the workout, sleep, recovery, cycles and profile read scopes plus offline access, and add the redirect address shown below. A WHOOP membership is needed. WHOOP only tells Voyageur that new data exists when you also paste the webhook address shown below into the app\'s Webhook URL box (model version v2); without it Voyageur still checks every few hours.',
    webhook: { manual: true, verify: (cred, headers, raw) => verifyWhoopWebhook(cred.clientSecret, headers, raw) },
    pull: pullWhoop,
  },
  withings: {
    label: 'Withings',
    authorize: 'https://account.withings.com/oauth2_user/authorize2',
    token: 'https://wbsapi.withings.net/v2/oauth2',
    scope: 'user.metrics',
    authExtra: {},
    scopeSep: ',',
    tokenExtra: { action: 'requesttoken' },
    unwrap: true, // answers come as { status, body }
    setup: 'https://developer.withings.com/dashboard/',
    help: 'You make your own app. At developer.withings.com/dashboard create an app (the Public API needs no contract), add the redirect address shown below, and paste its client ID and secret here. Withings gives the sign-in code only 30 seconds, so connect straight after. Voyageur reads your weight and VO2 max (body and scale measurements) and nothing else. Withings does not sign its notifications, so there is no webhook: it syncs every few hours.',
    pull: pullWithings,
  },
};

export const PROVIDER_KEYS = Object.keys(PROVIDERS);

export function createProviders({ cfg, db, store, sealer, log, priorityFor, fetchImpl = fetch }) {
  const running = new Set();
  const tried = new Map(); // `${userId}:${provider}` -> when a sync last began, so a failing one is not retried every tick
  const states = new Map(); // sign-in attempts in progress: state -> { userId, provider, until }
  const q = {
    account: db.prepare('SELECT * FROM provider_accounts WHERE user_id = ? AND provider = ?'),
    accounts: db.prepare('SELECT provider, status, last_error, last_sync_at, last_full_sync_at FROM provider_accounts WHERE user_id = ?'),
    upsert: db.prepare(`INSERT INTO provider_accounts (user_id, provider, tokens_enc, status, created_at) VALUES (?,?,?,'new',?)
      ON CONFLICT(user_id, provider) DO UPDATE SET tokens_enc = excluded.tokens_enc, status = 'new', last_error = NULL`),
    tokens: db.prepare('UPDATE provider_accounts SET tokens_enc = ? WHERE user_id = ? AND provider = ?'),
    status: db.prepare('UPDATE provider_accounts SET status = ?, last_error = ?, last_sync_at = COALESCE(?, last_sync_at), last_full_sync_at = COALESCE(?, last_full_sync_at) WHERE user_id = ? AND provider = ?'),
    remove: db.prepare('DELETE FROM provider_accounts WHERE user_id = ? AND provider = ?'),
    due: db.prepare(`SELECT user_id, provider FROM provider_accounts WHERE status != 'auth_error' AND (last_sync_at IS NULL OR last_sync_at < ?)`),
    log: db.prepare('INSERT INTO sync_log (user_id, source, at, ok, summary) VALUES (?,?,?,?,?)'),
    metaGet: db.prepare('SELECT v FROM meta WHERE k = ?'),
    metaSet: db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v'),
    metaDel: db.prepare('DELETE FROM meta WHERE k = ?'),
    appGet: db.prepare('SELECT creds_enc FROM provider_apps WHERE user_id = ? AND provider = ?'),
    appSet: db.prepare(`INSERT INTO provider_apps (user_id, provider, creds_enc, created_at) VALUES (?,?,?,?)
      ON CONFLICT(user_id, provider) DO UPDATE SET creds_enc = excluded.creds_enc`),
    appDel: db.prepare('DELETE FROM provider_apps WHERE user_id = ? AND provider = ?'),
  };

  const redirectUri = (p) => `${cfg.appUrl}/api/oauth/${p}/callback`;
  const webhookUri = (p, userId) => `${cfg.appUrl}/api/webhooks/${p}/${userId}`;

  // The admin can switch a service off for everyone: nobody can connect it and nothing syncs, but sign-ins and data stay.
  const isEnabled = (p) => !q.metaGet.get(`provider_off:${p}`);
  function setEnabled(p, on) {
    known(p);
    if (on) q.metaDel.run(`provider_off:${p}`); else q.metaSet.run(`provider_off:${p}`, '1');
    return isEnabled(p);
  }
  const known = (p) => { if (!PROVIDERS[p]) { const e = new Error('Unknown service'); e.status = 404; throw e; } return PROVIDERS[p]; };

  // Google Health uses one app for the whole server (an admin adds it). Every other service uses
  // the app each person registers themselves, kept sealed for that person only: nobody else can
  // read, replace or remove it, and one person's app never affects anyone else's.
  const isShared = (p) => !!PROVIDERS[p].shared;
  function appCredentials(p, userId) {
    try {
      if (isShared(p)) {
        const row = q.metaGet.get(`oauth:${p}`);
        return row ? JSON.parse(sealer.open(row.v, `oauth:${p}`)) : null;
      }
      const row = userId ? q.appGet.get(userId, p) : null;
      return row ? JSON.parse(sealer.open(row.creds_enc, `oauthapp:${p}:${userId}`)) : null;
    } catch { return null; }
  }
  function setApp(p, clientId, clientSecret, userId = null) {
    known(p);
    const clearing = !clientId && !clientSecret;
    if (isShared(p)) {
      if (clearing) { q.metaDel.run(`oauth:${p}`); return false; }
      q.metaSet.run(`oauth:${p}`, sealer.seal(JSON.stringify({ clientId, clientSecret }), `oauth:${p}`));
      return true;
    }
    if (!userId) throw Object.assign(new Error(`${PROVIDERS[p].label} uses each person's own app`), { status: 400 });
    if (clearing) { q.appDel.run(userId, p); q.remove.run(userId, p); return false; } // its sign-in belonged to that app
    q.appSet.run(userId, p, sealer.seal(JSON.stringify({ clientId, clientSecret }), `oauthapp:${p}:${userId}`), now());
    return true;
  }

  async function tokenRequest(p, params, userId) {
    const cred = appCredentials(p, userId);
    if (!cred) throw new Error(`${PROVIDERS[p].label} is not set up yet`);
    const basic = PROVIDERS[p].tokenAuth === 'basic';
    const res = await fetchImpl(PROVIDERS[p].token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', ...(basic ? { Authorization: `Basic ${Buffer.from(`${cred.clientId}:${cred.clientSecret}`).toString('base64')}` } : {}) },
      body: new URLSearchParams({ ...(PROVIDERS[p].tokenExtra || {}), ...(basic ? params : { client_id: cred.clientId, client_secret: cred.clientSecret, ...params }) }).toString(),
      signal: AbortSignal.timeout(20_000),
    });
    let body = await res.json().catch(() => ({}));
    if (PROVIDERS[p].unwrap) {
      if (body.status !== 0) throw new ProviderAuthError(`${PROVIDERS[p].label} refused the sign-in (status ${body.status ?? res.status})`);
      body = body.body || {};
    }
    if (!res.ok || !body.access_token) {
      const msg = String(body.error_description || body.error || body.message || `HTTP ${res.status}`).slice(0, 200);
      if (res.status === 400 || res.status === 401 || /invalid_grant|invalid_client/.test(msg)) throw new ProviderAuthError(msg);
      throw new Error(msg);
    }
    return body;
  }
  const toTokens = (body, old = {}) => ({
    access_token: body.access_token,
    refresh_token: body.refresh_token || old.refresh_token || null,
    expires_at: body.expires_at ? Number(body.expires_at) : now() + (Number(body.expires_in) || 3600),
  });

  function startAuth(userId, p) {
    const def = known(p);
    if (!isEnabled(p)) throw Object.assign(new Error(`${def.label} is switched off on this server.`), { status: 400 });
    const cred = appCredentials(p, userId);
    if (!cred) throw Object.assign(new Error(isShared(p) ? `${def.label} is not set up on this server yet. An admin adds it in Connections.` : `Add your own ${def.label} app first.`), { status: 400 });
    for (const [k, v] of states) if (v.until < Date.now()) states.delete(k);
    const state = randomBytes(def.stateLength ? Math.ceil(def.stateLength * 3 / 4) : 24).toString('base64url').slice(0, def.stateLength || 64);
    states.set(state, { userId, provider: p, until: Date.now() + 10 * 60_000 });
    const url = new URL(def.authorize);
    const params = { client_id: cred.clientId, redirect_uri: redirectUri(p), response_type: 'code', scope: def.scope, state, ...def.authExtra };
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return url.toString();
  }

  async function finishAuth(userId, p, state, code) {
    known(p);
    const st = states.get(state);
    states.delete(state);
    if (!st || st.userId !== userId || st.provider !== p || st.until < Date.now()) throw Object.assign(new Error('That sign-in expired. Try connecting again.'), { status: 400 });
    if (typeof code !== 'string' || !code || code.length > 2000) throw Object.assign(new Error('No sign-in code came back.'), { status: 400 });
    const body = await tokenRequest(p, { grant_type: 'authorization_code', code, redirect_uri: redirectUri(p) }, userId);
    const tokens = toTokens(body);
    if (PROVIDERS[p].afterAuth) await PROVIDERS[p].afterAuth({ fetchImpl, token: tokens.access_token, userId });
    q.upsert.run(userId, p, sealer.seal(JSON.stringify(tokens), `oauth:${p}:${userId}`), now());
    syncUser(userId, p, { full: true }).catch((e) => log.warn(`${p} first sync user=${userId} failed: ${e.message}`));
    setupWebhooks(userId, p).catch(() => {});
  }

  async function accessToken(userId, p, acct) {
    let tokens = JSON.parse(sealer.open(acct.tokens_enc, `oauth:${p}:${userId}`));
    if (tokens.expires_at - 60 > now()) return tokens.access_token;
    if (!tokens.refresh_token) throw new ProviderAuthError('Sign in again');
    const body = await tokenRequest(p, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token }, userId);
    tokens = toTokens(body, tokens);
    q.tokens.run(sealer.seal(JSON.stringify(tokens), `oauth:${p}:${userId}`), userId, p);
    return tokens.access_token;
  }

  async function syncUser(userId, p, { full = false } = {}) {
    const def = known(p);
    const id = `${userId}:${p}`;
    if (running.has(id)) return { skipped: 'already running' };
    const acct = q.account.get(userId, p);
    if (!acct) return { skipped: 'not connected' };
    if (!isEnabled(p)) return { skipped: 'switched off' };
    running.add(id);
    tried.set(id, now());
    // Still the connection this sync began with: not removed, nor removed and made again.
    const still = () => q.account.get(userId, p)?.created_at === acct.created_at;
    const warnings = [];
    try {
      q.status.run('syncing', null, null, null, userId, p);
      let token = await accessToken(userId, p, acct);
      const call = async (url, { method = 'GET', body, form } = {}) => {
        for (let attempt = 0; attempt < 3; attempt++) {
          const res = await fetchImpl(url, {
            method: form ? 'POST' : method,
            headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
            body: form ? new URLSearchParams(Object.entries(form).map(([k, v]) => [k, String(v)])).toString() : body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(30_000),
          });
          if (res.status === 401 && attempt === 0) {
            const fresh = q.account.get(userId, p);
            const t = JSON.parse(sealer.open(fresh.tokens_enc, `oauth:${p}:${userId}`));
            t.expires_at = 0; // force a refresh
            q.tokens.run(sealer.seal(JSON.stringify(t), `oauth:${p}:${userId}`), userId, p);
            token = await accessToken(userId, p, q.account.get(userId, p));
            continue;
          }
          if (res.status === 429) { await sleep(Math.min(30_000, 2000 * (attempt + 1))); continue; }
          if (res.status === 401) throw new ProviderAuthError(`${def.label} refused the sign-in. Connect it again.`);
          const text = await res.text();
          if (!res.ok) throw Object.assign(new Error(`${def.label} answered HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}`), { status: res.status });
          return text ? JSON.parse(text) : {};
        }
        throw new Error(`${def.label} is busy. Try again later.`);
      };
      const today = new Date();
      const until = iso(new Date(today.getTime() + 86400_000));
      const firstRun = !acct.last_full_sync_at;
      const since = full || firstRun
        ? iso(new Date(today.getTime() - cfg.garminHistoryDays * 86400_000))
        : iso(new Date((acct.last_sync_at || now()) * 1000 - 3 * 86400_000));
      const data = await def.pull(call, since, until, (m, err) => warnings.push({ text: m, passing: !err || passing(err) }));
      if (!still()) return { skipped: 'disconnected' };
      const counts = store.ingest(userId, p, priorityFor(userId), data);
      const t = now();
      // last_sync_at is where the next sync starts from. When part of the data was skipped for a problem
      // that may pass, it stays, so the next sync asks for those days again.
      const advance = !warnings.some((w) => w.passing);
      q.status.run('ok', warnings.length ? `Some data was skipped: ${warnings.map((w) => w.text).join('; ').slice(0, 250)}` : null, advance || firstRun ? t : null, (full || firstRun) && advance ? t : null, userId, p);
      const summary = `${data.activities.length} activities (${counts.created} new, ${counts.merged} matched other sources, ${counts.updated} updated), ${counts.daily} daily values since ${since}`;
      q.log.run(userId, p, t, 1, summary);
      log.info(`${p} sync user=${userId}: ${summary}`);
      return { ok: true, summary, counts };
    } catch (e) {
      const authFail = e instanceof ProviderAuthError;
      const msg = String(e.message).slice(0, 300);
      // A failed sync leaves the cursor where it was. The account or the person may be gone by now.
      try {
        q.status.run(authFail ? 'auth_error' : 'error', msg, null, null, userId, p);
        if (still()) q.log.run(userId, p, now(), 0, msg);
      } catch (x) { log.warn(`${p} sync user=${userId}: could not record the failure: ${x.message}`); }
      log.warn(`${p} sync user=${userId} failed: ${msg}`);
      return { ok: false, error: msg };
    } finally {
      running.delete(id);
    }
  }

  function listFor(userId) {
    const mine = Object.fromEntries(q.accounts.all(userId).map((a) => [a.provider, a]));
    return PROVIDER_KEYS.map((p) => ({
      key: p,
      label: PROVIDERS[p].label,
      shared: isShared(p),
      configured: !!appCredentials(p, userId),
      clientId: isShared(p) ? null : appCredentials(p, userId)?.clientId || null,
      connected: !!mine[p],
      status: mine[p]?.status || null,
      last_error: mine[p]?.last_error || null,
      last_sync_at: mine[p]?.last_sync_at || null,
      running: running.has(`${userId}:${p}`),
      enabled: isEnabled(p),
      redirectUri: redirectUri(p),
      webhookUrl: PROVIDERS[p].webhook ? webhookUri(p, userId) : null,
      webhookAuto: !!PROVIDERS[p].webhook?.setup,
      setupUrl: PROVIDERS[p].setup,
      help: PROVIDERS[p].help,
    }));
  }

  function disconnect(userId, p, { purge = false } = {}) {
    known(p);
    q.remove.run(userId, p);
    if (purge) store.deleteSource(userId, p, priorityFor(userId));
  }

  // A webhook only says "something new is there": nothing in its body is trusted or stored. After the signature is
  // checked against this person's own app secret, the person's data is fetched again the usual way. Always answers
  // quickly; the regular schedule stays as the fallback for pings that never arrive.
  const pinged = new Map();
  const secretKey = (p, userId) => `whsecret:${p}:${userId}`;
  const loadSecret = (p, userId) => { try { const row = q.metaGet.get(secretKey(p, userId)); return row ? sealer.open(row.v, secretKey(p, userId)) : null; } catch { return null; } };
  function handleWebhook(p, userId, headers, raw) {
    const hook = PROVIDERS[p]?.webhook;
    if (!hook) return { status: 404 };
    if (hook.ack?.(headers, raw)) return { status: 200 };
    const cred = Number.isInteger(userId) ? appCredentials(p, userId) : null;
    if (!cred || !hook.verify(cred, headers, raw, { stored: loadSecret(p, userId) })) return { status: 401 };
    if (!q.account.get(userId, p) || !isEnabled(p)) return { status: 200 };
    const id = `${userId}:${p}`;
    const last = pinged.get(id) || 0;
    if (Date.now() - last < 30_000) return { status: 200, throttled: true };
    pinged.set(id, Date.now());
    syncUser(userId, p).catch((e) => log.warn(`${p} webhook sync user=${userId} failed: ${e.message}`));
    return { status: 200, syncing: true };
  }
  // The GET some services send to a new webhook address to check it is really yours (Oura).
  function handleHandshake(p, userId, query) {
    const hook = PROVIDERS[p]?.webhook;
    if (!hook?.handshake) return { status: 404 };
    const cred = Number.isInteger(userId) ? appCredentials(p, userId) : null;
    const answer = cred && hook.handshake(cred, query);
    return answer ? { status: 200, body: answer } : { status: 401 };
  }
  // Services that let the server register its own webhook (Oura, Polar): done after sign-in and again daily
  // (Oura's subscriptions run out). Needs an https address; failures only mean the regular schedule is used.
  const hooked = new Map();
  async function setupWebhooks(userId, p) {
    const hook = PROVIDERS[p]?.webhook;
    if (!hook?.setup || !/^https:\/\//.test(cfg.appUrl || '') || !isEnabled(p) || !q.account.get(userId, p)) return;
    const cred = appCredentials(p, userId);
    if (!cred) return;
    hooked.set(`${userId}:${p}`, Date.now());
    try {
      await hook.setup({ fetchImpl, cred, url: webhookUri(p, userId), loadSecret: () => loadSecret(p, userId), saveSecret: (v) => q.metaSet.run(secretKey(p, userId), sealer.seal(v, secretKey(p, userId))) });
    } catch (e) { log.warn(`${p} webhook setup user=${userId}: ${e.message}`); }
  }

  function startScheduler() {
    db.prepare("UPDATE provider_accounts SET status = CASE WHEN last_sync_at IS NULL THEN 'new' ELSE 'ok' END WHERE status = 'syncing'").run();
    if (!cfg.garminSyncHours) return;
    const tick = async () => {
      const cutoff = now() - cfg.garminSyncHours * 3600;
      for (const a of db.prepare('SELECT user_id, provider FROM provider_accounts').all()) {
        if (PROVIDERS[a.provider]?.webhook?.setup && Date.now() - (hooked.get(`${a.user_id}:${a.provider}`) || 0) > 86400_000) await setupWebhooks(a.user_id, a.provider);
      }
      for (const { user_id, provider } of q.due.all(cutoff)) {
        if (!PROVIDERS[provider] || !isEnabled(provider) || (tried.get(`${user_id}:${provider}`) || 0) >= cutoff) continue;
        await syncUser(user_id, provider);
        await sleep(5000);
      }
    };
    const run = () => tick().catch((e) => log.warn(`scheduled sync failed: ${e.message}`));
    setTimeout(run, 45_000 + Math.random() * 30_000).unref();
    setInterval(run, 15 * 60_000).unref();
  }

  return { listFor, setApp, setEnabled, isEnabled, handleWebhook, handleHandshake, setupWebhooks, startAuth, finishAuth, syncUser, disconnect, startScheduler, isRunning: (u, p) => running.has(`${u}:${p}`), redirectUri };
}
