// The Home dashboard: today at a glance, goals, then the year.
import { nutritionCard } from './nutrition.js';
import { drawArc, toneColor } from './arc.js';
import { monitorCard } from './monitor.js';
import { kindLabel } from './kinds.js';
import { scoresCard, scoreDialog, tappable, openModal } from './scores.js';
import { explain } from './explain.js';
import { ringsCard } from './rings.js';
const NS = 'http://www.w3.org/2000/svg';
// Explainers for the goal cards. Links are Mayo Clinic pages on the same topic.
const GOAL_INFO = {
  steps: { title: 'Steps', what: 'Steps counted by your watch or phone today, and how many days in a row you have reached your goal.', how: ['Your goal is set in Profile, under Goals.', 'Research links more daily steps with a lower risk of early death, with much of the gain between about 4,000 and 8,000 a day.'], tips: ['Find your usual day first, then add about 2,000 steps a day each week.', 'Walk after meals, take stairs, or park a little farther away.'], learn: ['https://newsnetwork.mayoclinic.org/discussion/mayo-clinic-qa-health-benefits-of-counting-steps/', 'Health benefits of counting steps'] },
  sleep: { title: 'Sleep', what: 'Time asleep last night, and how many days in a row you have reached your sleep goal.', how: ['Your goal is set in Profile, under Goals.', 'Most healthy adults need at least seven hours.'], tips: ['Keep the same bed and wake times, even on weekends.', 'Keep the room cool, dark and quiet, and put screens away an hour before bed.'], learn: ['https://www.mayoclinic.org/healthy-lifestyle/adult-health/in-depth/sleep/art-20048379', 'Sleep tips: 6 steps to better sleep'] },
  weight: { title: 'Weight', what: 'Your latest reading against your goal weight, with a rough date based on your recent trend.', how: ['The date is a straight-line guess from your last readings, so it moves as they do.'], tips: ['Small changes to eating and moving that you can keep up work better than crash plans.', 'Weigh at the same time of day for comparable readings.'], learn: ['https://www.mayoclinic.org/healthy-lifestyle/weight-loss/basics/weightloss-basics/hlv-20049483', 'Weight-loss basics'] },
};
const explained = (c, el, key) => (el ? tappable(el, GOAL_INFO[key].title, (e) => { if (e?.target?.closest?.('a, button, input, select')) return; explain(c, GOAL_INFO[key]); }, 'what it means and how to improve it') : el);
const pad = (n) => String(n).padStart(2, '0');
const num = (v) => v.toLocaleString('en-US');
const plural = (v, word) => `${num(v)} ${word}${v === 1 ? '' : 's'}`;
const hm = (v) => `${Math.floor(v / 3600)}h ${pad(Math.floor((v % 3600) / 60))}m`;
const todayIso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const KIND = { rest: 'Rest', illness: 'Illness', injury: 'Injury' };
const LEVEL = { good: 'Ready', fair: 'Fair', low: 'Take it easy' };
const PART = {
  sleep: ['Sleep', hm], resting_hr: ['Resting HR', (v) => `${Math.round(v)} bpm`], hrv: ['HRV', (v) => `${Math.round(v)} ms`], load: ['Training, 7 days', hm], journal: ['Journal', () => ''],
};
const PERIOD = { week: 'this week', month: 'this month', year: 'this year' };
const MEASURE = { distance: 'distance', sessions: 'sessions', time: 'hours' };

// A circle filled to `share`, with a short value in the middle.
function ring(h, share, middle, { tone = '', large = false, label } = {}) {
  const el = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
  const svg = el('svg', { viewBox: '0 0 64 64', 'aria-hidden': 'true' });
  const length = 2 * Math.PI * 27;
  const part = Math.min(1, Math.max(0, share || 0));
  // The large gauge is open at the bottom; the small ones are full circles.
  const sweep = large ? length * 0.75 : length;
  const start = large ? 135 : -90;
  svg.append(el('circle', { class: 'ring-track', cx: 32, cy: 32, r: 27, 'stroke-dasharray': `${sweep.toFixed(1)} ${length.toFixed(1)}`, transform: `rotate(${start} 32 32)`, ...(large ? { 'stroke-linecap': 'round' } : {}) }));
  drawArc(svg, { mid: 32, rad: 27, width: large ? 7 : 9, frac: part, color: toneColor, start, sweep: large ? 0.75 : 1, detail: large ? 60 : 30 });
  return h('div', { class: `ring ${large ? 'large' : ''} ${tone}`, role: 'img', 'aria-label': label || `${Math.round(part * 100)} percent` }, svg, h('span', {}, middle));
}

