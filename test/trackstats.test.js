import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, fillTrackStats } from '../server/db.js';
import { zoneSeconds, zonesFromHist } from '../server/insights.js';

const setup = () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'t','a',0)").run();
  db.prepare("INSERT INTO activities (id,user_id,start_utc,end_utc,local_date,sport,updated_at) VALUES (1,1,1,2,'2026-01-01','run',0)").run();
  return db;
};
const points = Array.from({ length: 400 }, (_, k) => [k * 2, 41.9 + k * 1e-5, -87.6, k * 5, 180, k % 40 === 0 ? null : 110 + (k % 80)]);
const add = (db, pts) => db.prepare("INSERT INTO activity_tracks (activity_id,user_id,points,efforts,updated_at) VALUES (1,1,?,'{}',0)").run(JSON.stringify(pts));

test('track figures are kept up to date when a track is saved or changed', () => {
  const db = setup();
  add(db, points);
  const r = db.prepare('SELECT max_hr, hr_hist, thin FROM activity_tracks').get();
  assert.equal(r.max_hr, 189);
  assert.ok(JSON.parse(r.thin).length <= 121 && JSON.parse(r.thin).length > 50);
  db.prepare("UPDATE activity_tracks SET points = '[[0,1,1,0,0,100],[1,1,1,1,0,101]]'").run();
  assert.equal(db.prepare('SELECT max_hr FROM activity_tracks').get().max_hr, 101);
});

test('zones from the stored histogram match zones from the raw points', () => {
  const db = setup();
  add(db, points);
  const hist = JSON.parse(db.prepare('SELECT hr_hist FROM activity_tracks').get().hr_hist);
  assert.deepEqual(zonesFromHist(hist, 190).map(Math.round), zoneSeconds(points, 190).map(Math.round));
});

test('older tracks without figures are filled in a few at a time', () => {
  const db = setup();
  add(db, points);
  db.prepare('UPDATE activity_tracks SET hr_hist = NULL, max_hr = NULL, thin = NULL').run();
  assert.equal(fillTrackStats(db), 1);
  assert.equal(fillTrackStats(db), 0);
  assert.equal(db.prepare('SELECT max_hr FROM activity_tracks').get().max_hr, 189);
});
