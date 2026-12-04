import test from 'node:test';
import assert from 'node:assert/strict';
import { readiness, fitnessSeries, weightTrend, onThisDay, zoneSeconds, maxHeartRate } from '../server/insights.js';
import { dayNum, iso } from '../server/streaks.js';

const T = '2026-12-04';
const back = (n) => iso(dayNum(T) - n);
const history = (metric, f, n = 40) => Object.fromEntries(Array.from({ length: n }, (_, i) => [back(i), { [metric]: { value: f(i) } }]));

test('readiness compares last night with the month before', () => {
  const good = readiness([], history('sleep_s', (i) => (i ? 25200 : 30600)), T);
  assert.deepEqual([good.score, good.level], [85, 'good']);
  assert.equal(readiness([], history('resting_hr', (i) => (i ? 50 : 60)), T).level, 'fair');
  assert.equal(readiness([], {}, T), null);
  const stale = history('sleep_s', () => 27000);
  delete stale[T];
  assert.deepEqual(readiness([], stale, T), { pending: true, reason: 'today', lastDate: back(1) });
  assert.equal(readiness([], history('sleep_s', () => 27000, 3), T).reason, 'history');
});

test('fitness rises slower than fatigue', () => {
  const s = fitnessSeries(Array.from({ length: 30 }, (_, i) => ({ local_date: back(i), duration_s: 3600 })), T);
  assert.ok(s.at(-1).fatigue > s.at(-1).fitness && s.at(-1).fitness > 20);
});

test('weight trend gives a date only when heading toward the goal', () => {
  const d = history('weight_kg', (i) => 80 + i * 0.05);
  const w = weightTrend(d, 78, T);
  assert.ok(Math.abs(w.perWeek + 0.35) < 0.01 && w.eta > T, JSON.stringify(w.eta));
  assert.equal(weightTrend(d, 90, T).eta, null);
});

test('on this day and heart rate zones', () => {
  assert.deepEqual(onThisDay([{ id: 1, local_date: '2025-12-04', sport: 'run' }, { id: 2, local_date: T }], {}, T).map((y) => y.year), [2025]);
  const points = [[0, 0, 0, 0, 0, 100], [30, 0, 0, 0, 0, 100], [60, 0, 0, 0, 0, 190], [500, 0, 0, 0, 0, 190]];
  assert.deepEqual(zoneSeconds(points, 200), [30, 0, 0, 0, 30]);
  assert.deepEqual(maxHeartRate(undefined, [points]), { value: 190, estimated: true });
});
