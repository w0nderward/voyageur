import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { createGarminClient, createGarminSync } from '../server/garmin.js';
import { makeSealer } from '../server/security.js';
import { createLog } from '../server/log.js';
import { makeZip } from './helpers.js';
import { listen } from './fixtures.js';

// A FIT file of a short run heading north.
function fit() {
  const def = Buffer.from([0x40, 0, 0, 20, 0, 4, 253, 4, 0x86, 0, 4, 0x85, 1, 4, 0x85, 5, 4, 0x86]);
  const rows = Array.from({ length: 50 }, (_, i) => {
    const b = Buffer.alloc(17);
    b.writeUInt32LE(1_100_000_000 + i * 5, 1);
    b.writeInt32LE(Math.round((41 + i * 0.0001) * (2 ** 31 / 180)), 5);
    b.writeInt32LE(Math.round(-87.6 * (2 ** 31 / 180)), 9);
    b.writeUInt32LE(i * 1100, 13);
    return b;
  });
  const body = Buffer.concat([def, ...rows]);
  const head = Buffer.alloc(14); head[0] = 14; head.writeUInt32LE(body.length, 4); head.write('.FIT', 8);
  return Buffer.concat([head, body, Buffer.alloc(2)]);
}

test('Garmin sync fetches a route for each activity once, and a refusal does not fail the sync', async (t) => {
  const asked = [];
  let refuse = false;
  const zip = makeZip({ '123_ACTIVITY.fit': fit() });
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path.endsWith('/token')) return res.end('tok');
    const file = path.match(/^\/download-service\/files\/activity\/(\d+)$/);
    if (file) {
      asked.push(file[1]);
      if (refuse) return res.writeHead(403).end();
      if (file[1] === '2') return res.writeHead(404).end();
      return res.writeHead(200, { 'Content-Type': 'application/zip' }).end(zip);
    }
    if (path.includes('activitylist')) {
      const at = Date.now() - 86400_000;
      return res.end(JSON.stringify([1, 2].map((id) => ({ activityId: id, beginTimestamp: at - id * 7200_000, duration: 600, distance: 1000, activityType: { typeKey: 'running' } }))));
    }
    return res.end('[]');
  });
  const port = await listen(server);
  t.after(() => server.close());
  const db = openDb(':memory:');
  const store = createStore(db);
  const sealer = makeSealer(randomBytes(32).toString('base64'));
  const me = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  db.prepare("INSERT INTO garmin_accounts (user_id, key_enc, status, created_at) VALUES (?,?,'ok',0)").run(me, sealer.seal('key', `garmin:${me}`));
  const cfg = { garminBase: `http://127.0.0.1:${port}`, garminPauseMs: 0, garminHistoryDays: 30, garminRoutesPerSync: 300 };
  const log = { info() {}, warn() {} };
  const sync = createGarminSync({ cfg, db, store, garmin: createGarminClient(cfg, log), sealer, log, priorityFor: () => ['garmin', 'apple'] });

  refuse = true;
  const first = await sync.syncUser(me);
  assert.equal(first.ok, true);
  assert.equal(db.prepare('SELECT status FROM garmin_accounts').get().status, 'ok');
  refuse = false;
  asked.length = 0;
  const second = await sync.syncUser(me, { full: true });
  assert.match(second.summary, /1 route added/);
  const row = db.prepare('SELECT points, source FROM activity_tracks').get();
  assert.equal(row.source, 'garmin');
  assert.ok(Math.abs(JSON.parse(row.points)[0][1] - 41) < 0.001);
  asked.length = 0;
  await sync.syncUser(me, { full: true });
  assert.deepEqual(asked, [], 'neither the stored route nor the missing file is asked for again');
});

// A FIT file of a lifting session: two equal sets, a rest, a warm-up and a custom exercise.
function liftingFit() {
  const setDef = Buffer.from([0x40, 0, 0, 225, 0, 5, 5, 1, 0x00, 3, 2, 0x84, 4, 2, 0x84, 7, 4, 0x84, 8, 4, 0x84]);
  const set = (type, reps, kg, category, name) => {
    const b = Buffer.alloc(14);
    b.writeUInt8(type, 1); b.writeUInt16LE(reps, 2); b.writeUInt16LE(kg === null ? 0xffff : Math.round(kg * 16), 4);
    b.writeUInt16LE(category, 6); b.writeUInt16LE(0xffff, 8); b.writeUInt16LE(name, 10); b.writeUInt16LE(0xffff, 12);
    return b;
  };
  const titleDef = Buffer.from([0x41, 0, 0, 8, 1, 3, 0, 2, 0x84, 1, 2, 0x84, 2, 12, 0x07]);
  titleDef.writeUInt16LE(264, 3);
  const title = Buffer.alloc(17); title[0] = 1; title.writeUInt16LE(65534, 1); title.writeUInt16LE(0, 3); title.write('Zercher hold', 5);
  const body = Buffer.concat([setDef, set(1, 5, 100, 28, 6), set(0, 0, null, 65534, 65535), set(1, 5, 100, 28, 6), set(1, 10, null, 31, 0), set(1, 8, 40, 65534, 0), titleDef, title]);
  const head = Buffer.alloc(14); head[0] = 14; head.writeUInt32LE(body.length, 4); head.write('.FIT', 8);
  return Buffer.concat([head, body, Buffer.alloc(2)]);
}

