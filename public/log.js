// Strength log and activity photos.
import { activityTabs } from './activities.js';

const field = (h, label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Watches store weights in sixteenths of a kilogram, so 185 lb comes back as 185.05.
const shownWeight = (kg, lb) => {
  const v = lb ? kg * 2.20462 : kg;
  const half = Math.round(v * 2) / 2;
  return Math.abs(v - half) < 0.15 ? half : Math.round(v * 10) / 10;
};

export function liftList(c, s) {
  const { h } = c;
  const lb = c.mi();
  return [s.sets.map((x) => h('div', { class: 'small' }, `${x.exercise}: ${x.sets} × ${x.reps} at ${x.weight_kg == null ? 'bodyweight' : `${shownWeight(x.weight_kg, lb)} ${lb ? 'lb' : 'kg'}`}`)),
    s.notes ? h('div', { class: 'small muted' }, s.notes) : null];
}

export async function viewStrength(c) {
  const { h } = c;
  const body = h('div', { class: 'stack page-stack' }, h('p', { class: 'muted' }, 'Loading…'));
  c.shell(h('div', {}, h('h1', {}, 'Strength'), activityTabs(c, '/strength'), body));
  let d;
  try { d = await c.api('/api/strength'); } catch (e) { return c.showError(body, e); }
  const lb = c.mi();
  const weight = (kg) => (kg == null ? 'bodyweight' : `${shownWeight(kg, lb)} ${lb ? 'lb' : 'kg'}`);
  const msg = h('div', { role: 'alert' });
  const lines = h('div', { class: 'stack' });
  const rows = [];
  const names = h('datalist', { id: 'exercise-names' }, d.exercises.map((e) => h('option', { value: e.exercise })));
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
  const cancel = h('button', { type: 'button', class: 'quiet', hidden: true, onclick: () => viewStrength(c) }, 'Cancel');
  const edit = (s) => {
    editing = s;
    rows.length = 0;
    lines.replaceChildren();
    s.sets.forEach(addLine);
    date.value = s.date;
    notes.value = s.notes || '';
    title.textContent = `Edit ${c.fmtDate(s.date)}`;
    submit.textContent = 'Save changes';
    cancel.hidden = false;
    title.scrollIntoView({ block: 'start' });
  };
  const editButton = (s) => h('button', { class: 'quiet', type: 'button', onclick: () => edit(s) }, 'Edit');
  addLine();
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
  const sessionLines = (s) => liftList(c, s);
  const rename = async (name) => {
    const to = prompt(`New name for ${name}. Using another exercise's name joins the two.`, name)?.trim();
    if (!to || to === name) return;
    try { await c.api('/api/strength/rename', { method: 'POST', body: { from: name, to } }); viewStrength(c); } catch (x) { c.showError(msg, x); }
  };
  // Opened from a record: that session goes on top.
  const wanted = d.sessions.find((s) => s.id === Number(new URLSearchParams(location.search).get('session')));
  c.fill(body,
    wanted ? h('div', { class: 'card stack picked-session' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, c.fmtDate(wanted.date)), editButton(wanted)), sessionLines(wanted)) : null,
    h('div', { class: 'card' }, title, h('form', { class: 'stack', onsubmit: save }, field(h, 'Date', date), names, lines,
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => addLine() }, 'Add exercise')), field(h, 'Notes', notes), h('div', { class: 'row' }, submit, cancel), msg), h('p', { class: 'muted small' }, 'Sync adds the strength workouts recorded on your Garmin watch. Changes made later in Garmin Connect don’t come across, so correct them here.')),
    d.exercises.length ? h('div', { class: 'card stack' }, h('h2', {}, 'Exercises'), d.exercises.map((e) => h('div', { class: 'goal' },
      h('div', { class: 'row tight' }, h('strong', { class: 'grow' }, e.exercise), e.best_kg != null ? h('span', {}, `best ${weight(e.best_kg)}`) : null, h('button', { class: 'quiet', type: 'button', onclick: () => rename(e.exercise) }, 'Rename')),
      h('div', { class: 'small muted' }, `Last ${c.fmtDate(e.last.date)}: ${e.last.sets} × ${e.last.reps} at ${weight(e.last.weight_kg)}`),
      new Set(e.history.map(([day]) => day)).size > 2 ? c.lineChart(e.history.map(([day, kg]) => [day, lb ? kg * 2.20462 : kg]), { height: 64, y: `Weight lifted (${lb ? 'lb' : 'kg'})` }) : null))) : null,
    d.sessions.length ? h('div', { class: 'card stack' }, h('h2', {}, 'Recent sessions'), d.sessions.slice(0, 20).map((s) => h('div', { class: 'goal' },
      h('div', { class: 'row tight' }, h('strong', { class: 'grow' }, c.fmtDate(s.date)), s.garmin ? h('span', { class: 'badge' }, 'Garmin') : null, editButton(s), h('button', { class: 'quiet', 'aria-label': 'Delete session', onclick: async () => { if (confirm('Delete this session?')) { try { await c.api(`/api/strength/${s.id}`, { method: 'DELETE' }); viewStrength(c); } catch (x) { c.showError(msg, x); } } } }, '✕')),
      sessionLines(s)))) : null);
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
