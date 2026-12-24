import { reactionBar } from './social.js';
import { KINDS, kindLabel } from './kinds.js';
import { trackCards, mapCard } from './route.js';
import { zoneRows } from './insights.js';
import { placeCards, weatherCard, shareCard } from './places.js';
import { photoCard, liftList } from './log.js';
import { areaTabs } from './areas.js';
import { tagChips } from './analysis.js';
import { reflectionCard } from './wellbeing.js';
import { skeleton } from './skeleton.js';
import { clock, count, fmtDuration, spokenHm } from './format.js';

// One activity in detail, adding and fixing activities, and the calendar.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const localDate = (d = new Date()) => iso(d.getFullYear(), d.getMonth(), d.getDate());
// The month the calendar shows, kept while you move around, and the year it belongs to.
let month = new Date().getMonth();
let monthYear = new Date().getFullYear();

// The home views, and under them the smaller row for the ways of looking at your own activities.
export const activityTabs = (c, current, { small = true } = {}) => (small ? areaTabs(c, current) : null);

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
  // The starting value is also the field's default, so the page can tell a field that was typed in from one that was filled in.
  const input = (attrs, value) => { const el = h('input', attrs); el.defaultValue = value ?? ''; el.value = el.defaultValue; el.dataset.was = el.value; return el; };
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
  notes.defaultValue = a.notes || '';
  notes.value = notes.defaultValue;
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
  const submit = adding ? h('button', { class: 'primary', type: 'submit' }, 'Add') : h('button', { class: 'primary', type: 'submit' }, 'Save changes');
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
  adding ? h('div', { class: 'stack' },
    field('Type', sport), field('Name', name),
    h('div', { class: 'form-grid two' }, field('Date', date), field('Start time', time)),
    h('div', { class: 'form-grid two' }, field('Time', duration), field(`Distance (${c.mi() ? 'miles' : 'km'})`, distance)),
    h('details', { class: 'more-fields' }, h('summary', {}, 'More details'),
      h('div', { class: 'stack' }, h('div', { class: 'form-grid two' }, field(`Climb (${c.mi() ? 'feet' : 'metres'})`, climb), field('Effort', effort)),
        field('Tags (separate with commas)', tags), field('Private notes', notes))))
  : [h('div', { class: 'form-grid' },
    field('Name', name), field('Type', sport),
    field(`Distance (${c.mi() ? 'miles' : 'km'})`, distance), field('Time', duration),
    field(`Climb (${c.mi() ? 'feet' : 'metres'})`, climb), field('Effort', effort)),
  field('Tags (separate with commas)', tags), field('Private notes', notes)],
  msg, h('div', { class: 'row' }, adding ? h('button', { type: 'button', class: 'quiet', onclick: () => c.go('/activities') }, 'Cancel') : null, h('span', { class: 'spacer' }), submit));
}

// Every figure we hold about an activity: what was used, what each source reported, and what the route adds.
const SOURCE_NAMES = { garmin: 'Garmin', apple: 'Apple Health', strava: 'Strava', google_health: 'Google Health', oura: 'Oura', polar: 'Polar', whoop: 'WHOOP', withings: 'Withings', manual: 'By hand', file: 'File' };

// "Combined" is what Voyageur shows everywhere; each source can also be looked at alone, with only its own numbers and route.
function sourcePicker(c, d, focus, combined, charts) {
  const { h } = c;
  if (!d.sources.length) return null;
  const withRoute = d.sources.filter((s) => d.tracks?.[s.source]);
  // Two recordings from one source (say Health holding a copy from the watch and one from Garmin Connect) say which is which.
  const nameOf = (s) => {
    const base = SOURCE_NAMES[s.source] || s.source;
    if (d.sources.filter((x) => x.source === s.source).length < 2) return base;
    return `${base} · ${[s.origin, s.local_time ? s.local_time.slice(0, 5) : null].filter(Boolean).join(' ') || 'copy'}`;
  };
  const choices = [['all', 'Combined'], ...d.sources.map((s, i) => [String(i), nameOf(s)]), ...(withRoute.length > 1 ? [['overlay', 'Compare routes']] : [])];
  const bar = h('div', { class: 'row', role: 'group', 'aria-label': 'Show this activity from' });
  const pick = (key) => {
    bar.replaceChildren(...choices.map(([k, label]) => h('button', { type: 'button', class: `chip${k === key ? ' on' : ''}`, 'aria-pressed': String(k === key), onclick: () => pick(k) }, label)));
    if (key === 'overlay') {
      focus.replaceChildren(...[h('p', { class: 'muted small' }, 'Every route that came in, drawn on one map so you can see where they agree.'),
        mapCard(h, withRoute.map((s) => d.tracks[s.source].points), '', '', withRoute.map((s) => nameOf(s)))].filter(Boolean));
      charts.replaceChildren();
      return;
    }
    const src = key === 'all' ? null : d.sources[Number(key)];
    focus.replaceChildren(...(src ? sourceView(c, d, src) : combined()).filter(Boolean));
    const t = src ? d.tracks?.[src.source] : d.track;
    charts.replaceChildren(...[t ? trackCards(c, t, src ? { ...d.activity, ...src, id: d.activity.id } : d.activity, { map: false }) : null].filter(Boolean));
  };
  pick('all');
  return d.sources.length > 0 ? bar : null;
}

