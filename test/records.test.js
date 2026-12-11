import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { allTimeRecords } from '../server/progress.js';
import { buildDashboard } from '../server/stats.js';
import { liftRecords } from '../server/log.js';
import { INDOOR_SQL } from '../server/wrapped.js';
import { parseOwnRecords, matchRecords, withOwnRecords, withOwnRaces } from '../server/own-records.js';

test('an indoor recording with an inflated distance sets no records', () => {
  const db = openDb(':memory:');
  const store = createStore(db);
  const me = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  const add = (external_id, day, track, efforts) => {
    const start = Date.parse(`${day}T12:00:00Z`) / 1000;
    const rec = { start_utc: start, end_utc: start + 1615, local_date: day, sport: 'run', sport_raw: external_id === 'indoor' ? 'treadmill_running' : 'running', duration_s: 1615, distance_m: 5005 };
    return store.addFile(me, { external_id, rec, track: { points: track, efforts } }, ['garmin']).activityId;
  };
  const points = (gps, metres) => Array.from({ length: 11 }, (_, i) => [i * 160, gps ? 41 + i / 1000 : null, gps ? -87 : null, (metres * i) / 10, null, 150]);
  add('indoor', '2026-10-29', points(false, 7100), { '5k': 1132 });
  const read = () => db.prepare(`SELECT a.*, t.efforts, t.gps, t.track_m, ${INDOOR_SQL} FROM activities a LEFT JOIN activity_tracks t ON t.activity_id = a.id`).all();
  assert.deepEqual(allTimeRecords(read()).races, []);
  assert.equal(allTimeRecords(read()).longestTime, null);
  assert.deepEqual(buildDashboard({ year: 2026, today: '2026-12-04', activities: read().map((a) => ({ ...a })), prevActivities: [], daily: {} }).records, {});
  const outside = add('road', '2026-11-01', points(true, 5010), { '5k': 1600 });
  const five = allTimeRecords(read()).races[0];
  assert.deepEqual([five.fastest.id, five.fastest.time_s, five.count, five.byYear[0].id], [outside, 1600, 1, outside]);
});

test('pool swims and strength sessions count even indoors', () => {
  const act = (id, sport, duration_s, distance_m) => ({ id, sport, duration_s, distance_m, local_date: '2026-03-01', start_utc: id, indoor: 1 });
  const r = allTimeRecords([act(1, 'swim', 2400, 1500), act(2, 'strength', 3600, null), act(3, 'ride', 9000, 40000)]);
  assert.deepEqual([r.longest.map((x) => x.sport), r.longestStrength.id, r.longestTime.id], [['swim'], 2, 2]);
});

test('each lift keeps its own records', () => {
  const [squat, pull] = liftRecords([
    { id: 1, date: '2026-01-01', sets: [{ exercise: 'Squat', sets: 3, reps: 5, weight_kg: 100 }, { exercise: 'Pull-up', sets: 3, reps: 8, weight_kg: null }] },
    { id: 2, date: '2026-02-01', sets: [{ exercise: 'squat', sets: 1, reps: 1, weight_kg: 112 }, { exercise: 'squat', sets: 1, reps: 20, weight_kg: 60 }] },
  ]).sort((a, b) => b.exercise.localeCompare(a.exercise));
  assert.deepEqual([squat.heaviest.value, squat.heaviest.session, Math.round(squat.oneRm.value), squat.oneRm.session, squat.volume.value, squat.reps], [112, 2, 117, 1, 1500, null]);
  assert.deepEqual([pull.reps.value, pull.heaviest, pull.sessions], [8, null, 1]);
});

test('outdoor and hand-entered workouts count without GPS', () => {
  const act = (id, over) => ({ id, sport: 'run', duration_s: 1500, distance_m: 5000, local_date: '2026-03-01', start_utc: id, sources: 'apple', ...over });
  assert.equal(allTimeRecords([act(1, {})]).races[0].count, 1);
  assert.equal(allTimeRecords([act(2, { indoor: 1 })]).races.length, 0);
  assert.equal(allTimeRecords([act(3, { indoor: 1, sources: 'manual' })]).races[0].count, 1);
});

