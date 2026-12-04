import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { createGarminClient, createGarminSync } from '../server/garmin.js';
import { makeSealer } from '../server/security.js';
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
