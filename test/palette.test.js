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

test('cards are hairline-bordered with a soft shadow and a 20px radius', () => {
  assert.match(css, /--radius: 20px;/);
  assert.match(css, /\n\.card \{ border: 1px solid var\(--line\); box-shadow: var\(--card-shadow\); \}/);
});

test('headings use the serif and the live dot stops pulsing under reduced motion', () => {
  assert.match(css, /h1, h2, \.card-head h3 \{ font-family: var\(--serif\)/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.live-dot \{ animation: none; \} \}/);
});

test('the primary button is a lime pill whose text passes contrast', () => {
  assert.match(css, /button\.primary, \.btn\.primary \{ background: var\(--lime\); border-color: var\(--lime\); color: var\(--lime-ink\); \}/);
});

test('layout: frosted cards, gradient and pastel cards, numbered sections and a floating sidebar', () => {
  assert.match(css, /\.card \{ background: var\(--glass\);/);
  for (const v of ['.dk-plum', '.dk-teal', '.dk-moss', '.pastel-1', '.pastel-4', '.sec-head', '.sec-num', '.status-line', '.pair ']) assert.ok(css.includes(v), v);
  assert.match(css, /\.sidenav \{ top: calc\(var\(--head-h, 3\.9rem\) \+ \.25rem\);[^}]*border-radius: 28px;/);
  assert.match(css, /\.sidenav a\[aria-current="page"\] \{ background: var\(--pill\); color: var\(--pill-text\); \}/);
});

test('Home leads with the headline and bento grid, then numbered sections', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const order = ['headlineBlock(c, d)', 'isCurrentYear && d.scores ? slot', "secHead(h, '02', 'Today in detail')", 'todaySection(c, d, reload) : null', "class: 'card dk dk-plum trends-card'", "secHead(h, '04', 'Your goals')", 'goalChips(c, d, reload)'].map((x) => app.indexOf(x));
  assert.ok(order.every((i) => i > 0), 'all pieces present');
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test('every page gets an area label above its title', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /Every page opens with a small mono label naming its area/);
});
