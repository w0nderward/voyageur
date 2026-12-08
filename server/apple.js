// Validates and normalises Apple Health data sent by the PWA (parsed from the Health app's
// export.zip on the phone) or by an iOS Shortcut. Nothing from the client is trusted:
// every field is type-checked, range-checked and length-limited.
import { createHash } from 'node:crypto';
import { HttpError } from './security.js';
import { normalizeSport } from './sports.js';
import { METRICS } from './store.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LIMITS = { workouts: 5000, daily: 20000, metrics: 50000, bp: 5000, nutrition: 50000 };

const METRIC_ALIASES = {
  steps: ['steps', 1], step_count: ['steps', 1], stepcount: ['steps', 1],
  resting_hr: ['resting_hr', 1], resting_heart_rate: ['resting_hr', 1], restingheartrate: ['resting_hr', 1],
  hrv: ['hrv_sdnn', 1], hrv_sdnn: ['hrv_sdnn', 1], heart_rate_variability: ['hrv_sdnn', 1],
  sleep_s: ['sleep_s', 1], sleep_seconds: ['sleep_s', 1], sleep_min: ['sleep_s', 60], sleep_minutes: ['sleep_s', 60], sleep_h: ['sleep_s', 3600], sleep_hours: ['sleep_s', 3600],
  weight_kg: ['weight_kg', 1], weight: ['weight_kg', 1], body_mass: ['weight_kg', 1], weight_lb: ['weight_kg', 0.45359237],
  vo2max: ['vo2max', 1], vo2_max: ['vo2max', 1],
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

// Accepts "2026-12-01T07:13:00-06:00", "2026-12-01 07:13:00 -0600" or epoch seconds.
// Returns { utc, localDate } where localDate is the calendar day where the user was.
export function parseTime(v) {
  if (typeof v === 'number' && Number.isFinite(v)) {
    const utc = Math.floor(v > 1e11 ? v / 1000 : v);
    return { utc, localDate: new Date(utc * 1000).toISOString().slice(0, 10), localTime: null };
  }
  if (typeof v !== 'string' || v.length > 40) return null;
  const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:?\d{2})?$/);
  if (!m) return null;
  let tz = m[3] || 'Z';
  if (/^[+-]\d{4}$/.test(tz)) tz = `${tz.slice(0, 3)}:${tz.slice(3)}`;
  const ms = Date.parse(`${m[1]}T${m[2]}${tz}`);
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

export function normalizeApplePayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Body must be a JSON object');
  const out = { activities: [], daily: [], bp: [], nutritionDays: 0, rejected: 0 };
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
    const s = parseTime(w.start);
    const e = parseTime(w.end);
    if (!s || !e || e.utc <= s.utc || e.utc - s.utc > 7 * 86400) { out.rejected++; continue; }
    const rawType = str(w.type, 80) || 'other';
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
    for (const metric of ['steps', 'resting_hr', 'hrv_sdnn', 'sleep_s', 'weight_kg', 'vo2max', 'intake_kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g']) {
      if (d[metric] !== undefined && d[metric] !== null) pushDaily(date, metric, d[metric]);
    }
  }

  for (const m of list('metrics')) {
    if (!m || typeof m !== 'object') { out.rejected++; continue; }
    const key = String(m.type || '').toLowerCase().replace(/[\s-]+/g, '_').slice(0, 40);
    const alias = METRIC_ALIASES[key];
    const value = num(m.value, -1e9, 1e9);
    if (!alias || value === null) { out.rejected++; continue; }
    pushDaily(dateOnly(m.date), alias[0], value * alias[1]);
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
