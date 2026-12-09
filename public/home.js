// The Home dashboard: today at a glance, goals, then the year.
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
  const turn = `rotate(${large ? 135 : -90} 32 32)`;
  svg.append(el('circle', { class: 'ring-track', cx: 32, cy: 32, r: 27, 'stroke-dasharray': `${sweep.toFixed(1)} ${length.toFixed(1)}`, transform: turn, ...(large ? { 'stroke-linecap': 'round' } : {}) }));
  if (part > 0) svg.append(el('circle', { class: 'ring-fill', cx: 32, cy: 32, r: 27, 'stroke-dasharray': `${(part * sweep).toFixed(1)} ${length.toFixed(1)}`, transform: turn }));
  return h('div', { class: `ring ${large ? 'large' : ''} ${tone}`, role: 'img', 'aria-label': label || `${Math.round(part * 100)} percent` }, svg, h('span', {}, middle));
}

const heading = (h, title, extra) => h('div', { class: 'dash-head' }, h('h2', {}, title), extra || null);

function readiness(c, r) {
  if (!r) return null;
  const { h, nav } = c;
  const top = h('div', { class: 'dash-label' }, 'Readiness');
  if (r.pending) {
    return h('div', { class: 'card dash-today' }, ring(h, 0, '–', { large: true, label: 'Readiness not available yet' }), h('div', { class: 'grow' }, top, h('div', { class: 'dash-big' }, 'Not available yet'),
      h('p', { class: 'small muted' }, r.reason === 'today' ? `Today’s sleep, resting heart rate or HRV hasn’t synced. Latest: ${c.fmtDate(r.lastDate)}.` : 'At least a week of earlier readings is needed to compare with.'),
      r.reason === 'today' ? h('a', { class: 'small', href: '/sync', onclick: nav }, 'Go to Sync') : null));
  }
  return h('div', { class: 'card dash-today' }, ring(h, r.score / 100, String(r.score), { large: true, tone: r.level, label: `Readiness ${r.score} out of 100` }),
    h('div', { class: 'grow' }, top, h('div', { class: 'dash-big' }, LEVEL[r.level]),
      h('dl', { class: 'dash-parts' }, r.parts.map((p) => h('div', { title: p.key === 'journal' ? `Last evening: ${p.notes.map((n) => n.label).join(', ')}` : `Usual ${PART[p.key][1](p.usual)}` }, h('dt', {}, PART[p.key][0]),
        h('dd', {}, PART[p.key][1](p.value), h('span', { class: p.points > 0 ? 'up' : p.points < 0 ? 'down' : 'muted', 'aria-label': `${p.points} points` }, p.points > 0 ? '▲' : p.points < 0 ? '▼' : '•'))))),
      h('div', { class: 'muted tiny' }, 'Against your last 30 days. Not medical advice.')));
}

// The readiness card opens the same recovery popup as the Recovery ring.
function ready(c, d) {
  const card = readiness(c, d.readiness);
  return card && d.scores?.recovery?.score != null ? tappable(card, 'Readiness', () => scoreDialog(c, 'recovery', d.scores)) : card;
}

function week(c, track) {
  const { h } = c;
  const { thisWeek, usualWeek } = track;
  const usual = `${usualWeek % 1 ? usualWeek.toFixed(1) : usualWeek}`;
  let verdict = 'Rest weeks count too.';
  if (usualWeek === 0) verdict = 'After a few weeks of history, this compares each week with your usual one.';
  else if (thisWeek >= usualWeek) verdict = 'On track: you have matched your usual week.';
  else { const n = Math.ceil(usualWeek - thisWeek); verdict = `${n} more session${n === 1 ? '' : 's'} to reach your usual week.`; }
  const days = track.days || [];
  const name = (i) => new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'long' }); // 1 January 2024 was a Monday
  const card = h('div', { class: 'card week-card stack' },
    h('div', { class: 'dash-head' }, h('h2', {}, 'This week'), h('strong', {}, plural(thisWeek, 'session'))),
    days.length ? c.barChart(days.map((s) => Math.round(s / 60)), { labels: ['M', 'T', 'W', 'T', 'F', 'S', 'S'], height: 110, y: 'Training time (minutes)', x: 'Day of week', describe: (i) => `${name(i)}: ${Math.round(days[i] / 60)} min` }) : null,
    h('p', { class: 'small muted' }, `Your usual week is ${usual} sessions. ${verdict}`),
    sameWeek(c, track.lastYear));
  // Tapping the card lists the week day by day.
  const open = (e) => {
    if (e?.target?.closest?.('a, button, svg')) return;
    const total = days.reduce((x, y) => x + y, 0);
    openModal(c, 'week-title', 'This week',
      h('div', { class: 'trends-big' }, plural(thisWeek, 'session')),
      h('p', { class: 'small muted' }, `Your usual week is ${usual} sessions. ${verdict}`),
      days.length ? h('table', { class: 'list small' }, h('thead', {}, h('tr', {}, h('th', {}, 'Day'), h('th', { class: 'r' }, 'Training time'))),
        h('tbody', {}, days.map((s, i) => h('tr', {}, h('td', {}, name(i)), h('td', { class: 'r' }, s ? `${Math.round(s / 60)} min` : 'Rest'))),
          h('tr', {}, h('th', { scope: 'row' }, 'Total'), h('th', { class: 'r' }, `${Math.round(total / 60)} min`)))) : null,
      h('a', { class: 'small', href: '/trends?period=week', onclick: (ev) => { document.querySelector('dialog[open]')?.close(); c.nav(ev); } }, 'See this week in Trends →'));
  };
  return tappable(card, 'This week', open, 'the week day by day');
}

