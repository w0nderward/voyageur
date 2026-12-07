import { reactionBar } from './social.js';
import { KINDS, kindLabel } from './kinds.js';
import { trackCards, mapCard } from './route.js';
import { zoneRows } from './insights.js';
import { placeCards, weatherCard, shareCard } from './places.js';
import { photoCard, liftList } from './log.js';
import { homeTabs } from './progress.js';
import { tagChips } from './analysis.js';

// One activity in detail, adding and fixing activities, and the calendar.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
let month = new Date().getMonth();

// The home views, and under them the smaller row for the ways of looking at your own activities.
export const activityTabs = (c, current, { small = true } = {}) => c.h('div', {}, homeTabs(c, '/activities'), !small ? null : c.h('nav', { class: 'subtabs small-tabs', 'aria-label': 'Activity views' },
  [['/activities', 'List'], ['/calendar', 'Calendar'], ['/heatmap', 'Heatmap'], ['/segments', 'Segments'], ['/strength', 'Strength']].map(([href, label]) => c.h('a', { href, onclick: c.nav, 'aria-current': current === href ? 'page' : null }, label))));

const clock = (sec) => (sec == null ? '' : `${Math.floor(sec / 3600)}:${pad(Math.floor((sec % 3600) / 60))}:${pad(Math.round(sec) % 60)}`);
function parseClock(v) {
  const parts = v.trim().split(':').map(Number);
  if (!v.trim() || parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) return NaN;
  // "45" is minutes, "45:30" minutes and seconds, "1:05:00" hours.
  if (parts.length === 1) return parts[0] * 60;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

function pace(c, a) {
  if (!a.distance_m || !a.duration_s) return null;
  const unit = c.mi() ? 1609.344 : 1000;
  const name = c.mi() ? 'mi' : 'km';
  if (['run', 'walk', 'hike'].includes(a.sport)) {
    const s = Math.round(a.duration_s / (a.distance_m / unit));
    return ['Average pace', `${Math.floor(s / 60)}:${pad(s % 60)} /${name}`];
  }
  return ['Average speed', `${((a.distance_m / unit) / (a.duration_s / 3600)).toFixed(1)} ${c.mi() ? 'mph' : 'km/h'}`];
}

// The form behind both "add" and "edit". Only fields the person actually changed are sent.
function activityForm(c, a, { adding }) {
  const { h } = c;
  const unit = c.mi() ? 1609.344 : 1000;
  const feet = c.mi() ? 3.28084 : 1;
  const field = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
  const input = (attrs, value) => { const el = h('input', attrs); el.value = value ?? ''; el.dataset.was = el.value; return el; };
  const now = new Date();
  const date = input({ type: 'date', required: true }, iso(now.getFullYear(), now.getMonth(), now.getDate()));
  const time = input({ type: 'time', required: true }, `${pad(now.getHours())}:00`);
  const name = input({ type: 'text', maxlength: 120 }, a.name);
  const here = `${a.sport || 'run'}${a.kind ? `:${a.kind}` : ''}`;
  const sport = h('select', {}, Object.entries(c.sports).flatMap(([k, v]) => [h('option', { value: k, selected: k === here }, v),
    ...Object.entries(KINDS[k] || {}).map(([kk, kv]) => h('option', { value: `${k}:${kk}`, selected: `${k}:${kk}` === here }, `\u00a0\u00a0${v} · ${kv}`))]));
  sport.dataset.was = adding ? '' : sport.value;
  const distance = input({ type: 'text', inputmode: 'decimal' }, a.distance_m == null ? '' : String(Math.round((a.distance_m / unit) * 100) / 100));
  const duration = input({ type: 'text', placeholder: '45:00 or 1:05:00', required: adding }, clock(a.duration_s));
  const climb = input({ type: 'text', inputmode: 'decimal' }, a.elevation_m == null ? '' : String(Math.round(a.elevation_m * feet)));
  const effort = h('select', {}, h('option', { value: '' }, 'Not set'), Array.from({ length: 10 }, (_, i) => h('option', { value: i + 1, selected: a.effort === i + 1 }, `${i + 1}${i === 0 ? ' - very easy' : i === 9 ? ' - all out' : ''}`)));
  effort.dataset.was = effort.value;
  const tags = input({ type: 'text', maxlength: 200, placeholder: 'race, treadmill, with-dog' }, (a.tags || '').split(',').filter(Boolean).join(', '));
  const notes = h('textarea', { rows: 3, maxlength: 2000, placeholder: 'How did it feel? Any soreness?' });
  notes.value = a.notes || '';
  notes.dataset.was = notes.value;
  const msg = h('div', { role: 'alert' });

  function collect() {
    const out = {};
    const changed = (el) => adding || el.value !== el.dataset.was;
    const num = (el, scale, label) => {
      if (!el.value.trim()) return null;
      const n = Number(el.value.replace(',', '.'));
      if (!Number.isFinite(n)) throw new Error(`${label} must be a number`);
      return n / scale;
    };
    if (changed(name)) out.name = name.value.trim() || null;
    if (changed(sport)) { const [sp, kind] = sport.value.split(':'); out.sport = sp; out.kind = kind || null; }
    if (changed(distance)) out.distance_m = num(distance, 1 / unit, 'Distance');
    if (changed(climb)) out.elevation_m = num(climb, feet, 'Climb');
    if (changed(duration)) {
      const s = parseClock(duration.value);
      if (!(s > 0)) throw new Error('Enter the time as minutes, m:ss or h:mm:ss');
      out.duration_s = s;
    }
    if (changed(effort)) out.effort = effort.value ? Number(effort.value) : null;
    if (changed(notes)) out.notes = notes.value.trim() || null;
    if (changed(tags)) out.tags = tags.value.split(',').map((t) => t.trim()).filter(Boolean);
    if (adding) {
      out.date = date.value;
      out.time = time.value;
      out.start_utc = Math.floor(new Date(`${date.value}T${time.value}`).getTime() / 1000);
    }
    return out;
  }
  // distance is typed in km or miles; the server stores metres.
  const submit = h('button', { class: 'primary', type: 'submit' }, adding ? 'Add activity' : 'Save changes');
  return h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault();
    submit.disabled = true;
    msg.replaceChildren();
    try {
      const body = collect();
      if (adding) {
        const r = await c.api('/api/activities', { method: 'POST', body });
        c.go(`/activities/${r.id}`);
      } else {
        await c.api(`/api/activities/${a.id}`, { method: 'PUT', body });
        c.render();
      }
    } catch (x) { c.showError(msg, x); submit.disabled = false; }
  } },
  h('div', { class: 'form-grid' },
    adding ? [field('Date', date), field('Start time', time)] : null,
    field('Name', name), field('Type', sport),
    field(`Distance (${c.mi() ? 'miles' : 'km'})`, distance), field('Time', duration),
    field(`Climb (${c.mi() ? 'feet' : 'metres'})`, climb), field('Effort', effort)),
  field('Tags (separate with commas)', tags), field('Private notes', notes), msg, h('div', { class: 'row' }, submit));
}

