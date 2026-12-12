// The Activity list's weeks and rows, and picking a line on the year map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { weekStartOf, weekLabel, groupByWeek, weekSummary, rowWhen, rowTime, monthKey, stepMonth, landMonth, monthLabel } from '../public/activity-list.js';
import { busiestStart } from '../public/activity-map.js';
import { fit, nearestLine } from '../public/map.js';
import { fmtDuration } from '../public/format.js';

test('weeks start on Monday, or on Sunday when that is the setting', () => {
  assert.equal(weekStartOf('2026-12-12'), '2026-12-07', 'Saturday is in the week from Monday');
  assert.equal(weekStartOf('2026-12-07'), '2026-12-07');
  assert.equal(weekStartOf('2026-12-06'), '2026-11-30', 'Sunday ends a Monday week');
  assert.equal(weekStartOf('2026-12-12', 0), '2026-12-06');
  assert.equal(weekStartOf('2026-12-06', 0), '2026-12-06');
  assert.equal(weekStartOf('2027-01-01'), '2026-12-28', 'across the new year');
});

test('week headings say this week, and name both months or the year when they differ', () => {
  const today = '2026-12-12';
  assert.equal(weekLabel('2026-12-06', today, 0, 'en-US'), 'This week · Dec 6 – 12');
  assert.equal(weekLabel('2026-11-29', today, 0, 'en-US'), 'Nov 29 – Dec 5');
  assert.equal(weekLabel('2026-11-22', today, 0, 'en-US'), 'Nov 22 – 28');
  assert.equal(weekLabel('2026-12-07', today, 1, 'en-US'), 'This week · Dec 7 – 13');
  assert.equal(weekLabel('2025-12-29', today, 1, 'en-US'), 'Dec 29 – Jan 4, 2025');
});

test('workouts are grouped by week in order, with a summary line for each', () => {
  const items = [
    { id: 4, local_date: '2026-12-11', distance_m: 6598, duration_s: 2172 },
    { id: 3, local_date: '2026-12-09', distance_m: null, duration_s: 2885 },
    { id: 2, local_date: '2026-12-06', distance_m: 8047, duration_s: 2850 },
    { id: 1, local_date: '2026-11-30', distance_m: 1000, duration_s: 600 },
  ];
  const weeks = groupByWeek(items, 1);
  assert.deepEqual(weeks.map((w) => [w.start, w.items.map((a) => a.id)]), [['2026-12-07', [4, 3]], ['2026-11-30', [2, 1]]]);
  assert.deepEqual(groupByWeek(items, 0).map((w) => w.items.map((a) => a.id)), [[4, 3, 2], [1]]);
  const mi = (m, d) => `${(m / 1609.344).toFixed(d)} mi`;
  assert.equal(weekSummary(groupByWeek(items, 0)[0].items, mi, fmtDuration), '3 workouts · 9.1 mi · 2h 12m');
  assert.equal(weekSummary([items[1]], mi, fmtDuration), '1 workout · 48 min', 'no distance in a week without any');
});

test('rows show the day and start time, and the time as a clock', () => {
  assert.equal(rowWhen('2026-12-11', '06:42:10', 'en-US'), 'Fri · 6:42 AM');
  assert.equal(rowWhen('2026-12-09', '17:30', 'en-US'), 'Wed · 5:30 PM');
  assert.equal(rowWhen('2026-12-09', null, 'en-US'), 'Wed');
  assert.equal(rowTime(2172), '36:12');
  assert.equal(rowTime(5920), '1:38:40');
  assert.equal(rowTime(0), '—');
});

test('the year map opens where most routes start, and a tap picks the nearest line', () => {
  const home = [[41.90, -87.62], [41.91, -87.61]];
  const trip = [[48.85, 2.35], [48.86, 2.36]];
  assert.deepEqual(busiestStart([trip, home, [[41.92, -87.63], [41.93, -87.6]]]), home[0]);
  assert.equal(busiestStart([]), null);
  const lines = [[[0, 41.90, -87.70], [0, 41.95, -87.70]], [[0, 41.90, -87.60], [0, 41.95, -87.60]]];
  const view = fit(lines.flat(), 400, 300);
  const world = 256 * 2 ** view.z;
  const px = (lat, lon) => { const p = fit([[0, lat, lon]], 400, 300).xy[0]; return [p[0] * world - (view.cx * world - 200), p[1] * world - (view.cy * world - 150)]; };
  const [x1, y1] = px(41.925, -87.70);
  const [x2, y2] = px(41.925, -87.60);
  assert.equal(nearestLine(lines, view, 400, 300, x1 + 3, y1), 0);
  assert.equal(nearestLine(lines, view, 400, 300, x2 - 3, y2), 1);
  assert.equal(nearestLine(lines, view, 400, 300, (x1 + x2) / 2, y1), -1, 'nothing close enough');
});

test('a route drawing fits its box and keeps north up', async () => {
  const { sketchPath } = await import('../public/activity-list.js');
  assert.equal(sketchPath([]), null);
  assert.equal(sketchPath([[[44.6, -92.7]]]), null, 'one point is not a route');
  const d = sketchPath([[[44.60, -92.70], [44.61, -92.70]], [[44.61, -92.69], [44.60, -92.69]]]);
  const nums = d.match(/-?\d+(\.\d+)?/g).map(Number);
  assert.ok(nums.every((n) => n >= 0 && n <= 56), 'inside the 56 by 48 box');
  assert.equal((d.match(/M/g) || []).length, 2, 'each line starts a new stroke');
  const [, y1, , y2] = nums;
  assert.ok(y2 < y1, 'going north draws upward');
});

test('month pages skip empty months and land on one with workouts', () => {
  const months = { '2026-03': 4, '2026-07': 2, '2026-11': 9, '2026-12': 3 };
  assert.equal(monthKey(2026, 3), '2026-03');
  assert.equal(stepMonth(months, '2026-11', -1), '2026-07');
  assert.equal(stepMonth(months, '2026-07', 1), '2026-11');
  assert.equal(stepMonth(months, '2026-03', -1), null, 'nothing earlier in the year');
  assert.equal(stepMonth(months, '2026-11', 1, '2026-11'), null, 'nothing after this month');
  assert.equal(landMonth(months, '2026-12'), '2026-12');
  assert.equal(landMonth(months, '2026-10'), '2026-07', 'an empty month goes to the one before');
  assert.equal(landMonth(months, '2026-01', 1), '2026-03', 'or after, coming from the year before');
  assert.equal(landMonth(months, '2026-01'), '2026-03', 'and the other way when nothing is before it');
  assert.equal(landMonth({}, '2026-12'), '2026-12', 'a year with nothing stays put');
  assert.equal(monthLabel('2026-12', false, 'en-US'), 'December 2026');
  assert.equal(monthLabel('2027-01', true, 'en-US'), 'Jan');
});
