import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { mapActivity } from '../server/garmin.js';

const P = ['garmin', 'apple'];
function setup() {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','s',0)").run();
  return { db, store: createStore(db) };
}
const garmin = (id, startMin, minutes, extra = {}) => mapActivity({ activityId: id, beginTimestamp: Date.UTC(2026, 11, 1, 17, startMin) , duration: minutes * 60, activityType: { typeKey: 'cycling' }, ...extra });

test('two Garmin recordings of one ride from different devices become one activity; one device never doubles up', () => {
  const { db, store } = setup();
  store.ingest(1, 'garmin', P, { activities: [garmin(1, 0, 60, { deviceId: 111, distance: 30000 }), garmin(2, 1, 59, { deviceId: 222, distance: 30100 })] });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 1);
  store.ingest(1, 'garmin', P, { activities: [garmin(3, 0, 60, { deviceId: 111 }), garmin(4, 0, 60)] });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 3, 'the same device, or one that is not named, stays apart');
});

test('activities deleted at Garmin are hidden after a whole re-read, unless too many are missing', () => {
  const { db, store } = setup();
  const acts = Array.from({ length: 8 }, (_, i) => garmin(10 + i, 0, 30, { beginTimestamp: Date.UTC(2026, 10, 1 + i, 7) }));
  store.ingest(1, 'garmin', P, { activities: acts });
  const listed = new Set(acts.map((a) => a.external_id));
  listed.delete('ga_10');
  assert.deepEqual(store.hideGone(1, 'garmin', listed, Date.UTC(2026, 9, 1) / 1000), { hidden: 1, held: 0 });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities WHERE hidden = 1').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 8, 'hidden, not deleted');
  assert.deepEqual(store.hideGone(1, 'garmin', new Set(['ga_17']), Date.UTC(2026, 9, 1) / 1000), { hidden: 0, held: 6 }, 'a list missing most of them is not trusted');
  assert.deepEqual(store.hideGone(1, 'garmin', new Set(), 0), { hidden: 0, held: 0 });
});
