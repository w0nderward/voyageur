// The activity feed shared between friends, and the cards used for one's own activities.
// Friends get only what the owner shares. Heart rate, notes and anything about the body never leave.
import { HttpError } from './security.js';
import { sharingOf } from './friends.js';
import { iso } from './streaks.js';
import { sourcePair } from './search.js';

export const FEED_DAYS = 90;
export const HIDE_M = 200;
const PAGE = 12;

const metres = (a, b) => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(((b[1] - a[1]) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
};

// The stretches of a route as [latitude, longitude] pairs, at most about `most` points in all. With
// `hide`, everything within that many metres of where it started or finished is cut out, including
// places the route passes again, since those are often home or work.
export function routeLines(points, { hide = 0, most = 200 } = {}) {
  const geo = points.filter((p) => p[1] != null && p[2] != null).map((p) => [p[1], p[2]]);
  if (geo.length < 2) return [];
  const ends = [geo[0], geo[geo.length - 1]];
  const lines = [[]];
  for (const g of geo) {
    if (hide && ends.some((e) => metres(g, e) <= hide)) { if (lines[lines.length - 1].length) lines.push([]); } else lines[lines.length - 1].push(g);
  }
  const kept = lines.filter((l) => l.length > 1);
  const every = Math.max(1, Math.ceil(kept.reduce((s, l) => s + l.length, 0) / most));
  return kept.map((l) => l.filter((_, i) => i % every === 0 || i === l.length - 1));
}

export function createFeed({ db, friends, social }) {
  const q = {
    user: db.prepare('SELECT id, settings FROM users WHERE id = ? AND disabled = 0'),
    friendIds: db.prepare('SELECT CASE WHEN user_a = ?1 THEN user_b ELSE user_a END AS id FROM friendships WHERE user_a = ?1 OR user_b = ?1'),
    page: db.prepare(`SELECT * FROM activities WHERE hidden = 0 AND user_id IN (SELECT value FROM json_each(?1)) AND (user_id = ?2 OR (local_date >= ?3 AND private = 0))
      AND (?7 = '' OR sport = ?7 OR sport || ':' || COALESCE(kind, '') = ?7) AND (start_utc < ?4 OR (start_utc = ?4 AND id < ?5)) ORDER BY start_utc DESC, id DESC LIMIT ?6`),
    own: db.prepare(`SELECT * FROM activities WHERE user_id = ? AND hidden = 0 AND local_date >= ? AND local_date <= ? AND (?4 = '' OR sport = ?4 OR sport || ':' || COALESCE(kind, '') = ?4)
      AND (?7 = '' OR sources LIKE '%' || ?7 || '%') AND (?8 = '' OR sources LIKE '%' || ?8 || '%') AND (?9 = '' OR ',' || COALESCE(tags, '') || ',' LIKE '%,' || ?9 || ',%')
      ORDER BY start_utc DESC, id DESC LIMIT ?5 OFFSET ?6`),
    track: db.prepare('SELECT points FROM activity_tracks WHERE activity_id = ?'),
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
      route: points ? routeLines(JSON.parse(points), { hide: mine ? 0 : HIDE_M }) : [],
      photos: may('photos') ? q.photos.all(a.id).map((p) => p.token) : [],
      reactions: social.reactions(a.id, a.user_id, viewer),
    };
  }

  return {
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
