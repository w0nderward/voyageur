// Authentik (or any OpenID Connect provider) login: authorization code flow with PKCE,
// state + nonce, ID-token signature verification against the provider's JWKS,
// optional group allow-list, and server-side sessions.
import { createPublicKey, verify as cryptoVerify, createHmac, constants } from 'node:crypto';
import { randomToken, sha256, safeEqual, cookie, parseCookies, HttpError, clientIp } from './security.js';
import { now, tx } from './db.js';
import { hashPassword, verifyPassword, burnTime, passwordProblem, normalizeEmail, validEmail } from './passwords.js';
import { RateLimiter } from './security.js';
import { createMfa } from './totp.js';

const FLOW_TTL = 600;
const ALGS = {
  RS256: { hash: 'sha256', kty: 'RSA' },
  RS384: { hash: 'sha384', kty: 'RSA' },
  RS512: { hash: 'sha512', kty: 'RSA' },
  PS256: { hash: 'sha256', kty: 'RSA', pss: 32 },
  PS384: { hash: 'sha384', kty: 'RSA', pss: 48 },
  PS512: { hash: 'sha512', kty: 'RSA', pss: 64 },
  ES256: { hash: 'sha256', kty: 'EC' },
  ES384: { hash: 'sha384', kty: 'EC' },
  ES512: { hash: 'sha512', kty: 'EC' },
  HS256: { hash: 'sha256', hmac: true },
  HS384: { hash: 'sha384', hmac: true },
  HS512: { hash: 'sha512', hmac: true },
};

