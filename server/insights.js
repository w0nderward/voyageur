import { recoveryNudge } from './journal-scores.js';
// Morning readiness, fitness and fatigue, weight goal, "on this day" and heart rate zones.
// All simple, explainable estimates from the person's own history; none of it is medical advice.
import { dayNum, iso } from './streaks.js';
import { trainingLoad } from './progress.js';

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const clip = (v, m) => Math.max(-m, Math.min(m, v));

export function readiness(activities, daily, today, habitsBefore = null) {
  const t = dayNum(today);
  const BODY = ['sleep_s', 'resting_hr', 'hrv_rmssd', 'hrv_sdnn'];
  // Today's value (sleep is dated the morning you woke) against the average of the 30 days before it.
  const compare = (metric) => {
    if (daily[today]?.[metric]?.value == null) return null;
    const before = Array.from({ length: 30 }, (_, i) => daily[iso(t - 1 - i)]?.[metric]?.value).filter((v) => v != null);
    return before.length < 7 ? null : { value: daily[today][metric].value, usual: mean(before) };
  };
  const parts = [];
  const add = (key, c, points) => parts.push({ key, value: c.value, usual: c.usual, points: Math.round(points) });
  const sleep = compare('sleep_s');
  if (sleep) add('sleep', sleep, clip(((sleep.value - sleep.usual) / 3600) * 10, 15));
  const rhr = compare('resting_hr');
  if (rhr) add('resting_hr', rhr, clip((rhr.usual - rhr.value) * 3, 15));
  const hrv = compare('hrv_rmssd') || compare('hrv_sdnn');
  if (hrv) add('hrv', hrv, clip(((hrv.value - hrv.usual) / hrv.usual) * 60, 15));
  if (!parts.length) {
    // Never an old score: say why there is none yet. Nothing at all for people without these readings.
    const dates = Object.keys(daily).filter((d) => d <= today && BODY.some((m) => daily[d][m]?.value != null)).sort();
    if (!dates.length) return null;
    const last = dates[dates.length - 1];
    return { pending: true, reason: last === today ? 'history' : 'today', lastDate: last };
  }
  const load = trainingLoad(activities, today);
  if (load.ratio !== null) add('load', { value: load.recent_s, usual: load.usual_s }, load.ratio > 1.5 ? -12 : load.ratio < 0.8 ? 5 : 0);
  // What you logged the day before (alcohol, a late meal and so on), as a small nudge shown on its own line.
  const jn = recoveryNudge(habitsBefore);
  if (jn) parts.push({ key: 'journal', value: null, usual: null, points: jn.points, notes: jn.notes });
  const score = Math.round(Math.max(1, Math.min(100, 70 + parts.reduce((s, p) => s + p.points, 0))));
  return { score, level: score >= 75 ? 'good' : score >= 55 ? 'fair' : 'low', parts };
}

// Training "stress" is minutes, weighted up when the average heart rate shows a harder effort.
export const sessionLoad = (a, maxHr) => ((a.duration_s || 0) / 60) * (a.avg_hr && Number.isFinite(maxHr) && maxHr > 0 ? Math.max(0.5, Math.min(2, (a.avg_hr / maxHr / 0.7) ** 2)) : 1);

export function fitnessSeries(activities, today, maxHr, days = 180) {
  const t = dayNum(today);
  const load = new Map();
  for (const a of activities) { const n = dayNum(a.local_date); load.set(n, (load.get(n) || 0) + sessionLoad(a, maxHr)); }
  if (!load.size) return [];
  let fitness = 0;
  let fatigue = 0;
  const out = [];
  for (let n = Math.min(...load.keys()); n <= t; n++) {
    const x = load.get(n) || 0;
    fitness += (x - fitness) / 42;
    fatigue += (x - fatigue) / 7;
    if (n > t - days) out.push({ date: iso(n), fitness: Math.round(fitness * 10) / 10, fatigue: Math.round(fatigue * 10) / 10 });
  }
  return out;
}

