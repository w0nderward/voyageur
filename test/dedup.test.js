import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { normalizeApplePayload } from '../server/apple.js';
import { mapActivity, mapDaily } from '../server/garmin.js';

function setup() {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','s',0), (2,'i','t',0)").run();
  return { db, store: createStore(db) };
}
const P = ['garmin', 'apple'];

const garminRun = {
  activityId: 111, activityName: 'Evening Run', startTimeLocal: '2026-12-01 17:00:05', startTimeGMT: '2026-12-01 23:00:05',
  activityType: { typeKey: 'running' }, distance: 5012.3, duration: 1795, elapsedDuration: 1800, elevationGain: 44, averageHR: 150, calories: 330,
};
// The same run as it lands in Apple Health (Garmin Connect writes it there, or the Watch also recorded it).
const appleRun = {
  workouts: [{ type: 'HKWorkoutActivityTypeRunning', start: '2026-12-01 17:00:00 -0600', end: '2026-12-01 17:30:00 -0600', distance_m: 4989, kcal: 320, avg_hr: 151, source_name: 'Connect' }],
};

test('Garmin then Apple: one activity, Garmin values win', () => {
  const { db, store } = setup();
  store.ingest(1, 'garmin', P, { activities: [mapActivity(garminRun)] });
  const c = store.ingest(1, 'apple', P, normalizeApplePayload(appleRun));
  assert.equal(c.merged, 1);
  const rows = db.prepare('SELECT * FROM activities').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].distance_m, 5012.3);
  assert.equal(rows[0].name, 'Evening Run');
  assert.equal(rows[0].sources, 'garmin,apple');
});

test('Apple then Garmin: still one activity, and re-syncing changes nothing', () => {
  const { db, store } = setup();
  store.ingest(1, 'apple', P, normalizeApplePayload(appleRun));
  store.ingest(1, 'garmin', P, { activities: [mapActivity(garminRun)] });
  store.ingest(1, 'garmin', P, { activities: [mapActivity(garminRun)] });
  const again = store.ingest(1, 'apple', P, normalizeApplePayload(appleRun));
  assert.equal(again.updated, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activity_sources').get().n, 2);
  assert.equal(db.prepare('SELECT distance_m FROM activities').get().distance_m, 5012.3);
});

test('Apple Watch + Garmin Connect copies inside Apple Health also collapse', () => {
  const { db, store } = setup();
  const both = { workouts: [appleRun.workouts[0], { ...appleRun.workouts[0], start: '2026-12-01 17:00:40 -0600', end: '2026-12-01 17:29:50 -0600', source_name: "Jane's Apple Watch" }] };
  store.ingest(1, 'garmin', P, { activities: [mapActivity(garminRun)] });
  store.ingest(1, 'apple', P, normalizeApplePayload(both));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 1);
});

test('different sessions stay separate; users are isolated', () => {
  const { db, store } = setup();
  store.ingest(1, 'garmin', P, { activities: [mapActivity(garminRun), mapActivity({ ...garminRun, activityId: 112, startTimeGMT: '2026-12-02 23:00:05', startTimeLocal: '2026-12-02 17:00:05' })] });
  // A ride at the same time as the run is not merged with it.
  store.ingest(1, 'apple', P, normalizeApplePayload({ workouts: [{ ...appleRun.workouts[0], type: 'HKWorkoutActivityTypeCycling' }] }));
  store.ingest(2, 'apple', P, normalizeApplePayload(appleRun));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities WHERE user_id=1').get().n, 3);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities WHERE user_id=2').get().n, 1);
});

test('two Garmin activities back to back are never merged', () => {
  const { db, store } = setup();
  const a = mapActivity(garminRun);
  const b = mapActivity({ ...garminRun, activityId: 113, startTimeGMT: '2026-12-01 23:01:00' });
  store.ingest(1, 'garmin', P, { activities: [a, b] });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 2);
});

test('daily values: one source per day, never summed; priority switch works', () => {
  const { store } = setup();
  store.ingest(1, 'garmin', P, { daily: mapDaily('daily', [{ calendarDate: '2026-12-01', totalSteps: 9000, restingHeartRate: 50 }]) });
  store.ingest(1, 'apple', P, normalizeApplePayload({ daily: [{ date: '2026-12-01', steps: 9500, resting_hr: 52 }, { date: '2026-12-02', steps: 4000 }] }));
  let d = store.daily(1, '2026-12-01', '2026-12-31', P);
  assert.deepEqual(d['2026-12-01'].steps, { value: 9000, source: 'garmin' });
  assert.deepEqual(d['2026-12-02'].steps, { value: 4000, source: 'apple' });
  d = store.daily(1, '2026-12-01', '2026-12-31', ['apple', 'garmin']);
  assert.equal(d['2026-12-01'].steps.value, 9500);
});

