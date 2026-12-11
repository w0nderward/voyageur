import test from 'node:test';
import assert from 'node:assert/strict';
import { createVerify, createPublicKey, verify, randomBytes } from 'node:crypto';
import { encrypt, vapidHeader, newVapidKeys, allowedEndpoint } from '../server/push.js';
import { createPhone, localNow, reminderText } from '../server/phone.js';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { makeSealer } from '../server/security.js';
import { createServer } from 'node:http';
import { createApp } from '../server/index.js';
import { loadConfig } from '../server/config.js';
import { listen } from './fixtures.js';

const b = (s) => Buffer.from(s, 'base64url');

test('push messages match the RFC 8291 example', () => {
  const out = encrypt('When I grow up, I want to be a watermelon',
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg',
    { privateKey: b('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), salt: b('DGv6ra1nlYgDCS1FRnbzlw') });
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('the push signature verifies and only real push services are accepted', () => {
  const keys = newVapidKeys();
  const header = vapidHeader('https://web.push.apple.com/abc', keys, 'mailto:a@x.test', 1000);
  const [, jwt] = header.match(/t=([^,]+)/);
  const [h, p, sig] = jwt.split('.');
  const pub = b(keys.publicKey);
  const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, b(sig)));
  assert.equal(JSON.parse(b(p)).aud, 'https://web.push.apple.com');
  assert.ok(allowedEndpoint('https://fcm.googleapis.com/fcm/send/x'));
  for (const bad of ['http://web.push.apple.com/x', 'https://192.168.1.1/x', 'https://push.apple.com.evil.test/x', 'https://web.push.apple.com:8443/x']) assert.equal(allowedEndpoint(bad), false, bad);
});

test('a reminder is sent once in the evening, in the person’s own time zone', async () => {
  const db = openDb(':memory:');
  const store = createStore(db);
  const settings = { stepGoal: 8000, reminder: { hour: 19, zone: 'America/Chicago' }, races: [{ name: 'Spring; 10K', date: '2027-03-01', distance_m: 10000 }], timeOff: [{ from: '2026-12-20', to: '2026-12-21', kind: 'injury', note: 'knee-secret' }] };
  const me = db.prepare("INSERT INTO users (iss, sub, created_at, settings) VALUES ('t','a',0,?) RETURNING id").get(JSON.stringify(settings)).id;
  store.ingest(me, 'apple', ['garmin', 'apple'], { daily: [{ date: '2026-12-03', metric: 'steps', value: 9000 }, { date: '2026-12-04', metric: 'steps', value: 5000 }] });
  const sent = [];
  const phone = createPhone({ cfg: { appUrl: 'https://v.test' }, db, store, sealer: makeSealer(randomBytes(32).toString('base64')), log: { warn() {} }, priorityOf: () => ['garmin', 'apple'], fetchImpl: async (url) => { sent.push(url); return { ok: true, status: 201 }; } });
  const ua = newVapidKeys();
  const authKey = randomBytes(16).toString('base64url');
  phone.subscribe(me, { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: ua.publicKey, auth: authKey } });
  // Someone who only knows this device's address cannot move its reminders to their own account.
  const other = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','b',0) RETURNING id").get().id;
  assert.throws(() => phone.subscribe(other, { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: newVapidKeys().publicKey, auth: randomBytes(16).toString('base64url') } }), { status: 409 });
  assert.equal(phone.status(me, settings).devices, 1);
  phone.subscribe(me, { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: ua.publicKey, auth: authKey } });
  const at = (iso) => Date.parse(iso) / 1000;
  assert.deepEqual(localNow(at('2026-12-05T01:30:00Z'), 'America/Chicago'), { date: '2026-12-04', hour: 19 });
  assert.equal(await phone.run(at('2026-12-04T20:00:00Z')), 0, 'too early');
  assert.equal(await phone.run(at('2026-12-05T01:30:00Z')), 1);
  assert.equal(await phone.run(at('2026-12-05T02:30:00Z')), 0, 'once a day');
  assert.equal(reminderText({}, { goal: 8000, today: 9000 }, {}, '2026-12-04'), null);
  // The weekly goal: quiet while there is room, a nudge once at most one spare day is left, the old message on Sunday.
  assert.equal(reminderText({}, null, { goal: 3, thisWeek: 0 }, '2026-12-01'), null, 'Tuesday with 6 days left');
  assert.match(reminderText({}, null, { goal: 3, thisWeek: 0 }, '2026-12-03'), /3 more workouts to hit your weekly goal, with 4 days left/, 'Thursday');
  assert.match(reminderText({}, null, { goal: 4, thisWeek: 1 }, '2026-12-05'), /3 more workouts.*2 days left/);
  assert.equal(reminderText({}, null, { goal: 3, thisWeek: 3 }, '2026-12-05'), null, 'goal met');
  assert.doesNotMatch(reminderText({}, null, { goal: 3, thisWeek: 2, current: 9 }, '2026-12-05'), /streak/, 'Saturday, streak safe');
  assert.match(reminderText({}, null, { goal: 3, thisWeek: 2, current: 9 }, '2026-12-06'), /1 more workout to hit your weekly goal/);
  assert.match(reminderText({}, null, { goal: 3, thisWeek: 0, current: 9 }, '2026-12-06'), /Log a workout today to keep your 9-week streak/);
  const cal = phone.calendar(phone.createFeed(me, 'calendar'), at('2026-12-04T00:00:00Z'));
  assert.ok(cal.includes('SUMMARY:Race: Spring\\; 10K') && cal.includes('Long run') && !cal.includes('knee-secret'));
  const token = phone.createFeed(me, 'widget');
  assert.equal(phone.widget(token, '2026-12-04').steps, 5000);
  const wd = phone.widget(token, '2026-12-04');
  assert.equal(typeof wd.strain, 'number');
  assert.ok('recovery' in wd && 'energy' in wd && 'sleepScore' in wd);
  assert.equal(wd.weekDistance, 0);
  assert.ok(['mi', 'km'].includes(wd.unit));
  assert.ok(wd.nextRace === null || wd.nextRace.daysLeft > 0);
  assert.equal(phone.calendar(token), null, 'a widget key cannot read the calendar');
});

