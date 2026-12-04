import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createApp } from '../server/index.js';
import { loadConfig } from '../server/config.js';
import { totp, matchStep, base32, fromBase32 } from '../server/totp.js';
import { listen, Browser } from './fixtures.js';

const KEY = Buffer.from('12345678901234567890');

test('codes match the RFC 6238 test values', () => {
  assert.equal(totp(KEY, Math.floor(59 / 30), 8), '94287082');
  assert.equal(totp(KEY, Math.floor(1111111109 / 30), 8), '07081804');
  assert.deepEqual(fromBase32(base32(KEY)), KEY);
  assert.equal(matchStep(KEY, totp(KEY, 10), 300), 10);
  assert.equal(matchStep(KEY, totp(KEY, 10), 300, 10), null, 'a code cannot be replayed');
  assert.equal(matchStep(KEY, totp(KEY, 7), 300), null);
});

test('two-step sign-in is required once turned on', async (t) => {
  const holder = createServer();
  const port = await listen(holder);
  holder.close();
  const cfg = loadConfig({ APP_URL: `http://127.0.0.1:${port}`, ALLOW_INSECURE_HTTP: '1', SECRET_KEY: randomBytes(32).toString('base64') });
  const app = createApp({ ...cfg, dataDir: ':memory:' }, { log: { debug() {}, info() {}, warn() {}, error: console.error } });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  t.after(() => app.close());
  const password = 'correct horse battery staple';
  await app.auth.createLocalUser({ email: 'a@x.test', password });
  const login = async (b, extra = {}) => { const r = await b.fetch('/auth/local', { method: 'POST', json: { email: 'a@x.test', password, ...extra }, csrf: false }); return { status: r.status, body: await r.json() }; };
  const b = new Browser(cfg.appUrl);
  await login(b);
  b.csrf = (await (await b.fetch('/api/me')).json()).csrf;
  const post = async (path, json) => { const r = await b.fetch(path, { method: 'POST', json }); return { status: r.status, body: await r.json() }; };
  assert.equal((await post('/api/2fa/setup', { password: 'wrong password here' })).status, 403);
  const { secret } = (await post('/api/2fa/setup', { password })).body;
  const step = Math.floor(Date.now() / 30000);
  const { recoveryCodes } = (await post('/api/2fa/enable', { code: totp(fromBase32(secret), step) })).body;
  assert.equal(recoveryCodes.length, 8);
  const none = await login(new Browser(cfg.appUrl));
  assert.deepEqual([none.status, none.body.mfa], [401, true]);
  assert.equal((await login(new Browser(cfg.appUrl), { code: '000000' === totp(fromBase32(secret), step + 1) ? '111111' : '000000' })).status, 401);
  assert.equal((await login(new Browser(cfg.appUrl), { code: totp(fromBase32(secret), step + 1) })).status, 200);
  assert.equal((await login(new Browser(cfg.appUrl), { code: recoveryCodes[0] })).status, 200);
  assert.equal((await login(new Browser(cfg.appUrl), { code: recoveryCodes[0] })).status, 401);
});