// Only what one source sent: its own figures, the route it recorded, and how it arrived.
function sourceView(c, d, src) {
  const { h } = c;
  const U = c.mi() ? 1609.344 : 1000;
  const name = SOURCE_NAMES[src.source] || src.source;
  const track = d.tracks?.[src.source] || null;
  const pts = track?.points || [];
  const gps = pts.filter((p) => p[1] != null && p[2] != null);
  const when = (utc) => (utc ? new Date(utc * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' }) : '');
  const tile = ([label, value]) => h('div', {}, h('dt', {}, label), h('dd', { class: 'num' }, value));
  const stats = [
    src.distance_m ? ['Distance', c.fmtDist(src.distance_m, 2)] : null,
    src.duration_s ? ['Time', clock(src.duration_s)] : null,
    pace(c, { ...src, sport: src.sport }),
    src.elevation_m != null ? ['Climb', c.fmtElev(src.elevation_m)] : null,
    src.avg_hr ? ['Avg heart rate', `${Math.round(src.avg_hr)} bpm`] : null,
    src.kcal ? ['Energy', `${Math.round(src.kcal).toLocaleString()} kcal`] : null,
  ].filter(Boolean);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const info = [
    ['Source', name],
    ['Received', when(src.received)],
    ['Sent by', src.origin || ''],
    ['Type it sent', src.sport_raw || ''],
    ['Started', when(src.start_utc)],
    ['Ended', when(src.end_utc)],
    ['Route', track ? `${pts.length.toLocaleString()} points, ${gps.length ? `${gps.length.toLocaleString()} with GPS` : 'no GPS positions'}` : 'None came in'],
    ['Route length', last?.[3] ? `${(last[3] / U).toFixed(2)} ${c.mi() ? 'mi' : 'km'}` : ''],
    ['Route time', last ? clock(last[0] - first[0]) : ''],
    ['Route altitude', pts.some((p) => p[4] != null) ? `${c.fmtElev(Math.max(...pts.map((p) => p[4]).filter((v) => v != null)))} highest` : ''],
    ['Heart rate samples', pts.some((p) => p[5]) ? `${pts.filter((p) => p[5]).length.toLocaleString()} on the route` : ''],
  ].filter(([, v]) => v);
  const hint = track ? null : src.source === 'apple'
    ? 'Apple Health sent no route. With Health Auto Export, turn on Include Route Data in the Workouts automation, then send the last 7 days again.'
    : src.source === 'garmin' ? 'No route has been downloaded from Garmin for this activity yet.' : 'This source has no route.';
  return [
    h('p', { class: 'muted small' }, `Showing only what ${name} sent. Nothing from your other sources is mixed in.`),
    track ? mapCard(h, [pts]) : h('div', { class: 'card' }, h('p', { class: 'muted' }, hint)),
    stats.length ? h('dl', { class: 'card friend-stats' }, stats.map(tile)) : null,
    h('div', { class: 'card stack' }, h('h2', {}, 'How it came in'),
      h('dl', { class: 'facts' }, info.flatMap(([k, v]) => [h('dt', { class: 'muted' }, k), h('dd', {}, v)]))),
  ];
}

// One workout can be kept from friends: their feed, their lists and the totals they see leave it out.
function privacyCard(c, a) {
  const { h } = c;
  const msg = h('div', { role: 'alert' });
  const box = h('input', { type: 'checkbox', checked: !!a.private, onchange: async (e) => {
    const on = e.target.checked;
    try { await c.api(`/api/activities/${a.id}/privacy`, { method: 'POST', body: { private: on } }); a.private = on ? 1 : 0; } catch (x) { e.target.checked = !on; c.showError(msg, x); }
  } });
  // A secret read-only page for this one workout. Anyone with the address can open it until it is turned off.
  const link = h('div', { class: 'stack' });
  const showLink = (path) => {
    const url = path ? `${location.origin}${path}` : null;
    c.fill(link, path
      ? h('div', { class: 'stack' }, h('input', { type: 'text', readonly: true, value: url, 'aria-label': 'Share link', onfocus: (e) => e.target.select() }),
        h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: async () => { try { await navigator.clipboard.writeText(url); } catch { /* the field is selectable */ } } }, 'Copy link'),
          h('button', { class: 'quiet', onclick: async () => { try { await c.api(`/api/activities/${a.id}/share`, { method: 'DELETE' }); showLink(null); } catch (x) { c.showError(msg, x); } } }, 'Turn off link')),
        h('p', { class: 'tiny muted' }, 'Anyone with this link can see the name, distance, time and a route that stops short of your start and finish. No heart rate, notes or photos.'))
      : h('button', { class: 'quiet', onclick: async () => { try { showLink((await c.api(`/api/activities/${a.id}/share`, { method: 'POST', body: {} })).path); } catch (x) { c.showError(msg, x); } } }, '🔗 Share a read-only link'));
  };
  c.api(`/api/activities/${a.id}/share`).then((r) => showLink(r.path)).catch(() => showLink(null));
  // The switch saves as soon as it changes, so it is not an unsaved change of the edit form further down.
  return h('div', { class: 'card stack', 'data-noguard': true }, h('label', { class: 'row check' }, box, h('span', {}, h('strong', {}, 'Keep this workout from friends'), h('span', { class: 'muted small block' }, 'It leaves their feed, their lists and the totals they see. You still see it, and it still counts in your own numbers.'))), link, msg);
}

