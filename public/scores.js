// The score rings at the top of the Overview: recovery, strain and sleep, then energy, stress and body age.
import { skeleton } from './skeleton.js';
const NS = 'http://www.w3.org/2000/svg';
const pad = (n) => String(n).padStart(2, '0');

const gauge = (h, share, tone, middle, small, label) => {
  const el = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
  const r = 36;
  const len = 2 * Math.PI * r;
  const part = Math.min(1, Math.max(0, share || 0));
  const svg = el('svg', { viewBox: '0 0 92 92', 'aria-hidden': 'true' });
  svg.append(el('circle', { class: 'g-track', cx: 46, cy: 46, r, transform: 'rotate(-90 46 46)' }));
  if (part > 0) svg.append(el('circle', { class: 'g-fill', cx: 46, cy: 46, r, 'stroke-dasharray': `${(part * len).toFixed(1)} ${len.toFixed(1)}`, transform: 'rotate(-90 46 46)' }));
  return h('div', { class: `gauge ${tone}`, role: 'img', 'aria-label': label }, svg, h('div', { class: 'g-mid' }, h('strong', {}, middle), small ? h('span', {}, small) : null));
};

const hm = (s) => `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}`;
const LEVEL = { good: 'Ready', fair: 'Fair', low: 'Take it easy' };

const SKIES = [[1, 'clear', 'Clear'], [3, 'cloud', 'Cloudy'], [48, 'cloud', 'Fog'], [57, 'rain', 'Drizzle'], [67, 'rain', 'Rain'], [77, 'snow', 'Snow'], [82, 'rain', 'Showers'], [86, 'snow', 'Snow showers'], [99, 'storm', 'Thunderstorm']];

// A small line of conditions and a tint to match, only when the person has turned it on.
let lastWeather = { at: 0, ask: null };
function weatherChip(c, card, slot) {
  if (!c.settings().homeWeather) return;
  // The card is redrawn as the page fills in, so one lookup is shared for a minute.
  if (!lastWeather.ask || Date.now() - lastWeather.at > 60_000) lastWeather = { at: Date.now(), ask: c.api('/api/weather/now') };
  lastWeather.ask.then((r) => {
    const w = r.weather;
    if (!r.enabled || !w) return;
    const sky = w.code == null ? ['clear', 'Clear'] : SKIES.find(([max]) => w.code <= max)?.slice(1) || ['cloud', 'Cloudy'];
    card.classList.add('sky', `sky-${w.day ? sky[0] : 'night'}`);
    slot.replaceChildren(`${w.day ? sky[1] : sky[0] === 'clear' ? 'Clear night' : sky[1]} · ${c.mi() ? `${Math.round(w.temp_c * 1.8 + 32)} °F` : `${Math.round(w.temp_c)} °C`}`);
  }).catch(() => {});
}

