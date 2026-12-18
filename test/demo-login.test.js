import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the "demo" sign-in name only exists when the dev login is on', () => {
  const auth = readFileSync(new URL('../server/auth.js', import.meta.url), 'utf8');
  assert.match(auth, /const demo = cfg\.devAuth && normalizeEmail\(body\?\.email\) === 'demo'/);
});

test('the demo password is only set by the preview script', () => {
  const preview = readFileSync(new URL('../scripts/preview.js', import.meta.url), 'utf8');
  assert.match(preview, /demo-password\.js/);
  const server = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(server, /demo-password/);
});
