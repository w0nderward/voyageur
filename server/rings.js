// Three daily rings. They start as Move (workout minutes), Strain (reach the effort that suits today's Recovery) and Steps,
// and each one can be set to any of the options below.
import { REST_HABITS } from './recovery-time.js';
import { SLEEP_GOAL_H } from './streaks.js';
export const MOVE_DEFAULT_MIN = 30;
export const STEPS_DEFAULT = 10000;
const STRAIN_FALLBACK = 4; // when there is not enough to work out Recovery

// Every ring can be any one of these. `kind` tells the app how to show it; values and goals are kept in
// base units (minutes, steps, meters, kcal, grams, a count, hours), and the app converts to miles, feet and so on.
// `low` marks a ring where staying under the goal is the aim (it needs a reading to count).
export const RING_OPTIONS = {
  // Movement
  move: { group: 'Activity', label: 'Move', kind: 'min', def: MOVE_DEFAULT_MIN, about: 'Minutes of workouts' },
  strain: { group: 'Activity', label: 'Strain', kind: 'strain', def: STRAIN_FALLBACK, about: 'Reach the effort that suits today’s Recovery' },
  steps: { group: 'Activity', label: 'Steps', kind: 'steps', def: STEPS_DEFAULT, about: 'Steps for the day' },
  calories_all: { group: 'Activity', label: 'Active calories', kind: 'kcal', def: 500, about: 'Calories burned from moving: your all-day active energy when Garmin, Oura or Apple Health sends it, otherwise the calories from your workouts' },
  distance: { group: 'Activity', label: 'Distance', kind: 'dist', def: 5000, about: 'Distance covered in workouts' },
  workouts: { group: 'Activity', label: 'Workouts', kind: 'count', def: 1, about: 'Number of workouts' },
  active: { group: 'Activity', label: 'Active day', kind: 'count', def: 1, about: 'Any workout at all' },
  longest: { group: 'Activity', label: 'Longest workout', kind: 'min', def: 45, about: 'Your longest single workout, in minutes' },
  variety: { group: 'Activity', label: 'Variety', kind: 'count', def: 2, about: 'Different kinds of workout in a day' },
  climb: { group: 'Activity', label: 'Climb', kind: 'elev', def: 100, about: 'Elevation gained in workouts' },
  strength: { group: 'Activity', label: 'Strength', kind: 'count', def: 1, about: 'Strength sessions' },
  zone: { group: 'Activity', label: 'Hard minutes', kind: 'min', def: 20, about: 'Workout minutes at a hard heart rate (average above 70% of your maximum)' },
  // Body
  sleep: { group: 'Body', label: 'Sleep', kind: 'hours', def: SLEEP_GOAL_H, about: 'Hours slept, against your sleep goal' },
  sleep_score: { group: 'Body', label: 'Sleep score', kind: 'score', def: 80, about: 'Sleep score for the night' },
  recovery: { group: 'Body', label: 'Recovery', kind: 'score', def: 67, about: 'Start the day with a Recovery score at or above your goal' },
  calm: { group: 'Body', label: 'Calm', kind: 'score', def: 40, low: true, about: 'Keep average stress at or under your goal (needs stress data)' },
  weigh: { group: 'Body', label: 'Weigh-in', kind: 'count', def: 1, about: 'Log your weight' },
  // Food
  protein: { group: 'Food', label: 'Protein', kind: 'g', def: 100, about: 'Grams of protein eaten' },
  food: { group: 'Food', label: 'Food log', kind: 'count', def: 1, about: 'Log what you ate' },
  // Habits from the Journal
  water: { group: 'Habits', label: 'Water', kind: 'cups', def: 8, about: 'Cups of water logged in the Journal' },
  meditation: { group: 'Habits', label: 'Meditation', kind: 'count', def: 1, about: 'Meditation ticked in the Journal' },
  rest: { group: 'Habits', label: 'Rest', kind: 'count', def: 1, about: 'Rest habits ticked in the Journal (sauna, stretching…)' },
  journal: { group: 'Habits', label: 'Journal', kind: 'count', def: 1, about: 'Write a Journal entry' },
  caffeine: { group: 'Habits', label: 'Caffeine cutoff', kind: 'count', def: 1, about: 'A Journal entry with no caffeine after 2 pm' },
  alcohol: { group: 'Habits', label: 'Alcohol-free', kind: 'count', def: 1, about: 'A Journal entry with no alcohol' },
  screens: { group: 'Habits', label: 'Screens off', kind: 'count', def: 1, about: 'A Journal entry with no screens before bed' },
};
export const DEFAULT_RINGS = ['move', 'strain', 'steps'];

