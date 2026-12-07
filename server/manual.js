// Checks what a person types when adding or fixing an activity.
import { HttpError } from './security.js';
import { SPORTS, KINDS } from './sports.js';

const bad = (m) => { throw new HttpError(400, m); };
const text = (v, max, label) => {
  if (v === null || v === undefined) return v;
  if (typeof v !== 'string' || v.length > max) bad(`${label} must be text up to ${max} characters`);
  return v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim() || null;
};
const number = (v, min, max, label) => {
  if (v === null || v === undefined) return v;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) bad(`${label} is out of range`);
  return v;
};

// Up to 8 short labels, kept as lower-case letters, digits, spaces and hyphens so they are safe to match on.
export function parseTags(v) {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length > 8) bad('Use up to 8 tags');
  const tags = [...new Set(v.map((t) => (typeof t === 'string' ? t.toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/\s+/g, ' ').trim() : '')))];
  if (tags.some((t) => !t || t.length > 24)) bad('Each tag can be 1 to 24 letters, numbers, spaces or hyphens');
  return tags.length ? tags.join(',') : null;
}

export function parseChanges(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) bad('Nothing to change');
  const out = {
    name: text(b.name, 120, 'Name'),
    notes: text(b.notes, 2000, 'Notes'),
    distance_m: number(b.distance_m, 0, 2_000_000, 'Distance'),
    duration_s: number(b.duration_s, 1, 7 * 86400, 'Time'),
    elevation_m: number(b.elevation_m, 0, 30_000, 'Climb'),
    effort: number(b.effort, 1, 10, 'Effort'),
    reset: b.reset === true,
  };
  if (out.effort != null && !Number.isInteger(out.effort)) bad('Effort must be a whole number from 1 to 10');
  if (b.sport !== undefined) {
    if (b.sport !== null && !SPORTS.includes(b.sport)) bad('Unknown sport');
    out.sport = b.sport;
  }
  if (b.tags !== undefined) out.tags = parseTags(b.tags);
  if (b.kind !== undefined) {
    if (b.kind !== null && !(typeof b.kind === 'string' && Object.values(KINDS).some((k) => k[b.kind]))) bad('Unknown kind');
    if (b.kind && b.sport && !KINDS[b.sport]?.[b.kind]) bad('That kind does not belong to the sport');
    out.kind = b.kind;
  }
  return out;
}

export function parseNewActivity(b) {
  const c = parseChanges(b);
  if (!c.sport) bad('Choose a sport');
  if (!c.duration_s) bad('Enter how long it took');
  const date = String(b.date || '');
  const time = String(b.time || '');
  const wall = Date.parse(`${date}T${time}:00Z`) / 1000;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time) || !Number.isFinite(wall) || new Date(wall * 1000).toISOString().slice(0, 10) !== date) bad('Enter a valid date and time');
  // The browser knows the time zone; it can only be within a day or so of the local clock.
  const start = Number.isInteger(b.start_utc) && Math.abs(b.start_utc - wall) <= 15 * 3600 ? b.start_utc : wall;
  if (start > Date.now() / 1000 + 86400 || date < '1990-01-01') bad('The date must be in the past');
  return {
    rec: {
      start_utc: start, end_utc: start + Math.round(c.duration_s), local_date: date, local_time: time, sport: c.sport, sport_raw: 'manual',
      name: c.name ?? null, duration_s: c.duration_s, distance_m: c.distance_m ?? null, elevation_m: c.elevation_m ?? null, avg_hr: null, kcal: null,
    },
    extra: { notes: c.notes ?? null, effort: c.effort ?? null },
  };
}
