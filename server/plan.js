// A day-by-day running plan for an upcoming race, built from recent running, past times and the goal.
// A guide only: it raises volume gently, eases every fourth week and tapers before the race.
import { dayNum, iso } from './streaks.js';
import { countsForRecords } from './wrapped.js';

const monday = (n) => n - ((n + 3) % 7);
const SHAPES = [
  { upTo: 7500, base: 12, peak: 25, long: 8, step: 1, taper: [0.65] },
  { upTo: 15000, base: 18, peak: 35, long: 13, step: 1.5, taper: [0.65] },
  { upTo: 30000, base: 25, peak: 48, long: 19, step: 1.5, taper: [0.65] },
  { upTo: Infinity, base: 32, peak: 65, long: 32, step: 2.5, taper: [0.75, 0.55] },
];
export const LEVELS = {
  beginner: { volume: 0.75, long: 0.9, grow: 1.06, step: 0.8, days: 3, quality: 0 },
  intermediate: { volume: 1, long: 1, grow: 1.08, step: 1, days: 4, quality: 1 },
  advanced: { volume: 1.2, long: 1, grow: 1.1, step: 1.1, days: 5, quality: 2 },
};
// Training days counted back from the long run day.
const PATTERNS = { 3: [-5, -3, 0], 4: [-5, -3, -1, 0], 5: [-5, -4, -3, -1, 0], 6: [-6, -5, -4, -3, -1, 0] };
const MILE = 1609.344;

// A time over one distance expressed over another (Riegel's formula).
const convert = (seconds, from, to) => seconds * (to / from) ** 1.06;

// Where the runner stands: recent running, the time their best runs point to, and how the goal compares.
export function assess(race, activities, today) {
  const t = dayNum(today);
  const runs = activities.filter((a) => a.sport === 'run' && a.distance_m && dayNum(a.local_date) <= t);
  const recent = runs.filter((a) => dayNum(a.local_date) > t - 28);
  const weekly_km = recent.reduce((s, a) => s + a.distance_m / 1000, 0) / 4;
  const longest_km = Math.max(0, ...recent.map((a) => a.distance_m / 1000));
  // Very short or implausibly fast recordings would skew every pace, as would a treadmill's guess.
  const timed = runs.filter((a) => countsForRecords(a) && a.distance_m >= 3000 && a.duration_s / (a.distance_m / 1000) >= 150 && a.duration_s / (a.distance_m / 1000) <= 900);
  const lately = timed.filter((a) => dayNum(a.local_date) > t - 180);
  const from = (lately.length ? lately : timed).reduce((best, a) => {
    const s = convert(a.duration_s, a.distance_m, race.distance_m);
    return !best || s < best.predicted_s ? { predicted_s: Math.round(s), date: a.local_date, distance_m: a.distance_m, time_s: a.duration_s } : best;
  }, null);
  const shape = SHAPES.find((s) => race.distance_m <= s.upTo);
  const ratio = weekly_km / shape.base;
  const perWeek = recent.length / 4;
  const suggested = ratio >= 1.2 && perWeek >= 4 ? 'advanced' : ratio < 0.6 || perWeek < 2 ? 'beginner' : 'intermediate';
  let goal = null;
  if (race.goal_s && from) goal = race.goal_s >= from.predicted_s ? 'within reach' : (from.predicted_s - race.goal_s) / from.predicted_s <= 0.05 ? 'a stretch' : 'very ambitious';
  return { weekly_km, runs_per_week: perWeek, longest_km, based_on: from, older: !!from && !lately.length, suggested, goal };
}

// Training paces in seconds per kilometre, or null when there is nothing to base them on.
function paces(race, found) {
  const predicted = found.based_on?.predicted_s ?? race.goal_s;
  if (!predicted) return null;
  const at = (m) => convert(predicted, race.distance_m, m) / (m / 1000);
  // A goal far beyond current form would make every session too hard, so training follows current form.
  const target = race.goal_s && found.goal !== 'very ambitious' ? race.goal_s : predicted;
  return { easy: [at(10000) * 1.2, at(10000) * 1.33], tempo: at(10000) * 1.04, interval: at(5000) * 0.99, race: target / (race.distance_m / 1000) };
}

