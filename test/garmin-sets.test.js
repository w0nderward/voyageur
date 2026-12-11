import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { liftLines, exerciseName, rememberedNames } from '../server/garmin-sets.js';
import { createLog } from '../server/log.js';

const set = (category, name, reps = 10, kg = 20) => ({ active: true, reps, kg, category, name });

test('a Garmin set gets the exercise its sub-type names, not only its category', () => {
  const lines = liftLines({ sets: [set(7, 3), set(7, 16), set(7, 9999), set(28, 6)], titles: [] });
  assert.deepEqual(lines.map((x) => [x.exercise, x.code]), [['Barbell biceps curl', '7:3'], ['Dumbbell hammer curl', '7:16'], ['Curl', '7:9999'], ['Barbell back squat', '28:6']]);
  assert.equal(exerciseName('7:3'), 'Barbell biceps curl');
  assert.equal(exerciseName('7:9999'), 'Curl');
});

test('only names the person typed are remembered for later imports, and a file title still wins over the rest', () => {
  const sessions = [{ sets: [{ exercise: 'Curl', code: '7:9999' }, { exercise: 'Barbell biceps curl', code: '7:3' }, { exercise: 'EZ curl', code: '7:11', named: true }, { exercise: 'Hold', code: '5:1', named: false }] }];
  const known = rememberedNames(sessions);
  assert.deepEqual([...known], [['7:11', 'EZ curl']]);
  const lines = liftLines({ sets: [set(7, 3), set(7, 11)], titles: [{ category: 7, name: 3, title: 'Heavy curls' }] }, known);
  assert.deepEqual(lines.map((x) => [x.exercise, x.named]), [['Heavy curls', undefined], ['EZ curl', true]]);
});

test('renaming by code changes only that exercise, and a name given to several codes is not remembered', () => {
  const db = openDb(':memory:');
  const me = db.prepare("INSERT INTO users (iss, sub, created_at) VALUES ('t','a',0) RETURNING id").get().id;
  const add = (sets) => db.prepare('INSERT INTO strength (user_id, date, data, created_at, external_id) VALUES (?,?,?,0,?)').run(me, '2026-12-01', JSON.stringify({ notes: '', sets }), `ga_${Math.random()}`);
  add([{ exercise: 'Curl', sets: 1, reps: 10, weight_kg: 9, code: '7:900' }, { exercise: 'Curl', sets: 1, reps: 10, weight_kg: 9, code: '7:901' }]);
  const log = createLog(db);
  const all = () => db.prepare('SELECT data FROM strength').all().map((r) => JSON.parse(r.data));
  const lines = () => all().flatMap((s) => s.sets);
  log.rename(me, { from: 'Curl', to: 'Cable curl', code: '7:900' });
  assert.deepEqual(lines().map((x) => [x.exercise, x.code]), [['Cable curl', '7:900'], ['Curl', '7:901']]);
  assert.deepEqual([...rememberedNames(all())], [['7:900', 'Cable curl']]);
  log.rename(me, { from: 'Cable curl', to: 'Curl' });
  log.rename(me, { from: 'Curl', to: 'Bicep curl' });
  assert.deepEqual(lines().map((x) => x.exercise), ['Bicep curl', 'Bicep curl']);
  assert.deepEqual([...rememberedNames(all())], [], 'one name for two watch exercises is not carried to later imports');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM set_tries WHERE tries >= 1000').get().n, 1, 'a renamed import is not read from its file again');
});
