// End-to-end: a fake Authentik and a fake Garmin API, the real app in between.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes, generateKeyPairSync, createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/index.js';
import { loadConfig } from '../server/config.js';
import { verifyJwt } from '../server/auth.js';

import { listen, fakeAuthentik, Browser, signJwt, rsa, jwk, b64 } from './fixtures.js';

async function fakeGarmin() {
  let port;
  const srv = createServer((req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${port}`);
    const json = (o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/personalapitoken-service/personal-api/personal-api-key/token') {
      if (req.method !== 'POST' || req.headers.authorization !== 'ApiKey good-garmin-key-123') return json({ error: 'bad key' }, 401);
      return json({ access_token: 'garmin-token' });
    }
    if (req.headers.authorization !== 'Bearer garmin-token') return json({}, 401);
    if (u.pathname === '/activitylist-service/activities/search/activities') {
      const start = Number(u.searchParams.get('start'));
      const all = [
        { activityId: 9001, activityName: 'Evening Run', startTimeLocal: '2026-12-01 17:00:05', startTimeGMT: '2026-12-01 23:00:05', activityType: { typeKey: 'running' }, distance: 5012, duration: 1795, elapsedDuration: 1800, averageHR: 150, elevationGain: 40 },
        { activityId: 9000, activityName: 'Long Ride', startTimeLocal: '2026-11-29 09:00:00', startTimeGMT: '2026-11-29 15:00:00', activityType: { typeKey: 'road_biking' }, distance: 60000, duration: 7200, elevationGain: 600 },
      ];
      return json(all.slice(start, start + Number(u.searchParams.get('limit'))));
    }
    if (u.pathname === '/usersummary-service/v2/dailysummaries') return json([{ calendarDate: '2026-12-01', totalSteps: 11000, restingHeartRate: 48 }]);
    if (u.pathname === '/sleep-service/sleep/dailySleepSummariesByDate') return json([{ calendarDate: '2026-12-01', sleepTimeSeconds: 27000 }]);
    if (u.pathname.startsWith('/hrv-service/')) return json({ hrvSummaries: [{ calendarDate: '2026-12-01', lastNightAvg: 55 }] });
    if (u.pathname.startsWith('/weight-service/')) return json({ dateWeightList: [] });
    if (u.pathname.startsWith('/metrics-service/')) return json([]);
    return json({}, 404);
  });
  port = await listen(srv);
  return { port, srv };
}

test('full flow: Authentik login, Garmin + Apple sync without duplicates, security checks', async (t) => {
  const idp = await fakeAuthentik();
  const garmin = await fakeGarmin();
  const dataDir = mkdtempSync(join(tmpdir(), 'voyageur-test-'));
  const holder = createServer();
  const port = await listen(holder);
  holder.close();
  const cfg = loadConfig({
    APP_URL: `http://127.0.0.1:${port}`, ALLOW_INSECURE_HTTP: '1', SECRET_KEY: randomBytes(32).toString('base64'),
    OIDC_ISSUER: `http://127.0.0.1:${idp.port}/application/o/voyageur/`, OIDC_CLIENT_ID: 'voyageur', OIDC_CLIENT_SECRET: 's3cret',
    OIDC_ALLOWED_GROUPS: 'voyageur-users', DATA_DIR: dataDir, GARMIN_BASE_URL: `http://127.0.0.1:${garmin.port}`, GARMIN_PAUSE_MS: '0',
  });
  const quiet = { debug() {}, info() {}, warn() {}, error: console.error };
  const app = createApp(cfg, { log: quiet, reviewWindow: () => true });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  t.after(() => { app.close(); idp.srv.close(); garmin.srv.close(); rmSync(dataDir, { recursive: true, force: true }); });

  async function signIn(sub, groups) {
    const b = new Browser(cfg.appUrl);
    const r1 = await b.fetch('/auth/login');
    assert.equal(r1.status, 302);
    const loc = r1.headers.get('location');
    assert.match(loc, /code_challenge_method=S256/);
    const code = idp.approve(loc, sub, groups);
    const state = new URL(loc).searchParams.get('state');
    const r2 = await b.fetch(`/auth/callback?code=${code}&state=${encodeURIComponent(state)}`);
    return { b, r2, state, code };
  }

  // Not in the allowed Authentik group -> refused.
  const denied = await signIn('mallory', ['other']);
  assert.equal(denied.r2.status, 403);
  assert.equal((await denied.b.fetch('/api/me')).status, 401);

  // Allowed user.
  const { b, r2, state } = await signIn('alice', ['voyageur-users']);
  assert.equal(r2.status, 302);
  const me = await (await b.fetch('/api/me')).json();
  assert.equal(me.user.email, 'alice@example.com');
  assert.equal(me.settings.units, 'mi', 'new accounts start with US units');
  b.csrf = me.csrf;

  // Replaying the same state fails.
  assert.equal((await b.fetch(`/auth/callback?code=x&state=${encodeURIComponent(state)}`)).status, 400);

  // Activity routes need a session and a CSRF token.
  assert.equal((await new Browser(cfg.appUrl).fetch('/api/activities/1')).status, 401);
  const entry = { sport: 'walk', duration_s: 600, date: '2026-01-02', time: '09:00' };
  assert.equal((await b.fetch('/api/activities', { method: 'POST', json: entry, csrf: false })).status, 403);
  const added = await b.fetch('/api/activities', { method: 'POST', json: entry });
  assert.equal(added.status, 201);
  const { id } = await added.json();
  assert.equal((await b.fetch(`/api/activities/${id}`, { method: 'PUT', json: { name: 'Dog walk' } })).status, 200);
  assert.equal((await (await b.fetch('/api/calendar?year=2026')).json()).items[0].name, 'Dog walk');
  assert.equal((await b.fetch(`/api/activities/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await (await b.fetch('/api/calendar?year=2026')).json()).items.length, 0);

  // The calendar lists exactly the workouts the plan page shows,
  const iso = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
  const race = { name: 'Test 10K', date: iso(84), distance_m: 10000, goal_s: 3000 };
  assert.equal((await b.fetch('/api/races', { method: 'PUT', json: { races: [race] } })).status, 200);
  const shown = (await (await b.fetch('/api/progress')).json()).races[0].plan.weeks.flatMap((w) => w.days).filter((d) => d.type !== 'rest' && !d.skipped && d.date >= iso(0));
  const listed = (await (await b.fetch(`/api/calendar?year=${iso(0).slice(0, 4)}`)).json()).planned;
  assert.deepEqual(listed.map((d) => d.date + d.title), shown.filter((d) => d.date.startsWith(iso(0).slice(0, 4))).map((d) => d.date + d.title));
  assert.ok(shown.length > 5); // the plan itself; in late December only a few of its days are still in this year
  assert.equal((await b.fetch('/api/races', { method: 'PUT', json: { races: [] } })).status, 200);
  // The Fitness page's goals card gets the workouts-a-week goal with this week's count and the streak.
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { weeklyGoal: 4 } })).status, 200);
  const weekly = (await (await b.fetch('/api/progress')).json()).weekly;
  assert.deepEqual([weekly.goal, typeof weekly.thisWeek, typeof weekly.current], [4, 'number', 'number']);
  assert.equal((await (await b.fetch('/api/activities/removed')).json()).items.length, 1);
  assert.equal((await b.fetch(`/activities/${id}`)).status, 200);
  // Connections is a page of the app, so opening its address directly loads the app.
  const conn = await b.fetch('/connections');
  assert.equal(conn.status, 200);
  assert.match(conn.headers.get('content-type'), /text\/html/);

  // Security headers.
  const page = await b.fetch('/');
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal((await b.fetch('/../server/config.js')).status, 404);

  // CSRF: missing token and foreign origin are refused.
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { units: 'mi' }, csrf: false })).status, 403);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { units: 'mi' }, headers: { origin: 'https://evil.example' } })).status, 403);

  // Garmin: bad key rejected, good key stored encrypted and synced.
  assert.equal((await b.fetch('/api/garmin', { method: 'PUT', json: { apiKey: 'wrong-key-0000' } })).status, 400);
  assert.equal((await b.fetch('/api/garmin', { method: 'PUT', json: { apiKey: 'good-garmin-key-123' } })).status, 200);
  const stored = app.db.prepare('SELECT key_enc FROM garmin_accounts').get().key_enc;
  assert.ok(!stored.includes('good-garmin-key'), 'key is encrypted at rest');
  let src;
  for (let i = 0; i < 50; i++) {
    src = await (await b.fetch('/api/sources')).json();
    if (src.garmin.status === 'ok') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(src.garmin.status, 'ok', JSON.stringify(src.garmin));
  assert.equal(src.activityRecords.garmin, 2);

  // The same run arrives from Apple Health (PWA import) -> merged, not duplicated.
  const imp = await (await b.fetch('/api/apple/import', { method: 'POST', json: {
    workouts: [{ type: 'HKWorkoutActivityTypeRunning', start: '2026-12-01 17:00:00 -0600', end: '2026-12-01 17:30:00 -0600', distance_m: 4989, source_name: 'Connect' },
      { type: 'HKWorkoutActivityTypeYoga', start: '2026-12-02 07:00:00 -0600', end: '2026-12-02 07:30:00 -0600' }],
    daily: [{ date: '2026-12-01', steps: 11200, hrv_sdnn: 42 }],
    final: true,
  } })).json();
  assert.deepEqual(imp.counts, { created: 1, merged: 1, updated: 0, daily: 2 });

  // And again from an iOS Shortcut with a bearer token -> still no duplicates.
  const tok = await (await b.fetch('/api/tokens', { method: 'POST', json: { label: 'phone' } })).json();
  assert.match(tok.token, /^vy_/);
  const shortcut = (auth) => fetch(`${cfg.appUrl}/api/ingest/apple`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: auth },
    body: JSON.stringify({ workouts: [{ type: 'Running', start: '2026-12-01T17:00:00-06:00', end: '2026-12-01T17:30:00-06:00' }], metrics: [{ type: 'steps', date: '2026-12-02', value: 8000 }] }) });
  assert.equal((await shortcut('Bearer vy_wrong')).status, 401);
  const sc = await (await shortcut(`Bearer ${tok.token}`)).json();
  assert.equal(sc.counts.created, 0);
  const hist = await (await b.fetch('/api/history?metric=steps&days=3650')).json();
  assert.ok(hist.days.some((d) => d.date === '2026-12-02' && d.sources.apple === 8000), 'steps history lists the day by source');
  assert.equal((await b.fetch('/api/history?metric=nope')).status, 400);

  const items = (await (await b.fetch('/api/activities?year=2026')).json()).items;
  assert.equal(items.length, 3, 'run (merged), ride, yoga');
  // A month a page: that month's workouts, and how many each month holds.
  const perMonth = {};
  for (const a of items) perMonth[a.local_date.slice(0, 7)] = (perMonth[a.local_date.slice(0, 7)] || 0) + 1;
  const [ym, n] = Object.entries(perMonth)[0];
  const monthPage = await (await b.fetch(`/api/activities?year=2026&month=${Number(ym.slice(5))}`)).json();
  assert.equal(monthPage.items.length, n);
  assert.ok(monthPage.items.every((a) => a.local_date.startsWith(ym)));
  assert.deepEqual(monthPage.months, perMonth, 'the counts cover the whole year');
  const empty = [...Array(12).keys()].map((i) => i + 1).find((m) => !perMonth[`2026-${String(m).padStart(2, '0')}`]);
  assert.equal((await (await b.fetch(`/api/activities?year=2026&month=${empty}`)).json()).items.length, 0);
  const yogaMonth = items.find((a) => a.sport === 'yoga').local_date.slice(0, 7);
  assert.deepEqual((await (await b.fetch(`/api/activities?year=2026&month=${Number(ym.slice(5))}&sport=yoga`)).json()).months, { [yogaMonth]: 1 }, 'the counts follow the filters');
  for (const bad of ['0', '13', '1.5', 'x']) assert.equal((await b.fetch(`/api/activities?year=2026&month=${bad}`)).status, 400, bad);
  const run = items.find((a) => a.sport === 'run');
  const yoga = items.find((a) => a.sport === 'yoga');
  const bulk = (body) => b.fetch('/api/activities/bulk', { method: 'POST', json: body });
  assert.equal((await bulk({ action: 'remove', ids: [] })).status, 400);
  assert.equal((await bulk({ action: 'burn', ids: [items[0].id] })).status, 400);
  const gone = await (await bulk({ action: 'remove', ids: [items[0].id, items[1].id] })).json();
  assert.equal(gone.changed, 2);
  assert.equal((await (await b.fetch('/api/activities?year=2026')).json()).items.length, items.length - 2);
  assert.equal((await (await bulk({ action: 'restore', ids: [items[0].id, items[1].id] })).json()).changed, 2);
  const retype = await (await bulk({ action: 'type', ids: [yoga.id], sport: 'ball', kind: 'basketball' })).json();
  assert.equal(retype.changed, 1);
  assert.equal((await bulk({ action: 'type', ids: [yoga.id], sport: 'run', kind: 'basketball' })).status, 400);
  const balls = (await (await b.fetch('/api/activities?year=2026&sport=ball:basketball')).json()).items;
  assert.deepEqual(balls.map((x) => x.id), [yoga.id]);
  assert.equal((await (await b.fetch('/api/activities?year=2026&sport=ball')).json()).items.length, 1);
  assert.equal((await b.fetch(`/api/activities/${yoga.id}`, { method: 'PUT', json: { tags: ['Race Day', 'pr'] } })).status, 200);
  assert.deepEqual((await (await b.fetch('/api/tags')).json()).tags.map((x) => x.tag).sort(), ['pr', 'race day']);
  assert.equal((await (await b.fetch('/api/activities?year=2026&tag=pr')).json()).items.length, 1);
  assert.equal((await (await b.fetch('/api/activities?year=2026&tag=nope')).json()).items.length, 0);
  const csv = await b.fetch('/api/export/activities.csv');
  assert.match(await csv.text(), /race day,pr/);
  assert.match(csv.headers.get('content-type'), /csv/);
  const rg = await (await b.fetch('/api/range?from=2026-01-01&to=2026-12-03&today=2026-12-03')).json();
  assert.ok(rg.hasData && rg.totals.sessions >= 3 && rg.buckets.length > 0);
  assert.equal((await b.fetch('/api/range?from=2026-12-03&to=2026-01-01')).status, 400);
  const sf = await b.fetch('/api/filters', { method: 'PUT', json: { filters: [{ name: 'My runs', sport: 'run' }] } });
  assert.equal(sf.status, 200);
  assert.equal((await (await b.fetch('/api/filters')).json()).filters[0].name, 'My runs');
  assert.equal((await b.fetch('/api/filters', { method: 'PUT', json: { filters: [{ name: 'bad' }] } })).status, 400);
  for (const path of ['/api/zones-weekly', '/api/baselines', '/api/routes']) assert.equal((await b.fetch(path)).status, 200, path);
  const fit = await b.fetch('/api/races/workout.fit?race=0&date=2026-12-03');
  assert.ok([404, 200].includes(fit.status));
  const pair = (await (await b.fetch('/api/activities?year=2026')).json()).items.filter((x) => x.id !== run.id).slice(0, 2).map((x) => x.id);
  assert.equal((await bulk({ action: 'merge', ids: [pair[0]] })).status, 400, 'merge needs at least two');
  const sh = await (await b.fetch('/api/sync-health?today=2026-12-03')).json();
  assert.ok(sh.metrics.find((m) => m.metric === 'steps').last);
  assert.ok((await b.fetch('/api/recap?today=2026-12-03')).ok && (await b.fetch('/api/predict')).ok && (await b.fetch('/api/trends')).ok);
  await bulk({ action: 'type', ids: [yoga.id], sport: 'yoga', kind: null });
  const both = (await (await b.fetch('/api/activities?year=2026&source=both')).json()).items;
  assert.deepEqual(both.map((a) => a.sport), ['run'], 'only the run was recorded by both');
  assert.ok((await (await b.fetch('/api/activities?year=2026&source=apple')).json()).items.length >= 1);
  assert.equal((await (await b.fetch('/api/activities?year=2026&source=manual')).json()).items.length, 0);
  assert.equal((await (await b.fetch('/api/activities/cards?year=2026&source=both')).json()).items.length, 1);
  // A route uploaded for the Apple workout attaches to the merged run; an unknown workout is not attached.
  const track = { points: [[0, 44.5, -93.2, 0, 250, 120], [60, 44.501, -93.2, 150, 251, 130], [120, 44.502, -93.2, 300, 252, 135]] };
  const routed = await (await b.fetch('/api/apple/route', { method: 'POST', json: { workout: { type: 'HKWorkoutActivityTypeRunning', start: '2026-12-01 17:00:00 -0600', end: '2026-12-01 17:30:00 -0600', distance_m: 4989, source_name: 'Connect' }, track } })).json();
  assert.equal(routed.attached, true);
  const nowhere = await (await b.fetch('/api/apple/route', { method: 'POST', json: { workout: { type: 'HKWorkoutActivityTypeRunning', start: '2026-12-09 17:00:00 -0600', end: '2026-12-09 17:30:00 -0600' }, track } })).json();
  assert.equal(nowhere.attached, false);
  const found = (await (await b.fetch('/api/search?q=run')).json()).items;
  assert.ok(found.some((a) => a.id === run.id), 'search finds the run by sport');
  assert.ok((await (await b.fetch('/api/search?q=run&source=both')).json()).items.some((a) => a.id === run.id), 'the source filter keeps it');
  assert.equal((await (await b.fetch('/api/search?q=run&source=manual')).json()).items.length, 0, 'a filter that excludes it applies to search');
  assert.equal((await (await b.fetch('/api/search?q=run&tag=nosuchtag')).json()).items.length, 0, 'so does the tag filter');
  for (const path of ['/api/data-health', '/api/imports', '/api/duplicates']) assert.equal((await b.fetch(path)).status, 200, path);
  assert.equal((await b.fetch('/api/duplicates/dismiss', { method: 'POST', json: { a: run.id, b: 999999 } })).status, 400, 'only your own activities can be dismissed');
  // A read key reads and cannot send; a sending token cannot read.
  const readKey = await (await b.fetch('/api/tokens', { method: 'POST', json: { label: 'reader', scope: 'read' } })).json();
  const sendKey = await (await b.fetch('/api/tokens', { method: 'POST', json: { label: 'sender' } })).json();
  const bare = (path, key, init = {}) => new Browser(cfg.appUrl).fetch(path, { ...init, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } });
  assert.equal((await bare('/api/v1/activities', readKey.token)).status, 200);
  assert.equal((await bare('/api/v1/activities', sendKey.token)).status, 403);
  assert.equal((await bare('/api/ingest/apple', readKey.token, { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await b.fetch('/api/imports/not-a-real-batch/undo', { method: 'POST', json: {} })).status, 200, 'undoing an unknown import removes nothing');
  const gear = await (await b.fetch('/api/shoes', { method: 'PUT', json: { shoes: [{ name: 'Test pair', sport: 'run', from: '2026-11-01', limit_m: 800000 }] } })).json();
  assert.equal(gear.shoes[0].used_m, run.distance_m, 'the run goes to the pair');
  assert.equal((await b.fetch('/api/shoes', { method: 'PUT', json: { shoes: [{ name: '', sport: 'run', from: '2026-11-01' }] } })).status, 400);
  assert.equal((await (await b.fetch('/api/shoes')).json()).shoes.length, 1);
  // The shared Shortcut link: only iCloud shortcut links are accepted, and everyone signed in can read it.
  assert.equal((await b.fetch('/api/admin/shortcut-link', { method: 'PUT', json: { url: 'https://evil.example/shortcuts/' + 'a'.repeat(32) } })).status, 400);
  assert.equal((await b.fetch('/api/admin/shortcut-link', { method: 'PUT', json: { url: 'javascript:alert(1)' } })).status, 400);
  assert.equal((await b.fetch('/api/admin/shortcut-link', { method: 'PUT', json: { url: `https://www.icloud.com/shortcuts/${'a1'.repeat(16)}` } })).status, 200);
  assert.equal((await (await b.fetch('/api/shortcut-link')).json()).url, `https://www.icloud.com/shortcuts/${'a1'.repeat(16)}`);
  assert.match((await (await b.fetch('/api/admin/shortcut-link', { method: 'PUT', json: { url: '' } })).json()).url, /^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}$/, 'removing the custom link falls back to the built-in one');
  // Strava: each person adds their own app (never the admin for them), then gets a sign-in link.
  assert.equal((await b.fetch('/api/providers/strava/connect', { method: 'POST', json: {} })).status, 400, 'not set up yet');
  assert.equal((await b.fetch('/api/providers/strava/app', { method: 'PUT', json: { clientId: 'only-an-id' } })).status, 400, 'both id and secret are needed');
  assert.equal((await b.fetch('/api/admin/oauth/strava', { method: 'PUT', json: { clientId: 'abc123', clientSecret: 'shh456' } })).status, 400, 'an admin cannot set a per-person app');
  assert.equal((await b.fetch('/api/providers/strava/app', { method: 'PUT', json: { clientId: 'abc123', clientSecret: 'shh456' } })).status, 200);
  assert.equal((await b.fetch('/api/providers/google_health/app', { method: 'PUT', json: { clientId: 'abc123', clientSecret: 'shh456' } })).status, 400, 'Google Health is the admin\'s');
  const stravaSources = await (await b.fetch('/api/sources')).json();
  assert.equal(stravaSources.providers.find((x) => x.key === 'strava').configured, true);
  assert.equal(JSON.stringify(stravaSources).includes('shh456'), false, 'the secret is never sent back');
  const stravaLink = await (await b.fetch('/api/providers/strava/connect', { method: 'POST', json: {} })).json();
  assert.match(stravaLink.url, /^https:\/\/www\.strava\.com\/oauth\/authorize\?/);
  const bad = await b.fetch('/api/oauth/strava/callback?code=x&state=nope', { redirect: 'manual' });
  assert.equal(bad.status, 302);
  assert.equal(bad.headers.get('location'), '/connections?c=strava&oauth=failed', 'back to the Strava row on Connections');
  assert.equal((await b.fetch('/api/providers/nothing/connect', { method: 'POST', json: {} })).status, 404);
  assert.equal((await b.fetch('/api/providers/strava/app', { method: 'PUT', json: { clientId: '', clientSecret: '' } })).status, 200);
  // WHOOP: an unsigned webhook is refused without a session; the admin can switch a service off and on.
  const hook = await new Browser(cfg.appUrl).fetch('/api/webhooks/whoop/1', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
  assert.equal(hook.status, 401, 'no signature, no sync');
  assert.equal((await new Browser(cfg.appUrl).fetch('/api/webhooks/strava/1', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } })).status, 404);
  assert.equal((await b.fetch('/api/admin/providers/nothing/enabled', { method: 'PUT', json: { enabled: false } })).status, 404);
  assert.equal((await b.fetch('/api/admin/providers/whoop/enabled', { method: 'PUT', json: { enabled: 'no' } })).status, 400);
  assert.equal((await b.fetch('/api/admin/providers/whoop/enabled', { method: 'PUT', json: { enabled: false } })).status, 200);
  assert.equal((await (await b.fetch('/api/sources')).json()).providers.find((x) => x.key === 'whoop').enabled, false);
  assert.equal((await b.fetch('/api/providers/whoop/connect', { method: 'POST', json: {} })).status, 400, 'switched off');
  assert.equal((await b.fetch('/api/admin/providers/whoop/enabled', { method: 'PUT', json: { enabled: true } })).status, 200);
  assert.equal(run.sources, 'garmin,apple');
  assert.equal(run.distance_m, 5012, 'Garmin numbers win by default');

  const dash = await (await b.fetch('/api/dashboard?year=2026')).json();
  // The two halves together are the whole thing, so the page can show the first while the second loads.
  const core = await (await b.fetch('/api/dashboard?year=2026&part=core')).json();
  const extras = await (await b.fetch('/api/dashboard?year=2026&part=extras')).json();
  assert.ok(core.totals && !core.scores);
  assert.ok(extras.scores && !extras.totals);
  assert.deepEqual({ ...core, ...extras }, dash);
  // A saved heart rate maximum must not break today's strain figure.
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { maxHr: 190 } })).status, 200);
  const withMax = await (await b.fetch('/api/dashboard?year=2026&part=extras')).json();
  assert.ok(Number.isFinite(withMax.scores.strain.value), 'strain is a number');
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { maxHr: null } })).status, 200);
  // The tab bar can be rearranged: 1 to 4 known pages, no repeats. Notifications answer for a person with nothing new.
  assert.deepEqual((await (await b.fetch('/api/me')).json()).settings.nav, ['today', 'activity', 'friends', 'plan']);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { nav: ['plan', 'today'] } })).status, 200);
  assert.deepEqual((await (await b.fetch('/api/me')).json()).settings.nav, ['plan', 'today']);
  for (const bad of [[], ['today', 'today'], ['nope'], ['today', 'activity', 'friends', 'plan', 'journey']]) assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { nav: bad } })).status, 400);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { nav: ['today', 'activity', 'friends', 'plan'] } })).status, 200);
  const bell = await (await b.fetch('/api/notifications')).json();
  assert.ok(Array.isArray(bell.items) && Number.isInteger(bell.unread));
  assert.deepEqual(await (await b.fetch('/api/notifications?count=1')).json(), { unread: bell.unread });
  assert.equal((await b.fetch('/api/notifications/read', { method: 'POST', json: {} })).status, 200);
  assert.equal((await b.fetch('/api/notifications/read', { method: 'POST', json: {}, csrf: false })).status, 403);
  // Results are kept between visits but never out of date: adding an activity shows up at once.
  const before = (await (await b.fetch('/api/dashboard?year=2026&part=core')).json()).totals.sessions;
  assert.equal((await b.fetch('/api/dashboard?year=2026&part=core')).status, 200);
  const walk = await b.fetch('/api/activities', { method: 'POST', json: { sport: 'walk', duration_s: 900, date: '2026-01-05', time: '10:00' } });
  assert.equal(walk.status, 201);
  assert.equal((await (await b.fetch('/api/dashboard?year=2026&part=core')).json()).totals.sessions, before + 1);
  assert.equal((await b.fetch(`/api/activities/${(await walk.json()).id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await (await b.fetch('/api/dashboard?year=2026&part=core')).json()).totals.sessions, before);
  assert.equal(dash.totals.sessions, 3);
  assert.equal(dash.totals.merged, 1);
  assert.equal(dash.body.steps.series.find(([d]) => d === '2026-12-01')[1], 11000, 'Garmin steps, not 11000 + 11200');
  assert.ok(dash.body.hrv_rmssd && dash.body.hrv_sdnn, 'HRV kinds kept apart');

  const wrapped = await (await b.fetch('/api/wrapped?year=2026')).json();
  assert.equal(wrapped.hasData, true);
  assert.equal(wrapped.totals.sessions, 3, 'year in review counts the merged run once');
  assert.equal(wrapped.sources.merged, 1);
  assert.equal(wrapped.highlights.first.date, '2026-11-29');

  // Prefer Apple -> the merged run shows Apple's distance.
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { priority: ['apple', 'garmin'] } })).status, 200);
  const run2 = (await (await b.fetch('/api/activities?year=2026&sport=run')).json()).items[0];
  assert.equal(run2.distance_m, 4989);

  // Another user can't see Alice's data.
  const bob = (await signIn('bob', ['voyageur-users'])).b;
  assert.equal((await (await bob.fetch('/api/activities?year=2026')).json()).items.length, 0);

  // Scores come with the dashboard. The journal, blood pressure and labs are private and need the CSRF token.
  assert.equal(dash.scores.strain.week.length, 7);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { birthYear: 1990 } })).status, 200);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { birthYear: 3000 } })).status, 400);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { birthday: '2020-02-30' } })).status, 400);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { birthday: '1990-06-15' } })).status, 200);
  const me2 = (await (await b.fetch('/api/me')).json()).settings;
  assert.equal(me2.birthday, '1990-06-15');
  assert.equal(me2.birthYear, 1990);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { birthYear: 1990 } })).status, 200);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { sex: 'other' } })).status, 400);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { heightCm: 20 } })).status, 400);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { sex: 'female', heightCm: 170.2 } })).status, 200);
  const me3 = (await (await b.fetch('/api/me')).json()).settings;
  assert.equal(me3.sex, 'female');
  assert.equal(me3.heightCm, 170.2);
  const baHist = await (await b.fetch('/api/body-age/history')).json();
  assert.ok(Array.isArray(baHist.points));
  for (const pt of baHist.points) assert.ok(pt.bioAge > 0 && /^\d{4}-\d{2}-\d{2}$/.test(pt.date));
  const nutri = await (await b.fetch('/api/nutrition?days=30')).json();
  assert.equal(nutri.days.length, 30);
  assert.equal(nutri.hasFood, false);
  assert.ok(Array.isArray(nutri.fueling));
  const scHist = await (await b.fetch('/api/scores/history')).json();
  assert.equal(scHist.days.length, 90);
  for (const k of ['recovery', 'strain', 'sleep', 'stress', 'energy']) assert.ok(k in scHist.days[0]);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { sex: null, heightCm: null } })).status, 200);
  assert.equal((await (await b.fetch('/api/me')).json()).settings.sex, null);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { cycleTracking: 'yes' } })).status, 400);
  assert.equal((await (await b.fetch('/api/me')).json()).settings.birthYear, 1990);
  assert.equal((await b.fetch('/api/journal', { method: 'PUT', json: { date: '2026-12-01', habits: { alcohol: 2 } }, csrf: false })).status, 403);
  assert.equal((await b.fetch('/api/journal', { method: 'PUT', json: { date: '2026-12-01', habits: { alcohol: 2 }, mood: 3 } })).status, 200);
  assert.equal((await (await b.fetch('/api/me')).json()).settings.journalScores, true, 'the Journal adjusts scores by default');
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { journalScores: 'no' } })).status, 400);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { journalScores: false } })).status, 200);
  assert.equal((await (await b.fetch('/api/me')).json()).settings.journalScores, false);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { journalScores: true } })).status, 200);
  // The accent color is kept on the account, and only listed names are accepted.
  assert.equal((await (await b.fetch('/api/me')).json()).settings.accent, '', 'green is the default');
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { accent: 'neon' } })).status, 400);
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { accent: 'terracotta' } })).status, 200);
  assert.equal((await (await b.fetch('/api/me')).json()).settings.accent, 'terracotta');
  assert.equal((await b.fetch('/api/settings', { method: 'PUT', json: { accent: '' } })).status, 200);
  assert.equal((await (await b.fetch('/api/me')).json()).settings.accent, '');
  assert.equal((await b.fetch('/api/bp', { method: 'POST', json: { date: '2026-12-01', systolic: 121, diastolic: 79 } })).status, 201);
  assert.equal((await b.fetch('/api/labs', { method: 'POST', json: { date: '2026-12-01', name: 'LDL', value: 90 } })).status, 201);
  const day = await (await b.fetch('/api/timeline?date=2026-12-01')).json();
  assert.equal(day.journal.mood, 3);
  assert.equal(day.pressure.length, 1);
  assert.equal(day.activities.length, 1);
  assert.equal((await b.fetch('/api/timeline?date=nope')).status, 400);
  const theirs = await (await bob.fetch('/api/timeline?date=2026-12-01')).json();
  assert.equal(theirs.journal, null);
  assert.equal(theirs.pressure.length, 0);
  assert.equal((await (await bob.fetch('/api/bp')).json()).readings.length, 0);
  assert.equal((await (await bob.fetch('/api/labs')).json()).tests.length, 0);
  assert.equal((await (await bob.fetch('/api/journal')).json()).today.mood, null);
  assert.deepEqual(await (await bob.fetch('/api/weather/now')).json(), { enabled: false }, 'weather is off until asked for');

  // ---- Admin & profile ----
  // Alice signed in first on a server with no admin group, so she is admin; Bob is not.
  assert.equal((await (await b.fetch('/api/me')).json()).user.isAdmin, true);
  assert.equal((await bob.fetch('/api/admin/overview')).status, 403);
  assert.equal((await bob.fetch('/api/admin/users')).status, 403);
  const ov = await (await b.fetch('/api/admin/overview')).json();
  assert.equal(ov.counts.users, 2);
  const people = (await (await b.fetch('/api/admin/users')).json()).items;
  const bobRow = people.find((u) => u.email === 'bob@example.com');
  const aliceRow = people.find((u) => u.email === 'alice@example.com');
  // Admin actions need the CSRF token, and admins can't lock themselves out.
  assert.equal((await b.fetch(`/api/admin/users/${bobRow.id}`, { method: 'POST', json: { action: 'disable' }, csrf: false })).status, 403);
  assert.equal((await b.fetch(`/api/admin/users/${aliceRow.id}`, { method: 'POST', json: { action: 'disable' } })).status, 400);
  // Disabling Bob ends his session and blocks sign-in until enabled.
  assert.equal((await b.fetch(`/api/admin/users/${bobRow.id}`, { method: 'POST', json: { action: 'disable' } })).status, 200);
  assert.equal((await bob.fetch('/api/me')).status, 401);
  assert.equal((await signIn('bob', ['voyageur-users'])).r2.status, 403);
  assert.equal((await b.fetch(`/api/admin/users/${bobRow.id}`, { method: 'POST', json: { action: 'enable' } })).status, 200);
  const bob2 = (await signIn('bob', ['voyageur-users'])).b;
  bob2.csrf = (await (await bob2.fetch('/api/me')).json()).csrf;
  // Jobs and backups.
  const bk = await (await b.fetch('/api/admin/jobs', { method: 'POST', json: { job: 'backup' } })).json();
  assert.match(bk.message, /Backup saved: voyageur-/);
  assert.equal((await (await b.fetch('/api/admin/overview')).json()).backups.length, 1);
  assert.match((await (await b.fetch('/api/admin/jobs', { method: 'POST', json: { job: 'integrity' } })).json()).message, /ok/);
  // Audit log records it all.
  const auditRows = (await (await b.fetch('/api/admin/audit')).json()).items.map((a) => a.action);
  for (const a of ['login', 'login.denied', 'login.blocked', 'admin.bootstrap', 'admin.disable', 'admin.enable', 'admin.backup', 'garmin.connected', 'token.created']) {
    assert.ok(auditRows.includes(a), `audit has ${a}`);
  }
  // Profile: devices list, sign out other devices.
  const extra = await signIn('alice', ['voyageur-users']);
  const prof = await (await b.fetch('/api/profile')).json();
  assert.equal(prof.sessions.length, 2);
  assert.equal(prof.sessions.filter((x) => x.current).length, 1);
  assert.equal((await (await b.fetch('/api/sessions/revoke-others', { method: 'POST' })).json()).revoked, 1);
  assert.equal((await extra.b.fetch('/api/me')).status, 401);
  assert.equal((await b.fetch('/api/me')).status, 200);
  // Nickname and privacy toggle reach the year in review.
  await b.fetch('/api/settings', { method: 'PUT', json: { nickname: 'Al', storyBody: false } });
  const w2 = await (await b.fetch('/api/wrapped?year=2026')).json();
  assert.equal(w2.name, 'Al');
  assert.deepEqual(w2.body, {});
  // Deleting your own account needs the typed confirmation.
  assert.equal((await bob2.fetch('/api/account', { method: 'DELETE', json: {} })).status, 400);
  assert.equal((await bob2.fetch('/api/account', { method: 'DELETE', json: { confirm: 'DELETE' } })).status, 200);
  assert.equal((await (await b.fetch('/api/admin/users')).json()).items.length, 1);

  // Logout goes through Authentik's end-session endpoint and kills the session.
  const out = await (await b.fetch('/auth/logout', { method: 'POST' })).json();
  assert.match(out.redirect, /end-session.*id_token_hint=/);
  assert.equal((await b.fetch('/api/me')).status, 401);
});

test('ID token verification rejects forgeries', () => {
  const t = Math.floor(Date.now() / 1000);
  const base = { iss: 'https://a/', aud: 'c', sub: 'u', exp: t + 60, iat: t, nonce: 'n' };
  const opts = { keys: [jwk], issuer: 'https://a/', clientId: 'c', nonce: 'n', hmacSecret: 'secret' };
  assert.equal(verifyJwt(signJwt(base, rsa.privateKey, 'k1'), opts).sub, 'u');
  assert.throws(() => verifyJwt(signJwt({ ...base, aud: 'other' }, rsa.privateKey, 'k1'), opts), /audience/);
  assert.throws(() => verifyJwt(signJwt({ ...base, nonce: 'x' }, rsa.privateKey, 'k1'), opts), /nonce/);
  assert.throws(() => verifyJwt(signJwt({ ...base, exp: t - 600 }, rsa.privateKey, 'k1'), opts), /expired/);
  assert.throws(() => verifyJwt(signJwt({ ...base, iss: 'https://evil/' }, rsa.privateKey, 'k1'), opts), /issuer/);
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.throws(() => verifyJwt(signJwt(base, other.privateKey, 'k1'), opts), /signature/);
  const none = `${b64({ alg: 'none' })}.${b64(base)}.`;
  assert.throws(() => verifyJwt(none, opts), /not allowed/);
  // ES256 keys work too.
  const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ecJwk = { ...ec.publicKey.export({ format: 'jwk' }), kid: 'e1' };
  assert.equal(verifyJwt(signJwt(base, ec.privateKey, 'e1', 'ES256'), { ...opts, keys: [ecJwk] }).sub, 'u');
});

test('config refuses unsafe setups', () => {
  assert.throws(() => loadConfig({ APP_URL: 'http://x.example', SECRET_KEY: randomBytes(32).toString('base64'), OIDC_ISSUER: 'https://a/', OIDC_CLIENT_ID: 'c', OIDC_CLIENT_SECRET: 's' }), /https/);
  assert.throws(() => loadConfig({ APP_URL: 'https://x.example', SECRET_KEY: 'short', OIDC_ISSUER: 'https://a/', OIDC_CLIENT_ID: 'c', OIDC_CLIENT_SECRET: 's' }), /SECRET_KEY/);
  assert.throws(() => loadConfig({ APP_URL: 'https://x.example', SECRET_KEY: randomBytes(32).toString('base64'), DEV_LOGIN: '1' }), /DEV_LOGIN/);
});