export function scoresCard(c, sc) {
  const { h, nav } = c;
  if (!sc) return null;
  const rec = sc.recovery;
  const recovery = rec?.score != null
    ? gauge(h, rec.score / 100, rec.level, String(rec.score), 'of 100', `Recovery ${rec.score} out of 100, ${LEVEL[rec.level]}`)
    : gauge(h, 0, 'none', '–', rec?.pending ? 'syncing' : 'no data', 'Recovery is not available yet');
  const sv = Number.isFinite(sc.strain.value) ? sc.strain.value : 0;
  const strain = gauge(h, sv / 10, 'strain', sv.toFixed(1), 'of 10', `Strain ${sv.toFixed(1)} out of 10, ${sc.strain.level || 'light'}`);
  const sleep = sc.sleep
    ? gauge(h, sc.sleep.score / 100, 'sleep', hm(sc.sleep.seconds), `score ${sc.sleep.score}`, `Sleep ${hm(sc.sleep.seconds)} hours, score ${sc.sleep.score} out of 100`)
    : gauge(h, 0, 'none', '–', 'no data', 'No sleep recorded yet');
  const cap = (text, tone) => h('div', { class: `g-cap ${tone || ''}` }, text);
  const tile = (title, value, sub, share, tone) => h('div', { class: 'score-tile' }, h('div', { class: 'tiny muted' }, title), h('div', { class: 'score-value' }, value),
    share == null ? null : h('div', { class: `meter ${tone || ''}`, role: 'presentation' }, h('i', { style: `width:${Math.round(Math.min(1, Math.max(0, share)) * 100)}%` })), h('div', { class: 'tiny muted' }, sub));
  const tiles = [];
  if (sc.energy) tiles.push(tile('Energy Bank', `${sc.energy.value}`, sc.energy.level === 'high' ? 'Plenty left' : sc.energy.level === 'medium' ? 'Some left' : 'Running low', sc.energy.value / 100, sc.energy.level));
  if (sc.stress) tiles.push(tile('Stress', sc.stress.label, sc.stress.derived ? `${sc.stress.value} of 100, estimated` : `${sc.stress.value} of 100`, sc.stress.value / 100, sc.stress.value >= 51 ? 'low' : ''));
  if (sc.bioAge) {
    const bt = tile('Body age', `${sc.bioAge.bioAge}`, sc.bioAge.delta === 0 ? `Same as your ${sc.bioAge.age}` : `${Math.abs(sc.bioAge.delta)} yr ${sc.bioAge.delta < 0 ? 'younger' : 'older'} than ${sc.bioAge.age}`, null);
    bt.classList.add('tappable');
    bt.setAttribute('role', 'button');
    bt.setAttribute('tabindex', '0');
    bt.setAttribute('aria-label', 'Body age: how it is worked out and how to improve it');
    const open = () => bodyAgeDialog(c, sc.bioAge);
    bt.addEventListener('click', open);
    bt.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    tiles.push(bt);
  }
  const sky = h('span', { class: 'small muted sky-line' });
  const card = h('section', { class: 'card scores' },
    h('div', { class: 'dash-head' }, h('div', {}, h('h2', {}, 'Today'), sky), h('a', { class: 'small', href: '/timeline', onclick: nav }, 'Day view →')),
    h('div', { class: 'gauges' },
      h('div', {}, recovery, cap('Recovery', rec?.level), ), h('div', {}, strain, cap('Strain')), h('div', {}, sleep, cap('Sleep'))),
    tiles.length ? h('div', { class: 'score-tiles' }, tiles) : null,
    h('p', { class: 'tiny muted' }, 'Worked out from your own readings against your last 30 days. Rules of thumb, not medical advice.', sc.bioAge ? ' Body age is a rough guide from resting heart rate, VO2 max, sleep, steps, activity and, with your height saved, weight.' : ' Add your birthday in Profile to see a body age.'),
    h('div', { class: 'row' }, h('a', { class: 'btn small', href: '/journal', onclick: nav }, 'Log today'), h('a', { class: 'btn small', href: '/body', onclick: nav }, 'Body log')));
  weatherChip(c, card, sky);
  return card;
}

// What each body age factor is, how to read the number and how to move it. `target` is the reading that earns the most.
const AGE_FACTORS = {
  resting_hr: { label: 'Resting heart rate', show: (v) => `${Math.round(v)} bpm`, goal: (t) => `${t} bpm or lower`, tip: 'Steady easy aerobic running, good sleep and less late alcohol bring it down over weeks.', need: 'Needs 7 days of resting heart rate.' },
  vo2max: { label: 'VO2 max', show: (v) => `${Math.round(v * 10) / 10}`, goal: (t) => `${t} or higher`, tip: 'One interval or tempo session a week on top of an easy base raises it slowly.', need: 'Needs a VO2 max reading from your watch in the last 90 days.' },
  sleep: { label: 'Sleep', show: (v) => `${Math.round(v * 10) / 10} h a night`, goal: () => '7 to 9 hours', tip: 'A steady bedtime and wake time matter more than one long night.', need: 'Needs 7 days of sleep.' },
  activity: { label: 'Activity', show: (v) => `${Math.round(v)} min a week`, goal: () => '150 minutes or more', tip: 'Your last 4 weeks of workouts, averaged. Add a short easy session to reach it.', need: 'Needs a recorded workout.' },
  steps: { label: 'Steps', show: (v) => `${Math.round(v).toLocaleString()} a day`, goal: () => '10,000 or more', tip: 'Daily walks count, including on rest days.', need: 'Needs 7 days of steps.' },
  bmi: { label: 'Weight (BMI)', show: (v) => `BMI ${Math.round(v * 10) / 10}`, goal: () => 'BMI 18.5 to 25', tip: 'A blunt measure, since muscle weighs more than fat, so it pulls only a little.', need: 'Needs your height (Profile) and a weight reading in the last 90 days.' },
};

