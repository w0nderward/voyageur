import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { goalProgress, trainingLoad, recoveryWeeks, allTimeRecords, achievements, parseGoals, parseRaces } from '../server/progress.js';
import { createNotifier } from '../server/notify.js';
import { isNewer } from '../server/updates.js';

let n = 0;
const act = (date, over = {}) => ({ id: ++n, local_date: date, start_utc: Date.parse(`${date}T12:00:00Z`) / 1000, sport: 'run', name: 'R', duration_s: 3600, distance_m: 10000, elevation_m: 100, gps: 1, ...over });

test('goals say what is still needed', () => {
  const runs = ['2026-01-05', '2026-01-06', '2026-01-07'].map((d) => act(d, { distance_m: 8000 }));
  const g = goalProgress({ metric: 'distance', period: 'week', sport: 'run', target: 40000 }, runs, '2026-01-08'); // Thursday
  assert.equal(Math.round(g.need.remaining), 16000);
  assert.equal(g.need.days, 4); // Thursday to Sunday
  assert.equal(g.daysLeft, g.need.days, 'days left and the days the plan spreads over agree');
  assert.equal(Math.round(g.need.perDay), 4000);
  assert.equal(g.need.perWeek, null);
  assert.equal(g.need.sessions, 2); // two usual 8 km runs
  assert.equal(goalProgress({ metric: 'distance', period: 'week', sport: 'run', target: 20000 }, runs, '2026-01-08').need, null);
  const year = goalProgress({ metric: 'distance', period: 'year', sport: '', target: 2_000_000 }, runs, '2026-01-08');
  assert.ok(year.need.perWeek > 38000 && year.need.perWeek < 39000);
});

test('goals know whether you are on pace', () => {
  const goal = { metric: 'distance', period: 'year', sport: 'run', target: 365000 };
  const done = [act('2026-01-02', { distance_m: 20000 }), act('2025-12-31'), act('2026-01-03', { sport: 'ride' })];
  const g = goalProgress(goal, done, '2026-01-10');
  assert.deepEqual([g.done, g.expected, g.state], [20000, 10000, 'ahead']);
  assert.equal(goalProgress({ ...goal, period: 'week' }, done, '2026-01-10').state, 'behind');
  assert.throws(() => parseGoals([{ metric: 'speed' }]));
  assert.throws(() => parseRaces([{ name: 'x', date: '2026-02-30', distance_m: 5000 }]));
});

test('a sudden jump in training is flagged', () => {
  const base = [8, 15, 22, 28].map((d) => act(`2026-03-${String(d).padStart(2, '0')}`));
  assert.equal(trainingLoad([...base, act('2026-04-04')], '2026-04-04').state, 'steady');
  const spike = ['2026-04-01', '2026-04-02', '2026-04-03'].map((d) => act(d));
  assert.equal(trainingLoad([...base, ...spike], '2026-04-04').state, 'spike');
  assert.equal(trainingLoad([], '2026-04-04').state, 'unknown');
  const weeks = recoveryWeeks(base, { '2026-04-01': { sleep_s: { value: 28800 } } }, '2026-04-04');
  assert.deepEqual([weeks.length, weeks.at(-1).sleep_s], [12, 28800]);
});

test('all-time records and achievements', () => {
  const list = [act('2025-05-01', { duration_s: 3700 }), act('2026-05-01', { duration_s: 3500 })];
  const r = allTimeRecords(list);
  assert.deepEqual(r.races.find((x) => x.key === '10k').byYear.map((y) => y.time_s), [3700, 3500]);
  assert.equal(r.longest[0].sport, 'run');
  const a = achievements(list, 'km');
  assert.equal(a.find((x) => x.key === 'sessions_1').date, '2025-05-01');
  assert.equal(a.find((x) => x.key === 'race_marathon').date, null);
  assert.equal(a.find((x) => x.key === 'distance_km_100').progress, 0.2);
});

test('emails are opt-in, sent once, and carry no health data', async () => {
  const db = openDb(':memory:');
  const store = createStore(db);
  const add = (sub, settings) => db.prepare("INSERT INTO users (iss, sub, email, settings, created_at) VALUES ('t', ?, ?, ?, 0) RETURNING id").get(sub, `${sub}@x.test`, JSON.stringify(settings)).id;
  const me = add('me', { notify: { syncAlert: true, weekly: true } });
  add('quiet', {});
  const monday = Date.parse('2026-06-08T13:00:00Z') / 1000;
  db.prepare("INSERT INTO sync_log (user_id, source, at, ok, summary) VALUES (?, 'apple', ?, 1, 'Shortcut: 0 workouts')").run(me, monday - 5 * 86400);
  store.ingest(me, 'garmin', ['garmin', 'apple'], { activities: [{ external_id: 'g', rec: act('2026-06-03', { end_utc: Date.parse('2026-06-03T13:00:00Z') / 1000 }) }], daily: [{ date: '2026-06-03', metric: 'weight_kg', value: 70 }] });
  const mail = [];
  const notifier = createNotifier({ cfg: { appUrl: 'https://v.test' }, db, log: { warn() {} }, mailer: { configured: () => true, send: async (m) => mail.push(m) } });
  assert.equal(await notifier.run(monday), 2);
  assert.equal(await notifier.run(monday + 3600), 0);
  assert.ok(mail.every((m) => m.to === 'me@x.test'));
  assert.match(mail.find((m) => /week/.test(m.subject)).text, /Sessions: 1/);
  assert.doesNotMatch(mail.map((m) => m.text).join(), /weight|heart|sleep/i);
});

test('the monthly recap waits for midday UTC on the 1st, so it is not sent the evening before in America', async () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (iss, sub, email, settings, created_at) VALUES ('t', 'me', 'me@x.test', ?, 0)").run(JSON.stringify({ notify: { monthly: true } }));
  const mail = [];
  const notifier = createNotifier({ cfg: { appUrl: 'https://v.test' }, db, log: { warn() {} }, mailer: { configured: () => true, send: async (m) => mail.push(m) } });
  assert.equal(await notifier.run(Date.parse('2026-07-01T00:30:00Z') / 1000), 0, '7:30 pm on June 30 in Chicago');
  assert.equal(await notifier.run(Date.parse('2026-07-01T12:30:00Z') / 1000), 1);
  assert.match(mail[0].subject, /June 2026/);
  // A server that was off on the 1st still sends it on the 2nd, at any hour.
  db.prepare('DELETE FROM meta').run();
  assert.equal(await notifier.run(Date.parse('2026-07-02T01:00:00Z') / 1000), 1);
});

test('version comparison', () => {
  assert.ok(isNewer('0.10.0', '0.9.9'));
  assert.ok(!isNewer('0.3.0', '0.3.0'));
  assert.ok(!isNewer('0.2.9', '0.3.0'));
});
