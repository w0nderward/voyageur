import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createFriends } from '../server/friends.js';
import { createSocial } from '../server/social.js';
import { createFeed, routeLines, privacyZone, zoneSizeOf, CELL_M, ZONE_MIN_M, FEED_DAYS } from '../server/feed.js';
import { iso } from '../server/streaks.js';

// A straight line north, one point about every 50 m, then back past the start.
const north = (i) => [i, 45 + i * 0.00045, -93, i * 50];
const METRE = 1 / 111195;
const away = (g) => Math.abs(g[0] - 45) / METRE;

const KEY = Buffer.alloc(32, 7);
const HIDE_M = 200; // nothing shown this close to where a shared route starts or ends, whatever the zone

test('a shared route loses everything near where it started and finished, also when passing again', () => {
  const out = Array.from({ length: 61 }, (_, i) => north(i)); // 0 to 3 km
  const back = Array.from({ length: 90 }, (_, i) => north(60 - i)); // back through the start and beyond
  const lines = routeLines([...out, ...back], { hide: KEY, most: 1000 });
  const ends = [0, -29 * 0.00045 / METRE];
  const all = lines.flat();
  assert.ok(all.length > 20);
  for (const g of all) for (const e of ends) assert.ok(Math.abs((g[0] - 45) / METRE - e) > HIDE_M);
  assert.ok(lines.length > 1, 'cut into stretches, not joined across the hidden area');
  assert.deepEqual(routeLines(out.slice(0, 7), { hide: KEY }), [], 'too short to show at all');
  assert.ok(away(routeLines(out)[0][0]) < 1, 'your own route is whole');
});

test('the privacy zone is not centred on the start, and is the same for every route from that door', () => {
  const metresTo = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180));
  let offCentre = 0;
  for (let k = 0; k < 200; k++) {
    const door = [44.9 + k * 0.0137, -93.2 + k * 0.0091];
    const z = privacyZone(door, KEY);
    assert.ok(z.radius >= ZONE_MIN_M && z.radius <= 900);
    assert.ok(metresTo(door, z.centre) <= z.radius - 200, 'the door is well inside its zone');
    if (metresTo(door, z.centre) > 20) offCentre++;
    // A few metres away (GPS jitter at the same door) gives the very same zone unless it is another square.
    const near = [door[0] + 0.00002, door[1]];
    if (Math.floor((near[0] * 111320) / CELL_M) === Math.floor((door[0] * 111320) / CELL_M)) assert.deepEqual(privacyZone(near, KEY), z);
  }
  assert.ok(offCentre > 180, 'zones are not centred on the start point');
  assert.notDeepEqual(privacyZone([45, -93], KEY), privacyZone([45, -93], Buffer.alloc(32, 8)), 'another server key moves the zones');
});

test('each person picks a small, medium or large privacy zone', () => {
  const metresTo = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180));
  for (const [size, scale] of [['small', 0.5], ['medium', 1], ['large', 2]]) {
    for (let k = 0; k < 100; k++) {
      const door = [44.9 + k * 0.0137, -93.2 + k * 0.0091];
      const z = privacyZone(door, KEY, size);
      assert.ok(z.radius >= ZONE_MIN_M * scale && z.radius <= 900 * scale, size);
      assert.ok(metresTo(door, z.centre) <= z.radius - 200 * scale, `the door is well inside the ${size} zone`);
    }
  }
  assert.deepEqual(privacyZone([45, -93], KEY, 'nonsense'), privacyZone([45, -93], KEY), 'an unknown size is medium');
  assert.equal(zoneSizeOf({ zoneSize: 'toString' }), 'medium');
  // A route that runs 1.2 km out from the door and back: a bigger zone hides more of it.
  const out = Array.from({ length: 25 }, (_, i) => [i * 60, 45 + (i * 50) / 111320, -93]);
  const route = [...out, ...out.slice().reverse().map(([t, la, lo]) => [t + 1500, la, lo])];
  const shown = (size) => routeLines(route, { hide: KEY, size }).flat().length;
  assert.ok(shown('small') > shown('medium') && shown('medium') > shown('large'), 'small shows more of the route than medium, and large less');
});

test('friends get only what is shared, and never heart rate', () => {
  const db = openDb(':memory:');
  const user = (name) => db.prepare("INSERT INTO users (iss, sub, name, created_at) VALUES ('t', ?, ?, 0) RETURNING id").get(name, name).id;
  const [ann, bob, eve] = ['Ann', 'Bob', 'Eve'].map(user);
  db.prepare('INSERT INTO friendships (user_a, user_b, created_at) VALUES (?,?,0)').run(ann, bob);
  const friends = createFriends({ cfg: {}, db, auth: {}, audit: {}, mailer: {}, log: {} });
  const social = createSocial({ db, friends, stepsOf: () => 0 });
  const feed = createFeed({ db, friends, social, zoneKey: KEY });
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

  // Opening one workout follows the feed's rules, and splits and elevation stay off until chosen.
  share({});
  const closed = feed.one(bob, id);
  assert.deepEqual([closed.name, closed.climb_m, closed.splits, closed.elevation], ['Home loop', null, null, []]);
  assert.ok(!('avg_hr' in closed) && !('kcal' in closed));
  share({ splits: true });
  const open = feed.one(bob, id);
  assert.equal(open.climb_m, 40);
  assert.ok(Array.isArray(open.splits.km) && open.elevation.length < 60, 'elevation leaves out the hidden zones');
  share({ splits: true, time: false });
  assert.equal(feed.one(bob, id).splits, null, 'splits would give the time away');
  share({ recent: false });
  assert.throws(() => feed.one(bob, id), /not found/);
  share({});
  assert.throws(() => feed.one(eve, id), /not found/);
  assert.throws(() => feed.one(ann, id), /not found/);
  db.prepare('UPDATE activities SET private = 1 WHERE id = ?').run(id);
  assert.throws(() => feed.one(bob, id), /not found/);
});
