import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, now } from '../server/db.js';
import { createStore } from '../server/store.js';
import { createFriends } from '../server/friends.js';
import { createSocial } from '../server/social.js';
import { createNotifications } from '../server/notifications.js';

function setup() {
  const db = openDb(':memory:');
  const store = createStore(db);
  const user = (name) => db.prepare("INSERT INTO users (iss, sub, name, created_at) VALUES ('t', ?, ?, ?) RETURNING id").get(name, name, now() - 30 * 86400).id;
  const [ann, bob, eve] = ['Ann', 'Bob', 'Eve'].map(user);
  const friends = createFriends({ cfg: {}, db, auth: {}, audit: {}, mailer: {}, log: {} });
  const social = createSocial({ db, friends, stepsOf: () => 0 });
  const note = { latest: null };
  const n = createNotifications({ db, friends, social, updateNote: () => (note.latest ? { latest: note.latest, at: now() } : null) });
  db.prepare('INSERT INTO friendships (user_a, user_b, created_at) VALUES (?,?,0)').run(ann, bob);
  const start = now() - 3600;
  const today = new Date().toISOString().slice(0, 10);
  store.ingest(ann, 'garmin', ['garmin'], { activities: [{ external_id: 'g', rec: { start_utc: start, end_utc: start + 600, local_date: today, sport: 'run', duration_s: 600, distance_m: 2000 } }] });
  const act = db.prepare('SELECT id FROM activities').get().id;
  // Everyone starts caught up a little in the past.
  db.prepare('UPDATE users SET notif_seen = ?').run(now() - 50);
  return { db, ann, bob, eve, act, n, note, month: today.slice(0, 7) };
}

test('kudos, comments and friend requests reach the right person, and opening the list clears the count', () => {
  const { db, ann, bob, eve, act, n } = setup();
  assert.equal(n.build(ann, false).unread, 0);
  db.prepare('INSERT INTO kudos (activity_id, user_id, created_at) VALUES (?,?,?)').run(act, bob, now());
  db.prepare('INSERT INTO comments (activity_id, user_id, text, created_at) VALUES (?,?,?,?)').run(act, bob, 'Strong finish', now());
  db.prepare('INSERT INTO friend_requests (from_id, to_id, created_at) VALUES (?,?,?)').run(eve, ann, now());
  const got = n.build(ann, false);
  assert.deepEqual(got.items.map((i) => i.type).sort(), ['comment', 'friend_request', 'kudos']);
  assert.equal(got.unread, 3);
  assert.equal(n.build(bob, false).items.length, 0);
  // Your own kudos on your own workout are not news.
  db.prepare('INSERT INTO kudos (activity_id, user_id, created_at) VALUES (?,?,?)').run(act, ann, now());
  assert.equal(n.build(ann, false).items.filter((i) => i.type === 'kudos').length, 1);
  // Opening the list moves "seen" forward. A request you have not answered stays listed, no longer counted.
  db.prepare('UPDATE users SET notif_seen = ? WHERE id = ?').run(now() + 5, ann);
  const after = n.build(ann, false);
  assert.equal(after.unread, 0);
  assert.equal(after.items.some((i) => i.type === 'friend_request'), true);
});

test('someone who is no longer a friend does not show up', () => {
  const { db, ann, bob, act, n } = setup();
  db.prepare('INSERT INTO kudos (activity_id, user_id, created_at) VALUES (?,?,?)').run(act, bob, now());
  db.prepare('DELETE FROM friendships').run();
  assert.equal(n.build(ann, false).items.length, 0);
});

test('challenge invites, joins and results', () => {
  const { db, ann, bob, n, month } = setup();
  const id = db.prepare("INSERT INTO challenges (creator_id, title, metric, sport, month, created_at) VALUES (?, 'Km', 'distance', 'run', ?, ?) RETURNING id").get(ann, month, now()).id;
  db.prepare('INSERT INTO challenge_members (challenge_id, user_id, joined_at) VALUES (?,?,?)').run(id, ann, now());
  assert.deepEqual(n.build(bob, false).items.map((i) => i.type), ['challenge_invite']);
  db.prepare('INSERT INTO challenge_members (challenge_id, user_id, joined_at) VALUES (?,?,?)').run(id, bob, now());
  assert.deepEqual(n.build(bob, false).items.map((i) => i.type), []);
  assert.deepEqual(n.build(ann, false).items.map((i) => i.type), ['challenge_join']);
  // A finished month tells its members where they placed.
  const old = new Date(Date.now() - 20 * 86400_000).toISOString().slice(0, 7);
  const prev = db.prepare("INSERT INTO challenges (creator_id, title, metric, sport, month, created_at) VALUES (?, 'Old', 'sessions', '', ?, ?) RETURNING id").get(ann, old, now() - 40 * 86400).id;
  db.prepare('INSERT INTO challenge_members (challenge_id, user_id, joined_at) VALUES (?,?,?)').run(prev, ann, now() - 40 * 86400);
  db.prepare('INSERT INTO challenge_members (challenge_id, user_id, joined_at) VALUES (?,?,?)').run(prev, bob, now() - 40 * 86400);
  const ended = n.build(bob, false).items.find((i) => i.type === 'challenge_end');
  if (old < new Date().toISOString().slice(0, 7)) assert.deepEqual([ended?.of, ended?.place >= 1], [2, true]);
});

test('a duel invite made late last month still arrives while the duel runs', () => {
  const { db, ann, bob, n } = setup();
  const day = (d) => new Date(Date.now() + d * 86400_000).toISOString().slice(0, 10);
  const last = new Date(Date.now() - 35 * 86400_000).toISOString().slice(0, 7);
  const add = (to) => db.prepare("INSERT INTO challenges (creator_id, title, metric, sport, month, created_at, kind, from_date, to_date, opponent_id) VALUES (?, 'Duel', 'distance', 'run', ?, ?, 'duel', ?, ?, ?) RETURNING id").get(ann, last, now(), day(-3), to, bob).id;
  const id = add(day(4));
  db.prepare('INSERT INTO challenge_members (challenge_id, user_id, joined_at) VALUES (?,?,?)').run(id, ann, now());
  assert.deepEqual(n.build(bob, false).items.map((i) => i.type), ['challenge_invite']);
  // One that is already over is not an invite.
  db.prepare('UPDATE challenges SET to_date = ? WHERE id = ?').run(day(-1), id);
  assert.deepEqual(n.build(bob, false).items.map((i) => i.type), []);
});

test('admins also see things that need a look; other people do not', () => {
  const { db, ann, bob, n, note } = setup();
  db.prepare("INSERT INTO sync_log (user_id, source, at, ok, summary) VALUES (?, 'garmin', ?, 0, 'Login failed')").run(bob, now());
  db.prepare("INSERT INTO garmin_accounts (user_id, key_enc, status, created_at) VALUES (?, 'x', 'auth_error', ?)").run(bob, now());
  note.latest = '9.9.9';
  const admin = n.build(ann, true).items.filter((i) => i.admin).map((i) => i.type).sort();
  assert.deepEqual(admin, ['admin_reconnect', 'admin_sync', 'admin_update']);
  assert.equal(n.build(ann, false).items.some((i) => i.admin), false);
});
