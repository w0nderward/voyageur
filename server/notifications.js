// The bell: friend requests, kudos, comments, challenge news and, for admins, things that need a look.
// Nothing is stored per notification. Each one is worked out from data that already exists, and the only
// thing kept is when the person last opened the list, so the count is "what is new since then".
import { now } from './db.js';

const WINDOW_S = 30 * 86400;
const ADMIN_WINDOW_S = 7 * 86400;
const MAX_ITEMS = 60;

export function createNotifications({ db, friends, social, updateNote }) {
  const q = {
    seen: db.prepare('SELECT notif_seen FROM users WHERE id = ?'),
    markSeen: db.prepare('UPDATE users SET notif_seen = ? WHERE id = ?'),
    failures: db.prepare(`SELECT l.id, l.at, l.source, l.summary, u.email, u.name FROM sync_log l JOIN users u ON u.id = l.user_id
      WHERE l.ok = 0 AND l.at > ? ORDER BY l.at DESC LIMIT 20`),
    reconnect: db.prepare("SELECT g.user_id, g.last_sync_at, u.email, u.name FROM garmin_accounts g JOIN users u ON u.id = g.user_id WHERE g.status = 'auth_error'"),
    joined: db.prepare('SELECT id, email, name, created_at FROM users WHERE created_at > ? AND id != ? ORDER BY created_at DESC LIMIT 10'),
  };

  function build(userId, isAdmin) {
    const t = now();
    const from = t - WINDOW_S;
    const seen = q.seen.get(userId)?.notif_seen || 0;
    const items = [
      ...friends.requests(userId).map((r) => ({ type: 'friend_request', key: `r${r.id}`, fromId: r.id, who: r.name, at: r.at })),
      ...social.news(userId, from),
    ];
    if (isAdmin) {
      const adminItems = [];
      for (const f of q.failures.all(t - ADMIN_WINDOW_S)) adminItems.push({ type: 'admin_sync', key: `f${f.id}`, who: f.name || f.email, source: f.source, text: String(f.summary || '').slice(0, 140), at: f.at });
      for (const g of q.reconnect.all()) adminItems.push({ type: 'admin_reconnect', key: `g${g.user_id}`, who: g.name || g.email, at: g.last_sync_at || 0 });
      for (const u of q.joined.all(t - ADMIN_WINDOW_S, userId)) adminItems.push({ type: 'admin_joined', key: `u${u.id}`, who: u.name || u.email, at: u.created_at });
      const note = updateNote();
      if (note) adminItems.push({ type: 'admin_update', key: `v${note.latest}`, latest: note.latest, at: note.at });
      items.push(...adminItems);
    }
    items.sort((a, b) => b.at - a.at);
    const list = items.slice(0, MAX_ITEMS).map((i) => ({ ...i, unread: i.at > seen, admin: i.type.startsWith('admin_') }));
    return { unread: list.filter((i) => i.unread).length, items: list };
  }

  async function route(req, res, url, { send, requireSession, mutating }) {
    const p = url.pathname;
    const m = req.method;
    if (p === '/api/notifications' && m === 'GET') {
      const s = requireSession(req);
      const n = build(s.userId, s.isAdmin);
      send(res, 200, url.searchParams.get('count') ? { unread: n.unread } : n);
      return true;
    }
    if (p === '/api/notifications/read' && m === 'POST') {
      const s = mutating(req);
      q.markSeen.run(now(), s.userId);
      send(res, 200, { ok: true });
      return true;
    }
    return false;
  }

  return { route, build };
}
