// One explainer popup for any card: what it is, how it is worked out, your usual range, a tip, and where to read more.
// A card opens it with explain(c, spec) from a tap (see tappable in scores.js).
import { openModal } from './scores.js';

// spec: { title, headline, what, how: [lines], range: { low, high, usual, value, unit }, tips: [lines], learn: [url, label] | null }
export function explain(c, spec) {
  const { h } = c;
  const r = spec.range;
  const bar = r && r.low != null ? (() => {
    const top = Math.max(r.high, r.value) * 1.25 || 1;
    const pct = (v) => `${Math.min(100, (v / top) * 100).toFixed(1)}%`;
    return h('div', { class: 'stack' },
      h('div', { class: 'range-bar', role: 'img', 'aria-label': `This week ${r.value} ${r.unit}. Your usual range is ${r.low} to ${r.high} ${r.unit}.` },
        h('i', { class: 'range-band', style: `left:${pct(r.low)};width:${((r.high - r.low) / top * 100).toFixed(1)}%` }), h('b', { class: 'range-mark', style: `left:${pct(r.value)}` })),
      h('p', { class: 'small muted' }, `This week ${r.value} ${r.unit}. Your usual range is ${r.low} to ${r.high} ${r.unit}, and a usual week is about ${r.usual} ${r.unit}.`));
  })() : null;
  return openModal(c, 'explain-title', spec.title,
    spec.headline ? h('p', { class: 'explain-head' }, spec.headline) : null,
    h('p', {}, spec.what), bar,
    spec.how?.length ? h('ul', { class: 'small' }, spec.how.map((t) => h('li', {}, t))) : null,
    spec.tips?.length ? [h('div', { class: 'small muted' }, 'How to improve it'), h('ul', { class: 'small' }, spec.tips.map((t) => h('li', {}, t)))] : null,
    spec.learn ? h('p', { class: 'small' }, 'Learn more: ', h('a', { href: spec.learn[0], target: '_blank', rel: 'noopener noreferrer' }, `${spec.learn[1]} (Mayo Clinic)`)) : h('p', { class: 'tiny muted' }, 'This is Voyageur’s own calculation.'),
    h('p', { class: 'tiny muted' }, 'General information, not medical advice.'));
}
