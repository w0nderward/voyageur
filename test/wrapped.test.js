import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWrapped, choosePersona } from '../server/wrapped.js';

const act = (date, sport, mins, km, climb, time = '07:00', sources = 'garmin') => ({
  local_date: date, local_time: time, sport, name: null, duration_s: mins * 60, distance_m: km * 1000, elevation_m: climb,
  start_utc: Date.parse(`${date}T${time}:00Z`) / 1000, sources,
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
