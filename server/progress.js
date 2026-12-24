// Goals, race plans, training load, recovery trends, all-time records and achievements.
// Everything is worked out from the canonical activities when asked; only goals and races are stored.
import { LEVELS, LEGACY_LEVELS, EXTRAS } from './plan.js';
import { HttpError } from './security.js';
import { SPORTS } from './sports.js';
import { raceMilestones, RACE_DISTANCES, countsForRecords } from './wrapped.js';

const DAY = 86400_000;
const dayNum = (d) => Math.floor(Date.parse(`${d}T00:00:00Z`) / DAY);
const iso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const mondayNum = (d) => dayNum(d) - ((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7);
const sum = (xs, f) => xs.reduce((s, x) => s + (f(x) || 0), 0);

export const GOAL_METRICS = { distance: (a) => a.distance_m, sessions: () => 1, time: (a) => a.duration_s };
export const GOAL_PERIODS = ['week', 'month', 'year'];
const bad = (m) => { throw new HttpError(400, m); };
const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(dayNum(d)) && iso(dayNum(d)) === d;
const inRange = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

export function parseGoals(list) {
  if (!Array.isArray(list) || list.length > 20) bad('Keep up to 20 goals');
  return list.map((g) => {
    if (!g || !(g.metric in GOAL_METRICS)) bad('Choose what the goal measures');
    if (!GOAL_PERIODS.includes(g.period)) bad('Choose a week, month or year');
    if (g.sport !== '' && !SPORTS.includes(g.sport)) bad('Unknown sport');
    if (!inRange(g.target, 1, 1e9)) bad('Enter a target above zero');
    return { metric: g.metric, period: g.period, sport: g.sport, target: g.target };
  });
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const dates = (list, max, what) => {
  if (!Array.isArray(list) || list.length > max || !list.every((d) => typeof d === 'string' && validDate(d))) bad(`Check the ${what}`);
  return [...new Set(list)];
};
const dateMap = (obj, max, ok, what) => {
  const entries = obj && typeof obj === 'object' && !Array.isArray(obj) ? Object.entries(obj) : bad(`Check the ${what}`);
  if (entries.length > max) bad(`Too many ${what}`);
  return Object.fromEntries(entries.map(([k, v]) => { if (!DATE_KEY.test(k) || !validDate(k) || !ok(v)) bad(`Check the ${what}`); return [k, v]; }));
};
const TYPES = ['easy', 'long', 'tempo', 'intervals', 'race'];

export function parseRaces(list) {
  if (!Array.isArray(list) || list.length > 20) bad('Keep up to 20 races');
  return list.map((r) => {
    const name = String(r?.name || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
    if (!name) bad('Name the race');
    if (!validDate(String(r.date))) bad('Enter the race date');
    if (!inRange(r.distance_m, 100, 1_000_000)) bad('Enter the race distance');
    if (r.goal_s != null && !inRange(r.goal_s, 60, 7 * 86400)) bad('Goal time is out of range');
    const level = LEGACY_LEVELS[r.level] ?? r.level ?? 'auto';
    if (level !== 'auto' && !LEVELS[level]) bad('Choose a plan level');
    if (r.days != null && !(Number.isInteger(r.days) && r.days >= 3 && r.days <= 6)) bad('Training days are 3 to 6 a week');
    if (r.long_day != null && !(Number.isInteger(r.long_day) && r.long_day >= 0 && r.long_day <= 6)) bad('Choose a day for the long run');
    const long_day = r.long_day ?? 6;
    let run_days = null;
    if (r.run_days != null) {
      if (!Array.isArray(r.run_days) || !r.run_days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) bad('Choose the days to run');
      run_days = [...new Set(r.run_days)].sort((a, b) => a - b);
      if (run_days.length < 3 || run_days.length > 6) bad('Training days are 3 to 6 a week');
      if (!run_days.includes(long_day)) bad('The long run must be on a training day');
    }
    let cross_days = [];
    if (r.cross_days != null) {
      if (!Array.isArray(r.cross_days) || !r.cross_days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) || r.cross_days.length > 3) bad('Choose up to 3 cross-training days');
      cross_days = [...new Set(r.cross_days)].filter((d) => !run_days || !run_days.includes(d)).sort((a, b) => a - b);
    }
    const out = { name, date: r.date, distance_m: r.distance_m, goal_s: r.goal_s ?? null, priority: r.priority === 'B' ? 'B' : 'A', cross_days, level, days: run_days ? run_days.length : r.days ?? null, run_days, long_day };
    if (r.start != null) {
      if (!validDate(String(r.start)) || dayNum(r.start) > dayNum(r.date) - 7) bad('Start the plan at least a week before the race');
      out.start = r.start;
    }
    if (r.built != null) { if (!validDate(String(r.built))) bad('Check the plan'); out.built = r.built; }
    out.kept = (r.kept ?? []).slice(0, 400).map((k) => {
      if (!k || !validDate(String(k.date)) || !TYPES.includes(k.type) || !inRange(k.distance_m, 0, 200_000)) bad('Check the plan');
      return { date: k.date, type: k.type, distance_m: k.distance_m, ...(k.skip ? { skip: true } : {}), ...(k.done ? { done: true } : {}) };
    });
    out.moves = dateMap(r.moves ?? {}, 300, (v) => typeof v === 'string' && validDate(v) && v < r.date, 'moved workouts');
    out.effort = dateMap(r.effort ?? {}, 400, (v) => Number.isInteger(v) && v >= 1 && v <= 5, 'effort ratings');
    out.edits = dateMap(r.edits ?? {}, 300, (v) => inRange(v, 1000, 100_000), 'workout distances');
    out.skips = dates(r.skips ?? [], 300, 'skipped workouts');
    out.marks = dates(r.marks ?? [], 300, 'marked workouts');
    out.extras = dateMap(r.extras ?? {}, 400, (v) => Object.hasOwn(EXTRAS, v), 'days without a run');
    const notes = dateMap(r.notes ?? {}, 300, (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 160, 'workout notes (up to 160 characters)');
    out.notes = Object.fromEntries(Object.entries(notes).map(([k, v]) => [k, v.replace(/[\u0000-\u001f]/g, ' ').trim()]));
    return out;
  });
}

// Races saved before plans could be edited get a start day and a build day, once, so their plans stop drifting.
export function stampRaces(races, today) {
  let changed = false;
  const out = races.map((r) => {
    if (r.built && r.start) return r;
    changed = true;
    return { ...r, start: r.start || today, built: r.built || today, kept: r.kept || [], moves: r.moves || {}, edits: r.edits || {}, skips: r.skips || [], marks: r.marks || [] };
  });
  return { races: out, changed };
}

function periodBounds(period, today) {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  if (period === 'week') return [mondayNum(today), mondayNum(today) + 6];
  if (period === 'month') return [Date.UTC(y, m, 1) / DAY, Date.UTC(y, m + 1, 1) / DAY - 1];
  return [dayNum(`${y}-01-01`), dayNum(`${y}-12-31`)];
}

export function goalProgress(goal, activities, today) {
  const [from, to] = periodBounds(goal.period, today);
  const [a, b] = [iso(from), iso(to)];
  const mine = activities.filter((x) => !goal.sport || x.sport === goal.sport);
  const done = sum(mine.filter((x) => x.local_date >= a && x.local_date <= b), GOAL_METRICS[goal.metric]);
  const elapsed = (dayNum(today) - from + 1) / (to - from + 1);
  const expected = goal.target * elapsed;
  // Days left count today, as the plan to reach the goal does ("4 days left": today and three more).
  return { ...goal, done, expected, daysLeft: to - dayNum(today) + 1, state: done >= goal.target ? 'done' : done >= expected ? 'ahead' : 'behind', need: goalNeed(goal, mine, done, to - dayNum(today), today) };
}

// What it takes to still reach a goal: what is left, a daily and weekly share, and about how many usual sessions that is.
function goalNeed(goal, mine, done, daysLeft, today) {
  const remaining = Math.max(0, goal.target - done);
  if (!remaining) return null;
  const days = daysLeft + 1; // today still counts
  const t = dayNum(today);
  const recent = mine.filter((x) => { const n = dayNum(x.local_date); return n > t - 57 && n <= t && GOAL_METRICS[goal.metric](x) > 0; });
  const avg = goal.metric === 'sessions' || !recent.length ? null : sum(recent, GOAL_METRICS[goal.metric]) / recent.length;
  return {
    remaining, days,
    perDay: remaining / days,
    perWeek: days > 7 ? remaining / (days / 7) : null,
    avgSession: avg,
    sessions: avg ? Math.ceil(remaining / avg) : null,
  };
}

function weekly(activities, today, count) {
  const first = mondayNum(today) - 7 * (count - 1);
  const weeks = Array.from({ length: count }, (_, i) => ({ start: iso(first + 7 * i), duration_s: 0, run_m: 0 }));
  for (const a of activities) {
    const w = weeks[Math.floor((dayNum(a.local_date) - first) / 7)];
    if (!w) continue;
    w.duration_s += a.duration_s || 0;
    if (a.sport === 'run') w.run_m += a.distance_m || 0;
  }
  return weeks;
}

// The last 7 days against the weekly average of the 4 weeks before them.
export function trainingLoad(activities, today) {
  const t = dayNum(today);
  const time = (from, to) => sum(activities.filter((a) => { const n = dayNum(a.local_date); return n >= from && n <= to; }), (a) => a.duration_s);
  const recent_s = time(t - 6, t);
  const usual_s = time(t - 34, t - 7) / 4;
  const ratio = usual_s >= 1800 ? recent_s / usual_s : null;
  const state = ratio === null ? 'unknown' : ratio > 1.5 && recent_s >= 7200 ? 'spike' : ratio < 0.5 ? 'light' : 'steady';
  return { recent_s, usual_s, ratio, state, weeks: weekly(activities, today, 12) };
}

export function recoveryWeeks(activities, daily, today) {
  const weeks = weekly(activities, today, 12);
  const dates = Object.keys(daily);
  const countOf = (metric) => dates.filter((d) => daily[d][metric]).length;
  // Garmin's and Apple's HRV measure different things, so one is chosen and the two are never mixed.
  const hrv = countOf('hrv_rmssd') >= countOf('hrv_sdnn') ? 'hrv_rmssd' : 'hrv_sdnn';
  return weeks.map((w) => {
    const from = dayNum(w.start);
    const days = Array.from({ length: 7 }, (_, i) => daily[iso(from + i)] || {});
    const avg = (metric) => { const v = days.map((d) => d[metric]?.value).filter((x) => x != null); return v.length ? v.reduce((p, q) => p + q, 0) / v.length : null; };
    return { start: w.start, training_s: w.duration_s, sleep_s: avg('sleep_s'), resting_hr: avg('resting_hr'), hrv: avg(hrv) };
  });
}

export function racePlans(races, activities, today) {
  const weeks = weekly(activities, today, 8);
  return races.map((r, n) => ({ ...r, n, daysLeft: dayNum(r.date) - dayNum(today), weeks: weeks.map((w) => ({ start: w.start, run_m: w.run_m })) }))
    .sort((a, b) => (a.daysLeft < 0) - (b.daysLeft < 0) || a.date.localeCompare(b.date));
}

export function allTimeRecords(activities) {
  const races = raceMilestones(activities).map((r) => {
    const years = [...new Set(activities.map((a) => a.local_date.slice(0, 4)))].sort();
    const byYear = years.flatMap((y) => {
      const m = raceMilestones(activities.filter((a) => a.local_date.startsWith(y))).find((x) => x.key === r.key);
      return m ? [{ year: Number(y), id: m.fastest.id, time_s: m.fastest.time_s, estimated: m.fastest.estimated }] : [];
    });
    return { key: r.key, label: r.label, count: r.count, first: r.first, fastest: r.fastest, byYear };
  });
  const best = (filter, field) => {
    const a = activities.filter((x) => countsForRecords(x) && filter(x) && x[field] > 0).reduce((p, x) => (!p || x[field] > p[field] ? x : p), null);
    return a ? { id: a.id, date: a.local_date, sport: a.sport, name: a.name, value: a[field] } : null;
  };
  const longest = ['run', 'ride', 'walk', 'hike', 'swim'].flatMap((s) => { const r = best((x) => x.sport === s, 'distance_m'); return r ? [r] : []; });
  return { races, longest, longestStrength: best((x) => x.sport === 'strength', 'duration_s'), longestTime: best(() => true, 'duration_s'), mostClimb: best(() => true, 'elevation_m') };
}

export function achievements(activities, units) {
  const sorted = [...activities].sort((a, b) => a.start_utc - b.start_utc);
  const out = [];
  // Badges earned when a running total crosses a threshold.
  const ladder = (key, title, steps, value) => {
    let total = 0;
    let i = 0;
    for (const a of sorted) {
      total += value(a) || 0;
      while (i < steps.length && total >= steps[i]) { out.push({ key: `${key}_${steps[i]}`, title: title(steps[i]), date: a.local_date, id: a.id }); i += 1; }
    }
    if (i < steps.length) out.push({ key: `${key}_${steps[i]}`, title: title(steps[i]), date: null, progress: total / steps[i] });
  };
  const perUnit = units === 'km' ? 1000 : 1609.344;
  const unit = units === 'km' ? 'km' : 'miles';
  ladder('sessions', (n) => (n === 1 ? 'First session' : `${n.toLocaleString('en-US')} sessions`), [1, 10, 50, 100, 250, 500, 1000, 2500, 5000], () => 1);
  ladder(`distance_${units}`, (n) => `${n.toLocaleString('en-US')} ${unit}`, [100, 500, 1000, 2500, 5000, 10000, 25000], (a) => (a.distance_m || 0) / perUnit);
  ladder('everest', (n) => (n === 1 ? 'Climbed an Everest' : `Climbed ${n} Everests`), [1, 5, 10, 25], (a) => (a.elevation_m || 0) / 8849);
  const milestones = raceMilestones(sorted);
  for (const d of RACE_DISTANCES) {
    const m = milestones.find((x) => x.key === d.key);
    out.push({ key: `race_${d.key}`, title: `First ${d.label}`, date: m?.first.date ?? null, id: m?.first.id, progress: m ? undefined : 0 });
  }
  const targets = [7, 30, 100, 365];
  let run = 0;
  let prev = null;
  let longest = 0;
  let next = 0;
  for (const n of [...new Set(sorted.map((a) => dayNum(a.local_date)))].sort((a, b) => a - b)) {
    run = prev !== null && n === prev + 1 ? run + 1 : 1;
    prev = n;
    longest = Math.max(longest, run);
    while (next < targets.length && run >= targets[next]) { out.push({ key: `streak_${targets[next]}`, title: `${targets[next]}-day streak`, date: iso(n) }); next += 1; }
  }
  if (next < targets.length) out.push({ key: `streak_${targets[next]}`, title: `${targets[next]}-day streak`, date: null, progress: longest / targets[next] });
  return out;
}
