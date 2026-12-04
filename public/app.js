// Ridgeline PWA. Plain JS, no frameworks. All user data is inserted with textContent, never innerHTML.

const state = { me: null, year: new Date().getFullYear(), route: location.pathname };
const $app = document.getElementById('app');
const SPORT_LABEL = { run: 'Running', ride: 'Cycling', swim: 'Swimming', walk: 'Walking', hike: 'Hiking', strength: 'Strength', yoga: 'Yoga & mobility', row: 'Rowing & paddling', ski: 'Snow sports', cardio: 'Cardio', other: 'Other' };
const METRIC = {
  resting_hr: { label: 'Resting heart rate', fmt: (v) => `${Math.round(v)} bpm`, lowerIsBetter: true },
  hrv_rmssd: { label: 'HRV (Garmin, overnight)', fmt: (v) => `${Math.round(v)} ms` },
  hrv_sdnn: { label: 'HRV (Apple, SDNN)', fmt: (v) => `${Math.round(v)} ms` },
  sleep_s: { label: 'Sleep', fmt: (v) => fmtDuration(v) },
  steps: { label: 'Steps', fmt: (v) => Math.round(v).toLocaleString() },
  weight_kg: { label: 'Weight', fmt: (v) => (state.me?.settings.units === 'mi' ? `${(v * 2.20462).toFixed(1)} lb` : `${v.toFixed(1)} kg`), neutral: true },
  vo2max: { label: 'VO₂ max', fmt: (v) => v.toFixed(1) },
  stress: { label: 'Stress (Garmin)', fmt: (v) => Math.round(v), lowerIsBetter: true },
};

// ---------- tiny DOM helpers ----------
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v; // CSSOM, allowed by the strict CSP (attributes are not)
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
// replaceChildren() would print "null" for skipped optional parts, so filter them out.
function fill(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
}
const SVGNS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const c of children.flat()) if (c) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

// ---------- API ----------
async function api(path, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') {
    headers['X-CSRF-Token'] = state.me?.csrf || '';
    if (body !== undefined) headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin', cache: 'no-store' });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401 && path !== '/api/me') { location.reload(); throw new Error('Signed out'); }
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}

