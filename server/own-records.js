// Records the person types in. Each is matched to the workout it most likely came from every time it
// is shown, so a workout synced later is picked up.
import { HttpError } from './security.js';
import { SPORTS } from './sports.js';
import { RACE_DISTANCES } from './wrapped.js';
import { dayNum } from './streaks.js';

const bad = (m) => { throw new HttpError(400, m); };
const between = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const race = (key) => RACE_DISTANCES.find((d) => d.key === key);
const lower = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();

// kind: race (key is the distance, value seconds), distance (key is a sport, value metres),
// duration (value seconds) or lift (exercise, reps, value kilograms). The date is optional.
export function parseOwnRecords(list) {
  if (!Array.isArray(list) || list.length > 40) bad('Keep up to 40 records');
  return list.map((r) => {
    const date = r?.date || null;
    if (date && !(/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)))) bad('Check the date');
    if (r?.kind === 'race' && race(r.key) && between(r.value, 60, 100 * 3600)) return { kind: 'race', key: r.key, value: r.value, date };
    if (r?.kind === 'distance' && SPORTS.includes(r.key) && between(r.value, 1, 2_000_000)) return { kind: 'distance', key: r.key, value: r.value, date };
    if (r?.kind === 'duration' && between(r.value, 60, 7 * 86400)) return { kind: 'duration', value: r.value, date };
    if (r?.kind === 'lift') {
      const exercise = String(r.exercise || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60);
      if (exercise && between(r.value, 0.5, 1000) && Number.isInteger(r.reps) && between(r.reps, 1, 1000)) return { kind: 'lift', exercise, reps: r.reps, value: r.value, date };
    }
    return bad('Check what you entered for the record');
  });
}

// The candidate closest to what was entered. With a date, only that day or the next one either side
// is considered, and the figures may differ more.
function closest(record, candidates, tolerance) {
  const near = record.date ? candidates.filter((c) => Math.abs(dayNum(c.date) - dayNum(record.date)) <= 1) : candidates;
  const limit = record.date ? Math.max(tolerance, record.value * 0.1) : tolerance;
  let best = null;
  for (const c of near) {
    const off = Math.abs(c.value - record.value);
    if (off <= limit && (!best || off < best.off || (off === best.off && c.date < best.date))) best = { ...c, off };
  }
  if (!best) return null;
  const { off, ...match } = best;
  return match;
}

function find(r, activities, sessions) {
  const as = (a, value) => ({ id: a.id, date: a.local_date, value });
  if (r.kind === 'race') {
    const { meters: metres } = race(r.key);
    const times = activities.filter((a) => a.sport === 'run' && a.duration_s > 0 && a.distance_m >= metres * 0.97).flatMap((a) => {
      const effort = a.gps ? JSON.parse(a.efforts || '{}')[r.key] : null;
      const whole = a.distance_m <= metres * 1.05 ? a.duration_s : null;
      // A longer run only matches at its average pace when the date points to it.
      const paced = r.date ? (a.duration_s * metres) / a.distance_m : null;
      return [effort, whole, paced].filter(Boolean).map((t) => as(a, t));
    });
    return closest(r, times, Math.max(30, r.value * 0.02));
  }
  if (r.kind === 'distance') return closest(r, activities.filter((a) => a.sport === r.key && a.distance_m > 0).map((a) => as(a, a.distance_m)), r.value * 0.02);
  if (r.kind === 'duration') return closest(r, activities.filter((a) => a.duration_s > 0).map((a) => as(a, a.duration_s)), Math.max(60, r.value * 0.02));
  const name = lower(r.exercise);
  const sets = sessions.flatMap((s) => s.sets.filter((x) => x.weight_kg > 0 && x.reps >= r.reps && Math.abs(x.weight_kg - r.value) <= 1.2
    && (lower(x.exercise).includes(name) || name.includes(lower(x.exercise)))).map((x) => ({ session: s.id, activity: s.activity_id ?? null, date: s.date, value: x.weight_kg })));
  const hit = closest(r, sets, 1.2);
  if (!hit) return null;
  hit.activity ??= activities.find((a) => a.sport === 'strength' && a.local_date === hit.date)?.id ?? null;
  return hit;
}

export const matchRecords = (list, activities, sessions) => list.map((r) => ({ ...r, match: find(r, activities, sessions) }));

// A time the person entered always stands in for an estimated one.
const replaces = (mine, computed) => computed.estimated || mine.time_s < computed.time_s;

// An entered record takes the place of a computed one it beats, or of any estimate. It counts whether
// or not a workout was found for it.
// The same rule for the races of one year in review.
export function withOwnRaces(races, own, year) {
  return races.map((card) => own.filter((r) => r.kind === 'race' && r.key === card.key && (r.date || r.match?.date || '').startsWith(`${year}-`))
    .reduce((x, r) => {
      const mine = { id: r.match?.id ?? null, date: r.date || r.match.date, time_s: r.value, estimated: false, own: true, bestOnRecord: false };
      return replaces(mine, x.fastest) ? { ...x, fastest: { ...x.fastest, ...mine } } : x;
    }, card));
}

export function withOwnRecords(records, lifts, own) {
  const where = (r) => ({ own: true, date: r.date || r.match?.date || null, id: r.match?.id ?? null });
  const out = { ...records, races: [...records.races], longest: [...records.longest] };
  for (const r of own) {
    if (r.kind === 'race') {
      const { key, label } = race(r.key);
      const mine = { ...where(r), time_s: r.value, estimated: false };
      const i = out.races.findIndex((x) => x.key === key);
      if (i < 0) out.races.push({ key, label, count: 0, first: mine, fastest: mine, byYear: [] });
      else {
        const card = out.races[i];
        const fastest = replaces(mine, card.fastest) ? mine : card.fastest;
        let byYear = card.byYear;
        const year = mine.date ? Number(mine.date.slice(0, 4)) : null;
        const chip = byYear.find((y) => y.year === year);
        if (year && (!chip || replaces(mine, chip))) byYear = [...byYear.filter((y) => y !== chip), { ...mine, year }].sort((a, b) => a.year - b.year);
        // An estimate from another year can't stand above the time the person says is theirs.
        if (fastest.own) byYear = byYear.filter((y) => !(y.estimated && y.time_s < fastest.time_s));
        out.races[i] = { ...card, fastest, byYear };
      }
    } else if (r.kind === 'distance') {
      const mine = { ...where(r), sport: r.key, value: r.value };
      const i = out.longest.findIndex((x) => x.sport === r.key);
      if (i < 0) out.longest.push(mine);
      else if (r.value > out.longest[i].value) out.longest[i] = mine;
    } else if (r.kind === 'duration') {
      if (!out.longestTime || r.value > out.longestTime.value) out.longestTime = { ...where(r), value: r.value };
    }
  }
  const order = RACE_DISTANCES.map((d) => d.key);
  out.races.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const all = lifts.map((l) => ({ ...l }));
  for (const r of own.filter((x) => x.kind === 'lift')) {
    const mine = { own: true, value: r.value, reps: r.reps, date: r.date || r.match?.date || null, activity: r.match?.activity ?? null, session: r.match?.session ?? null };
    const lift = all.find((l) => lower(l.exercise) === lower(r.exercise));
    if (!lift) all.push({ exercise: r.exercise, sessions: 0, heaviest: mine, oneRm: null, volume: null, reps: null });
    else if (!lift.heaviest || r.value > lift.heaviest.value + 0.5) lift.heaviest = mine;
  }
  return { records: out, lifts: all };
}
