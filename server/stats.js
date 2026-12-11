// Dashboard numbers, computed from canonical (already de-duplicated) data.
import { countsForRecords } from './wrapped.js';
const DAY = 86400_000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const dayNum = (d) => Math.floor(Date.parse(`${d}T00:00:00Z`) / DAY);
// ISO week Monday (as day number) of a date string.
const mondayOf = (d) => {
  const n = dayNum(d);
  const dow = (new Date(n * DAY).getUTCDay() + 6) % 7;
  return n - dow;
};

function median(xs) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// This week and the same week a year ago (364 days earlier, so the same weekdays), for the Home page.
// Both lists are searched for both weeks, since in early January this week starts in December.
export function weekAgainstLastYear(activities, prevActivities, thisMondayN, todayN) {
  const all = [...prevActivities, ...activities];
  const total = (list, from, to) => {
    const rows = list.filter((a) => { const n = dayNum(a.local_date); return n >= from && n <= to; });
    return { sessions: rows.length, distance_m: rows.reduce((t, a) => t + (a.distance_m || 0), 0), duration_s: rows.reduce((t, a) => t + (a.duration_s || 0), 0) };
  };
  const back = 364;
  return {
    now: total(all, thisMondayN, todayN),
    then: total(all, thisMondayN - back, todayN - back),
    thenWeek: total(all, thisMondayN - back, thisMondayN - back + 6),
    from: iso((thisMondayN - back) * DAY),
  };
}

