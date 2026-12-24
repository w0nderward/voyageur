// The activity feed shared between friends, and the cards used for one's own activities.
// Friends get only what the owner shares. Heart rate, notes and anything about the body never leave.
import { createHmac, randomBytes } from 'node:crypto';
import { HttpError } from './security.js';
import { sharingOf } from './friends.js';
import { iso } from './streaks.js';
import { sourcePair } from './search.js';
import { splits } from '../public/tracks.js';

export const FEED_DAYS = 90;
// The privacy zone around where a shared route starts and ends. The world is cut into CELL_M squares; each
// square gets one circle of ZONE_MIN_M to ZONE_MAX_M around a point up to ZONE_SHIFT_M from its middle,
// picked from the server's secret. Every route from the same door leaves the same circle, whose centre is
// not the door, so routes put together don't point at it. The door is always at least ~230 m inside.
// Each person picks a size on their Profile; small and large scale all of these by half and by two.
export const CELL_M = 400;
export const ZONE_SIZES = { small: 0.5, medium: 1, large: 2 };
export const zoneSizeOf = (settings) => (Object.hasOwn(ZONE_SIZES, settings?.zoneSize ?? '') ? settings.zoneSize : 'medium');
export const ZONE_MIN_M = 600;
const ZONE_MAX_M = 900;
const ZONE_SHIFT_M = 80;
const M_PER_DEG = 111320;
const PAGE = 12;

// Used when no key is passed in (tests): zones then change each time the server starts.
export const randomZoneKey = randomBytes(32);

