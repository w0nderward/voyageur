// Checks activities that the browser read from GPX, TCX or FIT files.
import { HttpError } from './security.js';
import { SPORTS } from './sports.js';

const EFFORT_M = { '5k': 5000, '10k': 10000, half: 21097.5, marathon: 42195 };
const bad = () => { throw new HttpError(400, 'That activity file could not be accepted'); };
const num = (v, min, max, optional = true) => {
  if ((v === null || v === undefined) && optional) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) bad();
  return v;
};

export function parseTrack(a) {
  if (!Array.isArray(a.points) || a.points.length < 2 || a.points.length > 1600) bad();
  const points = a.points.map((p) => {
    if (!Array.isArray(p) || p.length !== 6) bad();
    return [num(p[0], 0, 7 * 86400, false), num(p[1], -90, 90), num(p[2], -180, 180), num(p[3], 0, 5_000_000, false), num(p[4], -1000, 10000), num(p[5], 20, 260)];
  });
  const efforts = {};
  for (const [key, metres] of Object.entries(EFFORT_M)) {
    const v = a.efforts?.[key];
    if (v !== undefined) efforts[key] = num(v, (metres / 1000) * 150, 7 * 86400, false);
  }
  return { points, efforts };
}

export function parseFileActivity(a) {
  if (!a || typeof a !== 'object' || !SPORTS.includes(a.sport)) bad();
  const start = Math.round(num(a.start_utc, 0, Date.now() / 1000 + 86400, false));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.local_date) || !/^\d{2}:\d{2}$/.test(a.local_time) || Math.abs(Date.parse(`${a.local_date}T00:00:00Z`) / 1000 - start) > 2 * 86400) bad();
  const elapsed = num(a.elapsed_s, 1, 7 * 86400, false);
  const track = parseTrack(a);
  const name = typeof a.name === 'string' ? a.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120) || null : null;
  return {
    external_id: `f_${start}`,
    rec: {
      start_utc: start, end_utc: start + Math.round(elapsed), local_date: a.local_date, local_time: a.local_time, sport: a.sport, sport_raw: 'file', name,
      duration_s: num(a.duration_s, 1, 7 * 86400, false), distance_m: num(a.distance_m, 0, 2_000_000), elevation_m: num(a.elevation_m, 0, 30_000),
      avg_hr: num(a.avg_hr, 20, 260), kcal: num(a.kcal, 0, 50_000),
    },
    track,
  };
}