function allData(c, d) {
  const { h } = c;
  const a = d.activity;
  const U = c.mi() ? 1609.344 : 1000;
  const un = c.mi() ? 'mi' : 'km';
  const when = (utc) => (utc ? new Date(utc * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' }) : '');
  const perUnit = (x) => (x.distance_m && x.duration_s ? (() => { const sec = Math.round(x.duration_s / (x.distance_m / U)); return `${Math.floor(sec / 60)}:${pad(sec % 60)} /${un}`; })() : '');
  const speed = (x) => (x.distance_m && x.duration_s ? `${((x.distance_m / U) / (x.duration_s / 3600)).toFixed(1)} ${c.mi() ? 'mph' : 'km/h'}` : '');
  const rows = [
    ['Name', (x) => x.name || ''],
    ['Sport', (x) => c.sports[x.sport] || x.sport || ''],
    ['Type on the device', (x) => x.sport_raw || ''],
    ['Date', (x) => x.local_date || ''],
    ['Start', (x) => (x.local_time ? x.local_time : '')],
    ['Started (your clock)', (x) => when(x.start_utc)],
    ['Ended (your clock)', (x) => when(x.end_utc)],
    ['Moving time', (x) => (x.duration_s ? clock(x.duration_s) : '')],
    ['Start to finish', (x) => (x.start_utc && x.end_utc ? clock(x.end_utc - x.start_utc) : '')],
    ['Distance', (x) => (x.distance_m ? `${(x.distance_m / U).toFixed(2)} ${un}` : '')],
    ['Pace', perUnit],
    ['Speed', speed],
    ['Climb', (x) => (x.elevation_m != null ? c.fmtElev(x.elevation_m) : '')],
    ['Average heart rate', (x) => (x.avg_hr ? `${Math.round(x.avg_hr)} bpm` : '')],
    ['Energy', (x) => (x.kcal ? `${Math.round(x.kcal).toLocaleString()} kcal` : '')],
    ['Indoors', (x) => (x.indoor ? 'Yes' : '')],
  ];
  const sources = d.sources;
  const names = { garmin: 'Garmin', apple: 'Apple Health', strava: 'Strava', google_health: 'Google Health', oura: 'Oura', polar: 'Polar', whoop: 'WHOOP', withings: 'Withings', manual: 'By hand', file: 'File' };
  const table = h('table', { class: 'list data-table' },
    h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { class: 'r' }, 'Shown'), sources.length ? sources.map((s) => h('th', { class: 'r' }, names[s.source] || s.source)) : null)),
    h('tbody', {}, rows.map(([label, f]) => {
      const used = f(a);
      const each = sources.map((s) => f(s));
      if (!used && !each.some(Boolean)) return null;
      return h('tr', {}, h('td', { class: 'muted' }, label), h('td', { class: 'r' }, used || '–'), each.map((v) => h('td', { class: 'r small muted' }, v || '–')));
    }).filter(Boolean)));

  // What only the route can tell: speeds, altitude and heart rate range.
  const pts = d.track?.points || [];
  const extra = [];
  if (pts.length) {
    const hrs = pts.map((p) => p[5]).filter((v) => v > 0);
    const ele = pts.map((p) => p[4]).filter((v) => v != null);
    let top = 0; let down = 0;
    for (let i = 1; i < pts.length; i += 1) {
      const dt = pts[i][0] - pts[i - 1][0];
      if (dt > 0 && dt <= 60) top = Math.max(top, (pts[i][3] - pts[i - 1][3]) / dt);
      if (pts[i][4] != null && pts[i - 1][4] != null && pts[i][4] < pts[i - 1][4]) down += pts[i - 1][4] - pts[i][4];
    }
    extra.push(['Route points', String(pts.length)], ['Route length', `${(pts.at(-1)[3] / U).toFixed(2)} ${un}`]);
    if (top > 0) extra.push(['Fastest stretch', c.mi() ? `${(top * 2.23694).toFixed(1)} mph` : `${(top * 3.6).toFixed(1)} km/h`]);
    if (hrs.length) extra.push(['Highest heart rate', `${Math.max(...hrs)} bpm`], ['Lowest heart rate', `${Math.min(...hrs)} bpm`]);
    if (ele.length) extra.push(['Highest point', c.fmtElev(Math.max(...ele))], ['Lowest point', c.fmtElev(Math.min(...ele))], ['Total descent', c.fmtElev(down)]);
  }
  const more = [['Activity number', String(a.id)], ['Last changed', when(a.updated_at)], a.effort ? ['Effort', `${a.effort} of 10`] : null,
    Object.keys(d.edits || {}).length ? ['Corrected by you', Object.keys(d.edits).join(', ')] : null, a.tags ? ['Tags', a.tags.split(',').join(', ')] : null].filter(Boolean);
  return h('div', { class: 'card stack' }, h('h2', {}, 'All the data'),
    h('p', { class: 'small muted' }, sources.length > 1 ? 'Shown is what the app counts. Each source’s own figures are beside it.' : 'Everything held for this activity.'),
    table,
    extra.length ? h('table', { class: 'list' }, h('tbody', {}, [...extra, ...more].map(([k, v]) => h('tr', {}, h('td', { class: 'muted' }, k), h('td', { class: 'r' }, v))))) : more.length ? h('table', { class: 'list' }, h('tbody', {}, more.map(([k, v]) => h('tr', {}, h('td', { class: 'muted' }, k), h('td', { class: 'r' }, v))))) : null,
    sources.length > 1 && !a.hidden ? h('div', { class: 'stack' }, h('p', { class: 'small muted' }, 'Not the same workout? Pull one recording out into its own activity:'),
      h('div', { class: 'row' }, sources.map((s) => h('button', { type: 'button', class: 'quiet small', onclick: async () => {
        if (!confirm(`Make the ${names[s.source] || s.source} recording its own activity? Later syncs keep them apart.`)) return;
        try { const r = await c.api(`/api/activities/${a.id}/recordings/${s.id}/split`, { method: 'POST', body: {} }); c.go(`/activities/${r.id}`); } catch (e) { c.showError(table, e); }
      } }, `Split off ${names[s.source] || s.source}`)))) : null,
    d.track ? null : h('p', { class: 'muted small' }, 'No route recorded here yet. Import your Apple Health export, or this workout’s GPX, TCX or FIT file, in Connections.'));
}

