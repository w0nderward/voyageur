// The Activity area: the year map of your own routes, and the start time the week list shows on each row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/index.js';
import { loadConfig } from '../server/config.js';
import { mapRoutes, MAP_MOST } from '../server/places.js';
import { listen, Browser } from './fixtures.js';

const PW = 'correct horse battery staple';
const quiet = { debug() {}, info() {}, warn() {}, error: console.error };
// A straight line north: a point every 100 m.
const line = (n = 40, lon = -87.6) => Array.from({ length: n + 1 }, (_, i) => [i * 30, 41.9 + (i * 100) / 111195, lon, i * 100, null, null]);

test('map lines are capped, thinned and rounded, newest first', () => {
  const rows = Array.from({ length: 500 }, (_, i) => ({ id: i + 1, sport: 'run', local_date: '2026-05-01', thin: JSON.stringify(line(119).map((p) => [p[1] + 0.0000001, p[2]])) }));
  rows.push({ id: 900, sport: 'ride', local_date: '2026-05-01', thin: '[]' });
  rows.push({ id: 901, sport: 'ride', local_date: '2026-05-01', thin: null, points: JSON.stringify(line(10)) });
  const r = mapRoutes(rows);
  assert.equal(r.total, 501, 'a route with no positions is not counted');
  assert.equal(r.routes.length, MAP_MOST);
  assert.equal(r.routes[0].id, 1, 'kept in the order given');
  assert.ok(r.routes.every((x) => x.line.length <= 120 && x.line.length >= 2));
  assert.ok(r.routes.reduce((t, x) => t + x.line.length, 0) <= 16000 + MAP_MOST, 'about the point budget in all');
  assert.equal(String(r.routes[0].line[0][0]).split('.')[1].length <= 5, true, 'rounded to about a metre');
  const few = mapRoutes(rows.slice(-2));
  assert.deepEqual(few.routes.map((x) => x.id), [901], 'a route not yet thinned is thinned from its points');
  assert.equal(few.routes[0].line.length, 11);
});

async function start() {
  const dataDir = mkdtempSync(join(tmpdir(), 'voyageur-map-'));
  const holder = createServer();
  const port = await listen(holder);
  holder.close();
  const cfg = loadConfig({ APP_URL: `http://127.0.0.1:${port}`, ALLOW_INSECURE_HTTP: '1', SECRET_KEY: randomBytes(32).toString('base64'), DATA_DIR: dataDir });
  const app = createApp(cfg, { log: quiet });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const call = async (b, path) => { const res = await b.fetch(path); return { status: res.status, body: await res.json().catch(() => ({})) }; };
  async function person(email, name) {
    await app.auth.createLocalUser({ email, name, password: PW });
    const b = new Browser(cfg.appUrl);
    assert.equal((await b.fetch('/auth/local', { method: 'POST', json: { email, password: PW } })).status, 200);
    b.csrf = (await call(b, '/api/me')).body.csrf;
    return { b, id: app.db.prepare('SELECT id FROM users WHERE email = ?').get(email).id };
  }
  return { cfg, app, call, person, close: () => { app.close(); rmSync(dataDir, { recursive: true, force: true }); } };
}

