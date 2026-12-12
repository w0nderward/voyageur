import test from 'node:test';
import assert from 'node:assert/strict';
import { exerciseBests, createLog } from '../server/log.js';
import { groupLines } from '../public/log.js';
import { niceScale } from '../public/axes.js';
import { openDb } from '../server/db.js';

const line = (exercise, sets, reps, weight_kg, code) => ({ exercise, sets, reps, weight_kg, ...(code ? { code } : {}) });

test('each exercise gets one chart point a day, its best and what each session held', () => {
  const sessions = [
    { id: 1, date: '2026-07-20', sets: [line('Bench press', 1, 8, 18.14), line('Bench press', 1, 8, 20.41), line('Bench press', 1, 8, 23.81), line('Push-up', 1, 17, null)] },
    { id: 2, date: '2026-07-20', sets: [line('bench  press', 1, 5, 25)] },
    { id: 3, date: '2026-12-07', sets: [line('Bench press', 2, 10, 11.34), line('Push-up', 1, 11, null), line('Push-up', 1, 8, 15.88)] },
  ];
  const { exercises } = exerciseBests(sessions);
  const bench = exercises.find((e) => e.exercise === 'Bench press');
  assert.deepEqual(bench.history, [['2026-07-20', 25], ['2026-12-07', 11.34]], 'one point a day, the heaviest set');
  assert.equal(bench.best_kg, 25);
  assert.equal(bench.bestDate, '2026-07-20');
  assert.deepEqual(bench.last, { date: '2026-12-07', sets: 2, reps: 10, weight_kg: 11.34 });
  assert.deepEqual(bench.days.map((d) => [d.session, d.sets, d.kg_min, d.kg_max]), [[3, 2, 11.34, 11.34], [2, 1, 25, 25], [1, 3, 18.14, 23.81]], 'newest first');
  assert.equal(bench.one_rm.date, '2026-07-20');
  const push = exercises.find((e) => e.exercise === 'Push-up');
  assert.deepEqual([push.most_reps, push.best_kg, push.days[0].bodyweight], [17, 15.88, true]);
});

test('lines the watch could not name stay out of the exercise list, and same-code names are offered together', () => {
  const sessions = [
    { id: 1, date: '2026-01-19', sets: [line('Unnamed exercise', 1, 10, 72.6), line('Row', 1, 10, 9, '23:41'), line('Curl', 1, 10, 9, '7:5')] },
    { id: 2, date: '2026-07-21', sets: [line('Dumbbell Row', 1, 10, 13.6, '23:41'), line('Unnamed exercise', 1, 12, 9)] },
  ];
  const r = exerciseBests(sessions);
  assert.ok(!r.exercises.some((e) => e.exercise === 'Unnamed exercise'));
  assert.equal(r.unnamed, 2);
  assert.deepEqual(r.same, [['Dumbbell Row', 'Row']]);
  assert.deepEqual(r.exercises.map((e) => e.exercise), ['Dumbbell Row', 'Curl', 'Row']);
});

test('combining two names moves every line, whatever its spacing or case', () => {
  const db = openDb(':memory:');
  const me = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  const log = createLog(db);
  log.addSession(me, { date: '2026-12-01', sets: [line('Row', 1, 10, 9), line('row ', 1, 10, 10)] });
  log.addSession(me, { date: '2026-12-03', sets: [line('Dumbbell Row', 1, 10, 12)] });
  log.rename(me, { from: 'Row', to: 'Dumbbell Row' });
  const { exercises } = log.strength(me);
  assert.deepEqual(exercises.map((e) => [e.exercise, e.days.length]), [['Dumbbell Row', 2]]);
});

test('a session shows one line per exercise, not one per change of weight', () => {
  const g = groupLines([line('Lateral raise', 1, 12, 3.4), line('Curl', 1, 10, 9), line('Lateral raise', 1, 12, 4.5), line('Lateral raise', 2, 10, 5.7), line('Russian twist', 1, 15, null), line('Russian twist', 1, 15, 4.5)]);
  assert.deepEqual(g.map((x) => [x.exercise, x.lines, x.sets, x.reps_min, x.reps_max, x.kg_min, x.kg_max, x.bodyweight]), [
    ['Lateral raise', 3, 4, 10, 12, 3.4, 5.7, false],
    ['Curl', 1, 1, 10, 10, 9, 9, false],
    ['Russian twist', 2, 2, 15, 15, 4.5, 4.5, true],
  ]);
});

test('chart axes end on round numbers', () => {
  assert.deepEqual(niceScale(24.9, 50), [20, 60]);
  assert.deepEqual(niceScale(5, 9.9), [5, 10]);
  assert.deepEqual(niceScale(35, 45.1), [30, 50]);
  assert.deepEqual(niceScale(10.1, 20), [10, 20]);
  assert.deepEqual(niceScale(3.2, 3.4), [3.2, 3.4]);
  for (const [lo, hi] of [[22.5, 30], [150, 320], [0.12, 0.31], [61, 61]]) {
    const [a, b] = niceScale(lo, hi);
    assert.ok(a <= lo && b >= hi, `${lo}–${hi} fits in ${a}–${b}`);
  }
});

test('every tab opens its first page, even after a visit to another view', async () => {
  const store = new Map([['vy.view.activity', '/strength'], ['vy.view.friends', '/challenges']]); // kept by an older version
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  try {
    const { areaHref, areaOf, TABS, moreGroups } = await import('../public/areas.js');
    assert.deepEqual(TABS.map(areaHref), ['/', '/activities', '/progress', '/friends', '/more']);
    for (const [route, tab] of [['/strength', 'activity'], ['/calendar', 'activity'], ['/compare', 'activity'], ['/records', 'progress'], ['/trends', 'progress'], ['/challenges', 'friends'], ['/friends/people', 'friends'], ['/connections', 'more'], ['/journal', 'more'], ['/history', 'today']]) assert.equal(areaOf(route), tab, route);
    const flat = (o) => moreGroups(o).flatMap(([, rows]) => rows.map((r) => r[0]));
    assert.ok(!flat({}).includes('/admin') && flat({ admin: true }).includes('/admin'), 'Admin only for admins');
    assert.ok(flat({ game: false }).every((href) => href !== '/journey'), 'Journey hides with the game off');
  } finally { delete globalThis.localStorage; }
});
