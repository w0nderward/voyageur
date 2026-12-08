import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createStore, priorityOf } from '../server/store.js';
import { makeSealer } from '../server/security.js';
import { mapActivity } from '../server/garmin.js';
import { createProviders, mapStrava, mapOuraWorkout, mapOuraDaily, mapGoogleExercise, mapGoogleDaily, mapPolarExercise } from '../server/providers.js';

const cfg = { appUrl: 'https://voyageur.test', garminHistoryDays: 30, garminSyncHours: 0 };
const quiet = { info() {}, warn() {}, error() {} };

function setup(fetchImpl) {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','s',0)").run();
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (2,'i','t',0)").run();
  const store = createStore(db);
  const providers = createProviders({ cfg, db, store, sealer: makeSealer(Buffer.alloc(32, 7)), log: quiet, priorityFor: () => priorityOf({}), fetchImpl });
  return { db, store, providers };
}
const idle = async (p, k = 'strava') => { while (p.isRunning(1, k)) await new Promise((r) => setTimeout(r, 5)); };
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });

const stravaRun = { id: 9001, name: 'Evening Run', sport_type: 'Run', start_date: '2026-12-01T23:00:03Z', start_date_local: '2026-12-01T17:00:03Z', moving_time: 1790, elapsed_time: 1800, distance: 5010, total_elevation_gain: 43, average_heartrate: 149.6 };
const garminRun = { activityId: 111, activityName: 'Evening Run', startTimeLocal: '2026-12-01 17:00:05', startTimeGMT: '2026-12-01 23:00:05', activityType: { typeKey: 'running' }, distance: 5012.3, duration: 1795, elapsedDuration: 1800, elevationGain: 44, averageHR: 150, calories: 330 };

test('Strava activities map to Voyageur records', () => {
  const a = mapStrava(stravaRun);
  assert.equal(a.external_id, 'st_9001');
  assert.equal(a.rec.sport, 'run');
  assert.equal(a.rec.local_date, '2026-12-01');
  assert.equal(a.rec.local_time, '17:00');
  assert.equal(a.rec.distance_m, 5010);
  assert.equal(mapStrava({ id: 1, start_date: 'nope' }), null);
  assert.equal(mapStrava({ id: 2, sport_type: 'WeightTraining', start_date: '2026-12-01T10:00:00Z', elapsed_time: 3000 }).rec.sport, 'strength');
});

