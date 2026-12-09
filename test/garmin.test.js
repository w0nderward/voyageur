import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effortHints } from '../server/garmin.js';

test('effort hints list only fields that look like an effort rating', () => {
  const h = effortHints({ activityId: 1, directWorkoutRpe: 70, directWorkoutFeel: 100, distance: 5000, nested: { rpe: 1 }, summary: 'x' });
  assert.equal(h.fields, 6);
  assert.deepEqual(h.hits, ['directWorkoutRpe=70', 'directWorkoutFeel=100']);
  assert.equal(effortHints(null), null);
});
