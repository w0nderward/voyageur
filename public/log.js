// Strength log and activity photos.
import { activityTabs } from './activities.js';
import { skeleton } from './skeleton.js';

const field = (h, label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const nameKey = (name) => String(name).toLowerCase().replace(/\s+/g, ' ').trim();
const RECENT_DAYS = 91;
const daysAgo = (date) => Math.round((Date.parse(`${today()}T12:00:00`) - Date.parse(`${date}T12:00:00`)) / 86400_000);

// Watches store weights in sixteenths of a kilogram, so 185 lb comes back as 185.05.
const shownWeight = (kg, lb) => {
  const v = lb ? kg * 2.20462 : kg;
  const half = Math.round(v * 2) / 2;
  return Math.abs(v - half) < 0.15 ? half : Math.round(v * 10) / 10;
};
const unitOf = (c) => (c.mi() ? 'lb' : 'kg');
const weightText = (c, kg) => (kg > 0 ? `${shownWeight(kg, c.mi())} ${unitOf(c)}` : 'bodyweight');
const span = (a, b) => (a === b ? String(a) : `${a}–${b}`);
// "25 lb", "25–40 lb", "bodyweight" or "bodyweight to 10 lb".
function weightSpan(c, { kg_min: lo, kg_max: hi, bodyweight }) {
  if (hi === null) return 'bodyweight';
  const lb = c.mi();
  const text = `${span(shownWeight(lo, lb), shownWeight(hi, lb))} ${unitOf(c)}`;
  return bodyweight ? `bodyweight to ${shownWeight(hi, lb)} ${unitOf(c)}` : text;
}
// "Sun, Dec 7", with the year when it isn't this one.
function dayText(date) {
  const d = new Date(`${date}T12:00:00`);
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
}
const shortDay = (date) => {
  const d = new Date(`${date}T12:00:00`);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};

// A session's lines, one per exercise in the order first done: a watch writes a new line for every
// change of weight, so a session of 9 exercises can come back as 23 lines.
export function groupLines(sets) {
  const out = new Map();
  for (const x of sets) {
    const key = nameKey(x.exercise);
    const kg = x.weight_kg > 0 ? x.weight_kg : null;
    const g = out.get(key);
    if (!g) { out.set(key, { exercise: x.exercise, lines: 1, sets: x.sets, reps_min: x.reps, reps_max: x.reps, kg_min: kg, kg_max: kg, bodyweight: kg === null }); continue; }
    g.lines += 1;
    g.sets += x.sets;
    g.reps_min = Math.min(g.reps_min, x.reps);
    g.reps_max = Math.max(g.reps_max, x.reps);
    if (kg === null) g.bodyweight = true;
    else { g.kg_min = g.kg_min === null ? kg : Math.min(g.kg_min, kg); g.kg_max = g.kg_max === null ? kg : Math.max(g.kg_max, kg); }
  }
  return [...out.values()];
}
// "2 × 10 · 25 lb" for one line, "4 sets · 8 reps · 25–40 lb" for several.
function groupText(c, g) {
  if (g.lines === 1) return `${g.sets} × ${g.reps_max} · ${weightSpan(c, g)}`;
  return `${plural(g.sets, 'set')} · ${span(g.reps_min, g.reps_max)} reps · ${weightSpan(c, g)}`;
}
function groupedLines(c, sets) {
  const { h } = c;
  return h('div', { class: 'lift-lines' }, groupLines(sets).map((g) => [h('span', {}, g.exercise), h('span', { class: 'muted' }, groupText(c, g))]));
}

export function liftList(c, s) {
  const { h } = c;
  return [groupedLines(c, s.sets), s.notes ? h('div', { class: 'small muted' }, s.notes) : null];
}

// A small trend of the heaviest set each day, for a row in the exercise list.
function sparkline(c, history) {
  const pts = history.slice(-12).map(([, kg]) => kg);
  if (pts.length < 2) return null;
  const [lo, hi] = [Math.min(...pts), Math.max(...pts)];
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 72 26');
  svg.setAttribute('class', 'spark-mini');
  svg.setAttribute('aria-hidden', 'true');
  const line = document.createElementNS(NS, 'polyline');
  line.setAttribute('points', pts.map((v, i) => `${(2 + (i / (pts.length - 1)) * 68).toFixed(1)},${(hi === lo ? 13 : 22 - ((v - lo) / (hi - lo)) * 18).toFixed(1)}`).join(' '));
  svg.append(line);
  return svg;
}
const bestText = (c, e) => (e.best_kg !== null ? `best ${weightText(c, e.best_kg)}` : e.most_reps !== null ? `most reps ${e.most_reps}` : '');
const exerciseHref = (name) => `/strength?exercise=${encodeURIComponent(name)}`;

// Joining two names keeps the one used most recently.
async function combine(c, from, to, msg) {
  if (!confirm(`Combine ${from} into ${to}? Every session with ${from} will show ${to} instead.`)) return false;
  try { await c.api('/api/strength/rename', { method: 'POST', body: { from, to } }); return true; } catch (x) { c.showError(msg, x); return false; }
}
const KEEP_APART = 'vy.strength.apart';
const keptApart = () => { try { return JSON.parse(localStorage.getItem(KEEP_APART)) || []; } catch { return []; } };
const keepApart = (names) => { try { localStorage.setItem(KEEP_APART, JSON.stringify([...keptApart(), names.map(nameKey).join('|')].slice(-100))); } catch { /* no storage */ } };

export async function viewStrength(c) {
  const name = new URLSearchParams(location.search).get('exercise');
  if (name) return viewExercise(c, name);
  const { h } = c;
  const body = h('div', { class: 'stack page-stack' }, skeleton(h, 'page'));
  c.shell(h('div', {}, h('h1', {}, 'Strength'), activityTabs(c, '/strength'), body));
  let d;
  let library;
  try { [d, library] = await Promise.all([c.api('/api/strength'), c.api('/api/strength/muscles?today=' + localToday()).catch(() => null)]); } catch (e) { return c.showError(body, e); }
  const lb = c.mi();
  const msg = h('div', { role: 'alert' });
  const lines = h('div', { class: 'stack' });
  const rows = [];
  const known = [...new Set([...d.exercises.map((e) => e.exercise), ...(library?.exercises || []).map((e) => e.name)])];
  const names = h('datalist', { id: 'exercise-names' }, known.map((e) => h('option', { value: e })));
  const addLine = (from = {}) => {
    const input = (attrs, value = '') => { const el = h('input', attrs); el.value = value; return el; };
    const row = { exercise: input({ type: 'text', maxlength: 60, list: 'exercise-names', 'aria-label': 'Exercise', placeholder: 'Exercise' }, from.exercise),
      sets: input({ type: 'text', inputmode: 'numeric', 'aria-label': 'Sets', placeholder: 'Sets' }, from.sets),
      reps: input({ type: 'text', inputmode: 'numeric', 'aria-label': 'Reps', placeholder: 'Reps' }, from.reps),
      weight: input({ type: 'text', inputmode: 'decimal', 'aria-label': `Weight in ${lb ? 'lb' : 'kg'}`, placeholder: lb ? 'lb' : 'kg' }, from.weight_kg == null ? '' : shownWeight(from.weight_kg, lb)),
      from };
    rows.push(row);
    lines.append(h('div', { class: 'lift' }, row.exercise, row.sets, row.reps, row.weight));
  };
  let editing = null;
  const title = h('h2', {}, 'Log a session');
  const submit = h('button', { class: 'primary', type: 'submit' }, 'Save session');
  const cancel = h('button', { type: 'button', class: 'quiet', onclick: () => { if (editing) viewStrength(c); else formCard.hidden = true; } }, 'Cancel');
  const date = h('input', { type: 'date', required: true, value: today() });
  const notes = h('input', { type: 'text', maxlength: 500 });
  const save = async (e) => {
    e.preventDefault();
    const sets = rows.filter((r) => r.exercise.value.trim()).map((r) => {
      const w = r.weight.value.trim() ? Number(r.weight.value.replace(',', '.')) : null;
      // A weight left as it was keeps its exact stored value.
      const same = w !== null && r.from.weight_kg != null && w === shownWeight(r.from.weight_kg, lb);
      return { exercise: r.exercise.value, sets: Number(r.sets.value), reps: Number(r.reps.value), weight_kg: same ? r.from.weight_kg : w === null ? null : Math.round((lb ? w / 2.20462 : w) * 100) / 100, code: r.from.code };
    });
    try { await c.api(editing ? `/api/strength/${editing.id}` : '/api/strength', { method: editing ? 'PUT' : 'POST', body: { date: date.value, notes: notes.value, sets } }); viewStrength(c); } catch (x) { c.showError(msg, x); }
  };
  addLine();
  const formCard = h('div', { class: 'card', hidden: true }, title, h('form', { class: 'stack', onsubmit: save }, field(h, 'Date', date), names, lines,
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => addLine() }, 'Add exercise')), field(h, 'Notes', notes), h('div', { class: 'row' }, submit, cancel), msg),
    h('p', { class: 'muted small' }, 'Sync adds the strength workouts recorded on your Garmin watch. Changes made later in Garmin Connect don’t come across, so correct them here.'));
  const openForm = () => { formCard.hidden = false; title.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  const edit = (s) => {
    editing = s;
    rows.length = 0;
    lines.replaceChildren();
    s.sets.forEach(addLine);
    date.value = s.date;
    notes.value = s.notes || '';
    title.textContent = `Edit ${c.fmtDate(s.date)}`;
    submit.textContent = 'Save changes';
    openForm();
  };
  const remove = async (s) => {
    if (!confirm('Delete this session?')) return;
    try { await c.api(`/api/strength/${s.id}`, { method: 'DELETE' }); viewStrength(c); } catch (x) { c.showError(msg, x); }
  };
  const sessionRow = (s, open) => h('details', { class: 'lift-row', open },
    h('summary', {}, h('span', { class: 'name' }, dayText(s.date)), s.garmin ? h('span', { class: 'badge garmin' }, 'Garmin') : null,
      h('span', { class: 'small muted' }, plural(groupLines(s.sets).length, 'exercise'))),
    h('div', { class: 'stack tight' }, liftList(c, s),
      h('div', { class: 'row' }, h('button', { class: 'quiet', type: 'button', onclick: () => edit(s) }, 'Edit'), h('button', { class: 'quiet', type: 'button', onclick: () => remove(s) }, 'Delete'))));

  // This week, from Monday.
  const now = new Date();
  const monday = today(new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)));
  const week = d.sessions.filter((s) => s.date >= monday && s.date <= today());
  const weekSets = week.reduce((n, s) => n + s.sets.reduce((m, x) => m + x.sets, 0), 0);
  const plates = plateCard(c);
  plates.hidden = true;
  const muscles = library ? muscleBars(c, library) : null;
  if (muscles) muscles.hidden = true;
  const musclesButton = muscles ? h('button', { type: 'button', class: 'linkish', 'aria-expanded': 'false', onclick: () => {
    muscles.hidden = !muscles.hidden;
    musclesButton.textContent = muscles.hidden ? 'Show all muscles' : 'Hide muscles';
    musclesButton.setAttribute('aria-expanded', String(!muscles.hidden));
  } }, 'Show all muscles') : null;
  const platesButton = h('button', { type: 'button', 'aria-expanded': 'false', onclick: () => { plates.hidden = !plates.hidden; platesButton.setAttribute('aria-expanded', String(!plates.hidden)); } }, 'Plate calculator');
  const weekCard = h('div', { class: 'card stack' },
    h('div', { class: 'row' }, h('h2', { class: 'grow', style: 'margin:0' }, 'This week'), h('span', { class: 'small muted' }, week.length ? `${plural(week.length, 'session')} · ${plural(weekSets, 'set')}` : 'No sessions yet')),
    library ? muscleSummary(c, library) : null, musclesButton, muscles,
    h('div', { class: 'row' }, h('button', { class: 'primary', type: 'button', onclick: () => { if (editing) viewStrength(c); else openForm(); } }, 'Log a session'), platesButton), plates);

  // Opened from a record or a workout: that session goes on top.
  const wanted = d.sessions.find((s) => s.id === Number(new URLSearchParams(location.search).get('session')));
  const pickedCard = wanted ? h('div', { class: 'card stack picked-session' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, dayText(wanted.date)),
    h('button', { class: 'quiet', type: 'button', onclick: () => edit(wanted) }, 'Edit')), liftList(c, wanted)) : null;

  let shown = 3;
  const sessionList = h('div', {});
  const older = h('button', { type: 'button', class: 'linkish', onclick: () => { shown += 10; paintSessions(); } }, 'Show older sessions');
  const paintSessions = () => {
    sessionList.replaceChildren(...d.sessions.slice(0, shown).map((s, i) => sessionRow(s, i === 0 && !wanted)));
    older.hidden = shown >= d.sessions.length;
  };
  paintSessions();
  const sessionsCard = d.sessions.length ? h('div', { class: 'card' }, h('h2', {}, 'Recent sessions'), sessionList, older) : null;

  c.fill(body, weekCard, pickedCard, formCard, sessionsCard, exercisesCard(c, d, msg));
}

