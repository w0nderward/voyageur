// Shoe mileage. Each run goes to the pair started most recently on or before that day and not yet retired.
import { randomBytes } from 'node:crypto';

const SPORTS = ['run', 'walk', 'hike', 'ride'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const bad = (m) => Object.assign(new Error(m), { status: 400 });

export function parseShoes(list) {
  if (!Array.isArray(list) || list.length > 30) throw bad('Up to 30 pairs');
  return list.map((s) => {
    const name = typeof s?.name === 'string' ? s.name.replace(/[\u0000-\u001f]/g, '').trim() : '';
    if (!name || name.length > 40) throw bad('Give each pair a name up to 40 characters');
    if (!SPORTS.includes(s.sport)) throw bad('Choose run, walk, hike or ride');
    if (!DAY.test(s.from) || Number.isNaN(Date.parse(s.from))) throw bad('Choose the day you started using it');
    if (s.to != null && (!DAY.test(s.to) || s.to < s.from)) throw bad('The last day cannot be before the first');
    const limit = s.limit_m == null ? null : Number(s.limit_m);
    if (limit !== null && !(limit >= 50_000 && limit <= 20_000_000)) throw bad('Choose a limit from 50 to 20,000 km');
    const id = /^[0-9a-f]{8}$/.test(s.id || '') ? s.id : randomBytes(4).toString('hex');
    return { id, name, sport: s.sport, from: s.from, to: s.to || null, limit_m: limit };
  });
}

export function shoeMileage(shoes, activities) {
  const used = new Map(shoes.map((s) => [s.id, { m: 0, n: 0, last: null }]));
  for (const a of activities) {
    if (!a.distance_m) continue;
    const pick = shoes.filter((s) => s.sport === a.sport && s.from <= a.local_date && (!s.to || a.local_date <= s.to))
      .sort((x, y) => y.from.localeCompare(x.from))[0];
    if (!pick) continue;
    const u = used.get(pick.id);
    u.m += a.distance_m;
    u.n += 1;
    if (!u.last || a.local_date > u.last) u.last = a.local_date;
  }
  return shoes.map((s) => ({ ...s, used_m: Math.round(used.get(s.id).m), sessions: used.get(s.id).n, last: used.get(s.id).last }));
}
