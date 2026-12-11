// A read-only page for one workout, on a secret address the owner can revoke. It shows the name, the totals and a
// route that stops short of where it started and finished. No heart rate, notes, photos or account details.
import { randomBytes } from 'node:crypto';
import { routeLines, randomZoneKey, zoneSizeOf } from './feed.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TOKEN = /^[A-Za-z0-9_-]{32}$/;

export function createShare({ db, zoneKey = randomZoneKey }) {
  const q = {
    find: db.prepare('SELECT token FROM activity_shares WHERE activity_id = ? AND user_id = ?'),
    add: db.prepare('INSERT INTO activity_shares (token, activity_id, user_id, created_at) VALUES (?,?,?,?)'),
    del: db.prepare('DELETE FROM activity_shares WHERE activity_id = ? AND user_id = ?'),
    own: db.prepare('SELECT id FROM activities WHERE id = ? AND user_id = ? AND hidden = 0'),
    page: db.prepare(`SELECT a.*, u.settings AS user_settings FROM activity_shares s JOIN activities a ON a.id = s.activity_id AND a.user_id = s.user_id JOIN users u ON u.id = a.user_id WHERE s.token = ? AND a.hidden = 0`),
    track: db.prepare('SELECT points FROM activity_tracks WHERE activity_id = ?'),
  };
  const missing = () => Object.assign(new Error('Activity not found'), { status: 404 });
  return {
    path: (userId, id) => { const r = q.find.get(id, userId); return r ? `/s/${r.token}` : null; },
    create(userId, id) {
      if (!q.own.get(id, userId)) throw missing();
      const have = q.find.get(id, userId);
      if (have) return `/s/${have.token}`;
      const token = randomBytes(24).toString('base64url');
      q.add.run(token, id, userId, Math.floor(Date.now() / 1000));
      return `/s/${token}`;
    },
    revoke(userId, id) { q.del.run(id, userId); },
    // The page as HTML, or null when the address is unknown or the workout was removed.
    html(token) {
      if (!TOKEN.test(token)) return null;
      const a = q.page.get(token);
      if (!a) return null;
      let owner = {};
      try { owner = JSON.parse(a.user_settings || '{}') || {}; } catch { /* default */ }
      const units = owner.units === 'km' ? 'km' : 'mi';
      const km = units === 'km';
      const dist = a.distance_m ? `${(a.distance_m / (km ? 1000 : 1609.344)).toFixed(2)} ${units}` : null;
      const s = a.duration_s || 0;
      const time = s ? (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`) : null;
      let svg = '';
      const row = q.track.get(a.id);
      const lines = row ? routeLines(JSON.parse(row.points), { hide: zoneKey, size: zoneSizeOf(owner), most: 400 }) : [];
      if (lines.length) {
        const all = lines.flat();
        const lat0 = Math.min(...all.map((g) => g[0])); const lat1 = Math.max(...all.map((g) => g[0]));
        const lon0 = Math.min(...all.map((g) => g[1])); const lon1 = Math.max(...all.map((g) => g[1]));
        const k = Math.cos(((lat0 + lat1) / 2) * Math.PI / 180);
        const w = Math.max((lon1 - lon0) * k, 1e-6); const hgt = Math.max(lat1 - lat0, 1e-6);
        const sc = 280 / Math.max(w, hgt);
        const X = (g) => (10 + ((g[1] - lon0) * k + (Math.max(w, hgt) - w) / 2) * sc).toFixed(1);
        const Y = (g) => (10 + (lat1 - g[0] + (Math.max(w, hgt) - hgt) / 2) * sc).toFixed(1);
        svg = `<svg viewBox="0 0 300 300" role="img" aria-label="Route" width="300" height="300">${lines.map((l) => `<polyline points="${l.map((g) => `${X(g)},${Y(g)}`).join(' ')}" fill="none" stroke="#2f9e63" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}</svg>`;
      }
      const title = esc(a.name || a.sport);
      return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title}</title><link rel="stylesheet" href="/styles.css"></head><body class="shared"><main class="card stack shared-card"><h1>${title}</h1><p class="muted">${esc(a.local_date)} · ${esc(a.sport)}</p>${svg}<p class="shared-stats">${[dist, time].filter(Boolean).map((x) => `<strong>${esc(x)}</strong>`).join(' · ')}</p><p class="tiny muted">Shared from Voyageur. The route stops short of where it started and finished.</p></main></body></html>`;
    },
  };
}