const metres = (a, b) => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(((b[1] - a[1]) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
};

// The zone (centre and radius in metres) for the square a [latitude, longitude] falls in.
export function privacyZone([lat, lon], key, size = 'medium') {
  const scale = ZONE_SIZES[zoneSizeOf({ zoneSize: size })];
  const cell = CELL_M * scale;
  const i = Math.floor((lat * M_PER_DEG) / cell);
  const midLat = ((i + 0.5) * cell) / M_PER_DEG;
  const cos = Math.max(0.01, Math.cos((midLat * Math.PI) / 180));
  const lonStep = cell / (M_PER_DEG * cos);
  const j = Math.floor(lon / lonStep);
  const r = createHmac('sha256', key).update(`zone:${scale}:${i}:${j}`).digest();
  const u = (k) => r.readUInt32BE(k * 4) / 2 ** 32;
  const angle = u(0) * 2 * Math.PI;
  const shift = Math.sqrt(u(1)) * ZONE_SHIFT_M * scale;
  return {
    centre: [midLat + (shift * Math.cos(angle)) / M_PER_DEG, (j + 0.5) * lonStep + (shift * Math.sin(angle)) / (M_PER_DEG * cos)],
    radius: (ZONE_MIN_M + u(2) * (ZONE_MAX_M - ZONE_MIN_M)) * scale,
  };
}

// The stretches of a route as [latitude, longitude] pairs, at most about `most` points in all. With
// `hide` (the server's zone key), the privacy zones of the owner's chosen `size` around where it started and finished are cut out,
// including where the route passes through them again, since those are often home or work.
export function routeLines(points, { hide = null, size = 'medium', most = 200 } = {}) {
  const geo = points.filter((p) => p[1] != null && p[2] != null).map((p) => [p[1], p[2]]);
  if (geo.length < 2) return [];
  const zones = hide ? [privacyZone(geo[0], hide, size), privacyZone(geo[geo.length - 1], hide, size)] : [];
  const lines = [[]];
  for (const g of geo) {
    if (zones.some((z) => metres(g, z.centre) <= z.radius)) { if (lines[lines.length - 1].length) lines.push([]); } else lines[lines.length - 1].push(g);
  }
  const kept = lines.filter((l) => l.length > 1);
  const every = Math.max(1, Math.ceil(kept.reduce((s, l) => s + l.length, 0) / most));
  return kept.map((l) => l.filter((_, i) => i % every === 0 || i === l.length - 1));
}

export function createFeed({ db, friends, social, zoneKey = randomZoneKey }) {
  const q = {
    user: db.prepare('SELECT id, settings FROM users WHERE id = ? AND disabled = 0'),
    friendIds: db.prepare('SELECT CASE WHEN user_a = ?1 THEN user_b ELSE user_a END AS id FROM friendships WHERE user_a = ?1 OR user_b = ?1'),
    page: db.prepare(`SELECT * FROM activities WHERE hidden = 0 AND user_id IN (SELECT value FROM json_each(?1)) AND (user_id = ?2 OR (local_date >= ?3 AND private = 0))
      AND (?7 = '' OR sport = ?7 OR sport || ':' || COALESCE(kind, '') = ?7) AND (start_utc < ?4 OR (start_utc = ?4 AND id < ?5)) ORDER BY start_utc DESC, id DESC LIMIT ?6`),
    own: db.prepare(`SELECT * FROM activities WHERE user_id = ? AND hidden = 0 AND local_date >= ? AND local_date <= ? AND (?4 = '' OR sport = ?4 OR sport || ':' || COALESCE(kind, '') = ?4)
      AND (?7 = '' OR sources LIKE '%' || ?7 || '%') AND (?8 = '' OR sources LIKE '%' || ?8 || '%') AND (?9 = '' OR ',' || COALESCE(tags, '') || ',' LIKE '%,' || ?9 || ',%')
      ORDER BY start_utc DESC, id DESC LIMIT ?5 OFFSET ?6`),
    track: db.prepare('SELECT points FROM activity_tracks WHERE activity_id = ?'),
    mine: db.prepare('SELECT id FROM activities WHERE id = ? AND user_id = ?'),
    one: db.prepare('SELECT * FROM activities WHERE id = ? AND hidden = 0 AND private = 0 AND local_date >= ?'),
    photos: db.prepare('SELECT token FROM photos WHERE activity_id = ? ORDER BY id'),
    photo: db.prepare('SELECT p.data, a.id AS activity_id, a.user_id, a.hidden, a.private, a.local_date FROM photos p JOIN activities a ON a.id = p.activity_id WHERE p.token = ?'),
  };
  const settings = (id) => { try { return JSON.parse(q.user.get(id)?.settings || '{}'); } catch { return {}; } };
  const since = () => iso(Math.floor(Date.now() / 86400_000) - FEED_DAYS);

  function card(a, viewer) {
    const mine = a.user_id === viewer;
    const share = mine ? null : sharingOf(settings(a.user_id));
    const may = (key) => mine || share[key];
    const points = may('map') ? q.track.get(a.id)?.points : null;
    return {
      id: a.id, mine, owner: { id: a.user_id, name: mine ? 'You' : friends.nameOf(a.user_id) },
      sport: a.sport, kind: a.kind || '', local_date: a.local_date, local_time: mine ? a.local_time : null,
      name: may('name') ? a.name : null,
      distance_m: may('distance') ? a.distance_m : null,
      duration_s: may('time') ? a.duration_s : null,
      ...(mine ? { elevation_m: a.elevation_m, avg_hr: a.avg_hr, kcal: a.kcal, effort: a.effort, sources: a.sources, tags: a.tags ? a.tags.split(',') : [] } : {}),
      route: points ? routeLines(JSON.parse(points), { hide: mine ? null : zoneKey, size: zoneSizeOf(settings(a.user_id)) }) : [],
      photos: may('photos') ? q.photos.all(a.id).map((p) => p.token) : [],
      reactions: social.reactions(a.id, a.user_id, viewer),
    };
  }

  // The extra figures behind the owner's "Splits and elevation" switch.
  function detail(a) {
    const share = sharingOf(settings(a.user_id));
    if (!share.splits) return { climb_m: null, splits: null, elevation: [] };
    const points = JSON.parse(q.track.get(a.id)?.points || '[]');
    const placed = points.filter((p) => p[1] != null && p[2] != null);
    const outdoors = placed.length * 2 >= points.length;
    const total = points.at(-1)?.[3] || 0;
    // Indoor distance is the watch's guess, so it is scaled to the activity's own total.
    const scale = !outdoors && total && a.distance_m ? a.distance_m / total : 1;
    const run = scale === 1 ? points : points.map((p) => [p[0], p[1], p[2], p[3] * scale]);
    // Times over each kilometre and mile say how far and how fast, so they need both of those shared.
    const each = (unit) => splits(run, unit).map(Math.round);
    // The height of the ground near home could give it away, so the privacy zones are left out here too.
    const zones = placed.length > 1 ? [placed[0], placed.at(-1)].map((p) => privacyZone([p[1], p[2]], zoneKey, zoneSizeOf(settings(a.user_id)))) : [];
    const shown = (outdoors ? placed.filter((p) => !zones.some((z) => metres([p[1], p[2]], z.centre) <= z.radius)) : points).filter((p) => p[4] != null);
    const every = Math.max(1, Math.ceil(shown.length / 100));
    return {
      climb_m: a.elevation_m,
      splits: share.distance && share.time && total ? { km: each(1000), mi: each(1609.344) } : null,
      elevation: shown.filter((_, i) => i % every === 0 || i === shown.length - 1).map((p) => Math.round(p[4])),
    };
  }

  return {
    // One friend's workout, on the same terms as their place in the feed. Anything else is "not found".
    one(viewer, id) {
      const a = q.one.get(id, since());
      if (!a || a.user_id === viewer || !friends.areFriends(viewer, a.user_id) || !friends.sharesRecent(a.user_id)) throw new HttpError(404, 'Workout not found');
      return { ...card(a, viewer), ...detail(a) };
    },
    // Newest first, friends only: the viewer never appears. `before` is the `next` of the page above.
    feed(viewer, before, sport = '') {
      const m = /^(\d{1,12})-(\d{1,12})$/.exec(before || '');
      if (before && !m) throw new HttpError(400, 'Bad page marker');
      const people = q.friendIds.all(viewer).map((r) => r.id).filter((id) => friends.sharesRecent(id));
      const rows = q.page.all(JSON.stringify(people), viewer, since(), m ? Number(m[1]) : Number.MAX_SAFE_INTEGER, m ? Number(m[2]) : 0, PAGE + 1, sport);
      const shown = rows.slice(0, PAGE);
      const last = shown[shown.length - 1];
      return { items: shown.map((a) => card(a, viewer)), next: rows.length > PAGE ? `${last.start_utc}-${last.id}` : null, friends: q.friendIds.all(viewer).length, days: FEED_DAYS };
    },
    own(userId, year, sport, offset, source = '', tag = '', per = PAGE) {
      const rows = q.own.all(userId, `${year}-01-01`, `${year}-12-31`, sport, per + 1, offset, ...sourcePair(source), tag);
      return { items: rows.slice(0, per).map((a) => card(a, userId)), more: rows.length > per };
    },
    // Small drawings of the routes of your own workouts, for the Activity list. Only routes with a position come back.
    sketches(userId, ids) {
      const out = {};
      for (const id of ids) {
        const a = q.mine.get(id, userId);
        const points = a && q.track.get(id)?.points;
        const lines = points ? routeLines(JSON.parse(points), { most: 60 }) : [];
        if (lines.length) out[id] = lines.map((l) => l.map(([lat, lon]) => [Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5]));
      }
      return { sketches: out };
    },
    // A picture, for its owner or a friend who is shown that activity and its pictures.
    photo(viewer, token) {
      const p = q.photo.get(token);
      const ok = p && (p.user_id === viewer
        || (!p.hidden && !p.private && p.local_date >= since() && friends.areFriends(viewer, p.user_id) && friends.sharesRecent(p.user_id) && sharingOf(settings(p.user_id)).photos));
      if (!ok) throw new HttpError(404, 'Picture not found');
      return p.data;
    },
  };
}
