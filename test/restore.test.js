import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';

const P = ['garmin', 'apple'];
function account() {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','s',0)").run();
  return { db, store: createStore(db) };
}

test('an export restores into a fresh account, once, with corrections and routes', () => {
  const a = account();
  const start = 1_800_000_000;
  const rec = { start_utc: start, end_utc: start + 1800, local_date: '2027-01-15', sport: 'run', name: 'Loop', duration_s: 1800, distance_m: 5000 };
  a.store.ingest(1, 'garmin', P, { activities: [{ external_id: 'g1', rec }], daily: [{ date: '2027-01-15', metric: 'steps', value: 9000 }] });
  const id = a.db.prepare('SELECT id FROM activities').get().id;
  a.store.edit(1, id, { name: 'My loop', tags: 'race' }, P);
  a.db.prepare("INSERT INTO activity_tracks (activity_id, user_id, points, efforts, updated_at) VALUES (?,1,?,'{}',0)").run(id, JSON.stringify([[0, 44, -93, 0, 250, 120], [60, 44.001, -93, 100, 251, 130]]));
  const exported = {
    activities: a.db.prepare('SELECT * FROM activities').all().map((r) => ({ ...r })),
    activity_sources: a.db.prepare('SELECT activity_id, source, external_id, data FROM activity_sources').all().map((r) => ({ ...r, data: JSON.parse(r.data) })),
    activity_tracks: a.db.prepare('SELECT activity_id, points, efforts FROM activity_tracks').all().map((r) => ({ ...r, points: JSON.parse(r.points), efforts: JSON.parse(r.efforts) })),
    daily_values: a.db.prepare('SELECT date, metric, source, value FROM daily_values').all().map((r) => ({ ...r })),
  };
  const b = account();
  const first = b.store.restoreExport(1, JSON.parse(JSON.stringify(exported)), P);
  assert.deepEqual(first, { workouts: 1, recordings: 1, tracks: 1, daily: 1 });
  const got = b.store.activity(1, b.db.prepare('SELECT id FROM activities').get().id);
  assert.equal(got.activity.name, 'My loop');
  assert.equal(got.activity.tags, 'race');
  assert.equal(got.track.points.length, 2);
  const again = b.store.restoreExport(1, JSON.parse(JSON.stringify(exported)), P);
  assert.equal(again.workouts, 0, 'a second import adds no workout');
  assert.equal(b.db.prepare('SELECT COUNT(*) n FROM activities').get().n, 1);
  assert.throws(() => b.store.restoreExport(1, { activity_sources: 'nope' }, P));
});

test('hand-entered and file workouts come back from an export, and stay private', () => {
  const a = account();
  const start = 1_800_000_000;
  const manualId = a.store.addManual(1, { start_utc: start, end_utc: start + 3600, local_date: '2027-01-15', sport: 'strength', sport_raw: 'manual', duration_s: 3600 }, { notes: 'Legs' }, P);
  a.store.setPrivate(1, manualId, true);
  const track = { points: [[0, 44, -93, 0, 250, 120], [60, 44.001, -93, 100, 251, 130]], efforts: {} };
  a.store.addFile(1, { external_id: `f_${start + 86400}`, rec: { start_utc: start + 86400, end_utc: start + 88200, local_date: '2027-01-16', sport: 'run', sport_raw: 'file', duration_s: 1800, distance_m: 5000 }, track }, P);
  const exported = {
    activities: a.db.prepare('SELECT * FROM activities').all().map((r) => ({ ...r })),
    activity_sources: a.db.prepare('SELECT activity_id, source, external_id, data FROM activity_sources').all().map((r) => ({ ...r, data: JSON.parse(r.data) })),
    activity_tracks: a.db.prepare('SELECT activity_id, points, efforts FROM activity_tracks').all().map((r) => ({ ...r, points: JSON.parse(r.points), efforts: JSON.parse(r.efforts) })),
    photos: null,
  };
  const b = account();
  assert.deepEqual(b.store.restoreExport(1, JSON.parse(JSON.stringify(exported)), P), { workouts: 2, recordings: 2, tracks: 1, daily: 0 });
  const rows = b.db.prepare('SELECT sources, private, notes FROM activities ORDER BY start_utc').all().map((r) => ({ ...r }));
  assert.deepEqual(rows, [{ sources: 'manual', private: 1, notes: 'Legs' }, { sources: 'file', private: 0, notes: null }]);
  assert.equal(b.store.restoreExport(1, JSON.parse(JSON.stringify(exported)), P).workouts, 0, 'a second import adds nothing');
});

test('a private workout is kept from friends and still counts for its owner', async () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','a',0), (2,'i','b',0)").run();
  const store = createStore(db);
  const start = 1_800_000_000;
  store.ingest(1, 'garmin', P, { activities: [{ external_id: 'g1', rec: { start_utc: start, end_utc: start + 1800, local_date: '2027-01-15', sport: 'run', duration_s: 1800, distance_m: 5000 } }] });
  const id = db.prepare('SELECT id FROM activities').get().id;
  assert.equal(store.setPrivate(2, id, true), false, 'only the owner can change it');
  assert.equal(store.setPrivate(1, id, true), true);
  assert.equal(db.prepare('SELECT private FROM activities WHERE id = ?').get(id).private, 1);
  assert.equal(store.activity(1, id).activity.private, 1);
});

