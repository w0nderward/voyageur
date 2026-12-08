import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWrapped, choosePersona, distanceBySport, raceMilestones } from '../server/wrapped.js';

const act = (date, sport, mins, km, climb, time = '07:00', sources = 'garmin') => ({
  local_date: date, local_time: time, sport, name: null, duration_s: mins * 60, distance_m: km * 1000, elevation_m: climb,
  start_utc: Date.parse(`${date}T${time}:00Z`) / 1000, sources, gps: 1,
});

test('year in review facts', () => {
  const activities = [
    act('2025-03-01', 'run', 30, 5, 20),
    act('2025-03-02', 'run', 45, 8, 50, '06:30', 'garmin,apple'),
    act('2025-03-03', 'run', 40, 7, 30),
    act('2025-03-04', 'ride', 120, 50, 400, '18:00'),
    act('2025-06-10', 'hike', 300, 15, 1100, '09:00'),
    act('2025-06-11', 'yoga', 20, 0, 0, '21:30'),
  ];
  const daily = {};
  for (let i = 0; i < 40; i++) {
    const d = new Date(Date.UTC(2025, 0, 1 + i * 9)).toISOString().slice(0, 10);
    daily[d] = { resting_hr: { value: 60 - i * 0.25, source: 'garmin' }, steps: { value: 10000, source: 'apple' } };
  }
  const w = buildWrapped({ year: 2025, today: '2026-01-05', activities, prevActivities: [act('2024-05-01', 'run', 60, 10, 0)], daily });
  assert.equal(w.complete, true);
  assert.equal(w.totals.sessions, 6);
  assert.equal(w.totals.active_days, 6);
  assert.equal(w.topSports[0].sport, 'hike');
  assert.equal(w.sportCount, 4);
  assert.equal(w.bestMonth.index, 5); // June: 320 minutes beats March's 235
  assert.deepEqual(w.streak, { days: 4, start: '2025-03-01', end: '2025-03-04' });
  assert.equal(w.highlights.farthest.distance_m, 50000);
  assert.equal(w.highlights.highest.elevation_m, 1100);
  assert.equal(w.highlights.first.date, '2025-03-01');
  assert.equal(w.timeOfDay.favorite, 'morning');
  assert.equal(w.body.restingHr.start > w.body.restingHr.end, true);
  assert.equal(w.body.stepsTotal, 400000);
  assert.equal(w.vsLastYear.sessions, 1);
  assert.equal(w.sources.merged, 1);
  assert.ok(w.persona.title);
});

test('empty year', () => {
  assert.deepEqual(buildWrapped({ year: 2025, today: '2026-01-01', activities: [], prevActivities: [], daily: {} }), { year: 2025, hasData: false });
});

test('personas', () => {
  const base = { sessions: 100, elevation: 0, climbPerKm: 0, activeWeekShare: 0.5, share: { morning: 0.2, afternoon: 0.3, evening: 0.3, night: 0.2 }, weekendShare: 0.2, sportCount: 2, topShare: 0.5 };
  assert.equal(choosePersona(base).key, 'steady_climber');
  assert.equal(choosePersona({ ...base, share: { ...base.share, morning: 0.7 } }).key, 'early_bird');
  assert.equal(choosePersona({ ...base, climbPerKm: 25, elevation: 20000 }).key, 'mountain_goat');
  assert.equal(choosePersona({ ...base, activeWeekShare: 0.95 }).key, 'metronome');
  assert.equal(choosePersona({ ...base, sportCount: 6 }).key, 'all_rounder');
});

test('distance is split into run, bike, walk, hike and other', () => {
  const rows = distanceBySport([act('2025-01-01', 'run', 30, 5, 0), act('2025-01-02', 'run', 30, 6, 0), act('2025-01-03', 'ride', 60, 30, 0), act('2025-01-04', 'swim', 30, 1, 0), act('2025-01-05', 'yoga', 30, 0, 0)]);
  assert.deepEqual(rows.map((r) => [r.sport, r.sessions, r.distance_m]), [['run', 2, 11000], ['ride', 1, 30000], ['other', 1, 1000]]);
});

