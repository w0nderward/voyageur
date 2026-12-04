import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('package.json, service worker and changelog agree on the version', () => {
  const { version } = JSON.parse(read('package.json'));
  assert.ok(read('public/sw.js').includes(`const VERSION = 'voyageur-${version}';`));
  assert.equal(read('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\]/m)[1], version);
});
