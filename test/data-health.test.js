import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { dataHealth } from '../server/data-health.js';

test('data health lists each source, flags silence, strays and merged workouts', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','s',0)").run();
  const store = createStore(db);
  const P = ['garmin', 'apple'];
  const now = Math.floor(Date.now() / 1000);
  const rec = (start, extra = {}) => ({ start_utc: start, end_utc: start + 1800, local_date: new Date(start * 1000).toISOString().slice(0, 10), sport: 'run', duration_s: 1800, distance_m: 5000, ...extra });
  store.ingest(1, 'garmin', P, { activities: [{ external_id: 'g1', rec: rec(now - 3600) }, { external_id: 'g2', rec: rec(now - 7200, { sport: 'other', duration_s: 60 }) }] });
  store.ingest(1, 'apple', P, { activities: [{ external_id: 'a1', rec: rec(now - 3600) }] });
  const r = dataHealth(db, 1, now);
  assert.deepEqual(r.sources.map((x) => x.source).sort(), ['apple', 'garmin']);
  assert.equal(r.sources.find((x) => x.source === 'garmin').recent_activities, 2);
  const text = r.issues.map((i) => i.text).join('|');
  assert.match(text, /filed under Other/);
  assert.match(text, /two minutes or less/);
  assert.match(text, /more than one source/);
  assert.doesNotMatch(text, /has not sent anything/);
  // Four days of silence from Garmin is worth a warning.
  const later = dataHealth(db, 1, now + 4 * 86400);
  assert.match(later.issues.map((i) => i.text).join('|'), /Garmin has not sent anything for 4 days/);
});

test('an import can be undone: its new workouts go, a shared one keeps the other source', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','s',0)").run();
  const store = createStore(db);
  const P = ['garmin', 'apple'];
  const now = Math.floor(Date.now() / 1000);
  const rec = (start) => ({ start_utc: start, end_utc: start + 1800, local_date: new Date(start * 1000).toISOString().slice(0, 10), sport: 'run', duration_s: 1800, distance_m: 5000 });
  store.ingest(1, 'garmin', P, { activities: [{ external_id: 'g1', rec: rec(now - 7200) }] });
  store.ingest(1, 'apple', P, { activities: [{ external_id: 'a1', rec: rec(now - 7200) }, { external_id: 'a2', rec: rec(now - 20000) }] }, 'batch-one-aaaa');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 2);
  assert.equal(store.importBatches(1)[0].n, 2);
  assert.deepEqual(store.undoBatch(1, 'batch-one-aaaa', P), { removed: 2, daily: 0 });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 1, 'the apple-only run is gone');
  assert.equal(db.prepare('SELECT source FROM activity_sources').get().source, 'garmin', 'the shared run keeps Garmin');
  assert.equal(store.importBatches(1).length, 0);
});

test('undoing an Apple import takes back its daily readings and puts back what was there before', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','s',0)").run();
  const store = createStore(db);
  const P = ['garmin', 'apple'];
  const val = (date, metric) => db.prepare('SELECT value FROM daily_values WHERE user_id = 1 AND date = ? AND metric = ? AND source = ?').get(date, metric, 'apple')?.value;
  // The Shortcut sent steps for the 1st before the import.
  store.ingest(1, 'apple', P, { daily: [{ date: '2026-12-01', metric: 'steps', value: 8000 }] });
  // An export import, sent in two parts with the same batch: it rewrites the 1st and adds the 2nd and a sleep night.
  store.ingest(1, 'apple', P, { daily: [{ date: '2026-12-01', metric: 'steps', value: 8200 }, { date: '2026-12-02', metric: 'steps', value: 5000 }] }, 'export-aaaa');
  store.ingest(1, 'apple', P, { daily: [{ date: '2026-12-01', metric: 'steps', value: 8300 }, { date: '2026-12-02', metric: 'sleep_min', value: 420 }] }, 'export-aaaa');
  const listed = store.importBatches(1);
  assert.equal(listed.length, 1, 'an import with only daily readings can be undone');
  assert.equal(listed[0].n, 0);
  assert.equal(listed[0].days, 3);
  // The Shortcut writes the 2nd's steps after the import: that newer reading stays.
  store.ingest(1, 'apple', P, { daily: [{ date: '2026-12-02', metric: 'steps', value: 5100 }] });
  assert.deepEqual(store.undoBatch(1, 'export-aaaa', P), { removed: 0, daily: 2 });
  assert.equal(val('2026-12-01', 'steps'), 8000, 'the reading from before the import is back');
  assert.equal(val('2026-12-02', 'sleep_min'), undefined, 'a reading only the import brought is gone');
  assert.equal(val('2026-12-02', 'steps'), 5100, 'a newer reading stays');
  assert.equal(store.importBatches(1).length, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM daily_batch').get().n, 0);
});

test('undoing an older import under a newer one keeps the newer, which then goes back past both', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','s',0)").run();
  const store = createStore(db);
  const P = ['garmin', 'apple'];
  const val = () => db.prepare("SELECT value FROM daily_values WHERE date = '2026-12-01' AND metric = 'steps'").get()?.value;
  store.ingest(1, 'apple', P, { daily: [{ date: '2026-12-01', metric: 'steps', value: 7000 }] });
  store.ingest(1, 'apple', P, { daily: [{ date: '2026-12-01', metric: 'steps', value: 7100 }] }, 'first-aaaa');
  store.ingest(1, 'apple', P, { daily: [{ date: '2026-12-01', metric: 'steps', value: 7200 }] }, 'second-aaaa');
  assert.equal(store.undoBatch(1, 'first-aaaa', P).daily, 0);
  assert.equal(val(), 7200, 'the newer import keeps its reading');
  assert.equal(store.undoBatch(1, 'second-aaaa', P).daily, 1);
  assert.equal(val(), 7000, 'and undoing it goes back to the reading from before either import');
});
