import test from 'node:test';
import assert from 'node:assert/strict';
import { monthReview, validMonth } from '../server/month.js';

const act = (date, sport, mins, km, climb = 0) => ({ id: Math.floor(Math.random() * 1e6), local_date: date, sport, name: null, duration_s: mins * 60, distance_m: km * 1000, elevation_m: climb });
const all = [
  act('2026-10-30', 'run', 30, 5), act('2026-10-31', 'run', 30, 5),
  act('2026-11-02', 'run', 40, 8, 50), act('2026-11-03', 'ride', 90, 30, 200), act('2026-11-04', 'run', 35, 6),
  act('2026-11-20', 'hike', 180, 12, 600), act('2026-11-29', 'run', 60, 10),
];

test('a finished month with totals, weeks, sports and the month before', () => {
  const m = monthReview(all, '2026-11', '2026-12-06');
  assert.equal(m.complete, true);
  assert.deepEqual([m.totals.sessions, m.totals.active_days, m.totals.distance_m], [5, 5, 66000]);
  assert.equal(m.prev.sessions, 2);
  assert.equal(m.prev.sameSpan, false);
  assert.equal(m.byDay.length, 30);
  assert.equal(m.byDay[1].sessions, 1, 'the 2nd');
  assert.equal(m.weeks.reduce((t, w) => t + w.sessions, 0), 5);
  assert.equal(m.weeks[0].start, '2026-11-01', 'the first week is the partial one that starts on the 1st');
  assert.equal(m.weeks[1].start, '2026-11-02');
  assert.equal(m.sports[0].sport, 'hike', 'most time first');
  assert.equal(m.streak, 3);
  assert.equal(m.highlights.farthest.distance_m, 30000);
  assert.equal(m.highlights.longest.sport, 'hike');
  assert.equal(m.highlights.climb.elevation_m, 600);
});

test('a month in progress is compared over the same number of days', () => {
  const m = monthReview([...all, act('2026-12-02', 'run', 30, 5), act('2026-12-05', 'run', 30, 5)], '2026-12', '2026-12-06');
  assert.equal(m.complete, false);
  assert.equal(m.elapsed, 6);
  assert.equal(m.totals.sessions, 2);
  assert.equal(m.prev.sameSpan, true);
  assert.equal(m.prev.sessions, 3, 'Nov 1 to 6 only');
});

test('an empty month and the month check', () => {
  assert.equal(monthReview(all, '2026-09', '2026-12-06').hasData, false);
  assert.equal(validMonth('2026-12', '2026-12-06'), true);
  assert.equal(validMonth('2027-01', '2026-12-06'), false);
  assert.equal(validMonth('2026-13', '2026-12-06'), false);
  assert.equal(validMonth('nope', '2026-12-06'), false);
});

test('each sport in a month carries its own climbing, for the activity type dropdown', () => {
  const acts = [
    { id: 1, local_date: '2026-11-03', start_utc: 1, sport: 'run', distance_m: 5000, duration_s: 1500, elevation_m: 40 },
    { id: 2, local_date: '2026-11-04', start_utc: 2, sport: 'ride', distance_m: 20000, duration_s: 3600, elevation_m: 200 },
  ];
  const m = monthReview(acts, '2026-11', '2026-11-30');
  assert.deepEqual(m.sports.map((s) => [s.sport, s.elevation_m]).sort(), [['ride', 200], ['run', 40]]);
});
