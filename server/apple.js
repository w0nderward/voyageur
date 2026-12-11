// Validates and normalises Apple Health data sent by the PWA (parsed from the Health app's
// export.zip on the phone) or by an iOS Shortcut. Nothing from the client is trusted:
// every field is type-checked, range-checked and length-limited.
import { createHash } from 'node:crypto';
import { HttpError } from './security.js';
import { normalizeSport } from './sports.js';
import { METRICS } from './store.js';
import { summarise } from '../public/tracks.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LIMITS = { workouts: 5000, daily: 20000, metrics: 50000, bp: 5000, nutrition: 50000 };

const METRIC_ALIASES = {
  steps: ['steps', 1], step_count: ['steps', 1], stepcount: ['steps', 1],
  resting_hr: ['resting_hr', 1], resting_heart_rate: ['resting_hr', 1], restingheartrate: ['resting_hr', 1],
  hrv: ['hrv_sdnn', 1], hrv_sdnn: ['hrv_sdnn', 1], heart_rate_variability: ['hrv_sdnn', 1],
  sleep_s: ['sleep_s', 1], sleep_seconds: ['sleep_s', 1], sleep_min: ['sleep_s', 60], sleep_minutes: ['sleep_s', 60], sleep_h: ['sleep_s', 3600], sleep_hours: ['sleep_s', 3600],
  weight_kg: ['weight_kg', 1], weight: ['weight_kg', 1], body_mass: ['weight_kg', 1], weight_lb: ['weight_kg', 0.45359237],
  vo2max: ['vo2max', 1], vo2_max: ['vo2max', 1],
  // Active energy for the whole day (what Apple's Move ring counts).
  active_kcal: ['active_kcal', 1], active_energy: ['active_kcal', 1], active_calories: ['active_kcal', 1], activeenergyburned: ['active_kcal', 1], active_energy_burned: ['active_kcal', 1], move: ['active_kcal', 1],
};

// Food: each entry is added into its day, so a Shortcut can send every meal or sample it finds. The names are
// what Apple Health, MyFitnessPal, Cronometer and Lose It use. kJ and pounds-free: energy in kcal, the rest in grams.
const NUTRITION = {
  intake_kcal: ['intake_kcal', 'kcal', 'calories', 'calories_in', 'calories_consumed', 'dietary_energy', 'dietary_energy_consumed', 'dietary_calories', 'energy'],
  protein_g: ['protein_g', 'protein', 'dietary_protein'],
  carbs_g: ['carbs_g', 'carbs', 'carbohydrates', 'dietary_carbohydrates', 'carbohydrate'],
  fat_g: ['fat_g', 'fat', 'fat_total', 'dietary_fat', 'dietary_fat_total', 'total_fat'],
  fiber_g: ['fiber_g', 'fiber', 'fibre', 'dietary_fiber'],
};
const NUTRITION_KEY = Object.fromEntries(Object.entries(NUTRITION).flatMap(([metric, names]) => names.map((n) => [n, metric])));

function num(v, min, max) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function str(v, max) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return s ? s.slice(0, max) : null;
}

// Minutes east of UTC in `tz` at the moment `utcMs`: tz is an offset ("-06:00", "-0600", "Z") or a time zone
// name ("America/Chicago"). Null when tz is missing or not understood.
function offsetIn(tz, utcMs) {
  if (typeof tz !== 'string' || !tz || tz.length > 60) return null;
  const t = tz.trim();
  if (/^(z|utc|gmt)$/i.test(t)) return 0;
  const m = t.match(/^([+-])(\d{2}):?(\d{2})$/);
  if (m) return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: t, timeZoneName: 'longOffset' }).formatToParts(new Date(utcMs)).find((x) => x.type === 'timeZoneName')?.value || '';
    if (name === 'GMT') return 0;
    const o = name.match(/^GMT([+-])(\d{2}):(\d{2})$/);
    return o ? (o[1] === '-' ? -1 : 1) * (Number(o[2]) * 60 + Number(o[3])) : null;
  } catch { return null; }
}

const local = (utc, off) => new Date((utc + off * 60) * 1000).toISOString();

