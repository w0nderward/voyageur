// Goals, race plans, training load, recovery trends, all-time records and achievements.
// Everything is worked out from the canonical activities when asked; only goals and races are stored.
import { HttpError } from './security.js';
import { SPORTS } from './sports.js';
import { raceMilestones, RACE_DISTANCES } from './wrapped.js';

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

export function parseRaces(list) {
  if (!Array.isArray(list) || list.length > 20) bad('Keep up to 20 races');
  return list.map((r) => {
    const name = String(r?.name || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
    if (!name) bad('Name the race');
    if (!validDate(String(r.date))) bad('Enter the race date');
    if (!inRange(r.distance_m, 100, 1_000_000)) bad('Enter the race distance');
    if (r.goal_s != null && !inRange(r.goal_s, 60, 7 * 86400)) bad('Goal time is out of range');
    return { name, date: r.date, distance_m: r.distance_m, goal_s: r.goal_s ?? null };
  });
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
  const done = sum(activities.filter((x) => x.local_date >= a && x.local_date <= b && (!goal.sport || x.sport === goal.sport)), GOAL_METRICS[goal.metric]);
  const elapsed = (dayNum(today) - from + 1) / (to - from + 1);
  const expected = goal.target * elapsed;
  return { ...goal, done, expected, daysLeft: to - dayNum(today), state: done >= goal.target ? 'done' : done >= expected ? 'ahead' : 'behind' };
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
  return races.map((r) => ({ ...r, daysLeft: dayNum(r.date) - dayNum(today), weeks: weeks.map((w) => ({ start: w.start, run_m: w.run_m })) }))
    .sort((a, b) => (a.daysLeft < 0) - (b.daysLeft < 0) || a.date.localeCompare(b.date));
}

// Consecutive days that reached the step goal. Today only counts once it gets there, so an unfinished
// day never breaks a streak. If yesterday has not synced yet, the streak waits for it.
export function stepStreak(daily, goal, today) {
  const steps = new Map(Object.entries(daily).filter(([, v]) => v.steps?.value != null).map(([d, v]) => [dayNum(d), Math.round(v.steps.value)]));
  const t = dayNum(today);
  const recorded = [...steps.keys()].filter((n) => n <= t).sort((a, b) => a - b);
  if (!goal && !recorded.length) return null;
  const out = {
    goal: goal || null,
    today: steps.get(t) ?? null,
    lastDate: recorded.length ? iso(recorded[recorded.length - 1]) : null,
    days: Array.from({ length: 14 }, (_, i) => ({ date: iso(t - 13 + i), steps: steps.get(t - 13 + i) ?? null })),
  };
  if (!goal) return out;
  const met = (n) => steps.get(n) >= goal;
  const waiting = !steps.has(t) && !steps.has(t - 1) && steps.has(t - 2);
  let n = met(t) ? t : waiting ? t - 2 : t - 1;
  let current = 0;
  while (met(n)) { current += 1; n -= 1; }
  let best = 0;
  let bestEnd = null;
  let run = 0;
  let prev = null;
  for (const d of recorded) {
    run = met(d) ? (prev === d - 1 ? run + 1 : 1) : 0;
    prev = d;
    if (run > best) { best = run; bestEnd = d; }
  }
  return { ...out, current, waiting: waiting && current > 0, best, bestEnd: bestEnd === null ? null : iso(bestEnd) };
}

export function allTimeRecords(activities) {
  const races = raceMilestones(activities).map((r) => {
    const years = [...new Set(activities.map((a) => a.local_date.slice(0, 4)))].sort();
    const byYear = years.flatMap((y) => {
      const m = raceMilestones(activities.filter((a) => a.local_date.startsWith(y))).find((x) => x.key === r.key);
      return m ? [{ year: Number(y), time_s: m.fastest.time_s, estimated: m.fastest.estimated }] : [];
    });
    return { key: r.key, label: r.label, count: r.count, first: r.first, fastest: r.fastest, byYear };
  });
  const best = (filter, field) => {
    const a = activities.filter((x) => filter(x) && x[field] > 0).reduce((p, x) => (!p || x[field] > p[field] ? x : p), null);
    return a ? { id: a.id, date: a.local_date, sport: a.sport, name: a.name, value: a[field] } : null;
  };
  const longest = ['run', 'ride', 'walk', 'hike', 'swim'].flatMap((s) => { const r = best((x) => x.sport === s, 'distance_m'); return r ? [r] : []; });
  return { races, longest, longestTime: best(() => true, 'duration_s'), mostClimb: best(() => true, 'elevation_m') };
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
      while (i < steps.length && total >= steps[i]) { out.push({ key: `${key}_${steps[i]}`, title: title(steps[i]), date: a.local_date }); i += 1; }
    }
    if (i < steps.length) out.push({ key: `${key}_${steps[i]}`, title: title(steps[i]), date: null, progress: total / steps[i] });
  };
  const perUnit = units === 'mi' ? 1609.344 : 1000;
  const unit = units === 'mi' ? 'miles' : 'km';
  ladder('sessions', (n) => (n === 1 ? 'First session' : `${n.toLocaleString('en-US')} sessions`), [1, 10, 50, 100, 250, 500, 1000, 2500, 5000], () => 1);
  ladder(`distance_${units}`, (n) => `${n.toLocaleString('en-US')} ${unit}`, [100, 500, 1000, 2500, 5000, 10000, 25000], (a) => (a.distance_m || 0) / perUnit);
  ladder('everest', (n) => (n === 1 ? 'Climbed an Everest' : `Climbed ${n} Everests`), [1, 5, 10, 25], (a) => (a.elevation_m || 0) / 8849);
  const milestones = raceMilestones(sorted);
  for (const d of RACE_DISTANCES) {
    const m = milestones.find((x) => x.key === d.key);
    out.push({ key: `race_${d.key}`, title: `First ${d.label}`, date: m?.first.date ?? null, progress: m ? undefined : 0 });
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
