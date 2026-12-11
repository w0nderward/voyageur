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

test('an export import drops the pictures as they arrive, so they neither fill memory nor count', async () => {
  const { dropJsonKeys } = await import('../server/security.js');
  const body = Buffer.from(JSON.stringify({ a: 1, photos: [{ x: 'a"b\\]},', y: [1, { z: 2 }] }], s: 'photos:', b: { photos: [1] }, strength_sessions: 'x', c: [3] }, null, 1));
  for (const size of [1, 3, 64, 4096]) {
    const f = dropJsonKeys(['photos', 'strength_sessions']);
    const parts = [];
    for (let i = 0; i < body.length; i += size) parts.push(f(body.subarray(i, i + size)));
    assert.deepEqual(JSON.parse(Buffer.concat(parts).toString()), { a: 1, photos: null, s: 'photos:', b: { photos: [1] }, strength_sessions: null, c: [3] }, `pieces of ${size}`);
  }
});

test('a body that is too large is answered with 413, even without Content-Length', async () => {
  const { createServer } = await import('node:http');
  const { readJson, HttpError } = await import('../server/security.js');
  const srv = createServer(async (req, res) => {
    try { await readJson(req, 1024); res.end('ok'); } catch (e) {
      res.writeHead(e instanceof HttpError ? e.status : 500, { Connection: 'close' }).end('too large');
    }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  try {
    // A streamed body is sent in chunks, with no Content-Length.
    const big = new ReadableStream({ start(c) { for (let i = 0; i < 64; i++) c.enqueue(new TextEncoder().encode('x'.repeat(1024))); c.close(); } });
    const r = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', body: big, duplex: 'half', headers: { 'Content-Type': 'application/json' } });
    assert.equal(r.status, 413);
    assert.equal(await r.text(), 'too large');
  } finally { srv.close(); }
});