// How long this workout needs to recover from, and what has shortened or lengthened that so far.
function recoveryCard(c, r) {
  const { h } = c;
  if (!r) return null;
  const when = new Date(r.readyAt * 1000).toLocaleString(undefined, { weekday: 'short', hour: 'numeric' });
  const parts = [];
  if (r.off) parts.push(`${r.notes.map((n) => (n === 'sleep' ? 'Sleep' : n === 'a nap' ? 'a nap' : 'rest')).join(', ').replace(/, ([^,]*)$/, ' and $1')} took off ${r.off} h`);
  if (r.added) parts.push(`feeling unwell added ${r.added} h`);
  return h('div', { class: 'card stack recovery-card' },
    h('h2', {}, 'Recovery'),
    h('div', { class: 'value' }, r.done ? 'Recovered' : `${r.left} h to go`),
    h('p', { class: 'small' }, r.done ? `About ${r.hours} h after this session, so you were ready by ${when}.` : `About ${r.hours} h for this session, so ready by ${when}.`),
    parts.length ? h('p', { class: 'small' }, `${parts.join(', ').replace(/^./, (x) => x.toUpperCase())}.`) : h('p', { class: 'small muted' }, 'Sleep, naps and relaxing things like stretching, sauna or a massage shorten it.'),
    h('p', { class: 'tiny muted' }, 'A rule of thumb from how big the session was, not a medical measure.'));
}

