import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAppleExport, createScanner } from '../public/apple-health.js';
import { makeZip, SAMPLE_EXPORT_XML } from './helpers.js';

function check(r) {
  const d = r.daily.find((x) => x.date === '2026-12-01');
  // Watch (3200) and iPhone (3000) counted the same walk; take the larger, never the sum.
  assert.equal(d.steps, 3200);
  assert.equal(d.resting_hr, 52);
  assert.equal(d.hrv_sdnn, 45);
  assert.equal(d.weight_kg, 74.8);
  // Watch: 23:30-06:30 merged (InBed ignored) = 7h; Phone: 6h -> 7h
  assert.equal(d.sleep_s, 7 * 3600);
  const run = r.workouts.find((w) => w.type === 'HKWorkoutActivityTypeRunning');
  assert.equal(run.source_name, "Jane's Apple Watch");
  assert.equal(Math.round(run.distance_m), 4989);
  assert.equal(run.kcal, 320);
  assert.equal(run.avg_hr, 151);
  assert.equal(run.elevation_m, 45);
  assert.equal(run.duration_s, 1800);
  const ride = r.workouts.find((w) => w.type === 'HKWorkoutActivityTypeCycling');
  assert.equal(ride.distance_m, 30000);
  assert.equal(ride.kcal, 600);
}

test('parses export.zip on the device', async () => {
  const zip = new Blob([makeZip({ 'apple_health_export/export_cda.xml': '<x/>', 'apple_health_export/export.xml': SAMPLE_EXPORT_XML })]);
  const progress = [];
  const r = await parseAppleExport(zip, { since: '2025-01-01', onProgress: (p) => progress.push(p) });
  check(r);
  assert.equal(r.workouts.length, 2, 'the 2020 workout is filtered by since');
  assert.equal(progress.at(-1), 1);
});

test('a cut-off zip says what is wrong and what to do', async () => {
  const zip = makeZip({ 'apple_health_export/export.xml': SAMPLE_EXPORT_XML });
  await assert.rejects(parseAppleExport(new Blob([zip.subarray(0, zip.length - 40)])), /incomplete.*choose export\.xml/);
});

test('parses a bare export.xml', async () => {
  const r = await parseAppleExport(new Blob([SAMPLE_EXPORT_XML]));
  check(r);
  assert.equal(r.workouts.length, 3);
});

test('scanner copes with any chunk boundary', () => {
  for (const size of [1, 2, 3, 7, 64, 1000]) {
    const seen = [];
    const s = createScanner({ wants: () => true, onTag: (n, a) => seen.push([n, a.type || a.workoutActivityType || '']), onClose: () => {} });
    for (let i = 0; i < SAMPLE_EXPORT_XML.length; i += size) s.push(SAMPLE_EXPORT_XML.slice(i, i + size));
    s.end();
    assert.equal(seen.filter(([n]) => n === 'Record').length, 13, `chunk ${size}`);
    assert.equal(seen.filter(([n]) => n === 'Workout').length, 3, `chunk ${size}`);
  }
});

test('entity tricks are not expanded', async () => {
  const evil = `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY xxe SYSTEM "file:///etc/passwd">]>
<HealthData><Workout workoutActivityType="&b;&xxe;" startDate="2026-01-01 10:00:00 +0000" endDate="2026-01-01 11:00:00 +0000" duration="60" durationUnit="min"/></HealthData>`;
  const r = await parseAppleExport(new Blob([evil]));
  assert.equal(r.workouts[0].type, '&b;&xxe;');
});