function exercisesCard(c, d, msg) {
  const { h } = c;
  if (!d.exercises.length) return null;
  const search = h('input', { type: 'search', class: 'search', placeholder: 'Find an exercise', 'aria-label': 'Find an exercise' });
  const list = h('div', {});
  let showAll = false;
  const recent = d.exercises.filter((e) => daysAgo(e.last.date) <= RECENT_DAYS);
  const rest = d.exercises.length - recent.length;
  const more = h('button', { type: 'button', class: 'linkish', onclick: () => { showAll = true; paint(); } }, `Show ${plural(rest, 'exercise')} not done in 3 months`);
  const row = (e) => h('a', { class: 'ex-row', href: exerciseHref(e.exercise), onclick: c.nav },
    h('span', { class: 'grow' }, h('strong', {}, e.exercise), h('span', { class: 'small muted' }, [shortDay(e.last.date), bestText(c, e)].filter(Boolean).join(' · '))),
    sparkline(c, e.history), h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'));
  const paint = () => {
    const q = nameKey(search.value);
    const pick = q ? d.exercises.filter((e) => nameKey(e.exercise).includes(q)) : showAll || !recent.length ? d.exercises : recent;
    list.replaceChildren(...(pick.length ? pick.map(row) : [h('p', { class: 'muted small' }, 'No exercise by that name.')]));
    more.hidden = !!q || showAll || !recent.length || rest === 0;
  };
  search.addEventListener('input', paint);
  paint();
  // Names the watch gave the same exercise code. Combining keeps the name used most recently.
  const apart = keptApart();
  const order = new Map(d.exercises.map((e, i) => [nameKey(e.exercise), i]));
  const same = (d.same || []).filter((n) => !apart.includes(n.map(nameKey).join('|')));
  const hints = same.slice(0, 3).map((names) => {
    const [keep, ...others] = [...names].sort((a, b) => (order.get(nameKey(a)) ?? 1e9) - (order.get(nameKey(b)) ?? 1e9));
    const box = h('div', { class: 'hint-box stack tight' }, h('span', {}, `Your watch recorded ${others.join(' and ')} and ${keep} as the same exercise.`),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'chip', onclick: async () => { for (const from of others) if (!(await combine(c, from, keep, msg))) return; viewStrength(c); } }, `Combine as ${keep}`),
        h('button', { type: 'button', class: 'chip', onclick: () => { keepApart(names); box.remove(); } }, 'Keep apart')));
    return box;
  });
  return h('div', { class: 'card stack' }, h('h2', {}, 'Exercises'), search, list, more, ...hints,
    d.unnamed ? h('p', { class: 'muted small' }, `${plural(d.unnamed, 'line')} from your watch had no exercise name, so ${d.unnamed === 1 ? 'it isn’t' : 'they aren’t'} listed here. Edit those sessions to name them.`) : null);
}

