import test from 'node:test';
import assert from 'node:assert/strict';
import { baseHours, workoutRecovery, readyClock, strainTarget } from '../server/recovery-time.js';

const base = 1_800_000_000; // seconds
const run = (minutes, date = '2026-12-05', extra = {}) => ({ id: 1, local_date: date, sport: 'run', start_utc: base, end_utc: base + minutes * 60, duration_s: minutes * 60, ...extra });
const ctx = (over = {}) => ({ daily: {}, journal: null, today: '2026-12-06', now: base + 3600 * 3, maxHr: null, goalH: 8, ...over });

test('a bigger workout needs longer, and the estimate levels off', () => {
  assert.equal(baseHours(0), 0);
  assert.ok(baseHours(30) < baseHours(60) && baseHours(60) < baseHours(240));
  assert.ok(baseHours(5000) <= 62);
  assert.equal(baseHours(60), 16);
});

test('sleep, a nap and rest shorten it, but never by more than a third', () => {
  const a = run(60);
  const plain = workoutRecovery(a, ctx());
  const rested = workoutRecovery(a, ctx({
    daily: { '2026-12-06': { sleep_s: { value: 8.5 * 3600 } } },
    journal: { '2026-12-05': { nap: true, sauna: true, stretching: true } },
  }));
  assert.equal(plain.hours, 16);
  assert.ok(rested.hours < plain.hours);
  assert.ok(rested.hours >= Math.round(16 * 0.65), 'rest takes off at most about a third');
  assert.deepEqual(rested.notes, ['sleep', 'a nap', 'rest']);
  const poor = workoutRecovery(a, ctx({ daily: { '2026-12-06': { sleep_s: { value: 4 * 3600 } } } }));
  assert.equal(poor.hours, plain.hours, 'a short night does not help');
});

test('being ill or very sore adds time, and a recovered workout says so', () => {
  const a = run(60);
  const ill = workoutRecovery(a, ctx({ journal: { '2026-12-05': { ill: true }, '2026-12-06': { soreness: 4 } } }));
  assert.ok(ill.hours > 16 && ill.hours <= 24);
  const later = workoutRecovery(a, ctx({ now: base + 40 * 3600, today: '2026-12-07' }));
  assert.equal(later.done, true);
  assert.equal(later.left, 0);
});

test('the ready clock is set by the hardest recent workout, with earlier ones adding a little', () => {
  const hard = run(150, '2026-12-05');
  const easy = run(30, '2026-12-05', { id: 2, start_utc: base - 3600, end_utc: base - 1800, duration_s: 1800 });
  const one = readyClock([hard], ctx());
  const two = readyClock([hard, easy], ctx());
  assert.ok(one.hours > 0);
  assert.ok(two.hours >= one.hours);
  assert.equal(readyClock([], ctx()).hours, 0);
  assert.equal(readyClock([], ctx()).recent, 0, 'no workouts lately, so nothing to have recovered from');
  assert.equal(two.recent, 2);
});

test('the ready time stays the same from one second to the next', () => {
  const hard = run(150, '2026-12-05');
  const easy = run(30, '2026-12-05', { id: 2, start_utc: base - 3600, end_utc: base - 1800, duration_s: 1800 });
  for (const list of [[hard, easy], []]) {
    const now = readyClock(list, ctx());
    const later = readyClock(list, ctx({ now: ctx().now + 1 }));
    assert.equal(later.readyAt, now.readyAt, 'the dashboard and its two halves must agree');
  }
});

test('the strain target follows Recovery', () => {
  assert.equal(strainTarget(null, 3), null);
  assert.deepEqual(strainTarget(90, 2), { low: 7, high: 10, label: 'Go for it', state: 'below', left: 5 });
  assert.equal(strainTarget(40, 4).state, 'in');
  assert.equal(strainTarget(20, 6).state, 'above');
  assert.equal(strainTarget(20, 6).label, 'Rest and recover');
});

