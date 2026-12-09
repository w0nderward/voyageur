// Cardio and Muscular: this week against your usual range.
import { tappable } from './scores.js';
import { explain } from './explain.js';

const TONE = { Detraining: 'low', 'Easing off': 'fair', Maintaining: 'good', Building: 'good', Overreaching: 'low' };
const OVERTRAINING = ['https://newsnetwork.mayoclinic.org/discussion/mayo-clinic-q-and-a-signs-of-overtraining/', 'Signs of overtraining'];
const SPECS = {
  cardio: {
    title: 'Cardio', word: 'Time training',
    what: 'The time you spent training in the last 7 days, set against a usual week. The usual week is the average of the 4 weeks before this one, and the usual range runs from your lightest to your heaviest of those weeks.',
    how: ['Detraining: under 60% of a usual week. Easing off: 60 to 85%. Maintaining: 85 to 115%. Building: 115 to 140%. Overreaching: over 140%.', 'Needs at least two earlier weeks with training in them.'],
    tips: ['To build, add no more than about 10% to a week, and keep one easy day between hard ones.', 'After an Overreaching week, take an easier one before pushing again.'],
    learn: OVERTRAINING,
  },
  muscular: {
    title: 'Muscular', word: 'Hard sets',
    what: 'The strength sets you logged in the last 7 days, set against a usual week from the 4 weeks before. Only exercises Voyageur recognises count.',
    how: ['The bands are the same as Cardio: Maintaining is 85 to 115% of a usual week.', 'Needs at least two earlier weeks with strength sessions.'],
    tips: ['Rest a muscle group for a day between hard sessions.', 'Add sets gradually: a few more per muscle group per week is plenty.'],
    learn: ['https://www.mayoclinic.org/healthy-lifestyle/fitness/in-depth/strength-training/art-20046670', 'Strength training'],
  },
};

// A bar under the dial: the green band is your usual range and the dot is this week.
function rangeBar(h, x) {
  if (x.low == null) return null;
  const top = Math.max(x.value, x.high ?? 0, 0.1) * 1.3;
  const band = h('i', { class: 'lr-band' }); band.style.left = `${(x.low / top) * 100}%`; band.style.width = `${Math.max(2, ((x.high - x.low) / top) * 100)}%`;
  const dot = h('b', { class: 'lr-dot' }); dot.style.left = `${Math.min(100, (x.value / top) * 100)}%`;
  return h('div', { class: 'lr-bar', 'aria-hidden': 'true' }, band, dot);
}

// Half-circle dial of tick marks: green ticks are your usual range, the long white tick is this week.
function gauge(h, x, value) {
  const top = Math.max(x.value, x.high ?? 0, 0.1) * 1.3;
  const n = 41; const cx = 60; const cy = 60;
  const at = Math.min(n - 1, Math.max(0, Math.round((x.value / top) * (n - 1))));
  let ticks = '';
  for (let i = 0; i < n; i++) {
    const a = Math.PI * (1 - i / (n - 1));
    const v = (i / (n - 1)) * top;
    const usual = x.low != null && v >= x.low && v <= x.high;
    const r1 = i === at ? 38 : 44; const r2 = 54;
    ticks += `<line class="lg-t${usual ? ' usual' : ''}${i === at ? ' now' : ''}" x1="${(cx + Math.cos(a) * r1).toFixed(1)}" y1="${(cy - Math.sin(a) * r1).toFixed(1)}" x2="${(cx + Math.cos(a) * r2).toFixed(1)}" y2="${(cy - Math.sin(a) * r2).toFixed(1)}"/>`;
  }
  const el = h('div', { class: 'load-gauge', role: 'img', 'aria-label': x.low != null ? `This week ${x.value} ${x.unit}, usual range ${x.low} to ${x.high}` : `This week ${x.value} ${x.unit}` });
  // The usual range again as a green arc just outside the ticks.
  const pt = (v) => { const a = Math.PI * (1 - Math.min(1, Math.max(0, v / top))); return `${(cx + Math.cos(a) * 59).toFixed(1)} ${(cy - Math.sin(a) * 59).toFixed(1)}`; };
  const outer = x.low != null ? `<path class="lg-outer" d="M ${pt(x.low)} A 59 59 0 0 1 ${pt(x.high)}" fill="none"/>` : '';
  el.innerHTML = `<svg viewBox="-6 -6 132 70" aria-hidden="true">${outer}${ticks}</svg>`;
  el.append(h('div', { class: 'lg-val' }, h('strong', {}, value.num), h('span', { class: 'small muted' }, value.unit)));
  return el;
}

export function loadCards(c) {
  const { h } = c;
  const box = h('div', { class: 'load-cards' });
  c.api('/api/load-cards').then((d) => {
    const cards = ['cardio', 'muscular'].map((k) => {
      const x = d[k]; const sp = SPECS[k];
      const value = x.unit === 'h' ? `${x.value} h` : `${x.value} sets`;
      const el = h('div', { class: 'card load-card' }, h('div', { class: 'small muted' }, sp.title),
        gauge(h, x, { num: String(x.value), unit: x.unit === 'h' ? 'hours' : 'sets' }),
        x.status ? h('span', { class: `chip-status ${TONE[x.status]}` }, x.status) : h('span', { class: 'tiny muted' }, 'Needs a few weeks of history'),
        rangeBar(h, x), x.low != null ? h('div', { class: 'tiny muted' }, `Usual ${x.low} to ${x.high} ${x.unit}`) : null);
      return tappable(el, sp.title, () => explain(c, { title: sp.title, headline: x.status ? `${value} this week · ${x.status}` : `${value} this week`, what: sp.what, how: sp.how, tips: sp.tips, learn: sp.learn, range: x.low != null ? { ...x, unit: x.unit } : null }), 'what it means and how to improve it');
    });
    c.fill(box, ...cards);
  }).catch(() => { /* the cards are optional */ });
  return box;
}
