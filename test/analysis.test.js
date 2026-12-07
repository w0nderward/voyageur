import { test } from 'node:test';
import assert from 'node:assert/strict';
import { predictRaces, prHistory, weeklyRecap, wellnessCheck, efficiencyTrend, sleepVsRunning, syncHealth, riegel } from '../server/analysis.js';

const run = (date, km, min, extra = {}) => ({ id: date, sport: 'run', local_date: date, start_utc: Date.parse(date) / 1000, distance_m: km * 1000, duration_s: min * 60, sources: 'garmin', ...extra });

test('predictions come from recent runs and need a long enough run', () => {
  const acts = [run('2026-11-20', 5, 25), run('2026-11-25', 12, 66), run('2026-01-01', 5, 20)];
  const p = Object.fromEntries(predictRaces(acts, '2026-12-07').map((x) => [x.label, x]));
  assert.equal(p['5K'].seconds, 1500);
  assert.ok(p['10K'].seconds > 3000 && p['10K'].seconds < 3200);
  assert.equal(p.Marathon.from.date, '2026-11-25'); // the 5K is too short to predict a marathon
  assert.ok(Math.abs(riegel(1500, 5000, 10000) - 3123) < 5);
});

test('PR history only adds a point when a run is faster than all before', () => {
  const pts = prHistory([run('2026-01-01', 5, 26), run('2026-02-01', 5, 27), run('2026-03-01', 5, 24)]);
  assert.deepEqual(pts.map((x) => x.date), ['2026-01-01', '2026-03-01']);
});

test('weekly recap covers the last full week', () => {
  const r = weeklyRecap([run('2026-11-30', 5, 30), run('2026-12-06', 10, 60), run('2026-12-07', 3, 20), run('2026-11-24', 8, 50)], '2026-12-07');
  assert.equal(r.start, '2026-11-30');
  assert.equal(r.totals.sessions, 2);
  assert.equal(r.totals.distance_m, 15000);
  assert.equal(r.prev.sessions, 1);
  assert.equal(r.longest.distance_m, 10000);
});

test('wellness check wants both signs for a warning', () => {
  const daily = {};
  for (let i = 0; i < 36; i += 1) {
    const d = new Date(Date.parse('2026-12-07') - i * 86400_000).toISOString().slice(0, 10);
    const sick = i < 3;
    daily[d] = { resting_hr: { value: sick ? 62 : 52 }, hrv_sdnn: { value: sick ? 30 : 50 } };
  }
  assert.equal(wellnessCheck(daily, '2026-12-07').level, 'warn');
  for (const d of Object.keys(daily)) daily[d].hrv_sdnn.value = 50;
  assert.equal(wellnessCheck(daily, '2026-12-07').level, 'watch');
  assert.equal(wellnessCheck({}, '2026-12-07').level, 'none');
});

test('efficiency and sleep buckets', () => {
  const acts = [run('2026-10-01', 5, 30, { avg_hr: 150 }), run('2026-10-05', 5, 30, { avg_hr: 150 }), run('2026-11-01', 5, 28, { avg_hr: 148 })];
  const e = efficiencyTrend(acts);
  assert.equal(e.length, 2);
  assert.ok(e[1].value > e[0].value);
  const daily = {};
  const rs = [];
  for (let i = 1; i <= 4; i += 1) { const d = `2026-11-0${i}`; rs.push(run(d, 5, 30)); daily[d] = { sleep_s: { value: 8.5 * 3600 } }; }
  const b = sleepVsRunning(rs, daily);
  assert.equal(b[3].runs, 4);
  assert.equal(b[3].pace_s_per_km, 360);
  assert.equal(b[0].pace_s_per_km, null);
});

test('sync health finds gaps and disagreements', () => {
  const rows = [
    { date: '2026-12-06', metric: 'steps', source: 'garmin', value: 14000, updated_at: 5 },
    { date: '2026-12-06', metric: 'steps', source: 'apple', value: 28000, updated_at: 6 },
    { date: '2026-12-04', metric: 'steps', source: 'garmin', value: 9000, updated_at: 4 },
  ];
  const [s] = syncHealth(rows, '2026-12-07', ['steps']);
  assert.equal(s.last, '2026-12-06');
  assert.equal(s.missing, 12);
  assert.equal(s.differs, 1);
  assert.equal(s.sources.apple.last, '2026-12-06');
});

import { csvOf, gpxOf } from '../server/exporting.js';
import { parseTags } from '../server/manual.js';

test('csv protects against formulas and quotes', () => {
  const csv = csvOf([{ local_date: '2026-12-01', sport: 'run', kind: 'road', name: '=HYPERLINK("x")', distance_m: 1609.344, duration_s: 600, notes: 'a, "b"' }], 'mi');
  assert.match(csv, /^date,time,sport,kind,name,distance_mi/);
  assert.match(csv, /"'=HYPERLINK/);
  assert.match(csv, /1\.000/);
  assert.match(csv, /"a, ""b"""/);
});

test('gpx has a time and heart rate per point and escapes names', () => {
  const g = gpxOf({ start_utc: 1_700_000_000, name: 'A & B <x>', sport: 'run' }, [[0, 44.1, -88.2, 0, 200, 140], [10, 44.1001, -88.2001, 30, 201, 0]]);
  assert.match(g, /A &amp; B &lt;x&gt;/);
  assert.match(g, /<gpxtpx:hr>140</);
  assert.equal((g.match(/<trkpt/g) || []).length, 2);
});

test('tags are cleaned', () => {
  assert.equal(parseTags(['Race Day', ' race day ', 'PR!']), 'race day,pr');
  assert.equal(parseTags([]), null);
  assert.throws(() => parseTags(['x'.repeat(30)]));
  assert.throws(() => parseTags('nope'));
});
