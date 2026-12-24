import { areaTabs } from './areas.js';
// The Fitness page (goals, training load, fitness and fatigue, zones, race predictor), the goals and records
// editors on Profile, rest days, and email choices. The Records page lives in records.js.
import { fitnessCard, weightCard } from './insights.js';
import { zonesCard, predictCard, trendsCard, baselinesCard } from './analysis.js';
import { skeleton } from './skeleton.js';
import { loadCards } from './load-cards.js';
import { openModal } from './scores.js';
import { count } from './format.js';
import { goalTitle, targetUnit, targetScale, shownTarget, weeklyLine, loadWords, PERIOD_WORD } from './progress-text.js';
export { viewRecords } from './records.js';
const pad = (n) => String(n).padStart(2, '0');
const clock = (sec) => { const s = Math.round(sec); const h = Math.floor(s / 3600); return h ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`; };
const METRIC = { distance: 'Distance', sessions: 'Workouts', time: 'Hours' };
const EVERY = [['week', 'Week'], ['month', 'Month'], ['year', 'Year']];
const RACE = [['5K', 5000], ['10K', 10000], ['Half marathon', 21097.5], ['Marathon', 42195]];

export const homeTabs = (c, current) => areaTabs(c, current);

const bar = (h, share) => h('div', { class: 'progress' }, h('div', { style: `width:${Math.min(100, Math.max(0, share * 100)).toFixed(1)}%` }));
const field = (h, label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
// A small line icon for buttons: a pencil to edit, a plus to add.
const PATHS = { edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', add: 'M12 5v14M5 12h14' };
export function lineIcon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, String(v));
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

function amount(c, metric, v) {
  if (metric === 'distance') {
    // With a thousands comma, like the amount done beside it: "1,093.3 of 1,250 mi".
    const d = v >= (c.mi() ? 16093 : 10000) ? 0 : 1;
    return `${(v / targetScale(metric, c.mi())).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })} ${c.mi() ? 'mi' : 'km'}`;
  }
  if (metric === 'time') return `${Math.round((v / 3600) * 10) / 10} h`;
  return count(Math.round(v * 10) / 10, 'workout');
}
// The amount done without its unit, for "52.4 of 80 mi this month".
function bare(c, metric, v) {
  const x = v / targetScale(metric, c.mi());
  return metric === 'sessions' ? String(Math.round(x)) : (Math.round(x * 10) / 10).toLocaleString('en-US');
}

// What it still takes to reach a goal, in the goal's own units.
function needLine(c, g) {
  const n = g.need;
  if (!n) return null;
  const { h } = c;
  const say = (v) => amount(c, g.metric, v);
  const noun = g.sport ? (c.sports[g.sport] || g.sport).toLowerCase() : 'workout';
  const parts = [`${say(n.remaining)} to go: ${say(n.perDay)} a day for ${count(n.days, 'day')}`];
  if (n.perWeek) parts.push(`about ${say(n.perWeek)} a week`);
  const text = parts.join(', ');
  const sessions = n.sessions && n.sessions <= n.days ? ` Or about ${n.sessions} ${n.sessions === 1 ? noun : `${noun}s`} of ${say(n.avgSession)}, your usual.` : '';
  return h('div', { class: 'small muted' }, text, '.', sessions);
}

// Goals with their progress. Tap a goal to change its target or how often it repeats, or to delete it, right
// here. `weekly` is the workouts-a-week goal from settings, with this week's count and the streak.
export function goalsCard(c, goals, reload, { edit = false, weekly = null } = {}) {
  const { h } = c;
  const mi = c.mi();
  const msg = h('div', { role: 'alert' });
  const plain = goals.map(({ metric, period, sport, target }) => ({ metric, period, sport, target }));
  const put = async (path, body) => { try { await c.api(path, { method: 'PUT', body }); reload(); } catch (e) { c.showError(msg, e); } };
  const save = (list) => put('/api/goals', { goals: list });
  let open = null; // the goal row whose form is showing, and that form
  const close = () => { if (!open) return; open.form.remove(); if (open.row) open.row.hidden = false; open = null; };
  const show = (row, form, after) => { close(); if (row) row.hidden = true; (row || after).after(form); open = { row, form }; form.querySelector('input')?.focus(); };
  const number = (input) => Number(String(input.value).trim().replace(',', '.'));
  const actions = (onDelete, label) => h('div', { class: 'row goal-actions' }, h('button', { class: 'primary', type: 'submit' }, 'Save'), h('button', { type: 'button', onclick: close }, 'Cancel'),
    onDelete ? h('button', { type: 'button', class: 'quiet danger', onclick: () => { if (confirm(`Delete the ${label} goal?`)) onDelete(); } }, 'Delete') : null);
  const everySelect = (period, only) => h('select', { disabled: !!only }, (only ? EVERY.filter(([k]) => k === only) : EVERY).map(([k, label]) => h('option', { value: k, selected: k === period }, label)));

  // One goal: its name, how far along it is and a bar. The row and its pencil both open the form.
  const row = (title, line, share, extra, form) => {
    const el = h('div', { class: 'goal goal-row' },
      h('div', { class: 'row tight' },
        h('button', { type: 'button', class: 'goal-tap grow', onclick: () => show(el, form()) }, h('strong', {}, title), h('span', { class: 'small muted' }, line)),
        h('button', { type: 'button', class: 'quiet goal-pencil', 'aria-label': `Edit ${title} goal`, onclick: () => show(el, form()) }, lineIcon('edit'))),
      bar(h, share), extra);
    return el;
  };
  const editForm = (title, sofar, unit, value, period, onSave, onDelete, only = null) => {
    const target = h('input', { type: 'text', inputmode: 'decimal', required: true, value });
    const every = everySelect(period, only);
    return h('form', { class: 'goal-edit stack', 'aria-label': `Edit ${title} goal`, onsubmit: (e) => {
      e.preventDefault();
      const n = number(target);
      if (!(n > 0)) return c.showError(msg, new Error('Enter a target above zero'));
      onSave(n, every.value);
    } }, h('div', { class: 'goal-edit-title' }, h('strong', {}, title), sofar ? h('span', { class: 'muted' }, ` · ${sofar}`) : null),
    h('div', { class: 'form-grid goal-grid' }, field(h, `Target (${unit})`, target), field(h, 'Every', every)),
    actions(onDelete, title.toLowerCase()));
  };

  const weeklyRow = weekly?.goal ? row('Weekly workouts', weeklyLine(weekly), weekly.thisWeek / weekly.goal, null,
    () => editForm('Weekly workouts', `${count(weekly.thisWeek, 'workout')} this week`, 'workouts', String(weekly.goal), 'week',
      (n) => { const whole = Math.round(n); if (whole < 1 || whole > 30) return c.showError(msg, new Error('A weekly goal is 1 to 30 workouts')); put('/api/settings', { weeklyGoal: whole }); },
      () => put('/api/settings', { weeklyGoal: null }), 'week')) : null;

  const goalRows = goals.map((g, i) => {
    const title = goalTitle(g, c.sports);
    const unit = targetUnit(g.metric, mi);
    const of = g.metric === 'sessions' ? `${bare(c, g.metric, g.done)} of ${count(Math.round(g.target), 'workout')}` : `${bare(c, g.metric, g.done)} of ${amount(c, g.metric, g.target)}`;
    const pace = g.state === 'done' ? 'Reached' : g.state === 'ahead' ? 'On pace' : `${amount(c, g.metric, g.expected - g.done)} behind pace`;
    const left = g.state === 'done' ? '' : ` · ${count(g.daysLeft, 'day')} left`;
    return row(title, `${of} ${PERIOD_WORD[g.period]} · ${pace}${left}`, g.done / g.target, g.state === 'behind' ? needLine(c, g) : null,
      () => editForm(title, `${amount(c, g.metric, g.done)} so far`, unit, shownTarget(g, mi), g.period,
        // A target saved as it was shown keeps its exact stored value, so saving only a new period changes nothing else.
        (n, period) => save(plain.map((x, k) => (k === i ? { ...x, target: n === Number(shownTarget(g, mi)) ? g.target : n * targetScale(g.metric, mi), period } : x))),
        () => save(plain.filter((_, k) => k !== i))));
  });

  // Adding a goal opens the same kind of form under the heading.
  const head = h('div', { class: 'row card-head' }, h('h2', { class: 'grow' }, edit ? 'Training goals' : 'Goals'),
    h('button', { type: 'button', class: 'link-btn', onclick: () => {
      const metric = h('select', {}, Object.entries(METRIC).map(([k, v]) => h('option', { value: k }, v)));
      const sport = h('select', {}, h('option', { value: '' }, 'All sports'), Object.entries(c.sports).map(([k, v]) => h('option', { value: k }, v)));
      const target = h('input', { type: 'text', inputmode: 'decimal', required: true });
      const every = everySelect('month');
      const unitLabel = h('span', {});
      const label = () => { unitLabel.textContent = `Target (${targetUnit(metric.value, mi)})`; };
      metric.addEventListener('change', label);
      label();
      show(null, h('form', { class: 'goal-edit stack', 'aria-label': 'Add a goal', onsubmit: (e) => {
        e.preventDefault();
        const n = number(target);
        if (!(n > 0)) return c.showError(msg, new Error('Enter a target above zero'));
        save([...plain, { metric: metric.value, period: every.value, sport: sport.value, target: n * targetScale(metric.value, mi) }]);
      } }, h('strong', {}, 'New goal'),
      h('div', { class: 'form-grid goal-grid' }, field(h, 'Measure', metric), field(h, 'Sport', sport), h('label', { class: 'field' }, unitLabel, target), field(h, 'Every', every)),
      actions(null)), head);
    } }, lineIcon('add'), 'Add goal'));

  const empty = !weeklyRow && !goalRows.length;
  return h('div', { class: 'card stack goals-card' }, head,
    empty ? h('p', { class: 'muted' }, 'Set a target and see whether you are on pace for it.') : [weeklyRow, ...goalRows], msg);
}

// Hours each week against your recent average, with a word for how this week compares.
function loadCard(c, l) {
  const { h } = c;
  const w = loadWords(l);
  const week = (x) => `${Number(x.start.slice(5, 7))}/${Number(x.start.slice(8))}`;
  const avg = l.usual_s > 0 ? Math.round((l.usual_s / 3600) * 10) / 10 : null;
  return h('div', { class: 'card stack fitness-load dk dk-moss' }, h('h2', {}, 'Training load', h('span', { class: `badge ${w.tone}` }, w.word)),
    h('p', {}, w.sentence),
    w.note ? h('p', { class: 'muted small' }, w.note) : null,
    c.barChart(l.weeks.map((x) => x.duration_s / 3600), { dates: l.weeks.map((x) => x.start), labels: l.weeks.map((x, i) => (i % 3 === 2 ? week(x) : '')), height: 110, highlightLast: true, ref: avg, y: 'Training time (hours)', x: 'Week starting' }),
    h('p', { class: 'muted small' }, avg ? 'Hours per week. Dashed line: your average.' : 'Hours per week.'));
}

const KIND = { rest: 'Rest', illness: 'Illness', injury: 'Injury' };
const todayIso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Records the person types in, with the workout found for each.
export function ownRecordsCard(c, { embedded = false, onSaved = null } = {}) {
  const { h, nav } = c;
  // `embedded` draws it inside another card (the Records page's Add a record); `onSaved` runs after each change.
  const heading = () => (embedded ? h('h3', {}, 'Records you entered') : h('h2', {}, 'Your records'));
  const box = h('div', { class: embedded ? 'stack own-records' : 'card stack own-records' }, heading());
  const lb = () => c.mi();
  const unit = () => (c.mi() ? 1609.344 : 1000);
  const KINDS = [...RACE.map(([label], i) => [`race:${['5k', '10k', 'half', 'marathon'][i]}`, `${label} time`]),
    ...[['run', 'Longest run'], ['ride', 'Longest ride'], ['walk', 'Longest walk'], ['hike', 'Longest hike'], ['swim', 'Longest swim']].map(([s, label]) => [`distance:${s}`, label]), ['duration:', 'Longest session'], ['lift:', 'A lift']];
  const say = (r) => (r.kind === 'race' || r.kind === 'duration' ? clock(r.value) : r.kind === 'distance' ? c.fmtDist(r.value, 2)
    : `${Math.round((lb() ? r.value * 2.20462 : r.value) * 10) / 10} ${lb() ? 'lb' : 'kg'} × ${r.reps}`);
  const title = (r) => (r.kind === 'lift' ? r.exercise : KINDS.find(([k]) => k === `${r.kind}:${r.key || ''}`)?.[1]);
  const load = async () => {
    let list;
    try { list = (await c.api('/api/own-records')).records; } catch (e) { return c.showError(box, e); }
    const msg = h('div', { role: 'alert' });
    const save = async (next) => { try { await c.api('/api/own-records', { method: 'PUT', body: { records: next.map(({ match, ...r }) => r) } }); if (onSaved) onSaved(); else load(); } catch (e) { c.showError(msg, e); } };
    const kind = h('select', { 'aria-label': 'Record' }, KINDS.map(([k, label]) => h('option', { value: k }, label)));
    const exercise = h('input', { type: 'text', maxlength: 60 });
    const reps = h('input', { type: 'text', inputmode: 'numeric', value: '1' });
    const value = h('input', { type: 'text', required: true });
    const date = h('input', { type: 'date' });
    const valueLabel = h('span', {});
    const liftFields = h('div', { class: 'form-grid' }, field(h, 'Exercise', exercise), field(h, 'Reps', reps));
    const shape = () => {
      const k = kind.value.split(':')[0];
      liftFields.hidden = k !== 'lift';
      valueLabel.textContent = k === 'lift' ? `Weight (${lb() ? 'lb' : 'kg'})` : k === 'distance' ? `Distance (${c.mi() ? 'miles' : 'km'})` : 'Time (h:mm:ss or mm:ss)';
    };
    kind.addEventListener('change', shape);
    shape();
    const submit = (e) => {
      e.preventDefault();
      const [k, key] = kind.value.split(':');
      const text = value.value.trim().replace(',', '.');
      let n = Number(text);
      if (k === 'race' || k === 'duration') {
        n = /^(\d+:)?\d{1,3}:\d{2}$/.test(text) ? text.split(':').reduce((t, p) => t * 60 + Number(p), 0) : NaN;
      } else if (k === 'distance') n *= unit();
      else if (lb()) n = Math.round((n / 2.20462) * 100) / 100;
      if (!(n > 0)) return c.showError(msg, new Error(k === 'race' || k === 'duration' ? 'Enter the time like 22:15 or 1:45:30' : 'Enter a number'));
      save([...list, { kind: k, key: key || undefined, value: n, date: date.value || null, ...(k === 'lift' ? { exercise: exercise.value, reps: Number(reps.value) } : {}) }]);
    };
    c.fill(box, heading(),
      h('p', { class: 'muted small' }, 'Enter a record and Voyageur looks for the workout it came from. It counts either way. Adding the date helps find it.'),
      list.map((r, i) => h('div', { class: 'goal' },
        h('div', { class: 'row tight' }, h('strong', { class: 'grow' }, title(r)), h('span', { class: 'num' }, say(r)),
          h('button', { class: 'quiet', type: 'button', 'aria-label': 'Delete record', onclick: () => { if (confirm('Delete this record?')) save(list.filter((_, k) => k !== i)); } }, '✕')),
        h('div', { class: 'small muted' }, r.date ? `${c.fmtDate(r.date)} · ` : '',
          r.match ? h('a', { href: r.match.activity || r.match.id ? `/activities/${r.match.activity || r.match.id}` : `/strength?session=${r.match.session}`, onclick: nav }, `Matched your workout on ${c.fmtDate(r.match.date)}`) : 'No matching workout found yet'))),
      h('form', { class: 'stack', onsubmit: submit }, field(h, 'Record', kind), liftFields,
        h('div', { class: 'form-grid' }, h('label', { class: 'field' }, valueLabel, value), field(h, 'Date (optional)', date)),
        h('button', { class: 'primary', type: 'submit' }, 'Add record'), msg));
  };
  load();
  return box;
}

export function goalSettings(c) {
  const { h } = c;
  const box = h('div', { class: 'stack' }, h('div', { class: 'card' }, skeleton(h, 'lines')));
  const load = async (note) => {
    let g;
    try { g = await c.api(`/api/goals?today=${todayIso()}`); } catch (e) { return c.showError(box, e); }
    const lb = c.mi();
    const msg = h('div', { role: 'status' }, note ? h('div', { class: 'notice' }, note) : null);
    const input = (value, hint) => h('input', { type: 'text', inputmode: 'decimal', value: value ?? '', placeholder: hint });
    const shownWeight = g.weightGoalKg ? (lb ? g.weightGoalKg * 2.20462 : g.weightGoalKg).toFixed(1) : '';
    const steps = input(g.stepGoal, 'e.g. 10000');
    const sleep = input(g.sleepGoalH, 'e.g. 7.5');
    const move = input(g.moveGoalMin, 'default 30');
    const weekly = input(g.weeklyGoal, 'e.g. 3');
    // Fill the four nutrition boxes from your body and what you want to do. Nothing is saved until Save goals.
    const aim = h('select', {}, [['lose', 'Lose weight'], ['lean', 'Lose fat, keep muscle'], ['maintain', 'Maintain'], ['gain', 'Build muscle (bulk)']].map(([v, l]) => h('option', { value: v, selected: v === 'maintain' }, l)));
    const level = h('select', {}, [['1.2', 'Mostly sitting'], ['1.375', 'Light: 1 to 3 workouts a week'], ['1.55', 'Moderate: 3 to 5 workouts a week'], ['1.725', 'Very active: 6 or more a week']].map(([v, l]) => h('option', { value: v, selected: v === '1.55' }, l)));
    const calcMsg = h('div', { class: 'small muted', role: 'status' });
    const calc = async () => {
      try {
        const n = await c.api(`/api/nutrition?today=${new Date().toLocaleDateString('en-CA')}&days=1`);
        if (!n.weightKg || !n.restingKcal) return void (calcMsg.textContent = 'This needs your height, sex, birthday and a recent weight. Add them in Preferences and Body.');
        const tdee = n.restingKcal * Number(level.value);
        // [calories a day against what you burn, protein g per kg, fat share of calories]
        const plan = { lose: [-500, 1.5, 0.28], lean: [-250, 1.5, 0.28], maintain: [0, 1.2, 0.28], gain: [300, 1.5, 0.27] }[aim.value];
        const cal = Math.max(1200, Math.round((tdee + plan[0]) / 10) * 10);
        const pro = Math.round(n.weightKg * plan[1]); const fatG = Math.round((cal * plan[2]) / 9);
        const carbG = Math.max(0, Math.round((cal - pro * 4 - fatG * 9) / 4));
        kcal.value = String(cal); protein.value = String(pro); fat.value = String(fatG); carbs.value = String(carbG);
        calcMsg.textContent = `About ${Math.round(tdee).toLocaleString('en-US')} calories to stay the same, so ${cal.toLocaleString('en-US')} for this goal. A starting point, not medical advice. Adjust after a few weeks of weigh-ins. Press Save goals to keep it.`;
        calcMsg.append(h('div', { class: 'tiny' }, 'Cutting about 500 calories a day is the usual first step for losing weight, and people who exercise regularly need more protein than the basic 0.8 g per kg. See ', h('a', { href: 'https://www.mayoclinic.org/healthy-lifestyle/weight-loss/in-depth/calories/art-20048065', target: '_blank', rel: 'noopener' }, 'Mayo Clinic on calories'), ' and ', h('a', { href: 'https://newsnetwork.mayoclinic.org/discussion/mayo-clinic-q-and-a-protein-needs-for-performance', target: '_blank', rel: 'noopener' }, 'on protein'), '. Fat is set near 28% of calories and carbs fill the rest.'));
      } catch (x) { c.showError(calcMsg, x); }
    };
    const kcal = input(g.calorieGoal, 'default: what you burn');
    const protein = input(g.proteinGoalG, 'default: 1.6 g per kg');
    const carbs = input(g.carbsGoalG, 'default: from calories');
    const fat = input(g.fatGoalG, 'default: from calories');
    const weight = input(shownWeight, 'optional');
    const read = (el) => { const t = el.value.trim().replace(/\s/g, ''); return t ? Number(t) : null; };
    const decimal = (el) => { const t = el.value.trim().replace(',', '.'); return t ? Number(t) : null; };
    c.fill(box, h('div', { class: 'card stack' }, h('h2', {}, 'Daily and weekly goals'),
      h('form', { class: 'stack', onsubmit: async (e) => {
        e.preventDefault();
        const patch = { stepGoal: steps.value.trim() ? read({ value: steps.value.replace(/[,.]/g, '') }) : null, sleepGoalH: decimal(sleep), weeklyGoal: read(weekly), moveGoalMin: read(move), calorieGoal: read(kcal), proteinGoalG: read(protein), carbsGoalG: read(carbs), fatGoalG: read(fat) };
        if (weight.value !== shownWeight) { const n = decimal(weight); patch.weightGoalKg = n === null ? null : Math.round((lb ? n / 2.20462 : n) * 100) / 100; }
        if (Object.values(patch).some(Number.isNaN)) return c.showError(msg, new Error('Use numbers only'));
        try { await c.api('/api/settings', { method: 'PUT', body: patch }); load('Goals saved.'); } catch (x) { c.showError(msg, x); }
      } }, h('div', { class: 'form-grid' }, field(h, 'Steps a day', steps), field(h, 'Hours of sleep a night', sleep), field(h, 'Workouts a week', weekly), field(h, 'Move ring (minutes a day)', move), h('div', { class: 'stack nut-calc' }, h('strong', {}, 'Work out nutrition goals for me'), field(h, 'Goal', aim), field(h, 'Activity', level), h('button', { type: 'button', onclick: calc }, 'Fill in the boxes'), calcMsg), field(h, 'Calories a day', kcal), field(h, 'Protein (g a day)', protein), field(h, 'Carbs (g a day)', carbs), field(h, 'Fat (g a day)', fat), field(h, `Goal weight (${lb ? 'lb' : 'kg'})`, weight)),
      h('p', { class: 'muted small' }, 'Leave a box empty to turn that goal off.'), h('button', { class: 'primary', type: 'submit' }, 'Save goals'), msg)),
    goalsCard(c, g.goals, () => load(), { edit: true }),
    ownRecordsCard(c));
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

// Opens cards that already exist in a dialog, so a tile can stay small and lose nothing.
const sheet = (c, title, ...cards) => openModal(c, 'progress-sheet', title, ...cards).classList.add('p-sheet');

// A small line of weekly or daily values, with no axes.
function spark(values) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 32');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'p-spark');
  svg.setAttribute('aria-hidden', 'true');
  const lo = Math.min(...values); const span = Math.max(...values) - lo || 1;
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', values.map((v, i) => `${i ? 'L' : 'M'}${((i / Math.max(1, values.length - 1)) * 100).toFixed(1)} ${(29 - ((v - lo) / span) * 26).toFixed(1)}`).join(''));
  svg.append(path);
  return svg;
}

// One tile: a name, a big value, a line under it. It opens `open`.
function statTile(h, label, open, value, sub, extra = null, cls = '') {
  return h('button', { type: 'button', class: `card p-tile ${cls}`, onclick: open },
    h('span', { class: 'p-tile-head' }, h('strong', {}, label), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›')),
    h('span', { class: 'p-value num' }, value), h('span', { class: 'small muted' }, sub), extra);
}

// How many goals are reached or on pace. The weekly workouts goal counts too.
export function goalsOnTrack(goals, weekly, now = new Date()) {
  const rows = goals.map((g) => g.state !== 'behind');
  // Monday is the first day: by day n of the week, n-1 sevenths of the goal should be done.
  if (weekly?.goal) rows.push(weekly.thisWeek / weekly.goal >= ((now.getDay() + 6) % 7) / 7);
  return { on: rows.filter(Boolean).length, of: rows.length };
}

// Fitness: training load, the two load gauges, then a grid of small tiles. Each tile opens the full card.
export async function viewProgress(c, { open = null } = {}) {
  const { h } = c;
  const body = h('div', { class: 'stack page-stack prog fitness-page' }, skeleton(h, 'page'));
  c.shell(h('div', {}, h('h1', {}, 'Progress'), homeTabs(c, '/progress'), c.sides(body)));
  let d;
  try { d = await c.api(`/api/progress?today=${todayIso()}`); } catch (e) { return c.showError(body, e); }
  const closeSheets = () => document.querySelectorAll('dialog[open]').forEach((x) => x.close());
  const reload = (again = null) => { closeSheets(); viewProgress(c, { open: again }); };
  const week = (w) => `${Number(w.start.slice(5, 7))}/${Number(w.start.slice(8))}`;
  const trend = (label, key, fmt) => {
    const have = d.recovery.filter((w) => w[key] != null);
    return have.length < 2 ? null : h('tr', {}, h('td', {}, label), h('td', { class: 'r' }, fmt(have[have.length - 1][key])), h('td', { class: 'r muted' }, fmt(have.reduce((s, w) => s + w[key], 0) / have.length)));
  };
  const recoveryCard = () => {
    const rows = [trend('Sleep a night', 'sleep_s', (v) => { const m = Math.round(v / 60); return `${Math.floor(m / 60)}h ${pad(m % 60)}m`; }), trend('Resting heart rate', 'resting_hr', (v) => `${Math.round(v)} bpm`), trend('HRV', 'hrv', (v) => `${Math.round(v)} ms`),
      trend('Training a week', 'training_s', (v) => `${(v / 3600).toFixed(1)} h`)].filter(Boolean);
    return h('div', { class: 'card stack' }, h('h2', {}, 'Recovery trends'),
      rows.length ? [h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { class: 'r' }, 'Latest week'), h('th', { class: 'r' }, '12-week average'))), h('tbody', {}, rows)),
        d.recovery.filter((w) => w.sleep_s != null).length > 1
          ? c.barChart(d.recovery.map((w) => (w.sleep_s || 0) / 3600), { dates: d.recovery.map((w) => w.start), labels: d.recovery.map((w, i) => (i % 3 === 2 ? week(w) : '')), height: 90, highlightLast: true, y: 'Sleep (hours)', x: 'Week starting' })
          : null]
        : h('p', { class: 'muted' }, 'Sync sleep, resting heart rate or HRV to compare them with your training.'),
      h('p', { class: 'muted small' }, 'Only you can see these.'));
  };

  // This week's hours against your usual.
  const l = d.load;
  const word = loadWords(l);
  const hours = (s) => `${Math.round((s / 3600) * 10) / 10} h`;
  const hero = h('button', { type: 'button', class: 'card p-tile p-hero dk dk-plum', onclick: () => sheet(c, 'Training load', loadCard(c, l)) },
    h('span', { class: 'p-tile-head' }, h('strong', {}, 'Training load'), h('span', { class: `badge ${word.tone}` }, word.word)),
    h('span', { class: 'p-value big num' }, hours(l.recent_s)),
    h('span', { class: 'small muted' }, l.usual_s > 0 ? `last 7 days, usually ${hours(l.usual_s)}` : 'last 7 days'));

  const goalCount = goalsOnTrack(d.goals, d.weekly);
  const openGoals = () => sheet(c, 'Goals', goalsCard(c, d.goals, () => reload('goals'), { weekly: d.weekly }));
  const goalsRow = h('button', { type: 'button', class: 'card p-tile p-wide', onclick: openGoals },
    h('span', { class: 'p-tile-head' }, h('strong', {}, 'Goals'), h('span', { class: 'small muted' }, goalCount.of ? `${goalCount.on} of ${goalCount.of} on track ›` : 'Set a goal ›')));

  const series = d.fitness;
  const now = series.at(-1);
  const form = now ? Math.round(now.fitness - now.fatigue) : 0;
  const enough = series.length >= 14;
  const fitness = statTile(h, 'Fitness', () => sheet(c, 'Fitness and fatigue', fitnessCard(c, series)),
    enough ? String(Math.round(now.fitness)) : '–', enough ? `Form ${form > 0 ? '+' : ''}${form}` : 'needs a few weeks', enough ? spark(series.slice(-90).map((x) => x.fitness)) : null);

  // The rest fill in as their data arrives.
  const slot = () => h('div', { class: 'p-slot' });
  const zones = slot(); const races = h('div', { class: 'p-pair' }); const heart = h('div', { class: 'p-pair' }); const efficiency = slot();
  const fillZones = (value, sub, bar = null) => c.fill(zones, statTile(h, 'Zones', () => sheet(c, 'Heart rate zones', zonesCard(c, () => reload())), value, sub, bar));
  fillZones('…', 'last 4 weeks');
  c.api(`/api/zones-weekly?today=${todayIso()}`).then((z) => {
    const total = [0, 0, 0, 0, 0];
    for (const w of z.weeks.slice(-4)) w.zones.forEach((s, i) => { total[i] += s; });
    const sum = total.reduce((a, b) => a + b, 0);
    if (!z.max || !sum) return fillZones('–', 'no heart rate yet');
    const easy = (total[0] + total[1] + total[2]) / sum; // zones 1 to 3, as the full card counts it
    const bar = h('span', { class: 'zone-bar', role: 'img', 'aria-label': `${Math.round(easy * 100)} percent in zones 1 to 3` },
      total.map((s, i) => { if (!s) return null; const part = h('span', { class: `z${i + 1}` }); part.style.width = `${((s / sum) * 100).toFixed(1)}%`; return part; }));
    fillZones(easy >= 0.75 ? 'Easy' : easy >= 0.6 ? 'Balanced' : 'Hard', 'mostly, last 4 weeks', bar);
  }).catch(() => zones.remove());

  const openRaces = () => sheet(c, 'Race predictor', predictCard(c));
  c.api(`/api/predict?today=${todayIso()}`).then((p) => {
    if (!p.predictions.length) return c.fill(races, statTile(h, 'Race predictor', openRaces, '–', 'run 3 km outdoors to see it', null, 'p-wide'));
    c.fill(races, p.predictions.map((x) => statTile(h, x.label.replace('Half marathon', 'Half'), openRaces, clock(x.seconds), 'predicted')));
  }).catch(() => races.remove());

  const openHeart = () => sheet(c, 'Resting heart rate and HRV', baselinesCard(c));
  c.api(`/api/baselines?today=${todayIso()}`).then((b) => {
    const latest = (list) => (list.length ? String(Math.round(list.at(-1).value)) : '–');
    c.fill(heart, statTile(h, 'Resting HR', openHeart, latest(b.resting_hr), 'bpm'), statTile(h, 'HRV', openHeart, latest(b.hrv), 'ms'));
  }).catch(() => heart.remove());

  const lb = c.mi();
  const weight = statTile(h, 'Weight', () => sheet(c, 'Weight', weightCard(c, d.weight)),
    d.weight.latest ? (d.weight.latest * (lb ? 2.20462 : 1)).toFixed(1) : '–', d.weight.latest ? (lb ? 'lb' : 'kg') : 'no readings yet');

  const fillEfficiency = (value, sub) => c.fill(efficiency, statTile(h, 'Efficiency', () => sheet(c, 'Efficiency and sleep', trendsCard(c), recoveryCard()), value, sub));
  fillEfficiency('…', 'running pace');
  c.api(`/api/trends?today=${todayIso()}`).then((t) => {
    const last = t.efficiency.at(-1);
    if (!last) return fillEfficiency('–', 'needs more runs');
    fillEfficiency(clock(lb ? last.pace_s_per_km * 1.609344 : last.pace_s_per_km), `per ${lb ? 'mi' : 'km'} at ${last.avg_hr} bpm`);
  }).catch(() => fillEfficiency('–', 'not available'));

  const off = d.timeOff.length;
  const rest = h('button', { type: 'button', class: 'card p-tile p-wide', onclick: () => sheet(c, 'Rest, illness and injury', timeOffCard(c, d.timeOff, () => reload())) },
    h('span', { class: 'p-tile-head' }, h('strong', {}, 'Rest, illness and injury'), h('span', { class: 'small muted' }, off ? `${count(off, 'entry', 'entries')} ›` : 'Add days off ›')));

  c.fill(body, hero, loadCards(c),
    h('div', { class: 'p-grid' }, fitness, zones, races, heart, weight, efficiency),
    goalsRow, rest);
  if (open === 'goals') openGoals();
}

export function emailCard(c, notify, save) {
  const { h } = c;
  const box = (key, label) => h('label', { class: 'radio' }, h('input', { type: 'checkbox', name: key, checked: notify[key] }), label);
  const f = h('form', { class: 'card stack', onsubmit: async (e) => {
    e.preventDefault();
    const patch = Object.fromEntries(['syncAlert', 'weekly', 'monthly'].map((k) => [k, f.elements[k].checked]));
    await save({ notify: patch });
    Object.assign(notify, patch);
  } }, h('h2', {}, 'Emails'),
    box('syncAlert', 'Tell me if Garmin or my iPhone Shortcut stops syncing'),
    box('weekly', 'Weekly recap, on Mondays'),
    box('monthly', 'Monthly recap'),
    h('p', { class: 'muted small' }, 'Recaps contain training totals only. Needs email to be set up by your admin.'),
    h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Save changes')));
  return f;
}
