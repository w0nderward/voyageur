// Trends: the same page for a year, a month or a week. One big number and one chart, a strip to switch what
// the chart shows, where it came from, then the details folded away.
import { periodDates, isoOf } from './range.js';
import { recapCard } from './analysis.js';
import { openModal, tappable } from './scores.js';
import { plural, count } from './format.js';

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export async function viewTrends(c, body, key) {
  const { h, api, fill, nav } = c;
  const today = isoOf(new Date());
  body.classList.add('prog', 'trends-page');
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

  const heroBox = h('div', { class: 'card stack trends-hero dk dk-plum' });
  const drawHero = () => {
    const [name, fmt, scale, yTitle] = MET[metric];
    const diff = prev && prev[metric] > 0 ? t[metric] - prev[metric] : null;
    fill(heroBox,
      h('h2', {}, { year: `${name} in ${year}`, month: `${name} this month`, week: `${name} this week` }[key]),
      h('div', { class: 'trends-big' }, fmt(t[metric])),
      diff === null ? null : h('div', { class: 'small p-gain' }, `${fmt(Math.abs(diff))} ${diff >= 0 ? 'more' : 'less'} than ${against}`),
      c.barChart(buckets.map((b) => scale(b[metric])), { labels: buckets.map(label), y: yTitle, x: key === 'year' ? 'Month' : 'Day', highlightLast: true, describe: (i) => describe(buckets[i], fmt) }),
      h('div', { class: 'p-seg', role: 'group', 'aria-label': 'Show on the chart' },
        Object.entries(MET).map(([k, [lab]]) => h('button', { type: 'button', 'aria-pressed': String(k === metric), onclick: () => { metric = k; try { localStorage.setItem('vy-trend', k); } catch { /* no storage */ } drawHero(); heroBox.querySelector('[aria-pressed="true"]')?.focus(); } }, lab))));
  };
  drawHero();

  // Where it came from: the top sports as one bar.
  const shareBy = t.distance_m > 0 ? 'distance_m' : 'duration_s';
  const ranked = [...m.sports].filter((s) => s[shareBy] > 0).sort((a, b) => b[shareBy] - a[shareBy]);
  const rest = ranked.slice(3).reduce((n, s) => n + s[shareBy], 0);
  const total = ranked.reduce((n, s) => n + s[shareBy], 0) || 1;
  const parts = [...ranked.slice(0, 3).map((s) => [c.sports[s.sport] || s.sport, s[shareBy]]), ...(rest ? [['Other', rest]] : [])];
  const pct = (v) => Math.round((v / total) * 100);
  const share = parts.length ? tappable(h('div', { class: 'card stack' },
    h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Sports'), h('span', { class: 'small muted' }, `By ${shareBy === 'distance_m' ? 'distance' : 'time'}`)),
    h('div', { class: 'share-bar', role: 'img', 'aria-label': parts.map(([k, v]) => `${k} ${pct(v)} percent`).join(', ') },
      parts.map(([, v], i) => h('i', { class: `sh-${i}`, style: `width:${((v / total) * 100).toFixed(1)}%` }))),
    h('div', { class: 'share-key small' }, parts.map(([k, v], i) => h('span', {}, h('i', { class: `dot sh-${i}`, 'aria-hidden': 'true' }), `${k} ${pct(v)}%`)))), 'Sports', () => detail(shareBy === 'distance_m' ? 'Distance' : 'Time', shareBy), 'a breakdown by sport') : null;

  const fold = (title, ...kids) => h('details', { class: 'fold' }, h('summary', {}, title), h('div', { class: 'stack fold-body' }, ...kids));
  // Every stat opens a bigger view: how it compares, its best stretch, and what each sport added.
  const fmtOf = { sessions: String, distance_m: (v) => c.fmtDist(v, 1), duration_s: c.fmtDuration, elevation_m: c.fmtElev };
  const WHAT = {
    sessions: 'Every recorded workout counts once, even if both Garmin and Apple Health recorded it.',
    distance_m: 'Distance from every workout that records it. Indoor cardio and strength sessions usually have none.',
    duration_s: 'Moving and exercising time added up across your workouts.',
    elevation_m: 'Climbing recorded by your watch or phone across the period.',
    active_days: 'Days with at least one workout.',
  };
  const detail = (title, mk) => {
    const f = fmtOf[mk];
    const value = mk === 'active_days' ? `${t.active_days} of ${m.days}` : f(t[mk]);
    const best = mk === 'active_days' || mk === 'elevation_m' ? null : [...buckets].sort((x, y) => y[mk] - x[mk])[0];
    const facts = [
      prev && mk !== 'active_days' ? delta(t[mk], prev[mk], f) : null,
      best && best[mk] > 0 ? `Best ${key === 'year' ? 'month' : 'day'}: ${f(best[mk])} on ${key === 'year' ? dayOf(best).toLocaleDateString(undefined, { month: 'long' }) : c.fmtDate(best.start)}` : null,
      mk !== 'sessions' && mk !== 'active_days' && t.sessions ? `About ${f(t[mk] / t.sessions)} per session` : null,
      mk !== 'active_days' && t.active_days ? `About ${f(t[mk] / t.active_days)} on a day you trained` : null,
      mk === 'active_days' && m.streak > 1 ? `Longest streak: ${m.streak} days in a row` : null,
    ].filter(Boolean);
    const sports = mk === 'active_days' ? [] : [...m.sports].filter((x) => x[mk] > 0).sort((x, y) => y[mk] - x[mk]);
    openModal(c, 'trend-detail-title', title,
      h('div', { class: 'trends-big' }, value), h('div', { class: 'small muted' }, `${when[0].toUpperCase()}${when.slice(1)}`),
      facts.length ? h('ul', { class: 'small' }, facts.map((x) => h('li', {}, x))) : null,
      sports.length ? h('table', { class: 'list small' }, h('thead', {}, h('tr', {}, h('th', {}, 'Sport'), h('th', { class: 'r' }, title))),
        h('tbody', {}, sports.map((x) => h('tr', {}, h('td', {}, c.sports[x.sport] || x.sport), h('td', { class: 'r' }, f(x[mk])))))) : null,
      h('p', { class: 'small muted' }, WHAT[mk]),
      h('a', { class: 'small', href: '/activities', onclick: (e) => { document.querySelector('dialog[open]')?.close(); nav(e); } }, 'See your activities →'));
  };
  const tile = (name, value, sub, mk) => tappable(h('div', { class: 'card tile' }, h('div', { class: 'label' }, name), h('div', { class: 'value' }, value), sub ? h('div', { class: 'small muted' }, sub) : null), name, () => detail(name, mk), 'more detail');
  const stats = h('div', { class: 'grid tiles' },
    tile('Sessions', String(t.sessions), prev ? delta(t.sessions, prev.sessions, String) : null, 'sessions'),
    tile('Distance', c.fmtDist(t.distance_m, 1), prev ? delta(t.distance_m, prev.distance_m, (v) => c.fmtDist(v, 1)) : null, 'distance_m'),
    tile('Time', c.fmtDuration(t.duration_s), prev ? delta(t.duration_s, prev.duration_s, c.fmtDuration) : null, 'duration_s'),
    t.elevation_m > 0 ? tile('Climbing', c.fmtElev(t.elevation_m), prev ? delta(t.elevation_m, prev.elevation_m, c.fmtElev) : null, 'elevation_m') : null,
    tile('Active days', `${t.active_days} of ${m.days}`, m.streak > 1 ? `Longest streak ${m.streak} days` : null, 'active_days'));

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
      const tiles = Object.keys(d.body).length ? c.bodyTiles(d, { from, to, key }) : null;
      fill(bodyBox, tiles?.children.length ? tiles : h('p', { class: 'muted' }, `No body readings ${when}.`));
    } catch (e) { bodyLoaded = false; c.showError(bodyBox, e); }
  });

  // Against a year ago (and, for a week, your usual week). Quiet if there is nothing to compare.
  const ago = (iso) => { const d = new Date(`${iso}T12:00:00`); d.setFullYear(d.getFullYear() - 1); return isoOf(d); };
  const compareBox = h('div');
  const drawCompare = async () => {
    try {
      const [then, dash] = await Promise.all([
        api(`/api/range?from=${ago(from)}&to=${ago(to)}&today=${today}&unit=day`),
        key === 'week' ? api(`/api/dashboard?year=${year}&today=${today}&part=core`) : null,
      ]);
      const th = then.totals;
      const usualLine = (() => {
        const tr = dash?.onTrack; if (!tr) return null;
        const u = tr.usualWeek % 1 ? tr.usualWeek.toFixed(1) : String(tr.usualWeek);
        if (tr.usualWeek === 0) return 'After a few weeks of history, this compares each week with your usual one.';
        const n = Math.ceil(tr.usualWeek - tr.thisWeek);
        return `Your usual week is ${u} ${plural(tr.usualWeek, 'session')}. ${tr.thisWeek >= tr.usualWeek ? 'On track: you have matched your usual week.' : `${count(n, 'more session', 'more sessions')} to reach your usual week.`}`;
      })();
      if (!th.sessions && !usualLine) return;
      // Two bars each: this period on top, the same dates a year ago under it.
      const pair = (label, a, b, f) => {
        const top = Math.max(a, b) || 1;
        const line = (v, cls) => { const el = h('i', { class: cls, 'aria-hidden': 'true' }); el.style.width = `${((v / top) * 100).toFixed(1)}%`; return el; };
        return h('div', { class: 'p-compare' }, h('div', { class: 'row small' }, h('span', { class: 'grow' }, label), h('span', {}, h('strong', {}, f(a)), h('span', { class: 'muted' }, ` was ${f(b)}`))), line(a, 'now'), line(b, 'then'));
      };
      fill(compareBox, h('div', { class: 'card stack' }, h('h2', {}, key === 'year' ? 'Against last year' : 'Against a year ago'),
        usualLine ? h('p', { class: 'small' }, usualLine) : null,
        th.sessions ? [pair('Sessions', t.sessions, th.sessions, String), pair('Distance', t.distance_m, th.distance_m, (v) => c.fmtDist(v, 0)), pair('Time', t.duration_s, th.duration_s, c.fmtDuration)] : null,
        th.sessions ? h('div', { class: 'tiny muted' }, `The same dates a year ago, from ${c.fmtDate(ago(from))}.`) : null));
    } catch { /* optional */ }
  };
  drawCompare();

  const sportMap = Object.fromEntries(m.sports.map((s) => [s.sport, s]));
  fill(body,
    heroBox,
    compareBox,
    share,
    h('div', { class: 'card p-list p-folds' },
      fold('All stats', stats, key === 'year' ? recapCard(c) : null),
      fold('Every sport', c.sportsCard(sportMap)),
      big.length ? fold('Highlights', h('div', { class: 'grid tiles' }, big), h('a', { class: 'small', href: '/records', onclick: nav }, 'All-time records →')) : null,
      bodyFold,
      h('button', { type: 'button', class: 'p-row', onclick: () => detail('Active days', 'active_days') }, h('span', { class: 'grow' }, h('strong', {}, 'Active days'), h('span', { class: 'small muted' }, `${t.active_days} of ${m.days}`)), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›'))));
}
