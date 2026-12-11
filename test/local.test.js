// Local (password) accounts: sign-in, lockout, temporary passwords, and linking Authentik later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/index.js';
import { loadConfig } from '../server/config.js';
import { hashPassword, verifyPassword, passwordProblem } from '../server/passwords.js';
import { listen, fakeAuthentik, Browser } from './fixtures.js';

const PW = 'correct horse battery staple';
const quiet = { debug() {}, info() {}, warn() {}, error: console.error };

async function start({ withOidc = false, extra = {} } = {}) {
  const idp = withOidc ? await fakeAuthentik() : null;
  const dataDir = mkdtempSync(join(tmpdir(), 'voyageur-local-'));
  const holder = createServer();
  const port = await listen(holder);
  holder.close();
  const env = {
    APP_URL: `http://127.0.0.1:${port}`, ALLOW_INSECURE_HTTP: '1', SECRET_KEY: randomBytes(32).toString('base64'), DATA_DIR: dataDir, ...extra,
  };
  if (withOidc) Object.assign(env, { OIDC_ISSUER: `http://127.0.0.1:${idp.port}/application/o/voyageur/`, OIDC_CLIENT_ID: 'voyageur', OIDC_CLIENT_SECRET: 's3cret' });
  const cfg = loadConfig(env);
  const app = createApp(cfg, { log: quiet });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const close = () => { app.close(); idp?.srv.close(); rmSync(dataDir, { recursive: true, force: true }); };
  const browser = () => new Browser(cfg.appUrl);
  async function passwordLogin(email, password, b = browser()) {
    const res = await b.fetch('/auth/local', { method: 'POST', json: { email, password }, csrf: false });
    return { b, res, body: await res.json().catch(() => ({})) };
  }
  async function me(b) {
    const r = await b.fetch('/api/me');
    if (r.status !== 200) return null;
    const data = await r.json();
    b.csrf = data.csrf;
    return data;
  }
  async function oidcLogin(sub, b = browser(), groups = []) {
    const r1 = await b.fetch('/auth/login');
    const loc = r1.headers.get('location');
    const code = idp.approve(loc, sub, groups);
    const r2 = await b.fetch(`/auth/callback?code=${code}&state=${encodeURIComponent(new URL(loc).searchParams.get('state'))}`);
    return { b, r2 };
  }
  return { cfg, app, idp, close, browser, passwordLogin, me, oidcLogin };
}

test('password hashing and policy', async () => {
  const h = await hashPassword(PW);
  assert.match(h, /^scrypt\$65536\$8\$1\$/);
  assert.ok(await verifyPassword(PW, h));
  assert.ok(!(await verifyPassword(`${PW}!`, h)));
  assert.ok(!(await verifyPassword(PW, 'scrypt$1$1$1$AAAA$AAAA')), 'weak or tampered parameters are refused');
  assert.ok(!(await verifyPassword(PW, '')));
  assert.match(passwordProblem('short'), /12 characters/);
  assert.match(passwordProblem('aaaaaaaaaaaaaaaa'), /few different/);
  assert.match(passwordProblem('alice-is-great-1', { email: 'alice@example.com' }), /email/);
  assert.equal(passwordProblem(PW), null);
});

test('config: Authentik is optional but must be complete if started', () => {
  const base = { APP_URL: 'https://x.example', SECRET_KEY: randomBytes(32).toString('base64') };
  assert.equal(loadConfig(base).oidc.enabled, false);
  assert.throws(() => loadConfig({ ...base, OIDC_ISSUER: 'https://a/o/v/', OIDC_CLIENT_SECRET: 's' }), /OIDC_CLIENT_ID is missing/);
  assert.throws(() => loadConfig({ ...base, LOCAL_LOGIN: '0' }), /No way to sign in/);
});