test('entered records find their workout and count either way', () => {
  const activities = [{ id: 1, sport: 'run', local_date: '2026-03-01', duration_s: 1335, distance_m: 5010 }, { id: 2, sport: 'run', local_date: '2026-04-01', duration_s: 1500, distance_m: 5000 }];
  const sessions = [{ id: 9, date: '2026-05-01', activity_id: 4, sets: [{ exercise: 'Bench press', sets: 1, reps: 3, weight_kg: 100 }] }];
  const own = matchRecords(parseOwnRecords([
    { kind: 'race', key: '5k', value: 1330 },
    { kind: 'race', key: 'marathon', value: 12000, date: '2020-10-11' },
    { kind: 'lift', exercise: 'bench', reps: 3, value: 100.2 },
  ]), activities, sessions);
  assert.deepEqual(own.map((r) => r.match?.id ?? r.match?.activity ?? null), [1, null, 4]);
  const { records, lifts } = withOwnRecords(allTimeRecords(activities.map((a) => ({ ...a, start_utc: a.id }))), liftRecords(sessions), own);
  assert.deepEqual(records.races.map((r) => [r.key, r.fastest.time_s, !!r.fastest.own]), [['5k', 1330, true], ['marathon', 12000, true]]);
  assert.equal(lifts.length, 2, 'a name that only partly matches stays its own lift');
  assert.throws(() => parseOwnRecords([{ kind: 'race', key: '5k', value: -1 }]));
});

test('an entered time replaces a faster estimate', () => {
  // A longer run, so the half marathon is only estimated from its average pace.
  const run = { id: 1, sport: 'run', local_date: '2026-03-01', start_utc: 1, duration_s: 7500, distance_m: 23900 };
  const computed = allTimeRecords([run]);
  const half = (r) => r.races.find((x) => x.key === 'half');
  assert.equal(half(computed).fastest.estimated, true);
  const slower = half(computed).fastest.time_s + 200;
  const own = matchRecords(parseOwnRecords([{ kind: 'race', key: 'half', value: slower, date: '2026-03-01' }]), [run], []);
  const card = half(withOwnRecords(computed, [], own).records);
  assert.deepEqual([card.fastest.time_s, card.fastest.estimated, card.byYear.map((y) => y.time_s)], [slower, false, [slower]]);
  assert.equal(withOwnRaces([half(computed)], own, 2026)[0].fastest.time_s, slower);
  assert.equal(withOwnRaces([half(computed)], own, 2025)[0].fastest.estimated, true);
});

const day = (date, extra = {}) => ({ id: date, local_date: date, sport: 'run', sources: 'garmin', distance_m: 5000, duration_s: 1800, ...extra });
const between = (from, to, every = 1) => { const out = []; for (let t = Date.parse(from); t <= Date.parse(to); t += every * 86400_000) out.push(new Date(t).toISOString().slice(0, 10)); return out; };

test('the usual week counts only weeks since the first activity, after a few weeks', () => {
  const dash = (dates, today) => buildDashboard({ year: 2026, today, activities: dates.map((d) => day(d)), prevActivities: [], daily: {} }).onTrack.usualWeek;
  // Three sessions a week since the start of November.
  const dates = between('2026-11-02', '2026-12-06').filter((d) => [1, 3, 5].includes(new Date(d).getUTCDay()));
  assert.equal(dash(dates, '2026-12-09'), 3, 'not 0 from the empty weeks before the first activity');
  assert.equal(dash(dates.filter((d) => d >= '2026-11-23'), '2026-12-09'), 0, 'too few weeks yet');
});

test('this week against a year ago works in early January', () => {
  const d = buildDashboard({
    year: 2027, today: '2027-01-02', daily: {},
    activities: [day('2027-01-01')], prevActivities: [day('2026-12-28'), day('2026-01-02')], earlier: [day('2025-12-30')],
  }).onTrack.lastYear;
  assert.equal(d.now.sessions, 2, 'the December days of this week count');
  assert.equal(d.then.sessions, 2, 'and so do those of the week a year ago');
});

test('day streaks reach back past last year when every date is given', () => {
  const dates = between('2024-12-20', '2026-12-09');
  const d = buildDashboard({ year: 2026, today: '2026-12-09', daily: {}, activities: dates.filter((x) => x >= '2026').map((x) => day(x)), prevActivities: dates.filter((x) => x < '2026' && x >= '2025').map((x) => day(x)), activityDates: dates.map((x) => ({ local_date: x })) });
  assert.equal(d.streaks.current, dates.length);
  assert.equal(d.streaks.longest, dates.length);
  const past = buildDashboard({ year: 2025, today: '2026-12-09', daily: {}, activities: [], prevActivities: [], activityDates: dates.map((x) => ({ local_date: x })) });
  assert.equal(past.streaks.longest, between('2024-12-20', '2025-12-31').length, 'a past year stops at its last day');
});