test('Health Auto Export payloads are read: units converted, days added up, food and blood pressure kept', async () => {
  const { normalizeApplePayload } = await import('../server/apple.js');
  const n = normalizeApplePayload({ data: {
    metrics: [
      { name: 'step_count', units: 'count', data: [{ date: '2026-12-05 08:00:00 -0600', qty: 1000 }, { date: '2026-12-05 09:00:00 -0600', qty: 500 }] },
      { name: 'weight_body_mass', units: 'lb', data: [{ date: '2026-12-05 00:00:00 -0600', qty: 220 }] },
      { name: 'resting_heart_rate', units: 'count/min', data: [{ date: '2026-12-05 00:00:00 -0600', qty: 45 }] },
      { name: 'sleep_analysis', units: 'hr', data: [{ date: '2026-12-05 00:00:00 -0600', totalSleep: 7.5, deep: 1 }] },
      { name: 'dietary_energy', units: 'kcal', data: [{ date: '2026-12-05 00:00:00 -0600', qty: 1800 }] },
      { name: 'protein', units: 'g', data: [{ date: '2026-12-05 00:00:00 -0600', qty: 120 }] },
      { name: 'blood_pressure', units: 'mmHg', data: [{ date: '2026-12-05 00:00:00 -0600', systolic: 120, diastolic: 80 }] },
      { name: 'toothbrushing', units: 's', data: [{ date: '2026-12-05 00:00:00 -0600', qty: 115 }] },
    ],
    workouts: [{ name: 'Outdoor Run', start: '2026-12-05 07:00:00 -0600', end: '2026-12-05 07:30:00 -0600', duration: 1800, distance: { qty: 3, units: 'mi' }, avgHeartRate: { qty: 150, units: 'bpm' }, activeEnergyBurned: { qty: 300, units: 'kcal' }, source: { name: 'Strava' } }],
  } });
  const day = Object.fromEntries(n.daily.map((d) => [d.metric, d.value]));
  assert.deepEqual([day.steps, day.sleep_s, day.resting_hr, day.intake_kcal, day.protein_g], [1500, 27000, 45, 1800, 120]);
  assert.ok(Math.abs(day.weight_kg - 99.79) < 0.01);
  assert.equal(n.rejected, 1, 'toothbrushing is not kept, and says so');
  assert.deepEqual(n.bp, [{ date: '2026-12-05', time: null, systolic: 120, diastolic: 80, pulse: null }]);
  const w = n.activities[0].rec;
  assert.deepEqual([w.sport, w.duration_s, Math.round(w.distance_m), w.avg_hr, w.kcal, w.origin], ['run', 1800, 4828, 150, 300, 'Strava']);
});

test('workout names with spaces, as Health Auto Export writes them, land in the right sport', async () => {
  const { normalizeSport } = await import('../server/sports.js');
  const want = { 'Core Training': 'strength', 'High Intensity Interval Training': 'cardio', 'Mixed Cardio': 'cardio', 'Stair Climbing': 'cardio', 'Mind and Body': 'yoga', Barre: 'yoga', Kickboxing: 'cardio', 'Table Tennis': 'ball', 'Outdoor Run': 'run', Other: 'other' };
  for (const [name, sport] of Object.entries(want)) assert.equal(normalizeSport(name), sport, name);
});

test('a Health Auto Export workout route becomes its own Apple Health track, with heart rate along it', async () => {
  const { normalizeApplePayload } = await import('../server/apple.js');
  const route = [0, 60, 120, 180].map((s, i) => ({ latitude: 43.5 + i * 0.001, longitude: -110.8, altitude: 2000 + i * 5, timestamp: `2026-12-05 08:0${i}:00 -0700` }));
  const out = normalizeApplePayload({ data: { metrics: [], workouts: [{ name: 'Outdoor Run', start: '2026-12-05 08:00:00 -0700', end: '2026-12-05 08:30:00 -0700', duration: 1800, distance: { qty: 3, units: 'mi' }, route, heartRateData: [{ date: '2026-12-05 08:00:30 -0700', Min: 120, Avg: 150, Max: 160 }] }] } });
  assert.equal(out.activities.length, 1);
  assert.equal(out.tracks.length, 1);
  assert.equal(out.tracks[0].external_id, out.activities[0].external_id);
  const pts = out.tracks[0].track.points;
  assert.equal(pts.length, 4);
  assert.deepEqual([pts[1][1], pts[1][2], pts[1][4], pts[1][5]], [43.501, -110.8, 2005, 150]);
  assert.ok(pts[3][3] > 300, 'distance is worked out from the positions');
  // No route sent means no track, and a bad position is skipped.
  assert.equal(normalizeApplePayload({ data: { workouts: [{ name: 'Run', start: '2026-12-05 08:00:00 -0700', end: '2026-12-05 08:30:00 -0700' }] } }).tracks.length, 0);
});
