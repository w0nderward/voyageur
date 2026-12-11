import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { createGarminClient, createGarminSync, WIDE_DAYS } from '../server/garmin.js';
import { makeSealer } from '../server/security.js';
import { listen } from './fixtures.js';

const DAY = 86400_000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

// A fake Garmin. `answer` decides each request: return a status to refuse it, or nothing to serve it.
async function fakeGarmin(t, answer = () => null) {
  const asked = [];
  let ids = [1];
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    asked.push(u);
    const status = answer(u);
    if (status) return res.writeHead(status).end();
    if (u.pathname.endsWith('/token')) return res.end('tok');
    if (u.pathname.includes('activitylist')) return res.end(JSON.stringify(ids.map((id) => ({ activityId: id, beginTimestamp: Date.now() - id * 3600_000, duration: 1800, activityType: { typeKey: 'running' } }))));
    if (u.pathname.includes('dailysummaries')) return res.end(JSON.stringify([{ calendarDate: iso(Date.now() - DAY), totalSteps: 9000 }]));
    return res.end('[]');
  });
  const port = await listen(server);
  t.after(() => server.close());
  return { port, asked, setIds: (x) => { ids = x; } };
}

function setup(port, account = {}) {
  const db = openDb(':memory:');
  const store = createStore(db);
  const sealer = makeSealer(randomBytes(32).toString('base64'));
  const me = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  db.prepare("INSERT INTO garmin_accounts (user_id, key_enc, status, created_at, last_sync_at, last_full_sync_at) VALUES (?,?,'ok',0,?,?)")
    .run(me, sealer.seal('key', `garmin:${me}`), account.last_sync_at ?? null, account.last_full_sync_at ?? null);
  const cfg = { garminBase: `http://127.0.0.1:${port}`, garminPauseMs: 0, garminHistoryDays: 30, garminRoutesPerSync: 0, garminSyncHours: 6 };
  const warnings = [];
  const log = { info() {}, warn: (m) => warnings.push(m) };
  const make = () => createGarminSync({ cfg, db, store, garmin: createGarminClient(cfg, log), sealer, log, priorityFor: () => ['garmin', 'apple'] });
  return { db, me, sync: make(), make, warnings, acct: () => db.prepare('SELECT * FROM garmin_accounts').get() };
}

test('a failed Garmin sync keeps its cursor and what it fetched, and is not retried every tick', async (t) => {
  let down = false;
  const g = await fakeGarmin(t, (u) => (down && u.pathname.includes('dailysummaries') ? 400 : null));
  const lastWeek = Math.floor(Date.now() / 1000) - 7 * 86400;
  const { db, me, sync, acct } = setup(g.port, { last_sync_at: lastWeek, last_full_sync_at: lastWeek });
  down = true;
  g.setIds([1, 2]);
  const r = await sync.syncUser(me);
  assert.equal(r.ok, false);
  assert.equal(acct().last_sync_at, lastWeek, 'the cursor did not move past days that were never fetched');
  assert.equal(acct().status, 'error');
  assert.match(acct().last_error, /kept 2 activities/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 2, 'the activities fetched before the failure were kept');
  assert.deepEqual(sync.dueNow(), [], 'an account that just failed waits for its next turn');
  down = false;
  assert.equal((await sync.syncUser(me)).ok, true);
  assert.ok(acct().last_sync_at > lastWeek);
});

test('a refused daily metric is skipped with a warning instead of ending the connection', async (t) => {
  const g = await fakeGarmin(t, (u) => (u.pathname.includes('/hrv-service') ? 403 : null));
  const yesterday = Math.floor(Date.now() / 1000) - 86400;
  const { me, sync, acct } = setup(g.port, { last_sync_at: yesterday, last_full_sync_at: yesterday });
  const r = await sync.syncUser(me);
  assert.equal(r.ok, true);
  assert.equal(acct().status, 'ok');
  assert.match(acct().last_error, /Some data was skipped: hrv/);
  assert.ok(acct().last_sync_at > yesterday, 'a refusal is not waited for, so the cursor moves on');
});

test('a metric skipped for a passing problem is asked for again next time', async (t) => {
  const g = await fakeGarmin(t, (u) => (u.pathname.includes('/sleep-service') ? 501 : null));
  const yesterday = Math.floor(Date.now() / 1000) - 86400;
  const { me, sync, acct } = setup(g.port, { last_sync_at: yesterday, last_full_sync_at: yesterday });
  assert.equal((await sync.syncUser(me)).ok, true);
  assert.equal(acct().status, 'ok');
  assert.match(acct().last_error, /sleep/);
  assert.equal(acct().last_sync_at, yesterday);
});

test('once a day a scheduled sync looks a month back for late uploads', async (t) => {
  const g = await fakeGarmin(t);
  const yesterday = Math.floor(Date.now() / 1000) - 86400;
  const { me, sync } = setup(g.port, { last_sync_at: yesterday, last_full_sync_at: yesterday });
  const starts = () => g.asked.filter((u) => u.pathname.includes('dailysummaries')).map((u) => u.searchParams.get('startDate'));
  await sync.syncUser(me);
  assert.deepEqual(starts(), [iso(Date.now() - WIDE_DAYS * DAY)]);
  g.asked.length = 0;
  await sync.syncUser(me);
  assert.ok(starts()[0] >= iso(Date.now() - 5 * DAY), 'the next one only looks a few days back');
});

test('removing the account or the person during a sync saves nothing and does not throw', async (t) => {
  let onList = () => {};
  const g = await fakeGarmin(t, (u) => { if (u.pathname.includes('activitylist')) onList(); return null; });
  const { db, me, sync } = setup(g.port);
  onList = () => db.prepare('DELETE FROM garmin_accounts WHERE user_id = ?').run(me);
  assert.deepEqual(await sync.syncUser(me), { skipped: 'disconnected' });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 0, 'disconnecting with its data deleted stays that way');

  const other = setup(g.port);
  onList = () => other.db.prepare('DELETE FROM users WHERE id = ?').run(other.me);
  const r = await other.sync.syncUser(other.me);
  assert.notEqual(r.ok, true);
  assert.equal(other.db.prepare('SELECT COUNT(*) n FROM sync_log').get().n, 0);
});

test('a full re-sync hides workouts that were deleted in Garmin Connect', async (t) => {
  const g = await fakeGarmin(t);
  const { db, me, sync } = setup(g.port);
  g.setIds([1, 2, 3]);
  await sync.syncUser(me, { full: true });
  g.setIds([1, 3]);
  await sync.syncUser(me);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities WHERE hidden = 1').get().n, 0, 'only a whole re-read is trusted to be complete');
  const r = await sync.syncUser(me, { full: true });
  assert.match(r.summary, /1 deleted in Garmin Connect/);
  assert.deepEqual(db.prepare("SELECT s.external_id FROM activities a JOIN activity_sources s ON s.activity_id = a.id WHERE a.hidden = 1").all().map((x) => x.external_id), ['ga_2']);
});