// Accepts "2026-12-01T07:13:00-06:00", "2026-12-01 07:13:00 -0600" or epoch seconds.
// Returns { utc, localDate } where localDate is the calendar day where the user was. A time without an offset
// is read in `tz` (an offset or a time zone name) when one is given, and refused otherwise rather than guessed
// as UTC. An epoch time takes its day from `tz`, or from UTC without one.
export function parseTime(v, tz = null) {
  if (typeof v === 'number' && Number.isFinite(v)) {
    const utc = Math.floor(v > 1e11 ? v / 1000 : v);
    const off = offsetIn(tz, utc * 1000);
    return off === null ? { utc, localDate: local(utc, 0).slice(0, 10), localTime: null } : { utc, localDate: local(utc, off).slice(0, 10), localTime: local(utc, off).slice(11, 16) };
  }
  if (typeof v !== 'string' || v.length > 40) return null;
  const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:?\d{2})?$/);
  if (!m) return null;
  let ms;
  if (m[3]) {
    let zone = m[3];
    if (/^[+-]\d{4}$/.test(zone)) zone = `${zone.slice(0, 3)}:${zone.slice(3)}`;
    ms = Date.parse(`${m[1]}T${m[2]}${zone}`);
  } else {
    const wall = Date.parse(`${m[1]}T${m[2]}Z`);
    let off = offsetIn(tz, wall);
    if (off === null || !Number.isFinite(wall)) return null;
    // The offset in force at that wall-clock time, checked once more in case a clock change lies between.
    off = offsetIn(tz, wall - off * 60_000) ?? off;
    ms = wall - off * 60_000;
  }
  if (!Number.isFinite(ms)) return null;
  return { utc: Math.floor(ms / 1000), localDate: m[1], localTime: m[2].slice(0, 5) };
}

function dateOnly(v) {
  if (typeof v !== 'string') return null;
  const d = v.trim().slice(0, 10);
  if (!DATE_RE.test(d)) return null;
  const t = Date.parse(`${d}T00:00:00Z`);
  if (!Number.isFinite(t)) return null;
  const y = Number(d.slice(0, 4));
  return y >= 1990 && y <= 2100 ? d : null;
}

// Health keeps minute-by-minute totals (exercise, stand and move time) beside real workouts. They are not
// workouts, and a Shortcut that sends them as one each minute would bury an activity in tiny recordings.
export const NOT_A_WORKOUT = /^(exercise|stand|move)[\s_-]*(time|minutes?)?$/i;

export function workoutId(rec) {
  return 'aw_' + createHash('sha256').update(`${rec.start_utc}|${rec.end_utc}|${rec.sport}`).digest('hex').slice(0, 32);
}

// Shortcuts often sends a list of dictionaries as text: a JSON array, or several objects one after another
// ({...}{...} or one per line, with or without commas). Read all of those; anything else is returned unchanged.
export function parseLoose(text) {
  try { return JSON.parse(text); } catch { /* try the looser shapes */ }
  const out = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') { if (depth++ === 0) start = i; }
    else if (c === '}' && depth > 0 && --depth === 0) {
      try { out.push(JSON.parse(text.slice(start, i + 1))); } catch { return text; }
    }
  }
  return out.length ? out : text;
}


// Health Auto Export (the app that sends Apple Health data to a URL by itself) wraps everything in
// { data: { metrics: [{ name, units, data: [{ date, qty }] }], workouts: [...] } }. This turns that into the
// shape the rest of this file reads, so the same endpoint takes it. Units are converted here.
const HAE_METRIC = {
  step_count: ['steps', 'sum'], resting_heart_rate: ['resting_hr', 'last'], heart_rate_variability: ['hrv', 'last'], vo2_max: ['vo2max', 'last'],
  weight_body_mass: ['weight_kg', 'last'], active_energy: ['active_kcal', 'sum'],
  dietary_energy: ['intake_kcal', 'sum'], protein: ['protein_g', 'sum'], carbohydrates: ['carbs_g', 'sum'], total_fat: ['fat_g', 'sum'], fiber: ['fiber_g', 'sum'],
};
const MASS_KG = { kg: 1, lb: 0.45359237, lbs: 0.45359237, st: 6.35029318, g: 0.001 };
const LENGTH_M = { m: 1, km: 1000, mi: 1609.344, ft: 0.3048, yd: 0.9144 };
const qtyOf = (v) => (v && typeof v === 'object' ? v.qty : v);

