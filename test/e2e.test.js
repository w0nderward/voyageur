// End-to-end: a fake Authentik and a fake Garmin API, the real app in between.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync, createSign, createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/index.js';
import { loadConfig } from '../server/config.js';
import { verifyJwt } from '../server/auth.js';

const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

function signJwt(payload, key, kid, alg = 'RS256') {
  const head = b64({ alg, kid, typ: 'JWT' });
  const body = b64(payload);
  const sig = createSign('sha256').update(`${head}.${body}`).sign(alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key);
  return `${head}.${body}.${sig.toString('base64url')}`;
}

const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...rsa.publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' };

async function fakeAuthentik() {
  const codes = new Map();
  let port;
  const srv = createServer((req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${port}`);
    const iss = `http://127.0.0.1:${port}/application/o/ridgeline/`;
    const json = (o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/application/o/ridgeline/.well-known/openid-configuration') {
      return json({
        issuer: iss,
        authorization_endpoint: `http://127.0.0.1:${port}/application/o/authorize/`,
        token_endpoint: `http://127.0.0.1:${port}/application/o/token/`,
        userinfo_endpoint: `http://127.0.0.1:${port}/application/o/userinfo/`,
        jwks_uri: `http://127.0.0.1:${port}/application/o/ridgeline/jwks/`,
        end_session_endpoint: `http://127.0.0.1:${port}/application/o/ridgeline/end-session/`,
      });
    }
    if (u.pathname === '/application/o/ridgeline/jwks/') return json({ keys: [jwk] });
    if (u.pathname === '/application/o/token/') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const p = new URLSearchParams(body);
        const auth = Buffer.from(String(req.headers.authorization).slice(6), 'base64').toString();
        const c = codes.get(p.get('code'));
        codes.delete(p.get('code'));
        if (auth !== 'ridgeline:s3cret' || !c) return json({ error: 'invalid_grant' }, 400);
        if (createHash('sha256').update(p.get('code_verifier')).digest('base64url') !== c.challenge) return json({ error: 'invalid_grant', d: 'pkce' }, 400);
        const t = Math.floor(Date.now() / 1000);
        const id_token = signJwt({ iss, aud: 'ridgeline', sub: c.sub, exp: t + 300, iat: t, nonce: c.nonce, email: `${c.sub}@example.com`, name: c.sub, groups: c.groups }, rsa.privateKey, 'k1');
        json({ access_token: `at-${c.sub}`, id_token, token_type: 'Bearer' });
      });
      return;
    }
    if (u.pathname === '/application/o/userinfo/') {
      const sub = String(req.headers.authorization).replace('Bearer at-', '');
      return json({ sub, email: `${sub}@example.com` });
    }
    res.writeHead(404).end();
  });
  port = await listen(srv);
  return {
    port, srv,
    // What Authentik does after the user signs in: remember the request, hand back a code.
    approve(authorizeUrl, sub, groups) {
      const a = new URL(authorizeUrl);
      const code = randomBytes(8).toString('hex');
      codes.set(code, { sub, groups, nonce: a.searchParams.get('nonce'), challenge: a.searchParams.get('code_challenge') });
      return code;
    },
  };
}

