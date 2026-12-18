import test from 'node:test';
import assert from 'node:assert/strict';
import { dotGrid, dotsSvg } from '../public/dots.js';

test('a digit is a 5 by 7 grid of dots', () => {
  const g = dotGrid('8');
  assert.equal(g.cols, 5);
  assert.equal(g.rows, 7);
  assert.equal(g.on.length + g.off.length, 35);
  assert.equal(g.on.length, 17); // the eight has 17 lit dots
});

test('characters are spaced one column apart and the width adds up', () => {
  assert.equal(dotGrid('58').cols, 11);
  assert.equal(dotGrid('12.0').cols, 5 + 1 + 5 + 1 + 1 + 1 + 5);
});

test('a decimal point lights only the bottom dot', () => {
  const g = dotGrid('.');
  assert.deepEqual(g.on, [[0, 6]]);
});

test('unknown characters are skipped and an empty string draws nothing', () => {
  assert.equal(dotsSvg('km'), '');
  assert.equal(dotGrid('7km').cols, 5);
});

test('the svg has lit and unlit dots', () => {
  const s = dotsSvg('0');
  assert.match(s, /class="on"/);
  assert.match(s, /class="off"/);
});

import { headline, HEAD } from '../public/bento.js';
test('the headline follows recovery', () => {
  assert.equal(headline({ score: 58, level: 'fair' }).lead, HEAD.fair[0]);
  assert.equal(headline({ score: 58, level: 'fair' }).italic, 'Readiness is 58%.');
  assert.equal(headline({ score: 90, level: 'good' }).lead, 'Ready to go.');
  assert.equal(headline(null), null);
  assert.equal(headline({ score: null, level: 'fair' }), null);
});

import { fallbackHead } from '../public/bento.js';
test('with no recovery score the headline greets by the time of day', () => {
  assert.equal(fallbackHead(new Date(2026, 11, 17, 9)).lead, 'Good morning.');
  assert.equal(fallbackHead(new Date(2026, 11, 17, 14)).lead, 'Good afternoon.');
  assert.equal(fallbackHead(new Date(2026, 11, 17, 23)).lead, 'Good evening.');
});