function wording(units) {
  const mi = units === 'mi';
  const unit = mi ? 'mi' : 'km';
  const pace = (perKm) => { const s = Math.round(perKm * (mi ? MILE / 1000 : 1)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const dist = (m) => `${Math.round((m / (mi ? MILE : 1000)) * 10) / 10} ${unit}`;
  return { dist, one: (p) => `${pace(p)} /${unit}`, range: ([a, b]) => `${pace(a)}–${pace(b)} /${unit}` };
}

function describe(day, p, level, w, raceName) {
  const easy = p ? `at ${w.range(p.easy)}` : 'at a pace you could chat at';
  const walk = level === 'beginner' ? ' Walk breaks are fine.' : '';
  switch (day.type) {
    case 'rest': return ['Rest', 'Rest, or gentle cross-training.'];
    case 'race': return [`Race: ${raceName}`, p ? `Goal pace about ${w.one(p.race)}. Start no faster than that.` : 'Start gently and finish strong.'];
    case 'long': return [`Long run ${w.dist(day.distance_m)}`, `Steady and relaxed, ${easy}.${walk}`];
    case 'tempo': return [`Tempo run ${w.dist(day.distance_m)}`, `Warm up easy, run the middle half ${p ? `at ${w.one(p.tempo)}` : 'comfortably hard'}, then cool down.`];
    case 'intervals': {
      const reps = Math.max(3, Math.min(8, Math.round(day.distance_m / 1000) - 3));
      return [`Intervals ${w.dist(day.distance_m)}`, `Warm up, then ${reps} × 800 m ${p ? `at ${w.one(p.interval)}` : 'hard but controlled'} with 2 minutes’ easy jog between, then cool down.`];
    }
    default: return [`Easy run ${w.dist(day.distance_m)}`, `Relaxed, ${easy}.${walk}`];
  }
}

const half = (km) => Math.round(km * 2) * 500;

// The sessions of one training week, as distances for each of its seven days.
function weekDays(start, { phase, v, l }, { days, quality, longDay, index }) {
  const slots = PATTERNS[days].map((back) => (longDay + back + 7) % 7);
  const hard = phase === 'easier' || phase === 'taper' ? Math.min(1, quality) : quality;
  const kinds = new Map(slots.map((d) => [d, 'easy']));
  kinds.set(longDay, 'long');
  if (hard >= 1) kinds.set(slots[0], hard === 1 && index % 2 ? 'tempo' : 'intervals');
  if (hard >= 2) kinds.set(slots[slots.length - 3], 'tempo');
  const dayBefore = (longDay + 6) % 7;
  const weight = (d) => (kinds.get(d) !== 'easy' ? 1.2 : d === dayBefore ? 0.7 : 1);
  const others = slots.filter((d) => d !== longDay);
  const total = others.reduce((s, d) => s + weight(d), 0);
  return Array.from({ length: 7 }, (_, d) => {
    const type = kinds.get(d) || 'rest';
    // No other run is longer than the long run.
    // A tempo or interval session needs room for a warm-up and cool-down.
    const least = type === 'tempo' || type === 'intervals' ? 5 : 2;
    const km = type === 'rest' ? 0 : type === 'long' ? l : Math.max(2, Math.min(l * 0.9, Math.max(least, ((v - l) * weight(d)) / total)));
    return { date: iso(start + d), type, distance_m: half(km) };
  });
}

// Race week: two short runs early, a jog two days out, rest the day before.
function raceWeekDays(start, raceDay, race, v) {
  const easy = Math.max(3, Math.min(8, (v - race.distance_m / 1000) / 3));
  return Array.from({ length: 7 }, (_, d) => {
    const before = raceDay - (start + d);
    if (before === 0) return { date: iso(start + d), type: 'race', distance_m: race.distance_m };
    const km = before === 5 || before === 4 ? easy : before === 2 ? Math.max(2, easy * 0.6) : 0;
    return { date: iso(start + d), type: km ? 'easy' : 'rest', distance_m: half(km) };
  });
}

export function trainingPlan(race, activities, today, { units = 'km' } = {}) {
  const t = dayNum(today);
  const raceDay = dayNum(race.date);
  if (raceDay <= t || race.distance_m > 100_000) return null;
  const found = assess(race, activities, today);
  const auto = !LEVELS[race.level];
  const level = auto ? found.suggested : race.level;
  const set = LEVELS[level];
  const days = PATTERNS[race.days] ? race.days : set.days;
  const longDay = Number.isInteger(race.long_day) ? race.long_day : 6;
  const shape = SHAPES.find((s) => race.distance_m <= s.upTo);
  const raceWeek = monday(raceDay);
  const total = (raceWeek - monday(t)) / 7 + 1;
  const first = raceWeek - 7 * (Math.min(total, 24) - 1);
  const count = (raceWeek - first) / 7 + 1;
  const building = Math.max(0, count - 1 - shape.taper.length);
  const longCap = shape.long * set.long;
  let volume = Math.max(found.weekly_km, shape.base * 0.6 * set.volume);
  let long = Math.max(found.longest_km, Math.min(longCap, volume * 0.35, shape.long * 0.5));
  const peak = Math.max(shape.peak * set.volume, volume);
  let topVolume = volume;
  let topLong = long;
  const p = paces(race, found);
  const w = wording(units);
  const done = new Map();
  for (const a of activities) if (a.sport === 'run' && a.distance_m) done.set(a.local_date, (done.get(a.local_date) || 0) + a.distance_m);
  const weeks = [];
  for (let i = 0; i < count; i++) {
    const start = first + 7 * i;
    let phase = 'build';
    let v;
    let l;
    if (i === count - 1) { phase = 'race'; v = topVolume * 0.3 + race.distance_m / 1000; l = race.distance_m / 1000; } else if (i >= building) {
      phase = 'taper';
      const share = shape.taper[shape.taper.length - (count - 1 - i)] ?? shape.taper[0];
      v = topVolume * share;
      l = topLong * share;
    } else if (i % 4 === 3) { phase = 'easier'; v = volume * 0.8; l = long * 0.75; } else {
      if (i > 0) { volume = Math.min(peak, volume * set.grow); long = Math.min(Math.max(longCap, long), long + shape.step * set.step); }
      v = volume;
      l = long;
      topVolume = Math.max(topVolume, v);
      topLong = Math.max(topLong, l);
    }
    const plan = phase === 'race' ? raceWeekDays(start, raceDay, race, v) : weekDays(start, { phase, v, l }, { days, quality: set.quality, longDay, index: i });
    for (const day of plan) {
      [day.title, day.detail] = describe(day, p, level, w, race.name || 'race day');
      day.done_m = dayNum(day.date) <= t ? Math.round(done.get(day.date) || 0) : null;
    }
    weeks.push({
      start: iso(start), phase, days: plan,
      volume_m: plan.reduce((s, d) => s + d.distance_m, 0), long_m: half(l),
      done_m: start <= t ? Math.round(plan.reduce((s, d) => s + (d.done_m || 0), 0)) : null,
    });
  }
  return { level, auto, days, long_day: longDay, assessment: found, paces: p, weeks, startsLater: first > monday(t), short: topLong < shape.long * set.long * 0.85 };
}