test('deleting a source keeps the other source data', () => {
  const { db, store } = setup();
  store.ingest(1, 'garmin', P, { activities: [mapActivity(garminRun)] });
  store.ingest(1, 'apple', P, normalizeApplePayload(appleRun));
  store.deleteSource(1, 'garmin', P);
  const rows = db.prepare('SELECT * FROM activities').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sources, 'apple');
  assert.equal(rows[0].distance_m, 4989);
});

test('Garmin daily mappers read nested and flat shapes', () => {
  assert.deepEqual(mapDaily('weight', { dateWeightList: [{ calendarDate: '2026-12-01', weight: 74800 }] }), [{ date: '2026-12-01', metric: 'weight_kg', value: 74.8 }]);
  assert.deepEqual(mapDaily('sleep', [{ calendarDate: '2026-12-01', dailySleepDTO: { sleepTimeSeconds: 25200 } }]), [{ date: '2026-12-01', metric: 'sleep_s', value: 25200 }]);
  assert.deepEqual(mapDaily('hrv', { hrvSummaries: [{ calendarDate: '2026-12-01', lastNightAvg: 48 }] }), [{ date: '2026-12-01', metric: 'hrv_rmssd', value: 48 }]);
  assert.deepEqual(mapDaily('daily', [{ calendarDate: '2026-12-01', heartRate: { restingValue: 49 }, stress: { avgLevel: -1 } }]), [{ date: '2026-12-01', metric: 'resting_hr', value: 49 }]);
});

test('Apple payload validation rejects junk', () => {
  const r = normalizeApplePayload({
    workouts: [{ start: 'yesterday', end: 'today' }, { start: '2026-12-01T10:00:00Z', end: '2026-12-01T09:00:00Z' }, { start: '2026-12-01T10:00:00Z', end: '2026-12-01T11:00:00Z', distance_m: -5, type: '<script>' }],
    daily: [{ date: '2026-13-45', steps: 10 }, { date: '2026-12-01', steps: 1e9 }],
    metrics: [{ type: 'sleep_hours', date: '2026-12-01T00:00:00-06:00', value: 7.5 }, { type: 'nope', date: '2026-12-01', value: 1 }],
  });
  assert.equal(r.activities.length, 1);
  assert.equal(r.activities[0].rec.distance_m, null);
  assert.equal(r.activities[0].rec.sport, 'other');
  assert.deepEqual(r.daily, [{ date: '2026-12-01', metric: 'sleep_s', value: 27000 }]);
  assert.equal(r.rejected, 5);
  assert.throws(() => normalizeApplePayload({ workouts: new Array(5001).fill({}) }), /Too many/);
});

test('Apple payload accepts lists the way Shortcuts sends them', () => {
  const m = { type: 'steps', date: '2026-12-02', value: 8000 };
  for (const metrics of [[[m]], m, JSON.stringify([m])]) {
    assert.deepEqual(normalizeApplePayload({ metrics }).daily, [{ date: '2026-12-02', metric: 'steps', value: 8000 }]);
  }
  assert.throws(() => normalizeApplePayload({ metrics: 'metrics' }), /must be an array/);
});

