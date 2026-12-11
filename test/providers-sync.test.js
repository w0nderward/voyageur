import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createStore, priorityOf } from '../server/store.js';
import { makeSealer } from '../server/security.js';
import { createProviders } from '../server/providers.js';

const cfg = { appUrl: 'https://voyageur.test', garminHistoryDays: 30, garminSyncHours: 0 };
const quiet = { info() {}, warn() {}, error() {} };
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });

async function connected(fetchImpl) {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','s',0)").run();
  const providers = createProviders({ cfg, db, store: createStore(db), sealer: makeSealer(Buffer.alloc(32, 7)), log: quiet, priorityFor: () => priorityOf({}), fetchImpl });
  providers.setApp('oura', 'c', 's', 1);
  await providers.finishAuth(1, 'oura', new URL(providers.startAuth(1, 'oura')).searchParams.get('state'), 'x');
  while (providers.isRunning(1, 'oura')) await new Promise((r) => setTimeout(r, 5));
  return { db, providers, acct: () => db.prepare('SELECT * FROM provider_accounts').get() };
}

test('a provider sync that fails or skips data for a passing problem keeps its cursor', async () => {
  let mode = 'ok';
  const { db, providers, acct } = await connected(async (url) => {
    if (String(url).includes('oauth/token')) return json({ access_token: 'AT', refresh_token: 'RT', expires_at: Math.floor(Date.now() / 1000) + 3600 });
        if (String(url).includes('/sleep') && mode === 'busy') return json({}, 503);
    if (String(url).includes('/daily_activity') && mode === 'refused') return json({}, 403);
    return json({ data: [] });
  });
  const start = acct().last_sync_at;
  assert.ok(start);
  db.prepare('UPDATE provider_accounts SET last_sync_at = ?').run(start - 86400);
  const at = acct().last_sync_at;

  mode = 'busy';
  assert.equal((await providers.syncUser(1, 'oura')).ok, true);
  assert.match(acct().last_error, /sleep/);
  assert.equal(acct().last_sync_at, at, 'sleep was skipped, so the next sync asks for those days again');

  mode = 'refused';
  await providers.syncUser(1, 'oura');
  assert.ok(acct().last_sync_at > at, 'a refused metric is not waited for');
  db.prepare('UPDATE provider_accounts SET last_sync_at = ?').run(at);

  // A failed sync does not move the cursor either.
  mode = 'ok';
  db.prepare("UPDATE provider_accounts SET tokens_enc = 'broken'").run();
  assert.equal((await providers.syncUser(1, 'oura')).ok, false);
  assert.equal(acct().last_sync_at, at);
  assert.equal(acct().status, 'error');
});

test('a provider removed during its sync saves nothing, and a person removed mid-sync does not crash it', async () => {
  const make = async () => {
    const box = { onWorkouts: () => {} };
    const c = await connected(async (url) => {
      if (String(url).includes('oauth/token')) return json({ access_token: 'AT', refresh_token: 'RT', expires_at: Math.floor(Date.now() / 1000) + 3600 });
      if (String(url).includes('/workout')) { box.onWorkouts(); return json({ data: [{ id: 'w1', activity: 'running', start_datetime: '2026-12-01T17:00:00+00:00', end_datetime: '2026-12-01T17:30:00+00:00' }] }); }
      return json({ data: [] });
    });
    return { ...c, box };
  };
  const a = await make();
  a.box.onWorkouts = () => a.providers.disconnect(1, 'oura', { purge: true });
  assert.deepEqual(await a.providers.syncUser(1, 'oura'), { skipped: 'disconnected' });
  assert.equal(a.db.prepare('SELECT COUNT(*) n FROM activities').get().n, 0, 'its deleted data stays deleted');

  const b = await make();
  b.box.onWorkouts = () => b.db.prepare('DELETE FROM users WHERE id = 1').run();
  const r = await b.providers.syncUser(1, 'oura');
  assert.notEqual(r.ok, true);
});
