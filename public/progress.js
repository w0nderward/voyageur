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
const LEVEL = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SESSION = { rest: '😴', easy: '🏃', long: '🛣️', tempo: '⏱️', intervals: '⚡', race: '🏁' };
const weekday = (date) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

function weekList(c, week) {
  const { h } = c;
  const today = todayIso();
  return h('ul', { class: 'plan-week' }, week.days.map((d) => h('li', { class: [d.type === 'rest' ? 'rest' : '', d.date === today ? 'today' : ''].join(' ').trim() || null },
    h('span', { class: 'plan-icon', 'aria-hidden': 'true' }, SESSION[d.type]),
    h('div', { class: 'grow' }, h('div', { class: 'tiny muted' }, `${weekday(d.date)}${d.date === today ? ' · Today' : ''}`), h('strong', {}, d.title), h('div', { class: 'small muted' }, d.detail),
      d.done_m ? h('div', { class: 'small' }, `✅ Ran ${c.fmtDist(d.done_m, 1)}`) : null))));
}

// Why the plan looks the way it does.
function basis(c, race, plan) {
  const { h } = c;
  const a = plan.assessment;
  const recent = a.weekly_km ? `${c.fmtDist(a.weekly_km * 1000, 0)} a week over the last 4 weeks, longest run ${c.fmtDist(a.longest_km * 1000, 1)}` : 'no runs in the last 4 weeks';
  return h('div', { class: 'small' },
    h('div', {}, h('strong', {}, plan.auto ? `Automatic: ${LEVEL[plan.level]}. ` : `${LEVEL[plan.level]}. `), `Recent running: ${recent}.`, !plan.auto && a.suggested !== plan.level ? ` That suggests ${LEVEL[a.suggested].toLowerCase()}.` : ''),
    a.based_on ? h('div', {}, `Your ${c.fmtDist(a.based_on.distance_m, 1)} in ${clock(a.based_on.time_s)} (${c.fmtDate(a.based_on.date)}) points to about ${clock(a.based_on.predicted_s)} for this race.${a.older ? ' It is more than six months old.' : ''}`)
      : h('div', {}, race.goal_s ? 'No outdoor run of 3 km or more to compare with, so paces come from your goal.' : 'Add a goal time or record an outdoor run of 3 km or more to get paces.'),
    a.goal ? h('div', {}, `Your goal looks ${a.goal}.`, a.goal === 'very ambitious' ? ' Training paces follow your current form instead.' : '') : null);
}

function planView(c, race, plan) {
  const { h } = c;
  const today = todayIso();
  const found = plan.weeks.findIndex((w) => w.days.some((d) => d.date === today));
  const current = plan.weeks[Math.max(0, found)];
  const total = (w) => `${c.fmtDist(w.volume_m, 0)}${w.done_m ? ` · ${c.fmtDist(w.done_m, 0)} done` : ''}`;
  return h('div', { class: 'stack plan' },
    basis(c, race, plan),
    plan.startsLater ? h('p', { class: 'small muted' }, 'The plan covers the last 24 weeks. Until then, keep running comfortably.') : null,
    plan.short ? h('p', { class: 'small' }, 'There is not much time to build up fully. Treat the race as a steady effort.') : null,
    h('h3', {}, found < 0 ? `First week, from ${c.fmtDate(current.start)}` : 'This week', h('span', { class: 'muted small' }, ` ${PHASE[current.phase]} · ${total(current)}`)),
    weekList(c, current),
    h('details', {}, h('summary', {}, `All ${plan.weeks.length} week${plan.weeks.length === 1 ? '' : 's'}`),
      plan.weeks.map((w) => {
        const inside = h('div', {});
        // Filled when first opened: a long plan has well over a hundred days.
        return h('details', { class: 'plan-more', ontoggle: (e) => { if (e.target.open && !inside.firstChild) inside.append(weekList(c, w)); } },
          h('summary', {}, `${c.fmtDate(w.start)} · ${PHASE[w.phase]} · ${total(w)}`), inside);
      })),
    h('div', { class: 'row' }, h('a', { class: 'btn', href: `/api/races/calendar.ics?race=${race.n}`, download: 'voyageur-training-plan.ics' }, '📅 Add to calendar')),
    h('details', {}, h('summary', { class: 'small' }, 'How to add it on iPhone or Android'),
      h('p', { class: 'small' }, h('strong', {}, 'iPhone: '), 'tap Add to calendar in Safari, open the file, then choose Add All.'),
      h('p', { class: 'small' }, h('strong', {}, 'Android (Google Calendar): '), 'download the file, then on calendar.google.com open Settings, Import & export, and import it.'),
      h('p', { class: 'small' }, 'The file is a copy: it does not change when your plan does. For a calendar that stays up to date, create a ', h('a', { href: '/profile', onclick: c.nav }, 'calendar feed on your Profile'), ' and subscribe to it. Google Calendar can only subscribe if your server is reachable from the internet.')),
    h('p', { class: 'small muted' }, 'A general guide, not coaching or medical advice. Move days around to suit your week, and rest if something hurts.'));
}

