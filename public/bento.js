// The Home grid: a headline, then tiles on a pastel wash. Each tile reads data the dashboard already has.
import { dotNum } from './dots.js';
import { sketchPath } from './activity-list.js';
import { minSec } from './format.js';

const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const SVGNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const k of kids) if (k) el.append(k);
  return el;
};

export const HEAD = {
  good: ['Ready to go.', 'a hard day suits you'],
  fair: ['Recovery in progress.', 'a moderate day suits you'],
  low: ['Take it easy.', 'rest is the plan today'],
};

/** The two headline lines and the guidance under them, from today's recovery. Null when there is no score yet. */
export function headline(rec, coach) {
  if (rec?.score == null || !HEAD[rec.level]) return null;
  return { lead: HEAD[rec.level][0], italic: `Readiness is ${rec.score}%.`, guide: coach?.text || `Recovery ${rec.score} of 100, ${HEAD[rec.level][1]}.` };
}

/** No recovery score yet: greet by the time of day and say what is missing. */
export function fallbackHead(now = new Date()) {
  const hr = now.getHours();
  return { lead: hr < 12 ? 'Good morning.' : hr < 18 ? 'Good afternoon.' : 'Good evening.', italic: 'Readiness is on its way.', guide: 'Recovery shows up once your watch has a few nights of sleep and heart-rate data.' };
}

export function headlineBlock(c, d) {
  const { h } = c;
  const x = headline(d.scores?.recovery, d.scores?.coach) || fallbackHead();
  if (!x) return null;
  return h('div', { class: 'bento-head' }, h('h2', { class: 'bento-title' }, x.lead, h('em', {}, x.italic)), h('p', { class: 'muted' }, x.guide));
}

const pill = (h, label, value) => h('span', { class: 'b-pill' }, h('span', { class: 'b-pill-k' }, label), value == null ? null : h('strong', {}, value));

/** A half-circle dial, filled to pct (0 to 100). */
export function dial(pct, label) {
  const p = Math.max(0, Math.min(100, pct)) / 100;
  const r = 52; const cx = 60; const cy = 60;
  const pt = (t) => [cx - r * Math.cos(Math.PI * t), cy - r * Math.sin(Math.PI * t)];
  const [x1, y1] = pt(0); const [x2, y2] = pt(p || 0.001); const [x3, y3] = pt(1);
  const s = svg('svg', { viewBox: '0 0 120 70', class: 'b-dial', role: 'img', 'aria-label': label });
  s.append(svg('path', { d: `M${x1} ${y1}A${r} ${r} 0 0 1 ${x3} ${y3}`, class: 'b-dial-bg' }), svg('path', { d: `M${x1} ${y1}A${r} ${r} 0 ${p > 1 ? 1 : 0} 1 ${x2} ${y2}`, class: 'b-dial-fg' }), svg('circle', { cx: x2, cy: y2, r: 4.5, class: 'b-dial-dot' }));
  return s;
}

export function readinessTile(c, d) {
  const { h } = c;
  const sc = d.scores;
  const rec = sc?.recovery;
  if (rec?.score == null) {
    return h('section', { class: 'card dk dk-plum b-ready b-ready-empty' },
      h('div', { class: 'b-top' }, h('h3', {}, 'Readiness')),
      dotNum(h, '--', 'b-big'),
      h('p', { class: 'small muted' }, 'Sync a few nights of sleep and heart rate from your watch and your readiness will show here.'),
      h('a', { class: 'small', href: '/connections', onclick: c.nav }, 'Set up sync'));
  }
  const hrv = rec.parts?.find((p) => p.key === 'hrv')?.value;
  const level = { good: 'Strong', fair: 'Normal', low: 'Low' }[rec.level];
  return h('section', { class: 'card dk dk-plum b-ready' },
    h('div', { class: 'b-top' }, h('h3', {}, 'Readiness'), h('span', { class: 'b-badge' }, level)),
    dotNum(h, `${rec.score}%`, 'b-big'),
    h('div', { class: 'b-sub' }, 'of 100'),
    h('div', { class: 'b-dial-wrap' }, dial(rec.score, `Recovery ${rec.score} of 100`), h('div', { class: 'b-dial-cap' }, h('span', {}, level.toUpperCase()), h('strong', {}, String(sc.strain?.target?.high != null ? Math.round(sc.strain.target.high * 10) : rec.score)))),
    h('div', { class: 'b-pills' }, hrv != null ? pill(h, 'HRV', `${Math.round(hrv)} ms`) : null, sc.sleep?.score != null ? pill(h, 'Sleep', String(sc.sleep.score)) : null, sc.energy?.value != null ? pill(h, 'Energy', `${sc.energy.value}%`) : null));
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

export function loadTile(c) {
  const { h } = c;
  const chart = h('div', { class: 'b-chart-wrap' }, h('div', { class: 'b-skel', 'aria-label': 'Loading', role: 'status' }));
  let all = [];
  const show = (n) => { const part = all.slice(-n); const has = part.some((v) => v.recovery != null || (v.strain || 0) > 0); chart.replaceChildren(all.length && has ? loadChart(all.slice(-n)) : h('p', { class: 'small muted' }, 'No recovery or strain data for this period yet.')); };
  const seg = h('div', { class: 'b-seg', role: 'group', 'aria-label': 'Range' });
  const btn = (label, n) => { const b = h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => { for (const o of seg.children) o.setAttribute('aria-pressed', String(o === b)); show(n); } }, label); return b; };
  const wk = btn('Week', 7); const mo = btn('Month', 30);
  seg.append(wk, mo); wk.setAttribute('aria-pressed', 'true');
  c.api(`/api/scores/history?today=${localDate()}`).then((r) => { all = r.days || []; show(7); }).catch(() => { chart.replaceChildren(h('p', { class: 'small muted' }, 'Could not load.')); });
  return h('section', { class: 'card dk dk-teal b-load' },
    h('div', { class: 'b-top' }, h('h3', {}, 'Load vs recovery'), seg),
    chart,
    h('div', { class: 'b-legend small' }, h('span', { class: 'b-key b-key-line' }, 'Recovery'), h('span', { class: 'b-key b-key-bar' }, 'Strain')));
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
    h('div', { class: 'b-numrow' }, dotNum(h, num, 'b-big b-mid'), h('span', { class: 'b-unit' }, km ? 'km' : 'mi')),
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
  return h('a', { class: 'card b-latest', href: `/activities/${a.id}`, onclick: c.nav },
    h('div', { class: 'b-top' }, h('h3', {}, `Latest ${(sports[a.sport] || a.sport || 'workout').toLowerCase()}`), h('span', { class: 'b-badge' }, a.local_date)),
    route,
    h('div', { class: 'b-stat' }, h('strong', {}, a.distance_m ? fmtDist(a.distance_m, 2) : minSec(a.duration_s)), pace ? h('span', { class: 'muted' }, pace) : null));
}

