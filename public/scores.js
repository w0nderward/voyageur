// The score rings at the top of the Overview: recovery, strain and sleep, then energy, stress and body age.
import { skeleton } from './skeleton.js';
import { hoursMinutes, spokenHm, plural } from './format.js';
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
  if (part > 0) svg.append(el('circle', { class: 'sheen g-sheen', cx: 46, cy: 46, r, 'stroke-dasharray': `${(part * len).toFixed(1)} ${len.toFixed(1)}`, transform: 'rotate(-90 46 46)' }));
  return h('div', { class: `gauge ${tone}`, role: 'img', 'aria-label': label }, svg, h('div', { class: 'g-mid' }, h('strong', {}, middle), small ? h('span', {}, small) : null));
};

// Make a box open its popup with a tap, Enter or Space.
export function tappable(el, name, open, hint = 'how it is worked out and how to improve it') {
  el.classList.add('tappable');
  el.setAttribute('role', 'button');
  el.setAttribute('tabindex', '0');
  el.setAttribute('aria-label', `${name}: ${hint}`);
  el.addEventListener('click', open);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  return el;
}

const hm = (s) => { const [hrs, mins] = hoursMinutes(s); return `${hrs}:${pad(mins)}`; };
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
    if (!r.enabled || !w) return slot.classList.remove('reserve');
    const sky = w.code == null ? ['clear', 'Clear'] : SKIES.find(([max]) => w.code <= max)?.slice(1) || ['cloud', 'Cloudy'];
    card.classList.add('sky', `sky-${w.day ? sky[0] : 'night'}`);
    slot.replaceChildren(`${w.day ? sky[1] : sky[0] === 'clear' ? 'Clear night' : sky[1]} · ${c.mi() ? `${Math.round(w.temp_c * 1.8 + 32)} °F` : `${Math.round(w.temp_c)} °C`}`);
  }).catch(() => slot.classList.remove('reserve'));
}

// Energy Bank as a segmented bar under the gauges.
function energyBar(c, sc) {
  const { h } = c;
  const e = sc.energy;
  if (!e) return null;
  const n = 40; const on = Math.round((e.value / 100) * n);
  const bar = h('div', { class: `energy-bar ${e.level}`, role: 'img', 'aria-label': `Energy Bank ${e.value} percent` },
    h('span', { class: 'eb-bolt', 'aria-hidden': 'true' }, '⚡'),
    h('div', { class: 'eb-segs', 'aria-hidden': 'true' }, Array.from({ length: n }, (_, i) => h('i', { class: i < on ? 'on' : '' }))),
    h('strong', {}, `${e.value}%`));
  return tappable(bar, 'Energy Bank', () => scoreDialog(c, 'energy', sc), 'what is in it');
}