// ---------- formatting ----------
const mi = () => state.me?.settings.units === 'mi';
const fmtDist = (m, digits = 1) => (m == null ? '—' : mi() ? `${(m / 1609.344).toFixed(digits)} mi` : `${(m / 1000).toFixed(digits)} km`);
const fmtElev = (m) => (m == null ? '—' : mi() ? `${Math.round(m * 3.28084).toLocaleString()} ft` : `${Math.round(m).toLocaleString()} m`);
function fmtDuration(sec) {
  if (sec == null) return '—';
  const hrs = Math.floor(sec / 3600);
  const mins = Math.round((sec % 3600) / 60);
  return hrs ? `${hrs}h ${String(mins).padStart(2, '0')}m` : `${mins} min`;
}
const storyFormat = () => ({
  dist: (m) => (mi() ? { value: m / 1609.344, unit: 'mi' } : { value: m / 1000, unit: 'km' }),
  distText: (m) => fmtDist(m, 1),
  elev: (m) => (mi() ? { value: m * 3.28084, unit: 'ft' } : { value: m, unit: 'm' }),
  elevText: (m) => fmtElev(m),
  duration: (sec) => fmtDuration(sec),
});
const fmtHours = (sec) => `${Math.round(sec / 3600).toLocaleString()} h`;
const fmtDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const fmtWhen = (t) => (t ? new Date(t * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'never');
function sourceBadge(sources) {
  const list = String(sources || '').split(',').filter(Boolean);
  if (list.length > 1) return h('span', { class: 'badge both', title: 'Recorded by both, counted once' }, 'Garmin + Apple');
  if (list[0] === 'garmin') return h('span', { class: 'badge garmin' }, 'Garmin');
  if (list[0] === 'apple') return h('span', { class: 'badge apple' }, 'Apple');
  return null;
}
function delta(cur, prev, { lowerIsBetter = false, neutral = false, fmt = (x) => x } = {}) {
  if (prev == null || cur == null || prev === 0) return h('span', { class: 'delta' }, '');
  const d = cur - prev;
  const good = lowerIsBetter ? d < 0 : d > 0;
  if (Math.abs(d / prev) < 0.01) return h('span', { class: 'delta' }, 'Steady vs prior 30 days');
  const cls = neutral ? '' : good ? 'up' : 'down';
  return h('span', { class: `delta ${cls}` }, `${d >= 0 ? '+' : '−'}${fmt(Math.abs(d))} vs prior 30 days`);
}

// ---------- charts ----------
function barChart(values, { labels = [], ref = null, height = 140, highlightLast = false } = {}) {
  const w = 600;
  const pad = { l: 26, r: 6, t: 8, b: 20 };
  const max = Math.max(1, ref || 0, ...values);
  const bw = (w - pad.l - pad.r) / Math.max(1, values.length);
  const y = (v) => pad.t + (height - pad.t - pad.b) * (1 - v / max);
  const svg = s('svg', { class: 'chart', viewBox: `0 0 ${w} ${height}`, role: 'img' });
  svg.append(s('line', { class: 'axis', x1: pad.l, x2: w - pad.r, y1: y(0), y2: y(0) }));
  svg.append(s('text', { x: 0, y: y(max) + 4 }, Math.round(max)));
  values.forEach((v, i) => {
    const bh = y(0) - y(v);
    const cls = highlightLast && i === values.length - 1 ? 'bar' : highlightLast ? 'bar dim' : 'bar';
    svg.append(s('rect', { class: cls, x: pad.l + i * bw + bw * 0.15, y: y(v), width: Math.max(1, bw * 0.7), height: Math.max(0, bh), rx: Math.min(3, bw * 0.2) }, s('title', {}, `${labels[i] || ''}: ${Math.round(v * 10) / 10}`)));
    if (labels[i]) {
      svg.append(s('text', { x: pad.l + i * bw + bw / 2, y: height - 4, 'text-anchor': 'middle' }, labels[i]));
    }
  });
  if (ref) svg.append(s('line', { class: 'ref', x1: pad.l, x2: w - pad.r, y1: y(ref), y2: y(ref) }, s('title', {}, `Usual week: ${ref}`)));
  return svg;
}

function lineChart(series, { height = 90 } = {}) {
  const w = 600;
  const pad = { l: 4, r: 4, t: 6, b: 6 };
  if (series.length < 2) return h('p', { class: 'muted small' }, 'Not enough data yet.');
  const xs = series.map(([d]) => Date.parse(d));
  const vs = series.map(([, v]) => v);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  let [v0, v1] = [Math.min(...vs), Math.max(...vs)];
  if (v0 === v1) { v0 -= 1; v1 += 1; }
  const X = (x) => pad.l + ((x - x0) / Math.max(1, x1 - x0)) * (w - pad.l - pad.r);
  const Y = (v) => pad.t + (1 - (v - v0) / (v1 - v0)) * (height - pad.t - pad.b);
  // 7-point rolling mean for a calm trend line, raw values as faint dots.
  const smooth = vs.map((_, i) => {
    const win = vs.slice(Math.max(0, i - 6), i + 1);
    return win.reduce((a, b) => a + b, 0) / win.length;
  });
  const svg = s('svg', { class: 'chart', viewBox: `0 0 ${w} ${height}`, preserveAspectRatio: 'none', role: 'img' });
  const dots = s('g', { class: 'dots' });
  if (series.length < 400) series.forEach(([d, v]) => dots.append(s('circle', { cx: X(Date.parse(d)), cy: Y(v), r: 1.6 })));
  svg.append(dots);
  svg.append(s('path', { class: 'line', d: smooth.map((v, i) => `${i ? 'L' : 'M'}${X(xs[i]).toFixed(1)},${Y(v).toFixed(1)}`).join('') }));
  return svg;
}

// ---------- layout ----------
function shell(content) {
  const link = (href, label) => h('a', { href, 'aria-current': state.route === href ? 'page' : null, onclick: nav }, label);
  $app.replaceChildren(
    h('header', { class: 'top' },
      h('a', { class: 'brand', href: '/', onclick: nav }, h('img', { src: '/icon.svg', alt: '' }), 'Ridgeline'),
      h('nav', { class: 'tabs' }, link('/', 'Dashboard'), link('/activities', 'Activities'), link('/sync', 'Sync'), link('/settings', 'Settings'))),
    h('main', { class: 'page' }, content),
  );
}
function nav(ev) {
  const href = ev.currentTarget.getAttribute('href');
  if (!href || ev.metaKey || ev.ctrlKey) return;
  ev.preventDefault();
  go(href);
}
function go(path) {
  if (path !== location.pathname + location.search) history.pushState({}, '', path);
  state.route = path.split('?')[0];
  render();
}
window.addEventListener('popstate', () => { state.route = location.pathname; render(); });

function yearPicker(onChange) {
  const years = new Set([new Date().getFullYear(), ...(state.me.years || [])]);
  return h('select', { 'aria-label': 'Year', onchange: (e) => { state.year = Number(e.target.value); onChange(); } },
    [...years].sort((a, b) => b - a).map((y) => h('option', { value: y, selected: y === state.year }, y)));
}

function showError(where, err) {
  where.replaceChildren(h('div', { class: 'notice err' }, err.message || String(err)));
}

// ---------- views ----------
async function viewDashboard() {
  const body = h('div', { class: 'stack page-stack' }, h('p', { class: 'muted' }, 'Loading…'));
  const reload = () => viewDashboard();
  shell(h('div', {}, h('div', { class: 'section-title' }, h('h1', {}, 'Your year'), yearPicker(reload)), body));
  let d;
  try { d = await api(`/api/dashboard?year=${state.year}`); } catch (e) { return showError(body, e); }

  if (!d.totals.sessions && !Object.keys(d.body).length) {
    fill(body, h('div', { class: 'card empty' },
      h('h2', {}, 'Nothing here yet'),
      h('p', { class: 'muted' }, 'Connect Garmin or import your Apple Health export to fill your dashboard.'),
      h('a', { class: 'btn primary', href: '/sync', onclick: nav }, 'Set up sync')));
    return;
  }

  const t = d.totals;
  const ytd = d.ytdCompare;
  const isCurrentYear = d.year === new Date().getFullYear();
  const { thisWeek, usualWeek } = d.onTrack;
  let verdict = 'Rest weeks count too. Your usual week is the middle of the last 52.';
  if (isCurrentYear) {
    if (usualWeek === 0) verdict = 'Once you have a few weeks of history, this compares each week with your usual one.';
    else if (thisWeek >= usualWeek) verdict = 'You are on track: this week already matches your usual week.';
    else verdict = `${usualWeek - thisWeek} more session${usualWeek - thisWeek === 1 ? '' : 's'} to reach your usual week.`;
  }

  const tile = (label, value, sub) => h('div', { class: 'card tile' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), sub ? h('div', { class: 'delta' }, sub) : null);
  const vsLast = (cur, prev, fmt) => (prev ? `${cur >= prev ? '+' : '−'}${fmt(Math.abs(cur - prev))} vs this point last year` : null);

  const weeks = d.weeks;
  const months = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  const sports = Object.entries(d.bySport).sort((a, b) => b[1].duration_s - a[1].duration_s);
  const maxSport = Math.max(1, ...sports.map(([, v]) => v.duration_s));
  const recLabel = { longest_run: 'Longest run', longest_ride: 'Longest ride', longest_swim: 'Longest swim', longest_walk: 'Longest walk or hike', longest_duration: 'Longest session', most_elevation: 'Most climbing' };

  fill(body,
    h('button', { class: 'wrapped-banner', onclick: () => go(`/wrapped?year=${d.year}`) },
      h('span', { style: 'font-size:2rem' }, '🎬'),
      h('span', {}, h('strong', {}, `Your ${d.year} in review`), h('span', { class: 'small' }, isCurrentYear && new Date().getMonth() < 11 ? 'Your story so far, Wrapped-style' : 'Your year as a story you can share')),
      h('span', { class: 'play' }, 'Play ▶')),
    isCurrentYear ? h('div', { class: 'card hero' },
      h('div', {}, h('div', { class: 'big' }, `${thisWeek}`), h('div', { class: 'muted small' }, 'sessions this week')),
      h('div', {}, h('div', { class: 'big muted' }, `${usualWeek % 1 ? usualWeek.toFixed(1) : usualWeek}`), h('div', { class: 'muted small' }, 'your usual week')),
      h('p', { style: null, class: 'spacer' }, verdict)) : null,
    h('div', { class: 'grid tiles', style: null }, [
      tile('Sessions', t.sessions.toLocaleString(), vsLast(t.sessions, ytd.sessions, (x) => x)),
      tile('Distance', fmtDist(t.distance_m, 0), vsLast(t.distance_m, ytd.distance_m, (x) => fmtDist(x, 0))),
      tile('Time', fmtHours(t.duration_s), vsLast(t.duration_s, ytd.duration_s, fmtHours)),
      tile('Climbing', fmtElev(t.elevation_m)),
      tile('Active days', t.active_days.toLocaleString()),
      tile('Streak', `${d.streaks.current} d`, `Longest: ${d.streaks.longest} days`),
    ]),
    t.merged ? h('p', { class: 'muted small', style: null }, `${t.merged} session${t.merged === 1 ? ' was' : 's were'} recorded by both Garmin and Apple Health and ${t.merged === 1 ? 'is' : 'are'} counted once.`) : null,
    h('div', { class: 'section-title' }, h('h2', {}, 'Sessions per week')),
    h('div', { class: 'card' }, barChart(weeks.map((w) => w.sessions), { labels: weeks.map((w) => (w.start.slice(8, 10) <= '07' ? months[Number(w.start.slice(5, 7)) - 1] : '')), ref: usualWeek || null, highlightLast: isCurrentYear }),
      h('p', { class: 'muted small' }, 'Dashed line: your usual week.')),
    h('div', { class: 'grid cols-2', style: null },
      h('div', { class: 'card' }, h('h2', {}, 'Distance by month'),
        barChart(d.byMonth.map((m) => (mi() ? m.distance_m / 1609.344 : m.distance_m / 1000)), { labels: months })),
      h('div', { class: 'card' }, h('h2', {}, 'Sports'),
        sports.length ? h('div', { class: 'bars' }, sports.map(([k, v]) => h('div', { class: 'bar-row' },
          h('span', {}, SPORT_LABEL[k] || k),
          h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill', style: `width:${((v.duration_s / maxSport) * 100).toFixed(1)}%` })),
          h('span', { class: 'muted small num' }, `${v.sessions} · ${fmtHours(v.duration_s)}`)))) : h('p', { class: 'muted' }, 'No sessions this year.'))),
    Object.keys(d.records).length ? h('div', {},
      h('div', { class: 'section-title' }, h('h2', {}, 'Records this year')),
      h('div', { class: 'grid tiles' }, Object.entries(recLabel).filter(([k]) => d.records[k]).map(([k, label]) => {
        const r = d.records[k];
        const v = k === 'longest_duration' ? fmtDuration(r.value) : k === 'most_elevation' ? fmtElev(r.value) : fmtDist(r.value, k === 'longest_swim' ? 2 : 1);
        return tile(label, v, `${fmtDate(r.date)}${r.name ? ` · ${r.name}` : ''}`);
      }))) : null,
    Object.keys(d.body).length ? h('div', {},
      h('div', { class: 'section-title' }, h('h2', {}, 'Body'), h('span', { class: 'muted small' }, 'Line: 7-day average')),
      h('div', { class: 'grid cols-2' }, Object.entries(METRIC).filter(([k]) => d.body[k]).map(([k, meta]) => {
        const b = d.body[k];
        const srcs = Object.keys(b.sources);
        return h('div', { class: 'card' },
          h('div', { class: 'row' }, h('h3', {}, meta.label), h('span', { class: 'spacer' }), srcs.length > 1 ? sourceBadge('garmin,apple') : sourceBadge(srcs[0])),
          h('div', { class: 'tile' },
            h('div', { class: 'value' }, b.avg30 != null ? meta.fmt(b.avg30) : meta.fmt(b.latest[1])),
            h('div', { class: 'label' }, b.avg30 != null ? '30-day average' : `Latest, ${fmtDate(b.latest[0])}`),
            delta(b.avg30, b.prev30, { ...meta, fmt: meta.fmt })),
          lineChart(b.series));
      }))) : null,
  );
}

async function viewActivities() {
  const list = h('div', {}, h('p', { class: 'muted' }, 'Loading…'));
  let sport = '';
  let offset = 0;
  const tbody = h('tbody');
  const more = h('button', { onclick: () => load(false) }, 'Show more');
  const sportSel = h('select', { 'aria-label': 'Sport', onchange: (e) => { sport = e.target.value; load(true); } },
    h('option', { value: '' }, 'All sports'), Object.entries(SPORT_LABEL).map(([k, v]) => h('option', { value: k }, v)));
  shell(h('div', {}, h('div', { class: 'section-title' }, h('h1', {}, 'Activities'), h('div', { class: 'row' }, sportSel, yearPicker(() => load(true)))), list));

  async function load(reset) {
    if (reset) { offset = 0; tbody.replaceChildren(); }
    let r;
    try { r = await api(`/api/activities?year=${state.year}&sport=${encodeURIComponent(sport)}&offset=${offset}&limit=50`); } catch (e) { return showError(list, e); }
    offset += r.items.length;
    for (const a of r.items) {
      tbody.append(h('tr', {},
        h('td', {}, h('div', {}, a.name || SPORT_LABEL[a.sport] || a.sport), h('div', { class: 'muted small' }, fmtDate(a.local_date), ' · ', SPORT_LABEL[a.sport] || a.sport)),
        h('td', { class: 'r' }, a.distance_m ? fmtDist(a.distance_m, 2) : '—'),
        h('td', { class: 'r hide-sm' }, fmtDuration(a.duration_s)),
        h('td', { class: 'r hide-sm' }, a.elevation_m ? fmtElev(a.elevation_m) : '—'),
        h('td', { class: 'r hide-sm' }, a.avg_hr ? `${Math.round(a.avg_hr)}` : '—'),
        h('td', { class: 'r' }, sourceBadge(a.sources))));
    }
    if (!offset) list.replaceChildren(h('div', { class: 'card empty' }, h('p', { class: 'muted' }, 'No activities for this filter.')));
    else {
      fill(list, h('div', { class: 'card' }, h('table', { class: 'list' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Activity'), h('th', { class: 'r' }, 'Distance'), h('th', { class: 'r hide-sm' }, 'Time'), h('th', { class: 'r hide-sm' }, 'Climb'), h('th', { class: 'r hide-sm' }, 'Avg HR'), h('th', { class: 'r' }, 'Source'))),
        tbody)), r.items.length === 50 ? h('p', { style: null }, more) : null);
    }
  }
  load(true);
}

async function viewSync() {
  const garminCard = h('div', { class: 'card stack' }, h('p', { class: 'muted' }, 'Loading…'));
  const appleCard = h('div', { class: 'card stack' });
  const shortcutCard = h('div', { class: 'card stack' });
  const logCard = h('div', { class: 'card' });
  shell(h('div', {}, h('h1', {}, 'Sync'),
    h('p', { class: 'muted' }, 'Use Garmin, Apple Health, or both. When both record the same workout or day, Ridgeline keeps it once.'),
    h('div', { class: 'grid cols-2' }, garminCard, appleCard), h('div', { class: 'grid cols-2', style: null }, shortcutCard, logCard)));

  let src;
  try { src = await api('/api/sources'); } catch (e) { return showError(garminCard, e); }
  renderGarmin(garminCard, src);
  renderApple(appleCard, src);
  renderShortcut(shortcutCard);
  fill(logCard, h('h2', {}, 'Recent syncs'), src.log.length ? h('table', { class: 'list' }, h('tbody', {}, src.log.map((l) => h('tr', {},
    h('td', {}, h('span', { class: `badge ${l.source}` }, l.source === 'garmin' ? 'Garmin' : 'Apple')),
    h('td', { class: 'small' }, h('div', {}, l.summary || ''), h('div', { class: 'muted' }, fmtWhen(l.at))),
    h('td', { class: 'r' }, h('span', { class: `badge ${l.ok ? 'ok' : 'err'}` }, l.ok ? 'OK' : 'Error')))))) : h('p', { class: 'muted' }, 'No syncs yet.'));

  // Refresh while a Garmin sync is running.
  if (src.garmin.running || src.garmin.status === 'syncing' || src.garmin.status === 'new') {
    setTimeout(() => { if (state.route === '/sync') viewSync(); }, 5000);
  }
}

function renderGarmin(card, src) {
  const g = src.garmin;
  const msg = h('div');
  const keyInput = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Paste your Garmin personal API key', 'aria-label': 'Garmin API key' });
  const save = h('button', { class: 'primary', onclick: async () => {
    save.disabled = true;
    msg.replaceChildren(h('p', { class: 'muted' }, 'Checking the key with Garmin…'));
    try {
      const r = await api('/api/garmin', { method: 'PUT', body: { apiKey: keyInput.value } });
      keyInput.value = '';
      msg.replaceChildren(h('div', { class: 'notice' }, r.message));
      setTimeout(viewSync, 1500);
    } catch (e) { showError(msg, e); }
    save.disabled = false;
  } }, g.connected ? 'Replace key' : 'Connect');

  const statusBadge = g.status === 'ok' ? h('span', { class: 'badge ok' }, 'Connected')
    : g.status === 'auth_error' ? h('span', { class: 'badge err' }, 'Key rejected')
      : g.status === 'error' ? h('span', { class: 'badge err' }, 'Last sync failed')
        : g.connected ? h('span', { class: 'badge garmin' }, 'Syncing…') : null;

  const purge = h('input', { type: 'checkbox', id: 'purge-garmin' });
  fill(card, 
    h('h2', {}, 'Garmin', statusBadge),
    g.connected ? h('div', {},
      h('p', { class: 'small' }, `Last sync: ${fmtWhen(g.last_sync_at)}. Syncs automatically every few hours.`),
      g.last_error ? h('div', { class: 'notice err small' }, g.last_error) : null,
      h('p', { class: 'muted small' }, `${src.activityRecords.garmin || 0} activities and ${src.dailyRecords.garmin?.n || 0} daily values from Garmin.`),
      h('div', { class: 'row' },
        h('button', { onclick: async (e) => { e.target.disabled = true; try { await api('/api/garmin/sync', { method: 'POST', body: {} }); setTimeout(viewSync, 800); } catch (err) { showError(msg, err); } } }, 'Sync now'),
        h('button', { onclick: async (e) => { e.target.disabled = true; try { await api('/api/garmin/sync', { method: 'POST', body: { full: true } }); setTimeout(viewSync, 800); } catch (err) { showError(msg, err); } } }, 'Full re-sync'))) : h('div', {},
      h('ol', { class: 'steps small' },
        h('li', {}, 'Sign in to Garmin Connect on the web and open your account settings.'),
        h('li', {}, 'Create a personal API key (read-only access to your own data).'),
        h('li', {}, 'Paste it below. It is checked with Garmin, then stored encrypted on this server.'))),
    keyInput, h('div', { class: 'row' }, save), msg,
    g.connected ? h('details', {}, h('summary', { class: 'small muted' }, 'Disconnect Garmin'),
      h('div', { class: 'stack', style: null },
        h('label', { class: 'radio small', for: 'purge-garmin' }, purge, 'Also delete the data that came from Garmin'),
        h('button', { class: 'danger', onclick: async () => {
          if (!confirm(purge.checked ? 'Disconnect Garmin and delete its data? Apple Health data stays.' : 'Disconnect Garmin? Your synced data stays.')) return;
          try { await api(`/api/garmin${purge.checked ? '?purge=1' : ''}`, { method: 'DELETE' }); viewSync(); } catch (e) { showError(msg, e); }
        } }, 'Disconnect'))) : null,
  );
}

function renderApple(card, src) {
  const fileInput = h('input', { type: 'file', accept: '.zip,.xml,application/zip,text/xml' });
  const since = h('input', { type: 'date', 'aria-label': 'Only import from this date' });
  const bar = h('div');
  const progress = h('div', { class: 'progress', hidden: true }, bar);
  const msg = h('div');
  const go = h('button', { class: 'primary', onclick: () => importApple() }, 'Import');

  async function importApple() {
    const file = fileInput.files[0];
    if (!file) { msg.replaceChildren(h('div', { class: 'notice err' }, 'Choose your export.zip first.')); return; }
    go.disabled = true;
    progress.hidden = false;
    msg.replaceChildren(h('p', { class: 'muted small' }, 'Reading the export on this device. Nothing leaves your phone until it is summarised. Keep this screen open.'));
    const worker = new Worker('/apple-worker.js', { type: 'module' });
    const result = await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') bar.style.width = `${(data.p * 90).toFixed(1)}%`;
        else if (data.type === 'done') resolve(data.result);
        else if (data.type === 'error') reject(new Error(data.message));
      };
      worker.onerror = (e) => reject(new Error(e.message || 'The import failed in the browser.'));
      worker.postMessage({ file, since: since.value || '' });
    }).catch((e) => { showError(msg, e); return null; }).finally(() => worker.terminate());
    if (!result) { go.disabled = false; return; }

    msg.replaceChildren(h('p', { class: 'muted small' }, `Found ${result.workouts.length} workouts and ${result.daily.length} days. Uploading…`));
    try {
      const totals = { created: 0, merged: 0, updated: 0, daily: 0 };
      const W = 1000;
      const D = 4000;
      const batches = Math.max(Math.ceil(result.workouts.length / W), Math.ceil(result.daily.length / D), 1);
      for (let i = 0; i < batches; i++) {
        const last = i === batches - 1;
        const r = await api('/api/apple/import', { method: 'POST', body: {
          workouts: result.workouts.slice(i * W, (i + 1) * W),
          daily: result.daily.slice(i * D, (i + 1) * D),
          final: last,
          summary: last ? `Export file: ${result.workouts.length} workouts, ${result.daily.length} days` : undefined,
        } });
        for (const k of Object.keys(totals)) totals[k] += r.counts[k];
        bar.style.width = `${90 + ((i + 1) / batches) * 10}%`;
      }
      msg.replaceChildren(h('div', { class: 'notice' },
        `Done. ${totals.created} new workouts, ${totals.merged} matched ones already here (kept once), ${totals.updated} unchanged or updated, ${totals.daily} daily values.`));
      fileInput.value = '';
    } catch (e) { showError(msg, e); }
    go.disabled = false;
  }

  fill(card, 
    h('h2', {}, 'Apple Health', src.activityRecords.apple || src.dailyRecords.apple ? h('span', { class: 'badge apple' }, 'Has data') : null),
    h('p', { class: 'small' }, 'Web apps can’t read Apple Health directly, so import the export file from the Health app. It is read on your phone; only the summaries are uploaded.'),
    h('ol', { class: 'steps small' },
      h('li', {}, 'Open the Health app, tap your picture (top right).'),
      h('li', {}, 'Tap “Export All Health Data”, then “Save to Files”.'),
      h('li', {}, 'Come back here and choose the export.zip.')),
    fileInput,
    h('label', { class: 'field small' }, h('span', {}, 'Only import from (optional, faster on large exports)'), since),
    h('div', { class: 'row' }, go), progress, msg,
    src.activityRecords.apple || src.dailyRecords.apple ? h('p', { class: 'muted small' },
      `${src.activityRecords.apple || 0} workouts and ${src.dailyRecords.apple?.n || 0} daily values from Apple Health (latest ${src.dailyRecords.apple?.latest || '—'}).`) : null,
    src.activityRecords.apple || src.dailyRecords.apple ? h('details', {}, h('summary', { class: 'small muted' }, 'Remove Apple Health data'),
      h('button', { class: 'danger', style: null, onclick: async () => {
        if (!confirm('Delete all data that came from Apple Health? Garmin data stays.')) return;
        try { await api('/api/apple', { method: 'DELETE' }); viewSync(); } catch (e) { showError(msg, e); }
      } }, 'Delete Apple Health data')) : null,
  );
}

