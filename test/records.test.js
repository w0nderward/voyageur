import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { allTimeRecords } from '../server/progress.js';
import { buildDashboard } from '../server/stats.js';

test('an indoor recording with an inflated distance sets no records', () => {
  const db = openDb(':memory:');
  const store = createStore(db);
  const me = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  const add = (external_id, day, track, efforts) => {
    const start = Date.parse(`${day}T12:00:00Z`) / 1000;
    const rec = { start_utc: start, end_utc: start + 1615, local_date: day, sport: 'run', duration_s: 1615, distance_m: 5005 };
    return store.addFile(me, { external_id, rec, track: { points: track, efforts } }, ['garmin']).activityId;
  };
  const points = (gps, metres) => Array.from({ length: 11 }, (_, i) => [i * 160, gps ? 41 + i / 1000 : null, gps ? -87 : null, (metres * i) / 10, null, 150]);
  add('indoor', '2026-10-29', points(false, 7100), { '5k': 1132 });
  const read = () => db.prepare('SELECT a.*, t.efforts, t.gps, t.track_m FROM activities a LEFT JOIN activity_tracks t ON t.activity_id = a.id').all();
  assert.deepEqual(allTimeRecords(read()).races, []);
  assert.equal(allTimeRecords(read()).longestTime, null);
  assert.deepEqual(buildDashboard({ year: 2026, today: '2026-12-04', activities: read().map((a) => ({ ...a })), prevActivities: [], daily: {} }).records, {});
  const outside = add('road', '2026-11-01', points(true, 5010), { '5k': 1600 });
  const five = allTimeRecords(read()).races[0];
  assert.deepEqual([five.fastest.id, five.fastest.time_s, five.count, five.byYear[0].id], [outside, 1600, 1, outside]);
});
