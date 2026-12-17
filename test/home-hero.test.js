import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const scores = readFileSync(new URL('../public/scores.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test("today's scores card is the plum hero, past days are not", () => {
  assert.match(scores, /class: past \? 'card scores' : 'card scores hero-stage'/);
});

test('the hero re-declares its own tokens and ships its grain', () => {
  for (const t of ['--bg', '--surface', '--text', '--muted', '--accent', '--on-accent']) assert.match(css, new RegExp(`\\.hero-stage, \\.dk \\{[^}]*${t}:`));
  assert.ok(existsSync(new URL('../public/hero-grain.png', import.meta.url)));
  assert.match(css, /url\(hero-grain\.png\)/);
});