async function fakeGarmin() {
  let port;
  const srv = createServer((req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${port}`);
    const json = (o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/personalapitoken-service/personal-api/personal-api-key/token') {
      if (req.method !== 'POST' || req.headers.authorization !== 'ApiKey good-garmin-key-123') return json({ error: 'bad key' }, 401);
      return json({ access_token: 'garmin-token' });
    }
    if (req.headers.authorization !== 'Bearer garmin-token') return json({}, 401);
    if (u.pathname === '/activitylist-service/activities/search/activities') {
      const start = Number(u.searchParams.get('start'));
      const all = [
        { activityId: 9001, activityName: 'Evening Run', startTimeLocal: '2026-12-01 17:00:05', startTimeGMT: '2026-12-01 23:00:05', activityType: { typeKey: 'running' }, distance: 5012, duration: 1795, elapsedDuration: 1800, averageHR: 150, elevationGain: 40 },
        { activityId: 9000, activityName: 'Long Ride', startTimeLocal: '2026-11-29 09:00:00', startTimeGMT: '2026-11-29 15:00:00', activityType: { typeKey: 'road_biking' }, distance: 60000, duration: 7200, elevationGain: 600 },
      ];
      return json(all.slice(start, start + Number(u.searchParams.get('limit'))));
    }
    if (u.pathname === '/usersummary-service/v2/dailysummaries') return json([{ calendarDate: '2026-12-01', totalSteps: 11000, restingHeartRate: 48 }]);
    if (u.pathname === '/sleep-service/sleep/dailySleepSummariesByDate') return json([{ calendarDate: '2026-12-01', sleepTimeSeconds: 27000 }]);
    if (u.pathname.startsWith('/hrv-service/')) return json({ hrvSummaries: [{ calendarDate: '2026-12-01', lastNightAvg: 55 }] });
    if (u.pathname.startsWith('/weight-service/')) return json({ dateWeightList: [] });
    if (u.pathname.startsWith('/metrics-service/')) return json([]);
    return json({}, 404);
  });
  port = await listen(srv);
  return { port, srv };
}

class Browser {
  constructor(base) { this.base = base; this.jar = {}; this.csrf = ''; }
  async fetch(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    const c = Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; ');
    if (c) headers.cookie = c;
    if (opts.json !== undefined) { headers['content-type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
    if (opts.csrf !== false && opts.method && opts.method !== 'GET') headers['x-csrf-token'] = this.csrf;
    const res = await fetch(this.base + path, { method: opts.method || 'GET', headers, body: opts.body, redirect: 'manual' });
    for (const sc of res.headers.getSetCookie()) {
      const [kv] = sc.split(';');
      const [k, v] = kv.split('=');
      if (/Max-Age=0/.test(sc)) delete this.jar[k]; else this.jar[k] = v;
    }
    return res;
  }
}

test('full flow: Authentik login, Garmin + Apple sync without duplicates, security checks', async (t) => {
  const idp = await fakeAuthentik();
  const garmin = await fakeGarmin();
  const dataDir = mkdtempSync(join(tmpdir(), 'ridgeline-test-'));
  const holder = createServer();
  const port = await listen(holder);
  holder.close();
  const cfg = loadConfig({
    APP_URL: `http://127.0.0.1:${port}`, ALLOW_INSECURE_HTTP: '1', SECRET_KEY: randomBytes(32).toString('base64'),
    OIDC_ISSUER: `http://127.0.0.1:${idp.port}/application/o/ridgeline/`, OIDC_CLIENT_ID: 'ridgeline', OIDC_CLIENT_SECRET: 's3cret',
    OIDC_ALLOWED_GROUPS: 'ridgeline-users', DATA_DIR: dataDir, GARMIN_BASE_URL: `http://127.0.0.1:${garmin.port}`, GARMIN_PAUSE_MS: '0',
  });
  const quiet = { debug() {}, info() {}, warn() {}, error: console.error };
  const app = createApp(cfg, { log: quiet });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  t.after(() => { app.close(); idp.srv.close(); garmin.srv.close(); rmSync(dataDir, { recursive: true, force: true }); });

  async function signIn(sub, groups) {
    const b = new Browser(cfg.appUrl);
    const r1 = await b.fetch('/auth/login');
    assert.equal(r1.status, 302);
    const loc = r1.headers.get('location');
    assert.match(loc, /code_challenge_method=S256/);
    const code = idp.approve(loc, sub, groups);
    const state = new URL(loc).searchParams.get('state');
    const r2 = await b.fetch(`/auth/callback?code=${code}&state=${encodeURIComponent(state)}`);
    return { b, r2, state, code };
  }

  // Not in the allowed Authentik group -> refused.
  const denied = await signIn('mallory', ['other']);
  assert.equal(denied.r2.status, 403);
  assert.equal((await denied.b.fetch('/api/me')).status, 401);

  // Allowed user.
  const { b, r2, state } = await signIn('alice', ['ridgeline-users']);
  assert.equal(r2.status, 302);
  const me = await (await b.fetch('/api/me')).json();
  assert.equal(me.user.email, 'alice@example.com');
  b.csrf = me.csrf;

  // Replaying the same state fails.
  assert.equal((await b.fetch(`/auth/callback?code=x&state=${encodeURIComponent(state)}`)).status, 400);

  // Security headers.
  const page = await b.fetch('/');
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal((await b.fetch('/../server/config.js')).status, 404);

  // CSRF: missing token and foreign origin are refused.
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { units: 'mi' }, csrf: false })).status, 403);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { units: 'mi' }, headers: { origin: 'https://evil.example' } })).status, 403);

  // Garmin: bad key rejected, good key stored encrypted and synced.
  assert.equal((await b.fetch('/api/garmin', { method: 'PUT', json: { apiKey: 'wrong-key-0000' } })).status, 400);
  assert.equal((await b.fetch('/api/garmin', { method: 'PUT', json: { apiKey: 'good-garmin-key-123' } })).status, 200);
  const stored = app.db.prepare('SELECT key_enc FROM garmin_accounts').get().key_enc;
  assert.ok(!stored.includes('good-garmin-key'), 'key is encrypted at rest');
  let src;
  for (let i = 0; i < 50; i++) {
    src = await (await b.fetch('/api/sources')).json();
    if (src.garmin.status === 'ok') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(src.garmin.status, 'ok', JSON.stringify(src.garmin));
  assert.equal(src.activityRecords.garmin, 2);

  // The same run arrives from Apple Health (PWA import) -> merged, not duplicated.
  const imp = await (await b.fetch('/api/apple/import', { method: 'POST', json: {
    workouts: [{ type: 'HKWorkoutActivityTypeRunning', start: '2026-12-01 17:00:00 -0600', end: '2026-12-01 17:30:00 -0600', distance_m: 4989, source_name: 'Connect' },
      { type: 'HKWorkoutActivityTypeYoga', start: '2026-12-02 07:00:00 -0600', end: '2026-12-02 07:30:00 -0600' }],
    daily: [{ date: '2026-12-01', steps: 11200, hrv_sdnn: 42 }],
    final: true,
  } })).json();
  assert.deepEqual(imp.counts, { created: 1, merged: 1, updated: 0, daily: 2 });

  // And again from an iOS Shortcut with a bearer token -> still no duplicates.
  const tok = await (await b.fetch('/api/tokens', { method: 'POST', json: { label: 'phone' } })).json();
  assert.match(tok.token, /^rl_/);
  const shortcut = (auth) => fetch(`${cfg.appUrl}/api/ingest/apple`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: auth },
    body: JSON.stringify({ workouts: [{ type: 'Running', start: '2026-12-01T17:00:00-06:00', end: '2026-12-01T17:30:00-06:00' }], metrics: [{ type: 'steps', date: '2026-12-02', value: 8000 }] }) });
  assert.equal((await shortcut('Bearer rl_wrong')).status, 401);
  const sc = await (await shortcut(`Bearer ${tok.token}`)).json();
  assert.equal(sc.counts.created, 0);

  const items = (await (await b.fetch('/api/activities?year=2026')).json()).items;
  assert.equal(items.length, 3, 'run (merged), ride, yoga');
  const run = items.find((a) => a.sport === 'run');
  assert.equal(run.sources, 'garmin,apple');
  assert.equal(run.distance_m, 5012, 'Garmin numbers win by default');

  const dash = await (await b.fetch('/api/dashboard?year=2026')).json();
  assert.equal(dash.totals.sessions, 3);
  assert.equal(dash.totals.merged, 1);
  assert.equal(dash.body.steps.series.find(([d]) => d === '2026-12-01')[1], 11000, 'Garmin steps, not 11000 + 11200');
  assert.ok(dash.body.hrv_rmssd && dash.body.hrv_sdnn, 'HRV kinds kept apart');

  const wrapped = await (await b.fetch('/api/wrapped?year=2026')).json();
  assert.equal(wrapped.hasData, true);
  assert.equal(wrapped.totals.sessions, 3, 'year in review counts the merged run once');
  assert.equal(wrapped.sources.merged, 1);
  assert.equal(wrapped.highlights.first.date, '2026-11-29');

  // Prefer Apple -> the merged run shows Apple's distance.
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { priority: ['apple', 'garmin'] } })).status, 200);
  const run2 = (await (await b.fetch('/api/activities?year=2026&sport=run')).json()).items[0];
  assert.equal(run2.distance_m, 4989);

  // Another user can't see Alice's data.
  const bob = (await signIn('bob', ['ridgeline-users'])).b;
  assert.equal((await (await bob.fetch('/api/activities?year=2026')).json()).items.length, 0);

  // ---- Admin & profile ----
  // Alice signed in first on a server with no admin group, so she is admin; Bob is not.
  assert.equal((await (await b.fetch('/api/me')).json()).user.isAdmin, true);
  assert.equal((await bob.fetch('/api/admin/overview')).status, 403);
  assert.equal((await bob.fetch('/api/admin/users')).status, 403);
  const ov = await (await b.fetch('/api/admin/overview')).json();
  assert.equal(ov.counts.users, 2);
  const people = (await (await b.fetch('/api/admin/users')).json()).items;
  const bobRow = people.find((u) => u.email === 'bob@example.com');
  const aliceRow = people.find((u) => u.email === 'alice@example.com');
  // Admin actions need the CSRF token, and admins can't lock themselves out.
  assert.equal((await b.fetch(`/api/admin/users/${bobRow.id}`, { method: 'POST', json: { action: 'disable' }, csrf: false })).status, 403);
  assert.equal((await b.fetch(`/api/admin/users/${aliceRow.id}`, { method: 'POST', json: { action: 'disable' } })).status, 400);
  // Disabling Bob ends his session and blocks sign-in until enabled.
  assert.equal((await b.fetch(`/api/admin/users/${bobRow.id}`, { method: 'POST', json: { action: 'disable' } })).status, 200);
  assert.equal((await bob.fetch('/api/me')).status, 401);
  assert.equal((await signIn('bob', ['ridgeline-users'])).r2.status, 403);
  assert.equal((await b.fetch(`/api/admin/users/${bobRow.id}`, { method: 'POST', json: { action: 'enable' } })).status, 200);
  const bob2 = (await signIn('bob', ['ridgeline-users'])).b;
  bob2.csrf = (await (await bob2.fetch('/api/me')).json()).csrf;
  // Jobs and backups.
  const bk = await (await b.fetch('/api/admin/jobs', { method: 'POST', json: { job: 'backup' } })).json();
  assert.match(bk.message, /Backup saved: ridgeline-/);
  assert.equal((await (await b.fetch('/api/admin/overview')).json()).backups.length, 1);
  assert.match((await (await b.fetch('/api/admin/jobs', { method: 'POST', json: { job: 'integrity' } })).json()).message, /ok/);
  // Audit log records it all.
  const auditRows = (await (await b.fetch('/api/admin/audit')).json()).items.map((a) => a.action);
  for (const a of ['login', 'login.denied', 'login.blocked', 'admin.bootstrap', 'admin.disable', 'admin.enable', 'admin.backup', 'garmin.connected', 'token.created']) {
    assert.ok(auditRows.includes(a), `audit has ${a}`);
  }
  // Profile: devices list, sign out other devices.
  const extra = await signIn('alice', ['ridgeline-users']);
  const prof = await (await b.fetch('/api/profile')).json();
  assert.equal(prof.sessions.length, 2);
  assert.equal(prof.sessions.filter((x) => x.current).length, 1);
  assert.equal((await (await b.fetch('/api/sessions/revoke-others', { method: 'POST' })).json()).revoked, 1);
  assert.equal((await extra.b.fetch('/api/me')).status, 401);
  assert.equal((await b.fetch('/api/me')).status, 200);
  // Nickname and privacy toggle reach the year in review.
  await b.fetch('/api/settings', { method: 'PUT', json: { nickname: 'Al', storyBody: false } });
  const w2 = await (await b.fetch('/api/wrapped?year=2026')).json();
  assert.equal(w2.name, 'Al');
  assert.deepEqual(w2.body, {});
  // Deleting your own account needs the typed confirmation.
  assert.equal((await bob2.fetch('/api/account', { method: 'DELETE', json: {} })).status, 400);
  assert.equal((await bob2.fetch('/api/account', { method: 'DELETE', json: { confirm: 'DELETE' } })).status, 200);
  assert.equal((await (await b.fetch('/api/admin/users')).json()).items.length, 1);

  // Logout goes through Authentik's end-session endpoint and kills the session.
  const out = await (await b.fetch('/auth/logout', { method: 'POST' })).json();
  assert.match(out.redirect, /end-session.*id_token_hint=/);
  assert.equal((await b.fetch('/api/me')).status, 401);
});

