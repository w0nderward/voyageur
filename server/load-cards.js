// Two training-load cards for the Activities page: Cardio (time spent) and Muscular (hard sets).
// Each compares the last 7 days with the four weeks before them: the usual week is their average and
// the usual range is their lowest and highest. A rule of thumb for pacing, not a measurement of fitness.
import { dayNum } from './streaks.js';
import { exerciseGroups } from './muscles.js';

const r1 = (v) => Math.round(v * 10) / 10;

// [last 7 days, the 4 weeks before it], oldest of those last.
function weeks(t, amountOn) {
  const out = Array(5).fill(0);
  for (const [n, v] of amountOn) { const age = t - n; if (age >= 0 && age < 35) out[Math.floor(age / 7)] += v; }
  return out;
}

export function statusFor(value, usual) {
  if (!(usual > 0)) return null;
  const ratio = value / usual;
  return ratio < 0.6 ? 'Detraining' : ratio < 0.85 ? 'Easing off' : ratio <= 1.15 ? 'Maintaining' : ratio <= 1.4 ? 'Building' : 'Overreaching';
}

function card(w, scale = 1) {
  const [now, ...before] = w;
  const active = before.filter((v) => v > 0);
  // Two weeks with something in them before a "usual" means anything.
  if (active.length < 2) return { value: r1(now * scale), status: null, low: null, high: null, usual: null };
  const usual = before.reduce((s, v) => s + v, 0) / 4;
  return { value: r1(now * scale), status: statusFor(now, usual), usual: r1(usual * scale), low: r1(Math.min(...before) * scale), high: r1(Math.max(...before) * scale) };
}

export function loadCards(activities, sessions, today) {
  const t = dayNum(today);
  const time = weeks(t, activities.map((a) => [dayNum(a.local_date), a.duration_s || 0]));
  const sets = weeks(t, sessions.flatMap((s) => s.sets.filter((x) => exerciseGroups(x.exercise)).map((x) => [dayNum(s.date), x.sets || 0])));
  return { cardio: { ...card(time, 1 / 3600), unit: 'h' }, muscular: { ...card(sets), unit: 'sets' } };
}
