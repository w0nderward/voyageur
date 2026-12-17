import { syncHealthCard } from './analysis.js';
import { skeleton } from './skeleton.js';
// History of one daily value: every day, what each source reported and which one the app used.
const SHORT = { steps: 'Steps', sleep_s: 'Sleep', resting_hr: 'Resting HR', hrv_sdnn: 'HRV (Apple)', hrv_rmssd: 'HRV (Garmin)', weight_kg: 'Weight', vo2max: 'VO₂ max', stress: 'Stress' };
const RANGES = [[7, '7 days'], [30, '30 days'], [90, '3 months'], [365, 'A year'], [3650, 'All']];
const SOURCE = { garmin: 'Garmin', apple: 'Apple', strava: 'Strava', google_health: 'Google Health', oura: 'Oura', polar: 'Polar', whoop: 'WHOOP', withings: 'Withings' };

export async function viewHistory(c) {
  const { h, nav } = c;
  const params = new URLSearchParams(location.search);
  const metric = SHORT[params.get('metric')] ? params.get('metric') : 'steps';
  const days = RANGES.some(([n]) => String(n) === params.get('days')) ? Number(params.get('days')) : 90;
  const link = (m, d) => `/history?metric=${m}&days=${d}`;
  const body = h('div', { class: 'stack page-stack history' }, skeleton(h, 'page'));
  c.shell(h('div', {}, h('div', { class: 'page-title' }, h('p', { class: 'eyebrow' }, 'Day by day'), h('h1', {}, `${SHORT[metric]} history`)),
    h('div', { class: 'hist-controls' },
      h('nav', { class: 'subtabs', 'aria-label': 'Choose a value' }, Object.entries(SHORT).map(([k, label]) => h('a', { href: link(k, days), onclick: nav, 'aria-current': k === metric ? 'page' : null }, label))),
      h('nav', { class: 'subtabs', 'aria-label': 'Choose a range' }, RANGES.map(([n, label]) => h('a', { href: link(metric, n), onclick: nav, 'aria-current': n === days ? 'page' : null }, label)))),
    c.sides(body)));
  let d;
  try { d = await c.api(`/api/history?metric=${metric}&days=${days}`); } catch (e) { return c.showError(body, e); }
  if (!d.days.length) return c.fill(body, h('div', { class: 'card empty' }, h('p', { class: 'muted' }, `No ${SHORT[metric].toLowerCase()} recorded in this time. Sync to bring it in.`)));

  const meta = c.metric[metric];
  const series = [...d.days].reverse().map((x) => [x.date, x.value]);
  const twoSources = d.days.some((x) => Object.keys(x.sources).length > 1);
  const odd = d.days.filter((x) => x.differs).length;
  const values = d.days.map((x) => x.value);
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  const at = (v) => d.days.find((x) => x.value === v)?.date;
  const RANGE_LABEL = Object.fromEntries(RANGES.map(([n, label]) => [n, label.toLowerCase()]));
  const tile = (label, value, sub) => h('div', { class: 'score-tile' }, h('div', { class: 'tiny muted' }, label), h('div', { class: 'score-value' }, value), h('div', { class: 'tiny muted' }, sub));
  const stats = h('div', { class: 'score-tiles hist-stats' },
    tile('Latest', meta.fmt(d.days[0].value), c.fmtDate(d.days[0].date)),
    tile('Average', meta.fmt(avg), `${d.days.length} ${d.days.length === 1 ? 'day' : 'days'}, last ${RANGE_LABEL[days]}`),
    tile('Highest', meta.fmt(hi), c.fmtDate(at(hi))),
    tile('Lowest', meta.fmt(lo), c.fmtDate(at(lo))));

  const day = (date) => new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const badge = (src, v) => h('span', { class: `badge ${src}`, title: `${SOURCE[src] || src} reported ${meta.fmt(v)}` }, `${SOURCE[src] || src} ${meta.fmt(v)}`);
  const row = (x) => h('li', { class: `hist-row${x.differs ? ' odd' : ''}` },
    h('div', { class: 'hist-day' }, day(x.date), x.differs ? h('span', { role: 'img', 'aria-label': 'The sources are more than 20% apart', title: 'The sources are more than 20% apart' }, '⚠️') : null),
    h('div', { class: 'meter', role: 'presentation' }, h('i', { style: `width:${Math.round(hi === lo ? 100 : 8 + 92 * (x.value - lo) / (hi - lo))}%` })),
    h('div', { class: 'hist-num' }, meta.fmt(x.value)),
    twoSources ? h('div', { class: 'hist-src' }, Object.entries(x.sources).map(([src, v]) => badge(src, v))) : null);
  const month = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const list = h('details', { class: `card hist-list${twoSources ? '' : ' one'}` }, h('summary', {}, `Day by day · ${d.days.length} ${d.days.length === 1 ? 'day' : 'days'}`));
  let shown = 0;
  const STEP = 45;
  const more = h('button', { type: 'button', class: 'quiet', onclick: () => draw() }, 'Show more days');
  let lastMonth = '';
  let ul = null;
  const draw = () => {
    const next = d.days.slice(shown, shown + STEP);
    for (const x of next) {
      const m = x.date.slice(0, 7);
      if (m !== lastMonth) {
        const inMonth = d.days.filter((y) => y.date.startsWith(m)).map((y) => y.value);
        list.insertBefore(h('div', { class: 'hist-month' }, h('h3', {}, month(m)), h('span', { class: 'tiny muted' }, `Average ${meta.fmt(inMonth.reduce((a, b) => a + b, 0) / inMonth.length)}`)), more);
        ul = h('ul', { class: 'hist-rows' });
        list.insertBefore(ul, more);
        lastMonth = m;
      }
      ul.append(row(x));
    }
    shown += next.length;
    more.hidden = shown >= d.days.length;
  };
  list.append(more);
  draw();

  c.fill(body,
    stats,
    h('div', { class: 'card' }, h('div', { class: 'small muted' }, `${SHORT[metric]}, last ${RANGE_LABEL[days]}`), c.lineChart(series, { height: 170, range: false, ...c.axisOf(metric) })),
    odd ? h('p', { class: 'card small' }, `⚠️ On ${odd} ${odd === 1 ? 'day' : 'days'} the sources are more than 20% apart (marked ⚠️). Check one against the Health app or your watch. A big gap usually means a phone and a watch were both counted.`) : null,
    list,
    h('p', { class: 'muted small' }, 'The app counts one value per day: the source you ranked first under Source priority. It never adds two sources together.'),
    h('details', { class: 'card hist-more' }, h('summary', {}, 'Sync health'), syncHealthCard(c)));
}