function hardDayDialog(c, sc) {
  const { h } = c;
  const x = sc.hardDay;
  return openModal(c, 'hard-day', 'Readiness for a hard day',
    h('div', { class: 'trends-big' }, x ? `${x.score} of 100` : 'Not available yet'),
    x ? h('p', { class: 'muted' }, x.level === 'good' ? 'Your body is ready for a hard session.' : x.level === 'fair' ? 'A moderate session is fine. Save the hardest effort for later.' : 'Take it easy today.') : null,
    h('p', { class: 'small' }, 'It starts from your Recovery score. It drops up to 20 points when the last two days were hard (an average Strain above 4 of 10), and adds 5 after two easy days.'),
    x ? h('table', { class: 'list small' }, h('tbody', {}, [['Recovery', String(x.recovery)], ['Strain, last two days (average)', `${x.load} of 10`]].map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', { class: 'r' }, v))))) : null,
    h('p', { class: 'tiny muted' }, 'A rule of thumb for planning, not medical advice.'));
}

export function scoresCard(c, sc, rings = null, { title = 'Today', past = false, split = false } = {}) {
  const { h, nav } = c;
  if (!sc) return null;
  const rec = sc.recovery;
  const recovery = rec?.score != null
    ? gauge(h, rec.score / 100, rec.level, String(rec.score), 'of 100', `Recovery ${rec.score} out of 100, ${LEVEL[rec.level]}`)
    : gauge(h, 0, 'none', '–', rec?.pending ? 'syncing' : 'no data', 'Recovery is not available yet');
  const sv = Number.isFinite(sc.strain.value) ? sc.strain.value : 0;
  const strain = gauge(h, sv / 10, 'strain', sv.toFixed(1), 'of 10', `Strain ${sv.toFixed(1)} out of 10, ${sc.strain.level || 'light'}`);
  const sleep = sc.sleep
    ? gauge(h, sc.sleep.score / 100, 'sleep', hm(sc.sleep.seconds), `score ${sc.sleep.score}`, `Sleep ${spokenHm(sc.sleep.seconds)}, score ${sc.sleep.score} out of 100`)
    : gauge(h, 0, 'none', '–', 'no data', 'No sleep recorded yet');
  const hd = sc.hardDay;
  const hard = hd ? gauge(h, hd.score / 100, hd.level, String(hd.score), 'of 100', `Readiness for a hard day ${hd.score} out of 100`) : gauge(h, 0, 'none', '–', 'no data', 'Readiness for a hard day is not available yet');
  const cap = (text, tone) => h('div', { class: `g-cap ${tone || ''}` }, text);
  const tile = (title, value, sub, share, tone) => h('div', { class: 'score-tile' }, h('div', { class: 'tiny muted' }, title), h('div', { class: 'score-value' }, value),
    share == null ? null : h('div', { class: `meter ${tone || ''}`, role: 'presentation' }, h('i', { style: `width:${Math.round(Math.min(1, Math.max(0, share)) * 100)}%` })), h('div', { class: 'tiny muted' }, sub));
  const tiles = [];
  if (sc.stress) tiles.push(tappable(tile('Stress', sc.stress.label, sc.stress.derived ? `${sc.stress.value} of 100, estimated` : `${sc.stress.value} of 100`, sc.stress.value / 100, sc.stress.value >= 51 ? 'low' : ''), 'Stress', () => scoreDialog(c, 'stress', sc)));
  if (sc.bioAge) {
    const bt = tile('Body age', `${sc.bioAge.bioAge}`, sc.bioAge.delta === 0 ? `Same as your ${sc.bioAge.age}` : `${Math.abs(sc.bioAge.delta)} yr ${sc.bioAge.delta < 0 ? 'younger' : 'older'} than ${sc.bioAge.age}`, null);
    tiles.push(tappable(bt, 'Body age', () => bodyAgeDialog(c, sc.bioAge)));
  }
  if (sc.nutrition) {
    const n = sc.nutrition;
    const macros = [n.protein_g != null ? `${Math.round(n.protein_g)} g protein` : null, n.carbs_g != null ? `${Math.round(n.carbs_g)} g carbs` : null].filter(Boolean).join(' · ');
    tiles.push(tappable(tile('Food today', Math.round(n.kcal).toLocaleString('en-US'), macros ? `calories · ${macros}` : 'calories eaten', null), 'Nutrition', () => c.go('/nutrition'), 'open the Nutrition page'));
  }
  const sky = h('span', { class: `small muted sky-line${c.settings().homeWeather ? ' reserve' : ''}` }); // `reserve` holds the line's space until the weather arrives
  if (split) {
    // The same pieces as separate tiles: the four scores, the rings, the coach lines and each small score on its own.
    const gauges = h('div', { class: 'gauges' },
      tappable(h('div', {}, recovery, cap('Recovery', rec?.level)), 'Recovery', () => scoreDialog(c, 'recovery', sc)),
      tappable(h('div', {}, strain, cap('Strain')), 'Strain', () => scoreDialog(c, 'strain', sc)),
      tappable(h('div', {}, sleep, cap('Sleep')), 'Sleep', () => scoreDialog(c, 'sleep', sc)),
      tappable(h('div', {}, hard, cap('Ready', hd?.level)), 'Readiness', () => hardDayDialog(c, sc)));
    const head = h('section', { class: 'card dk dk-plum detail-scores' },
      h('div', { class: 'dash-head' }, h('div', {}, h('h2', {}, title), h('div', {}, sky))), gauges, energyBar(c, sc));
    weatherChip(c, head, sky);
    const lines = readyLines(c, sc);
    const out = [head];
    if (rings) out.push(h('section', { class: 'card detail-rings' }, rings));
    out.push(h('section', { class: 'card dk dk-moss detail-coach' }, h('h3', {}, 'Coach'), lines, h('div', { class: 'row' }, h('a', { class: 'btn small', href: '/journal', onclick: nav }, 'Log today'), h('a', { class: 'btn small', href: '/body', onclick: nav }, 'Body log'))));
    for (const t of tiles) out.push(h('div', { class: 'card detail-score' }, t));
    return out;
  }
  const card = h('section', { class: past ? 'card scores' : 'card scores hero-stage' },
    h('div', { class: 'dash-head' }, h('div', {}, h('h2', {}, title), past ? null : h('span', { class: 'live-dot', 'aria-hidden': 'true' }), h('div', {}, sky)), ),
    h('div', { class: 'gauges' },
      tappable(h('div', {}, recovery, cap('Recovery', rec?.level)), 'Recovery', () => scoreDialog(c, 'recovery', sc)),
      tappable(h('div', {}, strain, cap('Strain')), 'Strain', () => scoreDialog(c, 'strain', sc)),
      tappable(h('div', {}, sleep, cap('Sleep')), 'Sleep', () => scoreDialog(c, 'sleep', sc)),
      tappable(h('div', {}, hard, cap('Ready', hd?.level)), 'Readiness', () => hardDayDialog(c, sc))),
    energyBar(c, sc),
    rings,
    readyLines(c, sc),
    tiles.length ? h('div', { class: 'score-tiles' }, tiles) : null,
    h('p', { class: 'tiny muted' }, 'Worked out from your own readings against your last 30 days. Rules of thumb, not medical advice.', sc.bioAge ? ' Body age is a rough guide from resting heart rate, VO2 max, sleep, steps, activity and, with your height saved, weight.' : ' Add your birthday in Profile to see a body age.'),
    past ? null : h('div', { class: 'row' }, h('a', { class: 'btn small', href: '/journal', onclick: nav }, 'Log today'), h('a', { class: 'btn small', href: '/body', onclick: nav }, 'Body log')));
  if (!past) weatherChip(c, card, sky);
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

// Two short lines under the rings: the effort that suits today's Recovery, and when you are ready for a hard day.
const readyAtText = (t) => new Date(t * 1000).toLocaleString(undefined, { weekday: 'short', hour: 'numeric' });
// Hours until ready, counted from now rather than from when the server worked it out, since the scores are cached.
export const hoursUntil = (readyAt, now = Date.now() / 1000) => Math.max(0, Math.round((readyAt - now) / 3600));
function readyLines(c, sc) {
  const { h } = c;
  const tg = sc.strain.target;
  const rd = sc.ready;
  const lines = [];
  if (sc.coach) lines.push(`🧭 ${sc.coach.text}`);
  if (tg) {
    const state = tg.state === 'below' ? `${tg.left} to go` : tg.state === 'in' ? 'in range ✅' : 'over, so rest up';
    lines.push(`🎯 Strain target ${tg.low} to ${tg.high} · ${state}`);
  }
  const rdHours = rd ? hoursUntil(rd.readyAt) : 0;
  // With no workouts in the last few days there is nothing to have recovered from, so say nothing.
  if (rd && (rdHours > 0 || rd.recent !== 0)) lines.push(rdHours > 0 ? `🔋 Ready for a hard day in about ${rdHours} h (${readyAtText(rd.readyAt)})` : '🔋 Recovered from your recent workouts');
  if (!lines.length) return null;
  return tappable(h('div', { class: 'ready-lines' }, lines.map((l) => h('div', {}, l))), 'Strain', () => scoreDialog(c, 'strain', sc));
}

export function openModal(c, id, title, ...kids) {
  const { h } = c;
  const popup = h('dialog', { class: 'modal wide', 'aria-labelledby': id, onclick: (e) => { if (e.target === popup) popup.close(); }, onclose: () => popup.remove() },
    h('div', { class: 'stack' },
      h('div', { class: 'modal-head' }, h('h2', { id }, title), h('button', { type: 'button', class: 'quiet', 'aria-label': 'Close', onclick: () => popup.close() }, '✕')),
      ...kids));
  document.body.append(popup);
  popup.showModal();
  return popup;
}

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
  openModal(c, 'body-age-title', `Body age ${b.bioAge}`,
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
      h('p', { class: 'tiny muted' }, 'A rough guide from rules of thumb, not a medical measure.'));
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  c.api(`/api/body-age/history?today=${today}`).then(({ points }) => {
    c.fill(trend, points.length > 1
      ? c.lineChart(points.map((x) => [x.date, x.bioAge]), { height: 120, y: 'Body age (years)', x: 'Week ending', fmt: (v) => v.toFixed(1) })
      : h('p', { class: 'muted small' }, 'Not enough history yet. The chart fills in as readings build up.'));
  }).catch(() => c.fill(trend, h('p', { class: 'muted small' }, 'Could not load the history.')));
}

// The other scores: what goes into each, how to move it, the most it can reach, and the last 90 days.
const sign = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');
const PART_LABEL = { sleep: 'Sleep', resting_hr: 'Resting heart rate', hrv: 'HRV', load: 'Training, last 7 days', journal: 'Journal, the evening before' };
const PART_TIP = {
  sleep: 'Sleep a little longer than your usual, at a steady time.',
  resting_hr: 'A resting heart rate below your usual adds points. Easy running, sleep and less late alcohol lower it.',
  hrv: 'Higher than your usual adds points. Rest, sleep and easy days raise it.',
  load: 'A sudden jump in training takes points off. A lighter week than usual adds a few.',
  journal: 'Habits you logged yesterday. Alcohol, late caffeine, a late meal and screens take a little off; daylight, stretching and meditation add a little. Turn this off on the Journal page.',
};
const noteList = (j) => j.notes.map((n) => `${n.label} ${sign(n.points)}`).join(', ');
const partValue = (p) => (p.key === 'journal' ? noteList(p) : p.key === 'sleep' || p.key === 'load' ? hm(p.value) : p.key === 'resting_hr' ? `${Math.round(p.value)} bpm` : `${Math.round(p.value)} ms`);
const partUsual = (p) => (p.key === 'journal' ? '' : p.key === 'sleep' || p.key === 'load' ? hm(p.usual) : p.key === 'resting_hr' ? `${Math.round(p.usual)} bpm` : `${Math.round(p.usual)} ms`);

function scoreSpec(c, kind, sc) {
  const { h } = c;
  const row = (label, now, effect, tip, tone) => ({ label, now, effect, tip, tone });
  if (kind === 'recovery') {
    const r = sc.recovery;
    return {
      title: `Recovery ${r.score}`, key: 'recovery', y: 'Recovery (score)', max: 100, best: '100',
      intro: 'Recovery starts at 70. Your sleep, resting heart rate and HRV today are each compared with your average for the 30 days before, and your last 7 days of training with your usual week. Each can add or take off up to 15 points. Habits you logged in the Journal the evening before add or take off a few more, up to 6.',
      rows: (r.parts || []).map((p) => row(PART_LABEL[p.key], p.key === 'journal' ? partValue(p) : `${partValue(p)} (usual ${partUsual(p)})`, `${sign(p.points)} ${plural(Math.abs(p.points), 'point')}`, PART_TIP[p.key], p.points > 0 ? 'ok-text' : p.points < 0 ? 'bad-text' : '')),
      maxNote: 'The most it can show is 100. Sleep, resting heart rate and HRV all beating your usual by a good margin, with a lighter training week, reaches it.',
      note: 'Needs at least 7 days of earlier readings to compare with.',
    };
  }
  if (kind === 'strain') {
    const st = sc.strain;
    return {
      title: `Strain ${st.value.toFixed(1)}`, key: 'strain', y: 'Strain (0 to 10)', max: 10,
      intro: 'Strain is how much effort you put in today, from 0 to 10. Each workout counts its minutes, weighted up when your average heart rate shows a harder effort. The scale bends, so each extra hour adds less. A usual training day for you, worked out from your last 6 weeks, is around 5' + (st.personal ? ` (about ${st.usual} effort minutes).` : '. Until there are 3 busy days to learn from, an hour of steady running is around 5.'),
      rows: [row('Workload today', `${st.load} effort minutes`, st.level, 'Light is under 3.5, moderate under 6.5, high under 8.5, and all out above that.', ''),
        ...(st.target ? [row('Target for today', `${st.target.low} to ${st.target.high} · ${st.target.label}`, st.target.state === 'below' ? `${st.target.left} to go` : st.target.state === 'in' ? 'in range' : 'over', 'Picked from today’s Recovery: the higher it is, the more effort your body is ready for.', st.target.state === 'above' ? 'bad-text' : st.target.state === 'in' ? 'ok-text' : '')] : []),
        ...(sc.ready ? [row('Ready for a hard day', hoursUntil(sc.ready.readyAt) > 0 ? `in about ${hoursUntil(sc.ready.readyAt)} h` : 'now', hoursUntil(sc.ready.readyAt) > 0 ? readyAtText(sc.ready.readyAt) : 'recovered', 'The workout that needs longest sets the clock, and earlier ones from the last 3 days add a little. Sleep, naps, stretching, sauna, massage and the like shorten it. Feeling ill, sore or injured lengthens it.', '')] : []),
        ...(st.journal ? [row('Journal today', noteList(st.journal), `${sign(st.journal.points)} strain`, 'A stressful day or travel adds a little, up to 1. Turn this off on the Journal page.', 'bad-text')] : [])],
      maxNote: 'The most is 10, and it is only approached with several hours of hard effort. Higher is not better: match it to your recovery.',
      note: 'Rest days score 0. That is a good thing when you are tired.',
      tips: ['When recovery is low, keep strain light.', 'When recovery is high, a harder session is a good day for it.'],
    };
  }
  if (kind === 'sleep') {
    const sl = sc.sleep;
    const long = sl.seconds > (sl.goalH + 2) * 3600;
    return {
      title: `Sleep ${hm(sl.seconds)}`, key: 'sleep', y: 'Sleep (score)', max: 100, best: '100',
      intro: `The score is your sleep against your goal of ${sl.goalH} hours, out of 100. It loses up to 10 points when your sleep length varies a lot from night to night, and 10 more if you sleep more than 2 hours over the goal.`,
      rows: [
        row('Last night', `${hm(sl.seconds)} of ${sl.goalH} h`, `${Math.round(Math.min(100, (sl.seconds / (sl.goalH * 3600)) * 100))} of 100 before adjusting`, 'Closer to your goal is better. Change the goal in Profile.', ''),
        row('Steadiness', sl.steadyH == null ? 'Needs 4 nights' : `${sl.steadyH} h variation`, sl.steadyH == null ? 'Not counted yet' : `${sign(-Math.round(Math.min(10, sl.steadyH * 5)))} ${plural(Math.round(Math.min(10, sl.steadyH * 5)), 'point')}`, 'A steady bedtime and wake time keeps this at zero.', sl.steadyH > 1 ? 'bad-text' : 'ok-text'),
        row('Too long', long ? 'Over the goal by 2 h or more' : 'Within range', long ? '−10 points' : '0', 'Sleeping much longer than your goal costs a little.', long ? 'bad-text' : 'ok-text'),
        ...(sl.journal ? [row('Journal, the evening before', noteList(sl.journal), `${sign(sl.journal.points)} ${plural(Math.abs(sl.journal.points), 'point')}`, 'Alcohol, caffeine after 2 pm, a late meal and screens before bed cost points; daylight, stretching and meditation add a few. Up to 10 either way.', sl.journal.points < 0 ? 'bad-text' : 'ok-text')] : []),
      ],
      maxNote: `The most is 100: sleep ${sl.goalH} hours or more, at the same time each night.`,
      note: 'Sleep counts on the morning you wake up.',
    };
  }
  if (kind === 'stress') {
    const s = sc.stress;
    return {
      title: `Stress ${s.label}`, key: 'stress', y: 'Stress (0 to 100)', max: 100, lowerBetter: true,
      intro: s.derived
        ? 'Your watch has not given an all-day stress figure, so this is an estimate. It starts at 35, goes up when your resting heart rate is above your usual and down when your HRV is above your usual.'
        : 'This is the all-day stress figure from your watch, from 0 (calm) to 100. It reads your heart rate variability through the day.',
      rows: [
        row('Today', `${s.value} of 100`, s.label, s.derived ? 'Wear your watch overnight for a measured figure.' : 'Lower is better. Easy movement, breathing time and sleep bring it down.', s.value >= 51 ? 'bad-text' : 'ok-text'),
        row('Calm', '0 to 25', '', '', ''), row('Low', '26 to 50', '', '', ''), row('Medium', '51 to 75', '', '', ''), row('High', '76 to 100', '', '', ''),
      ],
      maxNote: 'Lower is better, and 0 is the lowest. Anything under 26 counts as calm.',
      note: 'The estimate needs 7 days of resting heart rate or HRV to compare with.',
    };
  }
  // energy
  const e = sc.energy;
  const rec = sc.recovery?.score ?? null; const slp = sc.sleep?.score ?? null;
  const stressV = sc.stress?.value ?? null;
  return {
    title: `Energy Bank ${e.value}`, key: 'energy', y: 'Energy (0 to 100)', max: 100, best: '100',
    intro: `Energy Bank is a tank that starts the day at your charge and is spent as the day goes on. Your charge today is ${e.charge}, from Recovery (60%) and Sleep (40%). So far ${e.spent} has been spent: 5 points for each point of Strain and a fifth of your Stress score. It is highest after a good night and falls as you train. Your Journal habits reach it through Recovery, Sleep and Strain.`,
    rows: [
      row('Recovery', rec == null ? 'Not counted today' : `${Math.round(rec)} of 100`, '60% of the charge', 'Sleep, resting heart rate and HRV against your usual.', ''),
      row('Sleep', slp == null ? 'Not counted today' : `${Math.round(slp)} of 100`, '40% of the charge', 'Sleep at your goal, steadily.', ''),
      row('Strain today (spends energy)', `${sc.strain.value} of 10`, `−${Math.round(sc.strain.value * 5)} points`, 'A hard day spends energy. A rest day keeps it.', ''),
      row('Stress (spends energy)', stressV == null ? 'Not counted today' : `${Math.round(stressV)} of 100`, stressV == null ? '' : `−${Math.round(stressV * 0.2)} points`, 'Calmer days leave more in the bank.', ''),
    ],
    maxNote: 'The most is 100: full recovery and sleep, no strain and no stress.',
    note: 'Needs recovery or sleep to show.',
  };
}

let historyAsk = { key: '', ask: null };
function scoreHistoryFor(c, today) {
  if (historyAsk.key !== today || !historyAsk.ask) historyAsk = { key: today, ask: c.api(`/api/scores/history?today=${today}`) };
  return historyAsk.ask;
}

// Where to read more. Mayo Clinic pages, only for the scores where one covers the same ground.
const LEARN = {
  sleep: ['https://www.mayoclinic.org/healthy-lifestyle/adult-health/in-depth/sleep/art-20048379', 'Sleep tips: 6 steps to better sleep'],
  stress: ['https://www.mayoclinic.org/healthy-lifestyle/stress-management/basics/stress-basics/hlv-20049495', 'Stress basics'],
  recovery: ['https://newsnetwork.mayoclinic.org/discussion/mayo-clinic-q-and-a-signs-of-overtraining/', 'Signs of overtraining'],
  strain: ['https://newsnetwork.mayoclinic.org/discussion/mayo-clinic-q-and-a-signs-of-overtraining/', 'Signs of overtraining'],
};
export function scoreDialog(c, kind, sc) {
  const { h } = c;
  const spec = scoreSpec(c, kind, sc);
  const trend = h('div', { class: 'stack' }, skeleton(h, 'lines'));
  const detailed = spec.rows.some((r) => r.tip || r.effect);
  const table = h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Reading'), h('th', {}, kind === 'stress' ? 'Range' : 'Today'), h('th', {}, kind === 'stress' ? 'Level' : 'Effect'), h('th', {}, 'How to improve'))),
    h('tbody', {}, spec.rows.map((r) => h('tr', {},
      h('td', {}, r.label),
      h('td', { class: 'nowrap' }, r.now),
      h('td', { class: `nowrap ${r.tone || ''}` }, r.effect),
      h('td', { class: 'small muted' }, r.tip))))));
  openModal(c, 'score-title', spec.title,
    h('p', {}, spec.intro),
    detailed ? table : null,
    h('div', { class: 'card inset' },
      h('div', { class: 'tiny muted' }, spec.lowerBetter ? 'Lowest it can be' : 'Most it can reach'),
      h('div', { class: 'score-value' }, spec.lowerBetter ? '0' : String(spec.max)),
      h('div', { class: 'tiny muted' }, spec.maxNote)),
    spec.tips ? h('ul', { class: 'small' }, spec.tips.map((t) => h('li', {}, t))) : null,
    h('div', { class: 'stack' }, h('div', { class: 'small muted' }, 'Your last 90 days'), trend),
    h('p', { class: 'tiny muted' }, `${spec.note} A rough guide from rules of thumb, not a medical measure.`),
    LEARN[kind] ? h('p', { class: 'small' }, 'Learn more: ', h('a', { href: LEARN[kind][0], target: '_blank', rel: 'noopener noreferrer' }, `${LEARN[kind][1]} (Mayo Clinic)`)) : h('p', { class: 'tiny muted' }, 'This score is Voyageur’s own calculation.'));
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  scoreHistoryFor(c, today).then(({ days, marks }) => {
    const pts = days.filter((d) => d[spec.key] != null).map((d) => [d.date, d[spec.key]]);
    c.fill(trend, pts.length > 1
      ? h('div', { class: 'stack' }, c.lineChart(pts, { height: 120, y: spec.y, x: 'Day', fmt: (v) => (kind === 'strain' ? v.toFixed(1) : String(Math.round(v))), marks: ['recovery', 'sleep', 'energy'].includes(kind) ? marks : null }),
        ['recovery', 'sleep', 'energy'].includes(kind) && marks && Object.keys(marks).length ? h('p', { class: 'tiny muted' }, h('span', { class: 'mark-key' }, 'Days after an evening with a logged habit. Hover one to see which.')) : null)
      : h('p', { class: 'muted small' }, 'Not enough history yet. The chart fills in as readings build up.'));
  }).catch(() => c.fill(trend, h('p', { class: 'muted small' }, 'Could not load the history.')));
}