async function getJson(url, init = {}) {
  const res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${new URL(url).pathname} returned HTTP ${res.status}`);
  try { return JSON.parse(text); } catch { throw new Error(`${new URL(url).pathname} did not return JSON`); }
}

const b64json = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));

export function verifyJwt(token, { keys, hmacSecret, issuer, clientId, nonce, clockSkew = 60, nowSec = now() }) {
  const parts = String(token).split('.');
  if (parts.length !== 3) throw new Error('ID token is not a JWS');
  const header = b64json(parts[0]);
  const payload = b64json(parts[1]);
  const sig = Buffer.from(parts[2], 'base64url');
  const alg = ALGS[header.alg];
  if (!alg) throw new Error(`ID token algorithm ${header.alg} is not allowed`);
  const data = Buffer.from(`${parts[0]}.${parts[1]}`);
  let ok = false;
  if (alg.hmac) {
    if (!hmacSecret) throw new Error('HMAC-signed ID token but no client secret');
    const mac = createHmac(alg.hash, hmacSecret).update(data).digest();
    ok = mac.length === sig.length && safeEqual(mac.toString('hex'), sig.toString('hex'));
  } else {
    const candidates = keys.filter((k) => k.kty === alg.kty && (!k.use || k.use === 'sig') && (!header.kid || k.kid === header.kid));
    if (!candidates.length) {
      const e = new Error('No matching signing key');
      e.unknownKid = true;
      throw e;
    }
    for (const jwk of candidates) {
      const key = createPublicKey({ key: jwk, format: 'jwk' });
      const opts = { key };
      if (alg.kty === 'EC') opts.dsaEncoding = 'ieee-p1363';
      if (alg.pss) { opts.padding = constants.RSA_PKCS1_PSS_PADDING; opts.saltLength = alg.pss; }
      if (cryptoVerify(alg.hash, data, opts, sig)) { ok = true; break; }
    }
  }
  if (!ok) throw new Error('ID token signature is invalid');
  if (payload.iss !== issuer) throw new Error('ID token issuer mismatch');
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(clientId)) throw new Error('ID token audience mismatch');
  if (aud.length > 1 && payload.azp !== clientId) throw new Error('ID token azp mismatch');
  if (typeof payload.exp !== 'number' || payload.exp < nowSec - clockSkew) throw new Error('ID token expired');
  if (typeof payload.iat === 'number' && payload.iat > nowSec + clockSkew) throw new Error('ID token issued in the future');
  if (nonce !== undefined && (typeof payload.nonce !== 'string' || !safeEqual(payload.nonce, nonce))) throw new Error('ID token nonce mismatch');
  if (!payload.sub) throw new Error('ID token has no subject');
  return payload;
}

const RECENT_SIGNIN_S = 10 * 60;

export function createAuth(cfg, db, log, audit) {
  const secure = cfg.secure;
  const SESSION_COOKIE = secure ? '__Host-voyageur' : 'voyageur';
  const FLOW_COOKIE = secure ? '__Host-voyageur-flow' : 'voyageur-flow';
  let meta = null;
  let metaAt = 0;
  let jwks = { keys: [] };
  let jwksAt = 0;

  async function discovery() {
    if (meta && Date.now() - metaAt < 3600_000) return meta;
    const m = await getJson(new URL('.well-known/openid-configuration', cfg.oidc.issuer).href);
    const norm = (s) => String(s || '').replace(/\/+$/, '');
    if (norm(m.issuer) !== norm(cfg.oidc.issuer)) throw new Error(`Discovered issuer ${m.issuer} does not match OIDC_ISSUER`);
    for (const k of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) {
      if (!m[k]) throw new Error(`Provider metadata is missing ${k}`);
      if (cfg.secure && !String(m[k]).startsWith('https://')) throw new Error(`${k} must use https`);
    }
    meta = m;
    metaAt = Date.now();
    return m;
  }

  async function keys(force = false) {
    const m = await discovery();
    if (!force && jwks.keys.length && Date.now() - jwksAt < 3600_000) return jwks.keys;
    if (force && Date.now() - jwksAt < 30_000) return jwks.keys; // limit refetches
    jwks = await getJson(m.jwks_uri);
    if (!Array.isArray(jwks.keys)) jwks = { keys: [] };
    jwksAt = Date.now();
    return jwks.keys;
  }

  const stmt = {
    insertFlow: db.prepare('INSERT INTO login_flows (state_hash, nonce, verifier, browser_hash, expires_at, link_user) VALUES (?,?,?,?,?,?)'),
    takeFlow: db.prepare('DELETE FROM login_flows WHERE state_hash = ? RETURNING nonce, verifier, browser_hash, expires_at, link_user'),
    findIdentity: db.prepare('SELECT id, user_id FROM identities WHERE iss = ? AND sub = ?'),
    insertIdentity: db.prepare('INSERT OR IGNORE INTO identities (user_id, iss, sub, email, linked_at) VALUES (?,?,?,?,?)'),
    userById: db.prepare('SELECT id, iss, disabled FROM users WHERE id = ?'),
    updLinked: db.prepare('UPDATE users SET is_admin = ?, last_login_at = ? WHERE id = ?'),
    setGroupAdmin: db.prepare('UPDATE users SET is_admin = ? WHERE id = ?'),
    userIdentities: db.prepare('SELECT id, user_id FROM identities WHERE user_id = ?'),
    anyUserByEmail: db.prepare('SELECT id FROM users WHERE lower(email) = ? LIMIT 1'),
    pwUserByEmail: db.prepare('SELECT id, password_hash, disabled, must_change_password FROM users WHERE lower(email) = ? AND password_hash IS NOT NULL'),
    insertLocal: db.prepare(`INSERT INTO users (iss, sub, email, name, is_admin, admin_local, password_hash, password_changed_at, must_change_password, created_at)
      VALUES ('local', ?, ?, ?, 0, ?, ?, ?, ?, ?) RETURNING id`),
    setPassword: db.prepare('UPDATE users SET password_hash = ?, password_changed_at = ?, must_change_password = ? WHERE id = ?'),
    pwOf: db.prepare('SELECT password_hash, email, name FROM users WHERE id = ?'),
    touchLogin: db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?'),
    delOtherSessions: db.prepare('DELETE FROM sessions WHERE user_id = ? AND id_hash <> ?'),
    delAllSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
    // Keys that can read someone's data: read API keys and the widget/calendar feeds. Shortcut (ingest)
    // tokens can only send data in, so they stay and the daily Shortcut keeps working.
    delReadTokens: db.prepare("DELETE FROM api_tokens WHERE user_id = ? AND scope = 'read'"),
    delFeedTokens: db.prepare('DELETE FROM feed_tokens WHERE user_id = ?'),
    gcFlows: db.prepare('DELETE FROM login_flows WHERE expires_at < ?'),
    upsertUser: db.prepare(`INSERT INTO users (iss, sub, email, name, is_admin, created_at, last_login_at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(iss, sub) DO UPDATE SET email=excluded.email, name=excluded.name, is_admin=excluded.is_admin, last_login_at=excluded.last_login_at
      RETURNING id, disabled`),
    insertSession: db.prepare('INSERT INTO sessions (id_hash, user_id, csrf, id_token, created_at, expires_at, last_seen_at, user_agent, ip) VALUES (?,?,?,?,?,?,?,?,?)'),
    getSession: db.prepare(`SELECT s.id_hash, s.user_id, s.csrf, s.created_at AS signed_in_at, s.expires_at, s.last_seen_at, s.id_token, u.email, u.name, u.is_admin, u.admin_local, u.disabled, u.must_change_password, u.settings, u.created_at
      FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?`),
    anyAdmin: db.prepare('SELECT 1 FROM users WHERE is_admin = 1 OR admin_local = 1 LIMIT 1'),
    adminClaimed: db.prepare("SELECT 1 FROM meta WHERE k = 'admin_claimed'"),
    claimAdmin: db.prepare("INSERT OR IGNORE INTO meta (k, v) VALUES ('admin_claimed', '1')"),
    makeLocalAdmin: db.prepare('UPDATE users SET admin_local = 1 WHERE id = ?'),
    touch: db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?'),
    delSession: db.prepare('DELETE FROM sessions WHERE id_hash = ? RETURNING id_token'),
    gcSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
  };

  setInterval(() => {
    const t = now();
    stmt.gcFlows.run(t);
    stmt.gcSessions.run(t);
  }, 3600_000).unref();

  function startSession(req, res, userId, idToken) {
    const sid = randomToken(32);
    const t = now();
    const ttl = cfg.sessionHours * 3600;
    const ua = String(req.headers['user-agent'] || '').slice(0, 300);
    stmt.insertSession.run(sha256(sid), userId, randomToken(24), idToken || null, t, t + ttl, t, ua, clientIp(req, cfg.trustProxy));
    res.appendHeader('Set-Cookie', cookie(SESSION_COOKIE, sid, { maxAge: ttl, secure }));
  }

  function upsertUser(iss, sub, email, name, isAdmin) {
    return stmt.upsertUser.get(iss, sub, email || null, name || null, isAdmin ? 1 : 0, now(), now());
  }
  // The very first person to sign in becomes admin when no Authentik admin group is configured.
  // Only the very first sign-in on a new server is made admin. Once a server has had an admin, losing
  // that admin (disabled, removed) never hands admin rights to whoever signs in next: use `vy make-admin`.
  function bootstrapAdmin(uid, ip) {
    if (stmt.adminClaimed.get()) return;
    if (stmt.anyAdmin.get()) { stmt.claimAdmin.run(); return; }
    tx(db, () => { stmt.makeLocalAdmin.run(uid); stmt.claimAdmin.run(); });
    audit.log('admin.bootstrap', { user: uid, detail: 'First sign-in on a new server: made admin', ip });
  }

  // Wrong-password attempts per email address (counted whether or not the account exists, so this
  // cannot be used to find out which addresses have accounts) and per IP address.
  const failsByEmail = new RateLimiter(10, 15 * 60_000);
  const failsByIp = new RateLimiter(20, 15 * 60_000);
  const mfa = createMfa(cfg, db);

  function checkOrigin(req) {
    const origin = req.headers.origin;
    if (origin && origin !== cfg.appOrigin) throw new HttpError(403, 'Cross-origin request blocked');
    const sfs = req.headers['sec-fetch-site'];
    if (sfs && sfs !== 'same-origin' && sfs !== 'none') throw new HttpError(403, 'Cross-site request blocked');
  }

  const self = {
    SESSION_COOKIE,
    startSession,
    checkOrigin,

    session(req) {
      const sid = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (!sid || sid.length > 100) return null;
      const id = sha256(sid);
      const s = stmt.getSession.get(id);
      if (!s) return null;
      const t = now();
      // Sessions also end after SESSION_IDLE_HOURS without use (a forgotten tablet, a borrowed laptop).
      if (s.expires_at < t || s.disabled || t - s.last_seen_at > cfg.sessionIdleHours * 3600) {
        stmt.delSession.run(id);
        return null;
      }
      if (t - s.last_seen_at > 300) stmt.touch.run(t, id);
      let settings = {};
      try { settings = JSON.parse(s.settings); } catch { /* default */ }
      return {
        idHash: id, userId: s.user_id, csrf: s.csrf, email: s.email, name: s.name, isAdmin: !!(s.is_admin || s.admin_local),
        adminVia: s.is_admin ? 'group' : s.admin_local ? 'local' : null, settings, idToken: s.id_token, createdAt: s.created_at,
        mustChangePassword: !!s.must_change_password, signedInAt: s.signed_in_at,
      };
    },

    async login(req, res, { linkUser = null } = {}) {
      if (!cfg.devAuth && !cfg.oidc.enabled) throw new HttpError(404, 'Authentik sign-in is not set up on this server');
      if (cfg.devAuth) {
        // Preview only: /auth/login?as=member signs in as a plain member with no data, to see what they see.
        const member = new URL(req.url, 'http://x').searchParams.get('as') === 'member';
        const u = member ? upsertUser('dev', 'dev-member', 'member@localhost', 'Sam Member', false) : upsertUser('dev', 'dev-user', 'dev@localhost', 'Dev User', false);
        if (!member) bootstrapAdmin(u.id, clientIp(req, cfg.trustProxy));
        audit.log('login', { user: u.id, detail: 'dev login', ip: clientIp(req, cfg.trustProxy) });
        startSession(req, res, u.id, null);
        res.writeHead(302, { Location: '/' }).end();
        return;
      }
      let m;
      try {
        m = await discovery();
      } catch (e) {
        log.warn('OIDC discovery failed:', e.message);
        throw new HttpError(502, `Could not reach Authentik (${e.message}). Check OIDC_ISSUER with: voyageur check`);
      }
      const state = randomToken(32);
      const nonce = randomToken(32);
      const verifier = randomToken(48);
      const browser = randomToken(32);
      const challenge = sha256Buf(verifier).toString('base64url');
      tx(db, () => stmt.insertFlow.run(sha256(state), nonce, verifier, sha256(browser), now() + FLOW_TTL, linkUser));
      const u = new URL(m.authorization_endpoint);
      u.search = new URLSearchParams({
        response_type: 'code',
        client_id: cfg.oidc.clientId,
        redirect_uri: `${cfg.appUrl}/auth/callback`,
        scope: cfg.oidc.scopes,
        state,
        nonce,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      }).toString();
      res.writeHead(302, {
        Location: u.href,
        'Set-Cookie': cookie(FLOW_COOKIE, browser, { maxAge: FLOW_TTL, secure }),
        'Cache-Control': 'no-store',
      }).end();
    },

    async callback(req, res, url) {
      const clearFlow = cookie(FLOW_COOKIE, '', { maxAge: 0, secure });
      const fail = (status, msg) => {
        res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': clearFlow, 'Cache-Control': 'no-store' });
        res.end(`<!doctype html><meta charset="utf-8"><title>Sign-in failed</title><link rel="stylesheet" href="/styles.css"><main class="center-card"><h1>Sign-in failed</h1><p>${escapeHtml(msg)}</p><p><a class="btn" href="/">Try again</a></p></main>`);
      };
      if (url.searchParams.get('error')) return fail(400, `The identity provider said: ${url.searchParams.get('error')}`);
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      if (!code || !state || state.length > 200 || code.length > 2000) return fail(400, 'Missing code or state.');
      const flow = tx(db, () => stmt.takeFlow.get(sha256(state)));
      const browser = parseCookies(req.headers.cookie)[FLOW_COOKIE];
      if (!flow || flow.expires_at < now()) return fail(400, 'This sign-in link expired. Please start again.');
      if (!browser || !safeEqual(sha256(browser), flow.browser_hash)) return fail(400, 'Sign-in was started in a different browser.');

      const m = await discovery();
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: `${cfg.appUrl}/auth/callback`,
        code_verifier: flow.verifier,
      });
      const basic = Buffer.from(`${encodeURIComponent(cfg.oidc.clientId)}:${encodeURIComponent(cfg.oidc.clientSecret)}`).toString('base64');
      let tok;
      try {
        tok = await getJson(m.token_endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${basic}`, Accept: 'application/json' },
          body,
        });
      } catch (e) {
        log.warn('token exchange failed', e.message);
        return fail(502, 'Could not complete sign-in with the identity provider.');
      }
      if (!tok.id_token) return fail(502, 'The identity provider did not return an ID token (is the "openid" scope enabled?).');

      let claims;
      const verifyOpts = { issuer: m.issuer, clientId: cfg.oidc.clientId, hmacSecret: cfg.oidc.clientSecret, nonce: flow.nonce };
      try {
        try {
          claims = verifyJwt(tok.id_token, { ...verifyOpts, keys: await keys() });
        } catch (e) {
          if (!e.unknownKid) throw e;
          claims = verifyJwt(tok.id_token, { ...verifyOpts, keys: await keys(true) });
        }
      } catch (e) {
        log.warn('id token rejected:', e.message);
        audit.log('login.failed', { detail: `ID token rejected: ${e.message}`, ip: clientIp(req, cfg.trustProxy) });
        return fail(401, 'The sign-in response could not be verified.');
      }

      let info = {};
      if (m.userinfo_endpoint && tok.access_token) {
        try {
          info = await getJson(m.userinfo_endpoint, { headers: { Authorization: `Bearer ${tok.access_token}`, Accept: 'application/json' } });
          if (info.sub !== claims.sub) info = {};
        } catch (e) {
          log.warn('userinfo failed', e.message);
        }
      }
      const groups = [].concat(claims.groups || [], info.groups || []).map(String);
      if (cfg.oidc.allowedGroups.length && !groups.some((g) => cfg.oidc.allowedGroups.includes(g))) {
        log.info(`login denied for sub=${claims.sub}: not in allowed groups`);
        audit.log('login.denied', { detail: `${claims.email || claims.sub}: not in allowed groups`, ip: clientIp(req, cfg.trustProxy) });
        return fail(403, 'Your account is not allowed to use this app. Ask the admin to add you to the right group in Authentik.');
      }
      const isAdmin = groups.some((g) => cfg.oidc.adminGroups.includes(g));
      const ip = clientIp(req, cfg.trustProxy);
      const email = info.email || claims.email || null;
      const displayName = info.name || claims.name || claims.preferred_username;
      const idp = new URL(cfg.oidc.issuer).host;

      // ---- linking Authentik to an account that is already signed in ----
      if (flow.link_user) {
        const cur = self.session(req);
        if (!cur || cur.userId !== flow.link_user) return fail(403, 'Sign in to Voyageur first, then link Authentik from your profile.');
        const existing = stmt.findIdentity.get(claims.iss, claims.sub);
        if (existing && existing.user_id !== cur.userId) {
          audit.log('identity.link_refused', { user: cur.userId, detail: `${idp} account already belongs to another Voyageur account`, ip });
          return fail(409, 'That Authentik account is already linked to a different Voyageur account. If you signed in to Voyageur with Authentik before, use "Sign in with Authentik" instead and ask the admin to remove the extra account.');
        }
        if (!existing) {
          if (stmt.userIdentities.all(cur.userId).length) return fail(409, 'This account is already linked to an Authentik account. Unlink it first.');
          stmt.insertIdentity.run(cur.userId, claims.iss, claims.sub, email, now());
        }
        stmt.setGroupAdmin.run(isAdmin ? 1 : 0, cur.userId);
        audit.log('identity.linked', { user: cur.userId, detail: `Linked ${idp}${email ? ` (${email})` : ''}`, ip });
        res.writeHead(302, { Location: '/profile?linked=1', 'Set-Cookie': clearFlow, 'Cache-Control': 'no-store' }).end();
        return;
      }

      // ---- normal sign-in ----
      let u;
      const idn = stmt.findIdentity.get(claims.iss, claims.sub);
      if (idn) {
        const owner = stmt.userById.get(idn.user_id);
        if (owner.iss === 'local') {
          stmt.updLinked.run(isAdmin ? 1 : 0, now(), owner.id);
          u = { id: owner.id, disabled: owner.disabled };
        } else {
          u = upsertUser(claims.iss, claims.sub, email, displayName, isAdmin);
        }
      } else {
        if (email && stmt.anyUserByEmail.get(email.toLowerCase())) {
          audit.log('login.denied', { detail: `${email}: an account with this email already exists; it must be linked from its profile`, ip });
          return fail(409, 'An account with this email address already exists on this server. Sign in with your password, then open Profile and choose "Link Authentik". After that you can use either one.');
        }
        u = upsertUser(claims.iss, claims.sub, email, displayName, isAdmin);
        stmt.insertIdentity.run(u.id, claims.iss, claims.sub, email, now());
      }
      if (u.disabled) {
        audit.log('login.blocked', { user: u.id, detail: 'account disabled by an admin', ip });
        return fail(403, 'Your account has been disabled on this server. Ask the admin to turn it back on.');
      }
      bootstrapAdmin(u.id, ip);
      audit.log('login', { user: u.id, detail: 'Authentik', ip });
      res.appendHeader('Set-Cookie', clearFlow);
      startSession(req, res, u.id, tok.id_token);
      res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' }).end();
    },

    // ----- local (password) accounts -----
    async localLogin(req, res, ip, body) {
      if (!cfg.localLogin) throw new HttpError(403, 'Password sign-in is turned off on this server');
      checkOrigin(req);
      // `npm run preview` only (DEV_LOGIN needs an http://127.0.0.1 address): the name "demo" stands for the demo person.
      const demo = cfg.devAuth && normalizeEmail(body?.email) === 'demo';
      const email = demo ? 'dev@localhost' : normalizeEmail(body?.email);
      const password = typeof body?.password === 'string' ? body.password : '';
      const wrong = () => new HttpError(401, 'Wrong email or password');
      if (failsByEmail.blocked(email) || failsByIp.blocked(ip)) {
        await burnTime(password.slice(0, 200));
        throw new HttpError(429, 'Too many failed attempts. Wait 15 minutes and try again.');
      }
      const u = (demo || validEmail(email)) && password && password.length <= 200 ? stmt.pwUserByEmail.get(email) : null;
      let ok = false;
      if (u) ok = await verifyPassword(password, u.password_hash);
      else await burnTime(password.slice(0, 200));
      if (!ok) {
        failsByEmail.take(email);
        failsByIp.take(ip);
        audit.log('login.failed', { user: u?.id ?? null, detail: `password sign-in for ${email.slice(0, 80) || 'no email'}`, ip });
        throw wrong();
      }
      if (u.disabled) {
        audit.log('login.blocked', { user: u.id, detail: 'account disabled by an admin', ip });
        throw new HttpError(403, 'Your account has been disabled on this server. Ask the admin to turn it back on.');
      }
      if (mfa.enabled(u.id)) {
        const code = typeof body.code === 'string' ? body.code.trim() : '';
        if (!code) throw new HttpError(401, 'Enter the code from your authenticator app', true, { mfa: true });
        // Wrong codes count like wrong passwords, so they cannot be guessed at leisure.
        if (!mfa.check(u.id, code)) {
          failsByEmail.take(email);
          failsByIp.take(ip);
          audit.log('login.failed', { user: u.id, detail: 'wrong two-step code', ip });
          throw new HttpError(401, 'That code is not right', true, { mfa: true });
        }
      }
      failsByEmail.reset(email);
      stmt.touchLogin.run(now(), u.id);
      bootstrapAdmin(u.id, ip);
      audit.log('login', { user: u.id, detail: 'password', ip });
      startSession(req, res, u.id, null);
      return { ok: true, mustChangePassword: !!u.must_change_password };
    },

    // Create a password account. Used by the admin page, the command line and the installer.
    async createLocalUser({ email, name, password, admin = false, mustChange = false, actor = null, ip = null }) {
      email = normalizeEmail(email);
      if (!validEmail(email)) throw new HttpError(400, 'Enter a valid email address');
      const problem = passwordProblem(password, { email, name });
      if (problem) throw new HttpError(400, problem);
      if (stmt.anyUserByEmail.get(email)) throw new HttpError(409, 'Someone with that email address already has an account');
      const hash = await hashPassword(password);
      const t = now();
      const row = stmt.insertLocal.get(`local:${randomToken(16)}`, email, String(name || '').trim().slice(0, 80) || null, admin ? 1 : 0, hash, t, mustChange ? 1 : 0, t);
      audit.log('account.created', { user: row.id, actor, detail: `Password account for ${email}${admin ? ' (admin)' : ''}`, ip });
      return row.id;
    },

    mfa,
    // Turning two-step sign-in on or off asks for the password again, so a borrowed session is not enough.
    async confirmPassword(userId, password, ip) {
      const row = stmt.pwOf.get(userId);
      const key = `u${userId}`;
      if (failsByEmail.blocked(key)) throw new HttpError(429, 'Too many failed attempts. Wait 15 minutes and try again.');
      if (!row?.password_hash || typeof password !== 'string' || password.length > 200 || !(await verifyPassword(password, row.password_hash))) {
        failsByEmail.take(key);
        audit.log('password.failed', { user: userId, detail: 'confirming a sensitive change', ip });
        throw new HttpError(403, 'Your password is not right');
      }
    },
    signOutOthers: (userId, keep) => stmt.delOtherSessions.run(userId, keep),
    // Removes every key that can read this person's data; returns how many.
    revokeReadKeys: (userId) => stmt.delReadTokens.run(userId).changes + stmt.delFeedTokens.run(userId).changes,

    // Before something a stolen session should not be able to do (make a read key, remove a sign-in method,
    // delete the account): the password again, or for accounts without one, a sign-in in the last 10 minutes.
    async confirmIdentity(session, password, ip) {
      const row = stmt.pwOf.get(session.userId);
      if (row?.password_hash && cfg.localLogin) {
        if (typeof password !== 'string' || !password) throw new HttpError(403, 'Enter your password to confirm', true, { reauth: 'password' });
        return self.confirmPassword(session.userId, password, ip);
      }
      if (now() - (session.signedInAt || 0) > RECENT_SIGNIN_S) {
        throw new HttpError(403, 'For your safety, sign out, sign in again and then try this within 10 minutes.', true, { reauth: 'signin' });
      }
    },

    // Set or change a password. `current` is required when the account already has one.
    async changePassword(userId, { current, next, mustChange = false, keepSession = null, ip = null, actor = null, requireCurrent = true }) {
      if (!cfg.localLogin) throw new HttpError(403, 'Password sign-in is turned off on this server');
      const row = stmt.pwOf.get(userId);
      if (!row) throw new HttpError(404, 'No such account');
      if (requireCurrent && row.password_hash) {
        if (typeof current !== 'string' || !(await verifyPassword(current, row.password_hash))) {
          audit.log('password.failed', { user: userId, detail: 'wrong current password', ip });
          throw new HttpError(403, 'Your current password is not right');
        }
      }
      const problem = passwordProblem(next, { email: row.email, name: row.name });
      if (problem) throw new HttpError(400, problem);
      stmt.setPassword.run(await hashPassword(next), now(), mustChange ? 1 : 0, userId);
      // Every other device is signed out when a password changes, and keys that can read data stop working.
      if (keepSession) stmt.delOtherSessions.run(userId, keepSession); else stmt.delAllSessions.run(userId);
      self.revokeReadKeys(userId);
      audit.log(row.password_hash ? 'password.changed' : 'password.set', { user: userId, actor, ip });
    },

    async logout(session, res, ip) {
      let redirect = '/';
      if (session) {
        const row = stmt.delSession.get(session.idHash);
        audit.log('logout', { user: session.userId, ip });
        if (!cfg.devAuth && cfg.oidc.enabled && row?.id_token) {
          try {
            const m = await discovery();
            if (m.end_session_endpoint) {
              const u = new URL(m.end_session_endpoint);
              if (row?.id_token) u.searchParams.set('id_token_hint', row.id_token);
              u.searchParams.set('post_logout_redirect_uri', `${cfg.appUrl}/`);
              u.searchParams.set('client_id', cfg.oidc.clientId);
              redirect = u.href;
            }
          } catch { /* fall back to local logout */ }
        }
      }
      res.appendHeader('Set-Cookie', cookie(SESSION_COOKIE, '', { maxAge: 0, secure }));
      return redirect;
    },

    requireCsrf(req, session) {
      checkOrigin(req);
      const t = req.headers['x-csrf-token'];
      if (!t || !safeEqual(t, session.csrf)) throw new HttpError(403, 'Missing or invalid CSRF token');
    },
  };
  return self;
}

function sha256Buf(s) {
  return Buffer.from(sha256(s), 'hex');
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
