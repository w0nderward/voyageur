// The Journey: experience points, levels, badges and weekly quests, all worked out from the activities already stored.
// Nothing here is a reason to train through illness or injury: no daily-streak pressure, and every part can be hidden.
import { zonesFromHist } from './insights.js';
import { allBadges, groupFamilies } from './badges.js';

// XP per minute in heart rate zones 1 to 5, and for time spent below zone 1.
const ZONE_XP = [1, 2, 3, 4.5, 6];
const BELOW_XP = 0.5;
// When there is no heart rate: minutes times how hard this kind of workout usually is.
const INTENSITY = { run: 2.5, ride: 2, swim: 2.5, walk: 1.2, hike: 1.8, strength: 2, yoga: 1, row: 2.5, ski: 2, cardio: 2.5, ball: 2.5, other: 1.5 };
const MAX_MINUTES = 240; // a very long session still earns, but not without end

// Effort is the person's own 1 to 10 rating; it replaces the usual figure for the sport.
const intensityOf = (a) => (a.effort >= 1 && a.effort <= 10 ? 0.5 + a.effort * 0.25 : INTENSITY[a.sport] ?? 1.5);

// { xp, method } for one activity. `hist` is the stored { bpm: seconds } histogram and `maxHr` the person's maximum.
export function xpFor(a, { hist = null, maxHr = null } = {}) {
  const total = Math.min(a.duration_s || 0, MAX_MINUTES * 60);
  if (!total) return { xp: 0, method: 'time' };
  if (hist && maxHr) {
    const zones = zonesFromHist(hist, maxHr);
    const inZones = zones.reduce((s, v) => s + v, 0);
    const known = Object.values(hist).reduce((s, v) => s + v, 0);
    // Heart rate that covers most of the workout is trusted; patchy data falls back to the time estimate.
    if (known >= total * 0.6) {
      const scale = Math.min(1, total / Math.max(known, 1));
      const xp = (zones.reduce((s, v, i) => s + v * ZONE_XP[i], 0) + Math.max(0, known - inZones) * BELOW_XP) * scale / 60;
      return { xp: Math.round(xp), method: 'hr' };
    }
  }
  return { xp: Math.round((total / 60) * intensityOf(a)), method: 'time' };
}

// Levels come slowly at first and then take longer: level n starts at 150 x (n-1)^2 XP.
export const levelAt = (xp) => Math.floor(Math.sqrt(Math.max(0, xp) / 150)) + 1;
export function levelInfo(xp) {
  const level = levelAt(xp);
  const from = 150 * (level - 1) ** 2; const to = 150 * level ** 2;
  return { level, xp, from, to, into: xp - from, span: to - from };
}

const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const mondayOf = (d) => { const t = Date.parse(`${d}T00:00:00Z`); return iso(t - ((new Date(t).getUTCDay() + 6) % 7) * 86400_000); };
const addDays = (d, n) => iso(Date.parse(`${d}T00:00:00Z`) + n * 86400_000);

// Longest run of consecutive days with a workout, ending on or before `today`.
function longestStreak(dates) {
  let best = 0; let run = 0; let prev = null;
  for (const d of [...new Set(dates)].sort()) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run); prev = d;
  }
  return best;
}
const season = (d) => [3, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3][Number(d.slice(5, 7)) - 1]; // winter, spring, summer, autumn (by month)