test('first and fastest race distances', () => {
  const year = [
    act('2025-05-01', 'run', 60, 10, 0),      // 10K in 60:00, also covers 5K at 30:00
    act('2025-02-01', 'run', 31, 4.98, 0),    // GPS slightly short still counts as a 5K
    act('2025-07-01', 'run', 24, 5.02, 0),    // fastest 5K
    act('2025-08-01', 'run', 130, 21.2, 0),   // half marathon
    act('2025-09-01', 'ride', 10, 10, 0),     // not a run
    act('2025-09-02', 'run', 5, 10, 0),       // impossible pace: mislabelled
  ];
  const r = raceMilestones(year, [act('2024-04-01', 'run', 29, 5, 0)]);
  assert.deepEqual(r.map((x) => x.key), ['5k', '10k', 'half']);
  const [five, ten, half] = r;
  assert.equal(five.count, 4);
  const longOnly = raceMilestones([act('2025-01-01', 'run', 40, 8, 0)]);
  assert.deepEqual([longOnly[0].fastest.time_s, longOnly[0].fastest.estimated], [1500, true]);
  assert.deepEqual([five.first.date, five.first.time_s, five.first.firstOnRecord], ['2025-02-01', 1860, false]);
  assert.deepEqual([five.fastest.date, five.fastest.time_s, five.fastest.estimated, five.fastest.bestOnRecord], ['2025-07-01', 1440, false, true]);
  assert.equal(ten.first.firstOnRecord, true);
  assert.deepEqual([ten.fastest.date, ten.fastest.estimated], ['2025-05-01', false]); // beats the half's average pace
  assert.equal(ten.fastest.bestOnRecord, false);
  assert.equal(half.first.time_s, 7800);
});

test('the distance story: farthest month and week, pace inputs and the running total', () => {
  const activities = [
    act('2025-03-01', 'run', 30, 5, 20),
    act('2025-03-02', 'run', 45, 8, 50),
    act('2025-03-03', 'run', 40, 7, 30),
    act('2025-03-04', 'ride', 120, 50, 400, '18:00'),
    act('2025-06-10', 'hike', 300, 15, 1100, '09:00'),
    act('2025-06-11', 'yoga', 20, 0, 0, '21:30'),
  ];
  const w = buildWrapped({ year: 2025, today: '2026-01-05', activities, prevActivities: [], daily: {} });
  const d = w.distance;
  assert.equal(d.total_m, 85000);
  assert.equal(d.bestMonth.index, 2, 'March: 70 km beats June: 15 km');
  assert.deepEqual([d.bestWeek.start, d.bestWeek.distance_m], ['2025-03-03', 57000]);
  assert.deepEqual([d.run.sessions, d.run.distance_m, d.run.longest_m], [3, 20000, 8000]);
  assert.equal(d.ride.longest_m, 50000);
  assert.equal(w.biggestWeek.days.length, 7);
  assert.equal(w.biggestWeek.days.reduce((x, y) => x + y, 0), w.biggestWeek.duration_s, 'the days add up to the week');
  assert.deepEqual([d.run.bestWeek.start, d.run.bestWeek.distance_m], ['2025-02-24', 13000], 'the running week counts runs only, not the ride');
  assert.deepEqual([d.ride.bestWeek.start, d.ride.bestWeek.distance_m], ['2025-03-03', 50000]);
  assert.equal(d.cumulative.at(-1)[1], 85000);
  assert.deepEqual(d.cumulative[0], ['2025-03-01', 5000]);
  assert.equal(d.cumulative.length, 5, 'the yoga day adds no distance');
  assert.equal(buildWrapped({ year: 2025, today: '2026-01-05', activities: [act('2025-03-01', 'yoga', 20, 0, 0)], prevActivities: [], daily: {} }).distance, null);
});
