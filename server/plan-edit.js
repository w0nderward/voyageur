// Changes to a saved race plan: its start day, running days, level, moved, skipped or lengthened workouts, and rebuilding it.
import { trainingPlan } from './plan.js';
import { parseRaces } from './progress.js';
import { HttpError } from './security.js';
import { dayNum } from './streaks.js';

const bad = (m) => { throw new HttpError(400, m); };
const monday = (n) => n - ((n + 3) % 7);
const REBUILD = ['level', 'run_days', 'long_day', 'start'];

const summary = (plan) => plan && ({
  weeks: plan.weeks.filter((w) => w.phase !== 'earlier').length,
  peak_week_m: Math.max(0, ...plan.weeks.map((w) => w.volume_m)),
  peak_long_m: Math.max(0, ...plan.weeks.map((w) => w.long_m)),
  start: plan.start, level: plan.level, runs_per_week: plan.days,
});

// body: { set?: {level, run_days, long_day, start, moves, skips, edits, marks, notes}, rebuild?: 'future' | 'all', preview?: boolean }
export function editPlan(race, body, { activities, today, units }) {
  const set = body.set && typeof body.set === 'object' ? body.set : {};
  const next = { ...race };
  for (const k of ['level', 'run_days', 'long_day', 'start', 'moves', 'skips', 'edits', 'marks', 'notes', 'effort', 'cross_days', 'extras']) if (k in set) next[k] = set[k];
  const rebuild = body.rebuild === 'all' || body.rebuild === 'future' || REBUILD.some((k) => k in set && JSON.stringify(set[k]) !== JSON.stringify(race[k]));
  const before = trainingPlan(race, activities, today, { units });
  if (!before) bad('That race has passed');
  let saved;
  if (rebuild) {
    const start = next.start || today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || start < today && start !== race.start) bad('Choose a start date from today on');
    if (dayNum(start) > monday(dayNum(race.date)) - 1) bad('Start before the week of the race');
    const mode = body.rebuild === 'all' ? 'all' : 'future';
    const kept = mode === 'all' ? [] : before.weeks.flatMap((w) => w.days).filter((d) => d.type !== 'rest' && d.date < start)
      .map((d) => ({ date: d.date, type: d.type, distance_m: d.distance_m, ...(d.skipped ? { skip: true } : {}), ...(d.marked ? { done: true } : {}) }));
    saved = { ...next, start, built: today, kept, moves: {}, edits: {}, skips: [], marks: [] };
  } else saved = next;
  const [checked] = parseRaces([saved]);
  const after = trainingPlan(checked, activities, today, { units });
  // A move may only land on a day from today until the day before the race. Moves saved earlier whose day
  // has since passed stay as they are; only a move that is new or changed in this edit is checked.
  const was = race.moves && typeof race.moves === 'object' ? race.moves : {};
  for (const [from, to] of Object.entries(checked.moves)) if (to < today && was[from] !== to) bad('Move workouts to today or later');
  return { race: checked, before: summary(before), after: summary(after), rebuilt: rebuild };
}
