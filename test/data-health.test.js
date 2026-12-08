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
