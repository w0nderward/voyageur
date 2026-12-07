import test from 'node:test';
import assert from 'node:assert/strict';
import { rangeReview, parseRange } from '../server/range.js';

const act = (date, sport, mins, km, climb = 0, kind = '') => ({ id: Math.floor(Math.random() * 1e6), local_date: date, sport, kind, name: null, duration_s: mins * 60, distance_m: km * 1000, elevation_m: climb });
const all = [
  act('2026-10-30', 'run', 30, 5), act('2026-10-31', 'run', 30, 5),
  act('2026-11-02', 'run', 40, 8, 50, 'trail'), act('2026-11-03', 'ride', 90, 30, 200), act('2026-11-04', 'run', 35, 6, 0, 'road'),
  act('2026-11-20', 'hike', 180, 12, 600), act('2026-11-29', 'run', 60, 10),
];

test('a stretch of days has totals, bars, sports and the stretch before it', () => {
  const r = rangeReview(all, '2026-11-01', '2026-11-30', '2026-12-06');
  assert.equal(r.days, 30);
  assert.equal(r.unit, 'day');
  assert.equal(r.buckets.length, 30);
  assert.equal(r.totals.sessions, 5);
  assert.equal(r.totals.active_days, 5);
  assert.equal(r.prev.from, '2026-10-02');
  assert.equal(r.prev.sessions, 2, 'the 30 days before only hold two runs');
  assert.deepEqual(r.sports.map((s) => s.sport).sort(), ['hike', 'ride', 'run']);
  assert.deepEqual(Object.keys(r.sports.find((s) => s.sport === 'run').kinds).sort(), ['road', 'trail']);
  assert.equal(r.streak, 3);
  assert.equal(r.highlights.climb.climb ?? r.highlights.climb.elevation_m, 600);
  assert.equal(r.complete, true);
});

test('longer stretches are grouped by week or month', () => {
  assert.equal(rangeReview(all, '2026-09-01', '2026-11-30', '2026-12-06').unit, 'week');
  const r = rangeReview(all, '2025-01-01', '2026-11-30', '2026-12-06');
  assert.equal(r.unit, 'month');
  assert.equal(r.buckets.reduce((n, b) => n + b.sessions, 0), 7);
  assert.equal(r.prev, null, 'nothing before the first activity to compare with');
});

test('an empty stretch has no data', () => {
  assert.equal(rangeReview(all, '2026-09-01', '2026-09-10', '2026-12-06').hasData, false);
});

test('ranges are checked and trimmed', () => {
  assert.ok(parseRange('nope', '2026-12-01', '2026-12-06', null).error);
  assert.ok(parseRange('2026-12-05', '2026-12-01', '2026-12-06', null).error);
  assert.ok(parseRange('2026-02-30', '2026-03-01', '2026-12-06', null).error);
  assert.equal(parseRange('2026-12-01', '2027-01-01', '2026-12-06', null).to, '2026-12-06');
  const r = parseRange('1990-01-01', '2026-12-06', '2026-12-06', '2026-10-30');
  assert.deepEqual([r.from, r.trimmed], ['2026-10-30', true]);
});
