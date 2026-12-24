// The training plan: the race, today's workout, every week, and the choices that shape it.
import { framed, tidy } from './axes.js';
import { skeleton } from './skeleton.js';
import { count } from './format.js';
import { openModal } from './scores.js';
const pad = (n) => String(n).padStart(2, '0');
const clock = (sec) => { const s = Math.round(sec); const h = Math.floor(s / 3600); return h ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`; };
const DAY_MS = 86400_000;
const todayIso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (date, n) => todayIso(new Date(new Date(`${date}T12:00:00`).getTime() + n * DAY_MS));
const dayOf = (date) => (new Date(`${date}T12:00:00`).getDay() + 6) % 7; // Monday is 0
const nextMonday = () => { const t = todayIso(); return addDays(t, 7 - dayOf(t)); };
const RACE = [['5K', 5000], ['10K', 10000], ['Half marathon', 21097.5], ['Marathon', 42195]];
const PHASE = { build: 'Build', easier: 'Easier week', taper: 'Taper', race: 'Race week', earlier: 'Earlier' };
const LEVEL = { novice1: 'Novice 1', novice2: 'Novice 2', intermediate1: 'Intermediate 1', intermediate2: 'Intermediate 2', advanced1: 'Advanced 1', advanced2: 'Advanced 2' };
const LEVEL_HELP = { novice1: 'first race, gentle build', novice2: 'raced before, a bit more', intermediate1: 'endurance based', intermediate2: 'a little more mileage', advanced1: 'one day of speedwork', advanced2: 'two days of speedwork' };
const LEGACY = { beginner: 'novice1', intermediate: 'intermediate1', advanced: 'advanced1' };
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const LONG_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const EFFORT = [[1, '😌', 'Very easy'], [2, '🙂', 'Easy'], [3, '😐', 'About right'], [4, '😓', 'Hard'], [5, '🥵', 'Very hard']];
const EXTRA = [['rest', 'Full rest', 'rest'], ['strength', 'Strength', 'str'], ['elliptical', 'Elliptical', 'ellip'], ['bike', 'Bike', 'bike'], ['row', 'Rowing', 'row'], ['swim', 'Swim', 'swim'], ['mobility', 'Mobility', 'mob']];
const without = (o, key) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => k !== key));
const SESSION = { rest: '😴', strength: '🏋️', elliptical: '🚶', bike: '🚴', row: '🚣', swim: '🏊', mobility: '🧘', cross: '🚴', easy: '🏃', long: '🛣️', tempo: '⏱️', intervals: '⚡', race: '🏁' };
const STATUS = { done: ['ok', '✅ Done'], short: ['', '🟡 Short'], moved: ['ok', '↔️ Done on another day'], missed: ['err', '❌ Missed'], skipped: ['', '⏭️ Skipped'], off: ['', '🛌 Time off'], today: ['', '📍 Today'] };
const weekday = (date) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const field = (h, label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
const fields = ['name', 'date', 'distance_m', 'goal_s', 'priority', 'cross_days', 'effort', 'level', 'days', 'run_days', 'long_day', 'start', 'built', 'kept', 'moves', 'notes', 'edits', 'skips', 'marks', 'extras'];
const plain = (r) => Object.fromEntries(fields.filter((k) => r[k] != null).map((k) => [k, r[k]]));
let chosen = null;

// Asks for a day, with the days of the session's own week as quick picks. Resolves to a date, or null.
function askDay(c, { title, hint, from, min, max, first }) {
  const { h } = c;
  return new Promise((resolve) => {
    const monday = addDays(from, -dayOf(from));
    const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
    if (first) week.sort((a, b) => (b === first) - (a === first) || 0);
    const input = h('input', { type: 'date', min, max, value: first && first >= min ? first : '' });
    const finish = (value) => { popup.close(value || ''); };
    const popup = h('dialog', { class: 'modal', 'aria-labelledby': 'ask-day', onclose: () => { resolve(popup.returnValue || null); popup.remove(); }, onclick: (e) => { if (e.target === popup) finish(''); } },
      h('div', { class: 'stack' }, h('div', { class: 'modal-head' }, h('h2', { id: 'ask-day' }, title), h('button', { type: 'button', class: 'quiet', 'aria-label': 'Close', onclick: () => finish('') }, '✕')),
        hint ? h('p', { class: 'small muted' }, hint) : null,
        h('div', { class: 'day-picks' }, week.map((d) => h('button', { type: 'button', disabled: d < min || d > max || d === from, class: d === first ? 'primary' : '', onclick: () => finish(d) }, d === first ? `${weekday(d)} (freed)` : weekday(d)))),
        field(h, 'Or another day', input),
        h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { type: 'button', onclick: () => finish('') }, 'Cancel'), h('button', { type: 'button', class: 'primary', onclick: () => finish(input.value) }, 'Choose this day'))));
    document.body.append(popup);
    popup.showModal();
  });
}

// A question with named answers. Resolves to the answer's key, or null.
function askChoice(c, { title, text, options }) {
  const { h } = c;
  return new Promise((resolve) => {
    const popup = h('dialog', { class: 'modal', 'aria-labelledby': 'ask-choice', onclose: () => { resolve(popup.returnValue || null); popup.remove(); } },
      h('div', { class: 'stack' }, h('h2', { id: 'ask-choice' }, title), h('p', {}, text),
        h('div', { class: 'row wrap' }, options.map(([key, label, cls]) => h('button', { type: 'button', class: cls || '', onclick: () => popup.close(key) }, label)), h('button', { type: 'button', onclick: () => popup.close('') }, 'Cancel'))));
    document.body.append(popup);
    popup.showModal();
  });
}

// Planned and actual distance for each week, side by side. Weeks still to come show only the plan.
// Runs planned in the next week where the forecast looks rough. Only when weather is turned on in Profile.
function weatherHeadsUp(c, plan, today) {
  if (!c.settings().homeWeather) return null;
  const { h } = c;
  const card = h('div', { class: 'card stack', hidden: true });
  c.api('/api/weather/week').then((r) => {
    if (!r.enabled || !r.days) return;
    const planned = new Map(plan.weeks.flatMap((w) => w.days).filter((d) => d.type !== 'rest' && d.date >= today && d.status !== 'skipped').map((d) => [d.date, d]));
    const temp = (x) => (c.mi() ? `${Math.round(x * 1.8 + 32)} °F` : `${Math.round(x)} °C`);
    const notes = r.days.filter((w) => planned.has(w.date)).flatMap((w) => {
      const why = [];
      if (w.rain_pct >= 60 || (w.code != null && w.code >= 95)) why.push(w.code >= 95 ? 'thunderstorms' : `${w.rain_pct}% chance of rain`);
      if (w.high_c != null && w.high_c >= 29) why.push(`hot, ${temp(w.high_c)}`);
      if (w.high_c != null && w.high_c <= -5) why.push(`very cold, ${temp(w.high_c)}`);
      if (w.wind_kmh >= 40) why.push(`windy, ${c.mi() ? Math.round(w.wind_kmh / 1.609) + ' mph' : Math.round(w.wind_kmh) + ' km/h'}`);
      return why.length ? [{ d: planned.get(w.date), why }] : [];
    });
    if (!notes.length) return;
    card.hidden = false;
    c.fill(card, h('h2', {}, '🌦️ Weather heads-up'),
      notes.map(({ d, why }) => h('p', { class: 'small' }, h('strong', {}, `${weekday(d.date)}: ${d.title}`), ` · ${why.join(', ')}`)),
      h('p', { class: 'tiny muted' }, 'Near where you last recorded a route. You can move a run from the week below.'));
  }).catch(() => {});
  return card;
}

function planVsActual(c, weeks, unit, today) {
  const { h } = c;
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); n.append(...kids); return n; };
  const w = window.innerWidth <= 640 ? 360 : 600;
  const height = 150;
  const pad = { l: 4, r: 4, t: 8, b: 6 };
  const planned = weeks.map((x) => x.volume_m / unit);
  const ran = weeks.map((x) => (x.done_m == null ? null : x.done_m / unit));
  const max = Math.max(1, ...planned, ...ran.map((v) => v || 0));
  const bw = (w - pad.l - pad.r) / Math.max(1, weeks.length);
  const y = (v) => pad.t + (height - pad.t - pad.b) * (1 - v / max);
  const svg = el('svg', { class: 'chart', viewBox: `0 0 ${w} ${height}`, role: 'img', 'aria-label': 'Planned and actual distance for each week' });
  weeks.forEach((wk, i) => {
    const x0 = pad.l + i * bw;
    const half = Math.max(1, bw * 0.38);
    const tip = `Week of ${wk.start}: planned ${tidy(planned[i])}${ran[i] != null ? `, ran ${tidy(ran[i])}` : ''}`;
    svg.append(el('rect', { class: 'pb-plan', x: x0 + bw * 0.1, y: y(planned[i]), width: half, height: Math.max(0, y(0) - y(planned[i])) }, el('title', {}, tip)));
    if (ran[i] != null) svg.append(el('rect', { class: 'pb-done', x: x0 + bw * 0.1 + half, y: y(ran[i]), width: half, height: Math.max(0, y(0) - y(ran[i])) }, el('title', {}, tip)));
  });
  const first = weeks[0]?.start;
  const last = weeks[weeks.length - 1]?.start;
  const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}` : '');
  const past = weeks.filter((x) => x.done_m != null && x.volume_m > 0 && x.start <= today);
  const hit = past.filter((x) => x.done_m >= x.volume_m * 0.8).length;
  return h('div', { class: 'stack' },
    framed(h, svg, { y: `Distance (${c.mi() ? 'mi' : 'km'})`, x: 'Week starting (month/day)', yTicks: [max, max / 2, 0].map(tidy), xTicks: [first, weeks[Math.floor(weeks.length / 2)]?.start, last].map(md) }),
    h('div', { class: 'small row wrap' }, h('span', {}, h('span', { class: 'swatch pb-plan-sw' }), ' Planned'), h('span', {}, h('span', { class: 'swatch pb-done-sw' }), ' Ran')),
    past.length ? h('p', { class: 'small muted' }, `You reached at least 80% of the plan in ${hit} of ${count(past.length, 'week')} so far.`) : null);
}

