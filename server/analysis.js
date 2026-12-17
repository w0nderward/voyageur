// Read-only analysis built from activities and daily values: race predictions, weekly recap, illness warning,
// efficiency, sleep against running, and how fresh each synced value is. Pure functions, easy to test.
import { countsForRecords, plausibleRunPace } from './wrapped.js';

const DAY = 86400_000;
const dayNum = (iso) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
const iso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// Riegel: how long the same effort would take at another distance.
export const riegel = (seconds, from_m, to_m) => seconds * (to_m / from_m) ** 1.06;

const TARGETS = [['5K', 5000], ['10K', 10000], ['Half marathon', 21097.5], ['Marathon', 42195]];
const goodRun = (a) => a.sport === 'run' && a.distance_m >= 3000 && a.duration_s > 0 && countsForRecords(a) && plausibleRunPace(a);

// The best time you could run each distance now, from your recent runs. A run must be at least a quarter of the
// distance to count toward it, since predictions from much shorter runs are unreliable.
export function predictRaces(activities, today, windowDays = 120) {
  const from = iso(dayNum(today) - windowDays);
  const runs = activities.filter((a) => goodRun(a) && a.local_date >= from && a.local_date <= today);
  return TARGETS.map(([label, meters]) => {
    let best = null;
    for (const a of runs) {
      if (a.distance_m < meters / 4) continue;
      const seconds = riegel(a.duration_s, a.distance_m, meters);
      if (!best || seconds < best.seconds) best = { seconds, from: { id: a.id, date: a.local_date, name: a.name || null, distance_m: a.distance_m, duration_s: a.duration_s } };
    }
    return best && { label, meters, seconds: Math.round(best.seconds), from: best.from };
  }).filter(Boolean);
}

// Your best equivalent 5K over time. A point is added each time a run beats every earlier one.
export function prHistory(activities, meters = 5000) {
  const runs = activities.filter(goodRun).sort((a, b) => (a.start_utc || 0) - (b.start_utc || 0));
  let best = Infinity;
  const points = [];
  for (const a of runs) {
    const seconds = riegel(a.duration_s, a.distance_m, meters);
    if (seconds < best) { best = seconds; points.push({ date: a.local_date, seconds: Math.round(seconds), id: a.id, distance_m: a.distance_m }); }
  }
  return points;
}

const sumOf = (acts) => ({
  sessions: acts.length,
  distance_m: acts.reduce((n, a) => n + (a.distance_m || 0), 0),
  duration_s: acts.reduce((n, a) => n + (a.duration_s || 0), 0),
  elevation_m: acts.reduce((n, a) => n + (a.elevation_m || 0), 0),
  active_days: new Set(acts.map((a) => a.local_date)).size,
});

// The last full Monday-to-Sunday week against the one before it.
export function weeklyRecap(activities, today) {
  const t = dayNum(today);
  const monday = t - ((new Date(t * DAY).getUTCDay() + 6) % 7);
  const start = monday - 7;
  const inWeek = (s) => activities.filter((a) => { const d = dayNum(a.local_date); return d >= s && d < s + 7; });
  const acts = inWeek(start);
  const longest = acts.reduce((b, a) => ((a.distance_m || 0) > (b?.distance_m || 0) ? a : b), null);
  const bySport = {};
  for (const a of acts) bySport[a.sport] = (bySport[a.sport] || 0) + (a.duration_s || 0);
  const topSport = Object.entries(bySport).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  return {
    start: iso(start), end: iso(start + 6), totals: sumOf(acts), prev: sumOf(inWeek(start - 7)), topSport,
    longest: longest?.distance_m ? { id: longest.id, name: longest.name, sport: longest.sport, distance_m: longest.distance_m } : null,
  };
}

