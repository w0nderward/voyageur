import test from 'node:test';
import assert from 'node:assert/strict';
import { trainingPlan } from '../server/plan.js';
import { createLog, stripJpeg } from '../server/log.js';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { dayNum, iso } from '../server/streaks.js';

test('a race plan builds gently, tapers and ends on race week', () => {
  const T = '2026-12-04';
  const runs = Array.from({ length: 12 }, (_, i) => ({ sport: 'run', local_date: iso(dayNum(T) - i * 2), distance_m: 7000 }));
  const p = trainingPlan({ date: '2027-04-11', distance_m: 42195 }, runs, T);
  assert.equal(p.weeks.at(-1).phase, 'race');
  assert.deepEqual(p.weeks.slice(-3, -1).map((w) => w.phase), ['taper', 'taper']);
  const build = p.weeks.filter((w) => w.phase === 'build');
  assert.ok(build.every((w, i) => !i || w.volume_m <= build[i - 1].volume_m * 1.12), 'no sudden jumps');
  assert.ok(Math.max(...build.map((w) => w.long_m)) <= 32000);
  assert.equal(trainingPlan({ date: '2026-01-01', distance_m: 5000 }, runs, T), null);
});

const segment = (marker, body) => Buffer.concat([Buffer.from([0xff, marker, 0, body.length + 2]), body]);
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe0, Buffer.from('JFIF')), segment(0xe1, Buffer.from('Exif GPS-SECRET')), Buffer.from([0xff, 0xda]), Buffer.alloc(120, 1), Buffer.from([0xff, 0xd9])]);

test('photos lose their camera details and stay private', () => {
  assert.ok(!stripJpeg(jpeg).includes('GPS-SECRET'));
  assert.ok(stripJpeg(jpeg).includes('JFIF'));
  assert.throws(() => stripJpeg(Buffer.alloc(200)));
  const db = openDb(':memory:');
  const me = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  const other = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','b',0) RETURNING id").get().id;
  const activity = createStore(db).addManual(me, { start_utc: 1, end_utc: 100, local_date: '2026-01-01', local_time: '01:00', sport: 'run', duration_s: 99 }, {}, ['garmin', 'apple']);
  const log = createLog(db);
  const token = log.addPhoto(me, activity, jpeg.toString('base64'));
  assert.ok(log.photo(me, token));
  assert.throws(() => log.photo(other, token), /not found/);
  assert.throws(() => log.addPhoto(other, activity, jpeg.toString('base64')), /not found/);
  log.addSession(me, { date: '2026-12-01', sets: [{ exercise: 'Squat', sets: 3, reps: 5, weight_kg: 80 }] });
  log.addSession(me, { date: '2026-12-03', sets: [{ exercise: 'squat', sets: 3, reps: 5, weight_kg: 85 }] });
  assert.deepEqual([log.strength(me).exercises[0].best_kg, log.strength(other).sessions.length], [85, 0]);
});
