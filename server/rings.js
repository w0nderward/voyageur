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
  return { date, rings, closed: rings.filter((r) => r.closed).length, all: rings.every((r) => r.closed) };
}