// Type a different goal time to see the pace it needs and how it compares with your current form.
function whatIfCard(c, race, plan) {
  const { h } = c;
  const unitM = c.mi() ? 1609.344 : 1000;
  const input = h('input', { type: 'text', placeholder: 'h:mm:ss', value: race.goal_s ? clock(race.goal_s) : '', 'aria-label': 'Goal time to try' });
  const out = h('div', { class: 'small stack' });
  const parse = (v) => { const p = v.trim().split(':').map(Number); if (p.some((n) => !Number.isFinite(n))) return NaN; return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : NaN; };
  const draw = () => {
    const goal = parse(input.value);
    if (!Number.isFinite(goal) || goal < 600) return out.replaceChildren(h('p', { class: 'muted' }, 'Write a time as h:mm:ss.'));
    const pace = goal / (race.distance_m / unitM);
    const now = plan.assessment.based_on?.predicted_s;
    const lines = [h('div', {}, `${clock(goal)} needs ${clock(Math.round(pace))} per ${c.mi() ? 'mile' : 'km'}.`)];
    if (now) {
      const gap = (now - goal) / now;
      lines.push(h('div', {}, gap <= 0 ? `Your recent running already points to ${clock(now)}, so this is within reach.` : `Your recent running points to ${clock(now)}. This is ${Math.round(gap * 100)}% faster, ${gap <= 0.05 ? 'a stretch' : 'very ambitious'}.`));
    }
    out.replaceChildren(...lines);
  };
  input.addEventListener('input', draw);
  draw();
  return h('div', { class: 'card stack' }, h('h2', {}, 'What if?'), h('p', { class: 'small muted' }, 'Try another goal time. Nothing is changed.'), input, out);
}

// Easy, tempo and race paces on a hot day or on a treadmill. These are rough guides, not exact.
function conditionsCard(c, plan) {
  const { h } = c;
  const mi = c.mi();
  const temp = h('input', { type: 'number', inputmode: 'decimal', placeholder: `Temperature (°${mi ? 'F' : 'C'})`, 'aria-label': 'Temperature' });
  const tread = h('input', { type: 'checkbox' });
  const out = h('div', { class: 'small stack' });
  const per = (s) => { const v = Math.round(s * (mi ? 1609.344 / 1000 : 1)); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };
  const draw = () => {
    const raw = Number(temp.value);
    const f = temp.value === '' ? null : mi ? raw : raw * 1.8 + 32;
    // Roughly 1.5 seconds per mile slower for each degree F above 60, rising in the heat.
    const slow = f == null || f <= 60 ? 0 : (f - 60) * (f > 80 ? 2.5 : 1.5);
    const add = (slow / 1609.344) * 1000; // seconds per km
    const rows = [['Easy', `${per(plan.paces.easy[0] + add)}–${per(plan.paces.easy[1] + add)}`], ['Tempo', per(plan.paces.tempo + add)], ['Intervals', per(plan.paces.interval + add)], ['Race pace', per(plan.paces.race + add)]];
    out.replaceChildren(h('table', { class: 'list' }, h('tbody', {}, rows.map(([l, v]) => h('tr', {}, h('td', {}, l), h('td', { class: 'r' }, `${v} /${mi ? 'mi' : 'km'}`))))),
      ...[slow ? h('p', { class: 'muted' }, `About ${Math.round(slow)} seconds per mile slower than in cool weather. Run by effort, drink more, and ease off in high humidity.`) : null,
      tread.checked ? h('p', { class: 'muted' }, 'On a treadmill, set a 1% incline to match outdoor effort. Keep the pace the same, and expect to run a little slower in a warm room.') : null].filter(Boolean));
  };
  temp.addEventListener('input', draw);
  tread.addEventListener('change', draw);
  draw();
  return h('div', { class: 'card stack' }, h('h2', {}, 'Hot day or treadmill?'), h('div', { class: 'row wrap' }, temp, h('label', { class: 'small' }, tread, ' Treadmill')), out);
}

