// Two training-load cards for the Activities page: Cardio and Muscular.
// Each is a unitless load for the last 7 days, set against your usual week (the average of the four weeks
// before). The optimal range is 80% to 130% of that usual week, and the status uses the names a training
// watch uses. A rule of thumb for pacing, not a measurement of fitness.
import { dayNum } from './streaks.js';
import { exerciseGroups } from './muscles.js';
import { sessionLoad } from './insights.js';

const LIGHT = new Set(['strength', 'yoga', 'pilates', 'stretching']);
const REPS_WHEN_UNKNOWN = 8;

// [last 7 days, the 4 weeks before it], newest first.
function weeks(t, amountOn) {
  const out = Array(5).fill(0);
  for (const [n, v] of amountOn) { const age = t - n; if (age >= 0 && age < 35) out[Math.floor(age / 7)] += v; }
  return out;
}

// This week's load against a usual week.
export function statusFor(value, usual) {
  if (!(usual > 0)) return null;
  const ratio = value / usual;
  return ratio < 0.5 ? 'Detraining' : ratio < 0.8 ? 'Recovery' : ratio < 1 ? 'Maintaining' : ratio <= 1.3 ? 'Productive' : ratio <= 1.5 ? 'Strained' : 'Overreaching';
}

function card(w) {
  const [now, ...before] = w;
  const base = { value: Math.round(now), status: null, usual: null, low: null, high: null, max: Math.max(10, Math.round(now * 1.4)), unit: 'load' };
  // Two weeks with something in them before a "usual" means anything.
  if (before.filter((v) => v > 0).length < 2) return base;
  const usual = before.reduce((s, v) => s + v, 0) / 4;
  const high = usual * 1.3;
  return { ...base, status: statusFor(now, usual), usual: Math.round(usual), low: Math.round(usual * 0.8), high: Math.round(high), max: Math.round(Math.max(now, high) * 1.4) };
}

export function loadCards(activities, sessions, today, maxHr = null) {
  const t = dayNum(today);
  const cardio = weeks(t, activities.filter((a) => !LIGHT.has(a.sport)).map((a) => [dayNum(a.local_date), sessionLoad(a, maxHr)]));
  const muscular = weeks(t, sessions.flatMap((s) => s.sets.filter((x) => exerciseGroups(x.exercise)).map((x) => [dayNum(s.date), (x.sets || 0) * (x.reps > 0 ? x.reps : REPS_WHEN_UNKNOWN)])));
  return { cardio: card(cardio), muscular: card(muscular) };
}