// Each badge reports `at` (the date it was earned, or null) and `value`/`goal` for those with a count to work toward.
const countBadge = (id, name, emoji, desc, goal) => ({ id, name, emoji, desc, goal, test: (acts) => ({ value: acts.length, at: acts[goal - 1]?.local_date ?? null }) });
const singleBadge = (id, name, emoji, desc, pred) => ({ id, name, emoji, desc, test: (acts) => ({ at: acts.find(pred)?.local_date ?? null }) });
const BADGES = [
  countBadge('first', 'First steps', '👟', 'Record your first workout', 1),
  countBadge('ten', 'Getting going', '🔟', 'Record 10 workouts', 10),
  countBadge('fifty', 'Regular', '⭐', 'Record 50 workouts', 50),
  countBadge('hundred', 'Centurion', '💯', 'Record 100 workouts', 100),
  singleBadge('run5k', 'First 5K', '🏃', 'Run 5 km in one go', (a) => a.sport === 'run' && a.distance_m >= 5000),
  singleBadge('run10k', 'Double digits', '🔥', 'Run 10 km in one go', (a) => a.sport === 'run' && a.distance_m >= 10000),
  singleBadge('half', 'Half marathon', '🏅', 'Run 21.1 km in one go', (a) => a.sport === 'run' && a.distance_m >= 21097),
  singleBadge('marathon', 'Marathoner', '🏆', 'Run 42.2 km in one go', (a) => a.sport === 'run' && a.distance_m >= 42195),
  singleBadge('century', 'Century ride', '🚴', 'Ride 100 miles in one go', (a) => a.sport === 'ride' && a.distance_m >= 160934),
  singleBadge('climber', 'Climber', '⛰️', 'Climb 500 m in one workout', (a) => a.elevation_m >= 500),
  singleBadge('early', 'Early bird', '🌅', 'Start a workout before 6 am', (a) => !!a.local_time && a.local_time < '06:00'),
  { id: 'week5', name: 'Big week', emoji: '📅', desc: 'Work out on 5 different days in one week', goal: 5, test: (acts) => {
    const weeks = new Map(); let best = 0; let at = null;
    for (const a of acts) { const w = mondayOf(a.local_date); const s = weeks.get(w) || new Set(); s.add(a.local_date); weeks.set(w, s); if (s.size >= 5 && !at) at = a.local_date; best = Math.max(best, s.size); }
    return { value: best, at };
  } },
  { id: 'streak7', name: 'Seven in a row', emoji: '🔗', desc: 'Work out 7 days in a row (rest days are always fine)', goal: 7, test: (acts) => {
    const dates = [...new Set(acts.map((a) => a.local_date))].sort(); let run = 0; let prev = null; let at = null;
    for (const d of dates) { run = prev && addDays(prev, 1) === d ? run + 1 : 1; prev = d; if (run >= 7 && !at) at = d; }
    return { value: longestStreak(dates), at };
  } },
  { id: 'month100', name: '100-mile month', emoji: '🗓️', desc: 'Cover 100 miles in a calendar month', goal: 160934, test: (acts) => {
    const months = new Map(); let best = 0; let at = null;
    for (const a of acts) { const m = a.local_date.slice(0, 7); const v = (months.get(m) || 0) + (a.distance_m || 0); months.set(m, v); best = Math.max(best, v); if (v >= 160934 && !at) at = a.local_date; }
    return { value: Math.round(best), at };
  } },
  { id: 'variety', name: 'All-rounder', emoji: '🎒', desc: 'Try 5 different kinds of workout', goal: 5, test: (acts) => {
    const seen = new Set(); let at = null;
    for (const a of acts) { seen.add(a.sport); if (seen.size >= 5 && !at) at = a.local_date; }
    return { value: seen.size, at };
  } },
  { id: 'seasons', name: 'Four seasons', emoji: '🍂', desc: 'Work out in winter, spring, summer and autumn', goal: 4, test: (acts) => {
    const seen = new Set(); let at = null;
    for (const a of acts) { seen.add(season(a.local_date)); if (seen.size >= 4 && !at) at = a.local_date; }
    return { value: seen.size, at };
  } },
  { id: 'comeback', name: 'Comeback', emoji: '💪', desc: 'Start again after two weeks away', test: (acts) => {
    for (let i = 1; i < acts.length; i++) if (Date.parse(acts[i].local_date) - Date.parse(acts[i - 1].local_date) >= 14 * 86400_000) return { at: acts[i].local_date };
    return { at: null };
  } },
];

// The legacy single badges above plus every tiered family in badges.js. `activities` carry their XP when they come from the Journey.
export function badgesFor(activities, today) {
  const acts = [...activities].sort((a, b) => a.start_utc - b.start_utc);
  const legacy = BADGES.map(({ id, name, emoji, desc, goal, test }) => {
    const r = test(acts);
    return { id, family: `life.${id}`, name, emoji, desc, period: 'life', cat: 'Milestones', tier: 1, earned_at: r.at, times: r.at ? 1 : 0, now: !!r.at, ...(goal ? { value: Math.min(r.value ?? 0, goal), goal } : {}) };
  });
  return [...legacy, ...allBadges(acts, today)];
}

export const badgeFamilies = (activities, today) => groupFamilies(badgesFor(activities, today));

// Three small goals for the week, set from what the person has actually been doing lately, so they are
// reachable rather than a stretch. A quest done earns bonus XP.
export const QUEST_XP = 75;
const niceKm = (m) => Math.max(10000, Math.round(m / 5000) * 5000);
export function questsFor(activities, weekStart, { planned = 0, xpById = new Map() } = {}) {
  const end = addDays(weekStart, 6);
  const mine = activities.filter((a) => a.local_date >= weekStart && a.local_date <= end);
  const before = activities.filter((a) => a.local_date < weekStart && a.local_date >= addDays(weekStart, -28));
  const weeks = 4;
  const sessions = Math.min(6, Math.max(2, Math.round(before.length / weeks) || 2));
  const distance = niceKm((before.reduce((s, a) => s + (a.distance_m || 0), 0) / weeks) * 1.05);
  const longest = before.reduce((m, a) => Math.max(m, a.duration_s || 0), 0);
  const longMin = Math.max(45, Math.round((longest / 60) * 0.9 / 5) * 5) || 45;
  const days = new Set(mine.map((a) => a.local_date)).size;
  const items = [
    planned > 0
      ? { id: 'plan', label: `Do your ${planned} planned session${planned === 1 ? '' : 's'}`, value: Math.min(days, planned), goal: planned }
      : { id: 'sessions', label: `Work out on ${sessions} days`, value: Math.min(days, sessions), goal: sessions },
    { id: 'distance', label: 'Cover the distance', unit: 'm', value: Math.round(mine.reduce((s, a) => s + (a.distance_m || 0), 0)), goal: distance },
    { id: 'long', label: `One workout of ${longMin} minutes or more`, value: Math.min(Math.round(Math.max(0, ...mine.map((a) => a.duration_s || 0)) / 60), longMin), goal: longMin, unit: 'min' },
  ];
  return items.map((q) => ({ ...q, done: q.value >= q.goal, xp: QUEST_XP }));
}
