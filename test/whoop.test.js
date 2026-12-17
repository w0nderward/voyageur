import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { openDb } from '../server/db.js';
import { createStore, priorityOf } from '../server/store.js';
import { makeSealer } from '../server/security.js';
import { createProviders, mapWhoopWorkout, mapWhoopDaily, verifyWhoopWebhook } from '../server/providers.js';
import { coverageText, coverageOf } from '../public/providers.js';

const cfg = { appUrl: 'https://voyageur.test', garminHistoryDays: 30, garminSyncHours: 0 };
const quiet = { info() {}, warn() {}, error() {} };
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const workout = { id: '6ab1-uuid', start: '2026-12-01T22:00:00.000Z', end: '2026-12-01T22:45:00.000Z', timezone_offset: '-06:00', sport_name: 'running', score_state: 'SCORED',
  score: { strain: 12, average_heart_rate: 150, max_heart_rate: 180, kilojoule: 2092, distance_meter: 8000, altitude_gain_meter: 50 } };
const sleep = { id: 'sl-1', start: '2026-12-01T05:00:00.000Z', end: '2026-12-01T13:00:00.000Z', timezone_offset: '-06:00', nap: false, score_state: 'SCORED',
  score: { stage_summary: { total_light_sleep_time_milli: 4 * 3600e3, total_slow_wave_sleep_time_milli: 2 * 3600e3, total_rem_sleep_time_milli: 3600e3, total_awake_time_milli: 1800e3 } } };

test('a WHOOP workout maps with its own time zone and kilojoules turned into kcal', () => {
  const m = mapWhoopWorkout(workout);
  assert.equal(m.external_id, 'wh_6ab1-uuid');
  assert.equal(m.rec.local_date, '2026-12-01');
  assert.equal(m.rec.local_time, '16:00');
  assert.equal(m.rec.duration_s, 2700);
  assert.equal(m.rec.kcal, 500);
  assert.equal(m.rec.distance_m, 8000);
  assert.equal(m.rec.avg_hr, 150);
  // An unscored workout keeps its time but has no numbers.
  const pending = mapWhoopWorkout({ ...workout, score_state: 'PENDING_SCORE', score: undefined });
  assert.equal(pending.rec.kcal, null);
  assert.equal(pending.rec.duration_s, 2700);
  assert.equal(mapWhoopWorkout({ id: 'x', start: 'nope' }), null);
});

test('WHOOP sleep counts asleep time on the day you woke, skips naps; recovery lands on that day', () => {
  const nap = { ...sleep, id: 'nap', nap: true };
  const out = mapWhoopDaily('sleep', [sleep, nap, { ...sleep, id: 'u', score_state: 'UNSCORABLE', score: undefined }]);
  assert.deepEqual(out, [{ date: '2026-12-01', metric: 'sleep_s', value: 7 * 3600 }]);
  const days = new Map([['sl-1', '2026-12-01']]);
  const rec = mapWhoopDaily('recovery', [{ sleep_id: 'sl-1', score_state: 'SCORED', score: { resting_heart_rate: 48, hrv_rmssd_milli: 72.5 } }, { sleep_id: 'z', score_state: 'PENDING_SCORE' }], days);
  assert.deepEqual(rec, [{ date: '2026-12-01', metric: 'resting_hr', value: 48 }, { date: '2026-12-01', metric: 'hrv_rmssd', value: 72.5 }]);
});

test('the WHOOP webhook signature is the base64 HMAC of the timestamp and the raw body', () => {
  const raw = '{"user_id":1,"id":"sl-1","type":"sleep.updated","trace_id":"t"}';
  const ts = '1765000000000';
  const sig = createHmac('sha256', 'secret').update(ts + raw).digest('base64');
  const headers = { 'x-whoop-signature': sig, 'x-whoop-signature-timestamp': ts };
  assert.equal(verifyWhoopWebhook('secret', headers, raw), true);
  assert.equal(verifyWhoopWebhook('other', headers, raw), false);
  assert.equal(verifyWhoopWebhook('secret', headers, `${raw} `), false);
  assert.equal(verifyWhoopWebhook('secret', { 'x-whoop-signature': sig }, raw), false);
  assert.equal(verifyWhoopWebhook('secret', { ...headers, 'x-whoop-signature': 'short' }, raw), false);
});

function setup(fetchImpl) {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','s',0)").run();
  const store = createStore(db);
  const providers = createProviders({ cfg, db, store, sealer: makeSealer(Buffer.alloc(32, 7)), log: quiet, priorityFor: () => priorityOf({}), fetchImpl });
  return { db, providers };
}