function racesCard(c, races, reload) {
  const { h } = c;
  const msg = h('div', { role: 'alert' });
  const plain = races.map(({ name, date, distance_m, goal_s, level, days, long_day }) => ({ name, date, distance_m, goal_s, level, days, long_day }));
  const save = async (list) => { try { await c.api('/api/races', { method: 'PUT', body: { races: list } }); reload(); } catch (e) { c.showError(msg, e); } };
  const name = h('input', { type: 'text', maxlength: 80, required: true });
  const date = h('input', { type: 'date', required: true });
  const dist = h('select', {}, RACE.map(([label, m]) => h('option', { value: m }, label)));
  const goal = h('input', { type: 'text', placeholder: 'h:mm:ss (optional)' });
  const choices = (r = {}, onchange = null) => {
    const level = h('select', { onchange }, [['auto', 'Automatic'], ...Object.entries(LEVEL)].map(([v, l]) => h('option', { value: v, selected: v === (r.level || 'auto') }, l)));
    const days = h('select', { onchange }, [['', 'Suit the level'], ...[3, 4, 5, 6].map((n) => [n, `${n} days`])].map(([v, l]) => h('option', { value: v, selected: String(v) === String(r.days || '') }, l)));
    const longDay = h('select', { onchange }, WEEKDAYS.map((l, v) => h('option', { value: v, selected: v === (r.long_day ?? 6) }, l)));
    return { fields: [field(h, 'Level', level), field(h, 'Running days', days), field(h, 'Long run day', longDay)], read: () => ({ level: level.value, days: days.value ? Number(days.value) : null, long_day: Number(longDay.value) }) };
  };
  const added = choices();
  return h('div', { class: 'card stack' }, h('h2', {}, 'Race planner'),
    races.length ? races.map((r, i) => {
      const unit = c.mi() ? 1609.344 : 1000;
      const per = r.goal_s ? Math.round(r.goal_s / (r.distance_m / unit)) : null;
      return h('div', { class: 'goal' },
        h('div', { class: 'row' }, h('strong', { class: 'grow' }, r.name),
          h('button', { class: 'quiet', 'aria-label': 'Delete race', onclick: () => { if (confirm(`Delete ${r.name}?`)) save(plain.filter((_, k) => k !== i)); } }, '✕')),
        h('div', { class: 'small' }, `${c.fmtDate(r.date)} · ${c.fmtDist(r.distance_m, 1)} · `, h('strong', {}, r.daysLeft > 0 ? `${r.daysLeft} days to go` : r.daysLeft === 0 ? 'Race day' : 'Finished')),
        per ? h('div', { class: 'small muted' }, `Goal ${clock(r.goal_s)}, which is ${clock(per)} per ${c.mi() ? 'mile' : 'km'}.`) : null,
        r.daysLeft >= 0 ? [c.barChart(r.weeks.map((w) => w.run_m / unit), { labels: r.weeks.map((w) => String(Number(w.start.slice(8)))), height: 90, highlightLast: true, y: `Distance run (${c.mi() ? 'mi' : 'km'})`, x: 'Week starting (day of month)' }),
          h('div', { class: 'small muted' }, 'Running per week, last 8 weeks')] : null,
        r.plan ? (() => {
          const set = choices(r, () => save(plain.map((x, k) => (k === i ? { ...x, ...set.read() } : x))));
          return [h('h3', {}, 'Training plan'), h('div', { class: 'form-grid' }, set.fields), planView(c, r, r.plan)];
        })() : null);
    }) : h('p', { class: 'muted' }, 'Add a race to get a countdown and watch your weekly running build up to it.'),
    h('details', {}, h('summary', {}, 'Add a race'), h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      let goalS = null;
      if (goal.value.trim()) {
        const p = goal.value.trim().split(':').map(Number);
        goalS = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : NaN;
        if (!Number.isFinite(goalS)) return c.showError(msg, new Error('Write the goal time as h:mm:ss or mm:ss'));
      }
      save([...plain, { name: name.value, date: date.value, distance_m: Number(dist.value), goal_s: goalS, ...added.read() }]);
    } }, h('div', { class: 'form-grid' }, field(h, 'Race', name), field(h, 'Date', date), field(h, 'Distance', dist), field(h, 'Goal time', goal), added.fields),
    h('button', { class: 'primary', type: 'submit' }, 'Add race'))), msg);
}

