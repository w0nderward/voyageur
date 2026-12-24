// Health monitor: today's resting heart rate, HRV and sleep against your own usual range.
import { tappable } from './scores.js';

const FMT = { resting_hr: (v) => String(Math.round(v)), hrv: (v) => (Math.round(v * 10) / 10).toFixed(1), sleep: (v) => { const m = Math.round(v / 60); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; } };
const WORD = { normal: 'Normal', lower: 'Lower', higher: 'Higher' };

export function monitorCard(c, { skip = [] } = {}) {
  const { h } = c;
  const box = h('div');
  c.api(`/api/monitor?today=${new Date().toLocaleDateString('en-CA')}`).then((d) => {
    if (!d.items.length) return;
    const tile = (x) => {
      const ok = x.status === 'normal'; const off = x.status && !ok;
      const bar = h('div', { class: 'mon-bar', role: 'img', 'aria-label': x.status ? `${x.label} ${WORD[x.status]}` : x.label });
      if (x.status) { const dot = h('i'); dot.style.setProperty('--p', `${Math.round(((x.z + 2) / 4) * 80 + 10)}%`); bar.append(h('b'), dot); }
      const el = h('div', { class: `card mon-tile${off ? (x.worse ? ' warn' : ' note') : ''}` },
        h('div', { class: 'small muted' }, x.label),
        h('div', { class: 'mon-value' }, x.key === 'sleep' ? FMT.sleep(x.value) : FMT[x.key](x.value), x.key === 'sleep' ? null : h('span', { class: 'small muted' }, ` ${x.unit}`)),
        h('div', { class: 'small mon-status' }, x.status ? `${ok ? '✓' : x.status === 'lower' ? '↓' : '↑'} ${WORD[x.status]}` : 'Needs a week of history'), bar);
      return tappable(el, x.label, () => c.go('/body'), 'the body page');
    };
    c.fill(box, h('h2', { class: 'section-title' }, 'Health monitor'), h('div', { class: 'grid mon-grid' }, d.items.filter((x) => !skip.includes(x.key)).map(tile)),
      h('details', { class: 'more-info' }, h('summary', {}, 'About these ranges'), h('p', { class: 'tiny muted' }, 'Each reading against your own usual range over the last 30 days. Not medical advice.')));
  }).catch(() => { /* optional */ });
  return box;
}
