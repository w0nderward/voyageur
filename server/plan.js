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
// Levels follow Hal Higdon's names. Novice 1 is for a first race, Novice 2 for someone who has raced before,
// Intermediate 1 builds endurance and Intermediate 2 adds a little mileage, Advanced 1 adds one day of speedwork
// and Advanced 2 two. These are our own schedules at those levels, not Hal Higdon's published plans.
export const LEVELS = {
  novice1: { volume: 0.75, long: 0.9, grow: 1.06, step: 0.8, days: 3, quality: 0 },
  novice2: { volume: 0.88, long: 0.95, grow: 1.07, step: 0.9, days: 4, quality: 0 },
  intermediate1: { volume: 1, long: 1, grow: 1.08, step: 1, days: 4, quality: 1 },
  intermediate2: { volume: 1.1, long: 1, grow: 1.09, step: 1.05, days: 5, quality: 1 },
  advanced1: { volume: 1.2, long: 1, grow: 1.1, step: 1.1, days: 5, quality: 1 },
  advanced2: { volume: 1.3, long: 1, grow: 1.1, step: 1.15, days: 6, quality: 2 },
};
// Plans saved before these names existed.
export const LEGACY_LEVELS = { beginner: 'novice1', intermediate: 'intermediate1', advanced: 'advanced1' };
// Training days counted back from the long run day, used when no weekdays were chosen.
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
  const suggested = ratio >= 1.5 && perWeek >= 5 ? 'advanced2' : ratio >= 1.2 && perWeek >= 4 ? 'advanced1' : ratio < 0.45 || perWeek < 2 ? 'novice1' : ratio < 0.6 ? 'novice2' : ratio >= 1 && perWeek >= 4 ? 'intermediate2' : 'intermediate1';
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
  const mi = units !== 'km';
  const unit = mi ? 'mi' : 'km';
  const pace = (perKm) => { const s = Math.round(perKm * (mi ? MILE / 1000 : 1)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const dist = (m) => `${Math.round((m / (mi ? MILE : 1000)) * 10) / 10} ${unit}`;
  return { dist, one: (p) => `${pace(p)} /${unit}`, range: ([a, b]) => `${pace(a)}–${pace(b)} /${unit}` };
}


function describe(day, p, level, w, raceName) {
  const easy = p ? `at ${w.range(p.easy)}` : 'at a pace you could chat at';
  const walk = level === 'novice1' ? ' Walk breaks are fine.' : '';
  const part = (m) => w.dist(Math.max(1000, Math.round(m / 500) * 500));
  switch (day.type) {
    case 'rest': return ['Rest', 'Rest, or gentle cross-training.', []];
    case 'race': {
      const text = p ? `Goal pace about ${w.one(p.race)}. Start no faster than that.` : 'Start gently and finish strong.';
      return [`Race: ${raceName}`, text, [{ label: 'Race', text }]];
    }
    case 'long': { const t = `Steady and relaxed, ${easy}.${walk}`; return [`Long run ${w.dist(day.distance_m)}`, t, [{ label: 'Run', text: `${w.dist(day.distance_m)} ${t}` }]]; }
    case 'tempo': {
      const wu = part(day.distance_m / 4);
      const main = part(day.distance_m / 2);
      const pace = p ? `at ${w.one(p.tempo)}` : 'comfortably hard';
      return [`Tempo run ${w.dist(day.distance_m)}`, `Warm up easy, run the middle half ${pace}, then cool down.`, [
        { label: 'Warm-up', text: `${wu} easy ${easy}` }, { label: 'Main set', text: `${main} ${pace}` }, { label: 'Cool-down', text: `${wu} easy` }] ];
    }
    case 'intervals': {
      const reps = Math.max(3, Math.min(8, Math.round(day.distance_m / 1000) - 3));
      const pace = p ? `at ${w.one(p.interval)}` : 'hard but controlled';
      return [`Intervals ${w.dist(day.distance_m)}`, `Warm up, then ${reps} × 800 m ${pace} with 2 minutes’ easy jog between, then cool down.`, [
        { label: 'Warm-up', text: `${part(1500)} easy ${easy}` }, { label: 'Main set', text: `${reps} × 800 m ${pace}, 2 minutes’ easy jog between` }, { label: 'Cool-down', text: `${part(1500)} easy` }] ];
    }
    default: { const t = `Relaxed, ${easy}.${walk}`; return [`Easy run ${w.dist(day.distance_m)}`, t, [{ label: 'Run', text: `${w.dist(day.distance_m)} ${t}` }]]; }
  }
}

const half = (km) => Math.round(km * 2) * 500;
const gap = (a, b) => { const d = Math.abs(a - b) % 7; return Math.min(d, 7 - d); };
const HARD = new Set(['long', 'tempo', 'intervals']);

// The weekdays used for running: those chosen, or a spread built back from the long run day.
export function runSlots(race, set, longDay) {
  const chosen = Array.isArray(race.run_days) ? [...new Set(race.run_days)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
  if (chosen.length >= 3) return [...new Set([...chosen, longDay])].sort((a, b) => a - b);
  const n = PATTERNS[race.days] ? race.days : set.days;
  return PATTERNS[n].map((back) => (longDay + back + 7) % 7).sort((a, b) => a - b);
}

// The sessions of one training week, as distances for each of its seven days.
function weekDays(start, { phase, v, l }, { slots, quality, longDay, index }) {
  const hard = phase === 'easier' || phase === 'taper' ? Math.min(1, quality) : quality;
  const kinds = new Map(slots.map((d) => [d, 'easy']));
  kinds.set(longDay, 'long');
  const others = slots.filter((d) => d !== longDay);
  const dayBefore = (longDay + 6) % 7;
  // Quality sessions sit as far from the long run, and from each other, as the chosen days allow.
  const far = (pool, from) => pool.map((d) => ({ d, g: Math.min(...from.map((f) => gap(d, f))) })).sort((a, b) => b.g - a.g || a.d - b.d)[0]?.d;
  const firstPool = others.filter((d) => d !== dayBefore);
  const pool = others.filter((d) => d !== dayBefore).length ? others.filter((d) => d !== dayBefore) : others;
  if (hard >= 2 && pool.length >= 2) {
    // The pair of days furthest from the long run and from each other.
    let best = null;
    for (const x of pool) for (const y of pool) {
      if (x >= y) continue;
      const score = Math.min(gap(x, longDay), gap(y, longDay), gap(x, y));
      if (!best || score > best.score) best = { x, y, score };
    }
    kinds.set(best.x, 'intervals');
    kinds.set(best.y, 'tempo');
  } else if (hard >= 1) kinds.set(far(pool, [longDay]), hard === 1 && index % 2 ? 'tempo' : 'intervals');
  const weight = (d) => (kinds.get(d) !== 'easy' ? 1.2 : d === dayBefore ? 0.7 : 1);
  const total = others.reduce((s, d) => s + weight(d), 0);
  return Array.from({ length: 7 }, (_, d) => {
    const type = kinds.get(d) || 'rest';
    // No other run is longer than the long run. A tempo or interval session needs room for a warm-up and cool-down.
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

const RUN_MATCH = 0.8;

// Matches the runs actually done to the planned sessions: each run counts once.
// A session is done on its own day, done on another day that week ("moved"), short, missed or still ahead.
function addStatus(sessions, activities, today, timeOff = []) {
  const t = dayNum(today);
  const offOn = (date) => timeOff.find((o) => o.from <= date && date <= o.to);
  const runs = activities.filter((a) => a.sport === 'run' && a.distance_m > 0 && dayNum(a.local_date) <= t).map((a) => ({ date: a.local_date, m: a.distance_m, used: false }));
  const todo = sessions.filter((s) => s.type !== 'rest').sort((a, b) => a.date.localeCompare(b.date));
  const take = (s, pool) => {
    let got = 0;
    for (const r of pool.sort((a, b) => b.m - a.m)) { if (got >= s.distance_m * RUN_MATCH) break; r.used = true; got += r.m; }
    return got;
  };
  for (const s of todo) {
    s.done_m = null;
    if (s.skipped) { s.status = 'skipped'; continue; }
    if (s.marked) { s.status = 'done'; s.done_m = s.distance_m; continue; }
    const today_ = runs.filter((r) => r.date === s.date && !r.used);
    if (today_.length) {
      const got = take(s, today_);
      s.done_m = Math.round(got);
      s.status = got >= s.distance_m * RUN_MATCH ? 'done' : 'short';
      if (s.status === 'short') for (const r of today_) r.used = true;
    }
  }
  for (const s of todo.filter((x) => !x.status)) {
    const week = dayNum(s.date) - ((dayNum(s.date) + 3) % 7);
    const other = runs.filter((r) => !r.used && dayNum(r.date) >= week && dayNum(r.date) < week + 7 && dayNum(r.date) <= t && r.m >= s.distance_m * RUN_MATCH);
    const best = other.sort((a, b) => Math.abs(a.m - s.distance_m) - Math.abs(b.m - s.distance_m))[0];
    if (best) { best.used = true; s.done_m = Math.round(best.m); s.status = 'moved'; continue; }
    const off = offOn(s.date);
    if (off) { s.status = 'off'; s.off_kind = off.kind; continue; }
    s.status = dayNum(s.date) < t ? 'missed' : dayNum(s.date) === t ? 'today' : 'upcoming';
  }
}

// The saved choices of one race, with sensible fallbacks for an older race that has none.
export function planSettings(race, today) {
  const raceDay = dayNum(race.date);
  const start = race.start && dayNum(race.start) <= raceDay ? race.start : today;
  return {
    start, built: race.built || today, kept: race.kept || [], moves: race.moves || {}, skips: race.skips || [], edits: race.edits || {}, marks: race.marks || [], notes: race.notes || {},
  };
}

export function trainingPlan(race, activities, today, { units = 'mi', timeOff = [] } = {}) {
  const t = dayNum(today);
  const raceDay = dayNum(race.date);
  if (raceDay <= t || race.distance_m > 100_000) return null;
  const saved = planSettings(race, today);
  const startDay = dayNum(saved.start);
  // Everything is worked out as of the day the plan was built, so it does not drift as new runs arrive.
  const known = activities.filter((a) => a.local_date <= saved.built);
  const found = assess(race, known, saved.built);
  const chosen = LEGACY_LEVELS[race.level] ?? race.level;
  const auto = !LEVELS[chosen];
  const level = auto ? found.suggested : chosen;
  const set = LEVELS[level];
  const longDay = Number.isInteger(race.long_day) ? race.long_day : 6;
  const slots = runSlots(race, set, longDay);
  const shape = SHAPES.find((s) => race.distance_m <= s.upTo);
  const raceWeek = monday(raceDay);
  const first = raceWeek - 7 * (Math.min((raceWeek - monday(Math.min(startDay, raceWeek))) / 7 + 1, 52) - 1);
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
  const sessions = [];
  const phases = new Map();
  const keptBy = new Map(saved.kept.map((k) => [k.date, k]));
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
    phases.set(start, { phase, long_m: half(l) });
    const plan = phase === 'race' ? raceWeekDays(start, raceDay, race, v) : weekDays(start, { phase, v, l }, { slots, quality: set.quality, longDay, index: i });
    for (const d of plan) {
      if (dayNum(d.date) < startDay) {
        const k = keptBy.get(d.date);
        if (k) sessions.push({ date: d.date, orig: d.date, type: k.type, distance_m: k.distance_m, skipped: !!k.skip, marked: !!k.done, kept: true });
        continue;
      }
      if (d.type !== 'rest') sessions.push({ ...d, orig: d.date });
    }
  }
  // Weeks from before the plan's first week, kept when it was rebuilt.
  for (const k of saved.kept) if (dayNum(k.date) < first && k.type !== 'rest') sessions.push({ date: k.date, orig: k.date, type: k.type, distance_m: k.distance_m, skipped: !!k.skip, marked: !!k.done, kept: true });
  for (const s of sessions) {
    s.note = saved.notes[s.orig] || '';
    if (s.kept) continue;
    const to = saved.moves[s.orig];
    if (to && s.type !== 'race') { s.date = to; s.moved = true; }
    if (saved.edits[s.orig] && s.type !== 'race') { s.edited = true; s.generated_m = s.distance_m; s.distance_m = saved.edits[s.orig]; }
    s.skipped = saved.skips.includes(s.orig);
    s.marked = saved.marks.includes(s.orig);
  }
  for (const s of sessions) {
    [s.title, s.detail, s.steps] = describe(s, p, level, w, race.name || 'race day');
    if (s.edited) s.outside = Math.abs(s.distance_m - s.generated_m) > s.generated_m * 0.25;
  }
  addStatus(sessions, activities, today, timeOff);
  const done = new Map();
  for (const a of activities) if (a.sport === 'run' && a.distance_m && dayNum(a.local_date) <= t) done.set(a.local_date, (done.get(a.local_date) || 0) + a.distance_m);
  const order = { race: 0, long: 1, intervals: 2, tempo: 3, easy: 4 };
  const mondays = [...new Set([...sessions.map((s) => monday(dayNum(s.date))), ...Array.from({ length: count }, (_, i) => first + 7 * i)])].sort((a, b) => a - b);
  const weeks = mondays.map((m) => {
    const days = [];
    for (let d = 0; d < 7; d++) {
      const date = iso(m + d);
      const here = sessions.filter((s) => s.date === date).sort((a, b) => order[a.type] - order[b.type]);
      if (here.length) days.push(...here);
      else days.push({ date, orig: date, type: 'rest', distance_m: 0, title: 'Rest', detail: dayNum(date) < startDay ? '' : 'Rest, or gentle cross-training.', steps: [], before: dayNum(date) < startDay, status: null, done_m: null });
    }
    // Hard sessions on back-to-back days, or two on one day, are allowed but flagged.
    const hard = days.filter((x) => HARD.has(x.type) && !x.skipped);
    for (const x of hard) if (x.type !== 'race' && hard.some((y) => Math.abs(dayNum(x.date) - dayNum(y.date)) === 1 && y.type !== 'race' && x.type !== 'race')) x.warn = 'Hard sessions back to back';
    for (const x of days) if (x.type !== 'rest' && days.filter((y) => y.date === x.date && y.type !== 'rest').length > 1) x.warn = 'Two sessions on one day';
    const info = phases.get(m);
    const planned = days.filter((x) => !x.skipped && x.type !== 'rest');
    return {
      start: iso(m), phase: info?.phase ?? 'earlier', days, volume_m: planned.reduce((s, x) => s + x.distance_m, 0), long_m: info?.long_m ?? Math.max(0, ...planned.map((x) => x.distance_m)),
      done_m: m <= t ? Math.round(days.reduce((s, x, i) => s + (days.findIndex((y) => y.date === x.date) === i ? done.get(x.date) || 0 : 0), 0)) : null,
    };
  });
  labelWeeks(weeks);
  const warnings = [];
  if (weeks.some((wk) => wk.days.some((x) => x.warn === 'Hard sessions back to back' && !x.moved))) warnings.push('Your chosen days leave no rest day between some hard sessions.');
  return {
    level, auto, run_days: slots, days: slots.length, long_day: longDay, start: iso(Math.max(startDay, first)), built: saved.built, assessment: found, paces: p, weeks, warnings,
    startsLater: Math.max(startDay, first) > t, short: topLong < shape.long * set.long * 0.85,
    catchUp: catchUp(weeks, today, raceDay, timeOff),
  };
}

// A name for each week: base, build, peak, cutback, taper or race week.
function labelWeeks(weeks) {
  const building = weeks.filter((w) => w.phase === 'build');
  const top = building.reduce((best, w) => (!best || w.volume_m >= best.volume_m ? w : best), null);
  building.forEach((w, i) => { w.label = w === top && building.length >= 3 ? 'Peak' : building.length >= 6 && i < building.length / 3 ? 'Base' : 'Build'; });
  for (const w of weeks) w.label ||= { easier: 'Cutback week', taper: 'Taper', race: 'Race week', earlier: 'Earlier' }[w.phase] || 'Build';
}

// Gentle advice on what to do about missed workouts and time off. Nothing is ever made up by adding miles.
export function catchUp(weeks, today, raceDay, timeOff = []) {
  const t = dayNum(today);
  const days = weeks.flatMap((w) => w.days);
  const daysToRace = raceDay - t;
  const missed = days.filter((d) => d.status === 'missed' && !d.kept && dayNum(d.date) >= t - 14);
  const busy = new Set(days.filter((d) => d.type !== 'rest' && !d.skipped).map((d) => d.date));
  const hardOn = new Set(days.filter((d) => HARD.has(d.type) && !d.skipped).map((d) => d.date));
  // The next free day within three days that is not next to a hard session.
  const freeDay = () => {
    for (let n = 1; n <= 3; n++) {
      const date = iso(t + n);
      if (dayNum(date) >= raceDay - 1 || busy.has(date)) continue;
      if (hardOn.has(iso(t + n - 1)) || hardOn.has(iso(t + n + 1))) continue;
      return date;
    }
    return null;
  };
  const suggestions = missed.map((d) => {
    const base = { orig: d.orig, date: d.date, type: d.type, title: d.title };
    if (d.type === 'easy' || d.type === 'race') return { ...base, action: 'skip', text: 'Easy runs are not made up. Skip it and carry on.' };
    const to = daysToRace > 14 && dayNum(d.date) >= t - 3 ? freeDay() : null;
    if (to) return { ...base, action: 'move', to, text: `You can do it on ${to} instead, with an easy day on each side.` };
    return { ...base, action: 'skip', text: daysToRace <= 14 ? 'With the race this close, skip it rather than squeeze it in.' : 'It is too late to fit in. Skip it and carry on.' };
  });
  const recent = missed.filter((d) => dayNum(d.date) >= t - 10);
  const rebuild = recent.length >= 3 ? { missed: recent.length, text: `You have missed ${recent.length} workouts in the last 10 days. Rebuilding from today starts the build again from where you are now.` } : null;
  // Back after time off: keep the first runs easy.
  const back = timeOff.filter((o) => o.to < today && dayNum(today) - dayNum(o.to) <= 7 && dayNum(o.to) - dayNum(o.from) + 1 >= 3 && o.kind !== 'rest').sort((a, b) => b.to.localeCompare(a.to))[0];
  const easeBack = back ? { kind: back.kind, away: dayNum(back.to) - dayNum(back.from) + 1, runs: Math.min(5, Math.max(2, Math.round((dayNum(back.to) - dayNum(back.from) + 1) / 2))) } : null;
  if (!suggestions.length && !rebuild && !easeBack) return null;
  return { suggestions, rebuild, easeBack };
}
