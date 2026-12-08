import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createFriends } from '../server/friends.js';
import { createSocial } from '../server/social.js';
import { createFeed, routeLines, HIDE_M, FEED_DAYS } from '../server/feed.js';
import { iso } from '../server/streaks.js';

// A straight line north, one point about every 50 m, then back past the start.
const north = (i) => [i, 45 + i * 0.00045, -93, i * 50];
const METRE = 1 / 111195;
const away = (g) => Math.abs(g[0] - 45) / METRE;

test('a shared route loses everything near where it started and finished, also when passing again', () => {
  const out = Array.from({ length: 41 }, (_, i) => north(i)); // 0 to 2 km
  const back = Array.from({ length: 60 }, (_, i) => north(40 - i)); // back through the start and beyond
  const lines = routeLines([...out, ...back], { hide: HIDE_M, most: 1000 });
  const ends = [0, -19 * 0.00045 / METRE];
  const all = lines.flat();
  assert.ok(all.length > 20);
  for (const g of all) for (const e of ends) assert.ok(Math.abs((g[0] - 45) / METRE - e) > HIDE_M);
  assert.ok(lines.length > 1, 'cut into stretches, not joined across the hidden area');
  assert.deepEqual(routeLines(out.slice(0, 7), { hide: HIDE_M }), [], 'too short to show at all');
  assert.ok(away(routeLines(out)[0][0]) < 1, 'your own route is whole');
});

test('friends get only what is shared, and never heart rate', () => {
  const db = openDb(':memory:');
  const user = (name) => db.prepare("INSERT INTO users (iss, sub, name, created_at) VALUES ('t', ?, ?, 0) RETURNING id").get(name, name).id;
  const [ann, bob, eve] = ['Ann', 'Bob', 'Eve'].map(user);
  db.prepare('INSERT INTO friendships (user_a, user_b, created_at) VALUES (?,?,0)').run(ann, bob);
  const friends = createFriends({ cfg: {}, db, auth: {}, audit: {}, mailer: {}, log: {} });
  const social = createSocial({ db, friends, stepsOf: () => 0 });
  const feed = createFeed({ db, friends, social });
  const today = Math.floor(Date.now() / 86400_000);
  const add = (date, hidden = 0) => db.prepare("INSERT INTO activities (user_id, start_utc, end_utc, local_date, local_time, sport, name, duration_s, distance_m, elevation_m, avg_hr, kcal, sources, hidden, updated_at) VALUES (?,?,?,?,'07:00','run','Home loop',1800,5000,40,151,300,'garmin',?,0) RETURNING id")
    .get(ann, dayNumber(date) * 86400, dayNumber(date) * 86400 + 1800, date, hidden).id;
  const dayNumber = (d) => Date.parse(d) / 86400_000;
  const id = add(iso(today));
  add(iso(today - FEED_DAYS - 5));
  add(iso(today - 1), 1);
  db.prepare("INSERT INTO activity_tracks (activity_id, user_id, points, efforts, updated_at, gps, track_m) VALUES (?,?,?,'{}',0,1,5000)").run(id, ann, JSON.stringify(Array.from({ length: 60 }, (_, i) => [...north(i), 10, 150])));
  db.prepare("INSERT INTO photos (token, user_id, activity_id, data, created_at) VALUES ('p1', ?, ?, x'ffd8', 0)").run(ann, id);

  const [item, ...rest] = feed.feed(bob).items;
  assert.equal(rest.length, 0, 'old and removed workouts stay out');
  assert.deepEqual(Object.keys(item).sort(), ['distance_m', 'duration_s', 'id', 'kind', 'local_date', 'local_time', 'mine', 'name', 'owner', 'photos', 'reactions', 'route', 'sport']);
  assert.deepEqual([item.name, item.local_time, item.photos], ['Home loop', null, ['p1']]);
  assert.ok(item.route[0].every((g) => g.length === 2 && away(g) > HIDE_M));
  assert.ok(feed.photo(bob, 'p1'));
  assert.throws(() => feed.photo(eve, 'p1'), /not found/);
  assert.equal(feed.feed(eve).items.length, 0);
  assert.equal(feed.feed(ann).items.length, 0, 'you never appear in your own friends feed');
  assert.equal(feed.feed(bob, null, 'ride').items.length, 0, 'the sport filter applies');
  assert.equal(feed.feed(bob, null, 'run').items.length, 1);

  // A private workout and its photo are gone for friends, and still there for its owner.
  db.prepare('UPDATE activities SET private = 1 WHERE id = ?').run(id);
  assert.equal(feed.feed(bob).items.length, 0, 'a private workout is not in a friend\'s feed');
  assert.throws(() => feed.photo(bob, 'p1'), /not found/);
  assert.ok(feed.photo(ann, 'p1'));
  db.prepare('UPDATE activities SET private = 0 WHERE id = ?').run(id);

  const share = (s) => db.prepare('UPDATE users SET settings = ? WHERE id = ?').run(JSON.stringify({ share: s }), ann);
  share({ name: false, map: false, photos: false, distance: false });
  const [plain] = feed.feed(bob).items;
  assert.deepEqual([plain.name, plain.route, plain.photos, plain.distance_m], [null, [], [], null]);
  assert.throws(() => feed.photo(bob, 'p1'), /not found/);
  share({ recent: false });
  assert.equal(feed.feed(bob).items.length, 0);
  assert.throws(() => feed.photo(bob, 'p1'), /not found/);
  assert.ok(feed.photo(ann, 'p1'));
  assert.throws(() => feed.feed(bob, 'x'), /page marker/);
});