export async function viewActivity(c, id) {
  const { h, nav } = c;
  const body = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Loading…'));
  const back = h('a', { href: '/activities', onclick: nav, class: 'small' }, '‹ Activities');
  if (id === 'new') {
    c.shell(h('div', {}, back, h('h1', {}, 'Add an activity'), h('div', { class: 'card' }, activityForm(c, {}, { adding: true }))));
    return;
  }
  c.shell(h('div', {}, back, body));
  let d;
  let given = null;
  try { [d, given] = await Promise.all([c.api(`/api/activities/${id}`), c.api(`/api/activities/${id}/reactions`).catch(() => null)]); } catch (e) { return c.showError(body, e); }
  const a = d.activity;
  const msg = h('div', { role: 'alert' });
  const tile = ([label, value]) => h('div', {}, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value));
  const stats = [
    a.distance_m ? ['Distance', c.fmtDist(a.distance_m, 2)] : null,
    a.duration_s ? ['Time', clock(a.duration_s)] : null,
    pace(c, a),
    a.elevation_m != null ? ['Climb', c.fmtElev(a.elevation_m)] : null,
    a.avg_hr ? ['Average heart rate', `${Math.round(a.avg_hr)} bpm`] : null,
    a.kcal ? ['Energy', `${Math.round(a.kcal).toLocaleString()} kcal`] : null,
    a.effort ? ['Effort', `${a.effort} of 10`] : null,
  ].filter(Boolean);
  const act = async (method, path) => { try { await c.api(path, { method }); c.render(); } catch (e) { c.showError(msg, e); } };
  const several = d.sources.length > 1;
  const removeRecording = async (s) => {
    if (!confirm(`Remove only the ${s.duration_s ? clock(s.duration_s) : ''} recording? The others are kept. You can restore it from the Activities page.`)) return;
    try {
      await c.api(`/api/activities/${a.id}/recordings/${s.id}`, { method: 'DELETE' });
      c.go('/activities');
    } catch (e) { c.showError(msg, e); }
  };
  const SOURCE = { garmin: 'Garmin', apple: 'Apple Health', manual: 'Added by hand', file: 'Imported file' };
  c.fill(body,
    h('div', { class: 'page-title' }, h('p', { class: 'eyebrow' }, `${c.sports[a.sport] || a.sport}${kindLabel(a.sport, a.kind) ? ` · ${kindLabel(a.sport, a.kind)}` : ''} · ${c.fmtDate(a.local_date)}${a.local_time ? ` at ${a.local_time}` : ''} `, c.sourceBadge(a.sources)),
      h('h1', {}, a.name || c.sports[a.sport] || a.sport)),
    a.hidden ? h('div', { class: 'notice row' }, h('span', { class: 'grow' }, 'This activity is removed. It does not count in any totals.'), h('button', { onclick: () => act('POST', `/api/activities/${a.id}/restore`) }, 'Restore')) : null,
    d.track ? mapCard(h, [d.track.points]) : null,
    stats.length ? h('div', { class: 'card stat-card' }, stats.map(tile)) : null,
    a.tags ? tagChips(c, a.tags.split(',')) : null,
    a.notes ? h('div', { class: 'card' }, h('h2', {}, 'Notes'), h('p', { class: 'notes' }, a.notes)) : null,
    d.track ? h('p', { class: 'small' }, h('a', { href: `/api/activities/${a.id}/gpx`, download: `voyageur-${a.id}.gpx` }, 'Download route (GPX)')) : null,
    d.track ? trackCards(c, d.track, d.activity, { map: false }) : null,
    d.lifting?.length ? h('div', { class: 'card stack' }, h('h2', {}, 'Sets'), d.lifting.map((s) => h('div', {}, liftList(c, s), h('a', { class: 'small', href: `/strength?session=${s.id}`, onclick: nav }, 'Edit in the strength log')))) : null,
    photoCard(c, d, () => viewActivity(c, id)),
    weatherCard(c, d),
    placeCards(c, d),
    shareCard(c, d),
    d.zones ? h('div', { class: 'card stack' }, h('h2', {}, 'Heart rate zones'), zoneRows(c, d.zones.seconds), h('p', { class: 'muted small' }, `Based on a maximum of ${d.zones.max.value} bpm${d.zones.max.estimated ? ', your highest recorded' : ''}. Change it under Progress.`)) : null,
    given && (given.kudos || given.comments.length) ? h('div', { class: 'card' }, h('h2', {}, 'From friends'), reactionBar(c, a.id, given, { own: true })) : null,
    h('details', { class: 'card' }, h('summary', {}, 'Fix or annotate'),
      activityForm(c, a, { adding: false }),
      Object.keys(d.edits).length ? h('p', {}, h('button', { onclick: async () => { try { await c.api(`/api/activities/${a.id}`, { method: 'PUT', body: { reset: true } }); c.render(); } catch (e) { c.showError(msg, e); } } }, 'Undo my corrections')) : null),
    h('div', { class: 'card' }, h('h2', {}, 'What was recorded'),
      h('table', { class: 'list' }, h('tbody', {}, d.sources.map((s) => h('tr', {},
        h('td', {}, SOURCE[s.source] || s.source, several ? h('div', { class: 'tiny muted' }, `${c.fmtDate(s.local_date)}${s.local_time ? ` at ${s.local_time}` : ''}`) : null),
        h('td', { class: 'r' }, s.distance_m ? c.fmtDist(s.distance_m, 2) : '—'),
        h('td', { class: 'r' }, s.duration_s ? clock(s.duration_s) : '—'),
        several && !a.hidden ? h('td', { class: 'r' }, h('button', { class: 'quiet danger', type: 'button', 'aria-label': `Remove the ${s.duration_s ? clock(s.duration_s) : ''} recording`, onclick: () => removeRecording(s) }, 'Remove')) : null)))),
      several && !a.hidden ? h('p', { class: 'muted small' }, 'Remove takes out one recording and keeps the others. Remove activity, below, takes out all of them.') : null,
      d.track ? null : h('p', { class: 'muted small' }, 'No route recorded here yet. Import your Apple Health export, or this workout’s GPX, TCX or FIT file, on the Sync page.')),
    msg,
    a.hidden ? null : h('p', {}, h('button', { class: 'danger', onclick: () => {
      if (confirm(`Remove this activity${several ? `, including all ${d.sources.length} recordings,` : ''} from your totals? You can restore it from the Activities page.`)) act('DELETE', `/api/activities/${a.id}`);
    } }, 'Remove activity')));
}