test('local-only server: sign in, wrong passwords, lockout, cross-site and disabled accounts', async (t) => {
  const s = await start();
  t.after(s.close);

  const methods = await (await s.browser().fetch('/api/auth/methods')).json();
  assert.deepEqual({ local: methods.local, oidc: methods.oidc }, { local: true, oidc: false });
  assert.equal((await s.browser().fetch('/auth/login')).status, 404, 'no Authentik set up');

  const id = await s.app.auth.createLocalUser({ email: 'Ann@Example.com', name: 'Ann', password: PW, admin: true });
  assert.ok(id);
  await assert.rejects(() => s.app.auth.createLocalUser({ email: 'ann@example.com', password: PW }), /already has an account/);
  await assert.rejects(() => s.app.auth.createLocalUser({ email: 'x@example.com', password: 'short' }), /12 characters/);

  // Right password, any capitalisation of the email.
  const ok = await s.passwordLogin('ANN@example.com', PW);
  assert.equal(ok.res.status, 200);
  const me = await s.me(ok.b);
  assert.equal(me.user.email, 'ann@example.com');
  assert.equal(me.user.isAdmin, true);

  // A wrong password and an unknown address look exactly the same.
  const wrong = await s.passwordLogin('ann@example.com', 'not the password!!');
  const nobody = await s.passwordLogin('nobody@example.com', 'not the password!!');
  assert.equal(wrong.res.status, 401);
  assert.equal(nobody.res.status, 401);
  assert.equal(wrong.body.error, nobody.body.error);
  assert.equal((await s.me(wrong.b)), null, 'no session after a failed sign-in');

  // Another website cannot post a sign-in.
  const evil = s.browser();
  const cross = await evil.fetch('/auth/local', { method: 'POST', json: { email: 'ann@example.com', password: PW }, csrf: false, headers: { origin: 'https://evil.example' } });
  assert.equal(cross.status, 403);

  // Ten wrong passwords lock that address for a while, even for the right password.
  for (let i = 0; i < 9; i++) assert.equal((await s.passwordLogin('ann@example.com', `wrong password ${i}!`)).res.status, 401);
  const locked = await s.passwordLogin('ann@example.com', PW);
  assert.equal(locked.res.status, 429);
  const audit = s.app.audit.list({ limit: 50 }).map((a) => a.action);
  assert.ok(audit.includes('login.failed') && audit.includes('login') && audit.includes('account.created'));

  // Disabled accounts cannot sign in.
  const id2 = await s.app.auth.createLocalUser({ email: 'bo@example.com', password: PW });
  s.app.db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(id2);
  assert.equal((await s.passwordLogin('bo@example.com', PW)).res.status, 403);
});

test('admin adds a person with a temporary password; they must change it; passwords can be changed', async (t) => {
  const s = await start();
  t.after(s.close);
  await s.app.auth.createLocalUser({ email: 'root@example.com', password: PW, admin: true });
  const admin = (await s.passwordLogin('root@example.com', PW)).b;
  await s.me(admin);

  // Regular users cannot add people.
  await s.app.auth.createLocalUser({ email: 'plain@example.com', password: PW });
  const plain = (await s.passwordLogin('plain@example.com', PW)).b;
  await s.me(plain);
  assert.equal((await plain.fetch('/api/admin/users', { method: 'POST', json: { email: 'z@example.com', password: PW } })).status, 403);

  const made = await admin.fetch('/api/admin/users', { method: 'POST', json: { email: 'new@example.com', name: 'New', password: 'temporary-pass-1234' } });
  assert.equal(made.status, 200);
  const weak = await admin.fetch('/api/admin/users', { method: 'POST', json: { email: 'weak@example.com', password: 'abc' } });
  assert.equal(weak.status, 400);

  const first = await s.passwordLogin('new@example.com', 'temporary-pass-1234');
  assert.equal(first.body.mustChangePassword, true);
  const nb = first.b;
  assert.equal((await s.me(nb)).user.mustChangePassword, true);
  const blocked = await nb.fetch('/api/dashboard');
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).mustChangePassword, true);

  // Wrong current password, weak new password, then success.
  assert.equal((await nb.fetch('/api/password', { method: 'PUT', json: { current: 'nope nope nope nope', next: 'a brand new passphrase 9' } })).status, 403);
  assert.equal((await nb.fetch('/api/password', { method: 'PUT', json: { current: 'temporary-pass-1234', next: 'short' } })).status, 400);
  assert.equal((await nb.fetch('/api/password', { method: 'PUT', json: { current: 'temporary-pass-1234', next: 'a brand new passphrase 9' } })).status, 200);
  assert.equal((await nb.fetch('/api/dashboard')).status, 200, 'free to use the app after choosing a password');
  assert.equal((await s.passwordLogin('new@example.com', 'temporary-pass-1234')).res.status, 401);
  assert.equal((await s.passwordLogin('new@example.com', 'a brand new passphrase 9')).body.mustChangePassword, false);

  // Changing a password signs out the other devices but not this one.
  const phone = (await s.passwordLogin('new@example.com', 'a brand new passphrase 9')).b;
  assert.ok(await s.me(phone));
  await nb.fetch('/api/password', { method: 'PUT', json: { current: 'a brand new passphrase 9', next: 'yet another passphrase 77' } });
  assert.ok(await s.me(nb), 'this device stays signed in');
  assert.equal(await s.me(phone), null, 'the other device was signed out');

  // Admin resets it: temporary again, signed out everywhere.
  const target = s.app.db.prepare("SELECT id FROM users WHERE email = 'new@example.com'").get().id;
  const reset = await admin.fetch(`/api/admin/users/${target}`, { method: 'POST', json: { action: 'set_password', password: 'reset-me-please-123' } });
  assert.equal(reset.status, 200);
  assert.equal(await s.me(nb), null);
  assert.equal((await s.passwordLogin('new@example.com', 'reset-me-please-123')).body.mustChangePassword, true);
});