function basis(c, race, plan) {
  const { h } = c;
  const a = plan.assessment;
  const recent = a.weekly_km ? `${c.fmtDist(a.weekly_km * 1000, 0)} a week over the 4 weeks before the plan was built, longest run ${c.fmtDist(a.longest_km * 1000, 1)}` : 'no runs in the 4 weeks before the plan was built';
  return h('div', { class: 'small stack' },
    h('div', {}, h('strong', {}, plan.auto ? `Automatic: ${LEVEL[plan.level]}. ` : `${LEVEL[plan.level]}. `), `Recent running: ${recent}.`, !plan.auto && a.suggested !== plan.level ? ` That suggests ${LEVEL[a.suggested].toLowerCase()}.` : ''),
    a.weekly_year ? h('div', {}, `Running per week: ${c.fmtDist(a.weekly_km * 1000, 0)} over the last 4 weeks, ${c.fmtDist(a.weekly_12w * 1000, 0)} over 12 weeks and ${c.fmtDist(a.weekly_year * 1000, 0)} over the past year. Your best 4 weeks averaged ${c.fmtDist(a.peak_weekly_km * 1000, 0)}.`) : null,
    a.layoff ? h('div', { class: 'warn' }, '🔁 You have run much less lately than earlier this year. The plan starts gently, about half of your best recent weeks, then builds back faster than it would for a new runner.') : null,
    a.based_on ? h('div', {}, `Your ${c.fmtDist(a.based_on.distance_m, 1)} in ${clock(a.based_on.time_s)} (${c.fmtDate(a.based_on.date)}) points to about ${clock(a.based_on.predicted_s)} for this race.${a.older ? ' It is more than six months old.' : ''}`)
      : h('div', {}, race.goal_s ? 'No outdoor run of 3 km or more to compare with, so paces come from your goal.' : 'Add a goal time or record an outdoor run of 3 km or more to get paces.'),
    a.goal ? h('div', {}, `Your goal looks ${a.goal}.`, a.goal === 'very ambitious' ? ' Training paces follow your current form instead.' : '') : null,
    h('div', { class: 'muted' }, `Built on ${c.fmtDate(plan.built)}. The plan stays as it is until you rebuild it.`));
}

