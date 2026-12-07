import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSport, kindOf, KINDS, SPORTS } from '../server/sports.js';
import { parseShoes, shoeMileage } from '../server/shoes.js';
import { parseChanges } from '../server/manual.js';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';

test('team sports have their own group and kinds', () => {
  assert.equal(normalizeSport('basketball'), 'ball');
  assert.equal(normalizeSport('HKWorkoutActivityTypeVolleyball'), 'ball');
  assert.equal(kindOf('ball', 'beach_volleyball'), 'volleyball');
  assert.equal(kindOf('run', 'trail_running'), 'trail');
  assert.equal(kindOf('run', 'running'), 'road');
  assert.equal(kindOf('run', 'running', true), 'treadmill');
  assert.equal(kindOf('ride', 'mountain_biking'), 'mountain');
  assert.equal(kindOf('swim', 'open_water_swimming'), 'open_water');
  assert.equal(kindOf('run', 'manual'), '');
  for (const s of SPORTS) assert.ok(KINDS[s], s);
});

test('a kind counts toward its sport and an edit survives re-sync', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1, 't', 'a', 0)").run();
  const store = createStore(db);
  const pr = ['garmin', 'apple'];
  const rec = (raw) => ({ start_utc: 1_700_000_000, end_utc: 1_700_003_600, local_date: '2023-11-14', sport: 'other', sport_raw: raw, name: 'x', duration_s: 3600, distance_m: 8000 });
  store.ingest(1, 'garmin', pr, { activities: [{ external_id: 'g1', rec: rec('basketball') }] });
  let a = db.prepare('SELECT sport, kind FROM activities').get();
  assert.deepEqual({ ...a }, { sport: 'ball', kind: 'basketball' });
  const id = db.prepare('SELECT id FROM activities').get().id;
  store.edit(1, id, { sport: 'run', kind: 'trail' }, pr);
  store.ingest(1, 'garmin', pr, { activities: [{ external_id: 'g1', rec: rec('basketball') }] });
  a = db.prepare('SELECT sport, kind FROM activities').get();
  assert.deepEqual({ ...a }, { sport: 'run', kind: 'trail' });
  store.edit(1, id, { sport: 'run', kind: 'nope' }, pr);
  assert.equal(db.prepare('SELECT kind FROM activities').get().kind, '');
});

test('changes validate kinds', () => {
  assert.equal(parseChanges({ sport: 'run', kind: 'trail' }).kind, 'trail');
  assert.throws(() => parseChanges({ sport: 'run', kind: 'basketball' }));
  assert.throws(() => parseChanges({ kind: 'zzz' }));
});

test('gear counts every fitting activity since its added-on day', () => {
  const g = parseShoes([
    { name: 'Trail pair', type: 'run:trail', from: '2026-01-01' },
    { name: 'Road bike', category: 'bike', type: 'ride', from: '2026-01-01' },
    { name: 'Gravel bike', category: 'bike', type: 'ride', from: '2026-02-01' },
  ]);
  const acts = [
    { sport: 'run', kind: 'trail', local_date: '2026-03-01', distance_m: 10000 },
    { sport: 'run', kind: 'road', local_date: '2026-03-02', distance_m: 5000 },
    { sport: 'ride', kind: 'road', local_date: '2026-01-10', distance_m: 30000 },
    { sport: 'ride', kind: 'road', local_date: '2026-03-10', distance_m: 20000 },
  ];
  const m = Object.fromEntries(shoeMileage(g, acts).map((x) => [x.name, x.used_m]));
  assert.equal(m['Trail pair'], 10000);
  assert.equal(m['Road bike'], 50000);
  assert.equal(m['Gravel bike'], 20000);
  assert.throws(() => parseShoes([{ name: 'x', type: 'run:basketball', from: '2026-01-01' }]));
});

test('the browser list of kinds matches the server', async () => {
  const { KINDS: web } = await import('../public/kinds.js');
  assert.deepEqual(web, KINDS);
});

test('activities can be merged and a recording split off, and syncs keep them that way', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1, 't', 'a', 0)").run();
  const store = createStore(db);
  const pr = ['garmin', 'apple'];
  const rec = (start, raw) => ({ start_utc: start, end_utc: start + 1800, local_date: '2026-12-01', sport: 'run', sport_raw: raw, name: 'x', duration_s: 1800, distance_m: 5000 });
  store.ingest(1, 'garmin', pr, { activities: [{ external_id: 'g', rec: rec(1_700_000_000, 'running') }] });
  store.ingest(1, 'apple', pr, { activities: [{ external_id: 'a', rec: rec(1_700_000_030, 'Running') }] });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 1, 'paired on first sync');
  const id = db.prepare('SELECT id FROM activities').get().id;
  const link = db.prepare("SELECT id FROM activity_sources WHERE source = 'apple'").get().id;
  assert.ok(store.splitRecording(1, id, link, pr));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 2);
  store.ingest(1, 'apple', pr, { activities: [{ external_id: 'a', rec: rec(1_700_000_030, 'Running') }] });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 2, 'a re-sync does not pair them again');
  const ids = db.prepare('SELECT id FROM activities').all().map((r) => r.id);
  assert.equal(store.merge(1, ids, pr).merged, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 1);
  assert.equal(db.prepare('SELECT sources FROM activities').get().sources.split(',').length, 2);
  assert.equal(store.merge(1, [ids[0]], pr), null, 'needs two or more');
});
