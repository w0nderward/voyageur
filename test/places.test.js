import test from 'node:test';
import assert from 'node:assert/strict';
import { sameRoute, cutSegment, segmentTime, createPlaces } from '../server/places.js';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';

// A straight line north: a point every 100 m, taking `per` seconds each.
const line = (per, lon = -87.6, n = 40) => Array.from({ length: n + 1 }, (_, i) => [i * per, 41.9 + (i * 100) / 111195, lon, i * 100, null, null]);

test('repeats of a route and segment times are found', () => {
  assert.equal(sameRoute(line(30), line(25)), true);
  assert.equal(sameRoute(line(30), line(30, -87.5)), false);
  const seg = cutSegment(line(30), 1000, 2000);
  assert.equal(seg.length_m, 1000);
  assert.equal(segmentTime(line(25), seg), 250);
  assert.equal(segmentTime(line(25).map((p, i, all) => [p[0], all[all.length - 1 - i][1], p[2], p[3]]), seg), null, 'the other direction does not count');
});

test('weather sends only a rounded position and is kept', async () => {
  const db = openDb(':memory:');
  const store = createStore(db);
  const me = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  const start = Date.parse('2026-11-01T12:00:00Z') / 1000;
  const { activityId } = store.addFile(me, { external_id: 'f', rec: { start_utc: start, end_utc: start + 1200, local_date: '2026-11-01', local_time: '07:00', sport: 'run', duration_s: 1200, distance_m: 4000 }, track: { points: line(30), efforts: {} } }, ['garmin', 'apple']);
  let asked;
  const hourly = (v) => Array.from({ length: 24 }, () => v);
  const places = createPlaces({ db, fetchImpl: async (url) => { asked = url; return { ok: true, json: async () => ({ hourly: { temperature_2m: hourly(4.2), weather_code: hourly(3) } }) }; } });
  assert.equal((await places.fetchWeather(me, activityId)).temp_c, 4.2);
  assert.equal(asked.searchParams.get('latitude'), '41.90');
  assert.equal(places.storedWeather(me, activityId).code, 3);
  assert.equal(places.addSegment(me, { activityId, name: 'Hill', from_m: 0, to_m: 1000 }) > 0, true);
  assert.equal(places.segments(me)[0].efforts[0].time_s, 300);
  await assert.rejects(places.fetchWeather(me + 1, activityId), /not found/);
});

test('current weather sends a position rounded to 10 km, is kept for half an hour, and needs a recent route', async () => {
  const db = openDb(':memory:');
  const store = createStore(db);
  const me = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  const asked = [];
  const places = createPlaces({ db, fetchImpl: async (url) => { asked.push(url); return { ok: true, json: async () => ({ current: { temperature_2m: 3.5, weather_code: 71, is_day: 1 } }) }; } });
  const day = Date.parse('2026-12-01T12:00:00Z');
  assert.equal(await places.currentWeather(me, day), null, 'no route yet');
  assert.equal(asked.length, 0);
  const start = day / 1000 - 86400;
  store.addFile(me, { external_id: 'f', rec: { start_utc: start, end_utc: start + 1200, local_date: '2026-11-30', local_time: '07:00', sport: 'run', duration_s: 1200, distance_m: 4000 }, track: { points: line(30), efforts: {} } }, ['garmin', 'apple']);
  const w = await places.currentWeather(me, day);
  assert.deepEqual(w, { temp_c: 3.5, code: 71, day: true });
  assert.equal(asked[0].searchParams.get('latitude'), '41.9');
  assert.equal(asked[0].searchParams.get('longitude'), '-87.6');
  await places.currentWeather(me, day + 10 * 60_000);
  assert.equal(asked.length, 1, 'kept for half an hour');
  await places.currentWeather(me, day + 40 * 60_000);
  assert.equal(asked.length, 2);
  assert.equal(await places.currentWeather(me, day + 200 * 86400_000), null, 'a route from long ago does not say where you are');
});
