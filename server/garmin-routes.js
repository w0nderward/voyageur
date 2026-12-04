// Fetches the file the watch recorded for each Garmin activity and keeps its route.
// The parser is the same one the browser uses for imported files.
import { parseFit, summarise } from '../public/tracks.js';
import { listZip, entryData } from '../public/apple-health.js';
import { parseTrack } from './files.js';
import { now } from './db.js';

const MAX_BYTES = 60 * 1024 * 1024;

async function fitBytes(buffer) {
  if (buffer.subarray(8, 12).toString() === '.FIT') return new Uint8Array(buffer);
  const zip = new Blob([buffer]);
  const entry = (await listZip(zip)).find((e) => /\.fit$/i.test(e.name));
  if (!entry || entry.uncomp > MAX_BYTES) return null;
  const { raw, method } = await entryData(zip, entry);
  const stream = method === 8 ? raw.stream().pipeThrough(new DecompressionStream('deflate-raw')) : raw.stream();
  const chunks = [];
  let size = 0;
  // The size in the archive's index is only a claim, so count what actually comes out.
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > MAX_BYTES) return null;
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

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

export function createRouteSync({ cfg, db, garmin, log }) {
  const q = {
    // Activities with some distance that have no route yet, newest first.
    wanted: db.prepare(`SELECT s.external_id, s.activity_id, a.sport FROM activity_sources s
      JOIN activities a ON a.id = s.activity_id
      LEFT JOIN activity_tracks t ON t.activity_id = a.id
      LEFT JOIN route_tries r ON r.user_id = s.user_id AND r.external_id = s.external_id
      WHERE s.user_id = ? AND s.source = 'garmin' AND a.distance_m > 0 AND t.activity_id IS NULL AND COALESCE(r.tries, 0) < 3
      ORDER BY a.start_utc DESC`),
    add: db.prepare(`INSERT OR IGNORE INTO activity_tracks (activity_id, user_id, points, efforts, updated_at, source) VALUES (?,?,?,?,?,'garmin')`),
    tried: db.prepare('INSERT INTO route_tries (user_id, external_id, tries) VALUES (?,?,?) ON CONFLICT(user_id, external_id) DO UPDATE SET tries = tries + excluded.tries'),
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  return async function fetchRoutes(userId, apiKey) {
    const wanted = q.wanted.all(userId);
    let added = 0;
    let done = 0;
    let failures = 0;
    let problem = null;
    for (const w of wanted.slice(0, cfg.garminRoutesPerSync)) {
      await sleep(cfg.garminPauseMs);
      let file;
      try {
        file = await garmin.file(userId, apiKey, w.external_id.replace(/^ga_/, ''));
      } catch (e) {
        problem = e.message;
        // Being refused or throttled applies to every file, so stop and try again at the next sync.
        if (e.status === 429 || e.status >= 502 || !e.status) break;
        q.tried.run(userId, w.external_id, 1);
        if (++failures >= 5) break;
        continue;
      }
      failures = 0;
      const track = file && await trackFromFile(file, w.sport);
      done += 1;
      if (!track) { q.tried.run(userId, w.external_id, 3); continue; }
      added += q.add.run(w.activity_id, userId, JSON.stringify(track.points), JSON.stringify(track.efforts), now()).changes;
    }
    const left = wanted.length - done;
    if (problem) log.warn(`garmin routes user=${userId}: ${problem}`);
    if (!wanted.length) return '';
    return `${added} route${added === 1 ? '' : 's'} added${left ? `, ${left} still to fetch` : ''}${problem ? ` (last problem: ${problem})` : ''}`;
  };
}