test('the calendar and widget addresses work without signing in, and only with their key', async (t) => {
  const holder = createServer();
  const port = await listen(holder);
  holder.close();
  const cfg = loadConfig({ APP_URL: `http://127.0.0.1:${port}`, ALLOW_INSECURE_HTTP: '1', SECRET_KEY: randomBytes(32).toString('base64') });
  const app = createApp({ ...cfg, dataDir: ':memory:' }, { log: { debug() {}, info() {}, warn() {}, error: console.error } });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  t.after(() => app.close());
  const me = app.db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  const cal = await fetch(`${cfg.appUrl}/feed/${app.phone.createFeed(me, 'calendar')}.ics`);
  assert.equal(cal.status, 200);
  assert.match(await cal.text(), /^BEGIN:VCALENDAR/);
  assert.equal((await fetch(`${cfg.appUrl}/feed/${'x'.repeat(32)}.ics`)).status, 404);
  const token = app.phone.createFeed(me, 'widget');
  assert.equal((await fetch(`${cfg.appUrl}/api/widget`, { headers: { Authorization: `Bearer ${token}` } })).status, 200);
  assert.equal((await fetch(`${cfg.appUrl}/api/widget`)).status, 401);
  assert.equal((await fetch(`${cfg.appUrl}/api/dashboard`, { headers: { Authorization: `Bearer ${token}` } })).status, 401);
});

test('the calendar keeps the planned workout for the evening in America, after the UTC date has turned', () => {
  const db = openDb(':memory:');
  const me = db.prepare("INSERT INTO users (iss, sub, created_at, settings) VALUES ('t','a',0,'{}') RETURNING id").get().id;
  const race = { name: 'Fall 10K', date: '2026-12-20', distance_m: 10000 };
  const day = (date, title) => ({ date, title, detail: title, type: 'easy', orig: date });
  const plan = { weeks: [{ days: [day('2026-12-03', 'Old run'), day('2026-12-04', 'Tempo run'), day('2026-12-05', 'Easy run')] }, { days: [{ date: '2026-12-20', type: 'race', detail: 'Race' }] }] };
  const phone = createPhone({ cfg: { appUrl: 'https://v.test' }, db, store: createStore(db), sealer: makeSealer(randomBytes(32).toString('base64')), log: { warn() {} }, priorityOf: () => ['garmin'], plansFor: () => [{ race, plan }] });
  // 7 pm on December 4 in Chicago is already December 5 in UTC.
  const cal = phone.calendar(phone.createFeed(me, 'calendar'), Date.parse('2026-12-05T01:00:00Z') / 1000);
  assert.match(cal, /Tempo run/);
  assert.match(cal, /Easy run/);
  assert.doesNotMatch(cal, /Old run/);
});
