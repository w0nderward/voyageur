import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtDuration, fmtHm, spokenHm, clock, minSec, plural, count, initials, stopwatch, feedWhen } from '../public/format.js';

test('durations round the minutes before splitting off the hours', () => {
  assert.equal(fmtDuration(7190), '2h 00m');
  assert.equal(fmtDuration(28770), '8h 00m');
  assert.equal(fmtDuration(3540), '59 min');
  assert.equal(fmtDuration(3599), '1h 00m');
  assert.equal(fmtDuration(5400), '1h 30m');
  assert.equal(fmtDuration(null), '—');
  assert.equal(fmtHm(28770), '8h 00m');
  assert.equal(fmtHm(27000), '7h 30m');
});

test('times read aloud say hours and minutes once', () => {
  assert.equal(spokenHm(27000), '7 hours 30 minutes');
  assert.equal(spokenHm(3600), '1 hour');
  assert.equal(spokenHm(60), '1 minute');
  assert.equal(spokenHm(0), '0 minutes');
});

test('clock times round the seconds first', () => {
  assert.equal(clock(4079.7), '1:08:00');
  assert.equal(clock(59.6), '0:01:00');
  assert.equal(clock(3725), '1:02:05');
  assert.equal(clock(null), '');
  assert.equal(minSec(59.6), '1:00');
  assert.equal(minSec(305), '5:05');
});

test('plurals', () => {
  assert.equal(plural(1, 'day'), 'day');
  assert.equal(plural(0, 'day'), 'days');
  assert.equal(plural(2, 'activity', 'activities'), 'activities');
  assert.equal(count(1, 'session'), '1 session');
  assert.equal(count(3, 'session'), '3 sessions');
  assert.equal(count(1, 'activity', 'activities'), '1 activity');
});

test('initials for a stand-in picture', () => {
  assert.equal(initials('Maya Rivera'), 'MR');
  assert.equal(initials('Ana María de la Cruz'), 'AC');
  assert.equal(initials('theo'), 'T');
  assert.equal(initials('  '), '?');
  assert.equal(initials(null), '?');
});

test('workout times read like a stopwatch', () => {
  assert.equal(stopwatch(2976), '49:36');
  assert.equal(stopwatch(3735), '1:02:15');
});

test('feed cards say today, yesterday or the weekday, then the date', () => {
  const now = new Date(2026, 11, 12, 9, 0); // a Saturday
  const opts = { now, locale: 'en-US', fmtDate: (d) => `on ${d}` };
  const plain = (s) => s.replace(/\s/g, ' ');
  assert.equal(plain(feedWhen('2026-12-12', '07:05', opts)), 'Today at 7:05 AM');
  assert.equal(plain(feedWhen('2026-12-11', '18:10:00', opts)), 'Yesterday at 6:10 PM');
  assert.equal(plain(feedWhen('2026-12-09', '12:30', opts)), 'Wed at 12:30 PM');
  assert.equal(feedWhen('2026-12-09', null, opts), 'Wed');
  assert.equal(feedWhen('2026-12-05', null, opts), 'on 2026-12-05');
  assert.equal(feedWhen('2026-12-13', null, opts), 'on 2026-12-13', 'a day ahead (another time zone) shows its date');
});

test('a calendar day reads as time, never as a distance in meters', () => {
  assert.equal(fmtDuration(168 * 60), '2h 48m');
  assert.equal(fmtDuration(59 * 60), '59 min');
  assert.equal(spokenHm(168 * 60), '2 hours 48 minutes');
});