test('a local account can link Authentik later, then use either', async (t) => {
  const s = await start({ withOidc: true });
  t.after(s.close);
  const methods = await (await s.browser().fetch('/api/auth/methods')).json();
  assert.equal(methods.local && methods.oidc, true);

  await s.app.auth.createLocalUser({ email: 'carol@example.com', name: 'Carol', password: PW });
  const { b } = await s.passwordLogin('carol@example.com', PW);
  const me = await s.me(b);
  const uid = s.app.db.prepare("SELECT id FROM users WHERE email = 'carol@example.com'").get().id;

  // Before linking, signing in with Authentik as the same address is refused (no silent takeover).
  const early = await s.oidcLogin('carol');
  assert.equal(early.r2.status, 409);

  // Link: signed in locally -> Authentik -> back to the profile.
  const start1 = await b.fetch('/auth/link');
  assert.equal(start1.status, 302);
  const loc = start1.headers.get('location');
  const code = s.idp.approve(loc, 'carol', []);
  const back = await b.fetch(`/auth/callback?code=${code}&state=${encodeURIComponent(new URL(loc).searchParams.get('state'))}`);
  assert.equal(back.status, 302);
  assert.match(back.headers.get('location'), /\/profile\?linked=1/);
  const prof = await (await b.fetch('/api/profile')).json();
  assert.equal(prof.signIn.linked.length, 1);
  assert.equal(prof.signIn.hasPassword, true);

  // Now "Sign in with Authentik" opens the same account, with the same data and email.
  const viaSso = await s.oidcLogin('carol');
  assert.equal(viaSso.r2.status, 302);
  const me2 = await s.me(viaSso.b);
  assert.equal(me2.user.email, 'carol@example.com');
  assert.equal(s.app.db.prepare('SELECT COUNT(*) n FROM users').get().n, 1, 'still one account');
  assert.equal(s.app.db.prepare("SELECT user_id FROM identities WHERE sub = 'carol'").get().user_id, uid);

  // Someone else's Authentik account cannot be attached to this one.
  const other = await s.oidcLogin('dana');
  await s.me(other.b);
  const link2 = await b.fetch('/auth/link');
  const loc2 = link2.headers.get('location');
  const code2 = s.idp.approve(loc2, 'dana', []);
  const clash = await b.fetch(`/auth/callback?code=${code2}&state=${encodeURIComponent(new URL(loc2).searchParams.get('state'))}`);
  assert.equal(clash.status, 409);
  // ...and a second link on an already linked account is refused too.
  const link3 = await b.fetch('/auth/link');
  const loc3 = link3.headers.get('location');
  const code3 = s.idp.approve(loc3, 'someone-new', []);
  assert.equal((await b.fetch(`/auth/callback?code=${code3}&state=${encodeURIComponent(new URL(loc3).searchParams.get('state'))}`)).status, 409);

  // Starting a link needs a session, and the link must finish in that same session.
  assert.equal((await s.browser().fetch('/auth/link')).status, 401);
  const l4 = await b.fetch('/auth/link');
  const loc4 = l4.headers.get('location');
  const code4 = s.idp.approve(loc4, 'carol', []);
  const stranger = s.browser();
  stranger.jar = { ...b.jar };
  delete stranger.jar['voyageur'];
  assert.notEqual((await stranger.fetch(`/auth/callback?code=${code4}&state=${encodeURIComponent(new URL(loc4).searchParams.get('state'))}`)).status, 302);

  // Unlink needs a password to fall back on. Carol has one, so it works once she types it again;
  // and then the refusal is back.
  const noPw = await b.fetch('/api/identity', { method: 'DELETE' });
  assert.equal(noPw.status, 403);
  assert.equal((await noPw.json()).reauth, 'password');
  assert.equal((await b.fetch('/api/identity', { method: 'DELETE', json: { password: 'wrong password here' } })).status, 403);
  assert.equal((await b.fetch('/api/identity', { method: 'DELETE', json: { password: PW } })).status, 200);
  assert.equal((await s.oidcLogin('carol')).r2.status, 409);

  // An Authentik-only person cannot unlink (they would be locked out) until they set a password.
  const eve = await s.oidcLogin('eve');
  await s.me(eve.b);
  assert.equal((await eve.b.fetch('/api/identity', { method: 'DELETE' })).status, 400);
  assert.equal((await eve.b.fetch('/api/password', { method: 'PUT', json: { next: 'eve has a long passphrase' } })).status, 200);
  assert.equal((await s.passwordLogin('eve@example.com', 'eve has a long passphrase')).res.status, 200, 'an Authentik user can add a password');
  assert.equal((await eve.b.fetch('/api/identity', { method: 'DELETE', json: { password: 'eve has a long passphrase' } })).status, 200);
});

