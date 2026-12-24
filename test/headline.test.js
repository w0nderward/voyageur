import test from 'node:test';
import assert from 'node:assert/strict';
import { headline, HEAD } from '../public/bento.js';
test('the headline follows recovery', () => {
  assert.equal(headline({ score: 58, level: 'fair' }).lead, HEAD.fair[0]);
  assert.match(headline({ score: 58, level: 'fair' }).guide, /58/);
  assert.equal(headline({ score: 90, level: 'good' }).lead, HEAD.good[0]);
  assert.equal(headline(null), null);
  assert.equal(headline({ score: null, level: 'fair' }), null);
});

import { fallbackHead } from '../public/bento.js';
test('with no recovery score the headline greets by the time of day', () => {
  assert.equal(fallbackHead(new Date(2026, 11, 17, 9)).lead, 'Good morning');
  assert.equal(fallbackHead(new Date(2026, 11, 17, 14)).lead, 'Good afternoon');
  assert.equal(fallbackHead(new Date(2026, 11, 17, 23)).lead, 'Good evening');
});
