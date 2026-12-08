import test from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicates } from '../server/duplicates.js';

const run = (id, start, extra = {}) => ({ id, local_date: '2026-12-05', sport: 'run', start_utc: start, end_utc: start + 1800, distance_m: 5000, ...extra });

test('near-misses are offered as possible duplicates, clear differences are not', () => {
  const base = 1_800_000_000;
  const rows = [
    run(1, base), run(2, base + 20 * 60), // twenty minutes apart, same distance
    run(3, base + 6 * 3600), // later that day: a different run
    run(4, base + 3 * 60, { distance_m: 9000 }), // overlaps but a very different distance
    run(5, base, { sport: 'ride' }), // another sport
    run(6, base + 100, { local_date: '2026-12-06' }), // another day
    run(7, base + 70 * 60), // an hour later and not overlapping: a second run, not a copy
  ];
  const pairs = findDuplicates(rows).map(([a, b]) => [a.id, b.id]);
  assert.deepEqual(pairs, [[1, 2]]);
  assert.deepEqual(findDuplicates(rows, new Set(['2:1'])), [], 'a dismissed pair stays dismissed in either order');
  const many = Array.from({ length: 30 }, (_, i) => run(100 + i * 2, base + i * 86400, { local_date: `2027-01-${String(i + 1).padStart(2, '0')}` })).flatMap((r) => [r, { ...r, id: r.id + 1, start_utc: r.start_utc + 60, end_utc: r.end_utc + 60 }]);
  assert.equal(findDuplicates(many).length, 30, 'every pair is counted, not just the first ten');
});
