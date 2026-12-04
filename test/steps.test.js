import test from 'node:test';
import assert from 'node:assert/strict';
import { stepStreak } from '../server/progress.js';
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
