import { goalsOnTrack } from '../public/progress.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { balance } from '../public/bento.js';

const week = (strain, today = strain) => [...Array.from({ length: 7 }, () => ({ strain, low: 4, high: 7 })), { strain: today, low: 4, high: 7 }];

test('training balance compares the last seven days of strain with their targets', () => {
  assert.equal(balance(week(2)).label, 'Room to do more');
  assert.equal(balance(week(5.5)).label, 'Well balanced');
  assert.equal(balance(week(9)).label, 'Ease off a bit');
  assert.equal(balance(week(5.5)).at, 50);
  assert.ok(balance(week(0)).at >= 3 && balance(week(10)).at <= 97);
});

test('today is left out while it is still going, and thin history gives no verdict', () => {
  assert.equal(balance(week(5.5, 0)).label, 'Well balanced');
  assert.equal(balance([{ strain: 3, low: 4, high: 7 }, { strain: 3, low: 4, high: 7 }]), null);
  assert.equal(balance(Array.from({ length: 8 }, () => ({ strain: 3, low: null, high: null }))), null);
});

test('goals on track counts the weekly goal against how far into the week it is', () => {
  const thursday = new Date(2026, 11, 24);
  assert.deepEqual(goalsOnTrack([{ state: 'done' }, { state: 'behind' }], { goal: 4, thisWeek: 2 }, thursday), { on: 2, of: 3 });
  assert.deepEqual(goalsOnTrack([], { goal: 4, thisWeek: 1 }, thursday), { on: 0, of: 1 });
  assert.deepEqual(goalsOnTrack([], null, thursday), { on: 0, of: 0 });
});