export async function viewActivity(c, id) {
  const { h, nav } = c;
  const body = h('div', { class: 'stack prog workout-page' }, skeleton(h, 'page'));
  const back = h('a', { href: '/activities', onclick: nav, class: 'small' }, '‹ Activity');
  if (id === 'new') {
    c.shell(h('div', {}, h('h1', {}, 'Add an activity'), h('div', { class: 'card' }, activityForm(c, {}, { adding: true }))));
    return;
  }
  c.shell(h('div', {}, back, body));
  let d;
  let given = null;
  try { [d, given] = await Promise.all([c.api(`/api/activities/${id}?today=${localDate()}`), c.api(`/api/activities/${id}/reactions`).catch(() => null)]); } catch (e) { return c.showError(body, e); }
  const a = d.activity;
  const msg = h('div', { role: 'alert' });
  const tile = ([label, value]) => h('div', {}, h('dt', {}, label), h('dd', { class: 'num' }, value));
  const stats = [
    a.distance_m ? ['Distance', c.fmtDist(a.distance_m, 2)] : null,
    a.duration_s ? ['Time', clock(a.duration_s)] : null,
    pace(c, a),
    a.elevation_m != null ? ['Climb', c.fmtElev(a.elevation_m)] : null,
    a.avg_hr ? ['Avg heart rate', `${Math.round(a.avg_hr)} bpm`] : null,
    a.kcal ? ['Energy', `${Math.round(a.kcal).toLocaleString()} kcal`] : null,
    a.effort ? ['Effort', `${a.effort} of 10`] : null,
  ].filter(Boolean);
  const act = async (method, path) => { try { await c.api(path, { method }); c.render(); } catch (e) { c.showError(msg, e); } };
  const several = d.sources.length > 1;
  const combined = () => [d.track ? mapCard(h, [d.track.points]) : null, stats.length ? h('dl', { class: 'card friend-stats' }, stats.map(tile)) : null];
  const focus = h('div', { class: 'stack' }, combined());
  const charts = h('div', { class: 'stack' }, d.track ? trackCards(c, d.track, d.activity, { map: false }) : null);
  c.fill(body,
    h('div', { class: 'page-title' }, h('p', { class: 'eyebrow' }, `${c.sports[a.sport] || a.sport}${kindLabel(a.sport, a.kind) ? ` · ${kindLabel(a.sport, a.kind)}` : ''} · ${c.fmtDate(a.local_date)}${a.local_time ? ` at ${a.local_time}` : ''} `, c.sourceBadge(a.sources)),
      h('h1', {}, a.name || c.sports[a.sport] || a.sport)),
    a.hidden ? null : h('p', { class: 'small' }, h('a', { href: '#compare', onclick: (e) => { e.preventDefault(); document.getElementById('compare')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 'Compare with another workout')),
    a.hidden ? h('div', { class: 'notice row' }, h('span', { class: 'grow' }, 'This activity is removed. It does not count in any totals.'), h('button', { onclick: () => act('POST', `/api/activities/${a.id}/restore`) }, 'Restore')) : null,
    sourcePicker(c, d, focus, combined, charts),
    focus,
    given && (given.kudos || given.comments.length) ? h('div', { class: 'card' }, h('h2', {}, 'From friends'), reactionBar(c, a.id, given, { own: true })) : null,
    recoveryCard(c, d.recovery),
    a.tags ? tagChips(c, a.tags.split(',')) : null,
    a.notes ? h('div', { class: 'card' }, h('h2', {}, 'Notes'), h('p', { class: 'notes' }, a.notes)) : null,
    a.hidden ? null : reflectionCard(c, a.id, a.effort),
    d.track?.points.some((p) => p[1] != null && p[2] != null) ? h('p', { class: 'small' }, h('a', { href: `/api/activities/${a.id}/gpx`, download: `voyageur-${a.id}.gpx` }, 'Download route (GPX)')) : null,
    charts,
    d.lifting?.length ? h('div', { class: 'card stack' }, h('h2', {}, 'Sets'), d.lifting.map((s) => h('div', {}, liftList(c, s), h('a', { class: 'small', href: `/strength?session=${s.id}`, onclick: nav }, 'Edit in the strength log')))) : null,
    photoCard(c, d, () => viewActivity(c, id)),
    weatherCard(c, d),
    placeCards(c, d),
    shareCard(c, d),
    d.zones ? h('div', { class: 'card stack' }, h('h2', {}, 'Heart rate zones'), zoneRows(c, d.zones.seconds), h('p', { class: 'muted small' }, `Based on a maximum of ${d.zones.max.value} bpm${d.zones.max.estimated ? ', your highest recorded' : ''}. Change it under Progress.`)) : null,
    privacyCard(c, a),
    h('details', { class: 'card' }, h('summary', {}, 'Fix or annotate'),
      activityForm(c, a, { adding: false }),
      Object.keys(d.edits).length ? h('p', {}, h('button', { onclick: async () => { try { await c.api(`/api/activities/${a.id}`, { method: 'PUT', body: { reset: true } }); c.render(); } catch (e) { c.showError(msg, e); } } }, 'Undo my corrections')) : null),
    allData(c, d),
    msg,
    a.hidden ? null : h('p', {}, h('button', { class: 'danger', onclick: () => {
      if (confirm(`Remove this activity${several ? `, including all ${d.sources.length} recordings,` : ''} from your totals? You can restore it from the Removed list at the end of the Activity list.`)) act('DELETE', `/api/activities/${a.id}`);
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

// The year as a heat map, with a month and its days below, drawn into `body`.
async function drawCalendar(c, body, year) {
  const { h, nav } = c;
  let r;
  try { r = await c.api(`/api/calendar?year=${year}&today=${localDate()}`); } catch (e) { return c.showError(body, e); }
  const days = new Map();
  for (const a of r.items) days.set(a.local_date, [...(days.get(a.local_date) || []), a]);
  const minutes = (date) => (days.get(date) || []).reduce((s, a) => s + (a.duration_s || 0), 0) / 60;
  const level = (date) => { const m = minutes(date); return !days.has(date) ? 0 : m < 30 ? 1 : m < 60 ? 2 : m < 120 ? 3 : 4; };
  const startDow = c.weekStart() === 'sun' ? 0 : 1;
  const column = (d) => (d.getDay() - startDow + 7) % 7;
  const heading = Array.from({ length: 7 }, (_, i) => ['S', 'M', 'T', 'W', 'T', 'F', 'S'][(i + startDow) % 7]);
  const today = new Date();
  const todayIso = iso(today.getFullYear(), today.getMonth(), today.getDate());
  // Another year starts on its last month (or this month, for this year), not on whatever the last one showed.
  if (year !== monthYear) { month = year === today.getFullYear() ? today.getMonth() : 11; monthYear = year; }
  const monthBox = h('div', { class: 'card' });
  const totalsBox = h('div', { class: 'p-grid cal-totals' });
  const dayBox = h('div');
  const KIND = { rest: 'Rest', illness: 'Illness', injury: 'Injury' };
  const offOn = (date) => r.timeOff.find((x) => date >= x.from && date <= x.to);
  const planned = new Map();
  for (const p of r.planned || []) planned.set(p.date, [...(planned.get(p.date) || []), p]);

  function showDay(date) {
    const list = days.get(date) || [];
    c.fill(dayBox, h('div', { class: 'card' }, h('h2', {}, c.fmtDate(date)),
      list.length ? h('ul', { class: 'plain' }, list.map((a) => h('li', {}, h('a', { href: `/activities/${a.id}`, onclick: nav },
        `${a.name || c.sports[a.sport] || a.sport}`), h('span', { class: 'muted small' }, ` ${[a.distance_m ? c.fmtDist(a.distance_m, 1) : null, a.duration_s ? clock(a.duration_s) : null].filter(Boolean).join(' · ')}`))))
        : h('p', { class: 'muted' }, offOn(date) || planned.has(date) ? '' : 'Rest day.'),
      (planned.get(date) || []).map((p) => h('p', { class: 'small' }, h('span', { class: 'badge' }, 'Planned'), ` ${p.title}`, p.detail ? h('span', { class: 'muted' }, ` · ${p.detail}`) : null, h('span', { class: 'muted' }, ` (${p.race})`))),
      h('p', { class: 'small' }, h('a', { href: `/?date=${date}`, onclick: nav }, 'Open this day')),
      offOn(date) ? h('p', { class: 'small' }, h('strong', {}, KIND[offOn(date).kind]), offOn(date).note ? ` · ${offOn(date).note}` : '') : null));
  }
  function drawMonth() {
    const first = new Date(year, month, 1);
    const inMonth = new Date(year, month + 1, 0).getDate();
    const dates = Array.from({ length: inMonth }, (_, i) => iso(year, month, i + 1));
    const active = dates.filter((d) => days.has(d));
    const step = (n) => { month += n; dayBox.replaceChildren(); drawMonth(); };
    const sessions = active.reduce((n, d) => n + days.get(d).length, 0);
    c.fill(totalsBox,
      h('div', { class: 'card dk dk-plum' }, h('div', { class: 'tiny muted' }, 'Active days'), h('div', { class: 'p-value num' }, String(active.length)), h('div', { class: 'tiny muted' }, count(sessions, 'session'))),
      h('div', { class: 'card' }, h('div', { class: 'tiny muted' }, 'Time'), h('div', { class: 'p-value num' }, c.fmtDuration(active.reduce((t, d) => t + minutes(d) * 60, 0))), h('div', { class: 'tiny muted' }, 'this month')));
    c.fill(monthBox,
      h('div', { class: 'cal-head' },
        h('button', { 'aria-label': 'Previous month', disabled: month === 0, onclick: () => step(-1) }, '‹'),
        h('h2', {}, MONTHS[month]),
        h('button', { 'aria-label': 'Next month', disabled: month === 11, onclick: () => step(1) }, '›')),
      h('div', { class: 'cal' }, heading.map((x) => h('span', { class: 'cal-dow' }, x)),
        Array.from({ length: column(first) }, () => h('span')),
        dates.map((date, i) => h('button', { class: `cal-day l${level(date)}${date === todayIso ? ' today' : ''}${offOn(date) ? ' off' : ''}${planned.has(date) && !days.has(date) ? ' planned' : ''}`, 'aria-label': `${c.fmtDate(date)}: ${count((days.get(date) || []).length, 'session')}${days.has(date) ? `, ${spokenHm(Math.round(minutes(date)) * 60)}` : ''}${planned.has(date) ? `, planned: ${planned.get(date).map((p) => p.title).join(', ')}` : ''}`, onclick: () => showDay(date) },
          h('span', {}, i + 1), days.has(date) ? h('small', {}, fmtDuration(Math.round(minutes(date)) * 60)) : planned.has(date) ? h('small', {}, 'Plan') : offOn(date) ? h('small', {}, KIND[offOn(date).kind]) : null))));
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
  c.fill(body, monthBox, totalsBox, dayBox,
    h('div', { class: 'card' }, h('h2', {}, `${year} at a glance`), heat,
      h('p', { class: 'muted small' }, `${count(days.size, 'active day')}. Darker means more time.`)));
}

// The calendar page: a year picker, the month grid and the year heat map.
export function calendarSection(c) {
  const { h } = c;
  let year = new Date().getFullYear();
  const body = h('div', { class: 'stack' });
  const load = () => { body.replaceChildren(skeleton(h, 'page')); drawCalendar(c, body, year); };
  const years = new Set([year, ...(c.me().years || [])]);
  const pick = h('select', { 'aria-label': 'Year', onchange: (e) => { year = Number(e.target.value); load(); } },
    [...years].sort((a, b) => b - a).map((y) => h('option', { value: y, selected: y === year }, y)));
  load();
  return h('div', { class: 'stack', id: 'calendar' }, h('div', { class: 'row' }, pick), body);
}
