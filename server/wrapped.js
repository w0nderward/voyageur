// Year in review: turns a year of canonical (de-duplicated) activities and daily values into
// the facts for a story you tap through, like Spotify Wrapped or Strava's Year in Sport.
const DAY = 86400_000;
const dayNum = (d) => Math.floor(Date.parse(`${d}T00:00:00Z`) / DAY);
const iso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const weekdayOf = (d) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 = Monday
const sum = (xs, f) => xs.reduce((s, x) => s + (f(x) || 0), 0);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function slot(time) {
  if (!time) return null;
  const h = Number(time.slice(0, 2));
  if (h >= 4 && h < 11) return 'morning';
  if (h >= 11 && h < 17) return 'afternoon';
  if (h >= 17 && h < 21) return 'evening';
  return 'night';
}

const pickAct = (a) => (a ? { date: a.local_date, sport: a.sport, name: a.name, duration_s: a.duration_s, distance_m: a.distance_m, elevation_m: a.elevation_m } : null);
const maxBy = (xs, f) => xs.reduce((best, x) => ((f(x) || 0) > (f(best) || 0) ? x : best), xs[0]);

// Distance is split into these sports only. Indoor, outdoor, trail and treadmill variants are
// already folded into one sport by normalizeSport.
const DISTANCE_SPORTS = ['run', 'ride', 'walk', 'hike'];

export const RACE_DISTANCES = [
  { key: '5k', label: '5K', meters: 5000 },
  { key: '10k', label: '10K', meters: 10000 },
  { key: 'half', label: 'Half marathon', meters: 21097.5 },
  { key: 'marathon', label: 'Marathon', meters: 42195 },
];
export const RACE_MIN_M = RACE_DISTANCES[0].meters * 0.99; // GPS often reads a little short
const RACE_EXACT = 1.03; // up to 3% over, the run's own time is the time for the distance
const FASTEST_PLAUSIBLE = 150; // seconds per km; anything quicker is a mislabelled activity
// A run's average pace between 2:30 and 15:00 per km: quicker is a mislabelled ride, slower a walk or a paused watch.
export const plausibleRunPace = (a) => a.distance_m > 0 && a.duration_s / (a.distance_m / 1000) >= FASTEST_PLAUSIBLE && a.duration_s / (a.distance_m / 1000) <= 900;

export function distanceBySport(activities) {
  const rows = new Map([...DISTANCE_SPORTS, 'other'].map((s) => [s, { sport: s, sessions: 0, distance_m: 0 }]));
  for (const a of activities) {
    if (!(a.distance_m > 0)) continue;
    const r = rows.get(DISTANCE_SPORTS.includes(a.sport) ? a.sport : 'other');
    r.sessions += 1;
    r.distance_m += a.distance_m;
  }
  return [...rows.values()].filter((r) => r.sessions);
}

// Treadmill and other indoor distances are not comparable, so they set no records. Anything recorded as
// outdoors counts, with or without GPS, as do pool swims, strength sessions and what was entered by hand.
export const countsForRecords = (a) => !a.indoor || a.sport === 'swim' || a.sport === 'strength' || /manual/.test(a.sources || '');

// True when any recording of an activity says it was indoors (for a query where the activity is `a`).
export const INDOOR_SQL = `EXISTS (SELECT 1 FROM activity_sources i WHERE i.activity_id = a.id AND (json_extract(i.data, '$.indoor') = 1
  OR lower(COALESCE(json_extract(i.data, '$.sport_raw'), '') || ' ' || COALESCE(json_extract(i.data, '$.name'), '')) GLOB '*treadmill*'
  OR lower(COALESCE(json_extract(i.data, '$.sport_raw'), '')) GLOB '*indoor*'
  OR lower(COALESCE(json_extract(i.data, '$.sport_raw'), '')) GLOB '*virtual*')) AS indoor`;
// The file's own fastest stretch is believed only when it adds up to about the distance of the activity.
const consistent = (a) => a.gps && a.track_m > 0 && Math.abs(a.track_m - a.distance_m) <= a.distance_m * 0.1;