test('the year map shows only your own routes, leaves out removed ones and needs a sign-in', async (t) => {
  const s = await start();
  t.after(s.close);
  const ada = await s.person('ada@example.com', 'Ada');
  const bob = await s.person('bob@example.com', 'Bob');
  const add = (user, date, time, name, { hidden = 0, priv = 0, track = line() } = {}) => {
    const at = Date.parse(`${date}T${time}:00Z`) / 1000;
    const id = s.app.db.prepare(`INSERT INTO activities (user_id, start_utc, end_utc, local_date, local_time, sport, name, duration_s, distance_m, sources, updated_at, hidden, private)
      VALUES (?,?,?,?,?,'run',?,1800,4000,'garmin',0,?,?) RETURNING id`).get(user, at, at + 1800, date, time, name, hidden, priv).id;
    if (track) s.app.db.prepare("INSERT INTO activity_tracks (activity_id, user_id, points, efforts, updated_at) VALUES (?,?,?,'{}',0)").run(id, user, JSON.stringify(track));
    return id;
  };
  const older = add(ada.id, '2026-03-02', '06:42', 'Early loop');
  const kept = add(ada.id, '2026-04-02', '07:15', 'Private loop', { priv: 1 });
  add(ada.id, '2026-05-02', '07:15', 'Removed loop', { hidden: 1 });
  add(ada.id, '2026-06-02', '07:15', 'Treadmill', { track: line().map((p) => [p[0], null, null, p[3], null, null]) });
  add(ada.id, '2026-07-02', '07:15', 'No recording', { track: null });
  const lastYear = add(ada.id, '2025-08-02', '07:15', 'Last year');
  add(bob.id, '2026-04-03', '07:15', 'Bob loop');

  const r = await s.call(ada.b, '/api/activities/map?year=2026');
  assert.equal(r.status, 200);
  assert.equal(r.body.year, 2026);
  assert.deepEqual(r.body.routes.map((x) => x.id), [kept, older], 'own routes with positions, newest first; private ones are still yours');
  assert.equal(r.body.total, 2);
  assert.equal(r.body.routes[1].name, 'Early loop');
  assert.equal(r.body.routes[1].local_time, '06:42');
  assert.ok(r.body.routes[1].line.length > 1 && r.body.routes[1].line.length <= 120);
  assert.ok(!JSON.stringify(r.body).includes('Bob loop'));
  assert.deepEqual((await s.call(ada.b, '/api/activities/map?year=2025')).body.routes.map((x) => x.id), [lastYear]);
  assert.deepEqual((await s.call(ada.b, '/api/activities/map?year=2024')).body, { year: 2024, total: 0, routes: [] });
  assert.equal((await s.call(ada.b, '/api/activities/map?year=nope')).status, 400);
  assert.equal((await s.call(new Browser(s.cfg.appUrl), '/api/activities/map?year=2026')).status, 401);
  assert.deepEqual((await s.call(bob.b, '/api/activities/map?year=2026')).body.routes.map((x) => x.name), ['Bob loop']);
  assert.equal((await new Browser(s.cfg.appUrl).fetch('/map')).status, 200, 'the page itself opens');

  // The week list shows each workout's start time.
  const list = (await s.call(ada.b, '/api/activities?year=2026')).body.items;
  assert.equal(list.find((a) => a.id === older).local_time, '06:42');
  assert.equal((await s.call(ada.b, '/api/search?q=early')).body.items[0].local_time, '06:42');
});

test('the Activity list gets a small drawing of each of your own routes, and of no one else\'s', async (t) => {
  const s = await start();
  t.after(s.close);
  const ada = await s.person('ada@example.com', 'Ada');
  const bob = await s.person('bob@example.com', 'Bob');
  const add = (user, date, track) => {
    const at = Date.parse(`${date}T07:00:00Z`) / 1000;
    const id = s.app.db.prepare(`INSERT INTO activities (user_id, start_utc, end_utc, local_date, local_time, sport, name, duration_s, distance_m, sources, updated_at)
      VALUES (?,?,?,?,'07:00','run','Loop',1800,4000,'garmin',0) RETURNING id`).get(user, at, at + 1800, date).id;
    if (track) s.app.db.prepare("INSERT INTO activity_tracks (activity_id, user_id, points, efforts, updated_at) VALUES (?,?,?,'{}',0)").run(id, user, JSON.stringify(track));
    return id;
  };
  const mine = add(ada.id, '2026-03-02', line(200));
  const indoor = add(ada.id, '2026-03-03', line().map((p) => [p[0], null, null, p[3], null, null]));
  const none = add(ada.id, '2026-03-04', null);
  const bobs = add(bob.id, '2026-03-02', line());

  const r = await s.call(ada.b, `/api/activities/sketches?ids=${mine},${indoor},${none},${bobs}`);
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body.sketches).map(Number), [mine], 'only your own routes that have positions');
  const pts = r.body.sketches[mine].flat();
  assert.ok(pts.length >= 2 && pts.length <= 70, 'thinned to a few dozen points');
  assert.deepEqual((await s.call(ada.b, '/api/activities/sketches?ids=')).body, { sketches: {} });
  assert.equal((await s.call(ada.b, `/api/activities/sketches?ids=${Array.from({ length: 101 }, (_, i) => i + 1).join(',')}`)).status, 400);
  assert.equal((await s.call(new Browser(s.cfg.appUrl), `/api/activities/sketches?ids=${mine}`)).status, 401);
});
