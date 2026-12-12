import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalTitle, targetUnit, targetScale, shownTarget, weeklyLine, loadWords, zoneReading, predictionSource, runName, yearBests, achievementSummary, runCount } from '../public/progress-text.js';

const SPORTS = { run: 'Running', ride: 'Cycling' };

test('goals are named by sport and measure', () => {
  assert.equal(goalTitle({ sport: 'run', metric: 'distance' }, SPORTS), 'Running distance');
  assert.equal(goalTitle({ sport: 'ride', metric: 'time' }, SPORTS), 'Cycling time');
  assert.equal(goalTitle({ sport: '', metric: 'sessions' }, SPORTS), 'Workouts');
  assert.equal(goalTitle({ sport: 'kayak', metric: 'sessions' }, SPORTS), 'kayak workouts');
});

test('a goal target is typed in miles, kilometres, hours or workouts', () => {
  assert.deepEqual([targetUnit('distance', true), targetUnit('distance', false), targetUnit('time', true), targetUnit('sessions', false)], ['mi', 'km', 'hours', 'workouts']);
  assert.equal(targetScale('distance', true), 1609.344);
  assert.equal(shownTarget({ metric: 'distance', target: 80 * 1609.344 }, true), '80');
  assert.equal(shownTarget({ metric: 'time', target: 5400 }, true), '1.5');
});

test('the weekly workouts goal shows this week and the streak', () => {
  assert.equal(weeklyLine({ goal: 4, thisWeek: 3, current: 6 }), '3 of 4 workouts this week · 6-week streak');
  assert.equal(weeklyLine({ goal: 4, thisWeek: 0, current: 0 }), '0 of 4 workouts this week');
  assert.equal(weeklyLine({ goal: 1, thisWeek: 1, current: 2 }), '1 workout this week, goal of 1 met · 2-week streak');
  assert.equal(weeklyLine({ goal: 1, thisWeek: 13, current: 351 }), '13 workouts this week, goal of 1 met · 351-week streak', 'not "13 of 1"');
});

test('training load says how this week compares in a word and a sentence', () => {
  const steady = loadWords({ state: 'steady', recent_s: 3.8 * 3600, usual_s: 4.1 * 3600 });
  assert.deepEqual([steady.word, steady.tone, steady.note], ['Steady', 'ok', null]);
  assert.equal(steady.sentence, '3.8 h in the last 7 days. Your recent average is 4.1 h a week.');
  assert.equal(loadWords({ state: 'spike', recent_s: 36000, usual_s: 18000 }).word, 'Big jump');
  assert.equal(loadWords({ state: 'unknown', recent_s: 3600, usual_s: 0 }).sentence, '1.0 h in the last 7 days.');
});

test('the zones reading counts zones 1 to 3 over the weeks shown', () => {
  const week = (zones) => ({ zones, total_s: zones.reduce((a, b) => a + b, 0) });
  assert.equal(zoneReading([week([12, 48, 20, 14, 6]), week([0, 0, 0, 0, 0])]).text, '80% in zones 1 to 3. A good easy base.');
  assert.match(zoneReading([week([10, 10, 10, 40, 30])]).text, /^30% in zones 1 to 3\. Most of your time is hard/);
  assert.equal(zoneReading([week([0, 0, 0, 0, 0])]), null);
});

test('the race predictor names its run only when every time came from it', () => {
  const p = (id) => ({ from: { id, date: '2026-11-26', name: 'Turkey Trot 5K' } });
  assert.equal(predictionSource([p(1), p(1)]).name, 'Turkey Trot 5K');
  assert.equal(predictionSource([p(1), p(2)]), null);
  assert.equal(predictionSource([]), null);
  assert.equal(runName({ name: 'Turkey Trot 5K' }, '3.1 mi'), 'Turkey Trot 5K');
  assert.equal(runName({ name: 'Morning Run' }, '8.5 mi'), '8.5 mi run', 'a watch default says nothing');
  assert.equal(runName({ name: null }, '10.0 km'), '10.0 km run');
});

test('best per year runs newest first and marks the all-time best', () => {
  const race = { fastest: { time_s: 1314 }, byYear: [{ year: 2024, time_s: 1390 }, { year: 2025, time_s: 1314 }, { year: 2026, time_s: 1351 }] };
  assert.deepEqual(yearBests(race).map((y) => [y.year, y.best]), [[2026, false], [2025, true], [2024, false]]);
  assert.deepEqual(yearBests({ fastest: { time_s: 1 }, byYear: [{ year: 2024, time_s: 1 }] }), [], 'one year needs no breakdown');
});

test('achievements count what is earned and name the latest', () => {
  const s = achievementSummary([{ title: 'First session', date: '2024-01-02' }, { title: '1,000 miles', date: '2026-11-30' }, { title: '2,500 miles', date: null, progress: 0.5 }]);
  assert.deepEqual([s.count, s.latest.title], [2, '1,000 miles']);
  assert.deepEqual(achievementSummary([]), { count: 0, latest: null });
  assert.deepEqual([runCount(1), runCount(38)], ['1 run', '38 runs']);
});
