import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { parseGpx, parseTcx, parseFit, summarise, bestEfforts, readActivityFiles } from '../public/tracks.js';
import { parseFileActivity } from '../server/files.js';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { raceMilestones } from '../server/wrapped.js';
import { makeZip } from './helpers.js';

const T0 = Date.parse('2026-05-01T12:00:00Z');
// About 6 km due north: 600 points, 10 m and 3 s apart, with a faster middle section.
const times = []; for (let i = 0, t = 0; i <= 600; i++) { times.push(t); t += i >= 50 && i < 560 ? 2 : 4; }
const gpx = `<gpx><trk><name>Test &amp; run</name><type>running</type><trkseg>${times.map((t, i) => `<trkpt lat="${(41 + (i * 10) / 111195).toFixed(7)}" lon="-87.6"><ele>${180 + (i % 100) / 10}</ele><time>${new Date(T0 + t * 1000).toISOString()}</time><extensions><gpxtpx:hr>150</gpxtpx:hr></extensions></trkpt>`).join('')}</trkseg></trk></gpx>`;

test('GPX gives distance, best effort and a track', () => {
  const a = summarise(parseGpx(gpx));
  assert.equal(a.sport, 'run');
  assert.equal(a.name, 'Test & run');
  assert.ok(Math.abs(a.distance_m - 6000) < 15, String(a.distance_m));
  assert.equal(a.avg_hr, 150);
  assert.ok(a.efforts['5k'] >= 995 && a.efforts['5k'] <= 1010, String(a.efforts['5k']));
  assert.ok(!a.efforts['10k']);
});

test('best effort trims to the exact distance', () => {
  assert.equal(bestEfforts([{ t: 0, dist: 0 }, { t: 1000, dist: 4000 }, { t: 1500, dist: 6000 }])['5k'], 1250);
});

test('TCX and FIT are read', () => {
  const tcx = parseTcx('<Activity Sport="Biking"><Calories>100</Calories><Trackpoint><Time>2026-05-01T12:00:00Z</Time><DistanceMeters>0</DistanceMeters></Trackpoint><Trackpoint><Time>2026-05-01T12:00:10Z</Time><DistanceMeters>80</DistanceMeters><HeartRateBpm><Value>120</Value></HeartRateBpm></Trackpoint></Activity>');
  assert.deepEqual([summarise(tcx).sport, summarise(tcx).distance_m, tcx.kcal], ['ride', 80, 100]);
  const def = Buffer.from([0x40, 0, 0, 20, 0, 3, 253, 4, 0x86, 5, 4, 0x86, 3, 1, 2]);
  const row = (t, d, hr) => { const b = Buffer.alloc(10); b.writeUInt32LE(t, 1); b.writeUInt32LE(d, 5); b[9] = hr; return b; };
  const session = Buffer.from([0x41, 0, 0, 18, 0, 1, 5, 1, 0, 0x01, 1]);
  const body = Buffer.concat([def, row(1_100_000_000, 0, 140), row(1_100_000_010, 3000, 255), session]);
  const head = Buffer.alloc(14); head[0] = 14; head.writeUInt32LE(body.length, 4); head.write('.FIT', 8);
  const fit = parseFit(new Uint8Array(Buffer.concat([head, body, Buffer.alloc(2)])));
  assert.deepEqual(fit.points.map((p) => [p.t, p.dist, p.hr]), [[1_731_065_600, 0, 140], [1_731_065_610, 30, null]]);
  assert.equal(fit.sport, 'run');
});

test('a Strava-style ZIP is read, and the import joins the synced activity', async () => {
  const zip = new File([makeZip({ 'activities.csv': 'Activity ID,Activity Name,Activity Type,Filename\n1,"Lake, loop",Run,activities/1.gpx\n', 'activities/1.gpx': gpx, 'activities/bad.fit': 'nope' })], 'export.zip');
  const got = [];
  for await (const r of readActivityFiles([zip, new File([gzipSync(gpx)], 'x.gpx.gz')])) got.push(r);
  assert.deepEqual(got.map((r) => !!r.activity), [true, false, true]);
  assert.equal(got[0].activity.name, 'Lake, loop');
  const db = openDb(':memory:');
  const store = createStore(db);
  const me = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  const a = parseFileActivity(JSON.parse(JSON.stringify(got[0].activity)));
  store.ingest(me, 'garmin', ['garmin', 'apple'], { activities: [{ external_id: 'g', rec: { ...a.rec, name: 'Garmin name', distance_m: 6010 } }] });
  const r = store.addFile(me, a, ['garmin', 'apple']);
  assert.equal(r.action, 'merged');
  const full = store.activity(me, r.activityId);
  assert.equal(full.activity.name, 'Garmin name');
  const row = db.prepare('SELECT a.*, t.efforts, t.gps, t.track_m FROM activities a JOIN activity_tracks t ON t.activity_id = a.id').get();
  const five = raceMilestones([row])[0].fastest;
  assert.deepEqual([five.estimated, five.time_s], [false, a.track.efforts['5k']]);
  store.deleteSource(me, 'file', ['garmin', 'apple']);
  assert.equal(store.activity(me, r.activityId).track, null);
  assert.throws(() => parseFileActivity({ ...got[0].activity, points: [[0]] }));
});
