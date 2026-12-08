import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';

const P = ['garmin', 'apple'];
function account() {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','s',0)").run();
  return { db, store: createStore(db) };
}

test('an export restores into a fresh account, once, with corrections and routes', () => {
  const a = account();
  const start = 1_800_000_000;
  const rec = { start_utc: start, end_utc: start + 1800, local_date: '2027-01-15', sport: 'run', name: 'Loop', duration_s: 1800, distance_m: 5000 };
  a.store.ingest(1, 'garmin', P, { activities: [{ external_id: 'g1', rec }], daily: [{ date: '2027-01-15', metric: 'steps', value: 9000 }] });
  const id = a.db.prepare('SELECT id FROM activities').get().id;
  a.store.edit(1, id, { name: 'My loop', tags: 'race' }, P);
  a.db.prepare("INSERT INTO activity_tracks (activity_id, user_id, points, efforts, updated_at) VALUES (?,1,?,'{}',0)").run(id, JSON.stringify([[0, 44, -93, 0, 250, 120], [60, 44.001, -93, 100, 251, 130]]));
  const exported = {
    activities: a.db.prepare('SELECT * FROM activities').all().map((r) => ({ ...r })),
    activity_sources: a.db.prepare('SELECT activity_id, source, external_id, data FROM activity_sources').all().map((r) => ({ ...r, data: JSON.parse(r.data) })),
    activity_tracks: a.db.prepare('SELECT activity_id, points, efforts FROM activity_tracks').all().map((r) => ({ ...r, points: JSON.parse(r.points), efforts: JSON.parse(r.efforts) })),
    daily_values: a.db.prepare('SELECT date, metric, source, value FROM daily_values').all().map((r) => ({ ...r })),
  };
  const b = account();
  const first = b.store.restoreExport(1, JSON.parse(JSON.stringify(exported)), P);
  assert.deepEqual(first, { workouts: 1, recordings: 1, tracks: 1, daily: 1 });
  const got = b.store.activity(1, b.db.prepare('SELECT id FROM activities').get().id);
  assert.equal(got.activity.name, 'My loop');
  assert.equal(got.activity.tags, 'race');
  assert.equal(got.track.points.length, 2);
  const again = b.store.restoreExport(1, JSON.parse(JSON.stringify(exported)), P);
  assert.equal(again.workouts, 0, 'a second import adds no workout');
  assert.equal(b.db.prepare('SELECT COUNT(*) n FROM activities').get().n, 1);
  assert.throws(() => b.store.restoreExport(1, { activity_sources: 'nope' }, P));
});

test('a private workout is kept from friends and still counts for its owner', async () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','a',0), (2,'i','b',0)").run();
  const store = createStore(db);
  const start = 1_800_000_000;
  store.ingest(1, 'garmin', P, { activities: [{ external_id: 'g1', rec: { start_utc: start, end_utc: start + 1800, local_date: '2027-01-15', sport: 'run', duration_s: 1800, distance_m: 5000 } }] });
  const id = db.prepare('SELECT id FROM activities').get().id;
  assert.equal(store.setPrivate(2, id, true), false, 'only the owner can change it');
  assert.equal(store.setPrivate(1, id, true), true);
  assert.equal(db.prepare('SELECT private FROM activities WHERE id = ?').get(id).private, 1);
  assert.equal(store.activity(1, id).activity.private, 1);
});

test('gear parts count from the day they were fitted', async () => {
  const { parseShoes, shoeMileage } = await import('../server/shoes.js');
  const [bike] = parseShoes([{ name: 'Road bike', category: 'bike', type: 'ride', from: '2026-01-01', parts: [{ name: 'Chain', from: '2026-03-01', limit_m: 3_000_000 }] }]);
  const rides = [['2026-02-01', 40_000], ['2026-03-05', 50_000], ['2026-04-01', 10_000]].map(([local_date, distance_m]) => ({ sport: 'ride', local_date, distance_m }));
  const [out] = shoeMileage([bike], rides);
  assert.equal(out.used_m, 100_000);
  assert.equal(out.parts[0].used_m, 60_000);
  assert.throws(() => parseShoes([{ name: 'x', type: 'ride', from: '2026-01-01', parts: [{ name: 'Chain', limit_m: 5 }] }]), /limit/);
});