async function renderShortcut(card) {
  const msg = h('div');
  const label = h('input', { type: 'text', placeholder: 'Name, e.g. “Jane’s iPhone”', maxlength: 60 });
  fill(card, h('h2', {}, 'Automatic Apple Health sync'),
    h('p', { class: 'small' }, 'For daily automatic syncing, an iOS Shortcut can send recent Health data here with a personal token. See docs/APPLE_HEALTH.md for the shortcut recipe.'),
    h('p', { class: 'small' }, 'Endpoint: ', h('code', {}, `${location.origin}/api/ingest/apple`)),
    h('div', { class: 'row' }, label, h('button', { onclick: async () => {
      try {
        const r = await api('/api/tokens', { method: 'POST', body: { label: label.value } });
        label.value = '';
        await renderShortcut(card);
        card.append(h('div', { class: 'notice stack' }, h('strong', {}, 'Copy this token now. It will not be shown again.'), h('div', { class: 'secret' }, r.token)));
      } catch (e) { showError(msg, e); }
    } }, 'Create token')), msg);
  try {
    const { items } = await api('/api/tokens');
    if (items.length) {
      card.append(h('table', { class: 'list' }, h('tbody', {}, items.map((t) => h('tr', {},
        h('td', {}, h('div', {}, t.label), h('div', { class: 'muted small' }, `${t.prefix}… · last used ${fmtWhen(t.last_used_at)}`)),
        h('td', { class: 'r' }, h('button', { class: 'danger', onclick: async () => {
          if (!confirm(`Revoke “${t.label}”? Shortcuts using it will stop working.`)) return;
          await api(`/api/tokens/${t.id}`, { method: 'DELETE' });
          renderShortcut(card);
        } }, 'Revoke')))))));
    }
  } catch (e) { showError(msg, e); }
}

