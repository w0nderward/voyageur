import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeApplePayload, parseTime } from '../server/apple.js';

test("Health Auto Export active energy becomes the day's active calories, in kJ too", () => {
  const n = normalizeApplePayload({ data: { metrics: [
    { name: 'active_energy', units: 'kcal', data: [{ date: '2026-12-05 08:00:00 -0600', qty: 200 }, { date: '2026-12-05 12:00:00 -0600', qty: 150 }] },
    { name: 'active_energy', units: 'kJ', data: [{ date: '2026-12-06 08:00:00 -0600', qty: 4184 }] },
    { name: 'walking_asymmetry', units: '%', data: [{ date: '2026-12-05 08:00:00 -0600', qty: 3 }] },
  ] } });
  assert.deepEqual(n.daily.map((d) => [d.date, d.metric, d.value]), [['2026-12-05', 'active_kcal', 350], ['2026-12-06', 'active_kcal', 1000]]);
  assert.equal(n.nutritionDays, 0, 'active energy is not food');
  assert.equal(n.rejected, 1, 'a metric Voyageur does not keep is counted');
});

test('a weight sent with its unit is converted', () => {
  const n = normalizeApplePayload({ metrics: [
    { type: 'weight', date: '2026-12-01', value: 176.4, unit: 'lb' }, { type: 'body_mass', date: '2026-12-02', value: 80 },
    { type: 'weight', date: '2026-12-03', value: 80, units: 'kg' }, { type: 'weight', date: '2026-12-04', value: 12, unit: 'furlongs' },
  ] });
  assert.deepEqual(n.daily.map((d) => [d.date, d.value]), [['2026-12-01', 80.01], ['2026-12-02', 80], ['2026-12-03', 80]]);
  assert.equal(n.rejected, 1);
});

test('times without an offset are read in the time zone sent with them, and refused without one', () => {
  const w = { type: 'Running', start: '2026-12-01T17:00:00', end: '2026-12-01T17:30:00' };
  const none = normalizeApplePayload({ workouts: [w] });
  assert.equal(none.activities.length, 0);
  assert.equal(none.rejected, 1);
  assert.match(none.why[0], /UTC offset/);
  const chicago = normalizeApplePayload({ tz: 'America/Chicago', workouts: [w] }).activities[0].rec;
  assert.equal(chicago.start_utc, Date.UTC(2026, 11, 1, 23) / 1000);
  assert.equal(chicago.local_date, '2026-12-01');
  assert.equal(normalizeApplePayload({ workouts: [{ ...w, tz: '+01:00' }] }).activities[0].rec.start_utc, Date.UTC(2026, 11, 1, 16) / 1000);
  // A summer time in a zone with daylight saving uses that day's offset.
  assert.equal(parseTime('2026-07-01 12:00', 'America/Chicago').utc, Date.UTC(2026, 6, 1, 17) / 1000);
  // Epoch seconds take their day from the time zone, when there is one.
  const late = Date.UTC(2026, 11, 2, 3) / 1000;
  assert.equal(parseTime(late).localDate, '2026-12-02');
  assert.deepEqual(parseTime(late, 'America/Chicago'), { utc: late, localDate: '2026-12-01', localTime: '21:00' });
  assert.equal(parseTime('2026-12-01T17:00:00-06:00').utc, Date.UTC(2026, 11, 1, 23) / 1000, 'the documented formats still work');
  assert.equal(parseTime('2026-12-01 17:00:00 -0600', 'Europe/Paris').utc, Date.UTC(2026, 11, 1, 23) / 1000, 'an offset in the time wins');
  assert.equal(parseTime('2026-12-01T17:00:00', 'Not/AZone'), null);
});
