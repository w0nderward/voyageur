import test from 'node:test';
import assert from 'node:assert/strict';
import { trainingPlan } from '../server/plan.js';
import { createLog, stripJpeg } from '../server/log.js';
import { calendarFeed, planEvents } from '../server/phone.js';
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
  assert.ok(build.every((w, i) => i < 2 || w.volume_m <= build[i - 1].volume_m * 1.12), 'no sudden jumps after the part week the plan starts in');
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

test('plans follow the level, give every day of the week and export to a calendar', () => {
  const today = '2026-03-02';
  const runs = Array.from({ length: 12 }, (_, i) => ({ sport: 'run', local_date: iso(dayNum(today) - 1 - i * 2), distance_m: 7000, duration_s: 2310, indoor: 0 }));
  const race = { name: 'City 10K', date: '2026-05-03', distance_m: 10000, goal_s: 3300 };
  const auto = trainingPlan(race, runs, today);
  assert.deepEqual([auto.auto, auto.level, auto.assessment.goal], [true, 'intermediate', 'a stretch']);
  assert.equal(trainingPlan(race, [], today).level, 'beginner');
  const count = (p) => p.weeks[1].days.filter((d) => d.type !== 'rest').length;
  const easy = trainingPlan({ ...race, level: 'beginner' }, runs, today);
  const hard = trainingPlan({ ...race, level: 'advanced', days: 6, long_day: 5 }, runs, today);
  assert.deepEqual([count(easy), count(auto), count(hard)], [3, 4, 6]);
  assert.ok(!easy.weeks.flatMap((w) => w.days).some((d) => d.type === 'tempo' || d.type === 'intervals'));
  assert.equal(hard.weeks[1].days[5].type, 'long');
  for (const w of hard.weeks) {
    assert.deepEqual(w.days.map((d) => dayNum(d.date) - dayNum(w.start)), [0, 1, 2, 3, 4, 5, 6]);
    if (w.phase !== 'race') assert.ok(w.days.every((d) => d.distance_m <= w.long_m || d.type === 'long'));
  }
  const last = auto.weeks.at(-1).days;
  assert.equal(last[6].type, 'race');
  assert.equal(last[5].type, 'rest');
  // A treadmill or impossibly fast run does not set the paces.
  const odd = trainingPlan(race, [...runs, { sport: 'run', local_date: today, distance_m: 10000, duration_s: 1800, indoor: 1 }, { sport: 'run', local_date: today, distance_m: 5000, duration_s: 300, indoor: 0 }], today);
  assert.equal(odd.assessment.based_on.distance_m, 7000);

  const text = calendarFeed(planEvents(1, race, auto, today), '20260302T000000Z');
  assert.ok(text.split('\r\n').every((line) => Buffer.byteLength(line) <= 75));
  const unfolded = text.replaceAll('\r\n ', '');
  assert.match(unfolded, /SUMMARY:Race: City 10K/);
  assert.match(unfolded, /SUMMARY:Long run /);
  assert.ok(!unfolded.includes('SUMMARY:Rest'));
});