test('a recording left running can be taken out, freeing the workouts it swallowed', () => {
  const { db, store } = setup();
  const rec = (day, hour, minutes) => {
    const start = Date.parse(`2026-12-0${day}T${hour}:00:00Z`) / 1000;
    return { start_utc: start, end_utc: start + minutes * 60, local_date: `2026-12-0${day}`, sport: 'strength', duration_s: minutes * 60 };
  };
  const add = (external_id, r) => store.ingest(1, 'apple', P, { activities: [{ external_id, rec: r }] });
  add('long', rec(1, '10', 2868));
  add('a', rec(1, '12', 80));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 2, 'very different lengths stay apart');
  // As an earlier version left it: everything glued onto the long one.
  add('b', rec(1, '12', 83));
  add('c', rec(2, '09', 18));
  const glued = db.prepare("SELECT activity_id FROM activity_sources WHERE external_id = 'long'").get().activity_id;
  db.prepare('UPDATE activity_sources SET activity_id = ?').run(glued);
  db.prepare('DELETE FROM activities WHERE id != ?').run(glued);
  const link = db.prepare("SELECT id FROM activity_sources WHERE external_id = 'long'").get().id;
  assert.equal(store.removeRecording(2, glued, link, P), null);
  assert.deepEqual(store.removeRecording(1, glued, link, P), { separated: 1 });
  const shown = () => db.prepare('SELECT duration_s / 60 AS m FROM activities WHERE hidden = 0 ORDER BY start_utc').all().map((x) => x.m);
  assert.deepEqual(shown(), [83, 18]);
  add('long', rec(1, '10', 2868));
  assert.deepEqual(shown(), [83, 18], 'syncing does not bring it back');
});

test('a Shortcut that sends an empty list, empty text or nothing is not an error', () => {
  for (const empty of ['', '  ', null, []]) {
    const n = normalizeApplePayload({ metrics: empty, bp: empty, daily: empty, workouts: empty });
    assert.deepEqual([n.activities.length, n.daily.length, n.bp.length, n.rejected], [0, 0, 0, 0]);
  }
  assert.throws(() => normalizeApplePayload({ metrics: 5 }), /metrics must be an array/);
});

test('a Shortcut list sent as text of joined objects is still read', () => {
  const one = '{"systolic":"138","diastolic":"71","time":"13:51","date":"2026-12-07"}';
  const two = '{"systolic":"120","diastolic":"80","time":"08:00","date":"2026-12-06"}';
  for (const bp of [one + two, one + '\n' + two, one + ',' + two, '[' + one + ',' + two + ']']) {
    const out = normalizeApplePayload({ bp });
    assert.equal(out.bp.length, 2);
    assert.equal(out.bp[0].systolic, 138);
  }
});

test('each source keeps its own route, and the Apple one never replaces the Garmin one', () => {
  const { db, store } = setup();
  const sport = { start_utc: 1000, end_utc: 2800, local_date: '2026-12-05', sport: 'run', duration_s: 1800, distance_m: 5000 };
  store.ingest(1, 'garmin', P, { activities: [{ external_id: 'g1', rec: sport }] });
  const norm = normalizeApplePayload({ workouts: [{ type: 'Running', start: '1970-01-01T00:16:40Z', end: '1970-01-01T00:46:40Z' }] });
  store.ingest(1, 'apple', P, norm);
  const id = db.prepare('SELECT id FROM activities WHERE user_id = 1').get().id;
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activity_sources WHERE activity_id = ?').get(id).n, 2, 'both recordings joined one activity');
  const garmin = { points: [[0, 43.5, -110.8, 0, 2000, 140], [60, 43.51, -110.8, 1000, 2010, 141]], efforts: {} };
  const apple = { points: [[0, 43.5, -110.8, 0, null, null], [60, 43.52, -110.8, 2000, null, null]], efforts: {} };
  assert.ok(store.addSourceTrack(1, id, 'garmin', garmin));
  assert.ok(!store.addSourceTrack(2, id, 'garmin', garmin), "not someone else's activity");
  assert.ok(store.addAppleRoute(1, norm.activities[0].external_id, apple));
  const got = store.activity(1, id);
  assert.deepEqual(Object.keys(got.tracks).sort(), ['apple', 'garmin']);
  assert.equal(got.tracks.garmin.points[1][4], 2010, 'Garmin keeps its own altitude');
  assert.equal(got.tracks.apple.points[1][3], 2000);
});