// One exercise: its bests, a chart of the heaviest set each day, and every day it was done.
async function viewExercise(c, name) {
  const { h } = c;
  const body = h('div', { class: 'stack page-stack' }, skeleton(h, 'page'));
  const heading = h('h1', {}, name);
  c.shell(h('div', {}, heading, h('a', { class: 'back', href: '/strength', onclick: c.nav }, '‹ Strength'), body));
  let d;
  try { d = await c.api('/api/strength'); } catch (e) { return c.showError(body, e); }
  const e = d.exercises.find((x) => nameKey(x.exercise) === nameKey(name));
  if (!e) return c.fill(body, h('div', { class: 'card' }, h('p', { class: 'muted' }, 'There is no exercise by that name in your log any more. It may have been renamed or combined with another.')));
  heading.textContent = e.exercise;
  const msg = h('div', { role: 'alert' });
  const lb = c.mi();
  const tile = (label, value, when) => h('div', { class: 'ex-tile' }, h('span', { class: 'small muted' }, label), h('strong', {}, value), when ? h('span', { class: 'tiny muted' }, shortDay(when)) : null);
  const last = e.days[0];
  // A 1-rep max means little for moves done mostly with body weight, like push-ups.
  const oneRm = e.one_rm && !e.days.some((d) => d.bodyweight) ? e.one_rm : null;
  const tiles = e.best_kg !== null
    ? [tile('Heaviest', weightText(c, e.best_kg), e.bestDate), oneRm ? tile(oneRm.estimated ? 'Est. 1-rep max' : '1-rep max', weightText(c, oneRm.kg), oneRm.date) : null, tile('Last time', weightSpan(c, last), last.date)]
    : [tile('Most reps', String(e.most_reps), e.mostRepsDate), tile('Last time', `${plural(last.sets, 'set')} of ${span(last.reps_min, last.reps_max)}`, last.date)];
  const chart = e.history.length >= 2
    ? c.lineChart(e.history.map(([day, kg]) => [day, shownWeight(kg, lb)]), { height: 140, y: `Heaviest set each day (${lb ? 'lb' : 'kg'})`, smooth: false, nice: true })
    : e.best_kg !== null ? h('p', { class: 'muted small' }, 'The chart starts once this is done with weight on two different days.') : null;
  let shown = 10;
  const days = h('div', { class: 'lift-lines' });
  const moreDays = h('button', { type: 'button', class: 'linkish', onclick: () => { shown = Infinity; paint(); } }, `Show all ${plural(e.days.length, 'day')}`);
  const paint = () => {
    days.replaceChildren(...e.days.slice(0, shown).flatMap((x) => [h('a', { href: `/strength?session=${x.session}`, onclick: c.nav }, dayText(x.date)),
      h('span', { class: 'muted' }, `${plural(x.sets, 'set')} · ${span(x.reps_min, x.reps_max)} reps · ${weightSpan(c, x)}`)]));
    moreDays.hidden = shown >= e.days.length;
  };
  paint();
  const others = d.exercises.filter((x) => x !== e).map((x) => x.exercise).sort((a, b) => a.localeCompare(b));
  const into = h('select', { 'aria-label': 'Exercise to combine with' }, h('option', { value: '' }, 'Combine with…'), others.map((n) => h('option', { value: n }, n)));
  const rename = async () => {
    const to = prompt(`New name for ${e.exercise}`, e.exercise)?.trim();
    if (!to || to === e.exercise) return;
    try { await c.api('/api/strength/rename', { method: 'POST', body: { from: e.exercise, to } }); c.go(exerciseHref(to)); } catch (x) { c.showError(msg, x); }
  };
  into.addEventListener('change', async () => {
    const to = into.value;
    if (to && (await combine(c, e.exercise, to, msg))) c.go(exerciseHref(to));
    into.value = '';
  });
  c.fill(body,
    h('div', { class: 'card stack' }, h('div', { class: 'ex-tiles' }, tiles), chart),
    h('div', { class: 'card stack' }, h('h2', {}, 'History'), days, moreDays,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'quiet', onclick: rename }, 'Rename'), others.length ? into : null), msg));
}

