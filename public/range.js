// The Summary page for any stretch of days: a picker of ready-made periods, or your own dates.
import { sportFilter } from './home.js';
import { kindLabel } from './kinds.js';

const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shiftDays = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return isoOf(d); };

export const PERIODS = [['year', 'This year'], ['week', 'This week'], ['7d', 'Last 7 days'], ['month', 'This month'], ['lastmonth', 'Last month'],
  ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['12m', 'Last 12 months'], ['all', 'All time'], ['custom', 'Custom range…']];

// The first and last day of a period, from the date on the device.
export function periodDates(key, today, custom = {}) {
  const d = new Date(`${today}T12:00:00`);
  const first = (y, m) => isoOf(new Date(y, m, 1, 12));
  switch (key) {
    case 'week': return { from: shiftDays(today, -((d.getDay() + 6) % 7)), to: today };
    case '7d': return { from: shiftDays(today, -6), to: today };
    case 'month': return { from: first(d.getFullYear(), d.getMonth()), to: today };
    case 'lastmonth': return { from: first(d.getFullYear(), d.getMonth() - 1), to: shiftDays(first(d.getFullYear(), d.getMonth()), -1) };
    case '30d': return { from: shiftDays(today, -29), to: today };
    case '90d': return { from: shiftDays(today, -89), to: today };
    case '12m': return { from: shiftDays(today, -364), to: today };
    case 'all': return { from: '1990-01-01', to: today };
    case 'custom': return { from: custom.from || shiftDays(today, -29), to: custom.to || today };
    default: return null;
  }
}

// The dropdown, and two date boxes when "Custom range" is chosen. Changing it opens the Summary for that period.
export function periodPicker(c, key, custom) {
  const { h } = c;
  const today = isoOf(new Date());
  const from = h('input', { type: 'date', value: custom?.from || shiftDays(today, -29), max: today, 'aria-label': 'From' });
  const to = h('input', { type: 'date', value: custom?.to || today, max: today, 'aria-label': 'To' });
  const apply = () => { if (from.value && to.value) c.go(`/trends?period=custom&from=${from.value}&to=${to.value}`); };
  const open = (k) => c.go(k === 'year' ? '/trends' : `/trends?period=${k}`);
  const main = [['year', 'Year'], ['month', 'Month'], ['week', 'Week']];
  const box = h('div', { class: 'row', hidden: key !== 'custom' }, h('label', { class: 'small' }, 'From ', from), h('label', { class: 'small' }, 'To ', to), h('button', { class: 'primary', onclick: apply }, 'Show'));
  const pill = (k, label) => h('button', { type: 'button', 'aria-pressed': String(k === key), onclick: () => open(k) }, label);
  // The other ranges sit behind one more pill, so the row stays short.
  const other = PERIODS.filter(([k]) => !main.some(([m]) => m === k));
  const more = h('select', { 'aria-label': 'More time frames', class: `more-range${other.some(([k]) => k === key) ? ' on' : ''}`, onchange: (e) => { if (e.target.value === 'custom') box.hidden = false; else if (e.target.value) open(e.target.value); } },
    h('option', { value: '' }, other.find(([k]) => k === key)?.[1] || 'More'),
    other.filter(([k]) => k !== key).map(([k, l]) => h('option', { value: k }, l)));
  return h('div', { class: 'stack period-picker' }, h('div', { class: 'switch period-switch', role: 'group', 'aria-label': 'Time frame' }, main.map(([k, l]) => pill(k, l)), more), box);
}