// This week so far against the same days a year ago.
function sameWeek(c, l) {
  const { h } = c;
  if (!l || !(l.thenWeek.sessions || l.then.sessions)) return null;
  const row = (label, a, b) => h('tr', {}, h('th', { scope: 'row' }, label), h('td', { class: 'r' }, a), h('td', { class: 'r' }, b));
  const d = (x) => (x.distance_m > 0 ? c.fmtDist(x.distance_m, 1) : '–');
  return h('div', { class: 'stack' },
    h('div', { class: 'small muted' }, `The same days a year ago (week of ${c.fmtDate(l.from)})`),
    h('table', { class: 'list small' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { class: 'r' }, 'This week so far'), h('th', { class: 'r' }, 'A year ago'))),
      h('tbody', {}, row('Sessions', String(l.now.sessions), String(l.then.sessions)), row('Distance', d(l.now), d(l.then)), row('Time', hm(l.now.duration_s), hm(l.then.duration_s)))),
    l.thenWeek.sessions > l.then.sessions ? h('div', { class: 'small muted' }, `The whole of that week: ${plural(l.thenWeek.sessions, 'session')}${l.thenWeek.distance_m > 0 ? `, ${c.fmtDist(l.thenWeek.distance_m, 1)}` : ''}.`) : null);
}

const goalCard = (h, left, title, value, lines, extra) => h('div', { class: 'card dash-goal' }, left,
  h('div', { class: 'grow' }, h('div', { class: 'dash-label' }, title), h('div', { class: 'dash-value' }, value), lines.filter(Boolean).map((l) => h('div', { class: 'small muted' }, l)), extra || null));