const round1 = (n) => Math.round(n * 10) / 10;
const sum = (list, f) => list.reduce((n, a) => n + (f(a) || 0), 0);
const has = (entry) => !!(entry && Object.keys(entry).length);
const dailyOf = (daily, date, key) => { const v = daily?.[date]?.[key]?.value; return v == null ? null : v; };
// What each option counts on a day. `sig` holds readings worked out elsewhere: recovery, sleepScore, stress, strength, maxHr.
const READ = {
  move: ({ day }) => Math.round(sum(day, (a) => a.duration_s) / 60),
  strain: ({ strain }) => round1(strain || 0),
  steps: ({ daily, date }) => Math.round(dailyOf(daily, date, 'steps') || 0),
  // All-day active energy already includes workouts, so take the larger of the two rather than adding them.
  calories_all: ({ day, daily, date }) => Math.round(Math.max(dailyOf(daily, date, 'active_kcal') || 0, sum(day, (a) => a.kcal))),
  distance: ({ day }) => Math.round(sum(day, (a) => a.distance_m)),
  workouts: ({ day }) => day.length,
  active: ({ day }) => (day.length ? 1 : 0),
  longest: ({ day }) => Math.round(Math.max(0, ...day.map((a) => a.duration_s || 0)) / 60),
  variety: ({ day }) => new Set(day.map((a) => a.sport)).size,
  climb: ({ day }) => Math.round(sum(day, (a) => a.elevation_m)),
  strength: ({ day, sig }) => Math.max(sig.strength || 0, day.filter((a) => a.sport === 'strength').length),
  zone: ({ day, sig }) => (sig.maxHr ? Math.round(sum(day.filter((a) => a.avg_hr >= 0.7 * sig.maxHr), (a) => a.duration_s) / 60) : 0),
  sleep: ({ daily, date }) => round1((dailyOf(daily, date, 'sleep_s') || 0) / 3600),
  sleep_score: ({ sig }) => sig.sleepScore ?? 0,
  recovery: ({ sig }) => sig.recovery ?? 0,
  calm: ({ sig }) => (sig.stress == null ? null : Math.round(sig.stress)),
  weigh: ({ daily, date }) => (dailyOf(daily, date, 'weight_kg') != null ? 1 : 0),
  protein: ({ daily, date }) => Math.round(dailyOf(daily, date, 'protein_g') || 0),
  food: ({ daily, date }) => (dailyOf(daily, date, 'intake_kcal') > 0 ? 1 : 0),
  // `entry` is that day's habit map from the Journal (habit name to ticked or a number).
  water: ({ entry }) => Number(entry?.water) || 0,
  meditation: ({ entry }) => (entry?.meditation ? 1 : 0),
  rest: ({ entry }) => Object.keys(REST_HABITS).filter((k) => entry?.[k]).length,
  journal: ({ entry }) => (has(entry) ? 1 : 0),
  caffeine: ({ entry }) => (has(entry) && !entry.late_caffeine ? 1 : 0),
  alcohol: ({ entry }) => (has(entry) && !(Number(entry.alcohol) > 0) ? 1 : 0),
  screens: ({ entry }) => (has(entry) && !entry.screens_late ? 1 : 0),
};
const GOAL = {
  move: (st) => st.moveGoalMin,
  steps: (st) => st.stepGoal,
  sleep: (st) => st.sleepGoalH,
  // A rest-day target is low, so the ring never asks for less than a little effort.
  strain: (st, target) => (target ? round1(Math.max(2, target.low)) : STRAIN_FALLBACK),
};

