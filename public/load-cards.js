// Cardio and Muscular: this week against your usual range.
import { tappable } from './scores.js';
import { explain } from './explain.js';

const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const TONE = { Productive: 'good', Maintaining: 'calm', Recovery: 'calm', Detraining: 'low', Strained: 'fair', Overreaching: 'low' };
const STATUSES = ['Detraining: under 50% of your usual week.', 'Recovery: 50 to 80%, a lighter week.', 'Maintaining: 80 to 100%, enough to hold your fitness.', 'Productive: 100 to 130%, building fitness.', 'Strained: 130 to 150%, more than usual.', 'Overreaching: over 150%, a big jump. Ease off.'];
const OVERTRAINING = ['https://newsnetwork.mayoclinic.org/discussion/mayo-clinic-q-and-a-signs-of-overtraining/', 'Signs of overtraining'];
const SPECS = {
  cardio: {
    title: 'Cardio',
    what: 'Your training load over the last 7 days. Each workout counts its minutes, weighted up when your heart rate shows a harder effort. Strength, yoga, pilates and stretching are left out. Your usual week is the average of the 4 weeks before this one, and the green range is 80% to 130% of it.',
    how: [...STATUSES, 'Needs at least two earlier weeks with training in them.'],
    tips: ['To build, add no more than about 10% to a week, and keep one easy day between hard ones.', 'After a Strained or Overreaching week, take an easier one before pushing again.'],
    learn: OVERTRAINING,
  },
  muscular: {
    title: 'Muscular',
    what: 'The reps you lifted in the last 7 days, from the strength sets Voyageur recognises (a set with no reps recorded counts as 8). Your usual week is the average of the 4 weeks before, and the green range is 80% to 130% of it.',
    how: [...STATUSES, 'Needs at least two earlier weeks with strength sessions.'],
    tips: ['Rest a muscle group for a day between hard sessions.', 'Add volume gradually: a few more sets per muscle group per week is plenty.'],
    learn: ['https://www.mayoclinic.org/healthy-lifestyle/fitness/in-depth/strength-training/art-20046670', 'Strength training'],
  },
};

// Half-circle dial of ticks filled up to this week, with the usual range as a green arc just outside.
function gauge(h, x) {
  const top = x.max;
  const n = 41; const cx = 60; const cy = 60;
  const at = Math.min(n - 1, Math.max(0, Math.round((x.value / top) * (n - 1))));
  const tone = x.status ? TONE[x.status] : 'none';
  let ticks = '';
  for (let i = 0; i < n; i++) {
    const a = Math.PI * (1 - i / (n - 1));
    const r1 = i === at ? 38 : 44; const r2 = 54;
    ticks += `<line class="lg-t${i <= at ? ' on' : ''}${i === at ? ' now' : ''}" x1="${(cx + Math.cos(a) * r1).toFixed(1)}" y1="${(cy - Math.sin(a) * r1).toFixed(1)}" x2="${(cx + Math.cos(a) * r2).toFixed(1)}" y2="${(cy - Math.sin(a) * r2).toFixed(1)}"/>`;
  }
  const pt = (v) => { const a = Math.PI * (1 - Math.min(1, Math.max(0, v / top))); return `${(cx + Math.cos(a) * 59).toFixed(1)} ${(cy - Math.sin(a) * 59).toFixed(1)}`; };
  const outer = x.low != null ? `<path class="lg-outer" d="M ${pt(x.low)} A 59 59 0 0 1 ${pt(x.high)}" fill="none"/>` : '';
  const el = h('div', { class: `load-gauge ${tone}`, role: 'img', 'aria-label': x.low != null ? `Load ${x.value}, usual range ${x.low} to ${x.high}` : `Load ${x.value}` });
  el.innerHTML = `<svg viewBox="-6 -6 132 70" aria-hidden="true">${outer}${ticks}</svg>`;
  el.append(h('div', { class: 'lg-val' }, h('strong', {}, String(x.value))));
  return el;
}

export function loadCards(c) {
  const { h } = c;
  const box = h('div', { class: 'load-cards' });
  c.api(`/api/load-cards?today=${localDate()}`).then((d) => {
    const cards = ['cardio', 'muscular'].map((k) => {
      const x = d[k]; const sp = SPECS[k];
      const el = h('div', { class: 'card load-card' },
        h('div', { class: 'row tight' }, h('strong', { class: 'grow' }, sp.title), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›')),
        x.status ? h('div', { class: `load-word ${TONE[x.status]}` }, x.status) : h('div', { class: 'small muted' }, 'Needs a few weeks of history'),
        gauge(h, x),
        h('div', { class: 'lg-ends tiny muted', 'aria-hidden': 'true' }, h('span', {}, '0'), h('span', {}, String(x.max))),
        x.low != null ? h('div', { class: 'small lg-usual-text' }, h('span', { class: 'lg-swatch', 'aria-hidden': 'true' }), h('span', { class: 'muted' }, 'Usual: '), h('strong', {}, `${x.low} – ${x.high}`)) : null);
      return tappable(el, sp.title, () => explain(c, { title: sp.title, headline: x.status ? `${x.value} this week · ${x.status}` : `${x.value} this week`, what: sp.what, how: sp.how, tips: sp.tips, learn: sp.learn, range: x.low != null ? { low: x.low, high: x.high, usual: x.usual, value: x.value, unit: 'load' } : null }), 'what it means and how to improve it');
    });
    c.fill(box, ...cards);
  }).catch(() => { /* the cards are optional */ });
  return box;
}