import { ringsFor } from '../server/rings.js';
test('rings close when each goal is reached, and a rest-day strain goal is never below 2', () => {
  const acts = [{ local_date: '2026-12-08', duration_s: 40 * 60 }];
  const r = ringsFor({ activities: acts, daily: { '2026-12-08': { steps: { value: 6000 } } }, date: '2026-12-08', strain: 5, target: { low: 4.5 }, settings: { stepGoal: 8000 } });
  assert.deepEqual(r.rings.map((x) => [x.id, x.closed]), [['move', true], ['strain', true], ['steps', false]]);
  assert.equal(r.closed, 2); assert.equal(r.all, false);
  assert.equal(ringsFor({ activities: [], daily: {}, date: '2026-12-08', strain: 0, target: { low: 0 } }).rings[1].goal, 2);
  assert.equal(ringsFor({ activities: [], daily: {}, date: '2026-12-08', strain: 0, target: null }).rings[2].goal, 10000);
});

test('a ring keeps counting past 100 percent', () => {
  const r = ringsFor({ activities: [{ local_date: '2026-12-08', duration_s: 90 * 60 }], daily: {}, date: '2026-12-08', strain: 0, target: null, settings: { moveGoalMin: 30 } });
  assert.equal(r.rings[0].pct, 3);
  assert.equal(r.rings[0].closed, true);
});

import { ringXp } from '../server/rings.js';
test('ring XP grows with rings closed, and days of all three in a row multiply it', () => {
  const r = ringXp([{ date: '2026-12-05', closed: 1 }, { date: '2026-12-06', closed: 2 }, { date: '2026-12-07', closed: 3 }, { date: '2026-12-08', closed: 3 }], '2026-12-08');
  assert.deepEqual(r.byDate, { '2026-12-05': 10, '2026-12-06': 25, '2026-12-07': 50, '2026-12-08': 55 });
  assert.deepEqual([r.total, r.run, r.mult], [140, 2, 1.1]);
  const gap = ringXp([{ date: '2026-12-01', closed: 3 }, { date: '2026-12-03', closed: 3 }], '2026-12-08');
  assert.deepEqual([gap.byDate['2026-12-03'], gap.run], [50, 0], 'a missed day starts the run again, and an old run is no longer live');
  const long = ringXp(Array.from({ length: 14 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, closed: 3 })), '2026-11-14');
  assert.equal(long.byDate['2026-11-14'], 100, 'the multiplier stops at double');
});

test('extra laps past 100 percent earn extra XP, up to three per ring', () => {
  const r = ringsFor({ activities: [{ local_date: '2026-12-08', duration_s: 300 * 60 }], daily: { '2026-12-08': { steps: { value: 20000 } } }, date: '2026-12-08', strain: 0, target: null, settings: { moveGoalMin: 30, stepGoal: 10000 } });
  assert.equal(r.extra, 3 + 1, 'move is 10 laps (3 count), steps is 2 laps (1 extra)');
  assert.equal(ringXp([{ date: '2026-12-08', closed: 2, extra: 4 }], '2026-12-08').total, 25 + 20);
});

import { RING_OPTIONS, ringConfig } from '../server/rings.js';
test('each ring can be any option, with its own goal', () => {
  const acts = [{ local_date: '2026-12-08', duration_s: 3000, distance_m: 6000, kcal: 450, elevation_m: 120 }, { local_date: '2026-12-08', duration_s: 600, distance_m: 0, kcal: 50, elevation_m: 0 }];
  const r = ringsFor({ activities: acts, daily: { '2026-12-08': { sleep_s: { value: 8 * 3600 } } }, date: '2026-12-08', strain: 3, target: null,
    settings: { rings: [{ metric: 'distance', goal: 3000 }, { metric: 'calories', goal: null }, { metric: 'sleep' }] }, entry: { sauna: true, stretching: true } });
  assert.deepEqual(r.rings.map((x) => [x.id, x.slot, x.value, x.goal, x.closed]), [['distance', 0, 6000, 3000, true], ['calories_all', 1, 500, 500, true], ['sleep', 2, 8, 7.5, true]]);
  assert.equal(r.all, true);
  const more = ringsFor({ activities: acts, daily: {}, date: '2026-12-08', strain: 0, target: null, settings: { rings: [{ metric: 'workouts' }, { metric: 'climb' }, { metric: 'rest' }] }, entry: { sauna: true, stretching: true, mood: 3 } });
  assert.deepEqual(more.rings.map((x) => [x.id, x.value]), [['workouts', 2], ['climb', 120], ['rest', 2]]);
  assert.equal(ringsFor({ activities: [], daily: {}, date: '2026-12-08', strain: 0, target: null, settings: { rings: [{ metric: 'journal' }, { metric: 'move' }, { metric: 'steps' }] }, entry: { mood: 3 } }).rings[0].value, 1);
  assert.deepEqual(ringConfig({ rings: [{ metric: 'bogus' }] }).map((c) => c.metric), ['move', 'strain', 'steps'], 'unknown choices fall back to the usual rings');
  assert.ok(Object.keys(RING_OPTIONS).length >= 10);
});