// First and fastest outdoor run of each race distance in the year. Without a usable fastest stretch, a
// longer run counts at its average pace and is marked as estimated.
export function raceMilestones(activities, earlier = []) {
  const covering = (list, meters, key) => list
    .filter((a) => countsForRecords(a) && a.sport === 'run' && a.distance_m >= meters * 0.99 && a.duration_s > 0
      && a.duration_s / (a.distance_m / 1000) >= FASTEST_PLAUSIBLE)
    .sort((a, b) => a.start_utc - b.start_utc)
    .map((a) => {
      // Not when the figures were corrected by hand.
      const exact = consistent(a) && !/"(distance_m|duration_s)"/.test(a.edits || '') ? JSON.parse(a.efforts || '{}')[key] : undefined;
      if (exact) return { id: a.id, date: a.local_date, distance_m: a.distance_m, estimated: false, time_s: exact };
      const estimated = a.distance_m > meters * RACE_EXACT;
      return { id: a.id, date: a.local_date, distance_m: a.distance_m, estimated, time_s: Math.round(estimated ? a.duration_s * (meters / a.distance_m) : a.duration_s) };
    });
  const quickest = (list) => list.reduce((best, x) => (x.time_s < best.time_s ? x : best));
  return RACE_DISTANCES.flatMap(({ key, label, meters }) => {
    const runs = covering(activities, meters, key);
    if (!runs.length) return [];
    const before = covering(earlier, meters, key);
    const fastest = quickest(runs);
    return [{
      key, label, count: runs.length,
      first: { ...runs[0], firstOnRecord: !before.length },
      fastest: { ...fastest, bestOnRecord: before.length > 0 && fastest.time_s < quickest(before).time_s },
    }];
  });
}


// The distance side of the year: farthest month and week, running pace, riding speed, and the running total
// day by day (the page picks the round-number milestones in the person's own units).
export function distanceStory(acts, months, weeks) {
  const total = sum(acts, (a) => a.distance_m);
  if (!(total > 0)) return null;
  const monthIndex = months.reduce((bi, m, i) => (m.distance_m > months[bi].distance_m ? i : bi), 0);
  const bigWeek = [...weeks.values()].sort((a, b) => b.distance_m - a.distance_m)[0];
  const ofSport = (sport) => acts.filter((a) => a.sport === sport && a.distance_m > 0 && a.duration_s > 0);
  // Biggest Monday-start week of one sport, so a running card never shows a week that was mostly riding.
  const biggestWeekOf = (list) => {
    const byWeek = new Map();
    for (const a of list) {
      const monday = dayNum(a.local_date) - weekdayOf(a.local_date);
      const w = byWeek.get(monday) || { start: iso(monday), sessions: 0, distance_m: 0 };
      w.sessions += 1;
      w.distance_m += a.distance_m;
      byWeek.set(monday, w);
    }
    return [...byWeek.values()].sort((x, y) => y.distance_m - x.distance_m)[0];
  };
  const stats = (list) => (list.length ? { sessions: list.length, distance_m: sum(list, (a) => a.distance_m), duration_s: sum(list, (a) => a.duration_s), longest_m: Math.max(...list.map((a) => a.distance_m)), bestWeek: biggestWeekOf(list) } : null);
  const run = stats(ofSport('run'));
  const ride = stats(ofSport('ride'));
  let running = 0;
  const cumulative = [];
  for (const a of [...acts].sort((x, y) => x.start_utc - y.start_utc)) {
    if (!(a.distance_m > 0)) continue;
    running += a.distance_m;
    if (cumulative.at(-1)?.[0] === a.local_date) cumulative.at(-1)[1] = Math.round(running);
    else cumulative.push([a.local_date, Math.round(running)]);
  }
  const activeWeeks = Math.max(1, weeks.size);
  const activeDays = new Set(acts.filter((a) => a.distance_m > 0).map((a) => a.local_date)).size;
  return {
    total_m: total,
    perWeek_m: total / activeWeeks,
    perActiveDay_m: total / Math.max(1, activeDays),
    bestMonth: { index: monthIndex, distance_m: months[monthIndex].distance_m },
    bestWeek: bigWeek && bigWeek.distance_m > 0 ? { start: bigWeek.start, distance_m: bigWeek.distance_m, sessions: bigWeek.sessions } : null,
    run, ride, cumulative,
  };
}