export function isHealthAutoExport(body) {
  const d = body?.data;
  return !!d && typeof d === 'object' && !Array.isArray(d) && (Array.isArray(d.metrics) || Array.isArray(d.workouts));
}

export function fromHealthAutoExport(body) {
  const d = body.data;
  const out = { workouts: [], metrics: [], nutrition: [], bp: [], unread: 0 };
  const daily = new Map(); // `${type}|${date}` -> { type, date, value }, so repeated entries for a day add up or replace
  const put = (type, date, value, mode) => {
    if (!date || !Number.isFinite(value)) return;
    const k = `${type}|${String(date).slice(0, 10)}`;
    const cur = daily.get(k);
    daily.set(k, { type, date: String(date).slice(0, 10), value: mode === 'sum' && cur ? cur.value + value : value });
  };
  for (const m of d.metrics || []) {
    if (!m || typeof m !== 'object' || !Array.isArray(m.data)) continue;
    const name = String(m.name || '').toLowerCase();
    const units = String(m.units || '').toLowerCase();
    for (const e of m.data) {
      if (!e || typeof e !== 'object') continue;
      if (name === 'blood_pressure') {
        const date = dateOnly(e.date);
        const time = typeof e.date === 'string' && /\d{2}:\d{2}/.test(e.date.slice(11, 16)) && e.date.slice(11, 16) !== '00:00' ? e.date.slice(11, 16) : null;
        if (date && Number.isFinite(e.systolic) && Number.isFinite(e.diastolic)) out.bp.push({ date, time, systolic: e.systolic, diastolic: e.diastolic });
        continue;
      }
      if (name === 'sleep_analysis') {
        const hours = Number.isFinite(e.totalSleep) ? e.totalSleep : ['asleep', 'core', 'deep', 'rem'].reduce((n, k) => n + (Number.isFinite(e[k]) ? e[k] : 0), 0);
        if (hours > 0) put('sleep_s', e.date, hours * 3600, 'last');
        continue;
      }
      const map = HAE_METRIC[name];
      const raw = qtyOf(e);
      const q = typeof raw === 'number' ? raw : e.qty;
      // A metric Voyageur does not keep is counted as rejected, so the app can tell it was not used.
      if (!map || !Number.isFinite(q)) { out.unread += 1; continue; }
      let v = q;
      if (map[0] === 'weight_kg') v = q * (MASS_KG[units] ?? 1);
      else if (/_kcal$/.test(map[0]) && /^kj|kilojoule/.test(units)) v = q / 4.184;
      put(map[0], e.date, v, map[1]);
    }
  }
  for (const v of daily.values()) (/_(kcal|g)$/.test(v.type) && v.type !== 'active_kcal' ? out.nutrition : out.metrics).push(v);
  for (const w of d.workouts || []) {
    if (!w || typeof w !== 'object') continue;
    const dist = w.distance && typeof w.distance === 'object' ? w.distance.qty * (LENGTH_M[String(w.distance.units || 'm').toLowerCase()] ?? 1) : null;
    out.workouts.push({
      start: w.start, end: w.end, type: w.name, duration_s: w.duration,
      distance_m: Number.isFinite(dist) ? dist : null,
      avg_hr: qtyOf(w.avgHeartRate) ?? qtyOf(w.heartRate?.avg) ?? null,
      kcal: qtyOf(w.activeEnergyBurned) ?? qtyOf(w.activeEnergy) ?? null,
      source_name: typeof w.source === 'object' ? w.source?.name : w.source,
      indoor: w.isIndoor === true,
      route: Array.isArray(w.route) ? w.route : null,
      heart_rate: Array.isArray(w.heartRateData) ? w.heartRateData : null,
    });
  }
  return out;
}