const LOAD = {
  spike: ['err', 'Big jump', 'The last 7 days are well above your recent weeks. An easier day or two lowers the strain.'],
  steady: ['ok', 'Steady', 'The last 7 days are in line with your recent weeks.'],
  light: ['', 'Light week', 'Less than half your recent weekly time. Fine if you meant it as rest.'],
  unknown: ['', 'Not enough history', 'A few more weeks of training are needed before comparing.'],
};

const KIND = { rest: 'Rest', illness: 'Illness', injury: 'Injury' };
const todayIso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Every goal is entered here, on the Profile page.
// Records the person types in, with the workout found for each.
export function ownRecordsCard(c) {
  const { h, nav } = c;
  const box = h('div', { class: 'card stack own-records' }, h('h2', {}, 'Your records'));
  const lb = () => c.mi();
  const unit = () => (c.mi() ? 1609.344 : 1000);
  const KINDS = [...RACE.map(([label], i) => [`race:${['5k', '10k', 'half', 'marathon'][i]}`, `${label} time`]),
    ...['run', 'ride', 'walk', 'hike', 'swim'].map((s) => [`distance:${s}`, `Longest ${c.sports[s].toLowerCase()}`]), ['duration:', 'Longest session'], ['lift:', 'A lift']];
  const say = (r) => (r.kind === 'race' || r.kind === 'duration' ? clock(r.value) : r.kind === 'distance' ? c.fmtDist(r.value, 2)
    : `${Math.round((lb() ? r.value * 2.20462 : r.value) * 10) / 10} ${lb() ? 'lb' : 'kg'} × ${r.reps}`);
  const title = (r) => (r.kind === 'lift' ? r.exercise : KINDS.find(([k]) => k === `${r.kind}:${r.key || ''}`)?.[1]);
  const load = async () => {
    let list;
    try { list = (await c.api('/api/own-records')).records; } catch (e) { return c.showError(box, e); }
    const msg = h('div', { role: 'alert' });
    const save = async (next) => { try { await c.api('/api/own-records', { method: 'PUT', body: { records: next.map(({ match, ...r }) => r) } }); load(); } catch (e) { c.showError(msg, e); } };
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
    c.fill(box, h('h2', {}, 'Your records'),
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
      c.barChart(l.weeks.map((w) => w.duration_s / 3600), { labels: l.weeks.map((w, i) => (i % 3 === 2 ? week(w) : '')), height: 110, highlightLast: true, y: 'Training time (hours)', x: 'Week starting' }),
      h('p', { class: 'muted small' }, 'Hours per week. A simple guide based on time only, not medical advice.')),
    h('div', { class: 'card stack' }, h('h2', {}, 'Recovery trends'),
      rows.length ? [h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { class: 'r' }, 'Latest week'), h('th', { class: 'r' }, '12-week average'))), h('tbody', {}, rows)),
        ...[['sleep_s', 'Sleep (hours)', 3600], ['resting_hr', 'Resting heart rate (bpm)', 1], ['hrv', 'HRV (ms)', 1]].filter(([k]) => d.recovery.filter((w) => w[k] != null).length > 1)
          .map(([k, label, scale]) => h('div', {}, c.barChart(d.recovery.map((w) => (w[k] || 0) / scale), { labels: d.recovery.map((w, i) => (i % 3 === 2 ? week(w) : '')), height: 90, highlightLast: true, y: label, x: 'Week starting' })))]
        : h('p', { class: 'muted' }, 'Sync sleep, resting heart rate or HRV to compare them with your training.'),
      h('p', { class: 'muted small' }, 'Only you can see these.')));
}