export function fuelTile(c, nut) {
  const { h } = c;
  const day = nut?.days?.at(-1);
  const goal = nut?.goals?.calorieGoal;
  if (!nut?.hasFood || !day || day.intake_kcal == null) {
    return h('a', { class: 'card b-fuel b-empty', href: '/nutrition', onclick: c.nav }, h('div', { class: 'b-top' }, h('h3', {}, 'Daily fueling')), h('p', { class: 'small muted' }, 'Log a meal to see calories and macros here.'));
  }
  const pct = goal ? Math.min(1, day.intake_kcal / goal) : 0;
  const R = 34; const C = 2 * Math.PI * R;
  const ring = svg('svg', { viewBox: '0 0 90 90', class: 'b-ring', 'aria-hidden': 'true' }, svg('circle', { cx: 45, cy: 45, r: R, class: 'b-ring-bg' }), svg('circle', { cx: 45, cy: 45, r: R, class: 'b-ring-fg', 'stroke-dasharray': `${C * pct} ${C}`, transform: 'rotate(-90 45 45)' }));
  const macro = (k, v, g) => h('div', { class: 'b-macro' }, h('span', { class: 'tiny' }, `${k} ${Math.round(v || 0)} g`), h('div', { class: 'b-meter' }, h('i', { style: `width:${g ? Math.min(100, Math.round(((v || 0) / g) * 100)) : 40}%` })));
  return h('a', { class: 'card b-fuel', href: '/nutrition', onclick: c.nav },
    h('div', { class: 'b-top' }, h('h3', {}, 'Daily fueling')),
    h('div', { class: 'b-fuel-row' }, h('div', { class: 'b-ring-wrap' }, ring, h('strong', {}, Math.round(day.intake_kcal).toLocaleString()), h('span', { class: 'tiny' }, 'kcal')),
      h('div', { class: 'b-macros' }, macro('Protein', day.protein_g, nut.goals.proteinGoalG), macro('Carbs', day.carbs_g, nut.goals.carbsGoalG), macro('Fat', day.fat_g, nut.goals.fatGoalG))));
}

export function rhythmTile(c, d, side) {
  const { h } = c;
  const plan = side?.plan;
  const week = d.scores?.strain?.week || [];
  const todayIso = localDate();
  const items = plan?.week?.filter((x) => x.type !== 'rest').slice(0, 4);
  return h('section', { class: 'card b-rhythm' },
    h('div', { class: 'b-top' }, h('h3', {}, 'Today’s rhythm'), plan ? h('a', { class: 'small', href: '/plan', onclick: c.nav }, 'Plan') : null),
    items?.length
      ? h('ul', { class: 'b-timeline' }, items.map((x) => h('li', { class: x.date === todayIso ? 'now' : '' }, h('span', { class: 'b-when' }, new Date(`${x.date}T12:00`).toLocaleDateString(undefined, { weekday: 'short' })), h('span', {}, x.title))))
      : h('div', { class: 'b-spark', role: 'img', 'aria-label': 'Strain this week' }, week.map((w) => h('div', { class: `b-spark-d${w.date === todayIso ? ' now' : ''}` }, h('i', { style: `height:${Math.max(6, Math.round(((w.value || 0) / 10) * 100))}%` }), h('span', { class: 'tiny' }, new Date(`${w.date}T12:00`).toLocaleDateString(undefined, { weekday: 'narrow' }))))));
}

/** The grid itself. `extra` are the Journey and goals nodes that fill the last row. */
export function bentoGrid(c, d, side, nut, extra = []) {
  const { h } = c;
  const tiles = [readinessTile(c, d), loadTile(c), volumeTile(c, d), latestTile(c, side), fuelTile(c, nut), rhythmTile(c, d, side), ...extra].filter(Boolean);
  return h('div', { class: 'bento' }, tiles);
}