test('connecting WHOOP: eight-character state, offline scope, rotating tokens, a signed webhook starts a sync', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push(String(url));
    if (String(url).includes('oauth2/token')) return json({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 });
    if (String(url).includes('/activity/workout')) return json({ records: [workout], next_token: null });
    if (String(url).includes('/activity/sleep')) return json({ records: [sleep] });
    if (String(url).includes('/recovery')) return json({ records: [{ sleep_id: 'sl-1', score_state: 'SCORED', score: { resting_heart_rate: 48, hrv_rmssd_milli: 70 } }] });
    return json({});
  };
  const { db, providers } = setup(fetchImpl);
  providers.setApp('whoop', 'cid', 'topsecret', 1);
  const auth = new URL(providers.startAuth(1, 'whoop'));
  assert.equal(auth.origin + auth.pathname, 'https://api.prod.whoop.com/oauth/oauth2/auth');
  assert.equal(auth.searchParams.get('state').length, 8);
  assert.match(auth.searchParams.get('scope'), /(^| )offline( |$)/);
  assert.match(auth.searchParams.get('scope'), /read:recovery/);
  await providers.finishAuth(1, 'whoop', auth.searchParams.get('state'), 'code');
  while (providers.isRunning(1, 'whoop')) await wait(5);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM activities").get().n, 1);
  const metrics = db.prepare("SELECT metric, value FROM daily_values WHERE source = 'whoop' ORDER BY metric").all();
  assert.deepEqual(metrics.map((r) => r.metric), ['hrv_rmssd', 'resting_hr', 'sleep_s']);
  assert.ok(providers.listFor(1).find((x) => x.key === 'whoop').webhookUrl.endsWith('/api/webhooks/whoop/1'));

  // Webhook: wrong signature is refused; a good one starts a sync, a second one right after is skipped.
  const raw = '{"type":"workout.updated"}';
  const sign = (secret) => ({ 'x-whoop-signature-timestamp': '1', 'x-whoop-signature': createHmac('sha256', secret).update(`1${raw}`).digest('base64') });
  assert.equal(providers.handleWebhook('whoop', 1, sign('wrong'), raw).status, 401);
  assert.equal(providers.handleWebhook('whoop', 2, sign('topsecret'), raw).status, 401, 'someone else has no WHOOP app here');
  assert.equal(providers.handleWebhook('strava', 1, sign('topsecret'), raw).status, 404, 'Strava has no webhook here');
  const before = calls.length;
  assert.deepEqual(providers.handleWebhook('whoop', 1, sign('topsecret'), raw), { status: 200, syncing: true });
  assert.equal(providers.handleWebhook('whoop', 1, sign('topsecret'), raw).throttled, true);
  while (providers.isRunning(1, 'whoop')) await wait(5);
  assert.ok(calls.length > before, 'the ping caused a fresh fetch');
});

test('an admin can switch a service off: no connecting, no syncing, no webhook sync; switching on restores it', async () => {
  const { providers } = setup(async (url) => (String(url).includes('oauth2/token') ? json({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 }) : json({ records: [] })));
  providers.setApp('whoop', 'cid', 'topsecret', 1);
  await providers.finishAuth(1, 'whoop', new URL(providers.startAuth(1, 'whoop')).searchParams.get('state'), 'c');
  while (providers.isRunning(1, 'whoop')) await wait(5);
  assert.equal(providers.setEnabled('whoop', false), false);
  assert.equal(providers.listFor(1).find((x) => x.key === 'whoop').enabled, false);
  assert.throws(() => providers.startAuth(1, 'whoop'), /switched off/);
  assert.deepEqual(await providers.syncUser(1, 'whoop'), { skipped: 'switched off' });
  const raw = '{}';
  const headers = { 'x-whoop-signature-timestamp': '1', 'x-whoop-signature': createHmac('sha256', 'topsecret').update(`1${raw}`).digest('base64') };
  assert.deepEqual(providers.handleWebhook('whoop', 1, headers, raw), { status: 200 });
  assert.equal(providers.listFor(1).find((x) => x.key === 'strava').enabled, true);
  assert.equal(providers.setEnabled('whoop', true), true);
  assert.doesNotThrow(() => providers.startAuth(1, 'whoop'));
});

test('the coverage line says what came in and how far back', () => {
  assert.equal(coverageText(null), '');
  assert.equal(coverageText({ activities: 0, daily: 0 }), '');
  const src = { activityRecords: { whoop: 3 }, activitySpan: { whoop: { earliest: '2026-11-02', latest: '2026-12-01' } }, dailyRecords: { whoop: { n: 1, earliest: '2026-10-20', latest: '2026-12-03' } } };
  assert.equal(coverageText(coverageOf(src, 'whoop')), '3 workouts and 1 daily value, from 2026-10-20 to 2026-12-03.');
  assert.equal(coverageText(coverageOf(src, 'oura')), '');
});