export async function viewPlan(c) {
  const { h } = c;
  const body = h('div', { class: 'stack page-stack prog plan-page' }, skeleton(h, 'page'));
  c.shell(h('div', {}, h('div', { class: 'section-title page-title' }, h('h1', {}, 'Training plan')), body));
  let ready = null;
  const load = async () => {
    let d;
    try { d = await c.api(`/api/progress?today=${todayIso()}`); } catch (e) { return c.showError(body, e); }
    ready = d.ready;
    draw(d.races);
  };
  const msg = h('div', { role: 'alert' });
  let sheets = {};
  let sheet = null; // { key, popup }
  const shut = () => { const s = sheet; sheet = null; s?.popup.close(); s?.popup.remove(); };
  const openSheet = (key) => {
    shut();
    const made = sheets[key]?.();
    if (!made) { body.append(msg); return; }
    const popup = openModal(c, 'plan-sheet', made[0], ...made[1], msg);
    popup.classList.add('pl-sheet');
    popup.addEventListener('close', () => { if (sheet?.popup === popup) { sheet = null; body.append(msg); } });
    sheet = { key, popup };
  };
  const send = async (url, method, payload) => {
    try {
      await c.api(url, { method, body: payload });
      const key = sheet?.key;
      shut();
      msg.replaceChildren();
      await load();
      if (key) openSheet(key);
    } catch (e) { c.showError(msg, e); }
  };
  const edit = (race, set) => send(`/api/races/plan?today=${todayIso()}`, 'POST', { n: race.n, set });

  function draw(races) {
    const ahead = races.filter((r) => r.daysLeft >= 0 && r.plan);
    // B races are tune-ups inside the plan for the main race, so they have no plan page of their own.
    const upcoming = ahead.some((r) => r.priority !== 'B') ? ahead.filter((r) => r.priority !== 'B') : ahead;
    const race = upcoming.find((r) => r.n === chosen) || upcoming[0];
    sheets = {};
    c.fill(body, race ? raceBlock(race, races, upcoming) : emptyState(races), race ? null : addRace(races), msg, race ? null : predictions());
  }

  // With no race to plan for, what you could run today.
  function predictions() {
    const box = h('div', { class: 'stack' });
    c.api(`/api/predict?today=${todayIso()}`).then((p) => {
      if (!p.predictions.length) return;
      c.fill(box, h('h2', { class: 'section-title' }, 'What you could run today'), h('div', { class: 'p-grid' }, p.predictions.map((x) => h('div', { class: 'card' }, h('div', { class: 'small muted' }, x.label), h('div', { class: 'p-value num' }, clock(Math.round(x.seconds))), h('div', { class: 'tiny muted' }, 'predicted')))));
    }).catch(() => { /* optional */ });
    return box;
  }

  function emptyState(races) {
    return h('div', { class: 'card stack lead-tile dk dk-plum' }, h('h2', {}, 'No race yet'),
      h('p', { class: 'muted' }, races.length ? 'Your races have passed. Add the next one below.' : 'Add a race below. Voyageur builds a day-by-day plan from your recent running, your records and your goal time, and checks it off as you run.'));
  }

  function raceBlock(race, all, upcoming) {
    const plan = race.plan;
    const unit = c.mi() ? 1609.344 : 1000;
    const today = todayIso();
    const days = plan.weeks.flatMap((w) => w.days);
    const list = days.filter((d) => d.type !== 'rest');
    const set = (patch) => edit(race, { extras: race.extras, moves: race.moves, skips: race.skips, edits: race.edits, marks: race.marks, notes: race.notes, effort: race.effort, ...patch });
    const raceDay = race.date;
    const earliest = today;
    const latest = addDays(raceDay, -1);

    const toggle = (key, orig, on) => set({ [key]: on ? [...new Set([...(race[key] || []), orig])] : (race[key] || []).filter((x) => x !== orig) });
    const reset = (d) => {
      const without = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => k !== d.orig));
      set({ moves: without(race.moves), edits: without(race.edits), skips: (race.skips || []).filter((x) => x !== d.orig), marks: (race.marks || []).filter((x) => x !== d.orig) });
    };
    const change = (d, by) => {
      const next = Math.max(1000, Math.round((d.distance_m + by * unit) / 100) * 100);
      set({ edits: { ...race.edits, [d.orig]: next } });
    };
    const move = async (d) => {
      const date = await askDay(c, { title: `Move ${d.title}`, hint: 'Choose a day from today until the day before the race.', from: d.date, min: earliest, max: latest });
      if (!date || date === d.date) return;
      const here = list.find((x) => x.date === date && x.orig !== d.orig && !x.skipped && x.type !== 'race');
      const moves = { ...race.moves, [d.orig]: date };
      if (!here) return set({ moves });
      const answer = await askChoice(c, { title: `${weekday(date)} already has a workout`, text: `${here.title} is planned that day. Move it to another day, or keep both on ${weekday(date)}?`, options: [['move', 'Move it', 'primary'], ['keep', 'Keep it there']] });
      if (!answer) return;
      if (answer === 'keep') return set({ moves });
      const other = await askDay(c, { title: `Move ${here.title}`, hint: `${weekday(d.date)} is free now.`, from: here.date, min: earliest, max: latest, first: d.date });
      if (!other || other === here.date) return;
      set({ moves: { ...moves, [here.orig]: other } });
    };

    // A short note on one workout, kept with the plan. It shows on the plan and in the calendar.
    const noteEditor = (d) => {
      const box = h('input', { type: 'text', maxlength: 160, value: d.note || '', placeholder: 'Add a note, e.g. “hilly route”', 'aria-label': `Note for ${d.title}` });
      const save = () => { const notes = { ...(race.notes || {}) }; const v = box.value.trim(); if (v) notes[d.orig] = v; else delete notes[d.orig]; set({ notes }); };
      return h('div', { class: 'row', style: 'margin-top:.5rem' }, box, h('button', { type: 'button', onclick: save }, 'Save note'));
    };

    const sessionRow = (d) => {
      const [cls, label] = STATUS[d.status] || [];
      const open = d.type !== 'rest' && d.type !== 'race' && !d.kept;
      const planned = d.type !== 'rest' ? c.fmtDist(d.distance_m, 1) : null;
      const touched = d.moved || d.edited || d.skipped || d.marked;
      return h('li', { class: ['plan-day', d.type === 'rest' && (!d.extra || d.extra === 'rest') ? 'rest' : '', d.date === today ? 'today' : '', d.skipped ? 'skipped' : '', d.before ? 'before' : ''].join(' ').trim() },
        h('span', { class: 'plan-icon', 'aria-hidden': 'true' }, SESSION[d.extra] || (d.cross ? SESSION.cross : SESSION[d.type])),
        h('div', { class: 'grow' },
          h('div', { class: 'tiny muted' }, `${weekday(d.date)}${d.date === today ? ' · Today' : ''}${d.moved ? ` · moved from ${weekday(d.orig)}` : ''}`),
          h('strong', {}, d.title), d.edited ? h('span', { class: 'tiny muted' }, ` (planned ${c.fmtDist(d.generated_m, 1)})`) : null,
          h('div', { class: 'small muted' }, d.detail),
          d.note ? h('div', { class: 'small note' }, `📝 ${d.note}`) : null,
          d.warn ? h('div', { class: 'small warn' }, `⚠️ ${d.warn}`) : null,
          d.outside ? h('div', { class: 'small warn' }, '⚠️ Quite different from the plan. Build up gradually.') : null,
          d.done_m && d.status !== 'skipped' ? h('div', { class: 'small' }, `🏃 Ran ${c.fmtDist(d.done_m, 1)}`) : null,
          label ? h('span', { class: `badge ${cls}` }, label) : null,
          ['done', 'moved', 'short'].includes(d.status) && d.type !== 'rest' && !d.kept ? h('div', { class: 'row wrap small', role: 'group', 'aria-label': 'How did it feel?' }, h('span', { class: 'muted' }, 'How did it feel?'),
            EFFORT.map(([n, face, word]) => h('button', { type: 'button', class: `chip${d.effort === n ? ' on' : ''}`, 'aria-pressed': String(d.effort === n), title: word, 'aria-label': word, onclick: () => set({ effort: d.effort === n ? without(race.effort, d.orig) : { ...(race.effort || {}), [d.orig]: n } }) }, face))) : null,
          d.type === 'rest' && d.date >= today && !d.before && d.date < raceDay ? h('select', { class: 'pl-extra', 'aria-label': `What to do on ${weekday(d.date)}`, onchange: (e) => set({ extras: { ...(race.extras || {}), [d.date]: e.target.value } }) },
            d.extra ? null : h('option', { value: '', selected: true, disabled: true }, 'Cross-training'), EXTRA.map(([v, label]) => h('option', { value: v, selected: d.extra === v }, label))) : null,
          open && (d.date >= today || d.status === 'missed') ? h('details', { class: 'plan-actions' }, h('summary', { class: 'small' }, 'Change'),
            h('div', { class: 'row wrap' },
              d.date >= today ? h('button', { type: 'button', onclick: () => move(d) }, 'Move…') : null,
              d.date >= today && !d.skipped ? [h('button', { type: 'button', 'aria-label': 'Shorter', onclick: () => change(d, -1) }, `− 1 ${c.mi() ? 'mi' : 'km'}`), h('span', { class: 'small' }, planned), h('button', { type: 'button', 'aria-label': 'Longer', onclick: () => change(d, 1) }, `+ 1 ${c.mi() ? 'mi' : 'km'}`)] : null,
              h('button', { type: 'button', onclick: () => toggle('skips', d.orig, !d.skipped) }, d.skipped ? 'Include again' : 'Skip'),
              d.status !== 'done' || d.marked ? h('button', { type: 'button', onclick: () => toggle('marks', d.orig, !d.marked) }, d.marked ? 'Undo done' : 'Mark done') : null,
              touched ? h('button', { type: 'button', class: 'quiet', onclick: () => reset(d) }, 'Reset') : null),
            noteEditor(d)) : null));
    };
    const weekList = (w) => h('ul', { class: 'plan-week' }, w.days.map(sessionRow));
    const total = (w) => `${c.fmtDist(w.volume_m, 0)} planned${w.done_m ? ` · ${c.fmtDist(w.done_m, 0)} run` : ''}`;

    const found = plan.weeks.findIndex((w) => w.days.some((d) => d.date === today));
    const current = plan.weeks[Math.max(0, found)];
    const ahead = list.find((d) => d.date >= today && !d.skipped && d.status !== 'done');
    const todays = list.filter((d) => d.date === today);

    const stat = (label, value, note) => h('div', {}, h('span', {}, label), h('strong', { class: 'num' }, value), h('span', {}, note));
    const perUnit = c.mi() ? '/mi' : '/km';
    const gap = race.goal_s && plan.forecast ? Math.round(((plan.forecast.time_s - race.goal_s) / plan.forecast.time_s) * 100) : null;
    const header = h('section', { class: 'card pl-hero' },
      upcoming.length > 1 ? h('select', { 'aria-label': 'Race', onchange: (e) => { chosen = Number(e.target.value); draw(all); } }, upcoming.map((r) => h('option', { value: r.n, selected: r.n === race.n }, r.name))) : null,
      h('div', { class: 'pl-kicker' }, `${upcoming.length > 1 ? '' : `${race.name} · `}${c.fmtDate(race.date)} · ${c.fmtDist(race.distance_m, 1)}`),
      h('div', { class: 'pl-count' }, race.daysLeft === 0 ? h('strong', {}, 'Race day') : [h('strong', { class: 'num' }, String(race.daysLeft)), h('span', {}, `${race.daysLeft === 1 ? 'day' : 'days'} to go`)]),
      race.goal_s || plan.forecast ? h('div', { class: 'pl-stats' },
        race.goal_s ? stat('Goal', clock(race.goal_s), `${clock(Math.round(race.goal_s / (race.distance_m / unit)))} ${perUnit}`) : null,
        plan.forecast ? stat('Forecast', clock(plan.forecast.time_s), gap == null ? `from ${plan.forecast.source}` : gap > 0 ? `${gap}% to find` : 'beats your goal') : null) : null,
      plan.startsLater ? h('p', {}, `The plan starts ${c.fmtDate(plan.start)}. Until then, keep running comfortably.`) : null,
      plan.short ? h('p', {}, 'There is not much time to build up fully. Treat the race as a steady effort.') : null,
      plan.warnings.map((t) => h('p', {}, `⚠️ ${t}`)),
      plan.shoeWarning ? h('p', {}, `👟 Your ${plan.shoeWarning.name} will pass ${c.fmtDist(plan.shoeWarning.limit_m, 0)} ${plan.shoeWarning.text}${plan.shoeWarning.before_race ? ', before the race' : ''}. Run a pair in for a couple of weeks before race day rather than starting new shoes on the day.`) : null);

    const badge = (d) => (STATUS[d.status] && d.status !== 'today' ? h('span', { class: `badge ${STATUS[d.status][0]}` }, STATUS[d.status][1]) : null);
    const offToday = todays.length ? null : days.find((d) => d.date === today && d.type === 'rest' && !d.before);
    const shownDays = todays.length ? todays : offToday ? [offToday] : ahead ? [ahead] : [];
    const workout = h('section', { class: 'card stack pl-today' },
      h('div', { class: 'pl-head' }, h('h2', {}, todays.length || offToday ? 'Today' : ahead ? 'Next workout' : 'No more workouts'), shownDays.length === 1 ? badge(shownDays[0]) : null),
      shownDays.map((d) => h('div', { class: 'stack' },
        h('div', { class: 'pl-title' }, d.title, d.date !== today ? h('span', { class: 'small muted' }, ` · ${weekday(d.date)}`) : null),
        shownDays.length > 1 ? badge(d) : null,
        d.note ? h('p', { class: 'small note' }, `📝 ${d.note}`) : null,
        d.steps?.length > 1 ? h('ol', { class: 'pl-steps' }, d.steps.map((s) => h('li', { class: /warm|cool/i.test(s.label) ? '' : 'main' }, h('strong', {}, s.label), h('span', { class: 'small muted' }, s.text)))) : h('p', { class: 'small muted' }, d.detail),
        d.date === today && ready?.level === 'low' && ['tempo', 'intervals', 'long'].includes(d.type) && !d.status.match(/^(done|moved|short)$/) ? h('p', { class: 'small warn' }, `⚠️ Readiness is low today (${ready.score} out of 100). A hard session can wait: consider an easy run, or move it to tomorrow.`) : null,
        d.type === 'rest' && ahead ? h('p', { class: 'small muted' }, `Next run: ${ahead.title}, ${weekday(ahead.date)}.`) : null,
        d.type !== 'rest' && race.n !== undefined ? h('a', { class: 'btn pl-fit', href: `/api/races/workout.fit?race=${race.n}&date=${d.date}&today=${todayIso()}`, download: `voyageur-${d.date}.fit`, title: 'Copy it to the GARMIN/NewFiles folder on your watch over USB' }, 'Download Garmin workout file') : null)));

    const cu = plan.catchUp;
    const KIND_WORD = { illness: ' for illness', injury: ' for injury' };
    const catching = !cu ? null : h('div', { class: 'card stack' }, h('h2', {}, '🧭 Catching up'),
      cu.easeBack ? h('p', { class: 'small' }, `Welcome back after ${count(cu.easeBack.away, 'day')} off${KIND_WORD[cu.easeBack.kind] || ''}. Keep your next ${count(cu.easeBack.runs, 'run')} easy, and skip any tempo or interval session until then.`) : null,
      cu.suggestions.map((x) => h('div', { class: 'row wrap' }, h('div', { class: 'grow small' }, h('strong', {}, `${weekday(x.date)}: ${x.title}`), h('div', { class: 'muted' }, x.text)),
        x.action === 'move' ? h('button', { type: 'button', onclick: () => set({ moves: { ...race.moves, [x.orig]: x.to } }) }, `Move to ${weekday(x.to)}`) : h('button', { type: 'button', onclick: () => toggle('skips', x.orig, true) }, 'Skip it'))),
      cu.effort ? h('p', { class: 'small' }, `${cu.effort.kind === 'ease' ? '🥵' : '😌'} ${cu.effort.text}`) : null,
      cu.illness ? h('p', { class: cu.illness.level === 'warn' ? 'small warn' : 'small' }, `${cu.illness.level === 'warn' ? '🤒' : '👀'} ${cu.illness.text}`) : null,
      cu.ramp ? h('p', { class: 'small warn' }, `📈 The last 7 days (${c.fmtDist(cu.ramp.last_km * 1000, 0)}) were ${cu.ramp.percent}% above your usual week (${c.fmtDist(cu.ramp.avg_km * 1000, 0)}). A jump like that raises the chance of injury, so keep the next few days easy.`) : null,
      cu.rebuild ? h('div', { class: 'stack' }, h('p', { class: 'small' }, cu.rebuild.text),
        h('button', { type: 'button', onclick: () => { if (confirm('Rebuild the plan from today? Your moves, skips and changed distances from today on are cleared. Past weeks stay.')) send(`/api/races/plan?today=${todayIso()}`, 'POST', { n: race.n, set: { start: today }, rebuild: 'future' }); } }, 'Rebuild from today')) : null,
      h('p', { class: 'tiny muted' }, 'Missed miles are never added on top. Suggestions only.'));

    const addTuneUp = (x) => send('/api/races', 'PUT', { races: [...all.map(plain), { name: `${x.label} tune-up`, date: x.date, distance_m: x.distance_m, goal_s: x.target_s, priority: 'B' }] });
    const tune = plan.tuneUps?.length ? h('div', { class: 'card stack' }, h('h2', {}, 'Tune-up races'),
      h('p', { class: 'small muted' }, 'A shorter race on the way checks your fitness and your goal pace. The times are what would match your goal.'),
      plan.tuneUps.map((x) => h('div', { class: 'row wrap' }, h('div', { class: 'grow small' }, h('strong', {}, `${x.label} · ${c.fmtDate(x.date)}`),
        x.target_s ? h('div', { class: 'muted' }, `On track for your goal: about ${clock(x.target_s)}`) : null,
        x.result ? h('div', {}, `🏁 You ran ${clock(x.result.time_s)} (${c.fmtDate(x.result.date)}), which points to about ${clock(x.result.predicted_s)} for ${race.name}.`) : null),
        x.planned ? h('span', { class: 'badge ok' }, 'In your plan') : h('button', { type: 'button', onclick: () => addTuneUp(x) }, 'Add to plan')))) : null;

    const rp = plan.racePlan;
    let style = 'even';
    const splitBody = h('div', {});
    const drawSplits = () => splitBody.replaceChildren(h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, rp.unit === 'mi' ? 'Mile' : 'Km'), h('th', { class: 'r' }, 'Time'))),
      h('tbody', {}, rp.marks.map((m) => h('tr', {}, h('td', {}, `${m.at}`), h('td', { class: 'r' }, clock({ even: m.even_s, negative: m.negative_s, careful: m.careful_s }[style])))))));
    if (rp) drawSplits();
    const raceDayCard = !rp ? null : h('details', { class: 'card stack' }, h('summary', {}, h('strong', {}, `Race day plan · goal ${clock(rp.goal_s)}`)),
      h('p', { class: 'small' }, `Even pace is ${clock(rp.pace_s)} per ${rp.unit === 'mi' ? 'mile' : 'km'}.`),
      h('div', { class: 'row' }, h('select', { 'aria-label': 'Pacing style', onchange: (e) => { style = e.target.value; drawSplits(); } },
        h('option', { value: 'even' }, 'Even pace'), h('option', { value: 'negative' }, 'Second half about 2% faster'), h('option', { value: 'careful' }, 'Careful start: first third 3% slower'))),
      splitBody,
      rp.fuel.length ? h('p', { class: 'small' }, `⛽ Fuel at about ${rp.fuel.map((f) => `${f.minutes} min (${rp.unit} ${f.at})`).join(', ')}, with the gels or chews you have already tried in training. Sip water at the aid stations.`) : h('p', { class: 'small muted' }, 'A race this short needs no fuel on the way. Sip water if you want.'),
      h('strong', { class: 'small' }, 'Race week checklist'), h('ul', { class: 'small' }, rp.checklist.map((t) => h('li', {}, t))));

    const whatIf = whatIfCard(c, race, plan);
    const conditions = plan.paces ? conditionsCard(c, plan) : null;

    const weeks = plan.weeks.filter((w) => w.phase !== 'earlier' || w.volume_m);
    const chart = h('div', { class: 'card stack' }, h('h2', {}, 'Weekly distance'),
      c.barChart(weeks.map((w) => w.volume_m / unit), { labels: weeks.map((w, i) => (i % 2 === 0 ? `${Number(w.start.slice(5, 7))}/${Number(w.start.slice(8))}` : '')), height: 130, highlightLast: false, y: `Planned distance (${c.mi() ? 'mi' : 'km'})`, x: 'Week starting (month/day)' }),
      h('p', { class: 'small muted' }, 'Gentle build, an easier week every fourth week, then a taper. The last bar is race week.'));
    const versus = h('div', { class: 'card stack' }, h('h2', {}, 'Plan vs what you ran'), planVsActual(c, weeks, unit, today), plan.adherence ? h('p', { class: 'small' }, `✅ You have done about ${plan.adherence.percent}% of the workouts planned so far${plan.adherence.last4 ? `, ${plan.adherence.last4.percent}% over the last 4 weeks` : ''}.`) : null);
    const every = () => h('div', { class: 'card stack' }, h('h2', {}, 'Week by week'), weeks.map((w) => {
      const inside = h('div', {});
      // Filled when first opened: a long plan has well over a hundred days.
      return h('details', { class: 'plan-more', ontoggle: (e) => { if (e.target.open && !inside.firstChild) inside.append(weekList(w)); } }, h('summary', {}, `${c.fmtDate(w.start)} · ${w.label || PHASE[w.phase]} · ${total(w)}`), inside);
    }));

    const short = { easy: 'easy', long: 'long', tempo: 'tempo', intervals: 'int', race: 'race', rest: 'rest' };
    const strip = h('div', { class: 'pl-week' }, current.days.map((d) => {
      const run = d.type !== 'rest';
      const done = ['done', 'moved'].includes(d.status);
      const value = run ? String(Math.round((d.distance_m / unit) * 10) / 10) : '–';
      return h('button', { type: 'button', class: ['pl-day', d.date === today ? 'on' : '', done ? 'ran' : '', d.skipped ? 'skipped' : ''].join(' ').trim(), 'aria-label': `${weekday(d.date)}: ${d.title}${done ? ', done' : ''}`, onclick: () => openSheet(`day:${d.date}`) },
        h('span', {}, new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' })), h('strong', { class: 'num' }, value), h('span', {}, d.extra ? EXTRA.find(([v]) => v === d.extra)[2] : d.cross ? 'cross' : short[d.type] || d.type));
    }));
    for (const d of current.days) sheets[`day:${d.date}`] = () => [weekday(d.date), [h('ul', { class: 'plan-week' }, current.days.filter((x) => x.date === d.date).map(sessionRow))]];
    const fill = h('i');
    fill.style.width = `${Math.min(100, current.volume_m ? ((current.done_m || 0) / current.volume_m) * 100 : 0)}%`;
    const thisWeek = h('section', { class: 'card stack' },
      h('div', { class: 'pl-head' }, h('h2', {}, found < 0 ? `First week, from ${c.fmtDate(current.start)}` : 'This week'), h('span', { class: 'small muted' }, `${c.fmtDist(current.done_m || 0, 0)} of ${c.fmtDist(current.volume_m, 0)}`)),
      strip, h('div', { class: 'meter' }, fill),
      h('p', { class: 'small muted' }, `${current.label || PHASE[current.phase]}. Tap a day to see it, move it or skip it.`));

    const next = plan.weeks[Math.max(0, found) + 1];
    const peak = Math.max(...weeks.map((w) => w.volume_m));
    sheets.weeks = () => [`All ${weeks.length} weeks`, [every(), chart, versus]];
    sheets.raceday = () => {
      if (raceDayCard) raceDayCard.open = true;
      return ['Race day', [raceDayCard, pacing(c, race, plan), whatIfCard(c, race, plan), plan.paces ? conditionsCard(c, plan) : null].filter(Boolean)];
    };
    if (tune) sheets.tune = () => ['Tune-up races', [tune]];
    sheets.settings = () => ['Plan settings', [setup(race, plan, earliest), calendar(race), h('div', { class: 'card stack' }, h('h2', {}, 'How it was worked out'), basis(c, race, plan)), addRace(all),
      h('button', { type: 'button', class: 'quiet', onclick: () => { if (confirm(`Delete ${race.name} and its plan?`)) send('/api/races', 'PUT', { races: all.filter((r) => r.n !== race.n).map(plain) }); } }, `Delete ${race.name}`)]];

    const row = (key, title, note) => h('button', { type: 'button', class: 'pl-row', onclick: () => openSheet(key) }, h('span', { class: 'grow' }, h('strong', {}, title), h('span', { class: 'small muted' }, note)), h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'));
    const more = h('section', { class: 'card pl-rows' },
      row('weeks', `All ${weeks.length} weeks`, `${next ? `Next week ${c.fmtDist(next.volume_m, 0)} · ` : ''}peaks at ${c.fmtDist(peak, 0)}`),
      row('raceday', 'Race day', 'Splits, fuel, heat and treadmill paces, what if'),
      tune ? row('tune', 'Tune-up races', plan.tuneUps.map((x) => `${x.label} on ${c.fmtDate(x.date)}`).join(', ')) : null,
      row('settings', 'Plan settings', 'Run days, level, calendar, add a race'));

    return h('div', { class: 'stack page-stack' }, header, workout, weatherHeadsUp(c, plan, today), catching, thisWeek, more);
  }

  function setup(race, plan, earliest) {
    const chosenDays = new Set(plan.run_days);
    let longDay = plan.long_day;
    const monday = nextMonday();
    const maxStart = addDays(race.date, -7);
    let touched = false;
    const start = h('input', { type: 'date', min: earliest, max: maxStart, value: monday <= maxStart ? monday : earliest, onchange: () => { touched = true; } });
    const level = h('select', { 'aria-label': 'Level' }, [['auto', 'Automatic'], ...Object.entries(LEVEL).map(([v, l]) => [v, `${l} (${LEVEL_HELP[v]})`])].map(([v, l]) => h('option', { value: v, selected: v === (LEGACY[race.level] || race.level || 'auto') }, l)));
    const longSel = h('select', { 'aria-label': 'Long run day', onchange: () => { longDay = Number(longSel.value); } });
    const chips = h('div', { class: 'row wrap', role: 'group', 'aria-label': 'Days to run' });
    const result = h('div', { class: 'stack' });
    const drawLong = () => {
      if (!chosenDays.has(longDay)) longDay = Math.max(...chosenDays);
      longSel.replaceChildren(...[...chosenDays].sort((a, b) => a - b).map((v) => h('option', { value: v, selected: v === longDay }, LONG_DAYS[v])));
    };
    const drawChips = () => {
      chips.replaceChildren(...DAYS.map((l, v) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(chosenDays.has(v)), onclick: () => {
        if (chosenDays.has(v)) chosenDays.delete(v); else chosenDays.add(v);
        drawChips(); drawLong();
      } }, l)));
    };
    drawChips(); drawLong();
    const choices = () => ({ level: level.value, run_days: [...chosenDays].sort((a, b) => a - b), long_day: longDay, start: start.value });
    const check = () => {
      if (chosenDays.size < 3 || chosenDays.size > 6) { c.showError(result, new Error('Choose 3 to 6 days to run')); return false; }
      if (!start.value) { c.showError(result, new Error('Choose a start date')); return false; }
      return true;
    };
    // Saves the setup straight away. Moves and edits are saved as they are made, so this is only for the setup.
    const save = () => {
      if (!check()) return;
      const now = choices();
      const same = !touched && now.level === (LEGACY[race.level] || race.level || 'auto') && now.long_day === plan.long_day && now.run_days.join() === plan.run_days.join();
      if (same) return c.fill(result, h('p', { class: 'small' }, 'Nothing to save. Your moves and changes to single workouts are saved as you make them.'));
      const changed = Object.keys(race.moves || {}).length || (race.skips || []).length || Object.keys(race.edits || {}).length;
      if (!confirm(changed ? 'Saving rebuilds the plan from the start date. Your moves, skips and changed distances from then on are cleared. Past weeks stay. Rebuild it?' : 'Saving rebuilds the saved plan from the start date. Past weeks stay. Rebuild it?')) return;
      send(`/api/races/plan?today=${todayIso()}`, 'POST', { n: race.n, set: now, rebuild: 'future' });
    };
    const summary = (s) => `${count(s.weeks, 'week')} · ${count(s.runs_per_week, 'run')} a week · busiest week ${c.fmtDist(s.peak_week_m, 0)} · longest run ${c.fmtDist(s.peak_long_m, 0)} · starts ${c.fmtDate(s.start)}`;
    const preview = async (rebuild) => {
      if (!check()) return;
      let r;
      try { r = await c.api(`/api/races/plan?today=${todayIso()}`, { method: 'POST', body: { n: race.n, set: choices(), rebuild, preview: true } }); } catch (e) { return c.showError(result, e); }
      const apply = (mode) => send(`/api/races/plan?today=${todayIso()}`, 'POST', { n: race.n, set: choices(), rebuild: mode });
      c.fill(result, h('div', { class: 'preview stack' }, h('strong', {}, 'Before'), h('div', { class: 'small' }, summary(r.before)), h('strong', {}, 'After'), h('div', { class: 'small' }, summary(r.after)),
        h('p', { class: 'small muted' }, 'Weeks and workouts before the start date stay as they are, with your results. Moves, skips and changed distances from the start date on are cleared.'),
        h('div', { class: 'row wrap' }, h('button', { type: 'button', class: 'primary', onclick: () => { if (confirm('Rebuild the saved plan from the start date? Your moves, skips and changed distances from then on are cleared. Past weeks stay.')) apply('future'); } }, 'Rebuild the plan'),
          h('button', { type: 'button', onclick: () => { if (confirm('Start over from the start date? Everything planned before it is removed too.')) apply('all'); } }, 'Start over from the start date'),
          h('button', { type: 'button', class: 'quiet', onclick: () => result.replaceChildren() }, 'Cancel'))));
    };
    return h('div', { class: 'card stack' }, h('h2', {}, 'Plan setup'),
      h('p', { class: 'small muted' }, `Plan started ${c.fmtDate(plan.start)}. Change anything here, then check what it does before it is saved.`),
      h('div', { class: 'row wrap' }, field(h, 'Start date', start), h('button', { type: 'button', onclick: () => { start.value = earliest; touched = true; } }, 'Today'), h('button', { type: 'button', onclick: () => { start.value = monday <= maxStart ? monday : earliest; touched = true; } }, 'Next Monday')),
      field(h, 'Level', level), h('div', { class: 'field' }, h('span', {}, 'Days to run (3 to 6)'), chips), field(h, 'Long run day', longSel),
      h('div', { class: 'field' }, h('span', {}, 'Cross-training days (up to 3, saved straight away)'), h('div', { class: 'row wrap', role: 'group', 'aria-label': 'Cross-training days' }, DAYS.map((l, v) => {
        const on = (race.cross_days || []).includes(v);
        const taken = chosenDays.has(v);
        return h('button', { type: 'button', class: 'chip', disabled: taken || (!on && (race.cross_days || []).length >= 3), 'aria-pressed': String(on), onclick: () => edit(race, { cross_days: on ? race.cross_days.filter((x) => x !== v) : [...(race.cross_days || []), v] }) }, l);
      }))),
      h('div', { class: 'row wrap' }, h('button', { type: 'button', class: 'primary', onclick: save }, 'Save plan'), h('button', { type: 'button', onclick: () => preview(undefined) }, 'Preview changes'), h('button', { type: 'button', onclick: () => preview('future') }, 'Regenerate plan')),
      result);
  }

  function calendar(race) {
    return h('div', { class: 'card stack' }, h('h2', {}, 'Calendar'),
      h('div', { class: 'row' }, h('a', { class: 'btn', href: `/api/races/calendar.ics?race=${race.n}&today=${todayIso()}`, download: 'voyageur-training-plan.ics' }, '📅 Add to calendar')),
      h('details', {}, h('summary', { class: 'small' }, 'How to add it on iPhone or Android'),
        h('p', { class: 'small' }, h('strong', {}, 'iPhone: '), 'tap Add to calendar in Safari, open the file, then choose Add All.'),
        h('p', { class: 'small' }, h('strong', {}, 'Android (Google Calendar): '), 'download the file, then on calendar.google.com open Settings, Import & export, and import it.'),
        h('p', { class: 'small' }, 'The file is a copy: it does not change when your plan does. For a calendar that stays up to date, create a ', h('a', { href: '/profile?tab=preferences', onclick: c.nav }, 'calendar feed in Preferences'), ' and subscribe to it. Moved workouts update there, and skipped ones disappear.')),
      h('p', { class: 'small muted' }, 'A general guide, not coaching or medical advice. Rest if something hurts.'));
  }

  function addRace(races) {
    const name = h('input', { type: 'text', maxlength: 80, required: true });
    const date = h('input', { type: 'date', required: true, min: addDays(todayIso(), 14) });
    // Distance and importance are rows of buttons; each group keeps the chosen value.
    const pills = (label, options) => {
      const el = h('div', { class: 'p-pills', role: 'group', 'aria-label': label });
      el.value = String(options[0][0]);
      el.append(...options.map(([v, text]) => h('button', { type: 'button', 'aria-pressed': String(String(v) === el.value), onclick: (e) => { el.value = String(v); el.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } }, text)));
      return el;
    };
    const dist = pills('Distance', RACE.map(([label, m]) => [m, label]));
    const goal = h('input', { type: 'text', placeholder: 'h:mm:ss' });
    const priority = pills('Importance', [['A', 'A race (main goal)'], ['B', 'B race (tune-up)']]);
    return h('div', { class: 'card stack' }, h('h2', {}, 'Add a race'), h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault();
      let goalS = null;
      if (goal.value.trim()) {
        const p = goal.value.trim().split(':').map(Number);
        goalS = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : NaN;
        if (!Number.isFinite(goalS)) return c.showError(msg, new Error('Write the goal time as h:mm:ss or mm:ss'));
      }
      const first = nextMonday();
      const race = { name: name.value, date: date.value, distance_m: Number(dist.value), goal_s: goalS, priority: priority.value, ...(date.value >= addDays(first, 14) ? { start: first } : {}) };
      chosen = races.length;
      await send('/api/races', 'PUT', { races: [...races.map(plain), race] });
    } }, h('div', { class: 'form-grid' }, field(h, 'Race', name), field(h, 'Date', date), field(h, 'Goal time (optional)', goal)),
    h('div', { class: 'small muted' }, 'Distance'), dist, h('div', { class: 'small muted' }, 'Importance'), priority,
    h('button', { class: 'primary', type: 'submit' }, 'Add race')));
  }

  load();
}

