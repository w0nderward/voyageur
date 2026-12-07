// The score rings at the top of the Overview: recovery, strain and sleep, then energy, stress and body age.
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
  if (sc.bioAge) tiles.push(tile('Body age', `${sc.bioAge.bioAge}`, sc.bioAge.delta === 0 ? `Same as your ${sc.bioAge.age}` : `${Math.abs(sc.bioAge.delta)} yr ${sc.bioAge.delta < 0 ? 'younger' : 'older'} than ${sc.bioAge.age}${sc.bioAge.garmin != null ? ` · Garmin says ${sc.bioAge.garmin}` : ''}`, null));
  const sky = h('span', { class: 'small muted sky-line' });
  const card = h('section', { class: 'card scores' },
    h('div', { class: 'dash-head' }, h('div', {}, h('h2', {}, 'Today'), sky), h('a', { class: 'small', href: '/timeline', onclick: nav }, 'Day view →')),
    h('div', { class: 'gauges' },
      h('div', {}, recovery, cap('Recovery', rec?.level), ), h('div', {}, strain, cap('Strain')), h('div', {}, sleep, cap('Sleep'))),
    tiles.length ? h('div', { class: 'score-tiles' }, tiles) : null,
    h('p', { class: 'tiny muted' }, 'Worked out from your own readings against your last 30 days. Rules of thumb, not medical advice.', sc.bioAge ? ' Body age is a rough guide from resting heart rate, VO2 max, sleep, steps and activity.' : ' Add your birthday in Profile to see a body age.'),
    h('div', { class: 'row' }, h('a', { class: 'btn small', href: '/journal', onclick: nav }, 'Log today'), h('a', { class: 'btn small', href: '/body', onclick: nav }, 'Body log')));
  weatherChip(c, card, sky);
  return card;
}
