// Authentik (or any OpenID Connect provider) login: authorization code flow with PKCE,
// state + nonce, ID-token signature verification against the provider's JWKS,
// optional group allow-list, and server-side sessions.
import { createPublicKey, verify as cryptoVerify, createHmac, constants } from 'node:crypto';
import { randomToken, sha256, safeEqual, cookie, parseCookies, HttpError, clientIp } from './security.js';
import { now, tx } from './db.js';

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

export function createAuth(cfg, db, log, audit) {
  const secure = cfg.secure;
  const SESSION_COOKIE = secure ? '__Host-ridgeline' : 'ridgeline';
  const FLOW_COOKIE = secure ? '__Host-ridgeline-flow' : 'ridgeline-flow';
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
    insertFlow: db.prepare('INSERT INTO login_flows (state_hash, nonce, verifier, browser_hash, expires_at) VALUES (?,?,?,?,?)'),
    takeFlow: db.prepare('DELETE FROM login_flows WHERE state_hash = ? RETURNING nonce, verifier, browser_hash, expires_at'),
    gcFlows: db.prepare('DELETE FROM login_flows WHERE expires_at < ?'),
    upsertUser: db.prepare(`INSERT INTO users (iss, sub, email, name, is_admin, created_at, last_login_at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(iss, sub) DO UPDATE SET email=excluded.email, name=excluded.name, is_admin=excluded.is_admin, last_login_at=excluded.last_login_at
      RETURNING id, disabled`),
    insertSession: db.prepare('INSERT INTO sessions (id_hash, user_id, csrf, id_token, created_at, expires_at, last_seen_at, user_agent, ip) VALUES (?,?,?,?,?,?,?,?,?)'),
    getSession: db.prepare(`SELECT s.id_hash, s.user_id, s.csrf, s.expires_at, s.last_seen_at, s.id_token, u.email, u.name, u.is_admin, u.admin_local, u.disabled, u.settings, u.created_at
      FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?`),
    anyAdmin: db.prepare('SELECT 1 FROM users WHERE (is_admin = 1 OR admin_local = 1) AND disabled = 0 LIMIT 1'),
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
  function bootstrapAdmin(uid, ip) {
    if (!stmt.anyAdmin.get()) {
      stmt.makeLocalAdmin.run(uid);
      audit.log('admin.bootstrap', { user: uid, detail: 'First sign-in on a server with no admin: made admin', ip });
    }
  }

  return {
    SESSION_COOKIE,

    session(req) {
      const sid = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (!sid || sid.length > 100) return null;
      const id = sha256(sid);
      const s = stmt.getSession.get(id);
      if (!s) return null;
      const t = now();
      if (s.expires_at < t || s.disabled) {
        stmt.delSession.run(id);
        return null;
      }
      if (t - s.last_seen_at > 300) stmt.touch.run(t, id);
      let settings = {};
      try { settings = JSON.parse(s.settings); } catch { /* default */ }
      return {
        idHash: id, userId: s.user_id, csrf: s.csrf, email: s.email, name: s.name, isAdmin: !!(s.is_admin || s.admin_local),
        adminVia: s.is_admin ? 'group' : s.admin_local ? 'local' : null, settings, idToken: s.id_token, createdAt: s.created_at,
      };
    },

    async login(req, res) {
      if (cfg.devAuth) {
        const u = upsertUser('dev', 'dev-user', 'dev@localhost', 'Dev User', false);
        bootstrapAdmin(u.id, clientIp(req, cfg.trustProxy));
        audit.log('login', { user: u.id, detail: 'dev login', ip: clientIp(req, cfg.trustProxy) });
        startSession(req, res, u.id, null);
        res.writeHead(302, { Location: '/' }).end();
        return;
      }
      const m = await discovery();
      const state = randomToken(32);
      const nonce = randomToken(32);
      const verifier = randomToken(48);
      const browser = randomToken(32);
      const challenge = sha256Buf(verifier).toString('base64url');
      tx(db, () => stmt.insertFlow.run(sha256(state), nonce, verifier, sha256(browser), now() + FLOW_TTL));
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
      const u = upsertUser(claims.iss, claims.sub, info.email || claims.email, info.name || claims.name || claims.preferred_username, isAdmin);
      if (u.disabled) {
        audit.log('login.blocked', { user: u.id, detail: 'account disabled by an admin', ip });
        return fail(403, 'Your account has been disabled on this server. Ask the admin to turn it back on.');
      }
      bootstrapAdmin(u.id, ip);
      audit.log('login', { user: u.id, ip });
      res.appendHeader('Set-Cookie', clearFlow);
      startSession(req, res, u.id, tok.id_token);
      res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' }).end();
    },

    async logout(session, res, ip) {
      let redirect = '/';
      if (session) {
        const row = stmt.delSession.get(session.idHash);
        audit.log('logout', { user: session.userId, ip });
        if (!cfg.devAuth) {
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
      const origin = req.headers.origin;
      if (origin && origin !== cfg.appOrigin) throw new HttpError(403, 'Cross-origin request blocked');
      const sfs = req.headers['sec-fetch-site'];
      if (sfs && sfs !== 'same-origin' && sfs !== 'none') throw new HttpError(403, 'Cross-site request blocked');
      const t = req.headers['x-csrf-token'];
      if (!t || !safeEqual(t, session.csrf)) throw new HttpError(403, 'Missing or invalid CSRF token');
    },
  };
}

function sha256Buf(s) {
  return Buffer.from(sha256(s), 'hex');
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