test('Garmin sets become strength sessions that can be corrected', async (t) => {
  let files = 0;
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path.endsWith('/token')) return res.end('tok');
    if (path.startsWith('/download-service')) { files += 1; return res.end(makeZip({ '1.fit': liftingFit() })); }
    if (path.includes('activitylist')) return res.end(JSON.stringify([{ activityId: 7, beginTimestamp: Date.now() - 86400_000, duration: 1800, activityType: { typeKey: 'strength_training' } }]));
    return res.end('[]');
  });
  const port = await listen(server);
  t.after(() => server.close());
  const db = openDb(':memory:');
  const store = createStore(db);
  const sealer = makeSealer(randomBytes(32).toString('base64'));
  const me = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  db.prepare("INSERT INTO garmin_accounts (user_id, key_enc, status, created_at) VALUES (?,?,'ok',0)").run(me, sealer.seal('key', `garmin:${me}`));
  const cfg = { garminBase: `http://127.0.0.1:${port}`, garminPauseMs: 0, garminHistoryDays: 30, garminRoutesPerSync: 300 };
  const log = { info() {}, warn() {} };
  const sync = createGarminSync({ cfg, db, store, garmin: createGarminClient(cfg, log), sealer, log, priorityFor: () => ['garmin', 'apple'] });
  const diary = createLog(db);

  assert.match((await sync.syncUser(me)).summary, /1 strength workout added/);
  const [session] = diary.strength(me).sessions;
  assert.deepEqual(session.sets.map((x) => [x.exercise, x.sets, x.reps, x.weight_kg, x.code]), [['Barbell back squat', 2, 5, 100, '28:6'], ['Zercher hold', 1, 8, 40, null]]);
  assert.equal(diary.forActivity(me, session.activity_id).length, 1);

  diary.rename(me, { from: 'barbell back squat', to: 'Back squat' });
  assert.equal(diary.lifts(me, []).find((l) => l.exercise === 'Back squat').heaviest.activity, session.activity_id);
  diary.removeSession(me, session.id);
  await sync.syncUser(me, { full: true });
  assert.deepEqual([diary.strength(me).sessions.length, files], [0, 1], 'a deleted import stays deleted');
});

test('a strength workout is read again for two days unless changed here, and a refused file does not block the rest', async (t) => {
  let kg = 100;
  const refused = new Set(['8']);
  const asked = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path.endsWith('/token')) return res.end('tok');
    const file = path.match(/^\/download-service\/files\/activity\/(\d+)$/);
    if (file) {
      asked.push(file[1]);
      if (refused.has(file[1])) return res.writeHead(403).end();
      const f = liftingFit();
      // The first set's weight, as edited in Garmin Connect.
      f.writeUInt16LE(Math.round(kg * 16), 14 + 21 + 4);
      f.writeUInt16LE(Math.round(kg * 16), 14 + 21 + 28 + 4);
      return res.end(makeZip({ '1.fit': f }));
    }
    if (path.includes('activitylist')) return res.end(JSON.stringify([8, 7].map((id) => ({ activityId: id, beginTimestamp: Date.now() - (16 - id) * 3600_000, duration: 1800, activityType: { typeKey: 'strength_training' } }))));
    return res.end('[]');
  });
  const port = await listen(server);
  t.after(() => server.close());
  const db = openDb(':memory:');
  const store = createStore(db);
  const sealer = makeSealer(randomBytes(32).toString('base64'));
  const me = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  db.prepare("INSERT INTO garmin_accounts (user_id, key_enc, status, created_at) VALUES (?,?,'ok',0)").run(me, sealer.seal('key', `garmin:${me}`));
  const cfg = { garminBase: `http://127.0.0.1:${port}`, garminPauseMs: 0, garminHistoryDays: 30, garminRoutesPerSync: 300 };
  const log = { info() {}, warn() {} };
  const sync = createGarminSync({ cfg, db, store, garmin: createGarminClient(cfg, log), sealer, log, priorityFor: () => ['garmin', 'apple'] });
  const diary = createLog(db);
  const weights = () => diary.strength(me).sessions.map((s) => s.sets[0].weight_kg);

  await sync.syncUser(me);
  assert.deepEqual(weights(), [100], 'the refused file did not stop the other one');
  assert.deepEqual(db.prepare('SELECT external_id, tries FROM set_tries ORDER BY external_id').all().map((r) => [r.external_id, r.tries]), [['ga_7', 3], ['ga_8', 1]]);
  kg = 110;
  await sync.syncUser(me);
  assert.deepEqual(weights(), [110], 'a fix made in Garmin Connect arrives');
  const [session] = diary.strength(me).sessions;
  diary.editSession(me, session.id, { date: session.date, notes: 'felt strong', sets: session.sets });
  kg = 120;
  asked.length = 0;
  await sync.syncUser(me);
  assert.deepEqual(weights(), [110], 'a session changed here is left as it is');
  assert.ok(!asked.includes('7'));
  for (let i = 0; i < 12; i++) await sync.syncUser(me);
  assert.equal(asked.filter((x) => x === '8').length, 2, 'the refused file used its three tries and was left');
});