// The settings choice for the three rings, with anything unknown replaced by the usual rings.
export function ringConfig(settings = {}) {
  const set = Array.isArray(settings.rings) ? settings.rings : [];
  return DEFAULT_RINGS.map((fallback, i) => {
    // Workout calories was folded into Active calories.
    const c = set[i]?.metric === 'calories' ? { ...set[i], metric: 'calories_all' } : set[i];
    return c && RING_OPTIONS[c.metric] ? { metric: c.metric, goal: c.goal > 0 ? c.goal : null } : { metric: fallback, goal: null };
  });
}

// The three rings for one day. `strain` is that day's strain value and `target` its strainTarget (or null);
// `entry` is that day's Journal habits and `sig` holds readings such as recovery, sleep score and stress.
export function ringsFor({ activities, daily, date, strain, target, settings = {}, entry = null, sig = {} }) {
  const day = activities.filter((a) => a.local_date === date);
  const rings = ringConfig(settings).map((cfg, slot) => {
    const opt = RING_OPTIONS[cfg.metric];
    const value = READ[cfg.metric]({ day, daily, date, strain, entry, sig });
    const goal = cfg.goal ?? GOAL[cfg.metric]?.(settings, target) ?? opt.def;
    return { id: cfg.metric, slot, label: opt.label, kind: opt.kind, value, goal, custom: cfg.goal != null,
      // 1 is closed, 2 is a second lap, and so on up to 10.
      // A "low" ring (like Calm) closes by staying at or under its goal, and only when there is a reading.
      pct: opt.low ? (value == null ? 0 : value <= goal ? 1 : goal / value) : goal ? Math.min(10, value / goal) : 0,
      closed: opt.low ? value != null && value <= goal : goal > 0 && value >= goal };
  });
  // Each lap past the first (double, triple, quadruple) on a ring is worth a little more, up to three extra laps per ring.
  const extra = rings.reduce((n, r) => n + Math.min(EXTRA_LAPS_MAX, Math.max(0, Math.floor(r.pct + 1e-9) - 1)), 0);
  return { date, rings, closed: rings.filter((r) => r.closed).length, all: rings.every((r) => r.closed), extra };
}

// XP for closing rings: a little for one, more for two, most for all three. Closing all three on days in a row
// multiplies that day's XP by 10% for each earlier day in the run, up to double.
export const RING_XP = [0, 10, 25, 50];
export const EXTRA_LAP_XP = 5;
export const EXTRA_LAPS_MAX = 3;
export const RING_MULT_STEP = 0.1;
export const RING_MULT_MAX = 2;
const dayN = (d) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 86400000);

// `days` is [{ date, closed, extra }]. Returns the XP by date, the total, and the run of all-three days that is still going.
export function ringXp(days, today) {
  const byDate = {}; let total = 0; let run = 0; let prev = null;
  for (const d of [...days].filter((x) => x.closed > 0 || x.extra > 0).sort((a, b) => (a.date < b.date ? -1 : 1))) {
    run = d.closed === 3 ? (prev !== null && dayN(d.date) - prev === 1 ? run + 1 : 1) : 0;
    prev = d.closed === 3 ? dayN(d.date) : null;
    const mult = d.closed === 3 ? Math.min(RING_MULT_MAX, 1 + RING_MULT_STEP * (run - 1)) : 1;
    byDate[d.date] = Math.round(RING_XP[Math.min(3, d.closed)] * mult) + (d.extra || 0) * EXTRA_LAP_XP;
    total += byDate[d.date];
  }
  // A run counts while it reaches today or yesterday (today may still be open).
  const last = prev;
  const t = today ? dayN(today) : null;
  const live = last !== null && (t === null || t - last <= 1) ? run : 0;
  return { byDate, total, run: live, mult: live ? Math.min(RING_MULT_MAX, 1 + RING_MULT_STEP * (live - 1)) : 1 };
}
