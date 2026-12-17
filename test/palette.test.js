// The old green palette is gone from the stylesheet; brand-neutral and functional colours (maps, charts, Wrapped) are allowed to stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const OLD = ['#f2f6f3', '#0b1210', '#0b1012', '#1f3a37', '#34483f', '#0a6e55', '#14794f', '#5fd38d', '#d3eddf', '#173a2a', '#14211c', '#566a62', '#dce6e0', '#e9f0ec', '#131c19', '#1b2823', '#26352f', '#eaf1ee', '#93a89f'];

test('no old-palette colours remain in styles.css', () => {
  const found = OLD.filter((c) => css.toLowerCase().includes(c));
  assert.deepEqual(found, []);
});

test('app chrome colours come from tokens', () => {
  for (const sel of ['body', 'header.top', 'nav.tabs', '.card']) {
    const rule = css.match(new RegExp(`(^|\\n)${sel.replace('.', '\\.')}\\s*\\{[^}]*\\}`))?.[0] || '';
    assert.ok(!/#[0-9a-f]{3,6}\b/i.test(rule), `${sel} has a hard-coded colour`);
  }
});
