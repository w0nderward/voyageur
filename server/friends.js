// Friends: invitations (by email or one-time link), a personal "add me" address, and what friends
// can see. Friends only ever get training summaries: never heart rate, sleep, weight, steps,
// workout names (they often contain places) or email addresses.
import { randomInt } from 'node:crypto';
import { now, tx } from './db.js';
import { HttpError, RateLimiter, randomToken, sha256, readJson, safeEqual } from './security.js';
import { normalizeEmail, validEmail, passwordProblem } from './passwords.js';
import { buildDashboard } from './stats.js';
import { normalizeUsername, usernameProblem } from './username.js';

export const INVITE_DAYS = 7;
const MAX_PENDING = 20;
// What each person can switch on or off for their friends. All on until they change it, apart from the
// ones in OFF_AT_FIRST, which nobody shares without choosing to.
const OFF_AT_FIRST = ['splits'];
export const SHARE_KEYS = ['week', 'streak', 'sessions', 'distance', 'time', 'recent', 'name', 'map', 'photos', 'game', 'splits'];
export const sharingOf = (settings) => Object.fromEntries(SHARE_KEYS.map((k) => [k, OFF_AT_FIRST.includes(k) ? settings?.share?.[k] === true : settings?.share?.[k] !== false]));

export function createFriends({ cfg, db, auth, audit, mailer, log }) {
  const q = {
    user: db.prepare('SELECT id, email, name, handle, settings, disabled, is_admin, admin_local FROM users WHERE id = ?'),
    byHandle: db.prepare('SELECT id FROM users WHERE handle = ? AND disabled = 0'),
    byEmail: db.prepare('SELECT id FROM users WHERE lower(email) = ? AND disabled = 0 LIMIT 1'),
    handleOwner: db.prepare('SELECT id FROM users WHERE handle = ?'),
    setHandle: db.prepare('UPDATE users SET handle = ? WHERE id = ?'),
    isFriend: db.prepare('SELECT 1 FROM friendships WHERE user_a = ? AND user_b = ?'),
    addFriend: db.prepare('INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?,?,?)'),
    delFriend: db.prepare('DELETE FROM friendships WHERE user_a = ? AND user_b = ?'),
    friends: db.prepare(`SELECT u.id, u.name, u.handle, u.settings, f.created_at AS since FROM friendships f
      JOIN users u ON u.id = CASE WHEN f.user_a = ?1 THEN f.user_b ELSE f.user_a END
      WHERE (f.user_a = ?1 OR f.user_b = ?1) AND u.disabled = 0 ORDER BY f.created_at`),
    addRequest: db.prepare('INSERT OR IGNORE INTO friend_requests (from_id, to_id, created_at) VALUES (?,?,?)'),
    getRequest: db.prepare('SELECT 1 FROM friend_requests WHERE from_id = ? AND to_id = ?'),
    delRequest: db.prepare('DELETE FROM friend_requests WHERE from_id = ? AND to_id = ?'),
    incoming: db.prepare(`SELECT u.id, u.name, u.handle, u.email, u.settings, r.created_at FROM friend_requests r JOIN users u ON u.id = r.from_id
      WHERE r.to_id = ? AND u.disabled = 0 ORDER BY r.created_at`),
    addInvite: db.prepare('INSERT INTO invites (user_id, token_hash, email, created_at, expires_at) VALUES (?,?,?,?,?) RETURNING id'),
    pending: db.prepare('SELECT id, email, created_at, expires_at FROM invites WHERE user_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC'),
    invite: db.prepare('SELECT id, user_id, email, expires_at, used_at FROM invites WHERE token_hash = ?'),
    claim: db.prepare('UPDATE invites SET used_at = ? WHERE id = ? AND used_at IS NULL'),
    release: db.prepare('UPDATE invites SET used_at = NULL WHERE id = ?'),
    usedBy: db.prepare('UPDATE invites SET used_by = ? WHERE id = ?'),
    delInvite: db.prepare('DELETE FROM invites WHERE id = ? AND user_id = ?'),
    gcInvites: db.prepare('DELETE FROM invites WHERE expires_at < ?'),
    recent: db.prepare('SELECT id, sport, local_date, duration_s, distance_m FROM activities WHERE user_id = ? AND hidden = 0 AND private = 0 ORDER BY start_utc DESC LIMIT 5'),
    range: db.prepare('SELECT * FROM activities WHERE user_id = ? AND hidden = 0 AND private = 0 AND local_date >= ? AND local_date <= ? ORDER BY start_utc'),
    metaGet: db.prepare("SELECT v FROM meta WHERE k = 'invite_signup'"),
    metaSet: db.prepare("INSERT INTO meta (k, v) VALUES ('invite_signup', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v"),
  };

  // Codes emailed to confirm the address on a link invitation: invite id -> { email, hash, expires, tries }.
  const signupCodes = new Map();
  const limits = {
    email: new RateLimiter(10, 24 * 3600_000),
    link: new RateLimiter(30, 3600_000),
    request: new RateLimiter(20, 3600_000),
    handle: new RateLimiter(10, 3600_000),
    public: new RateLimiter(30, 15 * 60_000),
  };

  const settings = (row) => { try { return JSON.parse(row.settings || '{}'); } catch { return {}; } };
  // Email addresses are never used as a display name.
  const displayName = (u) => String(settings(u).nickname || u.name || 'A Voyageur member').replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, 60);
  const pair = (a, b) => (a < b ? [a, b] : [b, a]);
  const areFriends = (a, b) => !!q.isFriend.get(...pair(a, b));
  function befriend(a, b) {
    q.addFriend.run(...pair(a, b), now());
    q.delRequest.run(a, b);
    q.delRequest.run(b, a);
  }

  // Can an invitation from this person create a brand-new account? Admins always can;
  // everyone else only if an admin has allowed it.
  const openSignup = () => q.metaGet.get()?.v === '1';
  const maySignUp = (inviter) => cfg.localLogin && !!(inviter.is_admin || inviter.admin_local || openSignup());

  function liveInvite(token) {
    const gone = new HttpError(404, 'This invitation is no longer valid. Ask your friend for a new one.');
    if (typeof token !== 'string' || !token || token.length > 100) throw gone;
    const inv = q.invite.get(sha256(token));
    if (!inv || inv.used_at || inv.expires_at < now()) throw gone;
    const inviter = q.user.get(inv.user_id);
    if (!inviter || inviter.disabled) throw gone;
    return { inv, inviter };
  }

  let social = null; // attached after both are created

  function summary(u, since, viewer) {
    const today = new Date().toISOString().slice(0, 10);
    const year = Number(today.slice(0, 4));
    const rows = (y) => q.range.all(u.id, `${y}-01-01`, `${y}-12-31`);
    const d = buildDashboard({ year, today, activities: rows(year), prevActivities: rows(year - 1), daily: {} });
    const share = sharingOf(settings(u));
    // Anything switched off is left out here, on the server, so it never reaches the friend.
    const only = (key, value) => (share[key] ? value : null);
    const recent = () => q.recent.all(u.id).map((a) => ({ id: a.id, reactions: social.reactions(a.id, u.id, viewer), sport: a.sport, local_date: a.local_date, distance_m: only('distance', a.distance_m), duration_s: only('time', a.duration_s) }));
    return {
      id: u.id,
      name: displayName(u),
      username: u.handle || null,
      since,
      year,
      thisWeek: only('week', d.onTrack.thisWeek),
      streak: only('streak', d.streaks.current),
      totals: { sessions: only('sessions', d.totals.sessions), distance_m: only('distance', d.totals.distance_m), duration_s: only('time', d.totals.duration_s) },
      recent: share.recent ? recent() : null,
    };
  }

  function createInvite(userId, email) {
    q.gcInvites.run(now());
    if (q.pending.all(userId, now()).length >= MAX_PENDING) throw new HttpError(400, `You have ${MAX_PENDING} open invitations. Cancel one first.`);
    const token = randomToken(32);
    const t = now();
    const id = q.addInvite.get(userId, sha256(token), email, t, t + INVITE_DAYS * 86400).id;
    // The token sits after "#", so it is never sent to the server or a proxy in a page request.
    return { id, url: `${cfg.appUrl}/invite#${token}` };
  }

  // Returns true when it handled the request.
  async function route(req, res, url, ip, { send, requireSession, requireAdmin, mutating }) {
    const p = url.pathname;
    const m = req.method;
    const ok = (body = { ok: true }) => { send(res, 200, body); return true; };

    if (p === '/api/friends' && m === 'GET') {
      const s = requireSession(req);
      const me = q.user.get(s.userId);
      return ok({
        friends: q.friends.all(s.userId).map((f) => summary(f, f.since, s.userId)),
        // The person deciding on a request sees the email, so they know who is really asking.
        requests: q.incoming.all(s.userId).map((r) => ({ id: r.id, name: displayName(r), username: r.handle, email: r.email, at: r.created_at })),
        invites: q.pending.all(s.userId, now()),
        handle: me.handle,
        personalUrl: me.handle ? `${cfg.appUrl}/friend/${me.handle}` : null,
        share: sharingOf(settings(me)),
        zoneSize: ['small', 'large'].includes(settings(me).zoneSize) ? settings(me).zoneSize : 'medium',
        emailReady: mailer.configured(),
        canInviteNewPeople: maySignUp(me),
        inviteDays: INVITE_DAYS,
      });
    }

    if (p === '/api/invites' && m === 'POST') {
      const s = mutating(req);
      const b = await readJson(req, 2048);
      if (b.email === undefined || b.email === '') {
        if (!limits.link.take(s.userId)) throw new HttpError(429, 'Too many invitations. Try again later.');
        const inv = createInvite(s.userId, null);
        audit.log('invite.created', { user: s.userId, detail: 'one-time link', ip });
        return ok({ ok: true, url: inv.url });
      }
      const email = normalizeEmail(b.email);
      if (!validEmail(email)) throw new HttpError(400, 'Enter a valid email address');
      if (!mailer.configured()) throw new HttpError(400, 'Email is not set up on this server. Copy an invite link instead.');
      if (!limits.email.take(s.userId)) throw new HttpError(429, 'You have sent a lot of invitations today. Try again tomorrow.');
      const me = q.user.get(s.userId);
      const name = displayName(me);
      const inv = createInvite(s.userId, email);
      try {
        await mailer.send({
          to: email,
          subject: `${name} invited you to Voyageur`,
          text: `${name} wants to be your friend on Voyageur, a self-hosted training dashboard.\n\nOpen this link to accept:\n${inv.url}\n\nThe link works once and expires in ${INVITE_DAYS} days.\nIf you were not expecting this, you can ignore this email.\n`,
        });
      } catch (e) {
        q.delInvite.run(inv.id, s.userId);
        log.warn('invite email failed:', e.message);
        throw new HttpError(502, s.isAdmin ? `The email could not be sent: ${e.message}` : 'The email could not be sent. Copy an invite link instead, or tell your admin.');
      }
      audit.log('invite.emailed', { user: s.userId, detail: email, ip });
      return ok();
    }

    const im = p.match(/^\/api\/invites\/(\d{1,12})$/);
    if (im && m === 'DELETE') {
      const s = mutating(req);
      if (q.delInvite.run(Number(im[1]), s.userId).changes) audit.log('invite.revoked', { user: s.userId, ip });
      return ok();
    }

    // Public: what an invitation link shows before the visitor signs in.
    if (p === '/api/invites/preview' && m === 'POST') {
      auth.checkOrigin(req);
      if (!limits.public.take(ip)) throw new HttpError(429, 'Too many attempts. Wait a few minutes.');
      const { token } = await readJson(req, 1024);
      const { inv, inviter } = liveInvite(token);
      return ok({ from: displayName(inviter), canSignUp: maySignUp(inviter), email: inv.email });
    }

    if (p === '/api/invites/accept' && m === 'POST') {
      const s = mutating(req);
      const { token } = await readJson(req, 1024);
      const { inv, inviter } = liveInvite(token);
      if (inviter.id === s.userId) throw new HttpError(400, 'This is your own invitation. Send the link to a friend.');
      tx(db, () => {
        if (!q.claim.run(now(), inv.id).changes) throw new HttpError(404, 'This invitation has already been used.');
        q.usedBy.run(s.userId, inv.id);
        befriend(s.userId, inviter.id);
      });
      audit.log('friend.added', { user: s.userId, detail: `accepted an invitation from ${displayName(inviter)}`, ip });
      audit.log('friend.added', { user: inviter.id, actor: s.userId, detail: 'invitation accepted', ip });
      return ok({ ok: true, name: displayName(inviter) });
    }

    if (p === '/api/invites/signup' && m === 'POST') {
      auth.checkOrigin(req);
      if (!limits.public.take(ip)) throw new HttpError(429, 'Too many attempts. Wait a few minutes.');
      const b = await readJson(req, 2048);
      const { inv, inviter } = liveInvite(b.token);
      if (!maySignUp(inviter)) throw new HttpError(403, 'This invitation cannot create a new account. Ask the server admin for one, then open the link again.');
      // An emailed invitation only creates an account for the address it was sent to.
      const email = inv.email || normalizeEmail(b.email);
      if (!validEmail(email)) throw new HttpError(400, 'Enter a valid email address');
      const name = String(b.name || '').trim().slice(0, 80);
      if (!name) throw new HttpError(400, 'Enter your name');
      const problem = passwordProblem(b.password, { email, name });
      if (problem) throw new HttpError(400, problem);
      const username = normalizeUsername(b.username);
      const userProblem = usernameProblem(username);
      if (userProblem) throw new HttpError(400, userProblem);
      if (q.handleOwner.get(username)) throw new HttpError(409, 'That username is taken. Try another.');
      // A copied link carries no address, so anyone holding it could type someone else's. With email set up,
      // the address gets a code first and the account is only made with it.
      if (!inv.email && mailer.configured()) {
        if (q.byEmail.get(email)) throw new HttpError(409, 'Could not create that account. If you already have one, sign in and then accept the invitation.');
        const sent = signupCodes.get(inv.id);
        const code = String(b.code || '').replace(/\s/g, '');
        if (!code || !sent || sent.email !== email || sent.expires < now()) {
          if (!limits.email.take(`code${inv.id}`)) throw new HttpError(429, 'Too many codes for this invitation today. Try again tomorrow.');
          const fresh = String(randomInt(0, 1_000_000)).padStart(6, '0');
          signupCodes.set(inv.id, { email, hash: sha256(fresh), expires: now() + 15 * 60, tries: 0 });
          try {
            await mailer.send({ to: email, subject: 'Your Voyageur sign-up code', text: `Your code to finish creating your Voyageur account: ${fresh}\n\nIt works for 15 minutes. If you did not ask for this, you can ignore this email.\n` });
          } catch (e) {
            signupCodes.delete(inv.id);
            log.warn('sign-up code email failed:', e.message);
            throw new HttpError(502, 'The code could not be emailed. Check the address, or ask whoever invited you.');
          }
          return ok({ needsCode: true, email });
        }
        if (++sent.tries > 5) { signupCodes.delete(inv.id); throw new HttpError(400, 'Too many wrong codes. Press Create account again for a new one.'); }
        if (!safeEqual(sha256(code), sent.hash)) throw new HttpError(400, 'That code is not right. Use the newest email.');
        signupCodes.delete(inv.id);
      }
      // Claim first, so one invitation can never create two accounts.
      if (!q.claim.run(now(), inv.id).changes) throw new HttpError(404, 'This invitation has already been used.');
      let id;
      try {
        id = await auth.createLocalUser({ email, name, password: b.password, actor: inviter.id, ip });
      } catch (e) {
        q.release.run(inv.id);
        if (e.status === 409) throw new HttpError(409, 'Could not create that account. If you already have one, sign in and then accept the invitation.');
        throw e;
      }
      // Someone may have taken the name in the last moment; the account still exists and can pick another in Profile.
      try { q.setHandle.run(username, id); } catch { /* chosen later */ }
      q.usedBy.run(id, inv.id);
      befriend(id, inviter.id);
      audit.log('friend.added', { user: inviter.id, actor: id, detail: `${email} joined from an invitation`, ip });
      auth.startSession(req, res, id, null);
      return ok();
    }

    if (p === '/api/friends/handle' && m === 'PUT') {
      const s = mutating(req);
      const b = await readJson(req, 1024);
      const handle = normalizeUsername(b.handle);
      const problem = handle && usernameProblem(handle);
      if (problem) throw new HttpError(400, problem);
      if (!limits.handle.take(s.userId)) throw new HttpError(429, 'Too many changes. Try again later.');
      try {
        q.setHandle.run(handle || null, s.userId);
      } catch (e) {
        if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'That username is taken. Try another.');
        throw e;
      }
      audit.log('friend.handle', { user: s.userId, detail: handle || 'removed', ip });
      return ok();
    }

    // Someone opened a personal address. Anyone can guess these, so it only creates a request that
    // the owner has to approve. The answer is the same whether or not the address exists.
    if (p === '/api/friends/requests' && m === 'POST') {
      const s = mutating(req);
      if (!limits.request.take(s.userId)) throw new HttpError(429, 'Too many requests. Try again later.');
      const b = await readJson(req, 1024);
      // A username, or an exact email address. Names are not unique and partial matches would let anyone list the
      // server's members, so neither is searched. The answer is the same whether or not someone matches.
      const term = String(b.handle ?? b.query ?? '').trim().slice(0, 120);
      const target = term.includes('@') && !term.startsWith('@') ? q.byEmail.get(normalizeEmail(term)) : q.byHandle.get(normalizeUsername(term));
      if (target && target.id !== s.userId && !areFriends(s.userId, target.id)) {
        // If they had already asked you, asking them back accepts it.
        if (q.getRequest.get(target.id, s.userId)) befriend(s.userId, target.id);
        else q.addRequest.run(s.userId, target.id, now());
        audit.log('friend.requested', { user: s.userId, ip });
      }
      return ok();
    }

    const rm = p.match(/^\/api\/friends\/requests\/(\d{1,12})$/);
    if (rm && (m === 'POST' || m === 'DELETE')) {
      const s = mutating(req);
      const from = Number(rm[1]);
      if (!q.getRequest.get(from, s.userId)) throw new HttpError(404, 'That request is gone');
      if (m === 'POST') {
        befriend(s.userId, from);
        audit.log('friend.added', { user: s.userId, detail: 'approved a request', ip });
      } else q.delRequest.run(from, s.userId);
      return ok();
    }

    const fm = p.match(/^\/api\/friends\/(\d{1,12})$/);
    if (fm && m === 'DELETE') {
      const s = mutating(req);
      if (q.delFriend.run(...pair(s.userId, Number(fm[1]))).changes) audit.log('friend.removed', { user: s.userId, ip });
      return ok();
    }

    // ----- admin: email and invitation settings -----
    if (p === '/api/admin/email' && m === 'GET') {
      requireAdmin(req);
      return ok({ smtp: mailer.publicSettings(), inviteSignup: openSignup(), localLogin: cfg.localLogin });
    }
    if (p === '/api/admin/email' && (m === 'PUT' || m === 'DELETE')) {
      const s = requireAdmin(req, { mutate: true });
      if (m === 'DELETE') {
        mailer.clear();
        audit.log('admin.email_removed', { actor: s.userId, ip });
      } else {
        const b = await readJson(req, 4096);
        mailer.save(b);
        audit.log('admin.email_saved', { actor: s.userId, detail: `${mailer.publicSettings().host}:${mailer.publicSettings().port}`, ip });
      }
      return ok();
    }
    if (p === '/api/admin/email/test' && m === 'POST') {
      const s = requireAdmin(req, { mutate: true });
      if (!limits.link.take(`test${s.userId}`)) throw new HttpError(429, 'Too many test emails. Try again later.');
      const b = await readJson(req, 1024);
      const to = normalizeEmail(b.to);
      if (!validEmail(to)) throw new HttpError(400, 'Enter an address to send the test to');
      try {
        await mailer.send({ to, subject: 'Voyageur test email', text: 'Email from your Voyageur server is working.\n' });
      } catch (e) {
        throw new HttpError(502, `Test failed: ${e.message}`);
      }
      audit.log('admin.email_test', { actor: s.userId, detail: to, ip });
      return ok({ ok: true, message: `Test email sent to ${to}` });
    }
    if (p === '/api/admin/invites' && m === 'PUT') {
      const s = requireAdmin(req, { mutate: true });
      const b = await readJson(req, 1024);
      if (typeof b.signup !== 'boolean') throw new HttpError(400, 'signup must be true or false');
      q.metaSet.run(b.signup ? '1' : '0');
      audit.log('admin.invite_signup', { actor: s.userId, detail: b.signup ? 'members may invite new people' : 'only admins may invite new people', ip });
      return ok();
    }
    return false;
  }

  return {
    route,
    areFriends,
    // Friends with their name, username and what they let others see of their Journey.
    league: (id) => q.friends.all(id).map((f) => ({ id: f.id, name: displayName(f), username: f.handle || null, settings: settings(f), game: sharingOf(settings(f)).game && settings(f).game !== false })),
    // Null for an account that no longer exists or is disabled.
    nameOf: (id) => { const u = q.user.get(id); return u && !u.disabled ? displayName(u) : null; },
    requests: (id) => q.incoming.all(id).map((r) => ({ id: r.id, name: displayName(r), at: r.created_at })),
    sharesRecent: (id) => { const u = q.user.get(id); return !!u && !u.disabled && sharingOf(settings(u)).recent; },
    attach: (s) => { social = s; },
  };
}
