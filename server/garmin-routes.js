// Fetches the file the watch recorded for each Garmin activity and keeps its route, or for a strength
// workout its sets.
// The parser is the same one the browser uses for imported files.
import { parseFit, summarise } from '../public/tracks.js';
import { fitBytes } from './garmin-files.js';
import { setsFromFile, rememberedNames, LEAVE_SETS } from './garmin-sets.js';

const REREAD_HOURS = 48;
const REREADS = 8;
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
    // Strength workouts whose file has not been read yet.
    strength: db.prepare(`SELECT s.external_id, a.local_date FROM activity_sources s
      JOIN activities a ON a.id = s.activity_id
      LEFT JOIN set_tries r ON r.user_id = s.user_id AND r.external_id = s.external_id
      WHERE s.user_id = ? AND s.source = 'garmin' AND a.sport = 'strength' AND a.hidden = 0 AND COALESCE(r.tries, 0) < 3
      ORDER BY a.start_utc DESC`),
    // Strength workouts read lately, read again a few times in case the person fixes weights or exercises in
    // Garmin Connect afterwards. One the person changed or removed here is marked LEAVE_SETS and left alone.
    recent: db.prepare(`SELECT s.external_id, a.local_date FROM activity_sources s
      JOIN activities a ON a.id = s.activity_id
      JOIN set_tries r ON r.user_id = s.user_id AND r.external_id = s.external_id
      WHERE s.user_id = ? AND s.source = 'garmin' AND a.sport = 'strength' AND a.hidden = 0 AND a.start_utc > ? AND r.tries >= 3 AND r.tries < ?
      ORDER BY a.start_utc DESC`),
    sessions: db.prepare('SELECT data FROM strength WHERE user_id = ? ORDER BY date, id'),
    addSets: db.prepare('INSERT OR IGNORE INTO strength (user_id, date, data, created_at, external_id) VALUES (?,?,?,?,?)'),
    replaceSets: db.prepare(`INSERT INTO strength (user_id, date, data, created_at, external_id) VALUES (?,?,?,?,?)
      ON CONFLICT(user_id, external_id) WHERE external_id IS NOT NULL DO UPDATE SET date = excluded.date, data = excluded.data`),
    setsTried: db.prepare('INSERT INTO set_tries (user_id, external_id, tries) VALUES (?,?,?) ON CONFLICT(user_id, external_id) DO UPDATE SET tries = tries + excluded.tries'),
    // A file that failed three times is given up on for good, so it is not taken for one that was read.
    setsFailed: db.prepare(`INSERT INTO set_tries (user_id, external_id, tries) VALUES (?,?,1)
      ON CONFLICT(user_id, external_id) DO UPDATE SET tries = CASE WHEN tries + 1 >= 3 THEN ${LEAVE_SETS} ELSE tries + 1 END`),
    setsRead: db.prepare('INSERT INTO set_tries (user_id, external_id, tries) VALUES (?,?,3) ON CONFLICT(user_id, external_id) DO UPDATE SET tries = 3'),
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const idOf = (w) => w.external_id.replace(/^ga_/, '');

  // Downloads the file of each wanted activity. `keep` stores what it finds and says whether it did, and
  // `mark` records how it went: 'failed', 'kept' or 'empty'. `alive` says whether the account is still there.
  async function drain(userId, apiKey, wanted, keep, mark, alive) {
    let added = 0;
    let done = 0;
    let failures = 0;
    let problem = null;
    for (const w of wanted.slice(0, cfg.garminRoutesPerSync)) {
      if (!alive()) break;
      await sleep(cfg.garminPauseMs);
      let file;
      try {
        file = await garmin.file(userId, apiKey, idOf(w));
      } catch (e) {
        problem = e.message;
        // Being throttled or a problem at Garmin applies to every file, so stop and try again at the next sync.
        // A refusal or a timeout may be this file's alone: it uses one of the file's tries.
        if (e.status === 429 || e.status >= 500) break;
        mark(w, 'failed');
        if (++failures >= 5) break;
        continue;
      }
      failures = 0;
      done += 1;
      if (!alive()) break;
      const kept = file ? await keep(w, file) : false;
      if (kept) added += 1;
      mark(w, kept ? 'kept' : 'empty');
    }
    if (problem) log.warn(`garmin files user=${userId}: ${problem}`);
    return { added, left: wanted.length - done, problem };
  }

  const say = (wanted, r, one, many) => (wanted.length
    ? `${r.added} ${r.added === 1 ? one : many} added${r.left ? `, ${r.left} still to fetch` : ''}${r.problem ? ` (last problem: ${r.problem})` : ''}` : '');

  async function routes(userId, apiKey, alive) {
    const wanted = q.routes.all(userId);
    const r = await drain(userId, apiKey, wanted, async (w, file) => {
      const track = await trackFromFile(file, w.sport);
      if (!track) return false;
      const args = [w.activity_id, userId, JSON.stringify(track.points), JSON.stringify(track.efforts), now()];
      q.addRoute.run(...args);
      return q.addSrcRoute.run(...args).changes > 0;
    }, (w, how) => { if (how !== 'kept') q.routeTried.run(userId, w.external_id, how === 'failed' ? 1 : 3); }, alive);
    return say(wanted, r, 'route', 'routes');
  }

  async function strength(userId, apiKey, alive) {
    const wanted = q.strength.all(userId);
    const again = q.recent.all(userId, now() - REREAD_HOURS * 3600, 3 + REREADS);
    // Names the person has given exercises carry over to the next import.
    const known = wanted.length || again.length ? rememberedNames(q.sessions.all(userId).map((row) => JSON.parse(row.data))) : new Map();
    const read = (save) => async (w, file) => {
      const sets = await setsFromFile(file, known);
      return sets.length > 0 && save.run(userId, w.local_date, JSON.stringify({ notes: '', sets }), now(), w.external_id).changes > 0;
    };
    const r = await drain(userId, apiKey, wanted, read(q.addSets), (w, how) => (how === 'failed' ? q.setsFailed.run(userId, w.external_id) : q.setsRead.run(userId, w.external_id)), alive);
    // Each later read uses one of its tries, whatever came of it. What it finds replaces the earlier sets.
    await drain(userId, apiKey, again, read(q.replaceSets), (w) => q.setsTried.run(userId, w.external_id, 1), alive);
    return say(wanted, r, 'strength workout', 'strength workouts');
  }

  return async (userId, apiKey, alive = () => true) => [await routes(userId, apiKey, alive), await strength(userId, apiKey, alive)].filter(Boolean).join('. ');
}