test('A Strava copy of a Garmin run is one activity, not two', () => {
  const { db, store } = setup();
  const P = priorityOf({});
  store.ingest(1, 'garmin', P, { activities: [mapActivity(garminRun)] });
  const c = store.ingest(1, 'strava', P, { activities: [mapStrava(stravaRun)] });
  assert.equal(c.merged, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activities').get().n, 1);
  assert.equal(db.prepare('SELECT sources FROM activities').get().sources, 'garmin,strava');
});

test('Oura workouts and daily values map', () => {
  const w = mapOuraWorkout({ id: 'abc', activity: 'running', calories: 300, distance: 5000, start_datetime: '2026-12-01T17:00:00-06:00', end_datetime: '2026-12-01T17:30:00-06:00', label: null });
  assert.equal(w.rec.sport, 'run');
  assert.equal(w.rec.duration_s, 1800);
  assert.equal(w.rec.local_date, '2026-12-01');
  const d = mapOuraDaily('sleep', [
    { day: '2026-12-02', type: 'long_sleep', total_sleep_duration: 27000, average_hrv: 52, lowest_heart_rate: 48 },
    { day: '2026-12-02', type: 'late_nap', total_sleep_duration: 1800 },
  ]);
  assert.deepEqual(d.find((x) => x.metric === 'sleep_s'), { date: '2026-12-02', metric: 'sleep_s', value: 28800 });
  assert.equal(d.find((x) => x.metric === 'hrv_rmssd').value, 52);
  assert.equal(d.find((x) => x.metric === 'resting_hr').value, 48);
  assert.equal(mapOuraDaily('activity', [{ day: '2026-12-02', steps: 9000 }])[0].value, 9000);
});

test('Google Health exercise and daily values map', () => {
  const e = mapGoogleExercise({
    name: 'users/me/dataTypes/exercise/dataPoints/77',
    exercise: { interval: { startTime: '2026-12-01T23:00:00Z', endTime: '2026-12-01T23:30:00Z', startUtcOffset: '-21600s' }, exerciseType: 'RUNNING', activeDuration: '1750s',
      metricsSummary: { caloriesKcal: 310, distanceMillimeters: 5000000, averageHeartRateBeatsPerMinute: '151', elevationGainMillimeters: 40000 } },
  });
  assert.equal(e.external_id, 'gh_77');
  assert.equal(e.rec.sport, 'run');
  assert.equal(e.rec.local_date, '2026-12-01');
  assert.equal(e.rec.local_time, '17:00');
  assert.equal(e.rec.distance_m, 5000);
  assert.equal(e.rec.elevation_m, 40);
  assert.equal(e.rec.avg_hr, 151);
  assert.equal(e.rec.duration_s, 1750);
  assert.equal(mapGoogleDaily('steps', [{ civilStartTime: { date: { year: 2026, month: 12, day: 2 } }, steps: { countSum: '8430' } }])[0].value, 8430);
  const s = mapGoogleDaily('sleep', [{ sleep: { interval: { endTime: '2026-12-02T13:00:00Z', endUtcOffset: '-21600s' }, metadata: { nap: false }, summary: { minutesAsleep: '420' } } }]);
  assert.deepEqual(s[0], { date: '2026-12-02', metric: 'sleep_s', value: 25200 });
  assert.equal(mapGoogleDaily('resting', [{ dailyRestingHeartRate: { date: { year: 2026, month: 12, day: 2 }, beatsPerMinute: '55' } }])[0].value, 55);
  assert.equal(mapGoogleDaily('weight', [{ weight: { sampleTime: { physicalTime: '2026-12-02T14:00:00Z', utcOffset: '-21600s' }, weightGrams: 80500 } }])[0].value, 80.5);
});

test('Connecting Strava: sealed credentials, sign-in link, token exchange, sync', async () => {
  const calls = [];
  const { db, providers } = setup(async (url, opts = {}) => {
    calls.push([String(url), opts.method || 'GET', opts.body]);
    if (String(url).startsWith('https://www.strava.com/oauth/token')) return json({ access_token: 'ACCESS-TOKEN-XYZ', refresh_token: 'RT', expires_at: Math.floor(Date.now() / 1000) + 3600 });
    if (String(url).includes('/athlete/activities')) return json(String(url).includes('page=1') ? [stravaRun] : []);
    throw new Error(`unexpected ${url}`);
  });
  assert.equal(providers.listFor(1).find((p) => p.key === 'strava').configured, false);
  assert.throws(() => providers.startAuth(1, 'strava'), /own Strava app/);
  providers.setApp('strava', 'client123', 'secret456', 1);
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM meta').all()).includes('secret456'), false, 'the secret is stored sealed');
  const link = new URL(providers.startAuth(1, 'strava'));
  assert.equal(link.origin + link.pathname, 'https://www.strava.com/oauth/authorize');
  assert.equal(link.searchParams.get('client_id'), 'client123');
  assert.equal(link.searchParams.get('redirect_uri'), 'https://voyageur.test/api/oauth/strava/callback');
  const state = link.searchParams.get('state');
  await assert.rejects(() => providers.finishAuth(2, 'strava', state, 'code'), /expired/, 'another person cannot finish this sign-in');
  const again = new URL(providers.startAuth(1, 'strava')).searchParams.get('state');
  await providers.finishAuth(1, 'strava', again, 'the-code');
  await idle(providers);
  assert.equal(db.prepare('SELECT tokens_enc FROM provider_accounts').get().tokens_enc.includes('ACCESS-TOKEN-XYZ'), false, 'tokens are sealed');
  const r = await providers.syncUser(1, 'strava', { full: true });
  assert.equal(r.ok, true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM activity_sources WHERE source = 'strava'").get().n, 1);
  const me = providers.listFor(1).find((p) => p.key === 'strava');
  assert.equal(me.connected, true);
  assert.equal(me.status, 'ok');
  assert.ok(calls.some(([u, m, b]) => u.includes('oauth/token') && m === 'POST' && String(b).includes('grant_type=authorization_code') && String(b).includes('the-code')));
  providers.disconnect(1, 'strava', { purge: true });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activity_sources').get().n, 0);
  assert.equal(providers.listFor(1).find((p) => p.key === 'strava').connected, false);
});

test('An expired token is refreshed, and a refused sign-in asks to connect again', async () => {
  let refreshed = 0;
  let mode = 'ok';
  const { db, providers } = setup(async (url, opts = {}) => {
    if (String(url).includes('oauth/token')) {
      if (String(opts.body).includes('refresh_token')) { refreshed++; return json({ access_token: 'AT2', refresh_token: 'RT2', expires_at: Math.floor(Date.now() / 1000) + 3600 }); }
      return json({ access_token: 'AT', refresh_token: 'RT', expires_at: 1 });
    }
    if (mode === 'deny') return json({ message: 'Authorization Error' }, 401);
    return json([]);
  });
  providers.setApp('strava', 'c', 's', 1);
  await providers.finishAuth(1, 'strava', new URL(providers.startAuth(1, 'strava')).searchParams.get('state'), 'x');
  await idle(providers);
  await providers.syncUser(1, 'strava');
  assert.ok(refreshed >= 1, 'the old token was refreshed before use');
  mode = 'deny';
  const r = await providers.syncUser(1, 'strava');
  assert.equal(r.ok, false);
  assert.equal(db.prepare('SELECT status FROM provider_accounts').get().status, 'auth_error');
});

test('Polar exercises map, and connecting registers the person with Basic client sign-in', async () => {
  const e = mapPolarExercise({ id: 'ab12', start_time: '2026-12-01T17:00:00', start_time_utc_offset: -360, duration: 'PT29M55.5S', distance: 5003.4, calories: 321, heart_rate: { average: 150, maximum: 170 }, sport: 'RUNNING', detailed_sport_info: 'TRAIL_RUNNING' });
  assert.equal(e.external_id, 'po_ab12');
  assert.equal(e.rec.sport, 'run');
  assert.equal(e.rec.start_utc, Date.parse('2026-12-01T23:00:00Z') / 1000);
  assert.equal(e.rec.local_date, '2026-12-01');
  assert.equal(e.rec.local_time, '17:00');
  assert.equal(e.rec.duration_s, 1795.5);
  assert.equal(e.rec.avg_hr, 150);
  const calls = [];
  const { db, providers } = setup(async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    if (String(url).includes('polarremote.com')) return json({ access_token: 'POLAR-TOKEN-XYZ', token_type: 'bearer', expires_in: 315359999, x_user_id: 42 });
    if (String(url).endsWith('/v3/users')) return json({}, 200);
    if (String(url).endsWith('/v3/exercises')) return json([{ id: 'ab12', start_time: new Date().toISOString().slice(0, 19), start_time_utc_offset: 0, duration: 'PT30M', sport: 'RUNNING' }]);
    throw new Error(`unexpected ${url}`);
  });
  providers.setApp('polar', 'pid', 'psecret', 1);
  const link = new URL(providers.startAuth(1, 'polar'));
  assert.equal(link.origin + link.pathname, 'https://flow.polar.com/oauth2/authorization');
  await providers.finishAuth(1, 'polar', link.searchParams.get('state'), 'abc');
  await idle(providers, 'polar');
  const token = calls.find((c) => c.url.includes('polarremote.com'));
  assert.equal(token.opts.headers.Authorization, `Basic ${Buffer.from('pid:psecret').toString('base64')}`);
  assert.equal(String(token.opts.body).includes('client_secret'), false, 'the secret goes in the Basic header only');
  assert.ok(calls.some((c) => c.url.endsWith('/v3/users') && c.opts.method === 'POST' && c.opts.headers.Authorization === 'Bearer POLAR-TOKEN-XYZ'), 'registered with Polar');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM activity_sources WHERE source = 'polar'").get().n, 1);
});

test('Each person has their own Strava, Oura and Polar app; Google Health is shared', () => {
  const { db, providers } = setup(async () => { throw new Error('no network'); });
  providers.setApp('oura', 'one-id', 'one-secret', 1);
  const two = providers.listFor(2).find((p) => p.key === 'oura');
  assert.equal(two.configured, false, 'one person adding an app does not set it up for anyone else');
  assert.equal(two.clientId, null);
  assert.throws(() => providers.startAuth(2, 'oura'), /own Oura app/);
  // The second person adds their own; the first person's is untouched.
  providers.setApp('oura', 'two-id', 'two-secret', 2);
  assert.equal(providers.listFor(1).find((p) => p.key === 'oura').clientId, 'one-id');
  assert.equal(providers.listFor(2).find((p) => p.key === 'oura').clientId, 'two-id');
  assert.equal(new URL(providers.startAuth(1, 'oura')).searchParams.get('client_id'), 'one-id');
  assert.equal(new URL(providers.startAuth(2, 'oura')).searchParams.get('client_id'), 'two-id');
  // Secrets are sealed for the owner: another user's id cannot open them, and they are never listed.
  const row = db.prepare('SELECT creds_enc FROM provider_apps WHERE user_id = 1 AND provider = ?').get('oura');
  assert.equal(row.creds_enc.includes('one-secret'), false);
  assert.equal(JSON.stringify(providers.listFor(1)).includes('one-secret'), false);
  // Removing one person's app leaves the other's working.
  providers.setApp('oura', '', '', 2);
  assert.equal(providers.listFor(2).find((p) => p.key === 'oura').configured, false);
  assert.equal(providers.listFor(1).find((p) => p.key === 'oura').configured, true);
  // A per-person service cannot be set up server-wide, and Google Health cannot be set per person.
  assert.throws(() => providers.setApp('strava', 'a', 'b'), /own app/);
  providers.setApp('google_health', 'g-id', 'g-secret');
  assert.equal(providers.listFor(2).find((p) => p.key === 'google_health').configured, true, 'Google Health is set up once for everyone');
  assert.equal(providers.listFor(2).find((p) => p.key === 'google_health').clientId, null, 'the shared app id is not shown to members');
});
