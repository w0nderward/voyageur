import { syncHealthCard } from './analysis.js';
import { skeleton } from './skeleton.js';
// History of one daily value: every day, what each source reported and which one the app used.
const SHORT = { steps: 'Steps', sleep_s: 'Sleep', resting_hr: 'Resting HR', hrv_sdnn: 'HRV (Apple)', hrv_rmssd: 'HRV (Garmin)', weight_kg: 'Weight', vo2max: 'VO₂ max', stress: 'Stress' };
const RANGES = [[30, '30 days'], [90, '3 months'], [365, 'A year'], [3650, 'All']];
const SOURCE = { garmin: 'Garmin', apple: 'Apple' };

export async function viewHistory(c) {
  const { h, nav } = c;
  const params = new URLSearchParams(location.search);
  const metric = SHORT[params.get('metric')] ? params.get('metric') : 'steps';
  const days = RANGES.some(([n]) => String(n) === params.get('days')) ? Number(params.get('days')) : 90;
  const link = (m, d) => `/history?metric=${m}&days=${d}`;
  const body = h('div', { class: 'stack page-stack cards' }, skeleton(h, 'page'));
  c.shell(h('div', {}, h('div', { class: 'page-title' }, h('p', { class: 'eyebrow' }, 'Day by day'), h('h1', {}, `${SHORT[metric]} history`)),
    h('nav', { class: 'subtabs', 'aria-label': 'Choose a value' }, Object.entries(SHORT).map(([k, label]) => h('a', { href: link(k, days), onclick: nav, 'aria-current': k === metric ? 'page' : null }, label))),
    h('nav', { class: 'subtabs', 'aria-label': 'Choose a range' }, RANGES.map(([n, label]) => h('a', { href: link(metric, n), onclick: nav, 'aria-current': n === days ? 'page' : null }, label))),
    c.sides(body)));
  let d;
  try { d = await c.api(`/api/history?metric=${metric}&days=${days}`); } catch (e) { return c.showError(body, e); }
  if (!d.days.length) return c.fill(body, h('div', { class: 'card empty' }, h('p', { class: 'muted' }, `No ${SHORT[metric].toLowerCase()} recorded in this time. Sync to bring it in.`)));

  const meta = c.metric[metric];
  const series = [...d.days].reverse().map((x) => [x.date, x.value]);
  const twoSources = d.days.some((x) => Object.keys(x.sources).length > 1);
  const odd = d.days.filter((x) => x.differs).length;
  c.fill(body,
    h('div', { class: 'card' }, c.lineChart(series, { height: 120, range: false, ...c.axisOf(metric) })),
    odd ? h('p', { class: 'card small' }, `⚠️ On ${odd} ${odd === 1 ? 'day' : 'days'} the sources are more than 20% apart (marked below). Check one against the Health app or your watch. A big gap usually means a phone and a watch were both counted.`) : null,
    h('div', { class: 'card' }, h('table', { class: 'list' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Day'), h('th', { class: 'r' }, 'Used'), twoSources ? h('th', { class: 'r' }, 'Each source') : h('th', { class: 'r hide-sm' }, 'Source'))),
      h('tbody', {}, d.days.map((x) => h('tr', {},
        h('td', {}, c.fmtDate(x.date), x.differs ? ' ⚠️' : ''),
        h('td', { class: 'r' }, meta.fmt(x.value)),
        h('td', { class: 'r small muted' }, Object.entries(x.sources).map(([s, v]) => `${SOURCE[s] || s} ${meta.fmt(v)}`).join(' · '))))))),
    h('p', { class: 'muted small' }, 'The app counts one value per day: the source you ranked first under Source priority. It never adds two sources together.'),
    syncHealthCard(c));
}