test('LOCAL_LOGIN=0 keeps Authentik as the only way in', async (t) => {
  const s = await start({ withOidc: true, extra: { LOCAL_LOGIN: '0' } });
  t.after(s.close);
  const methods = await (await s.browser().fetch('/api/auth/methods')).json();
  assert.deepEqual({ local: methods.local, oidc: methods.oidc }, { local: false, oidc: true });
  assert.equal((await s.passwordLogin('a@example.com', PW)).res.status, 403);
  const sso = await s.oidcLogin('frank');
  assert.equal(sso.r2.status, 302);
  await s.me(sso.b);
  assert.equal((await sso.b.fetch('/api/password', { method: 'PUT', json: { next: PW } })).status, 403);
});

test('a stolen session cannot leave a read key behind or delete the account without the password', async (t) => {
  const s = await start({ withOidc: true });
  t.after(s.close);
  const uid = await s.app.auth.createLocalUser({ email: 'gail@example.com', name: 'Gail', password: PW });
  const { b } = await s.passwordLogin('gail@example.com', PW);
  await s.me(b);
  const keys = (scope) => s.app.db.prepare('SELECT COUNT(*) n FROM api_tokens WHERE user_id = ? AND scope = ?').get(uid, scope).n;

  // A read key needs the password; a Shortcut (send-only) token does not.
  const ask = await b.fetch('/api/tokens', { method: 'POST', json: { label: 'r', scope: 'read' } });
  assert.equal(ask.status, 403);
  assert.equal((await ask.json()).reauth, 'password');
  assert.equal((await b.fetch('/api/tokens', { method: 'POST', json: { label: 'r', scope: 'read', password: 'not her password' } })).status, 403);
  assert.equal((await b.fetch('/api/tokens', { method: 'POST', json: { label: 'r', scope: 'read', password: PW } })).status, 201);
  assert.equal((await b.fetch('/api/tokens', { method: 'POST', json: { label: 'Shortcut' } })).status, 201);
  assert.deepEqual([keys('read'), keys('ingest')], [1, 1]);

  // Signing out other devices removes read keys and feeds, but keeps the Shortcut token.
  s.app.db.prepare("INSERT INTO feed_tokens (user_id, kind, token_hash, created_at) VALUES (?, 'calendar', 'x', 0)").run(uid);
  assert.equal((await b.fetch('/api/sessions/revoke-others', { method: 'POST' })).status, 200);
  assert.deepEqual([keys('read'), keys('ingest')], [0, 1]);
  assert.equal(s.app.db.prepare('SELECT COUNT(*) n FROM feed_tokens WHERE user_id = ?').get(uid).n, 0);

  // So does a password change.
  await b.fetch('/api/tokens', { method: 'POST', json: { label: 'r', scope: 'read', password: PW } });
  assert.equal(keys('read'), 1);
  const NEW = 'a different long passphrase';
  assert.equal((await b.fetch('/api/password', { method: 'PUT', json: { current: PW, next: NEW } })).status, 200);
  assert.deepEqual([keys('read'), keys('ingest')], [0, 1]);

  // Deleting the account needs the password too.
  assert.equal((await b.fetch('/api/account', { method: 'DELETE', json: { confirm: 'DELETE' } })).status, 403);
  assert.equal((await b.fetch('/api/account', { method: 'DELETE', json: { confirm: 'DELETE', password: NEW } })).status, 200);
  assert.equal(s.app.db.prepare('SELECT COUNT(*) n FROM users WHERE id = ?').get(uid).n, 0);

  // Without a password, the sign-in itself has to be recent.
  const hal = await s.oidcLogin('hal');
  await s.me(hal.b);
  assert.equal((await hal.b.fetch('/api/tokens', { method: 'POST', json: { label: 'r', scope: 'read' } })).status, 201);
  s.app.db.prepare("UPDATE sessions SET created_at = created_at - 3600 WHERE user_id = (SELECT id FROM users WHERE sub = 'hal')").run();
  const old = await hal.b.fetch('/api/tokens', { method: 'POST', json: { label: 'r2', scope: 'read' } });
  assert.equal(old.status, 403);
  assert.equal((await old.json()).reauth, 'signin');
  assert.equal((await hal.b.fetch('/api/password', { method: 'PUT', json: { next: 'hal has a long passphrase' } })).status, 403);
});

