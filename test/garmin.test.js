import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effortHints } from '../server/garmin.js';

test('effort hints list only fields that look like an effort rating', () => {
  const h = effortHints({ activityId: 1, directWorkoutRpe: 70, directWorkoutFeel: 100, distance: 5000, nested: { rpe: 1 }, summary: 'x' });
  assert.equal(h.fields, 6);
  assert.deepEqual(h.hits, ['directWorkoutRpe=70', 'directWorkoutFeel=100']);
  assert.equal(effortHints(null), null);
});

test('Garmin effort ratings become 1 to 10, or nothing', async () => {
  const { effortOf, mapActivity } = await import('../server/garmin.js');
  assert.equal(effortOf({ directWorkoutRpe: 70 }), 7);
  assert.equal(effortOf({ directWorkoutRpe: 100 }), 10);
  assert.equal(effortOf({ directWorkoutRpe: 6 }), 6);
  assert.equal(effortOf({ directWorkoutRpe: 0 }), null);
  assert.equal(effortOf({}), null);
  assert.equal(mapActivity({ activityId: 1, startTimeGMT: '2026-12-08 12:00:00', directWorkoutRpe: 50 }).rec.effort, 5);
});
