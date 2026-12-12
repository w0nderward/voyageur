// Gear mileage. An item counts every activity from its "added on" day (until it is retired) that fits its
// activity type: a sport such as 'run', or one kind of it such as 'run:trail'. Shoes are the exception: a session
// goes to one pair only, so two pairs in rotation do not both claim it: a pair for that kind of session first, then
// the pair started most recently.
import { randomBytes } from 'node:crypto';
import { SPORTS as ALL_SPORTS, KINDS } from './sports.js';

export const CATEGORIES = ['shoes', 'bike', 'watch', 'other'];
const fits = (type, a) => { const [sp, kind] = type.split(':'); return a.sport === sp && (!kind || a.kind === kind); };
const validType = (t) => typeof t === 'string' && (() => { const [sp, kind] = t.split(':'); return ALL_SPORTS.includes(sp) && (!kind || !!KINDS[sp]?.[kind]); })();
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const bad = (m) => Object.assign(new Error(m), { status: 400 });

export function parseShoes(list) {
  if (!Array.isArray(list) || list.length > 30) throw bad('Up to 30 pairs');
  return list.map((s) => {
    const name = typeof s?.name === 'string' ? s.name.replace(/[\u0000-\u001f]/g, '').trim() : '';
    if (!name || name.length > 40) throw bad('Give each pair a name up to 40 characters');
    const type = s.type ?? s.sport;
    if (!validType(type)) throw bad('Choose an activity type');
    const category = CATEGORIES.includes(s.category) ? s.category : 'shoes';
    if (!DAY.test(s.from) || Number.isNaN(Date.parse(s.from))) throw bad('Choose the day you started using it');
    if (s.to != null && (!DAY.test(s.to) || s.to < s.from)) throw bad('The last day cannot be before the first');
    const limit = s.limit_m == null ? null : Number(s.limit_m);
    if (limit !== null && !(limit >= 50_000 && limit <= 20_000_000)) throw bad('Choose a limit from 50 to 20,000 km');
    const id = /^[0-9a-f]{8}$/.test(s.id || '') ? s.id : randomBytes(4).toString('hex');
    return { id, name, category, type, sport: type.split(':')[0], from: s.from, to: s.to || null, limit_m: limit, parts: parseParts(s.parts, s.from) };
  });
}

// Parts of one item, such as a chain or a cassette: each has its own limit and counts from the day it was fitted.
export function parseParts(list, itemFrom) {
  if (list == null) return [];
  if (!Array.isArray(list) || list.length > 8) throw bad('Up to 8 parts per item');
  return list.map((p) => {
    const name = typeof p?.name === 'string' ? p.name.replace(/[\u0000-\u001f]/g, '').trim() : '';
    if (!name || name.length > 40) throw bad('Give each part a name up to 40 characters');
    const from = p.from || itemFrom;
    if (!DAY.test(from) || Number.isNaN(Date.parse(from))) throw bad('Choose the day the part was fitted');
    const limit = Number(p.limit_m);
    if (!(limit >= 50_000 && limit <= 20_000_000)) throw bad('Choose a limit from 50 to 20,000 km');
    const id = /^[0-9a-f]{8}$/.test(p.id || '') ? p.id : randomBytes(4).toString('hex');
    return { id, name, from, limit_m: limit };
  });
}

export function shoeMileage(shoes, activities) {
  const used = new Map(shoes.map((s) => [s.id, { m: 0, n: 0, last: null, days: [] }]));
  for (const a of activities) {
    if (!a.distance_m) continue;
    const open = shoes.filter((s) => s.from <= a.local_date && (!s.to || a.local_date <= s.to) && fits(s.type || s.sport, a));
    // A pair for this kind of session (trail shoes for a trail run) comes before a pair for the sport in general.
    const exact = (s) => ((s.type || s.sport).includes(':') ? 0 : 1);
    const newest = open.filter((s) => (s.category || 'shoes') === 'shoes').sort((x, y) => exact(x) - exact(y) || y.from.localeCompare(x.from))[0];
    for (const pick of open.filter((s) => (s.category || 'shoes') !== 'shoes').concat(newest || [])) {
      const u = used.get(pick.id);
      u.m += a.distance_m;
      u.n += 1;
      u.days.push([a.local_date, a.distance_m]);
      if (!u.last || a.local_date > u.last) u.last = a.local_date;
    }
  }
  return shoes.map((s) => {
    const u = used.get(s.id);
    const parts = (s.parts || []).map((p) => ({ ...p, used_m: Math.round(u.days.reduce((t, [d, m]) => (d >= p.from ? t + m : t), 0)) }));
    return { ...s, category: s.category || 'shoes', type: s.type || s.sport, used_m: Math.round(u.m), sessions: u.n, last: u.last, parts };
  });
}
