// Step, sleep and weekly workout streaks, and the time off (rest, illness, injury) that protects them.
import { HttpError } from './security.js';

const DAY = 86400_000;
export const dayNum = (d) => Math.floor(Date.parse(`${d}T00:00:00Z`) / DAY);
export const iso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const monday = (n) => n - ((n + 3) % 7); // 1970-01-01 was a Thursday

export const OFF_KINDS = ['rest', 'illness', 'injury'];

// The sleep goal used everywhere (scores, rings, Journal measures, streaks) when the person has not set one.
export const SLEEP_GOAL_H = 7.5;
export const sleepGoalOf = (settings) => (Number.isFinite(settings?.sleepGoalH) && settings.sleepGoalH > 0 ? settings.sleepGoalH : SLEEP_GOAL_H);

export function parseTimeOff(list) {
  const bad = (m) => { throw new HttpError(400, m); };
  if (!Array.isArray(list) || list.length > 200) bad('Keep up to 200 entries');
  return list.map((x) => {
    const date = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(dayNum(d)) && iso(dayNum(d)) === d ? d : bad('Enter both dates'));
    const from = date(String(x?.from));
    const to = date(String(x?.to));
    if (to < from || dayNum(to) - dayNum(from) > 366) bad('The end date must be on or after the start, within a year');
    if (!OFF_KINDS.includes(x.kind)) bad('Choose rest, illness or injury');
    return { from, to, kind: x.kind, note: String(x.note || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200) };
  }).sort((a, b) => b.from.localeCompare(a.from));
}

export function offDays(list = []) {
  const out = new Map();
  for (const x of list) for (let n = dayNum(x.from); n <= dayNum(x.to); n++) out.set(n, x.kind);
  return out;
}

// Consecutive days that reached the goal. Today only counts once it gets there, so an unfinished day
// never breaks a streak. If yesterday has not synced yet, the streak waits for it. Time off neither
// breaks a streak nor adds to it.
export function dayStreak(daily, metric, goal, today, timeOff) {
  const values = new Map(Object.entries(daily).filter(([, v]) => v[metric]?.value != null).map(([d, v]) => [dayNum(d), Math.round(v[metric].value)]));
  const t = dayNum(today);
  const recorded = [...values.keys()].filter((n) => n <= t).sort((a, b) => a - b);
  if (!goal && !recorded.length) return null;
  const off = offDays(timeOff);
  const out = {
    goal: goal || null,
    today: values.get(t) ?? null,
    lastDate: recorded.length ? iso(recorded[recorded.length - 1]) : null,
    days: Array.from({ length: 14 }, (_, i) => ({ date: iso(t - 13 + i), value: values.get(t - 13 + i) ?? null, off: off.get(t - 13 + i) ?? null })),
  };
  if (!goal) return out;
  const met = (n) => values.get(n) >= goal;
  const waiting = !values.has(t) && !values.has(t - 1) && values.has(t - 2);
  let current = 0;
  for (let n = met(t) ? t : waiting ? t - 2 : t - 1; recorded.length && n >= recorded[0]; n--) {
    if (met(n)) current += 1;
    else if (!off.has(n)) break;
  }
  let best = 0;
  let bestEnd = null;
  let run = 0;
  for (let n = recorded[0] ?? t + 1; n <= t; n++) {
    if (met(n)) { run += 1; if (run > best) { best = run; bestEnd = n; } } else if (!off.has(n) && n !== t) run = 0;
  }
  return { ...out, current, waiting: waiting && current > 0, offToday: off.get(t) ?? null, best, bestEnd: bestEnd === null ? null : iso(bestEnd) };
}

export const stepStreak = (daily, goal, today, timeOff) => dayStreak(daily, 'steps', goal, today, timeOff);

// Strava's weekly streak: consecutive Monday to Sunday weeks with at least one activity of 60 seconds or
// more, whatever the sport. The weekly goal does not change it. The week in progress never breaks the
// streak, and a week with four or more days off is excused. `goal` and `thisWeek` are for the goal ring.
export function weekStreak(activities, goal, today, timeOff) {
  const counts = new Map();
  const qualifying = new Set();
  for (const a of activities) {
    const w = monday(dayNum(a.local_date));
    counts.set(w, (counts.get(w) || 0) + 1);
    if (!(a.duration_s < 60)) qualifying.add(w);
  }
  const thisWeek = monday(dayNum(today));
  const off = offDays(timeOff);
  const excused = (w) => Array.from({ length: 7 }, (_, i) => off.has(w + i)).filter(Boolean).length >= 4;
  const first = qualifying.size ? Math.min(...qualifying) : thisWeek;
  let best = 0;
  let run = 0;
  for (let w = first; w <= thisWeek; w += 7) {
    if (qualifying.has(w)) { run += 1; best = Math.max(best, run); } else if (!excused(w) && w !== thisWeek) run = 0;
  }
  return { goal: goal || null, thisWeek: counts.get(thisWeek) || 0, current: run, best };
}
