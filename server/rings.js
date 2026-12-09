// Three daily rings. They start as Move (workout minutes), Strain (reach the effort that suits today's Recovery) and Steps,
// and each one can be set to any of the options below.
import { REST_HABITS } from './recovery-time.js';
export const MOVE_DEFAULT_MIN = 30;
export const STEPS_DEFAULT = 10000;
const STRAIN_FALLBACK = 4; // when there is not enough to work out Recovery

// Every ring can be any one of these. `kind` tells the app how to show it; values and goals are kept in
// base units (minutes, steps, meters, kcal, a count, hours), and the app converts to miles, feet and so on.
export const RING_OPTIONS = {
  move: { label: 'Move', kind: 'min', def: MOVE_DEFAULT_MIN, about: 'Minutes of workouts' },
  strain: { label: 'Strain', kind: 'strain', def: STRAIN_FALLBACK, about: 'Reach the effort that suits today’s Recovery' },
  steps: { label: 'Steps', kind: 'steps', def: STEPS_DEFAULT, about: 'Steps for the day' },
  distance: { label: 'Distance', kind: 'dist', def: 5000, about: 'Distance covered in workouts' },
  calories: { label: 'Calories', kind: 'kcal', def: 300, about: 'Calories burned in workouts' },
  workouts: { label: 'Workouts', kind: 'count', def: 1, about: 'Number of workouts' },
  climb: { label: 'Climb', kind: 'elev', def: 100, about: 'Elevation gained in workouts' },
  sleep: { label: 'Sleep', kind: 'hours', def: 7.5, about: 'Hours slept, against your sleep goal' },
  rest: { label: 'Rest', kind: 'count', def: 1, about: 'Rest habits ticked in the Journal (sauna, stretching…)' },
  journal: { label: 'Journal', kind: 'count', def: 1, about: 'Write a Journal entry' },
};
export const DEFAULT_RINGS = ['move', 'strain', 'steps'];

const round1 = (n) => Math.round(n * 10) / 10;
// What each option counts on a day, and its goal when you have not set one.
const READ = {
  move: ({ day }) => Math.round(day.reduce((n, a) => n + (a.duration_s || 0), 0) / 60),
  strain: ({ strain }) => round1(strain || 0),
  steps: ({ daily, date }) => Math.round(daily?.[date]?.steps?.value || 0),
  distance: ({ day }) => Math.round(day.reduce((n, a) => n + (a.distance_m || 0), 0)),
  calories: ({ day }) => Math.round(day.reduce((n, a) => n + (a.kcal || 0), 0)),
  workouts: ({ day }) => day.length,
  climb: ({ day }) => Math.round(day.reduce((n, a) => n + (a.elevation_m || 0), 0)),
  sleep: ({ daily, date }) => round1((daily?.[date]?.sleep_s?.value || 0) / 3600),
  // `entry` is that day's habit map from the Journal (habit name to ticked or a number).
  rest: ({ entry }) => Object.keys(REST_HABITS).filter((k) => entry?.[k]).length,
  journal: ({ entry }) => (entry && Object.keys(entry).length ? 1 : 0),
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
    const c = set[i];
    return c && RING_OPTIONS[c.metric] ? { metric: c.metric, goal: c.goal > 0 ? c.goal : null } : { metric: fallback, goal: null };
  });
}

// The three rings for one day. `strain` is that day's strain value and `target` its strainTarget (or null);
// `entry` is that day's Journal habits.
export function ringsFor({ activities, daily, date, strain, target, settings = {}, entry = null }) {
  const day = activities.filter((a) => a.local_date === date);
  const rings = ringConfig(settings).map((cfg, slot) => {
    const opt = RING_OPTIONS[cfg.metric];
    const value = READ[cfg.metric]({ day, daily, date, strain, entry });
    const goal = cfg.goal ?? GOAL[cfg.metric]?.(settings, target) ?? opt.def;
    return { id: cfg.metric, slot, label: opt.label, kind: opt.kind, value, goal, custom: cfg.goal != null,
      // 1 is closed, 2 is a second lap, and so on up to 10.
      pct: goal ? Math.min(10, value / goal) : 0, closed: goal > 0 && value >= goal };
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
