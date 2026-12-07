// Placeholder shapes shown while a screen's data loads, so something is on screen at once.
// They are replaced when the real content arrives. Screen readers hear "Loading" once.
const bar = (h, w = '100%', cls = '') => h('span', { class: `sk ${cls}`, style: `width:${w}` });
const card = (h, ...kids) => h('div', { class: 'card sk-card', 'aria-hidden': 'true' }, ...kids);

const SHAPES = {
  // A heading and a few lines, for a card that fills in later.
  lines: (h) => [bar(h, '38%', 'sk-title'), bar(h, '92%'), bar(h, '78%'), bar(h, '60%')],
  // Rows with a round picture, for lists of people or activities.
  feed: (h) => [1, 2, 3].map(() => card(h, h('div', { class: 'sk-row' }, bar(h, '44px', 'sk-round'), h('div', { class: 'sk-grow' }, bar(h, '55%'), bar(h, '35%'))), bar(h, '100%', 'sk-block'))),
  list: (h) => card(h, [1, 2, 3, 4, 5].map(() => h('div', { class: 'sk-row' }, h('div', { class: 'sk-grow' }, bar(h, '60%'), bar(h, '36%')), bar(h, '3.5rem')))),
  // Rings and tiles, like the Overview.
  dash: (h) => [
    card(h, bar(h, '30%', 'sk-title'), h('div', { class: 'sk-rings' }, [1, 2, 3].map(() => bar(h, '88px', 'sk-round sk-ring'))), h('div', { class: 'sk-tiles' }, bar(h, '100%', 'sk-tile'), bar(h, '100%', 'sk-tile'))),
    card(h, bar(h, '34%', 'sk-title'), h('div', { class: 'sk-stats' }, [1, 2, 3, 4, 5, 6].map(() => h('div', {}, bar(h, '50%'), bar(h, '70%', 'sk-num'))))),
    card(h, bar(h, '40%', 'sk-title'), bar(h, '100%', 'sk-block')),
  ],
  // A general screen: figures, a chart and some lines.
  page: (h) => [
    card(h, h('div', { class: 'sk-stats' }, [1, 2, 3].map(() => h('div', {}, bar(h, '50%'), bar(h, '70%', 'sk-num'))))),
    card(h, bar(h, '36%', 'sk-title'), bar(h, '100%', 'sk-block')),
    card(h, bar(h, '44%', 'sk-title'), bar(h, '90%'), bar(h, '72%'), bar(h, '55%')),
  ],
};

export function skeleton(h, kind = 'page') {
  const body = SHAPES[kind](h);
  return h('div', { class: `skeleton sk-kind-${kind}`, role: 'status', 'aria-label': 'Loading' }, kind === 'lines' ? h('div', { class: 'sk-lines', 'aria-hidden': 'true' }, body) : body);
}