// Raised resting heart rate together with low HRV for a few days is often the first sign of getting ill or being
// run down. `daily` maps a date to { metric: { value } }.
export function wellnessCheck(daily, today) {
  const t = dayNum(today);
  const series = (metric) => {
    const recent = []; const base = [];
    for (let i = 0; i < 36; i += 1) {
      const v = daily[iso(t - i)]?.[metric]?.value;
      if (v == null || !(v > 0)) continue;
      (i < 3 ? recent : i >= 7 ? base : []).push(v);
    }
    return { recent, base };
  };
  const hrvMetric = ['hrv_sdnn', 'hrv_rmssd'].find((m) => series(m).base.length >= 10) || 'hrv_sdnn';
  const rhr = series('resting_hr');
  const hrv = series(hrvMetric);
  const enough = (s) => s.base.length >= 10 && s.recent.length >= 2;
  const rb = enough(rhr) ? mean(rhr.base) : null;
  const hb = enough(hrv) ? mean(hrv.base) : null;
  const rhrHigh = rb != null ? rhr.recent.filter((v) => v >= rb + 5).length : 0;
  const hrvLow = hb != null ? hrv.recent.filter((v) => v <= hb * 0.85).length : 0;
  let level = 'none';
  if (rhrHigh >= 2 && hrvLow >= 2) level = 'warn';
  else if (rhrHigh >= 2 || hrvLow >= 2) level = 'watch';
  return {
    level, rhr: rb == null ? null : { base: Math.round(rb), recent: Math.round(mean(rhr.recent)) },
    hrv: hb == null ? null : { base: Math.round(hb), recent: Math.round(mean(hrv.recent)), metric: hrvMetric },
  };
}

// Meters covered per heartbeat, by month: a rising line means the same effort is taking you further.
export function efficiencyTrend(activities) {
  const months = new Map();
  for (const a of activities) {
    if (!goodRun(a) || !(a.avg_hr > 0)) continue;
    const m = a.local_date.slice(0, 7);
    const e = (a.distance_m / (a.duration_s / 60)) / a.avg_hr;
    const x = months.get(m) || { month: m, sum: 0, runs: 0, hr: 0, speed: 0 };
    x.sum += e; x.runs += 1; x.hr += a.avg_hr; x.speed += a.distance_m / a.duration_s;
    months.set(m, x);
  }
  return [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1))
    .map((x) => ({ month: x.month, value: Math.round((x.sum / x.runs) * 1000) / 1000, runs: x.runs, avg_hr: Math.round(x.hr / x.runs), pace_s_per_km: Math.round(1000 / (x.speed / x.runs)) }));
}

// Average pace of runs after short and long nights. Runs of 3 to 16 km, so a long run does not skew a bucket.
export function sleepVsRunning(activities, daily) {
  const buckets = [['Under 6 h', 0, 6], ['6 to 7 h', 6, 7], ['7 to 8 h', 7, 8], ['8 h or more', 8, 99]].map(([label, lo, hi]) => ({ label, lo, hi, speeds: [] }));
  for (const a of activities) {
    if (!goodRun(a) || a.distance_m > 16000) continue;
    const s = daily[a.local_date]?.sleep_s?.value;
    if (!(s > 0)) continue;
    const hours = s / 3600;
    buckets.find((b) => hours >= b.lo && hours < b.hi)?.speeds.push(a.distance_m / a.duration_s);
  }
  return buckets.map((b) => ({ label: b.label, runs: b.speeds.length, pace_s_per_km: b.speeds.length >= 3 ? Math.round(1000 / mean(b.speeds)) : null }));
}

// Runs the day after a logged habit against runs the day after a day without it. Efficiency is metres per minute per
// heartbeat, so it holds when the effort differs. Only days you logged count; a day you never logged is not "without".
// A pattern, not a cause. `habits` is the Journal's habit list and `journal` maps a date to the habits logged.
export function habitRunEffects(activities, journal, habits, minEach = 4) {
  if (!journal) return [];
  const runs = activities.filter((a) => goodRun(a) && a.distance_m <= 16000 && a.avg_hr > 0)
    .map((a) => ({ entry: journal[iso(dayNum(a.local_date) - 1)], speed: a.distance_m / a.duration_s, eff: (a.distance_m / (a.duration_s / 60)) / a.avg_hr }))
    .filter((r) => r.entry);
  const out = [];
  for (const h of habits) {
    const on = (e) => (h.kind === 'flag' ? e[h.key] === true : (e[h.key] || 0) >= h.on);
    const yes = runs.filter((r) => on(r.entry));
    const no = runs.filter((r) => !on(r.entry));
    if (yes.length < minEach || no.length < minEach) continue;
    const eY = mean(yes.map((r) => r.eff)); const eN = mean(no.map((r) => r.eff));
    const pY = 1000 / mean(yes.map((r) => r.speed)); const pN = 1000 / mean(no.map((r) => r.speed));
    out.push({ key: h.key, label: h.label, runs: yes.length, without: no.length, efficiency_pct: Math.round(((eY - eN) / eN) * 1000) / 10, pace_diff_s: Math.round(pY - pN) });
  }
  return out.sort((a, b) => Math.abs(b.efficiency_pct) - Math.abs(a.efficiency_pct));
}

