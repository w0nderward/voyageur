// How long a workout takes to recover from, and the effort that fits today's Recovery. Rules of thumb,
// not measurements: a bigger session needs longer, sleep, naps and relaxing things take some of it off, and being
// ill, sore or injured adds some. What you do afterwards can shave at most about a third off, and the estimate
// only ever uses what has already happened, so it shortens as you sleep and rest.
import { dayNum, iso, SLEEP_GOAL_H } from './streaks.js';
import { sessionLoad } from './insights.js';

const clip = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const HOUR = 3600;

// Hours a workout needs before the body is back to normal, from its load (minutes at your usual effort).
// An easy hour is about 16 hours, a long hard day about two days, and the most is about 60.
export const baseHours = (load) => (load > 0 ? Math.round(62 * (1 - Math.exp(-load / 200))) : 0);

export const SLEEP_CREDIT = { good: 5, fair: 2 }; // hours off for a night that met the goal, or came close
export const NAP_CREDIT = 2;
export const REST_CREDIT = 1.5; // each of the habits below, up to REST_MAX in a day
export const REST_MAX = 4;
export const REST_HABITS = { stretching: 'Stretching or mobility', meditation: 'Meditation', sauna: 'Sauna', cold_plunge: 'Cold plunge', massage: 'Massage or foam rolling' };
export const MOST_OFF = 0.35; // share of the estimate that rest can take off
export const MOST_ADDED = 0.5; // share that being unwell can add

// One workout. `daily` maps a date to the day's readings (sleep is dated the morning you woke),
// `journal` maps a date to the habits logged (or is null), `today` is the local date and `now` the time in seconds.
export function workoutRecovery(a, { daily, journal = null, today, now, maxHr, goalH = SLEEP_GOAL_H }) {
  const load = sessionLoad(a, maxHr);
  const base = baseHours(load);
  if (!base) return null;
  const start = dayNum(a.local_date);
  const last = Math.min(dayNum(today), start + Math.ceil(base / 24) + 1);
  let sleep = 0;
  let nap = 0;
  let rest = 0;
  let unwell = 0;
  const notes = [];
  for (let n = start; n <= last; n++) {
    const date = iso(n);
    const h = journal?.[date] || null;
    if (n > start) {
      const s = daily?.[date]?.sleep_s?.value;
      if (s != null) sleep += s >= goalH * HOUR * 0.95 ? SLEEP_CREDIT.good : s >= goalH * HOUR * 0.8 ? SLEEP_CREDIT.fair : 0;
    }
    if (!h) continue;
    if (h.nap) nap += NAP_CREDIT;
    rest += Math.min(REST_MAX, Object.keys(REST_HABITS).filter((k) => h[k]).length * REST_CREDIT);
    if (h.ill) unwell += 6;
    if (h.injury) unwell += 3;
    if (typeof h.soreness === 'number' && h.soreness >= 4) unwell += 3;
  }
  const credit = Math.min(base * MOST_OFF, sleep + nap + rest);
  const added = Math.min(base * MOST_ADDED, unwell);
  const hours = Math.max(0, Math.round(base - credit + added));
  if (sleep) notes.push('sleep');
  if (nap) notes.push('a nap');
  if (rest) notes.push('rest');
  const readyAt = a.end_utc + hours * HOUR;
  return {
    hours, base, readyAt, done: now >= readyAt,
    left: Math.max(0, Math.round((readyAt - now) / HOUR)),
    off: Math.round(credit), added: Math.round(added), notes,
  };
}

// When you are ready for another hard day: the workout that needs longest sets the clock and earlier ones from
// the last few days add a little on top. Nothing when everything is already recovered.
// `recent` is how many workouts the last few days held, so a page can say nothing when there were none.
export function readyClock(activities, ctx) {
  const t = dayNum(ctx.today);
  const lately = activities.filter((a) => dayNum(a.local_date) >= t - 3 && a.local_date <= ctx.today);
  const open = lately.map((a) => workoutRecovery(a, ctx)).filter((r) => r && !r.done);
  if (!open.length) return { hours: 0, readyAt: 0, recent: lately.length };
  // Worked out from the workouts' own ready times, not from the clock, so the time is the same on every
  // request and the hours left count down by themselves.
  const ends = open.map((r) => r.readyAt);
  const top = Math.max(...ends);
  const from = Math.min(...ends);
  const extra = 0.35 * ends.reduce((sum, x) => sum + (x - from), 0) - 0.35 * (top - from);
  const readyAt = Math.round(Math.min(top + extra, top + 96 * HOUR) / 60) * 60;
  return { hours: Math.max(0, Math.round((readyAt - ctx.now) / HOUR)), readyAt, recent: lately.length };
}

// The effort that suits today's Recovery (0 to 100) on the same 0 to 10 scale as Strain.
const BANDS = [
  [80, 7, 10, 'Go for it'], [67, 6, 8.5, 'A solid day'], [50, 4.5, 7, 'Steady'], [34, 3, 5.5, 'Take it easy'], [0, 0, 3, 'Rest and recover'],
];
export function strainTarget(recoveryScore, strain) {
  if (recoveryScore == null) return null;
  const [, low, high, label] = BANDS.find(([min]) => recoveryScore >= min);
  const state = strain < low ? 'below' : strain <= high ? 'in' : 'above';
  return { low, high, label, state, left: Math.round(clip(low - strain, 0, 10) * 10) / 10 };
}
