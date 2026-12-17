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
  assert.equal(predictRaces([run('2026-11-20', 5, 25, { name: 'Turkey Trot 5K' })], '2026-12-07')[0].from.name, 'Turkey Trot 5K', 'the predictor names the run it came from');
  assert.ok(Math.abs(riegel(1500, 5000, 10000) - 3123) < 5);
});

test('PR history only adds a point when a run is faster than all before', () => {
  const pts = prHistory([run('2026-01-01', 5, 26), run('2026-02-01', 5, 27), run('2026-03-01', 5, 24)]);
  assert.deepEqual(pts.map((x) => x.date), ['2026-01-01', '2026-03-01']);
});

test('runs with an impossible pace are left out of predictions and the PR history', () => {
  const acts = [run('2026-11-20', 5, 25), run('2026-11-22', 10, 10), run('2026-11-24', 5, 90)];
  const p = Object.fromEntries(predictRaces(acts, '2026-12-07').map((x) => [x.label, x]));
  assert.equal(p['5K'].from.date, '2026-11-20', 'a 1:00 per km "run" was a ride');
  assert.deepEqual(prHistory(acts).map((x) => x.date), ['2026-11-20']);
  assert.deepEqual(prHistory([run('2026-01-01', 5, 90), run('2026-02-01', 5, 80)]), [], 'an 18:00 per km "run" was a walk or a paused watch');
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
  // Points with no position are left out, not written as 0,0.
  const indoor = gpxOf({ start_utc: 1_700_000_000, sport: 'run' }, [[0, null, null, 0, null, 140], [5, 44.1, -88.2, 10, null, 141], [10, null, null, 30, 201, 150]]);
  assert.equal((indoor.match(/<trkpt/g) || []).length, 1);
  assert.doesNotMatch(indoor, /lat="0\.000000"|<ele>0\.0/);
});

test('tags are cleaned', () => {
  assert.equal(parseTags(['Race Day', ' race day ', 'PR!']), 'race day,pr');
  assert.equal(parseTags([]), null);
  assert.throws(() => parseTags(['x'.repeat(30)]));
  assert.throws(() => parseTags('nope'));
});

import { zonesByWeek, baselines } from '../server/analysis.js';

test('heart rate zones add up by week', () => {
  const pts = [[0, 0, 0, 0, 0, 100], [60, 0, 0, 0, 0, 100], [120, 0, 0, 0, 0, 170]];
  const zs = (points, max) => { const o = [0, 0, 0, 0, 0]; for (let i = 1; i < points.length; i += 1) { const z = points[i][5] / max >= 0.9 ? 4 : points[i][5] / max >= 0.5 ? 0 : 0; o[z] += points[i][0] - points[i - 1][0]; } return o; };
  const w = zonesByWeek([{ date: '2026-12-02', points: pts }, { date: '2026-11-01', points: pts }], 180, '2026-12-07', 4, zs);
  assert.equal(w.length, 4);
  const last = w.at(-1);
  assert.equal(last.start, '2026-12-07');
  const prior = w.at(-2);
  assert.equal(prior.start, '2026-11-30');
  assert.equal(prior.total_s, 120);
  assert.equal(prior.zones[4], 60);
  assert.equal(prior.easy_share, 0.5);
  assert.equal(last.easy_share, null);
});

test('baselines compare with a 28-day average and pair weight with pace', () => {
  const daily = {};
  for (let i = 0; i < 40; i += 1) daily[new Date(Date.parse('2026-12-07') - i * 86400_000).toISOString().slice(0, 10)] = { resting_hr: { value: 50 + (i < 3 ? 8 : 0) }, weight_kg: { value: 70 } };
  const b = baselines(daily, [run('2026-12-02', 5, 25), run('2026-11-25', 5, 30)], '2026-12-07');
  const latest = b.resting_hr.at(-1);
  assert.equal(latest.value, 58);
  assert.ok(latest.base > 50 && latest.base < 55);
  assert.equal(b.weightPace.length, 2);
  assert.equal(b.weightPace[1].pace_s_per_km, 300);
});

import { heatFactor, heatPace, routeGroups } from '../server/analysis.js';

