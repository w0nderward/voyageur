// The Home grid: a headline, then tiles on a pastel wash. Each tile reads data the dashboard already has.
import { sketchPath } from './activity-list.js';
import { minSec } from './format.js';
import { scoreGauges, homeExtras, weatherLine, openModal } from './scores.js';

const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const SVGNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const k of kids) if (k) el.append(k);
  return el;
};

export const HEAD = {
  good: ['Ready for a hard day', 'a hard day suits you'],
  fair: ['Keep it moderate today', 'a moderate day suits you'],
  low: ['Take it easy today', 'rest is the plan today'],
};

/** The headline and the guidance under it, from today's recovery. Null when there is no score yet. */
export function headline(rec, coach) {
  if (rec?.score == null || !HEAD[rec.level]) return null;
  return { lead: HEAD[rec.level][0], guide: coach?.text || `Recovery is ${rec.score} of 100, ${HEAD[rec.level][1]}.` };
}

/** No recovery score yet: greet by the time of day and say what is missing. */
export function fallbackHead(now = new Date()) {
  const hr = now.getHours();
  return { lead: hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening', guide: 'Readiness shows up once your watch has a few nights of sleep and heart rate data.' };
}

export function headlineBlock(c, d) {
  const { h } = c;
  const x = headline(d.scores?.recovery, d.scores?.coach) || fallbackHead();
  return h('div', { class: 'bento-head' }, h('h2', { class: 'bento-title' }, x.lead), h('p', { class: 'muted' }, x.guide), weatherLine(c),
    h('div', { class: 'bento-cta' }, h('a', { class: 'btn primary', href: '/plan', onclick: c.nav }, 'Open today\'s plan'), h('a', { class: 'btn', href: '/journal', onclick: c.nav }, 'Log today')));
}

const pill = (h, label, value) => h('span', { class: 'b-pill' }, h('span', { class: 'b-pill-k' }, label), value == null ? null : h('strong', {}, value));

/** The last 14 days of recovery as small bars, today in lime. Fills in once the history loads, and removes itself when there is none. */
function strip14(c) {
  const { h } = c;
  const wrap = h('div', { class: 'b-strip' });
  c.api(`/api/scores/history?today=${localDate()}`).then((r) => {
    const days = (r.days || []).slice(-14);
    if (!days.some((v) => v.recovery != null)) { wrap.remove(); return; }
    wrap.append(h('div', { class: 'b-sub' }, 'Recovery, last 14 days'), h('div', { class: 'b-strip-bars', role: 'img', 'aria-label': 'Recovery, last 14 days' }, days.map((v, i) => h('i', { class: i === days.length - 1 ? 'now' : '', style: `height:${Math.max(6, v.recovery ?? 0)}%` }))));
  }).catch(() => wrap.remove());
  return wrap;
}

export function scoresTile(c, d) {
  const { h } = c;
  const sc = d.scores;
  if (!sc) return null;
  const rec = sc.recovery;
  const level = { good: 'Strong', fair: 'Normal', low: 'Low' }[rec?.level];
  return h('section', { class: 'card dk dk-plum b-ready' },
    h('div', { class: 'b-top' }, h('h3', {}, 'Scores'), rec?.score != null && level ? h('span', { class: 'b-badge' }, level) : null),
    scoreGauges(c, sc),
    rec?.score != null ? strip14(c) : h('p', { class: 'small muted' }, 'Sync a few nights of sleep and heart rate from your watch and your recovery will show here. ', h('a', { href: '/connections', onclick: c.nav }, 'Set up sync')),
    ...homeExtras(c, sc));
}

/** Two lines over the last `days` days: recovery (line) and strain (bars, 0 to 10). */
export function loadChart(days) {
  const W = 300; const H = 120; const n = days.length;
  const x = (i) => (n < 2 ? W / 2 : 8 + (i * (W - 16)) / (n - 1));
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'b-chart', role: 'img', 'aria-label': `Recovery and strain, last ${n} days` });
  const bw = Math.max(2, Math.min(14, (W - 16) / n - 3));
  days.forEach((v, i) => { if (v.strain != null) { const bh = (v.strain / 10) * (H - 20); s.append(svg('rect', { x: x(i) - bw / 2, y: H - bh - 4, width: bw, height: Math.max(1, bh), rx: Math.min(3, bw / 2), class: 'b-bar' })); } });
  const pts = days.map((v, i) => (v.recovery == null ? null : [x(i), H - 8 - (v.recovery / 100) * (H - 24)])).filter(Boolean);
  if (pts.length > 1) s.append(svg('path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(''), class: 'b-line' }));
  const last = pts.at(-1);
  if (last) s.append(svg('circle', { cx: last[0], cy: last[1], r: 4, class: 'b-line-dot' }));
  return s;
}

const mean = (list) => list.reduce((a, v) => a + v, 0) / list.length;

/**
 * The last seven finished days of strain against what each day's recovery supported. `at` places the
 * marker from 0 to 100, with the balanced zone from 35 to 65. Null with under four days to go on.
 */
export function balance(days) {
  const week = days.slice(-8, -1).filter((v) => v.low != null && v.strain != null);
  if (week.length < 4) return null;
  const strain = mean(week.map((v) => v.strain));
  const low = mean(week.map((v) => v.low));
  const high = mean(week.map((v) => v.high));
  const at = strain < low ? (strain / low) * 35 : strain <= high ? 35 + ((strain - low) / (high - low)) * 30 : 65 + ((strain - high) / Math.max(0.1, 10 - high)) * 35;
  const label = strain < low ? 'Room to do more' : strain <= high ? 'Well balanced' : 'Ease off a bit';
  return { label, at: Math.round(Math.min(97, Math.max(3, at))), strain, low, high };
}

/** Recovery and strain over a week or a month, behind the balance tile. */
function loadDialog(c, all, b) {
  const { h } = c;
  const chart = h('div', { class: 'b-chart-wrap' });
  const seg = h('div', { class: 'b-seg', role: 'group', 'aria-label': 'Range' });
  const show = (n, on) => { for (const o of seg.children) o.setAttribute('aria-pressed', String(o === on)); chart.replaceChildren(loadChart(all.slice(-n))); };
  const btn = (label, n) => { const el = h('button', { type: 'button', onclick: () => show(n, el) }, label); return el; };
  seg.append(btn('Week', 7), btn('Month', 30));
  show(7, seg.firstChild);
  openModal(c, 'load-title', 'Load vs recovery',
    b ? h('p', {}, `Your strain averaged ${b.strain.toFixed(1)} a day over the last week. Your recovery supported ${b.low.toFixed(1)} to ${b.high.toFixed(1)}.`) : h('p', { class: 'muted' }, 'A few more days of recovery data are needed before this can say how balanced you are.'),
    seg, chart, h('div', { class: 'b-legend small' }, h('span', { class: 'b-key b-key-line' }, 'Recovery'), h('span', { class: 'b-key b-key-bar' }, 'Strain')));
}

export function loadTile(c) {
  const { h } = c;
  const body = h('div', { class: 'bal-body' }, h('div', { class: 'b-skel', 'aria-label': 'Loading', role: 'status' }));
  let all = [];
  let now = null;
  const tile = h('button', { type: 'button', class: 'card b-load', 'aria-haspopup': 'dialog', onclick: () => { if (all.length) loadDialog(c, all, now); } },
    h('span', { class: 'b-top' }, h('strong', { class: 'bal-title' }, 'Training balance'), h('span', { class: 'small muted' }, 'Last 7 days')), body);
  c.api(`/api/scores/history?today=${localDate()}`).then((r) => {
    all = r.days || [];
    now = balance(all);
    if (!now) { body.replaceChildren(h('span', { class: 'small muted' }, 'Shows up after a few days of recovery data.')); return; }
    const dot = h('i', { class: 'bal-dot' });
    dot.style.left = `${now.at}%`;
    body.replaceChildren(h('strong', { class: 'bal-verdict' }, now.label),
      h('span', { class: 'bal-track', 'aria-hidden': 'true' }, h('i', { class: 'bal-zone' }), dot),
      h('span', { class: 'bal-ends small muted', 'aria-hidden': 'true' }, h('span', {}, 'Resting'), h('span', {}, 'Balanced'), h('span', {}, 'Overdoing')));
  }).catch(() => { body.replaceChildren(h('span', { class: 'small muted' }, 'Could not load.')); });
  return tile;
}

export function volumeTile(c, d) {
  const { h, fmtDist } = c;
  const days = d.onTrack?.days;
  if (!days?.length) return null;
  const total = days.reduce((a, b) => a + (b || 0), 0);
  const top = Math.max(1, ...days);
  const today = (new Date().getDay() + 6) % 7;
  const km = !c.mi();
  const num = km ? (total / 1000).toFixed(1) : (total / 1609.344).toFixed(1);
  const { thisWeek = 0, usualWeek = 0 } = d.onTrack;
  const pct = usualWeek ? Math.round((thisWeek / usualWeek) * 100) : null;
  return h('a', { class: 'card dk dk-moss b-volume', href: '/activities', onclick: c.nav, 'aria-label': `Weekly volume, ${fmtDist(total)}. Open activities` },
    h('div', { class: 'b-top' }, h('h3', {}, 'Weekly volume'), pct != null ? h('span', { class: 'b-badge' }, pct >= 80 ? 'On track' : 'Light week') : null),
    h('div', { class: 'b-numrow' }, h('strong', { class: 'b-fig' }, num), h('span', { class: 'b-unit' }, km ? 'km' : 'mi')),
    h('div', { class: 'b-sub' }, `${thisWeek} of ${usualWeek || '—'} usual sessions${pct != null ? ` · ${pct}%` : ''}`),
    h('div', { class: 'b-days', 'aria-hidden': 'true' }, days.map((v, i) => h('div', { class: `b-day${i === today ? ' now' : ''}` }, h('i', { style: `height:${Math.max(6, Math.round(((v || 0) / top) * 100))}%` }), h('span', {}, 'MTWTFSS'[i])))));
}

export function latestTile(c, side) {
  const { h, fmtDist, sports } = c;
  const a = side?.latest;
  if (!a) return null;
  const route = h('div', { class: 'b-route' });
  c.api(`/api/activities/sketches?ids=${a.id}`).then((r) => {
    const lines = r.sketches?.[a.id];
    const dd = lines && sketchPath(lines, 200, 110, 8);
    if (dd) route.replaceChildren(svg('svg', { viewBox: '0 0 200 110', 'aria-hidden': 'true' }, svg('path', { d: dd, class: 'b-route-path' }))); else route.remove();
  }).catch(() => route.remove());
  const pace = a.distance_m > 0 && a.duration_s > 0 && ['run', 'walk', 'hike'].includes(a.sport) ? `${minSec(a.duration_s / (c.mi() ? a.distance_m / 1609.344 : a.distance_m / 1000))}/${c.mi() ? 'mi' : 'km'}` : null;
  return h('a', { class: 'card b-latest dk dk-plum', href: `/activities/${a.id}`, onclick: c.nav },
    h('div', { class: 'b-top' }, h('h3', {}, a.sport === 'run' ? 'Latest run' : `Latest ${(sports[a.sport] || a.sport || 'workout').toLowerCase()}`), h('span', { class: 'b-badge' }, c.fmtDate(a.local_date))),
    route,
    h('div', { class: 'b-stat' }, h('strong', {}, a.distance_m ? fmtDist(a.distance_m, 2) : minSec(a.duration_s)), pace ? h('span', { class: 'muted' }, pace) : null));
}

export function fuelTile(c, nut) {
  const { h } = c;
  const day = nut?.days?.at(-1);
  const goal = nut?.goals?.calorieGoal;
  if (!nut?.hasFood || !day || day.intake_kcal == null) {
    return h('a', { class: 'card b-fuel b-empty pastel-1', href: '/nutrition', onclick: c.nav }, h('div', { class: 'b-top' }, h('h3', {}, 'Daily fueling')), h('p', { class: 'small muted' }, 'Log a meal to see calories and macros here.'));
  }
  const parts = [['Protein', day.protein_g || 0, 4], ['Carbs', day.carbs_g || 0, 4], ['Fat', day.fat_g || 0, 9]];
  const total = parts.reduce((n, [, g, k]) => n + g * k, 0);
  const share = (g, k) => { const el = h('i', {}); el.style.width = `${(g * k / total) * 100}%`; return el; };
  return h('a', { class: 'card b-fuel', href: '/nutrition', onclick: c.nav },
    h('div', { class: 'b-top' }, h('h3', {}, 'Fueling'), h('span', { class: 'small muted' }, 'Today')),
    h('div', { class: 'f-num' }, h('strong', {}, Math.round(day.intake_kcal).toLocaleString()), h('span', { class: 'muted' }, goal ? `of ${Math.round(goal).toLocaleString()} kcal` : 'kcal')),
    total > 0 ? h('div', { class: 'f-split', 'aria-hidden': 'true' }, parts.map(([, g, k], i) => { const el = share(g, k); el.className = `f${i}`; return el; })) : null,
    h('div', { class: 'f-keys' }, parts.map(([n, g], i) => h('div', {}, h('span', { class: `f-dot f${i}` }), h('span', { class: 'small muted' }, n), h('strong', {}, `${Math.round(g)} g`)))));
}

export function rhythmTile(c, side) {
  const { h } = c;
  const plan = side?.plan;
  const todayIso = localDate();
  const items = plan?.week?.filter((x) => x.type !== 'rest').slice(0, 4);
  if (!items?.length) return null;
  return h('section', { class: 'card b-rhythm' },
    h('div', { class: 'b-top' }, h('h3', {}, 'Today’s rhythm'), plan ? h('a', { class: 'small', href: '/plan', onclick: c.nav }, 'Plan') : null),
    h('ul', { class: 'b-timeline' }, items.map((x) => h('li', { class: x.date === todayIso ? 'now' : '' }, h('span', { class: 'b-when' }, new Date(`${x.date}T12:00`).toLocaleDateString(undefined, { weekday: 'short' })), h('span', {}, x.title)))));
}

/** Scores and the activity rings: one swipe apart on a phone, side by side on a wider screen. */
function swipePair(h, tiles) {
  const list = tiles.filter(Boolean);
  if (list.length < 2) return list[0] || null;
  const dots = h('div', { class: 'swipe-dots', 'aria-hidden': 'true' }, list.map((_, i) => h('i', { class: i ? '' : 'on' })));
  const track = h('div', { class: 'swipe' }, list);
  track.addEventListener('scroll', () => {
    const at = Math.round((track.scrollLeft / Math.max(1, track.scrollWidth - track.clientWidth)) * (list.length - 1));
    [...dots.children].forEach((d, i) => d.classList.toggle('on', i === at));
  }, { passive: true });
  return h('div', { class: 'swipe-wrap' }, track, dots);
}

const section = (h, title, cls, tiles, after = null) => h('section', { class: 'home-section' }, h('h2', { class: 'bento-sub' }, title), h('div', { class: `bento ${cls}` }, tiles.filter(Boolean)), after);

/**
 * Home, in the order you ask yourself things: how am I today, what have I trained, how am I tracking.
 * `detail` holds the score, ring, coach and monitor tiles built in home.js; `goals` fills the last section.
 */
export function homeSections(c, d, side, nut, { detail = {}, goals = null } = {}) {
  const { h } = c;
  return [
    section(h, 'Today', 'bento-today', [swipePair(h, [scoresTile(c, d), ...(detail.rings || [])]), detail.monitor ? h('div', { class: 'detail-monitor' }, detail.monitor) : null, ...(detail.smalls || [])]),
    section(h, 'Training and goals', 'bento-train', [latestTile(c, side), volumeTile(c, d), goals, loadTile(c), rhythmTile(c, side)]),
    section(h, 'Fueling', 'bento-habits', [fuelTile(c, nut)]),
  ];
}
