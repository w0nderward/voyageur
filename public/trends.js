// Trends: the same page for a year, a month or a week. One big number and one chart, a strip to switch what
// the chart shows, where it came from, then the details folded away.
import { periodDates, isoOf } from './range.js';
import { recapCard } from './analysis.js';

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export async function viewTrends(c, body, key) {
  const { h, api, fill, nav } = c;
  const today = isoOf(new Date());
  const { from, to } = periodDates(key, today);
  const year = Number(today.slice(0, 4));
  let m;
  try { m = await api(`/api/range?from=${from}&to=${to}&today=${today}&unit=${key === 'year' ? 'month' : 'day'}`); } catch (e) { return c.showError(body, e); }
  const when = { year: `so far in ${year}`, month: 'this month', week: 'this week' }[key];
  const t = m.totals;
  const prev = m.prev;
  const unit = c.mi() ? 1609.344 : 1000;
  const MET = {
    distance_m: ['Distance', (v) => c.fmtDist(v, key === 'year' ? 0 : 1), (v) => v / unit, `Distance (${c.mi() ? 'mi' : 'km'})`],
    sessions: ['Sessions', (v) => v.toLocaleString(), (v) => v, 'Sessions'],
    duration_s: ['Time', (v) => (key === 'year' ? `${Math.round(v / 3600).toLocaleString()} h` : c.fmtDuration(v)), (v) => v / 3600, 'Hours'],
  };
  let metric = 'distance_m';
  try { const saved = localStorage.getItem('vy-trend'); if (MET[saved]) metric = saved; } catch { /* no storage */ }

  // One bar per month for a year (all twelve), one per day for a month or a week.
  const dayOf = (b) => new Date(`${b.start}T12:00:00`);
  const buckets = key === 'year'
    ? MONTHS.map((_, i) => m.buckets.find((b) => Number(b.start.slice(5, 7)) === i + 1) || { start: `${year}-${String(i + 1).padStart(2, '0')}-01`, sessions: 0, distance_m: 0, duration_s: 0 })
    : m.buckets;
  const label = (b, i) => (key === 'year' ? MONTHS[i] : key === 'week' ? dayOf(b).toLocaleDateString(undefined, { weekday: 'narrow' }) : (i % 5 === 0 || i === buckets.length - 1 ? String(dayOf(b).getDate()) : ''));
  const describe = (b, f) => (key === 'year' ? dayOf(b).toLocaleDateString(undefined, { month: 'long' }) : c.fmtDate(b.start)) + `: ${f(b[metric])}`;
  const against = prev ? `the ${m.days} days before` : null;
  const delta = (a, b, f) => (b > 0 && against ? `${a >= b ? '+' : '−'}${f(Math.abs(a - b))} vs ${against}` : null);

  const heroBox = h('div', { class: 'card stack trends-hero' });
  const drawHero = () => {
    const [name, fmt, scale, yTitle] = MET[metric];
    fill(heroBox,
      h('div', { class: 'tiny muted' }, `${name} ${when}`),
      h('div', { class: 'trends-big' }, fmt(t[metric])),
      prev ? h('div', { class: 'small muted' }, delta(t[metric], prev[metric], fmt)) : null,
      c.barChart(buckets.map((b) => scale(b[metric])), { labels: buckets.map(label), y: yTitle, x: key === 'year' ? 'Month' : 'Day', describe: (i) => describe(buckets[i], fmt) }),
      h('div', { class: 'trends-stats', role: 'group', 'aria-label': 'Show on the chart' },
        Object.entries(MET).map(([k, [lab, f]]) => h('button', { type: 'button', class: 'trend-stat', 'aria-pressed': String(k === metric), onclick: () => { metric = k; try { localStorage.setItem('vy-trend', k); } catch { /* no storage */ } drawHero(); heroBox.querySelector('[aria-pressed="true"]')?.focus(); } },
          h('span', { class: 'tiny muted' }, lab), h('strong', {}, f(t[k])))),
        h('div', { class: 'trend-stat plain' }, h('span', { class: 'tiny muted' }, 'Active days'), h('strong', {}, `${t.active_days} of ${m.days}`))));
  };
  drawHero();

  // Where it came from: the top sports as one bar.
  const shareBy = t.distance_m > 0 ? 'distance_m' : 'duration_s';
  const ranked = [...m.sports].filter((s) => s[shareBy] > 0).sort((a, b) => b[shareBy] - a[shareBy]);
  const rest = ranked.slice(3).reduce((n, s) => n + s[shareBy], 0);
  const total = ranked.reduce((n, s) => n + s[shareBy], 0) || 1;
  const parts = [...ranked.slice(0, 3).map((s) => [c.sports[s.sport] || s.sport, s[shareBy]]), ...(rest ? [['Other', rest]] : [])];
  const pct = (v) => Math.round((v / total) * 100);
  const share = parts.length ? h('div', { class: 'card stack' },
    h('div', { class: 'tiny muted' }, `Where it came from, by ${shareBy === 'distance_m' ? 'distance' : 'time'}`),
    h('div', { class: 'share-bar', role: 'img', 'aria-label': parts.map(([k, v]) => `${k} ${pct(v)} percent`).join(', ') },
      parts.map(([, v], i) => h('i', { class: `sh-${i}`, style: `width:${((v / total) * 100).toFixed(1)}%` }))),
    h('div', { class: 'share-key small' }, parts.map(([k, v], i) => h('span', {}, h('i', { class: `dot sh-${i}`, 'aria-hidden': 'true' }), `${k} ${pct(v)}%`)))) : null;

  const fold = (title, ...kids) => h('details', { class: 'card fold' }, h('summary', {}, title), h('div', { class: 'stack fold-body' }, ...kids));
  const tile = (name, value, sub) => h('div', { class: 'card tile' }, h('div', { class: 'label' }, name), h('div', { class: 'value' }, value), sub ? h('div', { class: 'small muted' }, sub) : null);
  const stats = h('div', { class: 'grid tiles' },
    tile('Sessions', String(t.sessions), prev ? delta(t.sessions, prev.sessions, String) : null),
    tile('Distance', c.fmtDist(t.distance_m, 1), prev ? delta(t.distance_m, prev.distance_m, (v) => c.fmtDist(v, 1)) : null),
    tile('Time', c.fmtDuration(t.duration_s), prev ? delta(t.duration_s, prev.duration_s, c.fmtDuration) : null),
    t.elevation_m > 0 ? tile('Climbing', c.fmtElev(t.elevation_m), prev ? delta(t.elevation_m, prev.elevation_m, c.fmtElev) : null) : null,
    tile('Active days', `${t.active_days} of ${m.days}`, m.streak > 1 ? `Longest streak ${m.streak} days` : null));

  const hl = (name, a, value) => (a ? h('a', { class: 'card tile link', href: `/activities/${a.id}`, onclick: nav }, h('div', { class: 'label' }, name), h('div', { class: 'value' }, value), h('div', { class: 'small muted' }, `${a.name || c.sports[a.sport] || 'Activity'} · ${c.fmtDate(a.local_date)}`)) : null);
  const big = [hl('Longest session', m.highlights.longest, m.highlights.longest && c.fmtDuration(m.highlights.longest.duration_s)),
    hl('Farthest', m.highlights.farthest, m.highlights.farthest && c.fmtDist(m.highlights.farthest.distance_m, 1)),
    hl('Most climbing', m.highlights.climb, m.highlights.climb && c.fmtElev(m.highlights.climb.elevation_m))].filter(Boolean);

  // Body figures are averages over the same time frame as everything else. They load when the fold is opened.
  const bodyBox = h('div');
  const bodyFold = fold('Body averages', bodyBox);
  let bodyLoaded = false;
  bodyFold.addEventListener('toggle', async () => {
    if (!bodyFold.open || bodyLoaded) return;
    bodyLoaded = true;
    try {
      const d = await api(`/api/dashboard?year=${year}&today=${today}&part=core`);
      const tiles = Object.keys(d.body).length ? c.bodyTiles(d, { from, to, days: m.days }) : null;
      fill(bodyBox, tiles?.children.length ? tiles : h('p', { class: 'muted' }, `No body readings ${when}.`));
    } catch (e) { bodyLoaded = false; c.showError(bodyBox, e); }
  });

  const sportMap = Object.fromEntries(m.sports.map((s) => [s.sport, s]));
  fill(body,
    heroBox,
    share,
    fold('All stats', stats, key === 'year' ? recapCard(c) : null),
    fold('Sports', c.sportsCard(sportMap)),
    big.length ? fold('Highlights', h('div', { class: 'grid tiles' }, big), h('a', { class: 'small', href: '/records', onclick: nav }, 'All-time records →')) : null,
    bodyFold);
}
