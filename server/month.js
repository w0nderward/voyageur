// Month in review: one calendar month of a person's activities, set against the month before.
import { dayNum, iso } from './streaks.js';

const sum = (xs, f) => xs.reduce((s, x) => s + (f(x) || 0), 0);
const monthOf = (ym) => ({ start: dayNum(`${ym}-01`), days: new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate() });
const prevMonth = (ym) => { const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 2, 1)); return d.toISOString().slice(0, 7); };
const totals = (list) => ({ sessions: list.length, distance_m: sum(list, (a) => a.distance_m), duration_s: sum(list, (a) => a.duration_s), elevation_m: sum(list, (a) => a.elevation_m), active_days: new Set(list.map((a) => a.local_date)).size });
const pick = (a) => (a ? { id: a.id, date: a.local_date, sport: a.sport, name: a.name, distance_m: a.distance_m, duration_s: a.duration_s, elevation_m: a.elevation_m } : null);

export const validMonth = (ym, today) => /^\d{4}-(0[1-9]|1[0-2])$/.test(ym || '') && ym >= '1990-01' && ym <= today.slice(0, 7);

export function monthReview(activities, ym, today) {
  const { start, days } = monthOf(ym);
  const last = ym === today.slice(0, 7) ? Math.min(days, dayNum(today) - start + 1) : days; // days of the month that have happened
  const inMonth = (list, m) => list.filter((a) => a.local_date.startsWith(m));
  const acts = inMonth(activities, ym);
  const before = prevMonth(ym);
  // The month before, over the same number of days when this month is not over yet.
  const prevStart = monthOf(before).start;
  const prev = inMonth(activities, before).filter((a) => last === days || dayNum(a.local_date) - prevStart < last);

  const byDay = Array.from({ length: days }, () => ({ sessions: 0, distance_m: 0, duration_s: 0 }));
  for (const a of acts) {
    const d = byDay[dayNum(a.local_date) - start];
    d.sessions += 1; d.distance_m += a.distance_m || 0; d.duration_s += a.duration_s || 0;
  }
  const weeks = [];
  for (let i = 0; i < days; i += 1) {
    const dow = (new Date((start + i) * 86400_000).getUTCDay() + 6) % 7;
    if (i === 0 || dow === 0) weeks.push({ start: iso(start + i), sessions: 0, distance_m: 0, duration_s: 0 });
    const w = weeks.at(-1);
    w.sessions += byDay[i].sessions; w.distance_m += byDay[i].distance_m; w.duration_s += byDay[i].duration_s;
  }
  const bySport = {};
  for (const a of acts) {
    const s = (bySport[a.sport] ||= { sport: a.sport, sessions: 0, distance_m: 0, duration_s: 0, elevation_m: 0 });
    s.sessions += 1; s.distance_m += a.distance_m || 0; s.duration_s += a.duration_s || 0; s.elevation_m += a.elevation_m || 0;
    if (a.kind) {
      const k = ((s.kinds ||= {})[a.kind] ||= { sessions: 0, distance_m: 0, duration_s: 0, elevation_m: 0 });
      k.sessions += 1; k.distance_m += a.distance_m || 0; k.duration_s += a.duration_s || 0; k.elevation_m += a.elevation_m || 0;
    }
  }
  const dates = [...new Set(acts.map((a) => dayNum(a.local_date)))].sort((a, b) => a - b);
  let streak = 0;
  for (let i = 0, run = 0; i < dates.length; i++) { run = i && dates[i] === dates[i - 1] + 1 ? run + 1 : 1; streak = Math.max(streak, run); }
  const top = (f) => { const best = acts.reduce((b, a) => ((f(a) || 0) > (f(b) || 0) ? a : b), acts[0]); return best && f(best) > 0 ? pick(best) : null; };
  return {
    month: ym, days, elapsed: last, complete: last === days, hasData: acts.length > 0,
    totals: totals(acts), prev: { month: before, sameSpan: last < days, ...totals(prev) },
    byDay, weeks, sports: Object.values(bySport).sort((a, b) => b.duration_s - a.duration_s || b.sessions - a.sessions),
    activeDates: dates.map((n) => iso(n)), streak,
    highlights: { longest: top((a) => a.duration_s), farthest: top((a) => a.distance_m), climb: top((a) => a.elevation_m) },
  };
}