const heading = (h, title, extra) => h('div', { class: 'dash-head' }, h('h2', {}, title), extra || null);

const goalCard = (h, left, title, value, lines, extra) => h('div', { class: 'card dash-goal' }, left,
  h('div', { class: 'grow' }, h('div', { class: 'dash-label' }, title), h('div', { class: 'dash-value' }, value), lines.filter(Boolean).map((l) => h('div', { class: 'small muted' }, l)), extra || null));

function streak(c, s, o, reload) {
  const { h } = c;
  if (!s?.goal) return null;
  const done = s.today != null && s.today >= s.goal;
  const msg = h('div', { role: 'alert' });
  const freeze = async () => {
    try {
      const { timeOff } = await c.api(`/api/progress?today=${todayIso()}`);
      await c.api('/api/time-off', { method: 'PUT', body: { timeOff: [...timeOff, { from: todayIso(), to: todayIso(), kind: 'rest', note: 'Streak freeze' }] } });
      reload();
    } catch (e) { c.showError(msg, e); }
  };
  const today = s.offToday ? `${KIND[s.offToday]} day` : s.today == null ? 'Nothing for today yet' : done ? `Done: ${o.fmt(s.today)}` : `${o.fmt(s.goal - s.today)} to go`;
  const recent = s.days.slice(-7);
  return goalCard(h, ring(h, (s.today || 0) / s.goal, done ? '✓' : `${Math.floor(Math.min(1, (s.today || 0) / s.goal) * 100)}%`, { tone: done ? 'done' : '' }),
    o.title, `${plural(s.current, 'day')}`, [today, `Best ${plural(s.best, 'day')} · goal ${o.goalText(s.goal)}`, s.waiting ? 'Sync to bring in yesterday.' : null],
    [h('div', { class: 'dots7', role: 'img', 'aria-label': `Goal reached on ${recent.filter((d) => d.value >= s.goal).length} of the last 7 days` },
      recent.map((d) => h('span', { class: d.value >= s.goal ? 'hit' : d.off ? 'off' : '', title: `${c.fmtDate(d.date)}: ${d.value == null ? 'no data' : o.fmt(d.value)}${d.off ? ` (${KIND[d.off]})` : ''}` },
        new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' })))),
    done || s.offToday ? null : h('button', { class: 'linkish', onclick: freeze }, 'Freeze today (rest day)'),
    o.metric ? h('a', { class: 'small', href: `/history?metric=${o.metric}`, onclick: c.nav }, 'See every day →') : null, msg]);
}

// Each goal as a ring, a name and where it stands, with the full card (streak, 7-day dots, freeze) to open.
function goalItems(c, d, reload) {
  const { h, nav } = c;
  const lb = c.mi();
  const w = d.weekly;
  const kg = (v) => `${(lb ? v * 2.20462 : v).toFixed(1)} ${lb ? 'lb' : 'kg'}`;
  const amount = (m, v) => (m === 'distance' ? `${Math.round(v / (c.mi() ? 1609.344 : 1000)).toLocaleString('en-US')} ${c.mi() ? 'mi' : 'km'}` : m === 'time' ? `${Math.round(v / 360) / 10} h` : `${Math.round(v * 10) / 10}`);
  const pct = (v, t) => Math.floor(Math.min(1, (v || 0) / t) * 100);
  const items = [];
  const add = (title, share, value, tone, card) => { if (card) items.push({ title, share, value, tone, card }); };
  if (d.steps?.goal) add('Steps', (d.steps.today || 0) / d.steps.goal, num(d.steps.today || 0), '', streak(c, d.steps, { title: 'Steps', metric: 'steps', fmt: (v) => `${num(v)} steps`, goalText: (g) => num(g) }, reload));
  if (d.sleep?.goal) add('Sleep', (d.sleep.today || 0) / d.sleep.goal, hm(d.sleep.today || 0), '', streak(c, d.sleep, { title: 'Sleep', metric: 'sleep_s', fmt: hm, goalText: hm }, reload));
  if (w.goal) add('Workouts', w.thisWeek / w.goal, `${w.thisWeek} of ${w.goal}`, '', goalCard(h, ring(h, w.thisWeek / w.goal, w.thisWeek >= w.goal ? '✓' : `${pct(w.thisWeek, w.goal)}%`, { tone: w.thisWeek >= w.goal ? 'done' : '' }),
    'Weekly workouts', `${plural(w.current, 'week')}`, [w.thisWeek >= w.goal ? `${w.thisWeek} this week, goal of ${w.goal} met` : `${w.thisWeek} of ${w.goal} this week`, `Best ${plural(w.best, 'week')}`]));
  else if (w.best) add('Weekly', w.thisWeek ? 1 : 0, plural(w.current, 'week'), '', goalCard(h, ring(h, w.thisWeek ? 1 : 0, w.thisWeek ? '✓' : '0', { tone: w.thisWeek ? 'done' : '' }),
    'Weekly streak', `${plural(w.current, 'week')}`, [w.thisWeek ? 'Done this week' : 'Log any activity this week', `Best ${plural(w.best, 'week')}`]));
  for (const g of d.goals) {
    const tone = g.state === 'done' ? 'done' : g.state === 'ahead' ? '' : 'low';
    // A sport this version does not know by name still reads as a word.
    const sport = g.sport ? c.sports[g.sport] || g.sport[0].toUpperCase() + g.sport.slice(1) : null;
    const name = `${sport || 'All sports'} · ${MEASURE[g.metric]} ${PERIOD[g.period]}`;
    add(sport || MEASURE[g.metric][0].toUpperCase() + MEASURE[g.metric].slice(1), g.done / g.target, g.metric === 'sessions' ? `${amount(g.metric, g.done)} of ${amount(g.metric, g.target)}` : amount(g.metric, g.done), tone,
      goalCard(h, ring(h, g.done / g.target, g.state === 'done' ? '✓' : `${pct(g.done, g.target)}%`, { tone }), name, amount(g.metric, g.done),
        [`of ${amount(g.metric, g.target)}`, `${g.state === 'done' ? 'Reached' : g.state === 'ahead' ? 'On pace' : `${amount(g.metric, g.expected - g.done)} behind pace`} · ${plural(g.daysLeft, 'day')} left`]));
  }
  if (d.weight.goal) {
    const left = d.weight.latest ? Math.abs(d.weight.goal - d.weight.latest) : null;
    add('Weight', d.weight.reached ? 1 : null, d.weight.reached ? 'At goal' : left != null ? `${kg(left)} to go` : 'No readings', '', explained(c, goalCard(h, h('div', { class: 'ring plain', 'aria-hidden': 'true' }, h('span', {}, '⚖️')), 'Weight', d.weight.latest ? kg(d.weight.latest) : 'No readings yet',
      [d.weight.reached ? 'You are at your goal' : left != null ? `${kg(left)} to your goal of ${kg(d.weight.goal)}` : `Goal ${kg(d.weight.goal)}`,
        d.weight.eta ? `Around ${c.fmtDate(d.weight.eta)} at this rate` : null]), 'weight'));
  }
  // Colour follows the goal's place in the list, so no two on screen share one (up to eight).
  items.forEach((it, i) => { it.hue = `hue-${i % 8}`; it.card.classList.add(it.hue); });
  return items;
}

/** The day's detail as separate tiles, sorted by what they are so Home can place each one. */
export function detailTiles(c, d) {
  const parts = scoresCard(c, d.scores, ringsCard(c, d.scores?.rings, { embed: true }), { split: true, title: 'Scores' }) || [];
  const by = (cls) => parts.filter((p) => p.classList.contains(cls));
  // Sleep is shown in Readiness, so the monitor leaves it out.
  return { rings: by('detail-rings'), smalls: by('detail-score'), monitor: monitorCard(c, { skip: d.scores?.sleep ? ['sleep'] : [] }) };
}

// Whether the goals are unfolded, kept while the app is open so a reload after a freeze leaves them so.
let goalsOpen = false;

/** Goals in one line; a tap unfolds them in place, and a tap on one opens its card. */
export function goalsTile(c, d, reload) {
  const { h, nav } = c;
  const items = goalItems(c, d, reload);
  const edit = (label) => h('a', { class: 'small', href: '/profile?tab=goals', onclick: (e) => { document.querySelector('dialog[open]')?.close(); nav(e); } }, label);
  if (!items.length) return h('section', { class: 'card b-goals' }, h('div', { class: 'b-top' }, h('h3', {}, 'Goals'), edit('Add')), h('p', { class: 'small muted' }, 'Set step, sleep, workout, distance or weight goals to follow them here.'));
  const reached = items.filter((it) => it.share >= 1).length;
  const gauge = (it, middle) => {
    const el = ring(h, it.share || 0, middle, { tone: it.share >= 1 ? 'done' : it.tone });
    el.setAttribute('aria-hidden', 'true');
    el.classList.add(it.hue);
    return el;
  };
  const mid = (it) => (it.share == null ? '' : it.share >= 1 ? '✓' : `${Math.floor(Math.max(0, it.share) * 100)}%`);
  const open = (it) => openModal(c, 'goal-title', it.title, it.card, h('p', { class: 'small' }, edit('Edit goals')));
  const grid = h('div', { class: 'goal-grid', id: 'goal-grid' }, items.map((it) => h('button', { type: 'button', class: 'goal-cell', 'aria-haspopup': 'dialog', onclick: () => open(it) },
    gauge(it, mid(it)), h('b', {}, it.title), h('span', { class: 'small muted' }, it.value))));
  const row = h('span', { class: 'goal-row', 'aria-hidden': 'true' }, items.slice(0, 6).map((it) => gauge(it, '')));
  const chevron = h('span', { class: 'goal-chevron', 'aria-hidden': 'true' });
  const toggle = h('button', { type: 'button', class: 'goal-toggle', 'aria-controls': 'goal-grid' },
    h('span', { class: 'goal-head' }, h('strong', {}, 'Goals'), h('span', { class: 'small muted' }, `${reached} of ${items.length} reached`)), row, chevron);
  const link = edit('Edit');
  const paint = () => {
    toggle.setAttribute('aria-expanded', String(goalsOpen));
    grid.hidden = link.hidden = !goalsOpen;
    row.hidden = goalsOpen;
    chevron.textContent = goalsOpen ? '⌃' : '›';
  };
  toggle.addEventListener('click', () => { goalsOpen = !goalsOpen; paint(); });
  paint();
  return h('section', { class: 'card b-goals' }, h('div', { class: 'goal-bar' }, toggle, link), grid);
}

export function totalsPanel(c, year, stats, note) {
  const { h } = c;
  return h('section', {}, heading(h, `${year} so far`), h('div', { class: 'card' },
    h('div', { class: 'dash-stats' }, stats.map(([label, value, sub]) => h('div', {}, h('div', { class: 'dash-label' }, label), h('div', { class: 'dash-value' }, value), sub ? h('div', { class: 'tiny muted' }, sub) : null))),
    note ? h('p', { class: 'tiny muted dash-note' }, note) : null));
}

// A dropdown for "All activities" or one activity type, listing only the types that add to the distance.
// `by` maps a sport to its totals. `paint` runs when the choice changes.
export function sportFilter(c, by, labels, paint) {
  const { h } = c;
  const flat = {};
  const names = {};
  const order = [];
  const sports = Object.entries(by).filter(([, v]) => v.distance_m > 0).sort((a, b) => b[1].distance_m - a[1].distance_m);
  for (const [k, v] of sports) {
    flat[k] = v; names[k] = labels[k] || k; order.push(k);
    // Kinds are listed under their sport once there is more than one to tell apart. They still count toward the sport.
    const kinds = Object.entries(v.kinds || {}).filter(([, x]) => x.distance_m > 0).sort((a, b) => b[1].distance_m - a[1].distance_m);
    if (kinds.length > 1) for (const [kk, x] of kinds) { flat[`${k}:${kk}`] = x; names[`${k}:${kk}`] = `${labels[k] || k} · ${kindLabel(k, kk) || kk}`; order.push(`${k}:${kk}`); }
  }
  let current = '';
  const select = h('select', { class: 'sport-filter', 'aria-label': 'Activity type', onchange: (e) => { current = e.target.value; paint(); } },
    h('option', { value: '' }, 'All activities'), order.map((k) => h('option', { value: k }, k.includes(':') ? `\u00a0\u00a0${names[k].split(' · ')[1]}` : names[k])));
  return { key: () => current, get: (k) => flat[k], label: () => (current ? names[current] || current : 'All activities'), select: order.length > 1 ? select : null };
}

export const section = (c, title, extra, ...kids) => c.h('section', {}, heading(c.h, title, extra), ...kids);