// For each synced value: the newest day, days missing lately, and days where two sources disagree by a lot.
export function syncHealth(rows, today, metrics, days = 14) {
  const t = dayNum(today);
  return metrics.map((metric) => {
    const mine = rows.filter((r) => r.metric === metric);
    const byDay = new Map();
    for (const r of mine) {
      const d = byDay.get(r.date) || {};
      d[r.source] = r.value;
      byDay.set(r.date, d);
    }
    const dates = [...byDay.keys()].sort();
    let missing = 0; let differs = 0;
    for (let i = 1; i <= days; i += 1) if (!byDay.has(iso(t - i))) missing += 1;
    for (const [date, d] of byDay) {
      if (dayNum(date) <= t - 1 - days) continue;
      const v = Object.values(d);
      const hi = Math.max(...v);
      if (v.length > 1 && hi > 0 && (hi - Math.min(...v)) / hi > 0.2) differs += 1;
    }
    const sources = {};
    for (const r of mine) if (!sources[r.source] || r.date > sources[r.source].last) sources[r.source] = { last: r.date, updated_at: Math.max(r.updated_at || 0, sources[r.source]?.updated_at || 0) };
    return { metric, last: dates.at(-1) || null, missing, differs, days, sources };
  });
}

// Time in each heart rate zone for each of the last weeks. `tracks` is [{ date, points }].
export function zonesByWeek(tracks, maxHr, today, weeks = 12, zoneSeconds) {
  const t = dayNum(today);
  const thisMonday = t - ((new Date(t * DAY).getUTCDay() + 6) % 7);
  const out = Array.from({ length: weeks }, (_, i) => ({ start: iso(thisMonday - 7 * (weeks - 1 - i)), zones: [0, 0, 0, 0, 0] }));
  for (const tr of tracks) {
    const n = dayNum(tr.date);
    const w = out[weeks - 1 - Math.floor((thisMonday - (n - ((new Date(n * DAY).getUTCDay() + 6) % 7))) / 7)];
    if (!w) continue;
    zoneSeconds(tr.points, maxHr).forEach((s, z) => { w.zones[z] += s; });
  }
  return out.map((w) => {
    const total = w.zones.reduce((a, b) => a + b, 0);
    return { ...w, total_s: Math.round(total), easy_share: total ? (w.zones[0] + w.zones[1] + w.zones[2]) / total : null };
  });
}

