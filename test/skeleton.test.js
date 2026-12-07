import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { skeleton } from '../public/skeleton.js';

// A tiny stand-in for the app's element builder.
const h = (tag, attrs, ...kids) => ({ tag, attrs: attrs || {}, kids: kids.flat(Infinity).filter(Boolean) });
const walk = (n, f) => { f(n); for (const k of n.kids || []) walk(k, f); };

test('every placeholder shape builds, announces loading once and hides its parts from screen readers', () => {
  for (const kind of ['lines', 'feed', 'list', 'dash', 'page']) {
    const sk = skeleton(h, kind);
    assert.equal(sk.attrs.role, 'status');
    assert.equal(sk.attrs['aria-label'], 'Loading');
    let blocks = 0;
    let announced = 0;
    walk(sk, (n) => { if (/\bsk\b/.test(n.attrs?.class || '')) blocks++; if (n.attrs?.role === 'status') announced++; });
    assert.ok(blocks >= 3, kind);
    assert.equal(announced, 1, `${kind} announces once`);
    assert.ok(kind === 'lines' ? sk.kids[0].attrs['aria-hidden'] === 'true' : sk.kids.every((k) => k.attrs['aria-hidden'] === 'true'), `${kind} parts are hidden`);
  }
});

test('no screen is left with a bare "Loading…" line', () => {
  for (const f of readdirSync(new URL('../public/', import.meta.url)).filter((x) => x.endsWith('.js') && x !== 'skeleton.js')) {
    assert.doesNotMatch(readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8'), /'Loading[^']*…'/, f);
  }
});
