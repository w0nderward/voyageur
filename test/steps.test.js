import test from 'node:test';
import assert from 'node:assert/strict';
import { stepStreak, weekStreak, parseTimeOff } from '../server/streaks.js';
import { reviewOpen } from '../server/index.js';

const days = (o) => Object.fromEntries(Object.entries(o).map(([d, v]) => [`2026-12-${d}`, { steps: { value: v } }]));
const at = (o, today = '2026-12-10') => stepStreak(days(o), 8000, today);

test('step streak counts back from today or yesterday', () => {
  assert.equal(at({ '08': 9000, '09': 8000, 10: 12000 }).current, 3);
  assert.equal(at({ '08': 9000, '09': 8000, 10: 200 }).current, 2, 'an unfinished today does not break it');
  assert.equal(at({ '08': 9000, '09': 100, 10: 200 }).current, 0);
  assert.equal(at({ '07': 9000, '09': 9000 }).current, 1, 'a missing day breaks it');
});

test('a day that has not synced yet is waited for, and the best streak is kept', () => {
  const w = at({ '07': 9000, '08': 9000 });
  assert.deepEqual([w.current, w.waiting], [2, true]);
  assert.equal(at({ '07': 9000 }).current, 0);
  const b = at({ '01': 9000, '02': 9000, '03': 9000, '05': 9000 });
  assert.deepEqual([b.best, b.bestEnd, b.days.length], [3, '2026-12-03', 14]);
  assert.equal(stepStreak({}, undefined, '2026-12-10'), null);
});

test('a year in review is open only in December of that year', () => {
  assert.equal(reviewOpen(2026, '2026-12-01'), true);
  assert.equal(reviewOpen(2026, '2026-12-31'), true);
  assert.equal(reviewOpen(2026, '2026-11-30'), false);
  assert.equal(reviewOpen(2026, '2027-01-01'), false);
  assert.equal(reviewOpen(2025, '2026-12-04'), false);
});

test('time off protects a streak without adding to it', () => {
  const off = [{ from: '2026-12-08', to: '2026-12-09', kind: 'illness' }];
  const s = stepStreak(days({ '06': 9000, '07': 9000, '08': 100, 10: 9000 }), 8000, '2026-12-10', off);
  assert.deepEqual([s.current, s.best, s.days.at(-2).off], [3, 3, 'illness']);
  assert.throws(() => parseTimeOff([{ from: '2026-12-09', to: '2026-12-01', kind: 'rest' }]));
});

test('weekly streak counts weeks that met the goal and excuses weeks off', () => {
  const on = (...d) => d.map((local_date) => ({ local_date }));
  const list = on('2026-11-09', '2026-11-10', '2026-11-23', '2026-11-29', '2026-11-30', '2026-12-01');
  assert.equal(weekStreak(list, 2, '2026-12-04').current, 2);
  const off = [{ from: '2026-11-16', to: '2026-11-22', kind: 'injury' }];
  assert.deepEqual([weekStreak(list, 2, '2026-12-04', off).current, weekStreak(list, 2, '2026-12-08', off).current], [3, 3]);
});
