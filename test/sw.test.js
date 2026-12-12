import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

// Every module app.js reaches: static and dynamic imports, and the worker it starts.
function modules(start) {
  const seen = new Set();
  const queue = [start];
  while (queue.length) {
    const f = queue.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    const re = /(?:from\s*|import\s*\(\s*|new URL\(\s*)['"`]\.\/([\w-]+\.js)['"`]/g;
    for (const m of read(f).matchAll(re)) queue.push(m[1]);
  }
  return seen;
}

test('the offline shell lists every module the app loads', () => {
  const sw = read('sw.js');
  const missing = [...modules('app.js')].filter((f) => !sw.includes(`'${f}'`));
  assert.deepEqual(missing, []);
});

test('each build caches under its own name', () => {
  const sw = read('sw.js');
  assert.ok(sw.includes('const CACHE = `${VERSION}${BASE}`;'));
  assert.ok(!/caches\.open\(VERSION\)|k !== VERSION/.test(sw), 'cache opened and cleared by build, not by version');
});