test('the other ring options read the right things', () => {
  const day = '2026-12-08';
  const acts = [{ local_date: day, sport: 'run', duration_s: 1800, avg_hr: 150, distance_m: 5000, kcal: 300, elevation_m: 0 }, { local_date: day, sport: 'strength', duration_s: 2400, avg_hr: 100, kcal: 150, elevation_m: 0 }];
  const daily = { [day]: { active_kcal: { value: 640 }, protein_g: { value: 120 }, intake_kcal: { value: 2100 }, weight_kg: { value: 70 } } };
  const read = (metric, extra = {}) => ringsFor({ activities: acts, daily, date: day, strain: 0, target: null, settings: { rings: [{ metric }, { metric: 'move' }, { metric: 'steps' }] }, ...extra }).rings[0];
  assert.equal(read('calories_all').value, 640, 'all-day active energy wins when it is larger');
  assert.equal(ringsFor({ activities: acts, daily: {}, date: day, strain: 0, target: null, settings: { rings: [{ metric: 'calories_all' }, { metric: 'move' }, { metric: 'steps' }] } }).rings[0].value, 450, 'with no all-day figure, workout calories stand in');
  assert.equal(read('protein').closed, true);
  assert.equal(read('food').value, 1);
  assert.equal(read('weigh').value, 1);
  assert.equal(read('longest').value, 40);
  assert.equal(read('variety').value, 2);
  assert.equal(read('active').value, 1);
  assert.equal(read('strength', { sig: { strength: 0 } }).value, 1, 'a strength workout counts');
  assert.equal(read('strength', { sig: { strength: 3 } }).value, 3, 'and so do logged strength sessions');
  assert.equal(read('zone', { sig: { maxHr: 190 } }).value, 30, 'only the run is above 70% of max');
  assert.equal(read('recovery', { sig: { recovery: 72 } }).closed, true);
  assert.equal(read('sleep_score', { sig: { sleepScore: 70 } }).closed, false);
  assert.equal(read('water', { entry: { water: 9 } }).closed, true);
  assert.equal(read('meditation', { entry: { meditation: true } }).value, 1);
  assert.equal(read('caffeine', { entry: { water: 2 } }).closed, true);
  assert.equal(read('caffeine', { entry: { late_caffeine: true } }).closed, false);
  assert.equal(read('caffeine', { entry: null }).closed, false, 'nothing logged cannot prove it');
  assert.equal(read('alcohol', { entry: { alcohol: 2 } }).closed, false);
  assert.equal(read('screens', { entry: { water: 1 } }).closed, true);
  const calm = read('calm', { sig: { stress: 30 } });
  assert.deepEqual([calm.closed, calm.pct], [true, 1]);
  assert.equal(read('calm', { sig: { stress: 80 } }).closed, false);
  assert.deepEqual([read('calm', { sig: {} }).value, read('calm', { sig: {} }).closed], [null, false], 'no stress reading means not closed');
});

test('the hours until ready count down from the stored time, even when the scores were worked out earlier', async () => {
  const { hoursUntil } = await import('../public/scores.js');
  const readyAt = 1_800_000_000;
  assert.equal(hoursUntil(readyAt, readyAt - 10 * 3600), 10);
  assert.equal(hoursUntil(readyAt, readyAt - 4 * 3600), 4, 'six hours later it says four, not ten');
  assert.equal(hoursUntil(readyAt, readyAt + 60), 0);
});
