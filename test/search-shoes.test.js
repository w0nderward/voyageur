import test from 'node:test';
import assert from 'node:assert/strict';
import { searchActivities } from '../server/search.js';
import { parseShoes, shoeMileage } from '../server/shoes.js';

const acts = [
  { id: 1, name: 'Morning Run', sport: 'run', sport_raw: 'running', local_date: '2026-10-03', distance_m: 5000 },
  { id: 2, name: 'Lake ride', sport: 'ride', sport_raw: 'cycling', local_date: '2026-11-08', distance_m: 30000 },
  { id: 3, name: 'Tempo by the lake', sport: 'run', sport_raw: 'running', local_date: '2026-11-20', distance_m: 8000 },
  { id: 4, name: null, sport: 'run', sport_raw: 'running', local_date: '2026-12-02', distance_m: 10000 },
];

test('search matches every word, newest first', () => {
  assert.deepEqual(searchActivities(acts, 'lake').map((a) => a.id), [3, 2]);
  assert.deepEqual(searchActivities(acts, 'lake run').map((a) => a.id), [3]);
  assert.deepEqual(searchActivities(acts, 'november').map((a) => a.id), [3, 2]);
  assert.deepEqual(searchActivities(acts, 'nov run').map((a) => a.id), [3]);
  assert.deepEqual(searchActivities(acts, '2026-12').map((a) => a.id), [4]);
  assert.deepEqual(searchActivities(acts, 'RUN').map((a) => a.id), [4, 3, 1], 'sport name works when there is no title');
  assert.deepEqual(searchActivities(acts, '   '), []);
  assert.deepEqual(searchActivities(acts, 'nothing here'), []);
});

test('a month word also finds names, and filters run before the limit', () => {
  const list = [{ id: 6, name: 'Easy', sport: 'run', local_date: '2026-03-04', distance_m: 5000 }, ...acts, { id: 5, name: 'Chicago Marathon', sport: 'run', sport_raw: 'running', local_date: '2026-10-11', distance_m: 42195 }];
  assert.deepEqual(searchActivities(list, 'mar').map((a) => a.id), [5, 6], 'the Marathon in October and the run in March');
  assert.deepEqual(searchActivities(list, 'march').map((a) => a.id), [6]);
  const many = Array.from({ length: 150 }, (_, i) => ({ id: i, name: i < 5 ? 'Lake ride' : 'Lake run', sport: i < 5 ? 'ride' : 'run', local_date: '2026-06-01' }));
  assert.equal(searchActivities(many, 'lake', { filter: (a) => a.sport === 'ride' }).length, 5, 'rides older than the newest 100 matches are still found');
});

test('shoes are validated', () => {
  const ok = parseShoes([{ name: ' Pegasus ', sport: 'run', from: '2026-10-01', limit_m: 800000 }]);
  assert.equal(ok[0].name, 'Pegasus');
  assert.match(ok[0].id, /^[0-9a-f]{8}$/);
  assert.throws(() => parseShoes([{ name: '', sport: 'run', from: '2026-10-01' }]));
  assert.throws(() => parseShoes([{ name: 'x', sport: 'jetpack', from: '2026-10-01' }]));
  assert.throws(() => parseShoes([{ name: 'x', sport: 'run', from: 'soon' }]));
  assert.throws(() => parseShoes([{ name: 'x', sport: 'run', from: '2026-10-05', to: '2026-10-01' }]));
  assert.throws(() => parseShoes([{ name: 'x', sport: 'run', from: '2026-10-01', limit_m: 5 }]));
  assert.throws(() => parseShoes('no'));
});

test('each session goes to the newest pair that is still in use', () => {
  const shoes = parseShoes([
    { id: 'aaaaaaaa', name: 'Old', sport: 'run', from: '2026-01-01', to: '2026-11-01' },
    { id: 'bbbbbbbb', name: 'New', sport: 'run', from: '2026-11-01' },
    { id: 'cccccccc', name: 'Bike shoes', sport: 'ride', from: '2026-01-01' },
  ]);
  const m = Object.fromEntries(shoeMileage(shoes, acts).map((s) => [s.id, s]));
  assert.equal(m.aaaaaaaa.used_m, 5000);
  assert.equal(m.bbbbbbbb.used_m, 18000, 'the two later runs, on the day it started and after');
  assert.equal(m.bbbbbbbb.sessions, 2);
  assert.equal(m.bbbbbbbb.last, '2026-12-02');
  assert.equal(m.cccccccc.used_m, 30000);
});

test('a trail run goes to the trail shoes even when a road pair is newer', () => {
  const shoes = parseShoes([
    { id: 'aaaaaaaa', name: 'Trail', type: 'run:trail', from: '2026-01-01' },
    { id: 'bbbbbbbb', name: 'Road', type: 'run', from: '2026-06-01' },
  ]);
  const runs = [
    { id: 1, sport: 'run', kind: 'trail', local_date: '2026-10-01', distance_m: 12000 },
    { id: 2, sport: 'run', kind: null, local_date: '2026-10-02', distance_m: 5000 },
  ];
  const m = Object.fromEntries(shoeMileage(shoes, runs).map((s) => [s.id, s.used_m]));
  assert.deepEqual(m, { aaaaaaaa: 12000, bbbbbbbb: 5000 });
});