test('a session that is not used for two days ends', async (t) => {
  const s = await start();
  t.after(s.close);
  await s.app.auth.createLocalUser({ email: 'ivy@example.com', name: 'Ivy', password: PW });
  const { b } = await s.passwordLogin('ivy@example.com', PW);
  assert.ok(await s.me(b));
  s.app.db.prepare('UPDATE sessions SET last_seen_at = last_seen_at - 49 * 3600').run();
  assert.equal(await s.me(b), null);
});

test('only the first sign-in on a new server becomes admin, not whoever signs in after the admin is gone', async (t) => {
  const s = await start();
  t.after(s.close);
  await s.app.auth.createLocalUser({ email: 'ann@example.com', name: 'Ann', password: PW });
  await s.app.auth.createLocalUser({ email: 'ben@example.com', name: 'Ben', password: PW });
  const ann = (await s.passwordLogin('ann@example.com', PW)).b;
  assert.equal((await s.me(ann)).user.isAdmin, true);
  s.app.db.prepare("UPDATE users SET admin_local = 0 WHERE email = 'ann@example.com'").run();
  const ben = (await s.passwordLogin('ben@example.com', PW)).b;
  assert.equal((await s.me(ben)).user.isAdmin, false);
});

test('the privacy zone size is saved, and only the three sizes are accepted', async (t) => {
  const s = await start();
  t.after(s.close);
  await s.app.auth.createLocalUser({ email: 'jo@example.com', name: 'Jo', password: PW });
  const { b } = await s.passwordLogin('jo@example.com', PW);
  await s.me(b);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { zoneSize: 'huge' } })).status, 400);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { zoneSize: 'large' } })).status, 200);
  assert.equal((await (await b.fetch('/api/friends')).json()).zoneSize, 'large');
});