// Redrawn on the device before upload: smaller, upright, and without the camera's location data.
async function shrink(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  for (let [side, quality] = [1600, 0.82]; side >= 600; side -= 300, quality -= 0.05) {
    const scale = Math.min(1, side / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length < 1_100_000) return url.slice(url.indexOf(',') + 1);
  }
  throw new Error('That picture is too large');
}

export function photoCard(c, d, reload) {
  const { h } = c;
  const msg = h('div', { role: 'status' });
  const input = h('input', { type: 'file', accept: 'image/*', multiple: true, 'aria-label': 'Add pictures', onchange: async () => {
    try {
      for (const file of [...input.files].slice(0, 8)) {
        c.fill(msg, h('p', { class: 'muted small' }, 'Adding…'));
        await c.api(`/api/activities/${d.activity.id}/photos`, { method: 'POST', body: { jpeg: await shrink(file) } });
      }
      reload();
    } catch (e) { c.showError(msg, e); }
  } });
  return h('div', { class: 'card stack' }, h('h2', {}, 'Photos'),
    d.photos.length ? h('div', { class: 'photos' }, d.photos.map((token) => h('figure', {}, h('img', { src: `/api/photos/${token}`, alt: 'Activity photo', loading: 'lazy' }),
      h('button', { class: 'quiet', onclick: async () => { if (confirm('Delete this photo?')) { try { await c.api(`/api/photos/${token}`, { method: 'DELETE' }); reload(); } catch (e) { c.showError(msg, e); } } } }, 'Delete')))) : null,
    input, h('p', { class: 'muted small' }, 'Friends who see this workout see its photos, unless you turn that off on your Profile. Location details are removed.'), msg);
}

