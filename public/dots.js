// Dot-matrix numerals: each character is a 5 by 7 grid of dots, drawn as SVG so no font is needed.
const G = {
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '.': ['0', '0', '0', '0', '0', '0', '1'],
  ':': ['0', '1', '0', '0', '0', '1', '0'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  '/': ['00001', '00001', '00010', '00100', '01000', '10000', '10000'],
  ' ': ['00', '00', '00', '00', '00', '00', '00'],
};

/** The dots for a string: { cols, rows: 7, on: [[col, row], …], off: [[col, row], …] }. Unknown characters are skipped. */
export function dotGrid(text) {
  const on = []; const off = [];
  let x = 0;
  for (const ch of String(text)) {
    const g = G[ch];
    if (!g) continue;
    g[0].split('').forEach((_, c) => g.forEach((row, r) => (row[c] === '1' ? on : off).push([x + c, r])));
    x += g[0].length + 1;
  }
  return { cols: Math.max(0, x - 1), rows: 7, on, off };
}

/** An SVG string for the text. The lit dots use the current text colour; the unlit ones are a faint copy of it. */
export function dotsSvg(text) {
  const { cols, rows, on, off } = dotGrid(text);
  if (!cols) return '';
  const dot = ([x, y], cls) => `<circle class="${cls}" cx="${x + 0.5}" cy="${y + 0.5}" r="0.36"/>`;
  return `<svg viewBox="0 0 ${cols} ${rows}" aria-hidden="true" focusable="false">${off.map((p) => dot(p, 'off')).join('')}${on.map((p) => dot(p, 'on')).join('')}</svg>`;
}

/** A dot-matrix number as an element. The text is kept as its accessible name. */
export function dotNum(h, text, cls = '') {
  const el = h('span', { class: `dotnum ${cls}`.trim(), role: 'img', 'aria-label': String(text) });
  el.innerHTML = dotsSvg(text);
  return el;
}
