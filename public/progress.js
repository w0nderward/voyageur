// Goals, race plans, training load, recovery trends, records, achievements and email choices.
import { fitnessCard, weightCard, zonesCard } from './insights.js';
const pad = (n) => String(n).padStart(2, '0');
const clock = (sec) => { const s = Math.round(sec); const h = Math.floor(s / 3600); return h ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`; };
const METRIC = { distance: 'Distance', sessions: 'Sessions', time: 'Hours' };
const PERIOD = { week: 'this week', month: 'this month', year: 'this year' };
const RACE = [['5K', 5000], ['10K', 10000], ['Half marathon', 21097.5], ['Marathon', 42195]];

export const homeTabs = ({ h, nav }, current) => h('nav', { class: 'subtabs', 'aria-label': 'Home views' },
  [['/', 'Overview'], ['/progress', 'Progress'], ['/records', 'Records']].map(([href, label]) => h('a', { href, onclick: nav, 'aria-current': current === href ? 'page' : null }, label)));

const bar = (h, share) => h('div', { class: 'progress' }, h('div', { style: `width:${Math.min(100, Math.max(0, share * 100)).toFixed(1)}%` }));
const field = (h, label, input) => h('label', { class: 'field' }, h('span', {}, label), input);

function amount(c, metric, v) {
  if (metric === 'distance') return c.fmtDist(v, v >= (c.mi() ? 16093 : 10000) ? 0 : 1);
  if (metric === 'time') return `${Math.round((v / 3600) * 10) / 10} h`;
  return `${Math.round(v * 10) / 10}`;
}

export function goalsCard(c, goals, reload, { edit = false } = {}) {
  const { h } = c;
  const msg = h('div', { role: 'alert' });
  const plain = goals.map(({ metric, period, sport, target }) => ({ metric, period, sport, target }));
  const save = async (list) => { try { await c.api('/api/goals', { method: 'PUT', body: { goals: list } }); reload(); } catch (e) { c.showError(msg, e); } };
  const metric = h('select', { 'aria-label': 'Measure' }, Object.entries(METRIC).map(([k, v]) => h('option', { value: k }, v)));
  const period = h('select', { 'aria-label': 'Period' }, ['week', 'month', 'year'].map((k) => h('option', { value: k, selected: k === 'year' }, `Per ${k}`)));
  const sport = h('select', { 'aria-label': 'Sport' }, h('option', { value: '' }, 'All sports'), Object.entries(c.sports).map(([k, v]) => h('option', { value: k }, v)));
  const target = h('input', { type: 'text', inputmode: 'decimal', required: true });
  return h('div', { class: 'card stack' }, h('h2', {}, edit ? 'Training goals' : 'Goals'),
    goals.length ? goals.map((g, i) => h('div', { class: 'goal' },
      h('div', { class: 'row' }, h('strong', { class: 'grow' }, `${g.sport ? c.sports[g.sport] : 'All sports'} · ${METRIC[g.metric].toLowerCase()} ${PERIOD[g.period]}`),
        !edit ? null : h('button', { class: 'quiet', 'aria-label': 'Delete goal', onclick: () => { if (confirm('Delete this goal?')) save(plain.filter((_, k) => k !== i)); } }, '✕')),
      bar(h, g.done / g.target),
      h('div', { class: 'small' }, `${amount(c, g.metric, g.done)} of ${amount(c, g.metric, g.target)} · `,
        g.state === 'done' ? h('span', { class: 'badge ok' }, 'Reached')
          : g.state === 'ahead' ? h('span', { class: 'badge ok' }, 'On pace')
            : h('span', { class: 'badge err' }, `${amount(c, g.metric, g.expected - g.done)} behind pace`),
        h('span', { class: 'muted' }, ` · ${g.daysLeft} day${g.daysLeft === 1 ? '' : 's'} left`))))
      : h('p', { class: 'muted' }, 'Set a target and see whether you are on pace for it.'),
    !edit ? h('a', { class: 'small', href: '/profile', onclick: c.nav }, 'Edit goals in Profile') : h('details', {}, h('summary', {}, 'Add a goal'), h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      const n = Number(target.value.replace(',', '.'));
      const scale = metric.value === 'distance' ? (c.mi() ? 1609.344 : 1000) : metric.value === 'time' ? 3600 : 1;
      save([...plain, { metric: metric.value, period: period.value, sport: sport.value, target: n * scale }]);
    } }, h('div', { class: 'form-grid' }, field(h, 'Measure', metric), field(h, 'Period', period), field(h, 'Sport', sport), field(h, `Target (${c.mi() ? 'miles' : 'km'}, sessions or hours)`, target)),
    h('button', { class: 'primary', type: 'submit' }, 'Add goal'))), msg);
}

const PHASE = { build: 'Build', easier: 'Easier week', taper: 'Taper', race: 'Race week' };

function planList(c, plan) {
  const { h } = c;
  const unit = c.mi() ? 1609.344 : 1000;
  const d = (m) => `${Math.round(m / unit)} ${c.mi() ? 'mi' : 'km'}`;
  return h('details', {}, h('summary', {}, `Training plan (${plan.weeks.length} week${plan.weeks.length === 1 ? '' : 's'})`),
    plan.startsLater ? h('p', { class: 'small muted' }, 'The plan covers the last 24 weeks. Until then, keep running comfortably.') : null,
    plan.short ? h('p', { class: 'small' }, 'There is not much time to build up fully. Treat the race as a steady effort.') : null,
    h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, 'Week of'), h('th', { class: 'r' }, 'Total'), h('th', { class: 'r' }, 'Long run'), h('th', { class: 'r' }, 'Done'))),
      h('tbody', {}, plan.weeks.map((w) => h('tr', {}, h('td', {}, c.fmtDate(w.start), h('div', { class: 'small muted' }, PHASE[w.phase])), h('td', { class: 'r' }, d(w.volume_m)), h('td', { class: 'r' }, d(w.long_m)), h('td', { class: 'r muted' }, w.done_m == null ? '' : d(w.done_m)))))),
    h('p', { class: 'small muted' }, 'Spread the rest of each week over two or three easy runs, with rest days between. A general guide, not coaching or medical advice.'));
}

function racesCard(c, races, reload) {
  const { h } = c;
  const msg = h('div', { role: 'alert' });
  const plain = races.map(({ name, date, distance_m, goal_s }) => ({ name, date, distance_m, goal_s }));
  const save = async (list) => { try { await c.api('/api/races', { method: 'PUT', body: { races: list } }); reload(); } catch (e) { c.showError(msg, e); } };
  const name = h('input', { type: 'text', maxlength: 80, required: true });
  const date = h('input', { type: 'date', required: true });
  const dist = h('select', {}, RACE.map(([label, m]) => h('option', { value: m }, label)));
  const goal = h('input', { type: 'text', placeholder: 'h:mm:ss (optional)' });
  return h('div', { class: 'card stack' }, h('h2', {}, 'Race planner'),
    races.length ? races.map((r, i) => {
      const unit = c.mi() ? 1609.344 : 1000;
      const per = r.goal_s ? Math.round(r.goal_s / (r.distance_m / unit)) : null;
      return h('div', { class: 'goal' },
        h('div', { class: 'row' }, h('strong', { class: 'grow' }, r.name),
          h('button', { class: 'quiet', 'aria-label': 'Delete race', onclick: () => { if (confirm(`Delete ${r.name}?`)) save(plain.filter((_, k) => k !== i)); } }, '✕')),
        h('div', { class: 'small' }, `${c.fmtDate(r.date)} · ${c.fmtDist(r.distance_m, 1)} · `, h('strong', {}, r.daysLeft > 0 ? `${r.daysLeft} days to go` : r.daysLeft === 0 ? 'Race day!' : 'Finished')),
        per ? h('div', { class: 'small muted' }, `Goal ${clock(r.goal_s)}, which is ${clock(per)} per ${c.mi() ? 'mile' : 'km'}.`) : null,
        r.daysLeft >= 0 ? [c.barChart(r.weeks.map((w) => w.run_m / unit), { labels: r.weeks.map((w) => String(Number(w.start.slice(8)))), height: 90, highlightLast: true }),
          h('div', { class: 'small muted' }, `Running per week, last 8 weeks (${c.mi() ? 'miles' : 'km'})`)] : null,
        r.plan ? planList(c, r.plan) : null);
    }) : h('p', { class: 'muted' }, 'Add a race to get a countdown and watch your weekly running build up to it.'),
    h('details', {}, h('summary', {}, 'Add a race'), h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      let goalS = null;
      if (goal.value.trim()) {
        const p = goal.value.trim().split(':').map(Number);
        goalS = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : NaN;
        if (!Number.isFinite(goalS)) return c.showError(msg, new Error('Write the goal time as h:mm:ss or mm:ss'));
      }
      save([...plain, { name: name.value, date: date.value, distance_m: Number(dist.value), goal_s: goalS }]);
    } }, h('div', { class: 'form-grid' }, field(h, 'Race', name), field(h, 'Date', date), field(h, 'Distance', dist), field(h, 'Goal time', goal)),
    h('button', { class: 'primary', type: 'submit' }, 'Add race'))), msg);
}

const LOAD = {
  spike: ['err', 'Big jump', 'The last 7 days are well above your recent weeks. An easier day or two lowers the strain.'],
  steady: ['ok', 'Steady', 'The last 7 days are in line with your recent weeks.'],
  light: ['', 'Light week', 'Less than half your recent weekly time. Fine if you meant it as rest.'],
  unknown: ['', 'Not enough history', 'A few more weeks of training are needed before comparing.'],
};

const KIND = { rest: 'Rest', illness: 'Illness', injury: 'Injury' };
const num = (v) => v.toLocaleString('en-US');
const plural = (v, word) => `${num(v)} ${word}${v === 1 ? '' : 's'}`;
const todayIso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function streakCard(c, s, o, reload) {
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
  const line = s.today == null ? `Nothing received for today yet.${s.lastDate ? ` Latest: ${c.fmtDate(s.lastDate)}.` : ''}`
    : done ? `Goal reached today: ${o.fmt(s.today)}.` : `${o.fmt(s.today)} today, ${o.fmt(s.goal - s.today)} to go.`;
  return h('div', { class: 'card stack' }, h('h2', {}, o.title, done ? h('span', { class: 'badge ok' }, 'Done today') : s.offToday ? h('span', { class: 'badge' }, `${KIND[s.offToday]} day`) : null),
    h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'big-time' }, `🔥 ${plural(s.current, 'day')}`), h('div', { class: 'muted small' }, `at ${o.goalText(s.goal)}`)),
      h('div', {}, h('div', {}, h('strong', {}, plural(s.best, 'day'))), h('div', { class: 'muted small' }, 'best streak'))),
    bar(h, (s.today || 0) / s.goal), h('div', { class: 'small' }, line),
    s.waiting ? h('div', { class: 'small muted' }, 'Yesterday has not arrived yet. Sync to update your streak.') : null,
    h('div', { class: 'stepdays', role: 'img', 'aria-label': `Goal reached on ${s.days.filter((d) => d.value >= s.goal).length} of the last 14 days` },
      s.days.map((d) => h('span', { class: d.value >= s.goal ? 'hit' : d.off ? 'off' : d.value == null ? 'none' : '', title: `${c.fmtDate(d.date)}: ${d.value == null ? 'no data' : o.fmt(d.value)}${d.off ? ` (${KIND[d.off]})` : ''}` }, String(Number(d.date.slice(8)))))),
    done || s.offToday ? null : h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: freeze }, 'Freeze today (rest day)')), msg);
}

const hm = (v) => `${Math.floor(v / 3600)}h ${pad(Math.floor((v % 3600) / 60))}m`;

// The goals as shown on the dashboard. They are set in Profile.
export function dashboardGoals(c, d, reload) {
  const { h, nav } = c;
  const w = d.weekly;
  const cards = [
    streakCard(c, d.steps, { title: 'Step streak', fmt: (v) => `${num(v)} steps`, goalText: (g) => `${num(g)} steps a day` }, reload),
    streakCard(c, d.sleep, { title: 'Sleep streak', fmt: hm, goalText: (g) => `${hm(g)} a night` }, reload),
    !w.goal ? null : h('div', { class: 'card stack' }, h('h2', {}, 'Weekly workout streak', w.thisWeek >= w.goal ? h('span', { class: 'badge ok' }, 'Done this week') : null),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'big-time' }, `🔥 ${plural(w.current, 'week')}`), h('div', { class: 'muted small' }, `at ${plural(w.goal, 'workout')} a week`)),
        h('div', {}, h('div', {}, h('strong', {}, plural(w.best, 'week'))), h('div', { class: 'muted small' }, 'best streak'))),
      bar(h, w.thisWeek / w.goal), h('div', { class: 'small' }, `${w.thisWeek} of ${w.goal} this week.`)),
    d.goals.length ? goalsCard(c, d.goals, reload) : null,
    d.weight.goal ? weightCard(c, d.weight) : null,
  ].filter(Boolean);
  return cards.length ? cards : h('div', { class: 'card stack' }, h('h2', {}, 'Goals'), h('p', { class: 'muted' }, 'Set step, sleep, workout, distance or weight goals to follow them here.'),
    h('div', { class: 'row' }, h('a', { class: 'btn primary', href: '/profile', onclick: nav }, 'Set goals in Profile')));
}

// Every goal is entered here, on the Profile page.
export function goalSettings(c) {
  const { h } = c;
  const box = h('div', { class: 'stack' }, h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Loading goals…')));
  const load = async (note) => {
    let g;
    try { g = await c.api('/api/goals'); } catch (e) { return c.showError(box, e); }
    const lb = c.mi();
    const msg = h('div', { role: 'status' }, note ? h('div', { class: 'notice' }, note) : null);
    const input = (value, hint) => h('input', { type: 'text', inputmode: 'decimal', value: value ?? '', placeholder: hint });
    const shownWeight = g.weightGoalKg ? (lb ? g.weightGoalKg * 2.20462 : g.weightGoalKg).toFixed(1) : '';
    const steps = input(g.stepGoal, 'e.g. 10000');
    const sleep = input(g.sleepGoalH, 'e.g. 7.5');
    const weekly = input(g.weeklyGoal, 'e.g. 3');
    const weight = input(shownWeight, 'optional');
    const read = (el) => { const t = el.value.trim().replace(/\s/g, ''); return t ? Number(t) : null; };
    const decimal = (el) => { const t = el.value.trim().replace(',', '.'); return t ? Number(t) : null; };
    c.fill(box, h('div', { class: 'card stack' }, h('h2', {}, 'Daily and weekly goals'),
      h('form', { class: 'stack', onsubmit: async (e) => {
        e.preventDefault();
        const patch = { stepGoal: steps.value.trim() ? read({ value: steps.value.replace(/[,.]/g, '') }) : null, sleepGoalH: decimal(sleep), weeklyGoal: read(weekly) };
        if (weight.value !== shownWeight) { const n = decimal(weight); patch.weightGoalKg = n === null ? null : Math.round((lb ? n / 2.20462 : n) * 100) / 100; }
        if (Object.values(patch).some(Number.isNaN)) return c.showError(msg, new Error('Use numbers only'));
        try { await c.api('/api/settings', { method: 'PUT', body: patch }); load('Goals saved.'); } catch (x) { c.showError(msg, x); }
      } }, h('div', { class: 'form-grid' }, field(h, 'Steps a day', steps), field(h, 'Hours of sleep a night', sleep), field(h, 'Workouts a week', weekly), field(h, `Goal weight (${lb ? 'lb' : 'kg'})`, weight)),
      h('p', { class: 'muted small' }, 'Leave a box empty to turn that goal off.'), h('button', { class: 'primary', type: 'submit' }, 'Save goals'), msg)),
    goalsCard(c, g.goals, () => load(), { edit: true }));
  };
  load();
  return box;
}

function timeOffCard(c, list, reload) {
  const { h } = c;
  const msg = h('div', { role: 'alert' });
  const save = async (next) => { try { await c.api('/api/time-off', { method: 'PUT', body: { timeOff: next } }); reload(); } catch (e) { c.showError(msg, e); } };
  const kind = h('select', { 'aria-label': 'Kind' }, Object.entries(KIND).map(([k, v]) => h('option', { value: k }, v)));
  const from = h('input', { type: 'date', required: true, value: todayIso() });
  const to = h('input', { type: 'date', required: true, value: todayIso() });
  const note = h('input', { type: 'text', maxlength: 200, placeholder: 'Optional' });
  return h('div', { class: 'card stack' }, h('h2', {}, 'Rest, illness and injury'),
    list.length ? h('ul', { class: 'plain' }, list.slice(0, 20).map((x, i) => h('li', { class: 'row' },
      h('span', { class: 'grow' }, h('strong', {}, KIND[x.kind]), ` ${c.fmtDate(x.from)}${x.to !== x.from ? ` to ${c.fmtDate(x.to)}` : ''}`, x.note ? h('div', { class: 'muted small' }, x.note) : null),
      h('button', { class: 'quiet', 'aria-label': 'Delete entry', onclick: () => { if (confirm('Delete this entry?')) save(list.filter((_, k) => k !== i)); } }, '✕'))))
      : h('p', { class: 'muted' }, 'Days you mark here do not break your streaks. Only you can see them.'),
    h('details', {}, h('summary', {}, 'Add days off'), h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); save([...list, { kind: kind.value, from: from.value, to: to.value, note: note.value }]); } },
      h('div', { class: 'form-grid' }, field(h, 'Kind', kind), field(h, 'From', from), field(h, 'To', to), field(h, 'Note', note)),
      h('button', { class: 'primary', type: 'submit' }, 'Save'))), msg);
}

export async function viewProgress(c) {
  const { h } = c;
  const body = h('div', { class: 'stack page-stack' }, h('p', { class: 'muted' }, 'Loading…'));
  c.shell(h('div', {}, h('h1', {}, 'Progress'), homeTabs(c, '/progress'), body));
  let d;
  try { d = await c.api('/api/progress'); } catch (e) { return c.showError(body, e); }
  const reload = () => viewProgress(c);
  const l = d.load;
  const [cls, title, line] = LOAD[l.state];
  const week = (w) => `${Number(w.start.slice(5, 7))}/${Number(w.start.slice(8))}`;
  const trend = (label, key, fmt) => {
    const have = d.recovery.filter((w) => w[key] != null);
    return have.length < 2 ? null : h('tr', {}, h('td', {}, label), h('td', { class: 'r' }, fmt(have[have.length - 1][key])), h('td', { class: 'r muted' }, fmt(have.reduce((s, w) => s + w[key], 0) / have.length)));
  };
  const rows = [trend('Sleep a night', 'sleep_s', (v) => `${Math.floor(v / 3600)}h ${pad(Math.round((v % 3600) / 60) % 60)}m`), trend('Resting heart rate', 'resting_hr', (v) => `${Math.round(v)} bpm`), trend('HRV', 'hrv', (v) => `${Math.round(v)} ms`),
    trend('Training a week', 'training_s', (v) => `${(v / 3600).toFixed(1)} h`)].filter(Boolean);
  c.fill(body,
    goalsCard(c, d.goals, reload),
    timeOffCard(c, d.timeOff, reload),
    fitnessCard(c, d.fitness),
    weightCard(c, d.weight),
    zonesCard(c, d.zones, reload),
    racesCard(c, d.races, reload),
    h('div', { class: 'card stack' }, h('h2', {}, 'Training load', h('span', { class: `badge ${cls}` }, title)),
      h('p', {}, `${(l.recent_s / 3600).toFixed(1)} h in the last 7 days. Your recent average is ${(l.usual_s / 3600).toFixed(1)} h a week.`),
      h('p', { class: 'muted small' }, line),
      c.barChart(l.weeks.map((w) => w.duration_s / 3600), { labels: l.weeks.map((w, i) => (i % 3 === 2 ? week(w) : '')), height: 110, highlightLast: true }),
      h('p', { class: 'muted small' }, 'Hours per week. A simple guide based on time only, not medical advice.')),
    h('div', { class: 'card stack' }, h('h2', {}, 'Recovery trends'),
      rows.length ? [h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { class: 'r' }, 'Latest week'), h('th', { class: 'r' }, '12-week average'))), h('tbody', {}, rows)),
        ...[['sleep_s', 'Sleep (hours)', 3600], ['resting_hr', 'Resting heart rate', 1], ['hrv', 'HRV (ms)', 1]].filter(([k]) => d.recovery.filter((w) => w[k] != null).length > 1)
          .map(([k, label, scale]) => h('div', {}, h('div', { class: 'small muted' }, label), c.barChart(d.recovery.map((w) => (w[k] || 0) / scale), { labels: d.recovery.map((w, i) => (i % 3 === 2 ? week(w) : '')), height: 90, highlightLast: true })))]
        : h('p', { class: 'muted' }, 'Sync sleep, resting heart rate or HRV to compare them with your training.'),
      h('p', { class: 'muted small' }, 'Only you can see these.')));
}

export async function viewRecords(c) {
  const { h, nav } = c;
  const body = h('div', { class: 'stack page-stack' }, h('p', { class: 'muted' }, 'Loading…'));
  c.shell(h('div', {}, h('h1', {}, 'Records'), homeTabs(c, '/records'), body));
  let d;
  try { d = await c.api('/api/records'); } catch (e) { return c.showError(body, e); }
  const r = d.records;
  const rec = (label, x, value) => (x ? h('a', { class: 'card tile link', href: `/activities/${x.id}`, onclick: nav }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), h('div', { class: 'delta' }, c.fmtDate(x.date))) : null);
  const tiles = [...r.longest.map((x) => rec(`Longest ${c.sports[x.sport].toLowerCase()}`, x, c.fmtDist(x.value, x.sport === 'swim' ? 2 : 1))),
    rec('Longest session', r.longestTime, clock(r.longestTime?.value || 0)), rec('Most climbing', r.mostClimb, c.fmtElev(r.mostClimb?.value))].filter(Boolean);
  if (!tiles.length) return c.fill(body, h('div', { class: 'card empty' }, h('p', { class: 'muted' }, 'Records appear once you have some activities.')));
  const time = (e) => [e.estimated ? h('span', { class: 'approx', title: 'Estimated' }, '≈') : null, clock(e.time_s)];
  const earned = d.achievements.filter((a) => a.date).sort((a, b) => a.date.localeCompare(b.date));
  const coming = d.achievements.filter((a) => !a.date && a.progress > 0);
  c.fill(body,
    r.races.length ? h('div', { class: 'stack' }, h('h2', {}, 'Race distances'),
      h('div', { class: 'grid races' }, r.races.map((x) => h('div', { class: 'card race' },
        h('div', { class: 'row' }, h('h3', { class: 'grow' }, x.label), h('span', { class: 'badge' }, `${x.count.toLocaleString('en-US')} run${x.count === 1 ? '' : 's'}`)),
        h('div', { class: 'race-best' }, time(x.fastest)),
        h('div', { class: 'small muted' }, `${c.fmtDate(x.fastest.date)} · first on ${c.fmtDate(x.first.date)}`),
        x.byYear.length > 1 ? h('div', { class: 'race-years' }, [...x.byYear].reverse().map((y) => h('div', { class: y.time_s === x.fastest.time_s ? 'best' : '' }, h('span', {}, String(y.year)), h('strong', {}, time(y))))) : null))),
      h('p', { class: 'muted small' }, '≈ is estimated from the average pace of a longer run. Runs imported with a route show the exact fastest stretch.')) : null,
    h('div', { class: 'grid tiles' }, tiles),
    h('div', { class: 'card stack' }, h('h2', {}, `Achievements (${earned.length})`),
      h('div', { class: 'badges' }, [...earned].reverse().map((a) => h('div', { class: 'medal' }, h('span', { 'aria-hidden': 'true' }, '🏅'), h('strong', {}, a.title), h('span', { class: 'small muted' }, c.fmtDate(a.date))))),
      coming.length ? [h('h3', {}, 'Coming up'), coming.sort((a, b) => b.progress - a.progress).slice(0, 4).map((a) => h('div', { class: 'goal' }, h('div', { class: 'small' }, `${a.title} · ${Math.floor(a.progress * 100)}%`), bar(h, a.progress)))] : null));
}

export function emailCard(c, notify, save) {
  const { h } = c;
  const box = (key, label) => h('label', { class: 'radio' }, h('input', { type: 'checkbox', checked: notify[key], onchange: (e) => { notify[key] = e.target.checked; save({ notify: { [key]: e.target.checked } }); } }), label);
  return h('div', { class: 'card stack' }, h('h2', {}, 'Emails'),
    box('syncAlert', 'Tell me if Garmin or my iPhone Shortcut stops syncing'),
    box('weekly', 'Weekly recap, on Mondays'),
    box('monthly', 'Monthly recap'),
    h('p', { class: 'muted small' }, 'Recaps contain training totals only. Needs email to be set up by your admin.'));
}