// Resting heart rate and HRV against their own 28-day average, and weekly weight beside weekly running pace.
export function baselines(daily, activities, today, days = 120) {
  const t = dayNum(today);
  const series = (metric) => {
    const pts = [];
    for (let i = days; i >= 0; i -= 1) {
      const v = daily[iso(t - i)]?.[metric]?.value;
      if (v > 0) pts.push({ date: iso(t - i), value: v });
    }
    return pts.map((p) => {
      const win = pts.filter((q) => { const d = dayNum(p.date) - dayNum(q.date); return d >= 0 && d < 28; });
      return { ...p, base: win.length >= 7 ? Math.round(mean(win.map((q) => q.value)) * 10) / 10 : null };
    });
  };
  const hrvMetric = Object.values(daily).filter((d) => d.hrv_rmssd).length >= Object.values(daily).filter((d) => d.hrv_sdnn).length ? 'hrv_rmssd' : 'hrv_sdnn';
  const monday = (n) => n - ((new Date(n * DAY).getUTCDay() + 6) % 7);
  const weeks = new Map();
  for (let i = days; i >= 0; i -= 1) {
    const v = daily[iso(t - i)]?.weight_kg?.value;
    if (!(v > 0)) continue;
    const k = monday(t - i);
    const w = weeks.get(k) || { start: iso(k), kg: [], speeds: [] };
    w.kg.push(v); weeks.set(k, w);
  }
  for (const a of activities) {
    if (!goodRun(a)) continue;
    const w = weeks.get(monday(dayNum(a.local_date)));
    if (w) w.speeds.push(a.distance_m / a.duration_s);
  }
  const weightPace = [...weeks.values()].sort((a, b) => (a.start < b.start ? -1 : 1)).filter((w) => w.kg.length && w.speeds.length >= 1)
    .map((w) => ({ start: w.start, weight_kg: Math.round(mean(w.kg) * 10) / 10, pace_s_per_km: Math.round(1000 / mean(w.speeds)), runs: w.speeds.length }));
  return { resting_hr: series('resting_hr'), hrv: series(hrvMetric), hrv_metric: hrvMetric, weightPace };
}

// How much slower heat and humidity make a run. Below about 10 C there is no penalty; above it, roughly 0.4% of pace
// for each degree, and a little more when it is also humid. A rule of thumb, capped at 15%.
export function heatFactor(tempC, humidity = null) {
  if (!Number.isFinite(tempC) || tempC <= 10) return 1;
  const humid = humidity != null && tempC >= 20 && humidity > 60 ? (humidity - 60) * 0.001 : 0;
  return 1 + Math.min(0.15, (tempC - 10) * 0.004 + humid);
}

// Pace you would probably have run in cool weather, for a run with weather on file.
export function heatPace(activity, weather) {
  if (activity.sport !== 'run' || !(activity.distance_m > 0 && activity.duration_s > 0) || !weather) return null;
  const factor = heatFactor(weather.temp_c, weather.humidity);
  if (factor < 1.01) return null;
  const pace = activity.duration_s / (activity.distance_m / 1000);
  return { factor: Math.round(factor * 1000) / 1000, pace_s_per_km: Math.round(pace), cool_pace_s_per_km: Math.round(pace / factor) };
}

// Loops you keep coming back to: runs, rides and walks that start in the same place and cover about the same distance.
// rows: [{ id, sport, name, local_date, distance_m, duration_s, lat, lon }]
export function routeGroups(rows, limit = 12) {
  const groups = new Map();
  for (const r of rows) {
    if (!(r.distance_m >= 1000 && r.duration_s > 0) || r.lat == null || r.lon == null) continue;
    const key = [r.sport, Math.round(r.lat / 0.004), Math.round(r.lon / 0.004), Math.round(Math.log(r.distance_m) / Math.log(1.12))].join('|');
    const g = groups.get(key) || { sport: r.sport, runs: [] };
    g.runs.push(r);
    groups.set(key, g);
  }
  return [...groups.values()].filter((g) => g.runs.length >= 2).map((g) => {
    const names = {};
    for (const r of g.runs) if (r.name) names[r.name] = (names[r.name] || 0) + 1;
    const latest = g.runs.reduce((b, r) => (r.local_date > b.local_date ? r : b));
    const best = g.runs.reduce((b, r) => (r.duration_s / r.distance_m < b.duration_s / b.distance_m ? r : b));
    const dist = mean(g.runs.map((r) => r.distance_m));
    return {
      sport: g.sport, name: Object.entries(names).sort((a, b) => b[1] - a[1])[0]?.[0] || null, count: g.runs.length, distance_m: Math.round(dist),
      avg_pace_s_per_km: Math.round(mean(g.runs.map((r) => r.duration_s / (r.distance_m / 1000)))), best_pace_s_per_km: Math.round(best.duration_s / (best.distance_m / 1000)), best_id: best.id,
      last_date: latest.local_date, last_id: latest.id, first_date: g.runs.reduce((m, r) => (r.local_date < m ? r.local_date : m), '9999'),
    };
  }).sort((a, b) => b.count - a.count || (a.last_date < b.last_date ? 1 : -1)).slice(0, limit);
}
