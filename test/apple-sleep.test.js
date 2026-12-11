import test from 'node:test';
import assert from 'node:assert/strict';
import { createAggregator } from '../public/apple-health.js';

const asleep = (src, start, end, value = 'HKCategoryValueSleepAnalysisAsleepCore') => ({ type: 'HKCategoryTypeIdentifierSleepAnalysis', sourceName: src, startDate: start, endDate: end, value });

test('a night of sleep that crosses midnight counts whole on the day you wake up', () => {
  const agg = createAggregator();
  for (const r of [
    asleep('Watch', '2026-11-30 22:00:00 -0600', '2026-11-30 23:50:00 -0600'),
    asleep('Watch', '2026-12-01 00:20:00 -0600', '2026-12-01 06:00:00 -0600', 'HKCategoryValueSleepAnalysisAsleepDeep'),
    // An afternoon nap is a session of its own, on its own day.
    asleep('Watch', '2026-12-01 14:00:00 -0600', '2026-12-01 14:30:00 -0600'),
    // Another source is weighed against this one, not added to it.
    asleep('Phone', '2026-11-30 23:00:00 -0600', '2026-12-01 05:00:00 -0600', 'HKCategoryValueSleepAnalysisAsleepUnspecified'),
    // Up at 02:00 for three hours: two sleeps, filed by when each ended.
    asleep('Watch', '2026-12-02 22:00:00 -0600', '2026-12-02 23:30:00 -0600'),
    asleep('Watch', '2026-12-03 02:30:00 -0600', '2026-12-03 07:00:00 -0600'),
  ]) agg.onTag('Record', r, true);
  const sleep = Object.fromEntries(agg.result().daily.filter((d) => d.sleep_s).map((d) => [d.date, d.sleep_s / 3600]));
  assert.deepEqual(sleep, { '2026-12-01': 1 + 50 / 60 + 5 + 40 / 60 + 0.5, '2026-12-02': 1.5, '2026-12-03': 4.5 });
});