function viewSettings() {
  const msg = h('div');
  const st = state.me.settings;
  const save = async (patch) => {
    try {
      await api('/api/settings', { method: 'PUT', body: patch });
      Object.assign(state.me.settings, patch);
      msg.replaceChildren(h('div', { class: 'notice' }, 'Saved.'));
    } catch (e) { showError(msg, e); }
  };
  const radio = (name, value, checked, label, onPick) => h('label', { class: 'radio' }, h('input', { type: 'radio', name, value, checked, onchange: onPick }), label);
  shell(h('div', {}, h('h1', {}, 'Settings'), h('div', { class: 'grid cols-2' },
    h('div', { class: 'card stack' }, h('h2', {}, 'Units'),
      radio('units', 'km', st.units === 'km', 'Kilometres, metres, kg', () => save({ units: 'km' })),
      radio('units', 'mi', st.units === 'mi', 'Miles, feet, lb', () => save({ units: 'mi' }))),
    h('div', { class: 'card stack' }, h('h2', {}, 'When both sources have data'),
      h('p', { class: 'small muted' }, 'Workouts and days recorded by both are always kept once. This picks whose numbers are shown.'),
      radio('prio', 'garmin', st.priority[0] === 'garmin', 'Prefer Garmin (recommended if you wear a Garmin)', () => save({ priority: ['garmin', 'apple'] })),
      radio('prio', 'apple', st.priority[0] === 'apple', 'Prefer Apple Health', () => save({ priority: ['apple', 'garmin'] }))),
    h('div', { class: 'card stack' }, h('h2', {}, 'Your data'),
      h('p', { class: 'small' }, 'Download everything stored about you as JSON.'),
      h('a', { class: 'btn', href: '/api/export', download: 'ridgeline-export.json' }, 'Export my data'),
      h('details', {}, h('summary', { class: 'small muted' }, 'Delete my account'),
        h('p', { class: 'small', style: null }, 'Removes your account, all synced data, your Garmin key and your tokens from this server. This cannot be undone.'),
        h('button', { class: 'danger', onclick: async () => {
          if (!confirm('Permanently delete your account and all data on this server?')) return;
          try { await api('/api/account', { method: 'DELETE' }); location.href = '/'; } catch (e) { showError(msg, e); }
        } }, 'Delete account and data'))),
    h('div', { class: 'card stack' }, h('h2', {}, 'Account'),
      h('p', { class: 'small' }, `Signed in as ${state.me.user.name || state.me.user.email || 'you'}${state.me.user.email ? ` (${state.me.user.email})` : ''}.`),
      h('button', { onclick: async () => {
        try { const r = await api('/auth/logout', { method: 'POST' }); location.href = r.redirect || '/'; } catch (e) { showError(msg, e); }
      } }, 'Sign out'))), msg));
}