function bodyAgeDialog(c, b) {
  const { h } = c;
  const trend = h('div', { class: 'stack' }, skeleton(h, 'lines'));
  const yrs = (y) => (y === 0 ? 'no change' : `${Math.abs(y)} yr ${y < 0 ? 'younger' : 'older'}`);
  const rows = b.parts.map((p) => {
    const f = AGE_FACTORS[p.key];
    const room = Math.round((p.years - p.best) * 10) / 10;
    return h('tr', {},
      h('td', {}, h('div', {}, f.label), h('div', { class: 'tiny muted' }, f.show(p.value))),
      h('td', { class: `nowrap ${p.years < 0 ? 'ok-text' : p.years > 0 ? 'bad-text' : ''}` }, yrs(p.years)),
      h('td', {}, room > 0 ? h('div', {}, `${room} yr to gain`, h('div', { class: 'tiny muted' }, `Goal: ${f.goal(p.target)}. ${f.tip}`)) : h('span', { class: 'ok-text' }, 'At the best level')));
  });
  const missing = (b.missing || []).filter((k) => AGE_FACTORS[k]);
  const popup = h('dialog', { class: 'modal wide', 'aria-labelledby': 'body-age-title', onclick: (e) => { if (e.target === popup) popup.close(); }, onclose: () => popup.remove() },
    h('div', { class: 'stack' },
      h('div', { class: 'modal-head' }, h('h2', { id: 'body-age-title' }, `Body age ${b.bioAge}`), h('button', { type: 'button', class: 'quiet', 'aria-label': 'Close', onclick: () => popup.close() }, '✕')),
      h('p', {}, `Your real age is ${b.age}. Each reading below moves your body age younger or older, and the total (at most 10 years either way) is added to your age.`),
      h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Reading'), h('th', {}, 'Effect'), h('th', {}, 'How to improve'))),
        h('tbody', {}, rows))),
      h('div', { class: 'card inset' },
        h('div', { class: 'tiny muted' }, 'Best you can reach with what is counted today'),
        h('div', { class: 'score-value' }, `${b.best}`),
        h('div', { class: 'tiny muted' }, b.best >= b.bioAge ? 'You are already at the best level.' : `${Math.round((b.bioAge - b.best) * 10) / 10} yr below where you are now, if every reading above reached its goal.`)),
      h('div', { class: 'stack' }, h('div', { class: 'small muted' }, 'Body age over the last year (end of each week)'), trend),
      missing.length ? h('div', {}, h('div', { class: 'small muted' }, 'Not counted yet'), h('ul', { class: 'small' }, missing.map((k) => h('li', {}, `${AGE_FACTORS[k].label}: ${AGE_FACTORS[k].need}`)))) : null,
      h('p', { class: 'tiny muted' }, 'A rough guide from rules of thumb, not a medical measure.')));
  document.body.append(popup);
  popup.showModal();
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  c.api(`/api/body-age/history?today=${today}`).then(({ points }) => {
    c.fill(trend, points.length > 1
      ? c.lineChart(points.map((x) => [x.date, x.bioAge]), { height: 120, y: 'Body age (years)', x: 'Week ending', fmt: (v) => v.toFixed(1) })
      : h('p', { class: 'muted small' }, 'Not enough history yet. The chart fills in as readings build up.'));
  }).catch(() => c.fill(trend, h('p', { class: 'muted small' }, 'Could not load the history.')));
}
