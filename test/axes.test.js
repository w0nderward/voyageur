import { test } from 'node:test';
import assert from 'node:assert/strict';
import { axisRange, perDay } from '../public/axes.js';

test('chart axes have round ends and do not go below zero for counts', () => {
  assert.deepEqual(axisRange([7098, 9935, 12772]), [5000, 15000]);
  assert.deepEqual(axisRange([0, 0, 0]), [0, 1]);
  assert.deepEqual(axisRange([0, 3]), [0, 4]);
  assert.deepEqual(axisRange([0, 12772]), [0, 20000]);
  assert.deepEqual(axisRange([0.5, 0.5]), [0, 0.5]);
  assert.deepEqual(axisRange([72, 72]), [71, 73]);
  const [lo] = axisRange([-3, 4]);
  assert.ok(lo <= -3, 'values below zero still fit');
  for (const vs of [[1, 2], [0, 1], [3.3, 3.31], [100, 180], [0.01, 0.02]]) {
    const [a, b] = axisRange(vs);
    assert.ok(a <= Math.min(...vs) && b >= Math.max(...vs) && a >= 0, String(vs));
  }
});

test('readings on one date become one point', () => {
  assert.deepEqual(perDay([['2026-01-01', 120], ['2026-01-01', 130]]), [['2026-01-01', 125]]);
  assert.deepEqual(perDay([['2026-01-01', 1], ['2026-01-02', 2], ['2026-01-02', 4]]), [['2026-01-01', 1], ['2026-01-02', 3]]);
});
