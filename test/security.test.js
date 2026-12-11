// Security fixes from the December 2026 review: client address behind proxies, and friends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { clientIp, makeProxyTrust } from '../server/security.js';
import { loadConfig } from '../server/config.js';

const req = (remoteAddress, xff) => ({ socket: { remoteAddress }, headers: xff === undefined ? {} : { 'x-forwarded-for': xff } });

test('a forged X-Forwarded-For from an untrusted address is ignored', () => {
  const trust = makeProxyTrust('10.0.0.5');
  assert.equal(clientIp(req('192.168.1.50', '1.2.3.4'), trust), '192.168.1.50');
  assert.equal(clientIp(req('::ffff:192.168.1.50', '1.2.3.4'), trust), '192.168.1.50');
  assert.equal(clientIp(req('192.168.1.50'), null), '192.168.1.50');
});

test('behind a trusted proxy the real client is found, even with two proxies and a forged left part', () => {
  const trust = makeProxyTrust('10.0.0.5, 10.0.0.0/30, fd00::/8');
  assert.equal(clientIp(req('10.0.0.5', '203.0.113.9'), trust), '203.0.113.9');
  // A tunnel (10.0.0.2) in front of Nginx (10.0.0.5): the client made up 1.1.1.1.
  assert.equal(clientIp(req('::ffff:10.0.0.5', '1.1.1.1, 203.0.113.9, 10.0.0.2'), trust), '203.0.113.9');
  assert.equal(clientIp(req('fd00::1', '2001:db8::7'), trust), '2001:db8::7');
  assert.equal(clientIp(req('10.0.0.5', 'not-an-ip'), trust), '10.0.0.5');
  assert.equal(clientIp(req('10.0.0.5'), trust), '10.0.0.5');
});

test('old TRUST_PROXY=1 trusts only private-network peers and says so', () => {
  const base = { APP_URL: 'https://v.example.com', SECRET_KEY: randomBytes(32).toString('base64'), LOCAL_LOGIN: '1' };
  const legacy = loadConfig({ ...base, TRUST_PROXY: '1' });
  assert.equal(legacy.trustProxyLegacy, true);
  assert.equal(clientIp(req('203.0.113.50', '1.2.3.4'), legacy.trustProxy), '203.0.113.50');
  assert.equal(clientIp(req('192.168.1.2', '203.0.113.9'), legacy.trustProxy), '203.0.113.9');
  const listed = loadConfig({ ...base, TRUST_PROXY: '1', TRUSTED_PROXIES: '10.0.0.5' });
  assert.equal(listed.trustProxyLegacy, false);
  assert.equal(clientIp(req('192.168.1.2', '203.0.113.9'), listed.trustProxy), '192.168.1.2');
  assert.equal(loadConfig(base).trustProxy, null);
  assert.throws(() => loadConfig({ ...base, TRUSTED_PROXIES: 'proxy.lan' }), /TRUSTED_PROXIES/);
  assert.throws(() => loadConfig({ ...base, TRUSTED_PROXIES: '10.0.0.0/40' }), /TRUSTED_PROXIES/);
});

test('only a few password checks run at once; a flood gets "busy" instead of eating all memory', async () => {
  const { hashPassword, verifyPassword, AT_ONCE, QUEUE } = await import('../server/passwords.js');
  const h = await hashPassword('correct horse battery staple');
  const all = await Promise.allSettled(Array.from({ length: AT_ONCE + QUEUE + 5 }, () => verifyPassword('correct horse battery staple', h)));
  const busy = all.filter((r) => r.status === 'rejected');
  assert.equal(busy.length, 5);
  assert.ok(busy.every((r) => r.reason.status === 503));
  assert.ok(all.filter((r) => r.status === 'fulfilled').every((r) => r.value === true));
  assert.equal(await verifyPassword('correct horse battery staple', h), true, 'and it recovers afterwards');
});