// A short look at the plan for the side of the activity screen.
export function planGlance(c, side) {
  const { h } = c;
  const p = side.plan;
  if (!p) return h('div', { class: 'card stack' }, h('h2', {}, 'Training plan'), h('p', { class: 'small muted' }, 'Add a race to get a day-by-day plan.'), h('a', { class: 'btn', href: '/plan', onclick: c.nav }, 'Open the plan'));
  const todays = p.today.filter((d) => d.type !== 'rest');
  return h('div', { class: 'card stack' }, h('h2', {}, 'Training plan'),
    h('div', {}, p.daysLeft === 0 ? h('strong', {}, `Race day: ${p.name}`) : [h('strong', {}, count(p.daysLeft, 'day')), h('span', { class: 'muted' }, ` to ${p.name}`)]),
    todays.length ? todays.map((d) => h('div', { class: 'small' }, `${SESSION[d.type]} Today: ${d.title}`, STATUS[d.status] && d.status !== 'today' ? ` · ${STATUS[d.status][1]}` : '')) : h('div', { class: 'small muted' }, 'No workout today.'),
    p.week.length ? h('ul', { class: 'glance' }, p.week.map((d) => h('li', {}, h('span', { 'aria-hidden': 'true' }, SESSION[d.type]), h('span', { class: 'grow small' }, `${weekday(d.date)} ${d.title}`), STATUS[d.status] && d.status !== 'today' ? h('span', { class: 'small' }, STATUS[d.status][1].slice(0, 2)) : null))) : null,
    h('a', { class: 'small', href: '/plan', onclick: c.nav }, 'Open the plan'));
}