test('gear parts count from the day they were fitted', async () => {
  const { parseShoes, shoeMileage } = await import('../server/shoes.js');
  const [bike] = parseShoes([{ name: 'Road bike', category: 'bike', type: 'ride', from: '2026-01-01', parts: [{ name: 'Chain', from: '2026-03-01', limit_m: 3_000_000 }] }]);
  const rides = [['2026-02-01', 40_000], ['2026-03-05', 50_000], ['2026-04-01', 10_000]].map(([local_date, distance_m]) => ({ sport: 'ride', local_date, distance_m }));
  const [out] = shoeMileage([bike], rides);
  assert.equal(out.used_m, 100_000);
  assert.equal(out.parts[0].used_m, 60_000);
  assert.throws(() => parseShoes([{ name: 'x', type: 'ride', from: '2026-01-01', parts: [{ name: 'Chain', limit_m: 5 }] }]), /limit/);
});

test('the week ahead keeps the high, rain chance and wind per day', async () => {
  const { createPlaces } = await import('../server/places.js');
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','a',0)").run();
  const pts = JSON.stringify([[0, 45, -93, 0, 0, 0]]);
  db.prepare("INSERT INTO activities (user_id, start_utc, end_utc, local_date, local_time, sport, duration_s, distance_m, updated_at) VALUES (1, ?, ?, '2026-12-01', '07:00', 'run', 1800, 5000, 0)").run(Math.floor(Date.now() / 1000) - 86400, Math.floor(Date.now() / 1000) - 80000);
  const id = db.prepare('SELECT id FROM activities').get().id;
  db.prepare("INSERT INTO activity_tracks (activity_id, user_id, points, efforts, updated_at, gps, track_m) VALUES (?,1,?,'{}',0,1,5000)").run(id, pts);
  let asked;
  const places = createPlaces({ db, fetchImpl: async (u) => { asked = String(u); return { ok: true, json: async () => ({ daily: { time: ['2026-12-08'], temperature_2m_max: [31], precipitation_probability_max: [70], wind_speed_10m_max: [12], weather_code: [61] } }) }; } });
  const days = await places.weekAhead(1);
  assert.deepEqual(days, [{ date: '2026-12-08', high_c: 31, rain_pct: 70, wind_kmh: 12, code: 61 }]);
  assert.match(asked, /latitude=45\.0/);
});

test('a shared workout page shows totals and a trimmed route, and stops when revoked', async () => {
  const { createShare } = await import('../server/share.js');
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','a',0), (2,'i','b',0)").run();
  db.prepare("INSERT INTO activities (user_id, start_utc, end_utc, local_date, local_time, sport, name, duration_s, distance_m, updated_at) VALUES (1, 1, 2, '2026-12-01', '07:00', 'run', '<b>Loop</b>', 1830, 8046.72, 0)").run();
  const id = db.prepare('SELECT id FROM activities').get().id;
  const pts = Array.from({ length: 80 }, (_, i) => [i, 45 + i * 0.00045, -93, i * 50, 0, 150]);
  db.prepare("INSERT INTO activity_tracks (activity_id, user_id, points, efforts, updated_at, gps, track_m) VALUES (?,1,?,'{}',0,1,4000)").run(id, JSON.stringify(pts));
  const share = createShare({ db });
  assert.throws(() => share.create(2, id), /not found/i, 'only the owner can share');
  const path = share.create(1, id);
  assert.equal(share.create(1, id), path, 'one address per workout');
  const html = share.html(path.slice(3));
  assert.match(html, /5\.00 mi/);
  assert.match(html, /30:30/);
  assert.match(html, /&lt;b&gt;Loop/, 'the name is escaped');
  assert.match(html, /<polyline/);
  assert.doesNotMatch(html, /heart|bpm/i, 'no heart rate');
  assert.equal(share.html('x'.repeat(32)), null);
  share.revoke(1, id);
  assert.equal(share.html(path.slice(3)), null);
});

test('the QR writer makes a well formed code', async () => {
  const { qrMatrix } = await import('../public/qr.js');
  const { size, dark } = qrMatrix('http://127.0.0.1:3919/friend/sam');
  assert.equal(size, 29, 'a short address fits version 3');
  // Three finder squares, the fixed dark module and alternating timing patterns.
  for (const [x, y] of [[0, 0], [size - 7, 0], [0, size - 7]]) assert.ok(dark(x, y) && dark(x + 6, y + 6) && !dark(x + 1, y + 1) && dark(x + 3, y + 3));
  assert.ok(dark(8, size - 8));
  assert.deepEqual([8, 9, 10, 11].map((i) => dark(i, 6)), [true, false, true, false]);
  assert.equal(qrMatrix('x'.repeat(213)).size, 57);
  assert.throws(() => qrMatrix('x'.repeat(214)), /too long/);
});

