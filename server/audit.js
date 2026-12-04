// Audit log: who did what, when, from where. Kept for AUDIT_DAYS (default 365).
import { now } from './db.js';

export function createAudit(db, { keepDays = 365 } = {}) {
  const ins = db.prepare('INSERT INTO audit_log (at, user_id, actor_id, action, detail, ip) VALUES (?,?,?,?,?,?)');
  const gc = db.prepare('DELETE FROM audit_log WHERE at < ?');
  setInterval(() => gc.run(now() - keepDays * 86400), 6 * 3600_000).unref();
  return {
    // user: whose account it concerns; actor: who did it (defaults to the user).
    log(action, { user = null, actor = user, detail = null, ip = null } = {}) {
      ins.run(now(), user, actor, action, detail == null ? null : String(detail).slice(0, 500), ip);
    },
    list({ userId = null, action = '', limit = 100, offset = 0 } = {}) {
      const where = [];
      const args = [];
      if (userId) { where.push('(a.user_id = ? OR a.actor_id = ?)'); args.push(userId, userId); }
      if (action) { where.push('a.action LIKE ?'); args.push(`${action.replace(/[%_]/g, '')}%`); }
      return db.prepare(`SELECT a.id, a.at, a.action, a.detail, a.ip, a.user_id, a.actor_id,
          u.name AS user_name, u.email AS user_email, x.name AS actor_name
        FROM audit_log a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN users x ON x.id = a.actor_id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
    },
  };
}
