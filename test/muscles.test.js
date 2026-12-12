import test from 'node:test';
import assert from 'node:assert/strict';
import { exerciseGroups, EXERCISES } from '../server/muscles.js';

test('hyphenated and watch-style exercise names find their muscle group', () => {
  for (const [name, group] of [['Push-up', 'chest'], ['Pull-up', 'back'], ['Chin-up', 'back'], ['Sit-up', 'core'], ['Step-up', 'quads'],
    ['push up', 'chest'], ['Pullups', 'back'], ['Triceps extension', 'triceps'], ['Flye', 'chest'], ['Dumbbell flye', 'chest'],
    ['Hip raise', 'glutes'], ['Hyperextension', 'back'], ['Dumbbell biceps curl', 'biceps'], ['Barbell back squat', 'quads']]) {
    assert.equal(exerciseGroups(name)?.main, group, name);
  }
  assert.equal(exerciseGroups(''), null);
  assert.equal(exerciseGroups('---'), null);
  assert.ok(!EXERCISES.some((e) => e.name === 'Hyperextension'), 'watch-only names stay out of the logger list');
});
