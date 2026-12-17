import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ratio, checkTheme } from '../scripts/contrast.js';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('ratio matches known values', () => {
  assert.ok(Math.abs(ratio('#000000', '#ffffff') - 21) < 0.01);
  assert.ok(ratio('#1D0E30', '#F6F3EE') >= 4.5);
});

test('every text, accent and hero pair passes AA in both themes', () => {
  assert.deepEqual(checkTheme(css), []);
});

test('the new brand tokens exist', () => {
  for (const t of ['--plum', '--lime', '--lime-ink', '--teal', '--teal-ink', '--teal-tint', '--ink-2', '--card-shadow', '--hero-text', '--hero-accent']) assert.ok(css.includes(`${t}:`), t);
});

test('dark colours agree between the automatic and the manual dark blocks', () => {
  const auto = css.match(/@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\) \{([^}]*)\}/)[1];
  const manual = css.match(/:root\[data-theme="dark"\] \{([^}]*)\}/)[1];
  const norm = (s) => s.replace(/color-scheme:[^;]+;/, '').split(';').map((x) => x.trim()).filter(Boolean).sort();
  assert.deepEqual(norm(auto), norm(manual));
});
