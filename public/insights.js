// Readiness, "on this day", fitness and fatigue, weight goal and heart rate zones.
import { framed, tidy } from './axes.js';
const NS = 'http://www.w3.org/2000/svg';
const ZONES = ['Zone 1 · very easy', 'Zone 2 · easy', 'Zone 3 · moderate', 'Zone 4 · hard', 'Zone 5 · maximum'];

export function onThisDayCard(c, years) {
  if (!years?.length) return null;
  const { h, nav } = c;
  return h('div', { class: 'card stack' }, h('h2', {}, 'On this day'),
    years.map((y) => h('div', {}, h('strong', {}, String(y.year)), y.steps ? h('span', { class: 'muted small' }, ` · ${y.steps.toLocaleString('en-US')} steps`) : null,
      y.items.map((a) => h('div', { class: 'small' }, h('a', { href: `/activities/${a.id}`, onclick: nav }, a.name || c.sports[a.sport] || a.sport), a.distance_m ? ` · ${c.fmtDist(a.distance_m, 1)}` : '')))));
}

function lines(series, keys, label) {
  // `top` is the value the highest line reaches.
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', '0 0 600 130');
  el.setAttribute('preserveAspectRatio', 'none');
  el.setAttribute('class', 'trend');
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', label);
  const top = Math.max(1, ...series.flatMap((p) => keys.map((k) => p[k])));
  for (const k of keys) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', series.map((p, i) => `${i ? 'L' : 'M'}${((i / Math.max(1, series.length - 1)) * 600).toFixed(1)},${(124 - (p[k] / top) * 118).toFixed(1)}`).join(''));
    path.setAttribute('class', k);
    el.append(path);
  }
  return { el, top };
}

export function fitnessCard(c, series) {
  const { h } = c;
  const chart = () => {
    const { el, top } = lines(series, ['fatigue', 'fitness'], 'Fitness and fatigue over the last six months');
    const at = (i) => c.fmtDate(series[i].date);
    return framed(h, el, { y: 'Training load (score)', x: 'Date', yTicks: [tidy(Math.round(top)), tidy(Math.round(top / 2)), '0'], xTicks: [at(0), at(Math.floor((series.length - 1) / 2)), at(series.length - 1)] });
  };
  if (series.length < 14) return h('div', { class: 'card stack' }, h('h2', {}, 'Fitness and fatigue'), h('p', { class: 'muted' }, 'A few weeks of training are needed first.'));
  const now = series[series.length - 1];
  const form = Math.round(now.fitness - now.fatigue);
  return h('div', { class: 'card stack' }, h('h2', {}, 'Fitness and fatigue'),
    h('div', { class: 'row' }, h('span', { class: 'key fitness' }, `Fitness ${Math.round(now.fitness)}`), h('span', { class: 'key fatigue' }, `Fatigue ${Math.round(now.fatigue)}`), h('strong', {}, `Form ${form > 0 ? '+' : ''}${form}`)),
    chart(),
    h('p', { class: 'muted small' }, 'Fitness builds over about six weeks of training; fatigue follows the last week. Positive form means you are fresh. Based on time and, where known, heart rate.'));
}

export function weightCard(c, w) {
  const { h, nav } = c;
  const lb = c.mi();
  const show = (kg, d = 1) => `${(lb ? kg * 2.20462 : kg).toFixed(d)} ${lb ? 'lb' : 'kg'}`;
  const line = !w.goal ? h('span', {}, 'Set a goal weight in ', h('a', { href: '/profile', onclick: nav }, 'Profile'), '.')
    : w.reached ? 'You are at your goal.'
      : w.eta ? `At this rate you reach ${show(w.goal)} around ${c.fmtDate(w.eta)}.` : w.latest ? `${show(Math.abs(w.goal - w.latest))} from your goal of ${show(w.goal)}.` : `Your goal is ${show(w.goal)}.`;
  return h('div', { class: 'card stack' }, h('h2', {}, 'Weight'),
    w.series.length ? [h('div', { class: 'big-time' }, show(w.latest)), w.perWeek !== null ? h('div', { class: 'muted small' }, `${w.perWeek > 0 ? '+' : '−'}${show(Math.abs(w.perWeek), 2)} a week over the last 60 days`) : null,
      w.series.length > 1 ? c.lineChart(w.series.map(([d, v]) => [d, lb ? v * 2.20462 : v]), { y: `Weight (${lb ? 'lb' : 'kg'})` }) : null] : h('p', { class: 'muted' }, 'No weight readings yet.'),
    h('p', { class: 'small' }, line), h('p', { class: 'muted small' }, 'Only you can see your weight.'));
}

export function zoneRows(c, seconds) {
  const { h } = c;
  const total = seconds.reduce((a, b) => a + b, 0);
  return seconds.map((s, i) => h('div', { class: 'goal' }, h('div', { class: 'row small' }, h('span', { class: 'grow' }, ZONES[i]), h('span', {}, `${Math.round(s / 60)} min`)),
    h('div', { class: 'progress' }, h('div', { style: `width:${total ? ((s / total) * 100).toFixed(1) : 0}%` }))));
}

export function zonesCard(c, z, reload) {
  const { h } = c;
  const msg = h('div', { role: 'alert' });
  const input = h('input', { type: 'text', inputmode: 'numeric', required: true, 'aria-label': 'Maximum heart rate', value: z.max ? String(z.max.value) : '' });
  const form = h('form', { class: 'row', onsubmit: async (e) => { e.preventDefault(); try { await c.api('/api/settings', { method: 'PUT', body: { maxHr: Number(input.value) } }); reload(); } catch (x) { c.showError(msg, x); } } }, input, h('button', { type: 'submit' }, 'Save'));
  return h('div', { class: 'card stack' }, h('h2', {}, 'Heart rate zones, last 28 days'),
    z.max && z.seconds.some(Boolean) ? zoneRows(c, z.seconds) : h('p', { class: 'muted' }, 'Zones come from workouts imported as GPX, TCX or FIT files that recorded heart rate.'),
    h('details', {}, h('summary', { class: 'small' }, z.max ? `Maximum heart rate ${z.max.value} bpm${z.max.estimated ? ' (highest recorded)' : ''}` : 'Set your maximum heart rate'), form), msg);
}
