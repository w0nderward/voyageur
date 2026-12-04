import test from 'node:test';
import assert from 'node:assert/strict';
import { project, fit } from '../public/map.js';
import { createAggregator, createScanner } from '../public/apple-health.js';
import { readAppleRoutes } from '../public/tracks.js';
import { normalizeApplePayload } from '../server/apple.js';
import { parseTrack } from '../server/files.js';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { makeZip } from './helpers.js';

test('the map is centred and zoomed to fit the route', () => {
  assert.deepEqual(project(0, 0), [0.5, 0.5]);
  const near = fit([[0, 41.9, -87.62], [0, 41.91, -87.6]], 340, 320);
  const far = fit([[0, 41, -88], [0, 42, -87]], 340, 320);
  assert.ok(near.z > far.z && far.z >= 6 && near.z <= 17);
});

test('routes in an Apple Health export are attached to their workouts', async () => {
  const xml = '<HealthData><Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="10" durationUnit="min" startDate="2026-05-01 07:00:00 -0500" endDate="2026-05-01 07:10:00 -0500"><WorkoutRoute><FileReference path="/workout-routes/r1.gpx"/></WorkoutRoute></Workout></HealthData>';
  const agg = createAggregator();
  const scanner = createScanner(agg);
  scanner.push(xml);
  scanner.end();
  const { workouts } = agg.result();
  assert.equal(workouts[0].route, '/workout-routes/r1.gpx');
  const gpx = `<gpx><trk><trkseg>${[0, 1, 2].map((i) => `<trkpt lat="${41.9 + i / 1000}" lon="-87.6"><time>2026-05-01T12:0${i}:00Z</time></trkpt>`).join('')}</trkseg></trk></gpx>`;
  const zip = new File([makeZip({ 'apple_health_export/export.xml': xml, 'apple_health_export/workout-routes/r1.gpx': gpx })], 'export.zip');
  const found = [];
  for await (const r of readAppleRoutes(zip, workouts)) found.push(r);
  assert.equal(found.length, 1);
  const db = openDb(':memory:');
  const s = createStore(db);
  const me = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  const parsed = normalizeApplePayload({ workouts: [found[0].workout], daily: [] });
  s.ingest(me, 'apple', ['garmin', 'apple'], parsed);
  assert.equal(s.addAppleRoute(me, parsed.activities[0].external_id, parseTrack(found[0].track)), true);
  const id = db.prepare('SELECT id FROM activities').get().id;
  assert.equal(s.activity(me, id).track.points.length, 3);
  s.deleteSource(me, 'garmin', ['garmin', 'apple']);
  assert.ok(s.activity(me, id).track, 'removing another source keeps the route');
});