// Race-day pacing: an even pace, and a version that starts a touch easier and finishes a touch faster.
function pacing(c, race, plan) {
  const { h } = c;
  const total = race.goal_s || plan.assessment?.based_on?.predicted_s;
  if (!total || !race.distance_m) return null;
  const unit = c.mi() ? 1609.344 : 1000;
  const name = c.mi() ? 'mi' : 'km';
  const dist = race.distance_m / unit;
  const pace = total / dist;
  const evenAt = (x) => x * pace;
  const negAt = (x) => (x <= dist / 2 ? x * pace * 1.01 : (dist / 2) * pace * 1.01 + (x - dist / 2) * pace * 0.99);
  const step = dist > 25 ? 5 : dist > 10 ? 2 : 1;
  const marks = [];
  for (let x = step; x < dist - 0.01; x += step) marks.push(x);
  marks.push(dist);
  const fmtMark = (x) => (x === dist ? `Finish (${dist.toFixed(1)} ${name})` : `${x} ${name}`);
  return h('div', { class: 'card stack' }, h('h2', {}, 'Race-day pacing'),
    h('p', { class: 'small' }, `${race.goal_s ? 'Goal' : 'Predicted'} ${clock(total)}: an even pace of ${clock(pace)} per ${name}.`),
    h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, 'At'), h('th', { class: 'r' }, 'Even pace'), h('th', { class: 'r' }, 'Easy start'))),
      h('tbody', {}, marks.map((x) => h('tr', {}, h('td', {}, fmtMark(x)), h('td', { class: 'r' }, clock(evenAt(x))), h('td', { class: 'r' }, clock(negAt(x))))))),
    h('p', { class: 'small muted' }, `Easy start: the first half about 1% slower (${clock(pace * 1.01)} per ${name}), the second half about 1% faster (${clock(pace * 0.99)}), same finish time. Practise it on your long runs.`));
}
