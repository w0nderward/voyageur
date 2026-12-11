// "Forgot password": an emailed link that works once for 15 minutes. Only accounts that already have a password get one
// (Authentik accounts reset it there). The reply to a request is always the same, so nobody can find out who has an
// account here, and a new password signs every device out.
import { now } from './db.js';
import { HttpError, RateLimiter, randomToken, sha256, readJson } from './security.js';
import { normalizeEmail, validEmail } from './passwords.js';

export const RESET_MINUTES = 15;
const SAME_ANSWER = { ok: true, message: 'If that address has an account here and email is set up, a reset link is on its way. It works for 15 minutes.' };

export function createReset({ cfg, db, auth, mailer, audit, log }) {
  const q = {
    user: db.prepare('SELECT id, name, email FROM users WHERE lower(email) = ? AND password_hash IS NOT NULL AND disabled = 0 LIMIT 1'),
    add: db.prepare('INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)'),
    drop: db.prepare('DELETE FROM password_resets WHERE user_id = ?'),
    take: db.prepare('DELETE FROM password_resets WHERE token_hash = ? RETURNING user_id, expires_at'),
    tidy: db.prepare('DELETE FROM password_resets WHERE expires_at < ?'),
  };
  const limits = { ip: new RateLimiter(10, 3600_000), email: new RateLimiter(3, 3600_000), done: new RateLimiter(10, 3600_000) };

  async function request(email, ip) {
    if (!limits.ip.take(ip)) throw new HttpError(429, 'Too many requests. Try again later.');
    email = normalizeEmail(email);
    if (!validEmail(email)) throw new HttpError(400, 'Enter a valid email address');
    // Three a day per address, so the form cannot be used to flood someone's inbox.
    if (!limits.email.take(email)) return SAME_ANSWER;
    if (!cfg.localLogin || !mailer.configured()) return SAME_ANSWER;
    const user = q.user.get(email);
    if (!user) return SAME_ANSWER;
    const token = randomToken(32);
    q.tidy.run(now());
    q.drop.run(user.id); // only the newest link works
    q.add.run(sha256(token), user.id, now(), now() + RESET_MINUTES * 60);
    // The email goes out in the background, so the answer takes as long whether or not the account exists.
    mailer.send({
      to: user.email,
      subject: 'Reset your Voyageur password',
      text: `Someone asked to reset the password for this Voyageur account. If it was you, open this link and choose a new one:\n${cfg.appUrl}/reset#${token}\n\nThe link works once and expires in ${RESET_MINUTES} minutes. If it was not you, ignore this message; your password has not changed.\n`,
    }).then(() => audit.log('password.reset_requested', { user: user.id, ip }), (e) => {
      q.drop.run(user.id);
      log.warn('password reset email failed', e.message);
    });
    return SAME_ANSWER;
  }

  async function complete(token, password, ip) {
    if (!limits.done.take(ip)) throw new HttpError(429, 'Too many attempts. Try again later.');
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) throw new HttpError(400, 'This reset link is not valid. Ask for a new one.');
    const row = q.take.get(sha256(token));
    if (!row || row.expires_at < now()) throw new HttpError(400, 'This reset link has expired or was already used. Ask for a new one.');
    try {
      await auth.changePassword(row.user_id, { next: password, requireCurrent: false, ip });
    } catch (e) {
      // A password that was refused leaves the link usable, so a typo does not cost a new email.
      if (e.status === 400) q.add.run(sha256(token), row.user_id, now(), row.expires_at);
      throw e;
    }
    audit.log('password.reset_done', { user: row.user_id, ip });
    return { ok: true };
  }

  return { request, complete };
}
