// Three daily rings: Move (workout minutes), Strain (reach the effort that suits today's Recovery) and Steps.
export const MOVE_DEFAULT_MIN = 30;
export const STEPS_DEFAULT = 10000;
const STRAIN_FALLBACK = 4; // when there is not enough to work out Recovery

// The three rings for one day. `strain` is that day's strain value and `target` its strainTarget (or null).
export function ringsFor({ activities, daily, date, strain, target, settings = {} }) {
  const minutes = Math.round(activities.filter((a) => a.local_date === date).reduce((s, a) => s + (a.duration_s || 0), 0) / 60);
  const moveGoal = settings.moveGoalMin || MOVE_DEFAULT_MIN;
  const stepGoal = settings.stepGoal || STEPS_DEFAULT;
  // A rest-day target is low, so the ring never asks for less than a little effort.
  const strainGoal = target ? Math.max(2, target.low) : STRAIN_FALLBACK;
  const steps = Math.round(daily?.[date]?.steps?.value || 0);
  // pct 1 is closed, 2 is a second lap, and so on up to 10.
  const rings = [
    { id: 'move', label: 'Move', value: minutes, goal: moveGoal, unit: 'min' },
    { id: 'strain', label: 'Strain', value: Math.round((strain || 0) * 10) / 10, goal: Math.round(strainGoal * 10) / 10, unit: '' },
    { id: 'steps', label: 'Steps', value: steps, goal: stepGoal, unit: 'steps' },
  ].map((r) => ({ ...r, pct: r.goal ? Math.min(10, r.value / r.goal) : 0, closed: r.goal > 0 && r.value >= r.goal }));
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