test('Health exercise-time minutes are not workouts, and old ones are cleared with their stray distance', () => {
  const { db, store } = setup();
  const minute = (m) => ({ type: 'Exercise Time', start: `2026-12-01 18:0${m}:00 -0600`, end: `2026-12-01 18:0${m + 1}:00 -0600`, distance_m: 1609.344 });
  const n = normalizeApplePayload({ workouts: [minute(0), minute(1)] });
  assert.equal(n.activities.length, 0);
  assert.equal(n.rejected, 2);
  // Rows stored before the fix: a strength workout from Garmin with three minutes and a mile stuck to it, plus a run of minutes alone.
  store.ingest(1, 'garmin', P, { activities: [mapActivity({ activityId: 9, startTimeLocal: '2026-12-01 18:00:00', startTimeGMT: '2026-12-02 00:00:00', activityType: { typeKey: 'strength_training' }, duration: 1800, elapsedDuration: 1800 })] });
  const old = (m, ext) => ({ start_utc: 1796169600 + m * 60, end_utc: 1796169660 + m * 60, local_date: '2026-12-01', local_time: '18:00', sport: 'other', sport_raw: 'Exercise Time', distance_m: 1609.344, duration_s: 60 });
  for (let m = 0; m < 3; m++) store.ingest(1, 'apple', P, { activities: [{ external_id: `aw_${m}`, rec: old(m) }] });
  // Minutes this short are no longer matched to a workout, so put them together as they were back then.
  const ids = db.prepare("SELECT id FROM activities ORDER BY sport = 'strength' DESC, id").all().map((r) => r.id);
  store.merge(1, ids, P);
  store.ingest(1, 'apple', P, { activities: [{ external_id: 'aw_far', rec: { ...old(0), start_utc: 1796000000, end_utc: 1796000060, local_date: '2026-11-29' } }] });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM activities").get().n, 2);
  assert.equal(store.dropNonWorkouts(() => P, (t) => /^exercise time$/i.test(t)), 4);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 1);
  assert.equal(db.prepare("SELECT distance_m FROM activities WHERE sport = 'strength'").get().distance_m, null);
});

// Garmin's total for a resort day counts the lift rides; the Apple Watch counts only the runs.
const garminSki = {
  activityId: 211, activityName: 'Welch Village Ski and Snowboard', startTimeLocal: '2026-12-11 19:41:00', startTimeGMT: '2026-12-12 01:41:00',
  activityType: { typeKey: 'resort_skiing_snowboarding_ws' }, distance: 2253, duration: 1214, elapsedDuration: 1214,
};
const appleSki = {
  workouts: [{ type: 'HKWorkoutActivityTypeDownhillSkiing', start: '2026-12-11 19:41:00 -0600', end: '2026-12-11 20:01:14 -0600', distance_m: 1271, source_name: "Matt's Apple Watch" }],
};

test('a resort ski day takes the run distance, not Garmin\'s total with the lift rides', () => {
  for (const order of [['garmin', 'apple'], ['apple', 'garmin']]) {
    const { db, store } = setup();
    for (const s of order) store.ingest(1, s, P, s === 'garmin' ? { activities: [mapActivity(garminSki)] } : normalizeApplePayload(appleSki));
    const row = db.prepare('SELECT distance_m, name, sources FROM activities').get();
    assert.equal(row.distance_m, 1271);
    assert.equal(row.name, 'Welch Village Ski and Snowboard');
    assert.equal(row.sources, 'garmin,apple');
  }
});

test('a ski day from Garmin alone keeps Garmin\'s distance, and other sports still take Garmin first', () => {
  const { db, store } = setup();
  store.ingest(1, 'garmin', P, { activities: [mapActivity(garminSki)] });
  assert.equal(db.prepare('SELECT distance_m FROM activities').get().distance_m, 2253);
  const xc = { ...garminSki, activityId: 212, startTimeGMT: '2026-12-13 01:41:00', startTimeLocal: '2026-12-12 19:41:00', activityType: { typeKey: 'cross_country_skiing_ws' } };
  store.ingest(1, 'garmin', P, { activities: [mapActivity(xc)] });
  store.ingest(1, 'apple', P, normalizeApplePayload({ workouts: [{ ...appleSki.workouts[0], type: 'HKWorkoutActivityTypeCrossCountrySkiing', start: '2026-12-12 19:41:00 -0600', end: '2026-12-12 20:01:14 -0600' }] }));
  assert.equal(db.prepare('SELECT distance_m FROM activities WHERE local_date = ?').get('2026-12-12').distance_m, 2253);
});

test('a ski day stored before the fix is put right when the server starts', () => {
  const { db, store } = setup();
  store.ingest(1, 'garmin', P, { activities: [mapActivity(garminSki)] });
  store.ingest(1, 'apple', P, normalizeApplePayload(appleSki));
  db.prepare('UPDATE activities SET distance_m = 2253').run();
  assert.equal(store.refreshSkiDistances(() => P), 1);
  assert.equal(db.prepare('SELECT distance_m FROM activities').get().distance_m, 1271);
});
