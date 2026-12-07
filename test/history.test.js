import test from 'node:test';
import assert from 'node:assert/strict';
import { metricHistory } from '../server/history.js';

test('history shows each source and the one that was used', () => {
  const rows = [
    { date: '2026-12-05', source: 'apple', value: 9000, updated_at: 1 },
    { date: '2026-12-06', source: 'apple', value: 21000, updated_at: 1 },
    { date: '2026-12-06', source: 'garmin', value: 10500, updated_at: 1 },
  ];
  const h = metricHistory(rows, ['garmin', 'apple']);
  assert.deepEqual(h.map((d) => d.date), ['2026-12-06', '2026-12-05']);
  assert.equal(h[0].used, 'garmin');
  assert.equal(h[0].value, 10500);
  assert.equal(h[0].differs, true);
  assert.equal(h[1].used, 'apple');
  assert.equal(h[1].differs, false);
});