// `earlier` is the December before last year, for comparing an early-January week with a year before.
// `activityDates` is every activity date the person has ({ local_date }), for streaks and the usual week.
export function buildDashboard({ year, today, activities, prevActivities, daily, earlier = [], activityDates = null }) {
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const lastDay = today < yearEnd ? today : yearEnd;

  const totals = { sessions: 0, distance_m: 0, duration_s: 0, elevation_m: 0, active_days: 0, merged: 0 };
  const bySport = {};
  const byMonth = Array.from({ length: 12 }, () => ({ sessions: 0, distance_m: 0, duration_s: 0 }));
  const days = new Set();
  const records = {};
  const keep = (key, a, value) => {
    if (countsForRecords(a) && value && (!records[key] || value > records[key].value)) records[key] = { value, id: a.id, date: a.local_date, sport: a.sport, name: a.name };
  };
  for (const a of activities) {
    totals.sessions += 1;
    totals.distance_m += a.distance_m || 0;
    totals.duration_s += a.duration_s || 0;
    totals.elevation_m += a.elevation_m || 0;
    if (a.sources.includes('apple') && a.sources.includes('garmin')) totals.merged += 1;
    days.add(a.local_date);
    const s = (bySport[a.sport] ||= { sessions: 0, distance_m: 0, duration_s: 0, elevation_m: 0 });
    s.sessions += 1;
    s.distance_m += a.distance_m || 0;
    s.duration_s += a.duration_s || 0;
    s.elevation_m += a.elevation_m || 0;
    if (a.kind) {
      const k = ((s.kinds ||= {})[a.kind] ||= { sessions: 0, distance_m: 0, duration_s: 0, elevation_m: 0 });
      k.sessions += 1; k.distance_m += a.distance_m || 0; k.duration_s += a.duration_s || 0; k.elevation_m += a.elevation_m || 0;
    }
    const m = byMonth[Number(a.local_date.slice(5, 7)) - 1];
    m.sessions += 1;
    m.distance_m += a.distance_m || 0;
    m.duration_s += a.duration_s || 0;
    keep('longest_duration', a, a.duration_s);
    keep('most_elevation', a, a.elevation_m);
    if (a.sport === 'run') keep('longest_run', a, a.distance_m);
    if (a.sport === 'ride') keep('longest_ride', a, a.distance_m);
    if (a.sport === 'swim') keep('longest_swim', a, a.distance_m);
    if (a.sport === 'walk' || a.sport === 'hike') keep('longest_walk', a, a.distance_m);
  }
  totals.active_days = days.size;

  // Weekly sessions for this year, and the "usual week" = median of the 52 weeks before this week.
  const allDays = new Map();
  for (const a of [...prevActivities, ...activities]) allDays.set(a.local_date, (allDays.get(a.local_date) || 0) + 1);
  const secondsOn = new Map();
  for (const a of [...prevActivities, ...activities]) secondsOn.set(a.local_date, (secondsOn.get(a.local_date) || 0) + (a.duration_s || 0));
  const thisMonday = mondayOf(lastDay);
  const weekCount = (monday) => {
    let n = 0;
    for (let i = 0; i < 7; i++) n += allDays.get(iso((monday + i) * DAY)) || 0;
    return n;
  };
  // Every date with an activity, from all years when given, otherwise from the two years read here.
  const everyDate = new Set(activityDates ? activityDates.map((a) => a.local_date) : allDays.keys());
  const first = [...everyDate].sort()[0];
  // Only weeks since the first activity count, and a few are needed before there is a usual week to show.
  const history = [];
  for (let w = 1; w <= 52 && first && thisMonday - 7 * w >= mondayOf(first); w++) history.push(weekCount(thisMonday - 7 * w));
  const usualWeek = history.length >= 4 ? median(history) : 0; // rest weeks count too
  const weeks = [];
  for (let m = mondayOf(yearStart); m <= thisMonday; m += 7) weeks.push({ start: iso(m * DAY), sessions: weekCount(m) });

  // Streaks (consecutive active days), up to the last day of the year shown.
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const d of [...everyDate].filter((x) => x <= lastDay).sort()) {
    const n = dayNum(d);
    run = prev !== null && n === prev + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = n;
  }
  // A streak is still alive if today has no activity yet but yesterday did.
  let current = 0;
  let n = dayNum(lastDay);
  if (!everyDate.has(iso(n * DAY))) n -= 1;
  while (everyDate.has(iso(n * DAY))) {
    current += 1;
    n -= 1;
  }

  // Year to date compared with the same period last year.
  const cut = `${year - 1}${lastDay.slice(4)}`;
  const lastYtd = prevActivities.filter((a) => a.local_date <= cut);
  const ytdCompare = {
    sessions: lastYtd.length,
    distance_m: lastYtd.reduce((s, a) => s + (a.distance_m || 0), 0),
    duration_s: lastYtd.reduce((s, a) => s + (a.duration_s || 0), 0),
  };

  // Body metrics: daily series + recent averages.
  const body = {};
  const metricNames = ['resting_hr', 'hrv_rmssd', 'hrv_sdnn', 'sleep_s', 'weight_kg', 'steps', 'vo2max', 'stress'];
  const dates = Object.keys(daily).sort();
  for (const metric of metricNames) {
    const series = [];
    const sources = {};
    for (const d of dates) {
      const v = daily[d][metric];
      if (v) {
        series.push([d, v.value]);
        sources[v.source] = (sources[v.source] || 0) + 1;
      }
    }
    if (!series.length) continue;
    const avg = (from, to) => {
      const xs = series.filter(([d]) => d > from && d <= to).map(([, v]) => v);
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    };
    const t = dayNum(lastDay);
    body[metric] = {
      latest: series[series.length - 1],
      avg30: avg(iso((t - 30) * DAY), lastDay),
      prev30: avg(iso((t - 60) * DAY), iso((t - 30) * DAY)),
      series: series.filter(([d]) => d >= yearStart && d <= yearEnd),
      sources,
    };
  }

  return {
    year,
    today: lastDay,
    totals,
    ytdCompare,
    onTrack: { thisWeek: weekCount(thisMonday), usualWeek, lastYear: weekAgainstLastYear(activities, [...earlier, ...prevActivities], thisMonday, dayNum(lastDay)), days: Array.from({ length: 7 }, (_, i) => secondsOn.get(iso((thisMonday + i) * DAY)) || 0) },
    weeks,
    byMonth,
    bySport,
    records,
    streaks: { current, longest },
    body,
  };
}