export function choosePersona(f) {
  const rules = [
    { key: 'mountain_goat', when: f.climbPerKm >= 18 && f.elevation >= 3000, title: 'The Mountain Goat', line: 'Flat routes? Never heard of them. You went up whenever you could.' },
    { key: 'metronome', when: f.activeWeekShare >= 0.85 && f.sessions >= 40, title: 'The Metronome', line: 'Week after week, you just kept showing up. Consistency is your superpower.' },
    { key: 'early_bird', when: f.share.morning >= 0.55, title: 'The Early Bird', line: 'Most of your sessions were done before the rest of the world had coffee.' },
    { key: 'night_owl', when: f.share.evening + f.share.night >= 0.6, title: 'The Night Owl', line: 'When the day winds down, you wind up. Evenings are your time.' },
    { key: 'weekend_warrior', when: f.weekendShare >= 0.5, title: 'The Weekend Warrior', line: 'Weekdays are for work. Weekends are for big efforts.' },
    { key: 'all_rounder', when: f.sportCount >= 5, title: 'The All-Rounder', line: `${f.sportCount} different sports. You don't do one thing, you do everything.` },
    { key: 'distance_devotee', when: f.topShare >= 0.7, title: 'The Devotee', line: 'You found your sport and you went all in.' },
  ];
  const r = rules.find((x) => x.when);
  return r ? { key: r.key, title: r.title, line: r.line }
    : { key: 'steady_climber', title: 'The Steady Climber', line: 'Not flashy, just forward. One session at a time, you built a year.' };
}