export function weightTrend(daily, goalKg, today) {
  const t = dayNum(today);
  const series = Object.keys(daily).filter((d) => daily[d].weight_kg && d <= today).sort().map((d) => [d, daily[d].weight_kg.value]);
  if (!series.length) return { goal: goalKg || null, series: [] };
  const recent = series.filter(([d]) => dayNum(d) > t - 60).map(([d, v]) => [dayNum(d), v]);
  let perWeek = null;
  if (recent.length >= 4 && recent[recent.length - 1][0] - recent[0][0] >= 14) {
    const mx = mean(recent.map((p) => p[0]));
    const my = mean(recent.map((p) => p[1]));
    perWeek = (recent.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / recent.reduce((s, [x]) => s + (x - mx) ** 2, 0)) * 7;
  }
  const latest = series[series.length - 1][1];
  const gap = goalKg ? goalKg - latest : null;
  const reached = gap !== null && Math.abs(gap) < 0.25;
  // A date is only offered when the trend heads toward the goal and would get there within two years.
  const weeks = gap !== null && !reached && perWeek && Math.sign(gap) === Math.sign(perWeek) ? gap / perWeek : null;
  return { goal: goalKg || null, latest, perWeek, reached, eta: weeks !== null && weeks <= 104 ? iso(Math.round(t + weeks * 7)) : null, series: series.slice(-180) };
}

export function onThisDay(activities, daily, today) {
  const md = today.slice(5);
  const years = new Map();
  const year = (y) => { if (!years.has(y)) years.set(y, { year: y, items: [], steps: null }); return years.get(y); };
  for (const a of activities) if (a.local_date.slice(5) === md && a.local_date < today) year(Number(a.local_date.slice(0, 4))).items.push({ id: a.id, sport: a.sport, name: a.name, distance_m: a.distance_m, duration_s: a.duration_s });
  for (const [d, v] of Object.entries(daily)) if (d.slice(5) === md && d < today && v.steps) year(Number(d.slice(0, 4))).steps = Math.round(v.steps.value);
  return [...years.values()].sort((a, b) => b.year - a.year).slice(0, 5);
}

export const ZONE_FLOORS = [0.5, 0.6, 0.7, 0.8, 0.9];

// Seconds in each of five zones, from a recorded track. Gaps over a minute are pauses.
export function zoneSeconds(points, maxHr) {
  const out = [0, 0, 0, 0, 0];
  for (let i = 1; i < points.length; i++) {
    const [t, , , , , hr] = points[i];
    const span = t - points[i - 1][0];
    if (!hr || span > 60) continue;
    const share = hr / maxHr;
    for (let z = 4; z >= 0; z--) if (share >= ZONE_FLOORS[z]) { out[z] += span; break; }
  }
  return out;
}

// Zone seconds from a stored { bpm: seconds } histogram, the same answer as zoneSeconds without the points.
export function zonesFromHist(hist, maxHr) {
  const out = [0, 0, 0, 0, 0];
  for (const [bpm, secs] of Object.entries(hist || {})) {
    const share = Number(bpm) / maxHr;
    for (let z = 4; z >= 0; z--) if (share >= ZONE_FLOORS[z]) { out[z] += secs; break; }
  }
  return out;
}

// The highest heart rates seen in kept workouts, one per workout, highest first. Readings above 220 are
// sensor errors and are left out.
export const SEEN_MAX_HR_SQL = `SELECT t.max_hr AS hr FROM activity_tracks t JOIN activities a ON a.id = t.activity_id
  WHERE t.user_id = ? AND a.hidden = 0 AND t.max_hr BETWEEN 100 AND 220 ORDER BY t.max_hr DESC LIMIT 2`;
// An estimated maximum from those rows: the highest, unless it stands more than 10 beats above every other
// workout, which is most likely one spike from the sensor. Null below 150, too low to be a real maximum.
export function seenMaxHr(rows) {
  const [first, second] = rows.map((r) => r.hr);
  const top = second && first - second > 10 ? second : first || 0;
  return top >= 150 ? top : null;
}

// The person's own figure, otherwise the highest heart rate seen in recorded tracks.
export function maxHeartRate(setting, tracks) {
  if (setting) return { value: setting, estimated: false };
  let top = 0;
  for (const t of tracks) for (const p of t) if (p[5] > top) top = p[5];
  return top >= 150 ? { value: top, estimated: true } : null;
}