const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// How fresh each muscle group is, from your logged sets: one line for the overview, and the full bars.
function muscleSummary(c, d) {
  const { h } = c;
  if (!d.muscles.some((m) => m.days !== null)) return h('p', { class: 'muted small' }, 'Log a strength session and each muscle group shows how rested it is. Fresh again about three days after a hard session.');
  const tired = d.muscles.filter((m) => m.freshness < 100);
  if (!tired.length) return h('p', { class: 'small' }, 'Every muscle group is fresh.');
  const names = tired.map((m) => h('strong', { class: 'recovering' }, m.label));
  const joined = names.flatMap((n, i) => (i === 0 ? [n] : [i === names.length - 1 ? ' and ' : ', ', n]));
  return h('p', { class: 'small' }, 'Still recovering: ', ...joined, '. ', tired.length === d.muscles.length ? '' : 'Everything else is fresh.');
}
function muscleBars(c, d) {
  const { h } = c;
  if (!d.muscles.some((m) => m.days !== null)) return null;
  const cardio = d.cardio;
  const hours = (s) => `${Math.round((s / 3600) * 10) / 10} h`;
  return h('div', { class: 'stack' }, h('div', { class: 'muscles' }, d.muscles.map((m) => h('div', { class: 'muscle', title: m.days === null ? 'Not trained in the last 4 weeks' : `${plural(m.sets, 'hard set')} in 7 days, last ${m.days === 0 ? 'today' : `${m.days} days ago`}` },
    h('span', { class: 'muscle-name' }, m.label),
    h('span', { class: `meter ${m.freshness >= 100 ? '' : m.freshness >= 50 ? 'fair' : 'low'}`, role: 'img', 'aria-label': `${m.label} ${m.freshness} percent fresh` }, h('i', { style: `width:${m.freshness}%` })),
    h('span', { class: 'small muted muscle-note' }, m.days === null ? 'Fresh' : `${plural(m.sets, 'set')} · ${m.days === 0 ? 'today' : `${m.days}d ago`}`)))),
    cardio ? h('p', { class: 'small muted' }, `Cardio load: ${hours(cardio.recent_s)} this week, ${cardio.usual_s ? `against ${hours(cardio.usual_s)} in a usual week.` : 'not enough history for a usual week yet.'}`) : null);
}

