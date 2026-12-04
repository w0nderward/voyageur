import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { createFriends } from '../server/friends.js';
import { createSocial } from '../server/social.js';

function setup() {
  const db = openDb(':memory:');
  const store = createStore(db);
  const user = (name) => db.prepare("INSERT INTO users (iss, sub, name, created_at) VALUES ('t', ?, ?, 0) RETURNING id").get(name, name).id;
  const [ann, bob, eve] = ['Ann', 'Bob', 'Eve'].map(user);
  const friends = createFriends({ cfg: {}, db, auth: {}, audit: {}, mailer: {}, log: {} });
  const social = createSocial({ db, friends, stepsOf: (u, from, to) => Object.values(store.daily(u, from, to, ['apple'])).reduce((n, d) => n + (d.steps?.value || 0), 0) });
  db.prepare('INSERT INTO friendships (user_a, user_b, created_at) VALUES (?,?,0)').run(ann, bob);
  const start = Math.floor(Date.now() / 1000) - 3600;
  const today = new Date().toISOString().slice(0, 10);
  store.ingest(ann, 'garmin', ['garmin'], { activities: [{ external_id: 'g', rec: { start_utc: start, end_utc: start + 600, local_date: today, sport: 'run', duration_s: 600, distance_m: 2000 } }] });
  const act = db.prepare('SELECT id FROM activities').get().id;
  // Calls the real route with a stand-in request.
  async function call(userId, method, path, body) {
    let out;
    const req = { method, headers: { 'content-type': 'application/json' }, on(ev, fn) { if (ev === 'data' && body) fn(Buffer.from(JSON.stringify(body))); if (ev === 'end') fn(); return this; } };
    const who = () => ({ userId });
    try {
      await social.route(req, null, new URL(`http://x${path}`), { send: (r, status, b) => { out = { status, body: b }; }, requireSession: who, mutating: who });
    } catch (e) { out = { status: e.status, body: { error: e.message } }; }
    return out;
  }
  return { db, store, ann, bob, eve, act, call, today, month: today.slice(0, 7) };
}

test('only friends can react, and comments are not shown to other friends', async () => {
  const { db, ann, bob, eve, act, call } = setup();
  assert.equal((await call(eve, 'POST', `/api/activities/${act}/kudos`)).status, 404);
  assert.equal((await call(bob, 'POST', `/api/activities/${act}/kudos`)).status, 200);
  assert.equal((await call(bob, 'POST', `/api/activities/${act}/comments`, { text: 'Nice' })).status, 201);
  db.prepare('INSERT INTO friendships (user_a, user_b, created_at) VALUES (?,?,0)').run(ann, eve);
  assert.equal((await call(eve, 'GET', `/api/activities/${act}/reactions`)).body.comments.length, 0);
  const mine = (await call(ann, 'GET', `/api/activities/${act}/reactions`)).body;
  assert.deepEqual([mine.from, mine.comments[0].text], [['Bob'], 'Nice']);
  assert.equal((await call(eve, 'DELETE', `/api/comments/${mine.comments[0].id}`)).status, 404);
  db.prepare("UPDATE users SET settings = ? WHERE id = ?").run('{"share":{"recent":false}}', ann);
  assert.equal((await call(bob, 'GET', `/api/activities/${act}/reactions`)).status, 404);
});

test('challenge totals are only shown to people who joined', async () => {
  const { ann, bob, eve, call, month } = setup();
  const { id } = (await call(ann, 'POST', '/api/challenges', { title: 'Km', metric: 'distance', sport: 'run', month })).body;
  assert.equal((await call(eve, 'GET', '/api/challenges')).body.items.length, 0);
  assert.equal((await call(eve, 'POST', `/api/challenges/${id}/join`)).status, 404);
  assert.equal((await call(bob, 'GET', '/api/challenges')).body.items[0].board, null);
  await call(bob, 'POST', `/api/challenges/${id}/join`);
  assert.deepEqual((await call(bob, 'GET', '/api/challenges')).body.items[0].board.map((r) => [r.name, r.value]), [['Ann', 2000], ['Bob', 0]]);
  assert.equal((await call(bob, 'DELETE', `/api/challenges/${id}`)).status, 403);
});

test('steps are shared only as a month total, and only after joining a step challenge', async () => {
  const { store, ann, bob, call, today, month } = setup();
  store.ingest(ann, 'apple', ['apple'], { daily: [{ date: today, metric: 'steps', value: 4321 }] });
  assert.equal((await call(ann, 'POST', '/api/challenges', { title: 'Walk', metric: 'steps', sport: 'run', month })).status, 400);
  const { id } = (await call(ann, 'POST', '/api/challenges', { title: 'Walk', metric: 'steps', sport: '', month })).body;
  assert.equal((await call(bob, 'GET', '/api/challenges')).body.items[0].board, null);
  await call(bob, 'POST', `/api/challenges/${id}/join`);
  assert.deepEqual((await call(bob, 'GET', '/api/challenges')).body.items[0].board.map((r) => r.value), [4321, 0]);
});