export function buildWrapped({ year, today, activities, prevActivities, earlierRuns = [], daily }) {
  const acts = activities;
  if (!acts.length) return { year, hasData: false };
  const lastDay = today < `${year}-12-31` ? today : `${year}-12-31`;

  const totals = {
    sessions: acts.length,
    duration_s: sum(acts, (a) => a.duration_s),
    distance_m: sum(acts, (a) => a.distance_m),
    elevation_m: sum(acts, (a) => a.elevation_m),
    kcal: sum(acts, (a) => a.kcal),
    active_days: new Set(acts.map((a) => a.local_date)).size,
  };

  // Sports by time spent.
  const bySport = {};
  for (const a of acts) {
    const s = (bySport[a.sport] ||= { sport: a.sport, sessions: 0, duration_s: 0, distance_m: 0, elevation_m: 0 });
    s.sessions += 1;
    s.duration_s += a.duration_s || 0;
    s.distance_m += a.distance_m || 0;
    s.elevation_m += a.elevation_m || 0;
  }
  const topSports = Object.values(bySport)
    .sort((a, b) => b.duration_s - a.duration_s || b.sessions - a.sessions)
    .map((s) => ({ ...s, share: totals.duration_s ? s.duration_s / totals.duration_s : s.sessions / totals.sessions }));

  // Months, weekdays, time of day.
  const months = Array.from({ length: 12 }, () => ({ sessions: 0, duration_s: 0, distance_m: 0 }));
  const weekdays = Array(7).fill(0);
  const times = { morning: 0, afternoon: 0, evening: 0, night: 0 };
  let timed = 0;
  for (const a of acts) {
    const m = months[Number(a.local_date.slice(5, 7)) - 1];
    m.sessions += 1;
    m.duration_s += a.duration_s || 0;
    m.distance_m += a.distance_m || 0;
    weekdays[weekdayOf(a.local_date)] += 1;
    const sl = slot(a.local_time);
    if (sl) { times[sl] += 1; timed += 1; }
  }
  const bestMonthIndex = months.reduce((bi, m, i) => (m.duration_s > months[bi].duration_s ? i : bi), 0);
  const favoriteWeekday = weekdays.indexOf(Math.max(...weekdays));
  const share = Object.fromEntries(Object.entries(times).map(([k, v]) => [k, timed ? v / timed : 0]));
  const favoriteTime = timed ? Object.entries(times).sort((a, b) => b[1] - a[1])[0][0] : null;

  // Longest streak of active days within the year.
  const days = [...new Set(acts.map((a) => dayNum(a.local_date)))].sort((a, b) => a - b);
  let streak = { days: 1, start: iso(days[0]), end: iso(days[0]) };
  for (let i = 0, run = 1, start = days[0]; i < days.length; i++) {
    if (i > 0) {
      if (days[i] === days[i - 1] + 1) run += 1;
      else { run = 1; start = days[i]; }
    }
    if (run > streak.days) streak = { days: run, start: iso(start), end: iso(days[i]) };
  }

  // Biggest week (Monday-start) by time.
  const weeks = new Map();
  for (const a of acts) {
    const n = dayNum(a.local_date);
    const monday = n - weekdayOf(a.local_date);
    const w = weeks.get(monday) || { start: iso(monday), sessions: 0, duration_s: 0, distance_m: 0, days: Array(7).fill(0) };
    w.days[weekdayOf(a.local_date)] += a.duration_s || 0;
    w.sessions += 1;
    w.duration_s += a.duration_s || 0;
    w.distance_m += a.distance_m || 0;
    weeks.set(monday, w);
  }
  const biggestWeek = [...weeks.values()].sort((a, b) => b.duration_s - a.duration_s)[0];
  const firstMonday = dayNum(`${year}-01-01`) - weekdayOf(`${year}-01-01`);
  const weeksElapsed = Math.max(1, Math.floor((dayNum(lastDay) - firstMonday) / 7) + 1);

  // Highlights.
  const routed = acts.filter(countsForRecords);
  const withDistance = routed.filter((a) => a.distance_m > 0);
  const highlights = {
    longest: routed.length ? pickAct(maxBy(routed, (a) => a.duration_s)) : null,
    farthest: withDistance.length ? pickAct(maxBy(withDistance, (a) => a.distance_m)) : null,
    highest: routed.some((a) => a.elevation_m > 0) ? pickAct(maxBy(routed, (a) => a.elevation_m)) : null,
    first: pickAct([...acts].sort((a, b) => a.start_utc - b.start_utc)[0]),
  };

  // Body: start of year vs end of year.
  const series = (metric) => Object.keys(daily).sort()
    .filter((d) => d >= `${year}-01-01` && d <= `${year}-12-31` && daily[d][metric])
    .map((d) => [d, daily[d][metric].value]);
  const body = {};
  const rhr = series('resting_hr');
  if (rhr.length >= 20) {
    body.restingHr = { start: Math.round(mean(rhr.slice(0, 30).map(([, v]) => v))), end: Math.round(mean(rhr.slice(-30).map(([, v]) => v))) };
  }
  const sleep = series('sleep_s');
  if (sleep.length >= 20) body.sleepAvg_s = Math.round(mean(sleep.map(([, v]) => v)));
  const steps = series('steps');
  if (steps.length >= 20) {
    body.stepsTotal = Math.round(steps.reduce((s, [, v]) => s + v, 0));
    body.stepsBestDay = steps.reduce((b, x) => (x[1] > b[1] ? x : b));
  }

  // Compared with the whole previous year (or the same span if this year isn't over).
  let vsLastYear = null;
  if (prevActivities.length) {
    const cut = `${year - 1}${lastDay.slice(4)}`;
    const prev = prevActivities.filter((a) => a.local_date <= cut);
    vsLastYear = {
      sameSpan: lastDay < `${year}-12-31`,
      sessions: prev.length,
      duration_s: sum(prev, (a) => a.duration_s),
      distance_m: sum(prev, (a) => a.distance_m),
      elevation_m: sum(prev, (a) => a.elevation_m),
    };
  }

  const distance = distanceStory(acts, months, weeks);

  const weekendShare = (weekdays[5] + weekdays[6]) / totals.sessions;
  const persona = choosePersona({
    sessions: totals.sessions,
    elevation: totals.elevation_m,
    climbPerKm: totals.distance_m > 0 ? totals.elevation_m / (totals.distance_m / 1000) : 0,
    activeWeekShare: weeks.size / weeksElapsed,
    share,
    weekendShare,
    sportCount: topSports.length,
    topShare: topSports[0]?.share || 0,
  });

  const merged = acts.filter((a) => String(a.sources).includes('apple') && String(a.sources).includes('garmin')).length;
  return {
    year,
    hasData: true,
    complete: lastDay === `${year}-12-31`,
    totals,
    distanceBySport: distanceBySport(acts),
    distance,
    races: raceMilestones(acts, earlierRuns),
    topSports: topSports.slice(0, 5),
    sportCount: topSports.length,
    months,
    bestMonth: { index: bestMonthIndex, ...months[bestMonthIndex] },
    weekdays,
    favoriteWeekday,
    timeOfDay: timed ? { share, favorite: favoriteTime } : null,
    streak,
    biggestWeek,
    activeWeeks: weeks.size,
    weeksElapsed,
    highlights,
    body,
    vsLastYear,
    persona,
    sources: { merged },
  };
}
