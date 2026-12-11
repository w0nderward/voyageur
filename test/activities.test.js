import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { parseChanges, parseNewActivity } from '../server/manual.js';
import { createWellbeing } from '../server/wellbeing.js';

const P = ['garmin', 'apple'];
const rec = (over = {}) => ({
  start_utc: 1_780_000_000, end_utc: 1_780_001_800, local_date: '2026-05-28', local_time: '07:00', sport: 'run', sport_raw: 'running',
  name: 'Morning Run', duration_s: 1800, distance_m: 5000, elevation_m: 10, avg_hr: 150, kcal: 300, ...over,
});
function setup() {
  const db = openDb(':memory:');
  const uid = (n) => db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t', ?, 0) RETURNING id").get(n).id;
  return { db, store: createStore(db), me: uid('me'), other: uid('other') };
}
const count = (db) => db.prepare('SELECT COUNT(*) n FROM activities').get().n;

test('corrections survive a re-sync and can be undone', () => {
  const { db, store, me } = setup();
  store.ingest(me, 'garmin', P, { activities: [{ external_id: 'g1', rec: rec() }] });
  const id = db.prepare('SELECT id FROM activities').get().id;
  store.edit(me, id, { sport: 'ride', distance_m: 4200, notes: 'GPS drifted', effort: 4 }, P);
  store.ingest(me, 'garmin', P, { activities: [{ external_id: 'g1', rec: rec({ distance_m: 5100 }) }] });
  // The Apple copy of a re-labelled workout still matches it instead of creating a second one.
  store.ingest(me, 'apple', P, { activities: [{ external_id: 'a1', rec: rec({ start_utc: 1_780_000_020 }) }] });
  assert.equal(count(db), 1);
  let a = store.activity(me, id);
  assert.deepEqual([a.activity.sport, a.activity.distance_m, a.activity.notes, a.activity.effort], ['ride', 4200, 'GPS drifted', 4]);
  store.edit(me, id, { reset: true }, P);
  a = store.activity(me, id);
  assert.deepEqual([a.activity.sport, a.activity.distance_m, a.activity.notes], ['run', 5100, 'GPS drifted']);
});

test('removed activities stay removed after a sync; other people cannot touch them', () => {
  const { db, store, me, other } = setup();
  store.ingest(me, 'garmin', P, { activities: [{ external_id: 'g1', rec: rec() }] });
  const id = db.prepare('SELECT id FROM activities').get().id;
  assert.equal(store.activity(other, id), null);
  assert.equal(store.edit(other, id, { name: 'mine' }, P), false);
  assert.equal(store.setHidden(other, id, true), false);
  assert.equal(store.setHidden(me, id, true), true);
  store.ingest(me, 'garmin', P, { activities: [{ external_id: 'g1', rec: rec() }] });
  assert.deepEqual([count(db), store.activity(me, id).activity.hidden], [1, 1]);
});

test('a hand-added activity gives way to the synced record', () => {
  const { db, store, me } = setup();
  const id = store.addManual(me, rec({ distance_m: 4900, name: 'Typed', avg_hr: null }), { notes: 'n', effort: 7 }, P);
  assert.equal(store.activity(me, id).activity.sources, 'manual');
  store.ingest(me, 'garmin', P, { activities: [{ external_id: 'g1', rec: rec() }] });
  const a = store.activity(me, id).activity;
  assert.equal(count(db), 1);
  assert.deepEqual([a.distance_m, a.name, a.notes, a.effort], [5000, 'Morning Run', 'n', 7]);
});

test('typed input is checked', () => {
  assert.throws(() => parseChanges({ sport: 'flying' }), /sport/i);
  assert.throws(() => parseChanges({ effort: 11 }), /Effort/);
  assert.throws(() => parseChanges({ distance_m: -1 }), /Distance/);
  assert.throws(() => parseNewActivity({ sport: 'run', duration_s: 60, date: '2026-02-31', time: '07:00' }), /date/);
  const n = parseNewActivity({ sport: 'run', duration_s: 60, date: '2026-02-01', time: '07:00', start_utc: 5 });
  assert.equal(n.rec.start_utc, Date.parse('2026-02-01T07:00:00Z') / 1000);
});

test('a removed workout no longer ticks Journal habits or counts in the day measures', () => {
  const { db, store, me } = setup();
  store.ingest(me, 'garmin', P, { activities: [{ external_id: 'y1', rec: rec({ sport: 'yoga', sport_raw: 'yoga', name: 'Yoga', distance_m: null }) }] });
  db.prepare('INSERT INTO journal (user_id, date, data, updated_at) VALUES (?,?,?,0)').run(me, '2026-05-28', JSON.stringify({ habits: {}, mood: null, note: '' }));
  const wellbeing = createWellbeing({ db });
  assert.equal(wellbeing.habitMap(me, '2026-05-01', '2026-05-31')['2026-05-28'].stretching, true);
  db.prepare('UPDATE activities SET hidden = 1 WHERE user_id = ?').run(me);
  assert.equal(wellbeing.habitMap(me, '2026-05-01', '2026-05-31')['2026-05-28'].stretching, undefined);
});