test('ID token verification rejects forgeries', () => {
  const t = Math.floor(Date.now() / 1000);
  const base = { iss: 'https://a/', aud: 'c', sub: 'u', exp: t + 60, iat: t, nonce: 'n' };
  const opts = { keys: [jwk], issuer: 'https://a/', clientId: 'c', nonce: 'n', hmacSecret: 'secret' };
  assert.equal(verifyJwt(signJwt(base, rsa.privateKey, 'k1'), opts).sub, 'u');
  assert.throws(() => verifyJwt(signJwt({ ...base, aud: 'other' }, rsa.privateKey, 'k1'), opts), /audience/);
  assert.throws(() => verifyJwt(signJwt({ ...base, nonce: 'x' }, rsa.privateKey, 'k1'), opts), /nonce/);
  assert.throws(() => verifyJwt(signJwt({ ...base, exp: t - 600 }, rsa.privateKey, 'k1'), opts), /expired/);
  assert.throws(() => verifyJwt(signJwt({ ...base, iss: 'https://evil/' }, rsa.privateKey, 'k1'), opts), /issuer/);
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => verifyJwt(signJwt(base, other.privateKey, 'k1'), opts), /signature/);
  const none = `${b64({ alg: 'none' })}.${b64(base)}.`;
  assert.throws(() => verifyJwt(none, opts), /not allowed/);
  // ES256 keys work too.
  const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ecJwk = { ...ec.publicKey.export({ format: 'jwk' }), kid: 'e1' };
  assert.equal(verifyJwt(signJwt(base, ec.privateKey, 'e1', 'ES256'), { ...opts, keys: [ecJwk] }).sub, 'u');
});

test('config refuses unsafe setups', () => {
  assert.throws(() => loadConfig({ APP_URL: 'http://x.example', SECRET_KEY: randomBytes(32).toString('base64'), OIDC_ISSUER: 'https://a/', OIDC_CLIENT_ID: 'c', OIDC_CLIENT_SECRET: 's' }), /https/);
  assert.throws(() => loadConfig({ APP_URL: 'https://x.example', SECRET_KEY: 'short', OIDC_ISSUER: 'https://a/', OIDC_CLIENT_ID: 'c', OIDC_CLIENT_SECRET: 's' }), /SECRET_KEY/);
  assert.throws(() => loadConfig({ APP_URL: 'https://x.example', SECRET_KEY: randomBytes(32).toString('base64'), DEV_LOGIN: '1' }), /DEV_LOGIN/);
});