async function viewWrapped() {
  const year = Number(new URLSearchParams(location.search).get('year')) || state.year;
  state.year = year;
  state.route = '/';
  viewDashboard();
  try {
    const [w, mod] = await Promise.all([api(`/api/wrapped?year=${year}`), import('/wrapped.js')]);
    if (!w.hasData) {
      alert(`No sessions in ${year} yet, so there's no story to tell.`);
      history.replaceState({}, '', '/');
      return;
    }
    mod.playWrapped(w, storyFormat(), { onClose: () => history.replaceState({}, '', '/') });
  } catch (e) {
    alert(e.message);
    history.replaceState({}, '', '/');
  }
}

function viewLogin() {
  $app.replaceChildren(h('main', { class: 'center-card' },
    h('img', { src: '/icon.svg', alt: '' }),
    h('h1', {}, 'Ridgeline'),
    h('p', { class: 'muted' }, 'Your training, on your own server.'),
    h('a', { class: 'btn primary', href: '/auth/login' }, 'Sign in')));
}

function render() {
  if (!state.me) return viewLogin();
  if (state.route === '/wrapped') return viewWrapped();
  if (state.route === '/activities') return viewActivities();
  if (state.route === '/sync') return viewSync();
  if (state.route === '/settings') return viewSettings();
  return viewDashboard();
}

async function boot() {
  try {
    state.me = await api('/api/me');
  } catch {
    state.me = null;
  }
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
boot();
