// Fetches the file the watch recorded for each Garmin activity and keeps its route, or for a strength
// workout its sets.
// The parser is the same one the browser uses for imported files.
import { parseFit, summarise } from '../public/tracks.js';
import { fitBytes } from './garmin-files.js';
import { setsFromFile } from './garmin-sets.js';
import { parseTrack } from './files.js';
import { now } from './db.js';

// A route and best efforts, or null when the file holds nothing usable.
export async function trackFromFile(buffer, sport) {
  try {
    const bytes = await fitBytes(buffer);
    const s = bytes && summarise({ ...parseFit(bytes), sport });
    if (!s) return null;
    const tidy = (v, min, max) => (v != null && v >= min && v <= max ? v : null);
    return parseTrack({ points: s.points.map((p) => [p[0], p[1], p[2], p[3], tidy(p[4], -1000, 10000), tidy(p[5], 20, 260)]), efforts: s.efforts });
  } catch {
    return null;
  }
}

export function createFileSync({ cfg, db, garmin, log }) {
  const q = {
    // Activities with some distance that have no route yet, newest first.
    routes: db.prepare(`SELECT s.external_id, s.activity_id, a.sport FROM activity_sources s
      JOIN activities a ON a.id = s.activity_id
      LEFT JOIN source_tracks t ON t.activity_id = a.id AND t.source = 'garmin'
      LEFT JOIN activity_tracks m ON m.activity_id = a.id AND m.source = 'garmin'
      LEFT JOIN route_tries r ON r.user_id = s.user_id AND r.external_id = s.external_id
      WHERE s.user_id = ? AND s.source = 'garmin' AND a.distance_m > 0 AND t.activity_id IS NULL AND m.activity_id IS NULL AND COALESCE(r.tries, 0) < 3
      ORDER BY a.start_utc DESC`),
    addRoute: db.prepare(`INSERT OR IGNORE INTO activity_tracks (activity_id, user_id, points, efforts, updated_at, source) VALUES (?,?,?,?,?,'garmin')`),
    addSrcRoute: db.prepare(`INSERT OR IGNORE INTO source_tracks (activity_id, user_id, source, points, efforts, updated_at) VALUES (?,?,'garmin',?,?,?)`),
    routeTried: db.prepare('INSERT INTO route_tries (user_id, external_id, tries) VALUES (?,?,?) ON CONFLICT(user_id, external_id) DO UPDATE SET tries = tries + excluded.tries'),
    // Strength workouts whose file has not been read yet. One that was read is never read again, so a
    // session the person deletes stays deleted.
    strength: db.prepare(`SELECT s.external_id, a.local_date FROM activity_sources s
      JOIN activities a ON a.id = s.activity_id
      LEFT JOIN set_tries r ON r.user_id = s.user_id AND r.external_id = s.external_id
      WHERE s.user_id = ? AND s.source = 'garmin' AND a.sport = 'strength' AND a.hidden = 0 AND COALESCE(r.tries, 0) < 3
      ORDER BY a.start_utc DESC`),
    sessions: db.prepare('SELECT data FROM strength WHERE user_id = ? ORDER BY date, id'),
    addSets: db.prepare('INSERT OR IGNORE INTO strength (user_id, date, data, created_at, external_id) VALUES (?,?,?,?,?)'),
    setsTried: db.prepare('INSERT INTO set_tries (user_id, external_id, tries) VALUES (?,?,?) ON CONFLICT(user_id, external_id) DO UPDATE SET tries = tries + excluded.tries'),
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const idOf = (w) => w.external_id.replace(/^ga_/, '');

  // Downloads the file of each wanted activity. `keep` stores what it finds and says whether it did.
  async function drain(userId, apiKey, wanted, tried, keep) {
    let added = 0;
    let done = 0;
    let failures = 0;
    let problem = null;
    for (const w of wanted.slice(0, cfg.garminRoutesPerSync)) {
      await sleep(cfg.garminPauseMs);
      let file;
      try {
        file = await garmin.file(userId, apiKey, idOf(w));
      } catch (e) {
        problem = e.message;
        // Being refused or throttled applies to every file, so stop and try again at the next sync.
        if (e.status === 429 || e.status >= 502 || !e.status) break;
        tried.run(userId, w.external_id, 1);
        if (++failures >= 5) break;
        continue;
      }
      failures = 0;
      done += 1;
      const kept = file ? await keep(w, file) : false;
      if (kept) added += 1;
      if (!kept || tried === q.setsTried) tried.run(userId, w.external_id, 3);
    }
    if (problem) log.warn(`garmin files user=${userId}: ${problem}`);
    return { added, left: wanted.length - done, problem };
  }

  const say = (wanted, r, one, many) => (wanted.length
    ? `${r.added} ${r.added === 1 ? one : many} added${r.left ? `, ${r.left} still to fetch` : ''}${r.problem ? ` (last problem: ${r.problem})` : ''}` : '');

  async function routes(userId, apiKey) {
    const wanted = q.routes.all(userId);
    const r = await drain(userId, apiKey, wanted, q.routeTried, async (w, file) => {
      const track = await trackFromFile(file, w.sport);
      if (!track) return false;
      const args = [w.activity_id, userId, JSON.stringify(track.points), JSON.stringify(track.efforts), now()];
      q.addRoute.run(...args);
      return q.addSrcRoute.run(...args).changes > 0;
    });
    return say(wanted, r, 'route', 'routes');
  }

  async function strength(userId, apiKey) {
    const wanted = q.strength.all(userId);
    // Names the person has given exercises carry over to the next import.
    const known = new Map();
    for (const row of wanted.length ? q.sessions.all(userId) : []) for (const x of JSON.parse(row.data).sets) if (x.code) known.set(x.code, x.exercise);
    const r = await drain(userId, apiKey, wanted, q.setsTried, async (w, file) => {
      const sets = await setsFromFile(file, known);
      return sets.length > 0 && q.addSets.run(userId, w.local_date, JSON.stringify({ notes: '', sets }), now(), w.external_id).changes > 0;
    });
    return say(wanted, r, 'strength workout', 'strength workouts');
  }

  return async (userId, apiKey) => [await routes(userId, apiKey), await strength(userId, apiKey)].filter(Boolean).join('. ');
}
