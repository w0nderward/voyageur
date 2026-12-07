// Month in review: one month at a glance, against the month before.
import { homeTabs } from './progress.js';
import { sportFilter } from './home.js';

const monthName = (ym) => new Date(`${ym}-01T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const shift = (ym, by) => { const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + by, 1)); return d.toISOString().slice(0, 7); };
const pad = (n) => String(n).padStart(2, '0');
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export async function viewMonth(c) {
  const { h, nav } = c;
  const now = localToday().slice(0, 7);
  const asked = new URLSearchParams(location.search).get('ym');
  const ym = /^\d{4}-\d{2}$/.test(asked || '') && asked <= now ? asked : now;
  const body = h('div', { class: 'stack page-stack cards' }, h('p', { class: 'muted' }, 'Loading…'));
  const step = (by, label) => {
    const target = shift(ym, by);
    return by > 0 && target > now ? h('span', { class: 'btn small disabled', 'aria-disabled': 'true' }, label)
      : h('a', { class: 'btn small', href: `/month?ym=${target}`, onclick: nav, 'aria-label': `${by < 0 ? 'Previous' : 'Next'} month, ${monthName(target)}` }, label);
  };
  c.shell(h('div', {}, h('div', { class: 'page-title' }, h('p', { class: 'eyebrow' }, 'Month in review'), h('h1', {}, monthName(ym))), homeTabs(c, '/month'),
    h('div', { class: 'row' }, step(-1, '← Previous'), step(1, 'Next →')), c.sides(body)));
  let m;
  try { m = await c.api(`/api/month?ym=${ym}&today=${localToday()}`); } catch (e) { return c.showError(body, e); }
  if (!m.hasData) return c.fill(body, h('div', { class: 'card empty' }, h('p', { class: 'muted' }, `No workouts in ${monthName(ym)}.`)));

  const t = m.totals;
  const p = m.prev;
  const pct = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);
  const delta = (a, b) => { const x = pct(a, b); return x === null ? '' : `${x > 0 ? '▲' : x < 0 ? '▼' : '='} ${Math.abs(x)}% vs ${p.sameSpan ? 'the same days of ' : ''}${monthName(p.month).split(' ')[0]}`; };
  const tile = (label, value, d) => h('div', { class: 'card tile' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), d ? h('div', { class: 'small muted' }, d) : null);
  // All activities first. The dropdown narrows the tiles to one activity type.
  const grid = h('div', {});
  const by = Object.fromEntries(m.sports.map((x) => [x.sport, x]));
  const filter = sportFilter(c, by, c.sports, () => paintTiles());
  const tiles = h('div', { class: 'stack' }, filter.select ? h('div', { class: 'row' }, filter.select) : null, grid);
  const paintTiles = () => {
    const one = filter.key();
    const x = one ? filter.get(one) : t;
    grid.replaceChildren(h('div', { class: 'grid tiles' },
      tile('Sessions', String(x.sessions), one ? null : delta(t.sessions, p.sessions)),
      tile('Distance', c.fmtDist(x.distance_m, 1), one ? null : delta(t.distance_m, p.distance_m)),
      tile('Time', c.fmtDuration(x.duration_s), one ? null : delta(t.duration_s, p.duration_s)),
      x.elevation_m > 0 ? tile('Climbing', c.fmtElev(x.elevation_m), one ? null : delta(t.elevation_m, p.elevation_m)) : null,
      one ? null : tile('Active days', `${t.active_days} of ${m.elapsed}`, m.streak > 1 ? `Longest streak ${m.streak} days` : null)));
  };
  paintTiles();

  const unit = c.mi() ? 1609.344 : 1000;
  const u = c.mi() ? 'mi' : 'km';
  const dayChart = h('div', { class: 'card stack' }, h('h2', {}, 'Day by day'),
    c.barChart(m.byDay.map((d) => d.distance_m / unit), { labels: m.byDay.map((_, i) => ((i + 1) % 5 === 1 || i === m.byDay.length - 1 ? String(i + 1) : '')), height: 130, x: `Day of ${monthName(ym).split(' ')[0]}`, y: `Distance (${u})`,
      describe: (i) => `${monthName(ym).split(' ')[0]} ${i + 1}: ${m.byDay[i].sessions} ${m.byDay[i].sessions === 1 ? 'session' : 'sessions'}, ${c.fmtDist(m.byDay[i].distance_m, 1)}` }));

  const weeks = h('div', { class: 'card stack' }, h('h2', {}, 'Weeks'),
    h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, 'Week of'), h('th', { class: 'r' }, 'Sessions'), h('th', { class: 'r' }, 'Distance'), h('th', { class: 'r hide-sm' }, 'Time'))),
      h('tbody', {}, m.weeks.map((w) => h('tr', {}, h('td', {}, c.fmtDate(w.start)), h('td', { class: 'r' }, String(w.sessions)), h('td', { class: 'r' }, w.distance_m ? c.fmtDist(w.distance_m, 1) : '–'), h('td', { class: 'r hide-sm' }, w.duration_s ? c.fmtDuration(w.duration_s) : '–'))))));

  const sports = h('div', { class: 'card stack' }, h('h2', {}, 'Sports'),
    h('table', { class: 'list' }, h('tbody', {}, m.sports.map((s) => h('tr', {}, h('td', {}, c.sports?.[s.sport] || s.sport), h('td', { class: 'r' }, `${s.sessions} ${s.sessions === 1 ? 'session' : 'sessions'}`), h('td', { class: 'r' }, s.distance_m ? c.fmtDist(s.distance_m, 1) : '–'), h('td', { class: 'r hide-sm' }, c.fmtDuration(s.duration_s)))))));

  const hl = (label, a, value) => (a ? h('a', { class: 'card tile link', href: `/activities/${a.id}`, onclick: nav }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), h('div', { class: 'small muted' }, `${a.name || a.sport} · ${c.fmtDate(a.date)}`)) : null);
  const big = [hl('Longest session', m.highlights.longest, m.highlights.longest && c.fmtDuration(m.highlights.longest.duration_s)),
    hl('Farthest', m.highlights.farthest, m.highlights.farthest && c.fmtDist(m.highlights.farthest.distance_m, 1)),
    hl('Most climbing', m.highlights.climb, m.highlights.climb && c.fmtElev(m.highlights.climb.elevation_m))].filter(Boolean);

  c.fill(body, tiles, dayChart, weeks, sports, big.length ? h('div', { class: 'grid tiles' }, big) : null);
}
