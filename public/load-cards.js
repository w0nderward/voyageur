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

// Half-circle gauge: the green arc is your usual range, the needle is this week.
function gauge(h, x) {
  const top = Math.max(x.value, x.high ?? 0, 0.1) * 1.3;
  const ang = (v) => Math.PI * (1 - Math.min(1, Math.max(0, v / top)));
  const pt = (v, r) => `${(60 + Math.cos(ang(v)) * r).toFixed(1)} ${(58 - Math.sin(ang(v)) * r).toFixed(1)}`;
  const arc = (a, b, cls) => `<path class="${cls}" d="M ${pt(a, 46)} A 46 46 0 0 1 ${pt(b, 46)}" fill="none" stroke-width="9" stroke-linecap="round"/>`;
  const el = h('div', { class: 'load-gauge', role: 'img', 'aria-label': x.low != null ? `This week ${x.value} ${x.unit}, usual range ${x.low} to ${x.high}` : `This week ${x.value} ${x.unit}` });
  const [nx, ny] = pt(x.value, 38).split(' ');
  el.innerHTML = `<svg viewBox="0 0 120 66">${arc(0, top, 'lg-track')}${x.low != null ? arc(x.low, x.high, 'lg-usual') : ''}<line class="lg-needle" x1="60" y1="58" x2="${nx}" y2="${ny}" stroke-width="3" stroke-linecap="round"/><circle class="lg-hub" cx="60" cy="58" r="4"/></svg>`;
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
        gauge(h, x), h('div', { class: 'load-value' }, value),
        x.status ? h('span', { class: `chip-status ${TONE[x.status]}` }, x.status) : h('span', { class: 'tiny muted' }, 'Needs a few weeks of history'),
        x.low != null ? h('div', { class: 'tiny muted' }, `Usual ${x.low} to ${x.high} ${x.unit}`) : null);
      return tappable(el, sp.title, () => explain(c, { title: sp.title, headline: x.status ? `${value} this week · ${x.status}` : `${value} this week`, what: sp.what, how: sp.how, tips: sp.tips, learn: sp.learn, range: x.low != null ? { ...x, unit: x.unit } : null }), 'what it means and how to improve it');
    });
    c.fill(box, ...cards);
  }).catch(() => { /* the cards are optional */ });
  return box;
}