// The GPS route of a Health Auto Export workout, with the heart rate sample in force at each point.
// Fields as the app documents them: latitude, longitude, altitude, timestamp (V1 uses lat, lon).
function routeTrack(w, rec, tz) {
  if (!Array.isArray(w.route) || w.route.length < 2) return null;
  const beats = (Array.isArray(w.heart_rate) ? w.heart_rate : [])
    .map((x) => ({ t: parseTime(x?.date, tz)?.utc, v: Number(x?.Avg ?? x?.avg ?? x?.qty) }))
    .filter((x) => x.t && x.v > 0).sort((a, b) => a.t - b.t);
  let at = -1;
  const points = [];
  for (const r of w.route.slice(0, 100000)) {
    const t = parseTime(r?.timestamp, tz)?.utc;
    const lat = Number(r?.latitude ?? r?.lat);
    const lon = Number(r?.longitude ?? r?.lon);
    if (!t || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    while (at + 1 < beats.length && beats[at + 1].t <= t) at += 1;
    const ele = Number(r.altitude);
    points.push({ t, lat, lon, dist: null, ele: r.altitude == null || !Number.isFinite(ele) ? null : ele, hr: at >= 0 && t - beats[at].t <= 300 ? Math.round(beats[at].v) : null });
  }
  const s = points.length > 1 ? summarise({ points, sport: rec.sport_raw, name: null, kcal: null }) : null;
  return s ? { points: s.points, efforts: s.efforts } : null;
}

export function normalizeApplePayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Body must be a JSON object');
  // Where the times were recorded, for times sent without an offset: an offset or a time zone name.
  const tz = str(body.tz ?? body.timezone ?? body.time_zone, 60);
  const out = { activities: [], daily: [], bp: [], tracks: [], nutritionDays: 0, rejected: 0, why: [] };
  const because = (text) => { if (!out.why.includes(text) && out.why.length < 5) out.why.push(text); };
  if (isHealthAutoExport(body)) {
    body = fromHealthAutoExport(body);
    out.rejected += body.unread;
    if (body.unread) because('Some Health Auto Export metrics are not kept by Voyageur');
  }
  const list = (k) => {
    let v = body[k];
    if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return []; // a Shortcut variable with nothing in it arrives empty
    // Shortcuts is fussy about lists: accept a JSON string, one object, or lists nested inside lists.
    if (typeof v === 'string') v = parseLoose(v);
    if (v && typeof v === 'object' && !Array.isArray(v)) v = [v];
    if (Array.isArray(v)) v = v.flat(3);
    if (!Array.isArray(v)) throw new HttpError(400, `${k} must be an array (got ${typeof v}${typeof v === 'string' ? `: "${v.slice(0, 60)}"` : ''})`);
    if (v.length > LIMITS[k]) throw new HttpError(413, `Too many ${k} in one request (max ${LIMITS[k]}). Send them in batches.`);
    return v;
  };

  for (const w of list('workouts')) {
    if (!w || typeof w !== 'object') { out.rejected++; continue; }
    const zone = str(w.tz, 60) || tz;
    const s = parseTime(w.start, zone);
    const e = parseTime(w.end, zone);
    if (!zone && [w.start, w.end].some((t) => typeof t === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:[\d.]+)?$/.test(t.trim()))) because('Workout times need a UTC offset (like 2026-12-01T07:13:00-06:00), or send tz with the time zone');
    if (!s || !e || e.utc <= s.utc || e.utc - s.utc > 7 * 86400) { out.rejected++; continue; }
    const rawType = str(w.type, 80) || 'other';
    if (NOT_A_WORKOUT.test(rawType.trim())) { out.rejected++; continue; }
    const rec = {
      start_utc: s.utc,
      end_utc: e.utc,
      local_date: s.localDate,
      local_time: s.localTime,
      sport: normalizeSport(rawType),
      sport_raw: rawType,
      name: str(w.name, 120),
      duration_s: num(w.duration_s, 0, 7 * 86400) ?? (e.utc - s.utc),
      distance_m: num(w.distance_m, 0, 2_000_000),
      elevation_m: num(w.elevation_m, 0, 30_000),
      avg_hr: num(w.avg_hr, 20, 250),
      kcal: num(w.kcal, 0, 50_000),
      origin: str(w.source_name, 80),
      ...(w.indoor === true ? { indoor: true } : {}),
    };
    out.activities.push({ external_id: workoutId(rec), rec });
    const track = routeTrack(w, rec, zone);
    if (track) out.tracks.push({ external_id: workoutId(rec), track });
  }

  const pushDaily = (date, metric, value) => {
    const lim = METRICS[metric];
    const v = num(value, lim.min, lim.max);
    if (!date || v === null) { out.rejected++; return; }
    out.daily.push({ date, metric, value: Math.round(v * 100) / 100 });
  };

  for (const d of list('daily')) {
    if (!d || typeof d !== 'object') { out.rejected++; continue; }
    const date = dateOnly(d.date);
    for (const metric of ['steps', 'resting_hr', 'hrv_sdnn', 'sleep_s', 'weight_kg', 'vo2max', 'active_kcal', 'intake_kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g']) {
      if (d[metric] !== undefined && d[metric] !== null) pushDaily(date, metric, d[metric]);
    }
  }

  for (const m of list('metrics')) {
    if (!m || typeof m !== 'object') { out.rejected++; continue; }
    const key = String(m.type || '').toLowerCase().replace(/[\s-]+/g, '_').slice(0, 40);
    const alias = METRIC_ALIASES[key];
    const value = num(m.value, -1e9, 1e9);
    if (!alias || value === null) { out.rejected++; continue; }
    // A unit sent with the value wins over the one the name implies (weight in lb, energy in kJ).
    const unit = String(m.unit ?? m.units ?? '').trim().toLowerCase();
    let factor = alias[1];
    if (unit && alias[0] === 'weight_kg') {
      if (!(unit in MASS_KG)) { out.rejected++; because(`Weight in "${unit.slice(0, 10)}" is not understood; use kg or lb`); continue; }
      factor = MASS_KG[unit];
    } else if (unit && alias[0] === 'active_kcal' && /^(kj|kilojoules?)$/.test(unit)) factor = 1 / 4.184;
    pushDaily(dateOnly(m.date), alias[0], value * factor);
  }
  // Food, summed per day and nutrient: {date, type, value} samples, or {date, kcal, protein, carbs, fat, fiber} meals.
  const eaten = new Map();
  const eat = (date, metric, v) => {
    const lim = METRICS[metric];
    const n = num(v, lim.min, lim.max);
    if (!date || n === null) { out.rejected++; return; }
    const k = `${date}|${metric}`;
    eaten.set(k, (eaten.get(k) || 0) + n);
  };
  for (const f of list('nutrition')) {
    if (!f || typeof f !== 'object') { out.rejected++; continue; }
    const date = dateOnly(f.date);
    if (f.type !== undefined) {
      const metric = NUTRITION_KEY[String(f.type).toLowerCase().replace(/[\s-]+/g, '_').slice(0, 40)];
      if (!metric) { out.rejected++; continue; }
      eat(date, metric, f.value);
      continue;
    }
    let any = false;
    for (const [key, metric] of Object.entries(NUTRITION_KEY)) {
      if (f[key] !== undefined && f[key] !== null && f[key] !== '') { eat(date, metric, f[key]); any = true; }
    }
    if (!any) out.rejected++;
  }
  out.nutritionDays = new Set([...eaten.keys()].map((k) => k.split('|')[0])).size;
  for (const [k, v] of eaten) { const [date, metric] = k.split('|'); out.daily.push({ date, metric, value: Math.round(v * 10) / 10 }); }
  // Blood pressure is kept as readings, not daily values, because several can be taken in a day.
  for (const r of list('bp')) {
    const systolic = num(r?.systolic, 50, 260);
    const diastolic = num(r?.diastolic, 30, 160);
    const date = dateOnly(r?.date);
    if (!date || systolic === null || diastolic === null || diastolic >= systolic) { out.rejected++; continue; }
    const pulse = num(r.pulse, 20, 250);
    out.bp.push({ date, time: /^\d{2}:\d{2}$/.test(r.time || '') ? r.time : null, systolic: Math.round(systolic), diastolic: Math.round(diastolic), pulse: pulse === null ? null : Math.round(pulse) });
  }
  return out;
}