test('heat slows pace above 10 C, a little more when humid', () => {
  assert.equal(heatFactor(5), 1);
  assert.ok(Math.abs(heatFactor(20) - 1.04) < 1e-9);
  assert.ok(heatFactor(30, 90) > heatFactor(30, 40));
  assert.ok(heatFactor(60) <= 1.15);
  assert.equal(heatPace({ sport: 'run', distance_m: 5000, duration_s: 1800 }, { temp_c: 8 }), null);
  const hp = heatPace({ sport: 'run', distance_m: 5000, duration_s: 1800 }, { temp_c: 30, humidity: 50 });
  assert.equal(hp.pace_s_per_km, 360);
  assert.ok(hp.cool_pace_s_per_km < 340);
  assert.equal(heatPace({ sport: 'ride', distance_m: 5000, duration_s: 1800 }, { temp_c: 30 }), null);
});

test('loops you repeat are grouped by start and distance', () => {
  const r = (id, date, km, lat, lon, name = null) => ({ id, sport: 'run', name, local_date: date, distance_m: km * 1000, duration_s: km * 330, lat, lon });
  const g = routeGroups([r(1, '2026-11-01', 5, 44.0, -88.0, 'Home loop'), r(2, '2026-11-08', 5.1, 44.001, -88.001, 'Home loop'), r(3, '2026-11-15', 5, 44.0, -88.0), r(4, '2026-11-02', 10, 44.0, -88.0), r(5, '2026-11-03', 5, 45.0, -89.0)]);
  assert.equal(g.length, 1);
  assert.equal(g[0].count, 3);
  assert.equal(g[0].name, 'Home loop');
  assert.equal(g[0].last_date, '2026-11-15');
});

import { carefulAt, catchUp } from '../server/plan.js';
import { parseFilters } from '../server/filters.js';

test('a careful start is slower early and still ends on the goal time', () => {
  assert.ok(carefulAt(3600, 10000, 3333) > 3600 / 3);
  assert.equal(Math.round(carefulAt(3600, 10000, 10000)), 3600);
});

test('illness turns a hard session today into an easy-day suggestion', () => {
  const day = (date, type) => ({ date, orig: date, type, title: type === 'tempo' ? 'Tempo run' : 'Easy run', status: 'today' });
  const weeks = [{ days: [day('2026-12-07', 'tempo'), day('2026-12-08', 'rest'), day('2026-12-09', 'rest'), day('2026-12-10', 'easy')] }];
  const cu = catchUp(weeks, '2026-12-07', Date.parse('2027-03-01') / 86400000, [], { wellness: { level: 'warn', rhr: { base: 52, recent: 62 }, hrv: { base: 50, recent: 30 } } });
  assert.equal(cu.illness.level, 'warn');
  assert.equal(cu.illness.session.type, 'tempo');
  assert.match(cu.illness.text, /Swap today's tempo run/);
  assert.equal(catchUp(weeks, '2026-12-07', Date.parse('2027-03-01') / 86400000, [], { wellness: { level: 'none' } }), null);
});

test('saved filters are checked', () => {
  const ok = parseFilters([{ name: 'Treadmill runs', sport: 'run:treadmill', source: 'garmin' }]);
  assert.match(ok[0].id, /^[0-9a-f]{8}$/);
  assert.throws(() => parseFilters([{ name: 'x', sport: 'run:basketball' }]));
  assert.throws(() => parseFilters([{ name: 'x' }]), /at least/);
  assert.throws(() => parseFilters([{ name: '', sport: 'run' }]));
});

test('habits and your next run need 4 runs each way and only count logged days', async () => {
  const { habitRunEffects } = await import('../server/analysis.js');
  const HABITS = [{ key: 'alcohol', label: 'Alcohol', kind: 'count', on: 1 }, { key: 'stretching', label: 'Stretching', kind: 'flag' }];
  const date = (n) => `2026-11-${String(n).padStart(2, '0')}`;
  const acts = []; const journal = {};
  for (let n = 2; n <= 17; n++) {
    const drink = n % 2 === 0;
    journal[date(n - 1)] = drink ? { alcohol: 2 } : {};
    acts.push({ sport: 'run', local_date: date(n), distance_m: 8000, duration_s: drink ? 2800 : 2600, avg_hr: 150 });
  }
  const rows = habitRunEffects(acts, journal, HABITS);
  assert.equal(rows.length, 1, 'stretching was never logged, so it has no runs');
  assert.equal(rows[0].key, 'alcohol');
  assert.ok(rows[0].efficiency_pct < 0 && rows[0].pace_diff_s > 0, JSON.stringify(rows[0]));
  assert.deepEqual(habitRunEffects(acts, null, HABITS), []);
  assert.deepEqual(habitRunEffects(acts.slice(0, 5), journal, HABITS), []);
});
