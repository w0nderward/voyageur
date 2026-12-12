import test from 'node:test';
import assert from 'node:assert/strict';
import { stepStreak, weekStreak, parseTimeOff } from '../server/streaks.js';
import { reviewOpen, reviewAllowed } from '../server/index.js';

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

test('a year in review is open from December 15 to the end of that year', () => {
  assert.equal(reviewOpen(2026, '2026-12-01'), false);
  assert.equal(reviewOpen(2026, '2026-12-14'), false);
  assert.equal(reviewOpen(2026, '2026-12-15'), true);
  assert.equal(reviewOpen(2026, '2026-12-31'), true);
  assert.equal(reviewOpen(2026, '2026-11-30'), false);
  assert.equal(reviewOpen(2026, '2027-01-01'), false);
  assert.equal(reviewOpen(2025, '2026-12-04'), false);
});

test('a finished year can be replayed any time, the current one only from December 15', () => {
  assert.equal(reviewAllowed(2025, '2026-03-04'), true);
  assert.equal(reviewAllowed(2025, '2026-12-04'), true);
  assert.equal(reviewAllowed(2026, '2026-12-04'), false);
  assert.equal(reviewAllowed(2026, '2026-12-20'), true);
  assert.equal(reviewAllowed(2027, '2026-12-20'), false);
});

test('time off protects a streak without adding to it', () => {
  const off = [{ from: '2026-12-08', to: '2026-12-09', kind: 'illness' }];
  const s = stepStreak(days({ '06': 9000, '07': 9000, '08': 100, 10: 9000 }), 8000, '2026-12-10', off);
  assert.deepEqual([s.current, s.best, s.days.at(-2).off], [3, 3, 'illness']);
  assert.throws(() => parseTimeOff([{ from: '2026-12-09', to: '2026-12-01', kind: 'rest' }]));
});

test('weekly streak follows Strava: any activity of a minute or more in a Monday to Sunday week', () => {
  const on = (...d) => d.map((local_date) => ({ local_date, duration_s: 1800 }));
  // One run in each of three weeks keeps it going, whatever the weekly goal is.
  const list = on('2026-11-09', '2026-11-18', '2026-11-29', '2026-12-01');
  assert.deepEqual([weekStreak(list, 5, '2026-12-04').current, weekStreak(list, null, '2026-12-04').current], [4, 4]);
  // The week in progress with nothing yet does not break it.
  assert.equal(weekStreak(list, 2, '2026-12-09').current, 4);
  // A whole empty week does, and the best run is kept.
  const gap = weekStreak(list, 1, '2026-12-16');
  assert.deepEqual([gap.current, gap.best], [0, 4]);
  // Under a minute does not count.
  assert.equal(weekStreak([{ local_date: '2026-12-01', duration_s: 30 }], 1, '2026-12-04').current, 0);
  const off = [{ from: '2026-11-09', to: '2026-11-15', kind: 'injury' }];
  assert.equal(weekStreak(on('2026-11-02', '2026-11-18'), 1, '2026-11-19', off).current, 2, 'a week off is excused, it neither breaks nor adds');
});