test('Oura: the handshake echoes the challenge only for the right token; signatures are uppercase hex of timestamp + body', async () => {
  const sent = [];
  const fetchImpl = async (url, init = {}) => {
    sent.push({ url: String(url), method: init.method || 'GET', body: init.body, headers: init.headers });
    if (String(url).includes('oauth/token')) return json({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 });
    if (String(url).includes('webhook/subscription') && !init.method) {
      return json([{ id: 'old', callback_url: 'https://voyageur.test/api/webhooks/oura/1', data_type: 'sleep', event_type: 'create', expiration_time: new Date(Date.now() + 86400_000).toISOString() }]);
    }
    return json({ data: [] });
  };
  const { providers } = setup(fetchImpl);
  providers.setApp('oura', 'cid', 'osecret', 1);
  await providers.finishAuth(1, 'oura', new URL(providers.startAuth(1, 'oura')).searchParams.get('state'), 'c');
  while (providers.isRunning(1, 'oura')) await wait(5);
  await wait(50);
  const posts = sent.filter((x) => x.url.includes('webhook/subscription') && x.method === 'POST').map((x) => JSON.parse(x.body));
  assert.deepEqual(posts.map((b) => b.data_type).sort(), ['daily_activity', 'workout'], 'sleep already has one, so only the missing two are made');
  assert.ok(sent.some((x) => x.method === 'PUT' && x.url.endsWith('/renew/old')), 'the one about to expire is renewed');
  assert.equal(sent.find((x) => x.method === 'POST' && x.url.includes('webhook/subscription')).headers['x-client-secret'], 'osecret');
  const token = posts[0].verification_token;
  assert.equal(providers.handleHandshake('oura', 1, new URLSearchParams({ verification_token: token, challenge: 'abc' })).body.challenge, 'abc');
  assert.equal(providers.handleHandshake('oura', 1, new URLSearchParams({ verification_token: 'wrong', challenge: 'abc' })).status, 401);
  const raw = '{"event_type":"create","data_type":"sleep","object_id":"1","user_id":"u"}';
  const ts = '2026-12-17T10:00:00Z';
  const sig = createHmac('sha256', 'osecret').update(ts + raw).digest('hex').toUpperCase();
  assert.equal(providers.handleWebhook('oura', 1, { 'x-oura-timestamp': ts, 'x-oura-signature': 'AA' + sig.slice(2) }, raw).status, 401);
  assert.equal(providers.handleWebhook('oura', 1, { 'x-oura-timestamp': ts, 'x-oura-signature': sig }, raw).status, 200);
  while (providers.isRunning(1, 'oura')) await wait(5);
});

test('Polar: the webhook is registered once, its signing key is kept sealed, a PING is only answered, deliveries need the HMAC', async () => {
  let created = 0;
  const fetchImpl = async (url, init = {}) => {
    if (String(url).includes('oauth2/token')) return json({ access_token: 'AT', expires_in: 3600 });
    if (String(url).endsWith('/v3/webhooks') && init.method === 'POST') { created++; return json({ data: { id: 'w1', signature_secret_key: 'polar-key' } }, 201); }
    return json([]);
  };
  const { db, providers } = setup(fetchImpl);
  providers.setApp('polar', 'cid', 'psecret', 1);
  await providers.finishAuth(1, 'polar', new URL(providers.startAuth(1, 'polar')).searchParams.get('state'), 'c');
  while (providers.isRunning(1, 'polar')) await wait(5);
  await wait(50);
  assert.equal(created, 1);
  const row = db.prepare("SELECT v FROM meta WHERE k = 'whsecret:polar:1'").get();
  assert.ok(row && !row.v.includes('polar-key'), 'stored sealed, not in plain text');
  await providers.setupWebhooks(1, 'polar');
  assert.equal(created, 1, 'a second setup does not make another');
  assert.deepEqual(providers.handleWebhook('polar', 1, { 'polar-webhook-event': 'PING' }, '{"event":"PING"}'), { status: 200 });
  const raw = '{"event":"EXERCISE","user_id":9,"entity_id":"e1"}';
  const sig = createHmac('sha256', 'polar-key').update(raw).digest('hex');
  assert.equal(providers.handleWebhook('polar', 1, { 'polar-webhook-event': 'EXERCISE', 'polar-webhook-signature': 'f'.repeat(64) }, raw).status, 401);
  assert.equal(providers.handleWebhook('polar', 1, { 'polar-webhook-event': 'EXERCISE', 'polar-webhook-signature': sig }, raw).status, 200);
  while (providers.isRunning(1, 'polar')) await wait(5);
});
