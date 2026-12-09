// Any stretch of days at a glance, set against the stretch of the same length just before it.
import { dayNum, iso } from './streaks.js';

const sum = (xs, f) => xs.reduce((s, x) => s + (f(x) || 0), 0);
const totals = (list) => ({ sessions: list.length, distance_m: sum(list, (a) => a.distance_m), duration_s: sum(list, (a) => a.duration_s), elevation_m: sum(list, (a) => a.elevation_m), active_days: new Set(list.map((a) => a.local_date)).size });
const pick = (a) => (a ? { id: a.id, date: a.local_date, sport: a.sport, name: a.name, distance_m: a.distance_m, duration_s: a.duration_s, elevation_m: a.elevation_m } : null);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const real = (d) => DATE.test(d || '') && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && iso(dayNum(d)) === d;

// Reads and checks ?from=&to=. The end cannot be in the future; a start before the first activity is moved up to it.
export function parseRange(from, to, today, first) {
  if (!real(from) || !real(to)) return { error: 'Choose a start and end date' };
  if (from < '1990-01-01') from = '1990-01-01';
  if (to > today) to = today;
  if (from > to) return { error: 'The start cannot be after the end' };
  if (dayNum(to) - dayNum(from) > 366 * 40) return { error: 'Choose a range of up to 40 years' };
  const asked = from;
  if (first && from < first) from = first <= to ? first : to;
  return { from, to, trimmed: asked !== from };
}

export function rangeReview(activities, from, to, today, unitOverride) {
  const start = dayNum(from);
  const days = dayNum(to) - start + 1;
  const inside = (list, a, b) => list.filter((x) => x.local_date >= a && x.local_date <= b);
  const acts = inside(activities, from, to);
  const first = activities.reduce((m, a) => (!m || a.local_date < m ? a.local_date : m), null);
  // The stretch before it, as long as there is anything earlier than this stretch to compare with.
  const prevFrom = iso(start - days);
  const prevTo = iso(start - 1);
  const prev = first && first < from ? { from: prevFrom, to: prevTo, ...totals(inside(activities, prevFrom, prevTo)) } : null;

  // Bars: one per day for short stretches, per week for a few months, per month beyond that.
  const unit = ['day', 'week', 'month'].includes(unitOverride) ? unitOverride : days <= 62 ? 'day' : days <= 400 ? 'week' : 'month';
  const keyOf = (date) => {
    if (unit === 'day') return date;
    if (unit === 'month') return `${date.slice(0, 7)}-01`;
    const n = dayNum(date);
    return iso(n - ((new Date(n * 86400_000).getUTCDay() + 6) % 7));
  };
  const buckets = new Map();
  const step = (k) => {
    if (unit === 'day') return iso(dayNum(k) + 1);
    if (unit === 'week') return iso(dayNum(k) + 7);
    const d = new Date(`${k}T00:00:00Z`);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
  };
  for (let k = keyOf(from); k <= to; k = step(k)) buckets.set(k, { start: k, sessions: 0, distance_m: 0, duration_s: 0 });
  for (const a of acts) {
    const b = buckets.get(keyOf(a.local_date));
    b.sessions += 1; b.distance_m += a.distance_m || 0; b.duration_s += a.duration_s || 0;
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
  for (let i = 0, run = 0; i < dates.length; i += 1) { run = i && dates[i] === dates[i - 1] + 1 ? run + 1 : 1; streak = Math.max(streak, run); }
  const top = (f) => { const best = acts.reduce((b, a) => ((f(a) || 0) > (f(b) || 0) ? a : b), acts[0]); return best && f(best) > 0 ? pick(best) : null; };
  return {
    from, to, days, unit, complete: to < today, hasData: acts.length > 0,
    totals: totals(acts), prev, buckets: [...buckets.values()],
    sports: Object.values(bySport).sort((a, b) => b.duration_s - a.duration_s || b.sessions - a.sessions),
    streak, highlights: { longest: top((a) => a.duration_s), farthest: top((a) => a.distance_m), climb: top((a) => a.elevation_m) },
  };
}