export async function viewRecords(c) {
  const { h, nav } = c;
  const body = h('div', { class: 'stack page-stack' }, h('p', { class: 'muted' }, 'Loading…'));
  c.shell(h('div', {}, h('div', { class: 'page-title' }, h('p', { class: 'eyebrow' }, 'Your personal bests'), h('h1', {}, 'Records')), homeTabs(c, '/records'), body));
  let d;
  try { d = await c.api('/api/records'); } catch (e) { return c.showError(body, e); }
  const r = d.records;
  // A record opens its workout, or the strength log entry. One typed in with no match opens Profile.
  const hrefOf = (x) => (x.activity || x.id ? `/activities/${x.activity || x.id}` : x.session ? `/strength?session=${x.session}` : '/profile');
  const when = (x) => [x.date ? c.fmtDate(x.date) : '', x.own ? 'entered by you' : ''].filter(Boolean).join(' · ');
  const rec = (label, x, value, group = '') => (x ? h('a', { class: 'card tile link', 'data-group': group, href: hrefOf(x), onclick: nav }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), h('div', { class: 'delta' }, when(x))) : null);
  const tiles = [...r.longest.map((x) => rec(`Longest ${c.sports[x.sport].toLowerCase()}`, x, c.fmtDist(x.value, x.sport === 'swim' ? 2 : 1), x.sport === 'run' ? 'run' : '')),
    rec('Longest strength session', r.longestStrength, clock(r.longestStrength?.value || 0), 'strength'),
    rec('Longest session', r.longestTime, clock(r.longestTime?.value || 0)), rec('Most climbing', r.mostClimb, c.fmtElev(r.mostClimb?.value))].filter(Boolean);
  const link = (x, cls, ...kids) => h('a', { class: cls, href: hrefOf(x), onclick: nav }, ...kids);
  const time = (e) => [e.estimated ? h('span', { class: 'approx', title: 'Estimated' }, '≈') : null, clock(e.time_s)];
  const lb = c.mi();
  const weight = (kg) => `${Math.round(lb ? kg * 2.20462 : kg).toLocaleString('en-US')} ${lb ? 'lb' : 'kg'}`;
  // The watch's recording of that day if there is one, otherwise the entry in the strength log.
  const lift = (label, x, value) => (x ? h('li', {}, h('a', { href: hrefOf(x), onclick: nav },
    h('div', { class: 'grow' }, h('div', {}, label), h('div', { class: 'tiny muted' }, when(x))), h('strong', { class: 'num' }, value), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›'))) : null);
  // One line per lift; its records open on tap. Only the most trained show at first.
  const SHOWN = 6;
  const liftRow = (x) => h('details', { class: 'lift-row' },
    h('summary', {}, h('span', { class: 'name' }, x.exercise), h('strong', { class: 'num' }, x.heaviest ? `${weight(x.heaviest.value)} × ${x.heaviest.reps}` : x.reps ? `${x.reps.value} reps` : '')),
    h('ul', { class: 'dash-records' },
      lift('Heaviest', x.heaviest, x.heaviest ? `${weight(x.heaviest.value)} × ${x.heaviest.reps}` : ''),
      lift('One-rep max', x.oneRm, x.oneRm ? `${x.oneRm.estimated ? '≈' : ''}${weight(x.oneRm.value)}` : ''),
      lift('Most volume', x.volume, x.volume ? weight(x.volume.value) : ''),
      lift('Most reps', x.reps, x.reps ? `${x.reps.value}` : '')),
    h('div', { class: 'tiny muted' }, x.sessions ? `${x.sessions} session${x.sessions === 1 ? '' : 's'}` : ''));
  const rest = d.lifts.slice(SHOWN);
  const more = rest.length ? h('button', { type: 'button', class: 'quiet', onclick: () => more.replaceWith(...rest.map(liftRow)) }, `Show all ${d.lifts.length} lifts`) : null;
  const lifts = d.lifts.length ? h('div', { class: 'card stack lift-records' }, h('h2', {}, 'Strength records'),
    h('div', {}, d.lifts.slice(0, SHOWN).map(liftRow), more),
    h('p', { class: 'muted tiny' }, 'Tap a lift for its records. ≈ is estimated from sets of up to 12 reps; volume is sets × reps × weight in one session.'))
    : h('div', { class: 'card stack' }, h('h2', {}, 'Strength records'), h('p', { class: 'muted small' }, 'Sync a strength workout from Garmin, or log your lifts, to see records for each exercise.'), h('div', {}, h('a', { href: '/strength', onclick: nav }, 'Open the strength log')));
  const earned = d.achievements.filter((a) => a.date).sort((a, b) => a.date.localeCompare(b.date));
  const coming = d.achievements.filter((a) => !a.date && a.progress > 0);
  // Each part of the page says which choices of the switch it belongs to.
  const part = (groups, el) => { if (el) el.dataset.group = groups; return el; };
  const races = r.races.length ? h('div', { class: 'stack' }, h('h2', {}, 'Race distances'),
    h('div', { class: 'card race-list' }, r.races.map((x) => h('div', { class: 'race' },
      link(x.fastest, 'race-row', h('div', { class: 'grow' }, h('h3', {}, x.label), h('div', { class: 'small muted' }, when(x.fastest) || 'entered by you')),
        h('span', { class: 'race-best' }, time(x.fastest)), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›')),
      x.count ? h('div', { class: 'tiny muted race-meta' }, `${x.count.toLocaleString('en-US')} run${x.count === 1 ? '' : 's'} · `, link(x.first, '', `first on ${c.fmtDate(x.first.date)}`)) : null,
      x.byYear.length > 1 ? h('div', { class: 'race-years' }, [...x.byYear].reverse().map((y) => link(y, y.time_s === x.fastest.time_s ? 'best' : '', h('span', {}, String(y.year)), h('strong', {}, time(y))))) : null))),
    h('p', { class: 'muted small' }, 'Tap a time to open that run. ≈ is estimated from the average pace of a longer run.')) : null;
  const longest = h('div', { class: 'grid tiles' }, tiles);
  const note = h('p', { class: 'muted small' }, tiles.length ? 'Treadmill and other indoor cardio is left out. Add records from before your watch under Profile.'
    : 'No records yet. Sync some workouts, or add your own records under Profile.');
  const achievements = h('div', { class: 'card stack' }, h('h2', {}, `Achievements (${earned.length})`),
    h('div', { class: 'badges' }, [...earned].reverse().map((a) => h(a.id ? 'a' : 'div', { class: 'medal', href: a.id ? `/activities/${a.id}` : null, onclick: a.id ? nav : null }, h('span', { 'aria-hidden': 'true' }, '🏅'), h('strong', {}, a.title), h('span', { class: 'small muted' }, c.fmtDate(a.date))))),
    coming.length ? [h('h3', {}, 'Coming up'), coming.sort((a, b) => b.progress - a.progress).slice(0, 4).map((a) => h('div', { class: 'goal' }, h('div', { class: 'small' }, `${a.title} · ${Math.floor(a.progress * 100)}%`), bar(h, a.progress)))] : null);
  const parts = [part('run', races), longest, part('', note), part('strength', lifts), part('', achievements)].filter(Boolean);
  const choices = [['all', 'All'], ['run', 'Running'], ['strength', 'Strength']];
  const buttons = choices.map(([key, label]) => h('button', { type: 'button', onclick: () => pick(key) }, label));
  const pick = (key) => {
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(choices[i][0] === key)));
    for (const el of parts) el.hidden = key !== 'all' && el !== longest && el.dataset.group !== key;
    let shown = 0;
    for (const tile of longest.children) { tile.hidden = key !== 'all' && tile.dataset.group !== key; shown += tile.hidden ? 0 : 1; }
    longest.hidden = !shown;
  };
  pick('all');
  c.fill(body, h('div', { class: 'switch wide', role: 'group', 'aria-label': 'Show records for' }, buttons), parts);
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