// What to put on each side of the bar.
function plateCard(c) {
  const { h } = c;
  const lb = c.mi();
  const sizes = lb ? [45, 35, 25, 10, 5, 2.5] : [25, 20, 15, 10, 5, 2.5, 1.25];
  const target = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': `Total weight in ${lb ? 'lb' : 'kg'}`, placeholder: lb ? '225' : '100' });
  const bar = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': `Bar weight in ${lb ? 'lb' : 'kg'}`, value: lb ? '45' : '20' });
  const out = h('div', { role: 'status', class: 'small' });
  const calc = async () => {
    const t = Number(target.value.replace(',', '.'));
    if (!(t > 0)) return out.replaceChildren();
    try {
      const r = await c.api(`/api/plates?target=${t}&bar=${Number(bar.value.replace(',', '.')) || 0}&plates=${sizes.join(',')}`);
      if (r.side.length === 0 && r.ok) out.textContent = 'Just the bar.';
      else if (r.total === 0 || (!r.ok && !r.side.length)) out.textContent = 'That is less than the bar.';
      else out.textContent = `Each side: ${r.side.join(' + ')}${r.ok ? '' : `. The closest is ${r.total} ${lb ? 'lb' : 'kg'} (${Math.round(r.left * 100) / 100} short per side with your plates).`}`;
    } catch (e) { out.textContent = e.message; }
  };
  return h('div', { class: 'plates' },
    h('div', { class: 'stack' }, h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', {}, 'Total'), target), h('label', { class: 'field' }, h('span', {}, 'Bar'), bar)),
      h('button', { type: 'button', onclick: calc }, 'Work it out'), out, h('p', { class: 'tiny muted' }, `Plates used: ${sizes.join(', ')} ${lb ? 'lb' : 'kg'}.`)));
}