export async function removedList(c, where) {
  const { h } = c;
  let r;
  try { r = await c.api('/api/activities/removed'); } catch { return; }
  if (!r.items.length) return;
  where.replaceChildren(h('details', { class: 'card' }, h('summary', {}, `Removed activities (${r.items.length})`),
    h('ul', { class: 'plain' }, r.items.map((a) => h('li', {}, h('a', { href: `/activities/${a.id}`, onclick: c.nav }, `${c.fmtDate(a.local_date)} · ${a.name || c.sports[a.sport] || a.sport}`))))));
}

export async function viewCalendar(c) {
  const { h, nav } = c;
  const body = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Loading…'));
  c.shell(h('div', {}, h('div', { class: 'section-title' }, h('h1', {}, 'Calendar'), c.yearPicker(() => viewCalendar(c))), activityTabs(c, '/calendar'), body));
  const year = c.year();
  let r;
  try { r = await c.api(`/api/calendar?year=${year}`); } catch (e) { return c.showError(body, e); }
  const days = new Map();
  for (const a of r.items) days.set(a.local_date, [...(days.get(a.local_date) || []), a]);
  const minutes = (date) => (days.get(date) || []).reduce((s, a) => s + (a.duration_s || 0), 0) / 60;
  const level = (date) => { const m = minutes(date); return !days.has(date) ? 0 : m < 30 ? 1 : m < 60 ? 2 : m < 120 ? 3 : 4; };
  const startDow = c.weekStart() === 'sun' ? 0 : 1;
  const column = (d) => (d.getDay() - startDow + 7) % 7;
  const heading = Array.from({ length: 7 }, (_, i) => ['S', 'M', 'T', 'W', 'T', 'F', 'S'][(i + startDow) % 7]);
  const today = new Date();
  const todayIso = iso(today.getFullYear(), today.getMonth(), today.getDate());
  if (year !== today.getFullYear() && month === today.getMonth()) month = 11;
  const monthBox = h('div', { class: 'card' });
  const dayBox = h('div');
  const KIND = { rest: 'Rest', illness: 'Illness', injury: 'Injury' };
  const offOn = (date) => r.timeOff.find((x) => date >= x.from && date <= x.to);

  function showDay(date) {
    const list = days.get(date) || [];
    c.fill(dayBox, h('div', { class: 'card' }, h('h2', {}, c.fmtDate(date)),
      list.length ? h('ul', { class: 'plain' }, list.map((a) => h('li', {}, h('a', { href: `/activities/${a.id}`, onclick: nav },
        `${a.name || c.sports[a.sport] || a.sport}`), h('span', { class: 'muted small' }, ` ${[a.distance_m ? c.fmtDist(a.distance_m, 1) : null, a.duration_s ? clock(a.duration_s) : null].filter(Boolean).join(' · ')}`))))
        : h('p', { class: 'muted' }, offOn(date) ? '' : 'Rest day.'),
      offOn(date) ? h('p', { class: 'small' }, h('strong', {}, KIND[offOn(date).kind]), offOn(date).note ? ` · ${offOn(date).note}` : '') : null));
  }
  function drawMonth() {
    const first = new Date(year, month, 1);
    const count = new Date(year, month + 1, 0).getDate();
    const dates = Array.from({ length: count }, (_, i) => iso(year, month, i + 1));
    const active = dates.filter((d) => days.has(d));
    const step = (n) => { month += n; dayBox.replaceChildren(); drawMonth(); };
    c.fill(monthBox,
      h('div', { class: 'cal-head' },
        h('button', { 'aria-label': 'Previous month', disabled: month === 0, onclick: () => step(-1) }, '‹'),
        h('h2', {}, MONTHS[month]),
        h('button', { 'aria-label': 'Next month', disabled: month === 11, onclick: () => step(1) }, '›')),
      h('div', { class: 'cal' }, heading.map((x) => h('span', { class: 'cal-dow' }, x)),
        Array.from({ length: column(first) }, () => h('span')),
        dates.map((date, i) => h('button', { class: `cal-day l${level(date)}${date === todayIso ? ' today' : ''}${offOn(date) ? ' off' : ''}`, 'aria-label': `${c.fmtDate(date)}: ${(days.get(date) || []).length} sessions`, onclick: () => showDay(date) },
          h('span', {}, i + 1), days.has(date) ? h('small', {}, `${Math.round(minutes(date))}m`) : offOn(date) ? h('small', {}, KIND[offOn(date).kind]) : null))),
      h('p', { class: 'muted small' }, `${active.length} active day${active.length === 1 ? '' : 's'} · ${active.reduce((s, d) => s + days.get(d).length, 0)} sessions`));
  }

  const jan1 = new Date(year, 0, 1);
  const cells = Array.from({ length: column(jan1) }, () => h('span'));
  for (let d = new Date(year, 0, 1); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
    const date = iso(year, d.getMonth(), d.getDate());
    const m = d.getMonth();
    cells.push(h('button', { class: `heat-day l${level(date)}`, tabindex: -1, title: `${c.fmtDate(date)}: ${Math.round(minutes(date))} min`, 'aria-label': c.fmtDate(date), onclick: () => { month = m; drawMonth(); showDay(date); } }));
  }
  drawMonth();
  const heat = h('div', { class: 'heat-scroll' }, h('div', { class: 'heat' }, cells));
  c.fill(body, monthBox, dayBox,
    h('div', { class: 'card' }, h('h2', {}, `${year} at a glance`), heat,
      h('p', { class: 'muted small' }, `${days.size} active days. Darker means more time.`)));
}
