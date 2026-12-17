// The reskin's fonts are bundled, served as woff2, and always have system fallbacks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
const security = readFileSync(new URL('../server/security.js', import.meta.url), 'utf8');
const FILES = ['Newsreader-roman', 'Newsreader-italic', 'SchibstedGrotesk', 'SpaceMono-Regular'];

test('woff2 files are served with the font type', () => {
  assert.match(server, /'\.woff2': 'font\/woff2'/);
});

test('every font file exists, is referenced by the stylesheet, and stays small', () => {
  let total = 0;
  for (const f of FILES) {
    const p = new URL(`../public/fonts/${f}.woff2`, import.meta.url);
    assert.ok(existsSync(p), `${f} exists`);
    total += statSync(p).size;
    assert.ok(css.includes(`fonts/${f}.woff2`), `${f} is used`);
  }
  assert.ok(total < 250_000, `fonts total ${total} bytes`);
});

test('fonts come only from this server', () => {
  assert.match(security, /font-src 'self'/);
  assert.ok(!/fonts\.(googleapis|gstatic)/.test(css + security));
});

test('font stacks fall back to system fonts', () => {
  const stack = (n) => css.match(new RegExp(`--${n}:([^;]+);`))?.[1] || '';
  assert.match(stack('serif'), /Georgia|serif/);
  assert.match(stack('sans'), /system-ui/);
  assert.match(stack('mono'), /ui-monospace/);
});

test('each family ships its licence', () => {
  for (const f of ['Newsreader', 'Schibsted-Grotesk', 'Space-Mono']) assert.ok(existsSync(new URL(`../public/fonts/OFL-${f}.txt`, import.meta.url)));
});
