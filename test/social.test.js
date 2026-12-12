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

test('in a challenge, someone who joined shows by name only to their friends', async () => {
  const { db, ann, bob, eve, call, month } = setup();
  // Eve is Ann's friend but not Bob's.
  db.prepare('INSERT INTO friendships (user_a, user_b, created_at) VALUES (?,?,0)').run(ann, eve);
  const { id } = (await call(ann, 'POST', '/api/challenges', { title: 'Km', metric: 'distance', sport: 'run', month })).body;
  await call(bob, 'POST', `/api/challenges/${id}/join`);
  await call(eve, 'POST', `/api/challenges/${id}/join`);
  const names = async (who) => (await call(who, 'GET', '/api/challenges')).body.items[0].board.map((r) => r.name).sort();
  assert.deepEqual(await names(bob), ['Ann', 'Another member', 'Bob']);
  assert.deepEqual(await names(eve), ['Ann', 'Another member', 'Eve']);
  assert.deepEqual(await names(ann), ['Ann', 'Bob', 'Eve'], 'the creator is friends with everyone who could join');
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

test('a team challenge pools everyone toward a goal, and a duel is only between two friends', async () => {
  const { ann, bob, eve, db, call, month } = setup();
  assert.equal((await call(ann, 'POST', '/api/challenges', { kind: 'team', title: 'Team', metric: 'distance', sport: '', month })).status, 400, 'a team needs a goal');
  const team = (await call(ann, 'POST', '/api/challenges', { kind: 'team', title: 'Team', metric: 'distance', sport: '', month, goal: 10000 })).body.id;
  assert.equal((await call(bob, 'GET', '/api/challenges')).body.items[0].total, null, 'the total is only for people who joined');
  await call(bob, 'POST', `/api/challenges/${team}/join`);
  const t = (await call(bob, 'GET', '/api/challenges')).body.items[0];
  assert.deepEqual([t.kind, t.goal, t.total], ['team', 10000, 2000]);

  assert.equal((await call(ann, 'POST', '/api/challenges', { kind: 'duel', metric: 'distance', sport: '', opponent: eve, week: 'this' })).status, 400, 'eve is not a friend');
  assert.equal((await call(ann, 'POST', '/api/challenges', { kind: 'duel', metric: 'steps', sport: '', opponent: bob, week: 'this' })).status, 400);
  const duel = (await call(ann, 'POST', '/api/challenges', { kind: 'duel', metric: 'distance', sport: '', opponent: bob, week: 'this' })).body.id;
  db.prepare('INSERT INTO friendships (user_a, user_b, created_at) VALUES (?,?,0)').run(Math.min(ann, eve), Math.max(ann, eve));
  const seen = (u) => (call(u, 'GET', '/api/challenges').then((r) => r.body.items.filter((i) => i.kind === 'duel')));
  assert.equal((await seen(eve)).length, 0, 'a third friend never sees a duel');
  assert.equal((await call(eve, 'POST', `/api/challenges/${duel}/join`)).status, 404);
  const mine = (await seen(ann))[0];
  assert.deepEqual([mine.title, mine.opponent], ['Duel with Bob', 'Bob']);
  await call(bob, 'POST', `/api/challenges/${duel}/join`);
  assert.deepEqual((await seen(bob))[0].board.map((r) => [r.name, r.value]), [['Ann', 2000], ['Bob', 0]]);
});
