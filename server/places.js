// Features that need a recorded track: heatmap, repeats of a route, segments and weather.
import { HttpError } from './security.js';
import { now } from './db.js';

const metres = (a, b) => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(((b[1] - a[1]) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
};
// Track points are [seconds, lat, lon, metres, elevation, heart rate].
const placed = (points) => points.filter((p) => p[1] != null && p[2] != null);
const ll = (p) => [p[1], p[2]];
const firstFrom = (geo, d) => geo.find((p) => p[3] >= d) || geo[geo.length - 1];

export function thin(points, n) {
  const geo = placed(points);
  const every = Math.max(1, Math.ceil(geo.length / n));
  return geo.filter((_, i) => i % every === 0 || i === geo.length - 1).map(ll);
}

export function sameRoute(a, b) {
  const [x, y] = [placed(a), placed(b)];
  if (x.length < 2 || y.length < 2) return false;
  const len = (g) => g[g.length - 1][3] - g[0][3];
  if (Math.abs(len(x) - len(y)) > len(x) * 0.06) return false;
  return [0, 0.25, 0.5, 0.75, 1].every((f) => metres(ll(firstFrom(x, x[0][3] + f * len(x))), ll(firstFrom(y, y[0][3] + f * len(y)))) <= 200);
}

const SHARES = [0.25, 0.5, 0.75];

export function cutSegment(points, fromM, toM) {
  const part = placed(points).filter((p) => p[3] >= fromM && p[3] <= toM);
  if (part.length < 5) throw new HttpError(400, 'That stretch is too short for this recording');
  const length = part[part.length - 1][3] - part[0][3];
  const line = [part[0], ...SHARES.map((f) => firstFrom(part, part[0][3] + f * length)), part[part.length - 1]];
  return { length_m: Math.round(length), line: line.map(ll), shape: thin(part, 60) };
}

// The fastest time this track covers the segment in the same direction, or null.
export function segmentTime(points, seg) {
  const geo = placed(points);
  const start = seg.line[0];
  const end = seg.line[seg.line.length - 1];
  let best = null;
  for (let i = 0; i < geo.length; i++) {
    if (metres(ll(geo[i]), start) > 75) continue;
    let found = null;
    for (let j = i + 1; j < geo.length; j++) {
      const span = geo[j][3] - geo[i][3];
      if (span > seg.length_m * 1.12) break;
      if (span < seg.length_m * 0.88) continue;
      const off = metres(ll(geo[j]), end);
      if (off <= 75 && (!found || off < found.off)) found = { j, off, span };
    }
    if (!found) continue;
    const along = geo.slice(i, found.j + 1);
    if (!SHARES.every((f, k) => metres(ll(firstFrom(along, geo[i][3] + f * found.span)), seg.line[k + 1]) <= 120)) continue;
    const time = geo[found.j][0] - geo[i][0];
    if (time > 0 && (best === null || time < best)) best = time;
  }
  return best;
}

// The Map page's lines: newest first, at most `most` routes, and fewer points on each the more routes there
// are, so a busy year stays a small download. Positions are rounded to about a metre.
export const MAP_MOST = 400;
const MAP_POINTS = 16000;
export function mapRoutes(rows, { most = MAP_MOST, budget = MAP_POINTS } = {}) {
  const lined = [];
  for (const r of rows) {
    let line = [];
    try { line = r.thin ? JSON.parse(r.thin) : r.points ? thin(JSON.parse(r.points), 120) : []; } catch { line = []; }
    line = line.filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (line.length > 1) lined.push({ r, line });
  }
  const kept = lined.slice(0, most);
  const per = Math.max(24, Math.min(120, Math.floor(budget / Math.max(1, kept.length))));
  const round = (v) => Math.round(v * 1e5) / 1e5;
  return {
    total: lined.length,
    routes: kept.map(({ r, line }) => {
      const every = Math.max(1, Math.ceil((line.length - 1) / per));
      return { id: r.id, sport: r.sport, kind: r.kind || '', name: r.name || null, local_date: r.local_date, local_time: r.local_time || null, distance_m: r.distance_m, duration_s: r.duration_s,
        line: line.filter((_, i) => i % every === 0 || i === line.length - 1).map(([lat, lon]) => [round(lat), round(lon)]) };
    }),
  };
}

export function createPlaces({ db, fetchImpl = fetch, weatherBase = 'https://archive-api.open-meteo.com', forecastBase = 'https://api.open-meteo.com' }) {
  const nowCache = new Map();
  const weekCache = new Map();
  const q = {
    heat: db.prepare(`SELECT a.sport, t.thin FROM activities a JOIN activity_tracks t ON t.activity_id = a.id
      WHERE a.user_id = ? AND a.hidden = 0 AND t.thin IS NOT NULL ORDER BY a.start_utc DESC LIMIT 1000`),
    yearRoutes: db.prepare(`SELECT a.id, a.sport, a.kind, a.name, a.local_date, a.local_time, a.distance_m, a.duration_s, t.thin, CASE WHEN t.thin IS NULL THEN t.points END AS points
      FROM activities a JOIN activity_tracks t ON t.activity_id = a.id WHERE a.user_id = ? AND t.user_id = a.user_id AND a.hidden = 0 AND a.local_date >= ? AND a.local_date <= ?
      ORDER BY a.start_utc DESC, a.id DESC`),
    tracks: db.prepare(`SELECT a.id, a.sport, a.name, a.local_date, a.start_utc, a.duration_s, a.distance_m, t.points FROM activities a
      JOIN activity_tracks t ON t.activity_id = a.id WHERE a.user_id = ? AND a.hidden = 0 ORDER BY a.start_utc DESC`),
    recent: db.prepare('SELECT id, local_date, name, sport FROM activities WHERE user_id = ? AND hidden = 0 AND sport = ? AND id != ? ORDER BY start_utc DESC LIMIT 40'),
    one: db.prepare('SELECT id, sport, start_utc FROM activities WHERE id = ? AND user_id = ? AND hidden = 0'),
    track: db.prepare('SELECT points, weather FROM activity_tracks WHERE activity_id = ? AND user_id = ?'),
    saveWeather: db.prepare('UPDATE activity_tracks SET weather = ? WHERE activity_id = ?'),
    lastGps: db.prepare('SELECT t.points FROM activities a JOIN activity_tracks t ON t.activity_id = a.id WHERE a.user_id = ? AND a.hidden = 0 AND a.start_utc >= ? AND t.gps = 1 ORDER BY a.start_utc DESC LIMIT 1'),
    segments: db.prepare('SELECT * FROM segments WHERE user_id = ? ORDER BY created_at DESC'),
    countSegments: db.prepare('SELECT count(*) AS n FROM segments WHERE user_id = ?'),
    addSegment: db.prepare('INSERT INTO segments (user_id, name, sport, data, created_at) VALUES (?,?,?,?,?) RETURNING id'),
    delSegment: db.prepare('DELETE FROM segments WHERE id = ? AND user_id = ?'),
  };
  const tracks = (userId) => q.tracks.all(userId).map((r) => ({ ...r, points: JSON.parse(r.points) }));
  const own = (userId, id) => {
    const a = q.one.get(id, userId);
    if (!a) throw new HttpError(404, 'Activity not found');
    const t = q.track.get(id, userId);
    return { ...a, points: t ? JSON.parse(t.points) : null };
  };

  return {
    yearMap: (userId, year) => ({ year, ...mapRoutes(q.yearRoutes.all(userId, `${year}-01-01`, `${year}-12-31`)) }),
    heatmap: (userId) => q.heat.all(userId).map((t) => ({ sport: t.sport, points: JSON.parse(t.thin) })).filter((t) => t.points.length > 1),

    related(userId, id) {
      const a = own(userId, id);
      const repeats = a.points ? tracks(userId).filter((t) => t.sport === a.sport && (t.id === a.id || sameRoute(a.points, t.points))) : [];
      return {
        sameRoute: repeats.length > 1 ? repeats.map(({ id: i, local_date, duration_s, distance_m }) => ({ id: i, local_date, duration_s, distance_m, current: i === a.id })) : [],
        others: q.recent.all(userId, a.sport, a.id),
      };
    },

    segments(userId) {
      const all = tracks(userId);
      return q.segments.all(userId).map((s) => {
        const data = JSON.parse(s.data);
        const efforts = all.filter((t) => t.sport === s.sport).flatMap((t) => { const time_s = segmentTime(t.points, data); return time_s === null ? [] : [{ id: t.id, local_date: t.local_date, time_s }]; })
          .sort((a, b) => a.time_s - b.time_s);
        return { id: s.id, name: s.name, sport: s.sport, length_m: data.length_m, shape: data.shape, count: efforts.length, efforts: efforts.slice(0, 10) };
      });
    },

    addSegment(userId, body) {
      const name = String(body.name || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
      if (!name) throw new HttpError(400, 'Name the segment');
      if (!(Number.isFinite(body.from_m) && Number.isFinite(body.to_m) && body.from_m >= 0 && body.to_m - body.from_m >= 200)) throw new HttpError(400, 'A segment is at least 200 metres');
      const a = own(userId, Number(body.activityId) || 0);
      if (!a.points) throw new HttpError(400, 'This activity has no route');
      if (q.countSegments.get(userId).n >= 30) throw new HttpError(400, 'Keep up to 30 segments');
      return q.addSegment.get(userId, name, a.sport, JSON.stringify(cutSegment(a.points, body.from_m, body.to_m)), now()).id;
    },

    removeSegment(userId, id) {
      if (!q.delSegment.run(id, userId).changes) throw new HttpError(404, 'Segment not found');
    },

    // Conditions now, near where you last recorded a route. Only a position rounded to about 10 km is sent.
    async currentWeather(userId, today = Date.now()) {
      const hit = nowCache.get(userId);
      if (hit && today - hit.at < 30 * 60_000) return hit.weather;
      const row = q.lastGps.get(userId, Math.floor(today / 1000) - 90 * 86400);
      const at = row && placed(JSON.parse(row.points))[0];
      if (!at) return null;
      const url = new URL('/v1/forecast', forecastBase);
      url.search = new URLSearchParams({ latitude: at[1].toFixed(1), longitude: at[2].toFixed(1), current: 'temperature_2m,weather_code,is_day', timezone: 'auto' });
      let data;
      try {
        const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) });
        if (!res.ok) throw new Error(String(res.status));
        data = await res.json();
      } catch { return null; }
      const cur = data?.current;
      if (typeof cur?.temperature_2m !== 'number') return null;
      const weather = { temp_c: cur.temperature_2m, code: typeof cur.weather_code === 'number' ? cur.weather_code : null, day: cur.is_day !== 0 };
      nowCache.set(userId, { at: today, weather });
      if (nowCache.size > 500) nowCache.delete(nowCache.keys().next().value);
      return weather;
    },

    // The coming week near where you last recorded a route: the high, the chance of rain and the wind per day.
    async weekAhead(userId, today = Date.now()) {
      const hit = weekCache.get(userId);
      if (hit && today - hit.at < 3 * 3600_000) return hit.days;
      const row = q.lastGps.get(userId, Math.floor(today / 1000) - 90 * 86400);
      const at = row && placed(JSON.parse(row.points))[0];
      if (!at) return null;
      const url = new URL('/v1/forecast', forecastBase);
      url.search = new URLSearchParams({ latitude: at[1].toFixed(1), longitude: at[2].toFixed(1), daily: 'temperature_2m_max,precipitation_probability_max,wind_speed_10m_max,weather_code', forecast_days: '7', timezone: 'auto' });
      let data;
      try {
        const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) });
        if (!res.ok) throw new Error(String(res.status));
        data = await res.json();
      } catch { return null; }
      const d = data?.daily;
      if (!Array.isArray(d?.time)) return null;
      const num = (v) => (typeof v === 'number' ? v : null);
      const days = d.time.map((date, i) => ({ date, high_c: num(d.temperature_2m_max?.[i]), rain_pct: num(d.precipitation_probability_max?.[i]), wind_kmh: num(d.wind_speed_10m_max?.[i]), code: num(d.weather_code?.[i]) }));
      weekCache.set(userId, { at: today, days });
      if (weekCache.size > 500) weekCache.delete(weekCache.keys().next().value);
      return days;
    },

    storedWeather: (userId, id) => { const w = q.track.get(id, userId)?.weather; return w ? JSON.parse(w) : null; },

    // Only the date and a position rounded to about a kilometre are sent to the weather service.
    async fetchWeather(userId, id) {
      const a = own(userId, id);
      const at = a.points && placed(a.points)[0];
      if (!at) throw new HttpError(400, 'This activity has no location');
      const day = new Date(a.start_utc * 1000).toISOString().slice(0, 10);
      const url = new URL('/v1/archive', weatherBase);
      url.search = new URLSearchParams({ latitude: at[1].toFixed(2), longitude: at[2].toFixed(2), start_date: day, end_date: day, hourly: 'temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,weather_code', timezone: 'UTC' });
      let data;
      try {
        const res = await fetchImpl(url, { signal: AbortSignal.timeout(15_000) });
        if (!res.ok) throw new Error(String(res.status));
        data = await res.json();
      } catch { throw new HttpError(502, 'The weather service could not be reached. Try again later.'); }
      const hour = new Date(a.start_utc * 1000).getUTCHours();
      const pick = (k) => data?.hourly?.[k]?.[hour];
      if (typeof pick('temperature_2m') !== 'number') throw new HttpError(404, 'No weather for that day yet. Try again in a few days.');
      const num = (v) => (typeof v === 'number' ? v : null);
      const weather = { temp_c: num(pick('temperature_2m')), humidity: num(pick('relative_humidity_2m')), rain_mm: num(pick('precipitation')), wind_kmh: num(pick('wind_speed_10m')), code: num(pick('weather_code')) };
      q.saveWeather.run(JSON.stringify(weather), a.id);
      return weather;
    },
  };
}