function streak(c, s, o, reload) {
  const { h } = c;
  if (!s?.goal) return null;
  const done = s.today != null && s.today >= s.goal;
  const msg = h('div', { role: 'alert' });
  const freeze = async () => {
    try {
      const { timeOff } = await c.api('/api/progress');
      await c.api('/api/time-off', { method: 'PUT', body: { timeOff: [...timeOff, { from: todayIso(), to: todayIso(), kind: 'rest', note: 'Streak freeze' }] } });
      reload();
    } catch (e) { c.showError(msg, e); }
  };
  const today = s.offToday ? `${KIND[s.offToday]} day` : s.today == null ? 'Nothing for today yet' : done ? `Done: ${o.fmt(s.today)}` : `${o.fmt(s.goal - s.today)} to go`;
  const recent = s.days.slice(-7);
  return goalCard(h, ring(h, (s.today || 0) / s.goal, done ? '✓' : `${Math.floor(Math.min(1, (s.today || 0) / s.goal) * 100)}%`, { tone: done ? 'done' : '' }),
    o.title, `🔥 ${plural(s.current, 'day')}`, [today, `Best ${plural(s.best, 'day')} · goal ${o.goalText(s.goal)}`, s.waiting ? 'Sync to bring in yesterday.' : null],
    [h('div', { class: 'dots7', role: 'img', 'aria-label': `Goal reached on ${recent.filter((d) => d.value >= s.goal).length} of the last 7 days` },
      recent.map((d) => h('span', { class: d.value >= s.goal ? 'hit' : d.off ? 'off' : '', title: `${c.fmtDate(d.date)}: ${d.value == null ? 'no data' : o.fmt(d.value)}${d.off ? ` (${KIND[d.off]})` : ''}` },
        new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' })))),
    done || s.offToday ? null : h('button', { class: 'linkish', onclick: freeze }, 'Freeze today (rest day)'),
    o.metric ? h('a', { class: 'small', href: `/history?metric=${o.metric}`, onclick: c.nav }, 'See every day →') : null, msg]);
}

// Goals as small chips. Each chip opens the full card (streak, 7-day dots, freeze) in a pop-up.
export function goalChips(c, d, reload) {
  const { h, nav } = c;
  const lb = c.mi();
  const w = d.weekly;
  const kg = (v) => `${(lb ? v * 2.20462 : v).toFixed(1)} ${lb ? 'lb' : 'kg'}`;
  const amount = (m, v) => (m === 'distance' ? c.fmtDist(v, 0) : m === 'time' ? `${Math.round(v / 360) / 10} h` : `${Math.round(v * 10) / 10}`);
  const pct = (v, t) => Math.floor(Math.min(1, (v || 0) / t) * 100);
  const items = [];
  const add = (title, share, short, tone, card) => { if (card) items.push({ title, share, short, tone, card }); };
  if (d.steps?.goal) add('Steps', (d.steps.today || 0) / d.steps.goal, `${num(d.steps.current)} d`, '', streak(c, d.steps, { title: 'Steps', metric: 'steps', fmt: (v) => `${num(v)} steps`, goalText: (g) => num(g) }, reload));
  if (d.sleep?.goal) add('Sleep', (d.sleep.today || 0) / d.sleep.goal, `${num(d.sleep.current)} d`, '', streak(c, d.sleep, { title: 'Sleep', metric: 'sleep_s', fmt: hm, goalText: hm }, reload));
  if (w.goal) add('Workouts', w.thisWeek / w.goal, `${w.thisWeek} / ${w.goal}`, '', goalCard(h, ring(h, w.thisWeek / w.goal, w.thisWeek >= w.goal ? '✓' : `${pct(w.thisWeek, w.goal)}%`, { tone: w.thisWeek >= w.goal ? 'done' : '' }),
    'Weekly workouts', `🔥 ${plural(w.current, 'week')}`, [`${w.thisWeek} of ${w.goal} this week`, `Best ${plural(w.best, 'week')}`]));
  else if (w.best) add('Weekly', w.thisWeek ? 1 : 0, `${num(w.current)} wk`, '', goalCard(h, ring(h, w.thisWeek ? 1 : 0, w.thisWeek ? '✓' : '0', { tone: w.thisWeek ? 'done' : '' }),
    'Weekly streak', `🔥 ${plural(w.current, 'week')}`, [w.thisWeek ? 'Done this week' : 'Log any activity this week', `Best ${plural(w.best, 'week')}`]));
  for (const g of d.goals) {
    const tone = g.state === 'done' ? 'done' : g.state === 'ahead' ? '' : 'low';
    const name = `${g.sport ? c.sports[g.sport] : 'All sports'} · ${MEASURE[g.metric]} ${PERIOD[g.period]}`;
    add(g.sport ? c.sports[g.sport] : MEASURE[g.metric][0].toUpperCase() + MEASURE[g.metric].slice(1), g.done / g.target, `${pct(g.done, g.target)}%`, tone,
      goalCard(h, ring(h, g.done / g.target, g.state === 'done' ? '✓' : `${pct(g.done, g.target)}%`, { tone }), name, amount(g.metric, g.done),
        [`of ${amount(g.metric, g.target)}`, `${g.state === 'done' ? 'Reached' : g.state === 'ahead' ? 'On pace' : `${amount(g.metric, g.expected - g.done)} behind pace`} · ${plural(g.daysLeft, 'day')} left`]));
  }
  if (d.weight.goal) {
    const left = d.weight.latest ? Math.abs(d.weight.goal - d.weight.latest) : null;
    add('Weight', null, d.weight.reached ? 'At goal' : left != null ? `${kg(left)} to go` : 'No readings', '', explained(c, goalCard(h, h('div', { class: 'ring plain', 'aria-hidden': 'true' }, h('span', {}, '⚖️')), 'Weight', d.weight.latest ? kg(d.weight.latest) : 'No readings yet',
      [d.weight.reached ? 'You are at your goal' : left != null ? `${kg(left)} to your goal of ${kg(d.weight.goal)}` : `Goal ${kg(d.weight.goal)}`,
        d.weight.eta ? `Around ${c.fmtDate(d.weight.eta)} at this rate` : null]), 'weight'));
  }
  if (!items.length) return h('a', { class: 'goal-chips-empty small', href: '/profile', onclick: nav }, 'Set step, sleep, workout, distance or weight goals to follow them here →');
  const chip = (it) => h('button', { type: 'button', class: `goal-chip ${it.tone}`, 'aria-haspopup': 'dialog', onclick: () => openModal(c, 'goal-title', it.title, it.card, h('p', { class: 'small' }, h('a', { href: '/profile', onclick: (e) => { document.querySelector('dialog[open]')?.close(); nav(e); } }, 'Edit goals in Profile'))) },
    it.share == null ? h('span', { class: 'chip-icon', 'aria-hidden': 'true' }, '⚖️') : ring(h, it.share, '', { tone: it.tone, label: `${pct(it.share, 1)} percent` }),
    h('b', {}, it.title), h('span', { class: 'muted' }, it.short));
  return h('div', { class: 'goal-chips', role: 'group', 'aria-label': 'Your goals' }, items.map(chip));
}

export function todaySection(c, d, reload) {
  const { h } = c;
  return [scoresCard(c, d.scores, ringsCard(c, d.scores?.rings, { embed: true })), h('div', { class: 'dash-hero' }, ready(c, d), week(c, d.onTrack))];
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