test('password reset links work once, expire, and never reveal who has an account', async () => {
  const { createReset } = await import('../server/reset.js');
  const { createAuth } = await import('../server/auth.js');
  const db = openDb(':memory:');
  const mails = [];
  const audit = { log() {} }; const log = { warn() {}, error() {}, info() {} };
  const cfg = { localLogin: true, appUrl: 'https://vy.example', secretKey: Buffer.alloc(32, 1), oidc: { enabled: false } };
  const auth = { async changePassword(id, o) { if (o.next.length < 12) throw Object.assign(new Error('short'), { status: 400 }); changed.push([id, o.next]); } };
  const changed = [];
  db.prepare("INSERT INTO users (id, iss, sub, email, name, password_hash, created_at) VALUES (1,'local','a','ann@example.com','Ann','x',0), (2,'i','b','sso@example.com','Sso',NULL,0)").run();
  const r = createReset({ cfg, db, auth, mailer: { configured: () => true, async send(m) { mails.push(m); } }, audit, log });
  const same = await r.request('ann@example.com', '1.1.1.1');
  assert.deepEqual(await r.request('nobody@example.com', '1.1.1.2'), same, 'same answer for an unknown address');
  assert.deepEqual(await r.request('sso@example.com', '1.1.1.3'), same, 'and for an account with no password');
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, 'ann@example.com');
  const token = mails[0].text.match(/#([A-Za-z0-9_-]+)/)[1];
  await assert.rejects(r.complete(token, 'short', '2.2.2.2'), /short/);
  assert.deepEqual(await r.complete(token, 'a-long-new-password', '2.2.2.2'), { ok: true });
  assert.deepEqual(changed, [[1, 'a-long-new-password']]);
  await assert.rejects(r.complete(token, 'another-long-password', '2.2.2.2'), /expired or was already used/);
  // Asking again replaces the earlier link, and an expired link is refused.
  await r.request('ann@example.com', '1.1.1.4');
  const t2 = mails.at(-1).text.match(/#([A-Za-z0-9_-]+)/)[1];
  db.prepare('UPDATE password_resets SET expires_at = 1').run();
  await assert.rejects(r.complete(t2, 'a-long-new-password', '3.3.3.3'), /expired/);
  // Without email, nothing is sent and the answer does not change.
  const off = createReset({ cfg, db, auth, mailer: { configured: () => false, async send() { throw new Error('no'); } }, audit, log });
  assert.deepEqual(await off.request('ann@example.com', '4.4.4.4'), same);
});

test('a shared address goes with its workout, and never shows a new one that gets the same id', async () => {
  const { createShare } = await import('../server/share.js');
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','a',0), (2,'i','b',0)").run();
  const add = (user) => db.prepare("INSERT INTO activities (user_id, start_utc, end_utc, local_date, local_time, sport, name, duration_s, updated_at) VALUES (?, 1, 2, '2026-12-01', '07:00', 'run', 'Loop', 1800, 0) RETURNING id").get(user).id;
  const share = createShare({ db });
  const id = add(1);
  const token = share.create(1, id).slice(3);
  db.prepare('DELETE FROM activities WHERE id = ?').run(id);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activity_shares').get().n, 0, 'the address went with the workout');
  assert.equal(add(2), id, 'SQLite gives the next workout the same id');
  assert.equal(share.html(token), null);
  // Deleting a person takes their addresses too.
  const t2 = share.create(2, id).slice(3);
  db.prepare('DELETE FROM users WHERE id = 2').run();
  assert.equal(share.html(t2), null);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM activity_shares').get().n, 0);
});

test('addresses left behind by deleted workouts are cleared when the database is upgraded', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'voyageur-shares-'));
  try {
    let db = openDb(dir);
    db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (1,'i','a',0), (2,'i','b',0)").run();
    const add = () => db.prepare("INSERT INTO activities (user_id, start_utc, end_utc, local_date, sport, updated_at) VALUES (2, 1, 2, '2026-12-01', 'run', 0) RETURNING id").get().id;
    const id = add();
    const other = add();
    // The table as it was before, with one good address, one for a deleted workout, and one whose id now belongs to someone else.
    const v = db.prepare('SELECT v FROM schema_version').get().v;
    db.exec(`DROP TABLE activity_shares;
      CREATE TABLE activity_shares (token TEXT PRIMARY KEY, activity_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL);
      CREATE UNIQUE INDEX activity_shares_activity ON activity_shares(activity_id);`);
    db.prepare("INSERT INTO activity_shares VALUES ('good', ?, 2, 0), ('gone', 999, 1, 0), ('other', ?, 1, 0)").run(id, other);
    // Step back before the shares upgrade, and undo the one after it (which import wrote a daily reading).
    db.exec('ALTER TABLE daily_values DROP COLUMN batch; DROP TABLE daily_batch;');
    db.prepare('UPDATE schema_version SET v = ?').run(v - 2);
    db.close();
    db = openDb(dir);
    assert.deepEqual(db.prepare('SELECT token FROM activity_shares').all().map((r) => r.token), ['good']);
    assert.throws(() => db.prepare('INSERT INTO activity_shares VALUES (?, 12345, 1, 0)').run('nowhere'), /FOREIGN KEY/);
    db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