export async function viewPeriod(c, body, key, custom) {
  const { h, nav } = c;
  const today = isoOf(new Date());
  const { from, to } = periodDates(key, today, custom);
  let m;
  try { m = await c.api(`/api/range?from=${from}&to=${to}&today=${today}`); } catch (e) { return c.showError(body, e); }
  const label = (PERIODS.find(([k]) => k === key) || [])[1] || 'Custom range';
  const span = `${c.fmtDate(m.from)} to ${c.fmtDate(m.to)}`;
  if (!m.hasData) return c.fill(body, h('div', { class: 'card empty' }, h('p', { class: 'muted' }, `No workouts from ${span}.`)));

  const t = m.totals;
  const p = m.prev;
  const pct = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);
  const against = key === 'all' || !p ? null : `the ${m.days} days before`;
  const delta = (a, b) => { const x = pct(a, b); return x === null || !against ? '' : `${x > 0 ? '▲' : x < 0 ? '▼' : '='} ${Math.abs(x)}% vs ${against}`; };
  const tile = (name, value, d) => h('div', { class: 'card tile' }, h('div', { class: 'label' }, name), h('div', { class: 'value' }, value), d ? h('div', { class: 'small muted' }, d) : null);
  const grid = h('div', {});
  const by = Object.fromEntries(m.sports.map((x) => [x.sport, x]));
  const filter = sportFilter(c, by, c.sports, () => paintTiles());
  const tiles = h('div', { class: 'stack' }, filter.select ? h('div', { class: 'row' }, filter.select) : null, grid);
  const paintTiles = () => {
    const one = filter.key();
    const x = one ? filter.get(one) : t;
    grid.replaceChildren(h('div', { class: 'grid tiles' },
      tile('Sessions', String(x.sessions), one || !p ? null : delta(t.sessions, p.sessions)),
      tile('Distance', c.fmtDist(x.distance_m, 1), one || !p ? null : delta(t.distance_m, p.distance_m)),
      tile('Time', c.fmtDuration(x.duration_s), one || !p ? null : delta(t.duration_s, p.duration_s)),
      x.elevation_m > 0 ? tile('Climbing', c.fmtElev(x.elevation_m), one || !p ? null : delta(t.elevation_m, p.elevation_m)) : null,
      one ? null : tile('Active days', `${t.active_days} of ${m.days}`, m.streak > 1 ? `Longest streak ${m.streak} days` : null)));
  };
  paintTiles();

  const unit = c.mi() ? 1609.344 : 1000;
  const u = c.mi() ? 'mi' : 'km';
  const word = { day: 'Day', week: 'Week', month: 'Month' }[m.unit];
  const name = (b) => (m.unit === 'month' ? new Date(`${b.start}T12:00:00`).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }) : c.fmtDate(b.start));
  const every = Math.max(1, Math.ceil(m.buckets.length / 8));
  const chart = h('div', { class: 'card stack' }, h('h2', {}, `${word} by ${word.toLowerCase()}`),
    c.barChart(m.buckets.map((b) => b.distance_m / unit), { labels: m.buckets.map((b, i) => (i % every === 0 ? name(b).replace(/,? \d{4}$/, '') : '')), height: 130, x: `${word} starting`, y: `Distance (${u})`,
      describe: (i) => `${m.unit === 'day' ? '' : 'Week of '}${name(m.buckets[i])}: ${m.buckets[i].sessions} ${m.buckets[i].sessions === 1 ? 'session' : 'sessions'}, ${c.fmtDist(m.buckets[i].distance_m, 1)}` }));

  // A table by week for a day-by-day chart, otherwise the bars themselves.
  let rows = m.buckets;
  let rowWord = word;
  if (m.unit === 'day' && m.days > 7) {
    const weeks = new Map();
    for (const b of m.buckets) {
      const d = new Date(`${b.start}T12:00:00`);
      const k = shiftDays(b.start, -((d.getDay() + 6) % 7));
      const w = weeks.get(k) || { start: k, sessions: 0, distance_m: 0, duration_s: 0 };
      w.sessions += b.sessions; w.distance_m += b.distance_m; w.duration_s += b.duration_s;
      weeks.set(k, w);
    }
    rows = [...weeks.values()]; rowWord = 'Week';
  }
  const table = m.days > 7 && (m.unit !== 'day' || rows.length > 1) ? h('div', { class: 'card stack' }, h('h2', {}, `${rowWord}s`),
    h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, `${rowWord} of`), h('th', { class: 'r' }, 'Sessions'), h('th', { class: 'r' }, 'Distance'), h('th', { class: 'r hide-sm' }, 'Time'))),
      h('tbody', {}, [...rows].reverse().slice(0, 60).map((w) => h('tr', {}, h('td', {}, name(w)), h('td', { class: 'r' }, String(w.sessions)), h('td', { class: 'r' }, w.distance_m ? c.fmtDist(w.distance_m, 1) : '–'), h('td', { class: 'r hide-sm' }, w.duration_s ? c.fmtDuration(w.duration_s) : '–')))))) : null;

  const sportRow = (s) => [h('tr', {}, h('td', {}, c.sports?.[s.sport] || s.sport), h('td', { class: 'r' }, `${s.sessions} ${s.sessions === 1 ? 'session' : 'sessions'}`), h('td', { class: 'r' }, s.distance_m ? c.fmtDist(s.distance_m, 1) : '–'), h('td', { class: 'r hide-sm' }, c.fmtDuration(s.duration_s))),
    ...Object.entries(Object.keys(s.kinds || {}).length > 1 ? s.kinds : {}).map(([k, x]) => h('tr', { class: 'sub' }, h('td', { class: 'muted small' }, `  ${kindLabel(s.sport, k) || k}`), h('td', { class: 'r muted small' }, String(x.sessions)), h('td', { class: 'r muted small' }, x.distance_m ? c.fmtDist(x.distance_m, 1) : '–'), h('td', { class: 'r muted small hide-sm' }, c.fmtDuration(x.duration_s))))];
  const sports = h('div', { class: 'card stack' }, h('h2', {}, 'Sports'), h('table', { class: 'list' }, h('tbody', {}, m.sports.flatMap(sportRow))));

  const hl = (name2, a, value) => (a ? h('a', { class: 'card tile link', href: `/activities/${a.id}`, onclick: nav }, h('div', { class: 'label' }, name2), h('div', { class: 'value' }, value), h('div', { class: 'small muted' }, `${a.name || c.sports[a.sport] || a.sport} · ${c.fmtDate(a.date)}`)) : null);
  const big = [hl('Longest session', m.highlights.longest, m.highlights.longest && c.fmtDuration(m.highlights.longest.duration_s)),
    hl('Farthest', m.highlights.farthest, m.highlights.farthest && c.fmtDist(m.highlights.farthest.distance_m, 1)),
    hl('Most climbing', m.highlights.climb, m.highlights.climb && c.fmtElev(m.highlights.climb.elevation_m))].filter(Boolean);

  c.fill(body, h('p', { class: 'small muted' }, `${label}: ${span}${m.trimmed ? ' (your first activity is later than the start you chose)' : ''}`), tiles, chart, table, sports, big.length ? h('div', { class: 'grid tiles' }, big) : null);
}
