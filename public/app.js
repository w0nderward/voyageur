// Voyageur PWA. Plain JS, no frameworks. All user data is inserted with textContent, never innerHTML.
import { framed, tidy, axisRange, perDay } from './axes.js';
import { fmtDuration, count } from './format.js';
import { shoesCard } from './shoes.js';
import { KINDS, kindLabel } from './kinds.js';
import { exportCard } from './analysis.js';

// Light, dark or follow the device. The choice is kept on this device only.
const THEMES = [['', 'Match my device'], ['light', 'Light'], ['dark', 'Dark']];
const savedTheme = () => { try { return localStorage.getItem('vy-theme') || ''; } catch { return ''; } };
function applyTheme(t) {
  if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  try { if (t) localStorage.setItem('vy-theme', t); else localStorage.removeItem('vy-theme'); } catch { /* no storage */ }
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    if (meta.dataset.media === undefined) meta.dataset.media = meta.getAttribute('media') || '';
    const own = meta.dataset.media.includes('dark') ? 'dark' : 'light';
    meta.setAttribute('media', t && t !== own ? 'not all' : meta.dataset.media || 'all');
  }
}
applyTheme(savedTheme());

// The accent color: kept on the account so it follows a person to every device, and on this device so the
// first paint is already the right color.
const ACCENT_LIST = [['coral', 'Coral', '#ff8a7a'], ['terracotta', 'Terracotta', '#eb9a7c'], ['amber', 'Amber', '#ffb25e'], ['gold', 'Gold', '#f4d65c'], ['', 'Green', '#5fd38d'], ['mint', 'Mint', '#8fe3bd'], ['teal', 'Teal', '#4fd1cc'], ['sky', 'Sky', '#7cc8ff'], ['blue', 'Blue', '#86a9ff'], ['indigo', 'Indigo', '#a0a3ff'], ['violet', 'Violet', '#bc9fff'], ['pink', 'Pink', '#ff93d3'], ['rose', 'Rose', '#ff8fae'], ['silver', 'Silver', '#e3e7ec'], ['grey', 'Grey', '#a3adb3'], ['black', 'Black', '#050505']];
const savedAccent = () => { try { return localStorage.getItem('vy-accent') || ''; } catch { return ''; } };
function applyAccent(a) {
  if (a) document.documentElement.dataset.accent = a; else delete document.documentElement.dataset.accent;
  try { if (a) localStorage.setItem('vy-accent', a); else localStorage.removeItem('vy-accent'); } catch { /* no storage */ }
}
// The status bar color follows the page background, so a color theme reaches the very top of the screen.
function syncThemeColor() {
  requestAnimationFrame(() => {
    try {
      const probe = document.createElement('i');
      probe.style.cssText = 'position:fixed;width:0;height:0;background:var(--bg)';
      document.body.append(probe);
      const cv = document.createElement('canvas'); cv.width = cv.height = 1;
      const g = cv.getContext('2d', { willReadFrequently: true });
      g.fillStyle = getComputedStyle(probe).backgroundColor; g.fillRect(0, 0, 1, 1);
      probe.remove();
      const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
      const hex = `#${[r, gr, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute('content', hex);
    } catch { /* keep the default color */ }
  });
}
applyAccent(savedAccent());
import { periodPicker, periodDates, PERIODS } from './range.js';
import { openModal, tappable } from './scores.js';
import { confirmLeave, hasUnsaved } from './guard.js';
import { viewTrends } from './trends.js';
import { viewHistory } from './history.js';
import { ICONS as APP_ICONS, currentIcon, applyIcon, chooseIcon } from './icons.js';
import { activityTabs, viewActivity, calendarSection, removedList } from './activities.js';
import { homeTabs, viewProgress, viewRecords, emailCard, goalSettings } from './progress.js';
import { viewChallenges } from './social.js';
import { viewJourney, journeyCard, startedCard } from './journey.js';
import { viewAbout } from './about.js';
import { shortcutGuide } from './shortcut-guide.js';
import { friendCards, ownCards } from './feed.js';
import { viewPlan, planGlance } from './plan.js';
import { loginBackdrop } from './photos.js';
import { readActivityFiles, readAppleRoutes } from './tracks.js';
import { onThisDayCard } from './insights.js';
import { viewCompare } from './places.js';
import { viewStrength } from './log.js';
import { phoneCard } from './phone.js';
import { providerCard, guideCard, GUIDES, SERVICE_ICONS } from './providers.js';
import { todaySection, goalChips } from './home.js';
import { viewJournal, viewBody, dayContent } from './wellbeing.js';
import { viewNutrition } from './nutrition.js';
import { capturePending, pendingInvite, viewInvite, viewFriends, viewFindPeople, usernameCard, adminEmail } from './friends.js';
import { skeleton } from './skeleton.js';
import { AREAS, areaOf, areaHref, cleanNav, reviewOn } from './areas.js';
import { bell, refreshUnread } from './notifications.js';
import { viewMore, openMore } from './more.js';

applyIcon();
const state = { me: null, year: new Date().getFullYear(), route: location.pathname, sport: '', refreshing: false, importing: false, from: '', tag: '', unread: 0 };
const $app = document.getElementById('app');
const SPORT_LABEL = { run: 'Running', ride: 'Cycling', swim: 'Swimming', walk: 'Walking', hike: 'Hiking', strength: 'Strength', yoga: 'Yoga & mobility', row: 'Rowing & paddling', ski: 'Snow sports', cardio: 'Cardio', ball: 'Ball sports', other: 'Other' };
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

// The unit and tick text for each daily value's graph.
function axisOf(key) {
  const lb = state.me?.settings.units !== 'km';
  // `per` turns a stored value into the unit on the axis, so its ends are round in that unit.
  const [y, fmt, per] = {
    resting_hr: ['Heart rate (bpm)'], hrv_rmssd: ['HRV (ms)'], hrv_sdnn: ['HRV (ms)'], sleep_s: ['Sleep (hours)', (v) => tidy(v / 3600), 1 / 3600],
    steps: ['Steps a day'], weight_kg: [`Weight (${lb ? 'lb' : 'kg'})`, (v) => tidy(lb ? v * 2.20462 : v), lb ? 2.20462 : 1], vo2max: ['VO₂ max'], stress: ['Stress score'],
  }[key] || [METRIC[key].label];
  return fmt ? { y, fmt, per } : { y };
}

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
async function api(path, { method = 'GET', body, headers: extra } = {}) {
  const headers = { Accept: 'application/json', ...extra };
  if (method !== 'GET') {
    headers['X-CSRF-Token'] = state.me?.csrf || '';
    if (body !== undefined) headers['Content-Type'] = 'application/json';
  }
  let res;
  try { res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin', cache: 'no-store' }); } catch (e) {
    throw Object.assign(new Error('You appear to be offline. Check your connection and try again.'), { offline: true, cause: e });
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401 && path !== '/api/me') { location.reload(); throw new Error('Signed out'); }
  // A sensitive change (read key, removing a sign-in method, deleting the account) asks for the password again.
  if (res.status === 403 && data?.reauth === 'password' && method !== 'GET') {
    const password = await askPassword(data.error);
    if (password) return api(path, { method, body: { ...(body || {}), password }, headers: extra });
    throw Object.assign(new Error('Cancelled'), { status: 403, cancelled: true });
  }
  if (!res.ok) throw Object.assign(new Error(data?.error || `Request failed (${res.status})`), { status: res.status });
  return data;
}

// Resolves to the password typed, or null when cancelled.
function askPassword(text) {
  return new Promise((resolve) => {
    let value = null;
    const input = h('input', { type: 'password', autocomplete: 'current-password', required: true, maxlength: 200 });
    const popup = h('dialog', { class: 'modal', 'aria-labelledby': 'ask-pw', onclose: () => { resolve(value); popup.remove(); } },
      h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); value = input.value; popup.close(); } },
        h('h2', { id: 'ask-pw' }, 'Confirm it’s you'),
        h('p', {}, text || 'Enter your password to confirm'),
        h('label', { class: 'field' }, h('span', {}, 'Password'), input),
        h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { type: 'button', onclick: () => popup.close() }, 'Cancel'), h('button', { type: 'submit', class: 'primary' }, 'Confirm'))));
    document.body.append(popup);
    popup.showModal();
    input.focus();
  });
}

// ---------- formatting ----------
const mi = () => state.me?.settings.units !== 'km';
const fmtDist = (m, digits = 1) => (m == null ? '—' : mi() ? `${(m / 1609.344).toFixed(digits)} mi` : `${(m / 1000).toFixed(digits)} km`);
const fmtElev = (m) => (m == null ? '—' : mi() ? `${Math.round(m * 3.28084).toLocaleString()} ft` : `${Math.round(m).toLocaleString()} m`);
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
  const all = String(sources || '').split(',').filter(Boolean);
  const SERVICES = { strava: 'Strava', google_health: 'Google Health', oura: 'Oura', polar: 'Polar' };
  const synced = all.filter((x) => x === 'garmin' || x === 'apple' || SERVICES[x]);
  const list = synced.length ? synced : all;
  if (list.length > 1 && list.every((x) => x === 'garmin' || x === 'apple' || SERVICES[x])) {
    const label = list.map((x) => (x === 'garmin' ? 'Garmin' : x === 'apple' ? 'Apple' : SERVICES[x])).join(' + ');
    return h('span', { class: 'badge both', title: 'Recorded by more than one source, counted once' }, label);
  }
  if (SERVICES[list[0]]) return h('span', { class: `badge ${list[0]}` }, SERVICES[list[0]]);
  if (list[0] === 'garmin') return h('span', { class: 'badge garmin' }, 'Garmin');
  if (list[0] === 'apple') return h('span', { class: 'badge apple' }, 'Apple');
  if (list[0] === 'manual') return h('span', { class: 'badge' }, 'Manual');
  if (list[0] === 'file') return h('span', { class: 'badge' }, 'File');
  return null;
}
function delta(cur, prev, { lowerIsBetter = false, neutral = false, fmt = (x) => x, against = 'prior 30 days' } = {}) {
  if (prev == null || cur == null || prev === 0) return h('span', { class: 'delta' }, '');
  const d = cur - prev;
  const good = lowerIsBetter ? d < 0 : d > 0;
  if (Math.abs(d / prev) < 0.01) return h('span', { class: 'delta' }, `Steady vs ${against}`);
  const cls = neutral ? '' : good ? 'up' : 'down';
  return h('span', { class: `delta ${cls}` }, `${d >= 0 ? '+' : '−'}${fmt(Math.abs(d))} vs ${against}`);
}

// ---------- charts ----------
function barChartRaw(values, { labels = [], ref = null, height = 140, highlightLast = false, describe = null, x = 'Week', y: yTitle = 'Value' } = {}) {
  const w = window.innerWidth <= 640 ? 360 : 600; // a narrower drawing keeps the labels readable on phones
  const pad = { l: 26, r: 6, t: 8, b: 20 };
  // Round numbers on the axis (0, 10, 20 rather than 0, 6.4, 12.8), starting at zero.
  const [, max] = axisRange([0, ref || 0, ...values]);
  const bw = (w - pad.l - pad.r) / Math.max(1, values.length);
  const y = (v) => pad.t + (height - pad.t - pad.b) * (1 - v / max);
  const svg = s('svg', { class: 'chart', viewBox: `0 0 ${w} ${height}`, role: 'img' });
  svg.append(s('line', { class: 'axis', x1: pad.l, x2: w - pad.r, y1: y(0), y2: y(0) }));
  for (const v of [max, max / 2, 0]) svg.append(s('text', { x: 0, y: y(v) + 4 }, tidy(v)));
  values.forEach((v, i) => {
    const bh = y(0) - y(v);
    const cls = highlightLast && i === values.length - 1 ? 'bar' : highlightLast ? 'bar dim' : 'bar';
    svg.append(s('rect', { class: cls, x: pad.l + i * bw + bw * 0.15, y: y(v), width: Math.max(1, bw * 0.7), height: Math.max(0, bh), rx: Math.min(3, bw * 0.2) }, s('title', {}, `${labels[i] || ''}: ${Math.round(v * 10) / 10}`)));
    if (labels[i]) {
      svg.append(s('text', { x: pad.l + i * bw + bw / 2, y: height - 4, 'text-anchor': 'middle' }, labels[i]));
    }
  });
  if (ref) svg.append(s('line', { class: 'ref', x1: pad.l, x2: w - pad.r, y1: y(ref), y2: y(ref) }, s('title', {}, `Usual week: ${ref}`)));
  const plot = describe ? readable(svg, values.length, (at) => Math.floor((at * w - pad.l) / bw), describe) : svg;
  return framed(h, plot, { x, y: yTitle });
}

// Says which bar is under the cursor or finger, in a line above the chart. Arrow keys work too.
function readable(svg, count, indexAt, describe) {
  const bars = [...svg.querySelectorAll('rect')];
  const hint = 'Point at or tap a bar';
  const out = h('div', { class: 'readout small', 'aria-live': 'polite' }, hint);
  let at = -1;
  const pick = (i) => {
    bars[at]?.classList.remove('picked');
    at = i < 0 ? -1 : Math.min(count - 1, i);
    bars[at]?.classList.add('picked');
    out.textContent = at < 0 ? hint : describe(at);
  };
  const point = (e) => { const r = svg.getBoundingClientRect(); pick(Math.max(0, indexAt((e.clientX - r.left) / r.width))); };
  svg.querySelectorAll('title').forEach((t) => t.remove());
  svg.classList.add('pickable');
  svg.setAttribute('tabindex', '0');
  svg.addEventListener('pointermove', point);
  svg.addEventListener('pointerdown', point);
  // A finger lifting also "leaves", so only a mouse clears the choice.
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') pick(-1); });
  svg.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    pick(at < 0 ? count - 1 : Math.max(0, at + (e.key === 'ArrowLeft' ? -1 : 1)));
  });
  return h('div', {}, out, svg);
}

// `smooth: false` draws the line through the points themselves. The axis has round ends unless `nice: false`;
// `per` is how many of the shown unit one stored unit makes (1/3600 for seconds shown as hours), so the ends are
// round in what the labels say.
function lineChartRaw(series, { height = 90, y: yTitle = 'Value', x = 'Date', fmt = tidy, marks = null, smooth: smoothed = true, nice = true, per = 1 } = {}) {
  const w = 600;
  const pad = { l: 4, r: 4, t: 6, b: 6 };
  // Several readings on one day are their average on the line, and a line needs two days.
  const days = perDay(series);
  if (days.length < 2) return h('p', { class: 'muted small' }, 'Not enough data yet.');
  const xs = days.map(([d]) => Date.parse(d));
  const vs = days.map(([, v]) => v);
  const all = series.map(([, v]) => v);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  let [v0, v1] = [Math.min(...all), Math.max(...all)];
  if (nice) [v0, v1] = axisRange(all.map((v) => v * per)).map((v) => v / per);
  else if (v0 === v1) { v0 -= 1; v1 += 1; }
  const X = (x) => pad.l + ((x - x0) / Math.max(1, x1 - x0)) * (w - pad.l - pad.r);
  const Y = (v) => pad.t + (1 - (v - v0) / (v1 - v0)) * (height - pad.t - pad.b);
  // 7-point rolling mean for a calm trend line, raw values as faint dots.
  const smooth = vs.map((_, i) => {
    const win = vs.slice(Math.max(0, smoothed ? i - 6 : i), i + 1);
    return win.reduce((a, b) => a + b, 0) / win.length;
  });
  const svg = s('svg', { class: 'chart trendline', viewBox: `0 0 ${w} ${height}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `${yTitle} over time` });
  svg.style.height = `${Math.max(64, height)}px`;
  const dots = s('g', { class: 'dots' });
  if (series.length < 400) series.forEach(([d, v]) => dots.append(s('circle', { cx: X(Date.parse(d)), cy: Y(v), r: smoothed ? 1.6 : 3 })));
  svg.append(dots);
  svg.append(s('path', { class: 'line', d: smooth.map((v, i) => `${i ? 'L' : 'M'}${X(xs[i]).toFixed(1)},${Y(v).toFixed(1)}`).join('') }));
  // Days with a logged habit get a ring on the line; hovering it says which.
  if (marks) series.forEach(([d, v]) => { if (marks[d]) svg.append(s('circle', { class: 'mark', cx: X(Date.parse(d)), cy: Y(v), r: 3.6 }, s('title', {}, `${d}: ${marks[d].join(', ')}`))); });
  const long = x1 - x0 > 300 * 86400_000;
  const month = (t) => new Date(t).toLocaleDateString(undefined, { timeZone: 'UTC', month: 'short' });
  const day = (t) => (long ? `${month(t)} ’${String(new Date(t).getUTCFullYear()).slice(2)}` : `${month(t)} ${new Date(t).getUTCDate()}`);
  return framed(h, svg, { y: yTitle, x, yTicks: [v1, (v0 + v1) / 2, v0].map(fmt), xTicks: [x0, (x0 + x1) / 2, x1].map(day) });
}

// Every time chart can show a shorter stretch. The chips appear only when they would cut something, the
// choice is remembered for the next chart, and a chip that would leave fewer than two points is disabled.
const RANGES = [['1M', 30], ['3M', 91], ['6M', 183], ['1Y', 366]];
function ranged(dates, render) {
  const t = dates.map((d) => Date.parse(d));
  const last = Math.max(...t);
  const spanDays = (last - Math.min(...t)) / 86400_000;
  const offered = RANGES.filter(([, d]) => d < spanDays - 3);
  const keep = (days) => t.map((x, i) => (days === Infinity || x >= last - days * 86400_000 ? i : -1)).filter((i) => i >= 0);
  if (!offered.length || t.length < 3) return render(keep(Infinity));
  let saved = null;
  try { saved = localStorage.getItem('vy.range'); } catch { /* private mode */ }
  let cur = offered.some(([l]) => l === saved) && keep(RANGES.find(([l]) => l === saved)[1]).length >= 2 ? saved : 'All';
  const all = [...offered, ['All', Infinity]];
  const bar = h('div', { class: 'range-chips', role: 'group', 'aria-label': 'Date range' });
  const body = h('div', {});
  const paint = () => {
    bar.replaceChildren(...all.map(([l, d]) => h('button', { type: 'button', class: `chip${l === cur ? ' on' : ''}`, 'aria-pressed': String(l === cur), disabled: keep(d).length < 2,
      onclick: () => { cur = l; try { localStorage.setItem('vy.range', l); } catch { /* private mode */ } paint(); } }, l)));
    body.replaceChildren(render(keep(all.find(([l]) => l === cur)[1])));
  };
  paint();
  return h('div', { class: 'ranged' }, bar, body);
}
function lineChart(series, opts = {}) {
  if (series.length < 2 || opts.range === false) return lineChartRaw(series, opts); // range: false when the page has its own picker
  return ranged(series.map(([d]) => d), (idx) => lineChartRaw(idx.map((i) => series[i]), opts));
}
// Pass `dates` (one ISO date per bar) to let the chart show a shorter stretch.
function barChart(values, opts = {}) {
  const { dates, labels = [], describe } = opts;
  if (!dates || dates.length !== values.length) return barChartRaw(values, opts);
  return ranged(dates, (idx) => barChartRaw(idx.map((i) => values[i]), { ...opts, labels: idx.map((i) => labels[i]), describe: describe ? (j) => describe(idx[j]) : null }));
}

// ---------- layout ----------
const ICONS = {
  home: 'M4 11l8-7 8 7M6 10v10h12V10',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  plan: 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4M9 14l2 2 4-4',
  sync: 'M20 11a8 8 0 0 0-14-4M4 4v4h4M4 13a8 8 0 0 0 14 4M20 20v-4h-4',
  friends: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M16 5a3 3 0 0 1 0 6M18 14.5c2 .8 3 2.8 3 5.5',
  refresh: 'M20 11a8 8 0 1 0-2.3 6.7M20 5v6h-6',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M5 20c0-3.5 3-6 7-6s7 2.5 7 6',
  act: 'M3 12h4l3-8 4 16 3-8h4',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  bell: 'M6 17v-6a6 6 0 0 1 12 0v6l1.5 2h-15zM10 21h4',
  gift: 'M4 9h16v4H4zM6 13v7h12v-7M12 9v11M12 9c-3 0-4-4-1-4 2 0 1 4 1 4zM12 9c3 0 4-4 1-4-2 0-1 4-1 4z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  chart: 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-8',
  cal: 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a2 2 0 0 0 3 4M16 6h3a2 2 0 0 1-3 4M12 13v4M8 20h8M10 17h4',
};
// A plain icon for use anywhere. The tab bar's own icons only show on phones.
const icon = (name) => s('svg', { class: 'ico', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] }));
const tabIcon = (name) => s('svg', { class: 'tab-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] }));
// Every page refreshes, except where a refresh would wipe what is being typed.
const typing = () => [...document.querySelectorAll('main input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), main textarea')].some((el) => el.value !== el.defaultValue);
const canRefresh = () => !!state.me && state.route !== '/activities/new' && !state.importing && !typing() && !document.body.classList.contains('w-open') && !document.querySelector('dialog[open]');
const refreshIcon = () => s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: ICONS.refresh }));

// Pages with no tab of their own light up the tab of the area they belong to, or More.
const reviewDismissed = (year) => { try { return localStorage.getItem(`vy.review.${year}`) === '1'; } catch { return false; } };

const SIDE = [
  [null, [['today', '/', 'Overview', 'home']]],
  ['Training', [['activity', '/activities', 'Activities', 'act'], ['activity', '/progress', 'Progress', 'chart'], ['activity', '/strength', 'Strength', 'act'], ['plan', '/plan', 'Plan', 'plan']]],
  ['Health', [['journal', '/journal', 'Journal', 'list'], ['body', '/body', 'Body', 'heart'], ['nutrition', '/nutrition', 'Nutrition', 'chart']]],
  ['Friends', [['friends', '/friends', 'Friends', 'friends'], ['friends', '/challenges', 'Challenges', 'gift'], ['friends', '/compare', 'Compare', 'chart'], ['friends', '/friends/people', 'Find people', 'friends']]],
  ['Account', [['sync', '/sync', 'Sync', 'sync'], ['profile', '/profile', 'Profile', 'profile']]],
];
let lastUnreadAt = 0;
function shell(content) {
  if ((state.me.settings.accent || '') !== savedAccent()) applyAccent(state.me.settings.accent || '');
  syncThemeColor();
  if (state.me.settings.frame) document.documentElement.dataset.frame = state.me.settings.frame; else delete document.documentElement.dataset.frame;
  const area = areaOf(state.route);
  const gameOn = state.me.settings.game !== false;
  const pinned = cleanNav(state.me.settings.nav).filter((k) => gameOn || k !== 'journey');
  const moreOn = area === 'more' || area === 'admin' || !pinned.includes(area);
  const tab = (key) => {
    const a = AREAS[key];
    return h('a', { href: areaHref(key), 'aria-current': area === key ? 'page' : null, onclick: nav }, tabIcon(a.icon), h('span', {}, a.label));
  };
  const side = (href, label, ic) => h('a', { href, 'aria-current': state.route === href ? 'page' : null, onclick: nav }, icon(ic), h('span', {}, label));
  const admin = state.me.user.isAdmin;
  $app.replaceChildren(
    h('header', { class: 'top' },
      h('a', { class: 'brand', href: '/', onclick: nav }, h('img', { src: `/icons/${currentIcon()}.svg`, alt: '', class: 'brand-icon' }), 'Voyageur'),
      h('nav', { class: 'tabs', 'aria-label': 'Main' }, pinned.map(tab),
        h('a', { href: '/more', 'aria-current': moreOn ? 'page' : null, onclick: (e) => { if (state.route === '/more' || e.metaKey || e.ctrlKey || e.shiftKey) return nav(e); e.preventDefault(); openMore(activityContext()); } }, tabIcon('more'), h('span', {}, 'More'))),
      state.route !== '/activities/new' ? h('button', { class: `refresh${state.refreshing ? ' spinning' : ''}`, type: 'button', 'aria-label': 'Refresh data', title: 'Refresh data', disabled: state.refreshing, onclick: refreshData }, refreshIcon()) : null,
      bell(activityContext(), state),
      h('a', { class: 'top-avatar', href: '/profile', 'aria-label': 'Profile', 'aria-current': state.route === '/profile' ? 'page' : null, onclick: nav }, pic(state.me.user.id, (state.me.user.name || state.me.user.email || '?').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join(''), 'avatar'))),
    h('aside', { class: 'sidenav', 'aria-label': 'All pages' },
      SIDE.filter(([, items]) => gameOn || items[0][0] !== 'journey').map(([title, items]) => h('div', { class: 'side-group' }, title ? h('div', { class: 'side-title' }, title) : null, items.map(([, href, label, ic]) => side(href, label, ic)))),
      h('div', { class: 'side-group' }, h('div', { class: 'side-title' }, 'More'), reviewOn() ? side('/wrapped', 'Year in review', 'gift') : null, side('/about', 'About this server', 'list'), admin ? side('/admin', 'Admin', 'shield') : null, side('/more', 'Customize tab bar', 'more'))),
    h('main', { class: 'page' }, content),
  );
  if (Date.now() - lastUnreadAt > 15_000) { lastUnreadAt = Date.now(); refreshUnread(activityContext(), state); }
}
let toastTimer = 0;
function toast(text, { error = false, sticky = false } = {}) {
  let el = document.querySelector('.toast');
  if (!el) { el = h('div', { class: 'toast', role: 'status' }); document.body.append(el); }
  el.className = `toast${error ? ' err' : ''}`;
  el.textContent = text;
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => el.remove(), 4000);
}

// Asks Garmin for anything new, waits for it, then reloads the page's figures. Apple Health data
// is pushed by the phone, so reloading is all there is to do for it.
async function refreshData() {
  if (state.refreshing) return;
  if (state.importing) return toast('An import is running. Refresh when it finishes.');
  state.refreshing = true;
  const button = () => document.querySelector('button.refresh');
  button()?.classList.add('spinning');
  if (button()) button().disabled = true;
  toast('Refreshing…', { sticky: true });
  let note = 'Up to date';
  let failed = false;
  try {
    let { garmin } = await api('/api/sources');
    if (garmin.connected && garmin.status !== 'auth_error') {
      const recent = garmin.last_sync_at && Date.now() / 1000 - garmin.last_sync_at < 60;
      if (!garmin.running && !recent) {
        toast('Checking Garmin…', { sticky: true });
        await api('/api/garmin/sync', { method: 'POST', body: {} });
        garmin.running = true;
      }
      for (let i = 0; garmin.running && i < 30; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        ({ garmin } = await api('/api/sources'));
      }
      if (garmin.running) note = 'Garmin is still syncing. Refresh again shortly.';
    }
    if (garmin.status === 'error' || garmin.status === 'auth_error') { note = 'Garmin sync failed. See the Sync tab.'; failed = true; }
  } catch (e) {
    note = e.offline || e instanceof TypeError ? 'You appear to be offline.' : e.message;
    failed = true;
  }
  try {
    const me = await api('/api/me');
    if (me.build !== state.me.build) return location.reload();
    state.me = me;
    state.refreshing = false;
    // Don't pull the user back if they have moved to a form or the story meanwhile.
    if (canRefresh()) await render();
  } catch (e) {
    if (!failed) { note = e.offline || e instanceof TypeError ? 'You appear to be offline.' : e.message; failed = true; }
  }
  state.refreshing = false;
  button()?.classList.remove('spinning');
  if (button()) button().disabled = false;
  toast(note, { error: failed });
}

// Swipe down from the top to refresh. Only in the installed app: browsers already have their own.
function pullToRefresh() {
  if (!matchMedia('(display-mode: standalone)').matches && navigator.standalone !== true) return;
  const THRESHOLD = 70;
  const pill = h('div', { class: 'pull', 'aria-hidden': 'true' }, refreshIcon());
  document.body.append(pill);
  let from = null;
  let pulled = 0;
  const reset = () => { from = null; pulled = 0; pill.classList.remove('show', 'ready'); pill.style.transform = ''; };
  document.addEventListener('touchstart', (e) => {
    reset();
    if (e.touches.length !== 1 || window.scrollY > 0 || state.refreshing || !canRefresh()) return;
    if (e.target.closest('input, textarea, select, .map')) return; // dragging a map moves the map
    from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!from) return;
    const dx = e.touches[0].clientX - from.x;
    const dy = e.touches[0].clientY - from.y;
    if (e.touches.length !== 1 || window.scrollY > 0 || (!pulled && (dy <= 0 || Math.abs(dx) > dy))) return reset();
    pulled = Math.max(0, Math.min(110, dy * 0.5));
    if (e.cancelable) e.preventDefault();
    pill.classList.add('show');
    pill.classList.toggle('ready', pulled >= THRESHOLD);
    pill.style.transform = `translate(-50%, ${pulled}px) rotate(${pulled * 3}deg)`;
  }, { passive: false });
  document.addEventListener('touchend', () => { const go = pulled >= THRESHOLD; reset(); if (go) refreshData(); });
  document.addEventListener('touchcancel', reset);
}

function nav(ev) {
  const href = ev.currentTarget.getAttribute('href');
  if (!href || ev.metaKey || ev.ctrlKey) return;
  ev.preventDefault();
  go(href);
}
let lastUrl = location.pathname + location.search + location.hash;
function go(path) {
  // Edited forms that are not saved get a question first.
  if (path !== lastUrl && hasUnsaved()) { confirmLeave().then((ok) => { if (ok) go(path); }); return; }
  if (path !== location.pathname + location.search + location.hash) {
    // Where the page was scrolled to stays with its history entry, for Back.
    try { history.replaceState({ ...history.state, scrollY: window.scrollY }, ''); } catch { /* history is full */ }
    // A link inside a pop-up takes the pop-up's own entry, so Back from the new page skips the closed pop-up.
    if (history.state?.popup) history.replaceState({}, '', path); else history.pushState({}, '', path);
    if (!path.includes('#')) window.scrollTo(0, 0);
  }
  state.route = path.split(/[?#]/)[0];
  lastUrl = location.pathname + location.search + location.hash;
  render();
}
// A row of tabs wider than the screen scrolls: show where it continues, and start with the current tab in view.
function tidyTabs() {
  for (const nav of document.querySelectorAll('nav.subtabs')) {
    if (nav.dataset.fade) continue;
    nav.dataset.fade = '1';
    const edge = () => {
      nav.classList.toggle('fade-l', nav.scrollLeft > 4);
      nav.classList.toggle('fade-r', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4);
    };
    nav.addEventListener('scroll', edge, { passive: true });
    const on = nav.querySelector('[aria-current="page"]');
    if (on) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
    edge();
  }
}
new MutationObserver(() => requestAnimationFrame(tidyTabs)).observe(document.body, { childList: true, subtree: true });

// A pop-up gets an entry of its own in the browser history, so the phone's Back button closes it instead of
// leaving the page under it. The question about unsaved changes is left out: it answers Back itself.
const POPUPS = 'dialog[open]:not(.unsaved)';
let closingPopup = false;
new MutationObserver(() => {
  const open = !!document.querySelector(POPUPS);
  try {
    if (open && !history.state?.popup) {
      history.replaceState({ ...history.state, scrollY: window.scrollY }, '');
      history.pushState({ ...history.state, popup: true }, '');
    } else if (!open && history.state?.popup && !closingPopup) {
      // Closed some other way (✕, Escape, a button): drop its entry again.
      closingPopup = true;
      history.back();
    }
  } catch { /* history is full */ }
}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });

window.addEventListener('popstate', () => {
  const here = location.pathname + location.search + location.hash;
  if (closingPopup) { closingPopup = false; return; }
  // Back with a pop-up open closes it. A pop-up that answers Escape (its cancel event) is asked the same way.
  const popups = [...document.querySelectorAll(POPUPS)];
  for (const d of popups) if (d.dispatchEvent(new Event('cancel', { cancelable: true }))) d.close();
  if (here === lastUrl && (popups.length || history.state?.popup)) {
    // Forward onto the entry of a pop-up that is gone: nothing to open again.
    if (history.state?.popup) history.replaceState({ ...history.state, popup: false }, '');
    return;
  }
  // Back and forward: if the page has unsaved edits, put the address back and ask.
  if (hasUnsaved()) {
    const target = location.pathname + location.search + location.hash;
    history.pushState({}, '', lastUrl);
    confirmLeave().then((ok) => { if (ok) { history.pushState({}, '', target); state.route = location.pathname; lastUrl = target; render(); } });
    return;
  }
  state.route = location.pathname; lastUrl = location.pathname + location.search + location.hash;
  const y = history.state?.scrollY || 0;
  Promise.resolve(render()).finally(() => restoreScroll(y, lastUrl));
});

// Back to a page puts it where it was scrolled to. Its parts load after the page itself, so wait (briefly) until
// it is tall enough, and give up if the person scrolls or moves on first.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
function restoreScroll(y, url) {
  if (!y) return window.scrollTo(0, 0);
  const until = Date.now() + 2500;
  const EVENTS = ['wheel', 'touchstart', 'keydown'];
  let moved = false;
  const stop = () => { moved = true; };
  const done = () => { for (const ev of EVENTS) window.removeEventListener(ev, stop); };
  for (const ev of EVENTS) window.addEventListener(ev, stop, { passive: true });
  const tryIt = () => {
    if (moved || url !== location.pathname + location.search + location.hash) return done();
    const room = document.documentElement.scrollHeight - window.innerHeight;
    if (room >= y - 1 || Date.now() > until) { done(); return window.scrollTo(0, Math.min(y, room)); }
    requestAnimationFrame(tryIt);
  };
  requestAnimationFrame(tryIt);
}

function yearPicker(onChange) {
  const years = new Set([new Date().getFullYear(), ...(state.me.years || [])]);
  return h('select', { 'aria-label': 'Year', onchange: (e) => { state.year = Number(e.target.value); onChange(); } },
    [...years].sort((a, b) => b - a).map((y) => h('option', { value: y, selected: y === state.year }, y)));
}

// A problem in words, announced to screen readers. When the cause is the connection or the server, not what was typed,
// the page can be loaded again with one tap.
function showError(where, err) {
  const retryable = err?.offline || err instanceof TypeError || err?.status >= 500;
  where.replaceChildren(h('div', { class: `notice err${retryable ? ' row' : ''}`, role: 'alert' },
    h('span', { class: retryable ? 'grow' : '' }, (err instanceof TypeError ? 'You appear to be offline. Check your connection and try again.' : err?.message) || String(err)),
    retryable ? h('button', { type: 'button', class: 'quiet', onclick: () => render() }, 'Try again') : null));
}

// ---------- views ----------
const localDate = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

// Sports by time or by distance. The choice is remembered on this device.
function sportsCard(bySport) {
  const card = h('div', { class: 'card sports' });
  let by = 'duration_s';
  try { if (localStorage.getItem('vy-sports') === 'distance_m') by = 'distance_m'; } catch { /* no storage */ }
  const draw = () => {
    const sports = Object.entries(bySport).sort((a, b) => b[1][by] - a[1][by] || b[1].duration_s - a[1].duration_s);
    const max = Math.max(1, ...sports.map(([, v]) => v[by]));
    const choose = (key) => () => {
      by = key;
      try { localStorage.setItem('vy-sports', key); } catch { /* no storage */ }
      draw();
      card.querySelector('[aria-pressed="true"]')?.focus();
    };
    fill(card, h('div', { class: 'card-head' }, h('h3', {}, 'Sports'),
      h('div', { class: 'switch', role: 'group', 'aria-label': 'Compare sports by' }, [['duration_s', 'Hours'], ['distance_m', 'Distance']].map(([key, label]) => h('button', { type: 'button', 'aria-pressed': String(by === key), onclick: choose(key) }, label)))),
      sports.length ? h('div', { class: 'bars' }, sports.map(([k, v]) => h('div', { class: 'bar-row' },
        h('span', {}, SPORT_LABEL[k] || k),
        h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill', style: `width:${((v[by] / max) * 100).toFixed(1)}%` })),
        h('span', { class: 'muted small num' }, `${v.sessions} · ${by === 'duration_s' ? fmtHours(v.duration_s) : v.distance_m ? fmtDist(v.distance_m, 0) : 'no distance'}`)))) : h('p', { class: 'muted' }, 'No sessions this year.'));
  };
  draw();
  return card;
}

// Opens the Summary for a past day, or back to today. The rings calendar is how you pick a day.
function openDay(date) { go(date >= localDate() ? '/' : `/?date=${date}`); }
// The readings of one body metric over a stretch: their average, and the average of the same length just before.
function bodyWindow(b, from, to) {
  const mean = (list) => (list.length ? list.reduce((x, y) => x + y, 0) / list.length : null);
  const days = Math.round((new Date(`${to}T12:00:00`) - new Date(`${from}T12:00:00`)) / 86400_000) + 1;
  const before = new Date(`${from}T12:00:00`);
  before.setDate(before.getDate() - days);
  const prevFrom = `${before.getFullYear()}-${String(before.getMonth() + 1).padStart(2, '0')}-${String(before.getDate()).padStart(2, '0')}`;
  const inside = b.series.filter(([day]) => day >= from && day <= to);
  if (!inside.length) return null;
  return { inside, days, avg: mean(inside.map(([, v]) => v)), prev: mean(b.series.filter(([day]) => day >= prevFrom && day < from).map(([, v]) => v)) };
}

// A larger view of one body card, with its own time frame that starts where Trends is. "More" has the other ranges.
function bodyDetail(k, meta, b, start) {
  let key = start;
  let series = b.series;
  const custom = { from: '', to: '' };
  const box = h('div', { class: 'stack' });
  const other = PERIODS.filter(([p]) => !['year', 'month', 'week'].includes(p));
  const bounds = () => (key === 'custom' ? { from: custom.from || localDate(), to: custom.to || localDate() } : periodDates(key, localDate()));
  const draw = () => {
    const { from, to } = bounds();
    const v = bodyWindow({ ...b, series }, from, to);
    const srcs = Object.keys(b.sources);
    const from_ = h('input', { type: 'date', value: custom.from, max: localDate(), 'aria-label': 'From' });
    const to_ = h('input', { type: 'date', value: custom.to, max: localDate(), 'aria-label': 'To' });
    const more = h('select', { 'aria-label': 'More time frames', class: `more-range${other.some(([p]) => p === key) || key === 'custom' ? ' on' : ''}`, onchange: (e) => { if (e.target.value) { key = e.target.value; draw(); } } },
      h('option', { value: '' }, other.find(([p]) => p === key)?.[1] || (key === 'custom' ? 'Custom range' : 'More')),
      other.filter(([p]) => p !== key).map(([p, l]) => h('option', { value: p }, l)));
    fill(box,
      h('div', { class: 'switch period-switch', role: 'group', 'aria-label': 'Time frame' },
        [['year', 'Year'], ['month', 'Month'], ['week', 'Week']].map(([p, l]) => h('button', { type: 'button', 'aria-pressed': String(p === key), onclick: () => { key = p; draw(); } }, l)), more),
      key === 'custom' ? h('div', { class: 'row' }, h('label', { class: 'small' }, 'From ', from_), h('label', { class: 'small' }, 'To ', to_),
        h('button', { class: 'primary', onclick: () => { if (from_.value && to_.value) { custom.from = from_.value; custom.to = to_.value; draw(); } } }, 'Show')) : null,
      v ? h('div', { class: 'trends-big' }, meta.fmt(v.avg)) : h('p', { class: 'muted' }, 'No readings in this time frame.'),
      v && v.prev != null && key !== 'all' ? delta(v.avg, v.prev, { ...meta, fmt: meta.fmt, against: `the ${count(v.days, 'day')} before` }) : null,
      v && v.inside.length > 1 ? lineChart(v.inside, { height: 170, range: false, ...axisOf(k) }) : null,
      h('div', { class: 'row' }, h('a', { class: 'small', href: `/history?metric=${k}`, onclick: (e) => { document.querySelector('dialog[open]')?.close(); nav(e); } }, 'Every day →'), srcs.length > 1 ? sourceBadge('garmin,apple') : sourceBadge(srcs[0])));
  };
  draw();
  // The cards only carry this year, so the longer ranges need the whole history.
  api(`/api/history?metric=${k}&days=3650`).then((r) => { series = [...r.days].reverse().map((x) => [x.date, x.value]); if (box.isConnected) draw(); }).catch(() => {});
  return openModal({ h }, 'body-title', meta.label, box);
}

// The body readings as tiles for the stretch on Trends: the average over it, against the same length just before.
function bodyTiles(d, { from, to, key }) {
  return h('div', { class: 'dash-body' }, Object.entries(METRIC).filter(([k]) => d.body[k]).map(([k, meta]) => {
    const b = d.body[k];
    const v = bodyWindow(b, from, to);
    if (!v) return null;
    const srcs = Object.keys(b.sources);
    return tappable(h('div', { class: 'card tile' },
      h('div', { class: 'dash-label' }, meta.label),
      h('div', { class: 'dash-value' }, meta.fmt(v.avg)),
      delta(v.avg, v.prev, { ...meta, fmt: meta.fmt, against: `the ${count(v.days, 'day')} before` }),
      v.inside.length > 1 ? lineChart(v.inside, { height: 64, range: false, ...axisOf(k) }) : h('p', { class: 'tiny muted' }, 'One reading so far'),
      srcs.length > 1 ? sourceBadge('garmin,apple') : sourceBadge(srcs[0])),
    meta.label, () => bodyDetail(k, meta, b, key), 'a larger view with other time frames');
  }).filter(Boolean));
}

async function viewDashboard(trends = false) {
  const body = h('div', { class: 'stack page-stack' }, skeleton(h, 'dash'));
  const reload = () => viewDashboard(trends);
  if (!trends) state.year = new Date().getFullYear();
  const now = state.year === new Date().getFullYear();
  // Trends always shows the year under way, whichever year Activities was last showing.
  const eyebrow = trends ? `${new Date().getFullYear()} so far` : now ? new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) : String(state.year);
  const params = new URLSearchParams(location.search);
  const period = ['year', 'month', 'week'].includes(params.get('period')) ? params.get('period') : 'year';
  const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : undefined);
  if (!trends && params.get('period')) return moveTo(`/trends${location.search}`);
  // A past day picked at the top: the whole page shows that day, with its date in the header.
  const chosen = !trends && day(params.get('date')) && day(params.get('date')) < localDate() ? day(params.get('date')) : null;
  if (chosen) {
    shell(h('div', {}, h('div', { class: 'section-title page-title' }, h('div', {}, h('p', { class: 'eyebrow' }, fmtDate(chosen)), h('h1', {}, 'Summary'))), homeTabs(activityContext(), '/'), body));
    return dayContent(activityContext(), body, chosen, openDay);
  }
  const picker = trends ? periodPicker(activityContext(), period) : null;
  shell(h('div', {}, h('div', { class: 'section-title page-title' }, h('div', {}, h('p', { class: 'eyebrow' }, eyebrow), h('h1', {}, trends ? 'Trends' : 'Summary')), null),
    homeTabs(activityContext(), trends ? '/trends' : '/'), picker, sides(body)));
  if (trends) return viewTrends(activityContext(), body, period);
  const key = `vy.dash.${state.me?.user?.id ?? 0}.${state.year}`;
  let shown = null;
  try { shown = JSON.parse(localStorage.getItem(key)); } catch { /* none kept */ }
  const c = activityContext();
  const paint = (d, pending = false) => {
    if (!d.totals.sessions && !Object.keys(d.body).length) {
      fill(body, h('div', { class: 'card empty' },
        h('h2', {}, 'Nothing here yet'),
        h('p', { class: 'muted' }, 'Connect Garmin or import your Apple Health export to fill your dashboard.'),
        h('a', { class: 'btn primary', href: '/profile?tab=connections', onclick: nav }, 'Set up sync')));
      return;
    }

    const t = d.totals;
    const isCurrentYear = d.year === new Date().getFullYear();

    fill(body,
      isCurrentYear && d.scores ? goalChips(c, d, reload) : null,
      isCurrentYear && state.me.settings.game !== false ? journeyCard(c) : null,
      d.review && !reviewDismissed(d.year) ? (() => {
        const row = h('div', { class: 'wrapped-wrap' },
          h('button', { class: 'wrapped-banner', onclick: () => go(`/wrapped?year=${d.year}`) },
            h('span', { style: 'font-size:2rem' }, '🎬'),
            h('span', { class: 'banner-text' }, h('strong', {}, `Your ${d.year} in review`), h('span', { class: 'small' }, 'Your year as a story you can share')),
            h('span', { class: 'play' }, 'Play ▶')),
          h('button', { class: 'wrapped-x', type: 'button', 'aria-label': 'Dismiss your year in review', onclick: () => { try { localStorage.setItem(`vy.review.${d.year}`, '1'); } catch { /* no storage */ } row.remove(); } }, '×'));
        return row;
      })() : null,
      isCurrentYear ? startedCard(c) : null,
      isCurrentYear && pending ? h('p', { class: 'muted small updating', role: 'status' }, d.scores ? '⏳ Updating your scores, streaks and goals…' : '⏳ Still loading your scores, streaks and goals…') : null,
      isCurrentYear && pending && !d.scores ? h('div', { class: 'card' }, skeleton(h, 'dash')) : null,
      isCurrentYear && d.scores ? todaySection(c, d, reload) : null,
      h('a', { class: 'card trends-card', href: '/trends', onclick: nav, 'aria-label': `Open Trends for ${d.year} so far` },
        h('div', { class: 'row' }, h('h2', { class: 'grow' }, `Trends · ${d.year} so far`), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›')),
        h('div', { class: 'trends-stats' },
          [['Sessions', t.sessions.toLocaleString()], ['Distance', fmtDist(t.distance_m, 0)], ['Time', fmtHours(t.duration_s)], ['Day streak', String(d.streaks.current)]]
            .map(([k, v]) => h('div', {}, h('div', { class: 'tiny muted' }, k), h('strong', {}, v))))),
      isCurrentYear ? onThisDayCard(c, d.onThisDay) : null,
    );
  };
  // Show what was loaded last time straight away. The year's figures arrive first and are shown as soon as
  // they do; the scores, streaks and goals (which read the whole history) fill in when they are ready.
  // A card that cannot be drawn from this data should say so, not leave the page waiting for ever.
  const draw = (d, pending) => { try { paint(d, pending); } catch (e) { console.error(e); body.prepend(h('div', { class: 'notice err' }, `Part of this page could not be drawn: ${e.message || e}`)); } };
  if (shown?.totals) draw(shown);
  const query = `year=${state.year}&today=${localDate()}`;
  const coreReq = api(`/api/dashboard?${query}&part=core`);
  const extrasReq = api(`/api/dashboard?${query}&part=extras`);
  extrasReq.catch(() => {});
  let core;
  try { core = await coreReq; } catch (e) { return shown?.totals ? undefined : showError(body, e); }
  draw({ ...shown, ...core }, true);
  let d;
  try { d = { ...core, ...(await extrasReq) }; } catch (e) { draw({ ...shown, ...core }); body.prepend(h('div', { class: 'notice err' }, `Scores and streaks did not load: ${e.message || e}`)); return; }
  try { localStorage.setItem(key, JSON.stringify(d)); } catch { /* storage full or blocked */ }
  draw(d);
}

// How activities are listed, and whose, remembered on this device.
const remembered = { view: null, who: null };
function saved(key, allowed, fallback) {
  if (!remembered[key]) { try { remembered[key] = localStorage.getItem(`vy-activity-${key}`); } catch { /* private mode */ } }
  return allowed.includes(remembered[key]) ? remembered[key] : fallback;
}
function remember(key, value) {
  remembered[key] = value;
  try { localStorage.setItem(`vy-activity-${key}`, value); } catch { /* private mode */ }
}
const activityView = () => saved('view', ['detailed', 'compact'], 'detailed');
const activityWho = () => saved('who', ['mine', 'friends'], 'mine');

// The small panels beside the cards on a wide screen: you on the left, what is coming up on the right.
function sidePanels(side, ctx) {
  const unitless = (m) => fmtDist(m, m >= (mi() ? 16093 : 10000) ? 0 : 1);
  const w = side.week;
  const left = h('aside', { class: 'side side-l stack', 'aria-label': 'You' },
    h('div', { class: 'card stack' }, h('h2', {}, 'This week'),
      h('div', { class: 'side-stats' }, h('div', {}, h('strong', { class: 'big' }, w.distance_m ? unitless(w.distance_m) : '0'), h('div', { class: 'tiny muted' }, 'Distance')),
        h('div', {}, h('strong', { class: 'big' }, fmtDuration(w.duration_s)), h('div', { class: 'tiny muted' }, 'Time')), h('div', {}, h('strong', { class: 'big' }, String(w.sessions)), h('div', { class: 'tiny muted' }, 'Sessions'))),
      side.streak.current || side.streak.goal ? h('div', { class: 'small' }, `🔥 ${side.streak.current || 0} week streak${side.streak.goal ? ` · ${side.streak.thisWeek} of ${count(side.streak.goal, 'session')} this week` : ''}`) : h('div', { class: 'small muted' }, 'Any activity in a week starts a streak.')),
    side.latest ? h('div', { class: 'card stack' }, h('h2', {}, 'Latest activity'), h('a', { class: 'row-link', href: `/activities/${side.latest.id}`, onclick: nav }, side.latest.name || SPORT_LABEL[side.latest.sport] || side.latest.sport),
      h('div', { class: 'small muted' }, `${fmtDate(side.latest.local_date)} · ${side.latest.distance_m ? `${fmtDist(side.latest.distance_m, 1)} · ` : ''}${fmtDuration(side.latest.duration_s)}`)) : null,
    side.goals.length ? h('div', { class: 'card stack' }, h('h2', {}, 'Goals'), side.goals.map((g) => h('div', { class: 'small' }, `${g.sport ? SPORT_LABEL[g.sport] || g.sport[0].toUpperCase() + g.sport.slice(1) : 'All sports'} ${g.metric === 'distance' ? 'distance' : g.metric === 'time' ? 'time' : 'sessions'} per ${g.period}`, h('div', { class: 'progress' }, h('div', { style: `width:${Math.min(100, (g.done / g.target) * 100).toFixed(1)}%` }))))) : null);
  const right = h('aside', { class: 'side side-r stack', 'aria-label': 'Coming up' }, planGlance(ctx, side),
    h('div', { class: 'card stack' }, h('h2', {}, 'Friends'), h('div', {}, h('a', { href: '/challenges', onclick: nav }, 'Challenges')), h('div', {}, h('a', { href: '/friends', onclick: nav }, 'Add a friend or see who is here'))));
  return [left, right];
}

// The other ways of looking at your activities, one row instead of seven tabs.
const EXPLORE = [['/progress', 'Progress'], ['/strength', 'Strength']];
const exploreRow = () => h('nav', { class: 'explore-row', 'aria-label': 'Explore your activities' }, EXPLORE.map(([href, label]) => h('a', { href, onclick: nav }, label)));

async function viewActivities() {
  const ctx = activityContext();
  const removed = h('div', { class: 'removed' });
  const list = h('div', {}, skeleton(h, 'list'));
  let offset = 0;
  const tbody = h('tbody');
  const more = h('button', { onclick: () => load(false) }, 'Show more');
  const who = h('div', { class: 'switch', role: 'group', 'aria-label': 'Whose activities' }, [['mine', 'Mine'], ['friends', 'Friends']].map(([key, label]) => h('button', { type: 'button', 'data-who': key, onclick: () => { remember('who', key); viewActivities(); } }, label)));
  const views = h('div', { class: 'switch', role: 'group', 'aria-label': 'View' }, [['detailed', 'Detailed'], ['compact', 'Compact']].map(([key, label]) => h('button', { type: 'button', 'data-view': key, onclick: () => { remember('view', key); load(true); } }, label)));
  const mine = activityWho() === 'mine';
  let query = '';
  let selecting = false;
  const picked = new Set();
  const bar = h('div', { class: 'row select-bar', role: 'region', 'aria-label': 'Selected activities' });
  const choose = h('button', { type: 'button', onclick: () => { selecting = !selecting; picked.clear(); load(true); } }, 'Select');
  const search = h('input', { type: 'search', class: 'search', placeholder: 'Search workouts', 'aria-label': 'Search workouts', oninput: (e) => { clearTimeout(search.t); search.t = setTimeout(() => { query = e.target.value.trim(); load(true); }, 250); } });
  for (const b of who.children) b.setAttribute('aria-pressed', String(b.dataset.who === activityWho()));
  const sportSel = h('select', { 'aria-label': 'Sport', onchange: (e) => { state.sport = e.target.value; load(true); } },
    h('option', { value: '' }, 'All sports'), Object.entries(SPORT_LABEL).flatMap(([k, v]) => [h('option', { value: k, selected: k === state.sport }, v),
      ...Object.entries(KINDS[k] || {}).map(([kk, kv]) => h('option', { value: `${k}:${kk}`, selected: `${k}:${kk}` === state.sport }, `\u00a0\u00a0${kv}`))]));
  const tagSel = h('select', { 'aria-label': 'Tag', hidden: true, onchange: (e) => { state.tag = e.target.value; load(true); } }, h('option', { value: '' }, 'Any tag'));
  api('/api/tags').then((r) => { if (!r.tags.length) return; tagSel.hidden = false; tagSel.append(...r.tags.map((x) => h('option', { value: x.tag, selected: x.tag === state.tag }, `#${x.tag} (${x.n})`))); }).catch(() => { /* optional filter */ });
  // Saved filters: one tap to bring back a sport, source and tag together.
  const saved = h('div', { class: 'row tags', 'aria-label': 'Saved filters' });
  let filters = [];
  const saveFilters = async (next) => { try { filters = (await api('/api/filters', { method: 'PUT', body: { filters: next } })).filters; drawSaved(); } catch (e) { showError(list, e); } };
  const drawSaved = () => saved.replaceChildren(...filters.map((f) => h('span', { class: 'chip-group' },
    h('button', { type: 'button', class: 'quiet small', onclick: () => { state.sport = f.sport; state.from = f.source; state.tag = f.tag; sportSel.value = f.sport; sourceSel.value = f.source; tagSel.value = f.tag; load(true); } }, f.name),
    h('button', { type: 'button', class: 'quiet small', 'aria-label': `Delete the filter ${f.name}`, onclick: () => saveFilters(filters.filter((x) => x.id !== f.id)) }, '×'))),
    h('button', { type: 'button', class: 'quiet small', onclick: () => { const name = prompt('Name this filter'); if (name) saveFilters([...filters, { name, sport: state.sport, source: state.from, tag: state.tag }]); } }, '＋ Save'));
  const FROM = { garmin: 'Garmin', apple: 'Apple', both: 'Garmin + Apple', manual: 'Added by hand' };
  const sourceSel = h('select', { 'aria-label': 'Imported from', onchange: (e) => { state.from = e.target.value; load(true); } },
    h('option', { value: '' }, 'Any source'), Object.entries(FROM).map(([k, v]) => h('option', { value: k, selected: k === state.from }, v)));
  const yearSel = mine ? yearPicker(() => load(true)) : null;
  const panel = h('div', { class: 'filter-panel', hidden: true }, h('div', { class: 'filter-grid' }, sportSel, sourceSel, tagSel, yearSel), mine ? h('div', { class: 'row' }, h('span', { class: 'small muted' }, 'Layout'), views) : null, saved);
  const filterBtn = h('button', { type: 'button', class: 'filter-btn', 'aria-expanded': 'false', onclick: () => { panel.hidden = !panel.hidden; filterBtn.setAttribute('aria-expanded', String(!panel.hidden)); } }, 'Filters');
  const countFilters = () => { const n = [state.sport, state.from, state.tag].filter(Boolean).length; filterBtn.replaceChildren('Filters', n ? h('span', { class: 'filter-count' }, String(n)) : ''); };
  countFilters();
  if (mine && (state.sport || state.from || state.tag)) { panel.hidden = false; filterBtn.setAttribute('aria-expanded', 'true'); }
  shell(h('div', {}, h('div', { class: 'section-title page-title' }, h('h1', {}, 'Activities'), h('a', { class: 'btn primary plus-btn', href: '/activities/new', onclick: nav, 'aria-label': 'Add an activity' }, '+')), exploreRow(),
    sides(h('div', {},
      mine ? h('div', { class: 'filter-top' }, search, filterBtn) : null,
      mine ? panel : null,
      h('div', { class: 'row filter-bar' }, who, mine ? null : sportSel, h('span', { class: 'spacer' }), mine ? choose : null, mine ? null : views), bar,
      mine ? null : h('p', { class: 'small' }, h('a', { href: '/friends', onclick: nav }, 'Manage friends'), ' · ', h('a', { href: '/challenges', onclick: nav }, 'Challenges')), list, mine ? calendarSection(ctx) : null, mine ? removed : null))));
  if (mine) { removedList(ctx, removed); api('/api/filters').then((r) => { filters = r.filters; drawSaved(); }).catch(() => { /* optional */ }); }

  async function load(reset) {
    if (reset) { offset = 0; tbody.replaceChildren(); }
    countFilters();
    const view = activityView();
    for (const b of views.children) b.setAttribute('aria-pressed', String(b.dataset.view === view));
    if (!mine) return list.replaceChildren(friendCards(ctx, { sport: state.sport, compact: view === 'compact' }));
    const showBar = () => {
      choose.textContent = selecting ? 'Done' : 'Select';
      choose.setAttribute('aria-pressed', String(selecting));
      bar.replaceChildren(...(selecting ? [h('span', { class: 'grow' }, picked.size ? `${picked.size} selected` : 'Tick the activities to remove'),
        h('button', { type: 'button', onclick: () => { for (const cb of list.querySelectorAll('input.pick')) { cb.checked = true; picked.add(Number(cb.value)); } showBar(); } }, 'Select shown'),
        h('button', { type: 'button', disabled: picked.size < 2 || picked.size > 6, title: 'Put 2 to 6 activities together as one', onclick: mergePicked }, 'Merge'),
        h('button', { type: 'button', disabled: !picked.size, onclick: changeType }, 'Change type'),
        h('button', { type: 'button', class: 'danger', disabled: !picked.size, onclick: removePicked }, picked.size ? `Remove ${picked.size}` : 'Remove')] : []));
    };
    const mergePicked = async () => {
      if (!confirm(`Put these ${picked.size} activities together as one? Their recordings, pictures and comments move to the earliest one. You can pull a recording back out on its page.`)) return;
      try { await api('/api/activities/bulk', { method: 'POST', body: { action: 'merge', ids: [...picked] } }); } catch (e) { return showError(list, e); }
      picked.clear(); selecting = false; viewActivities();
    };
    const changeType = () => {
      const pick = h('select', { 'aria-label': 'New type' }, Object.entries(SPORT_LABEL).flatMap(([k, v]) => [h('option', { value: k }, v),
        ...Object.entries(KINDS[k] || {}).map(([kk, kv]) => h('option', { value: `${k}:${kk}` }, `\u00a0\u00a0${kv}`))]));
      const apply = async () => {
        const [sport, kind] = pick.value.split(':');
        try { await api('/api/activities/bulk', { method: 'POST', body: { action: 'type', ids: [...picked], sport, kind: kind || null } }); } catch (e) { return showError(list, e); }
        picked.clear(); selecting = false; viewActivities();
      };
      bar.replaceChildren(h('span', { class: 'grow' }, `Set ${picked.size} to`), pick, h('button', { type: 'button', class: 'primary', onclick: apply }, 'Apply'), h('button', { type: 'button', onclick: showBar }, 'Cancel'));
    };
    const removePicked = async () => {
      if (!picked.size || !confirm(`Remove ${picked.size} ${picked.size === 1 ? 'activity' : 'activities'} from your totals? You can restore them from the Removed list at the bottom of this page.`)) return;
      try { await api('/api/activities/bulk', { method: 'POST', body: { action: 'remove', ids: [...picked] } }); } catch (e) { return showError(list, e); }
      picked.clear(); selecting = false; viewActivities();
    };
    showBar();
    if (view === 'detailed' && !query && !selecting) return list.replaceChildren(ownCards(ctx, { year: state.year, sport: state.sport, source: state.from, tag: state.tag || '' }));
    let r;
    try { r = query ? await api(`/api/search?q=${encodeURIComponent(query)}&sport=${encodeURIComponent(state.sport)}&source=${state.from}&tag=${encodeURIComponent(state.tag || '')}`) : await api(`/api/activities?year=${state.year}&sport=${encodeURIComponent(state.sport)}&source=${state.from}&tag=${encodeURIComponent(state.tag || '')}&offset=${offset}&limit=50`); } catch (e) { return showError(list, e); }
    if (query) {
      const want = { garmin: ['garmin'], apple: ['apple'], manual: ['manual'], both: ['garmin', 'apple'] }[state.from] || [];
      r.items = r.items.filter((a) => (!state.sport || a.sport === state.sport || `${a.sport}:${a.kind || ''}` === state.sport) && want.every((w) => String(a.sources || '').split(',').includes(w)));
    }
    offset += r.items.length;
    for (const a of r.items) {
      tbody.append(h('tr', { class: 'row-click', onclick: (e) => { if (!selecting && !e.target.closest('a, button, input, label')) go(`/activities/${a.id}`); } },
        selecting ? h('td', {}, h('input', { type: 'checkbox', class: 'pick', value: a.id, checked: picked.has(a.id), 'aria-label': `Select ${a.name || SPORT_LABEL[a.sport] || a.sport}, ${fmtDate(a.local_date)}`, onchange: (e) => { if (e.target.checked) picked.add(a.id); else picked.delete(a.id); showBar(); } })) : null,
        h('td', {}, h('div', {}, h('a', { class: 'row-link', href: `/activities/${a.id}`, onclick: nav }, a.name || SPORT_LABEL[a.sport] || a.sport)), h('div', { class: 'muted small' }, fmtDate(a.local_date), ' · ', SPORT_LABEL[a.sport] || a.sport, kindLabel(a.sport, a.kind) ? ` · ${kindLabel(a.sport, a.kind)}` : '')),
        h('td', { class: 'r' }, a.distance_m ? fmtDist(a.distance_m, 2) : '—'),
        h('td', { class: 'r hide-sm' }, fmtDuration(a.duration_s)),
        h('td', { class: 'r hide-sm' }, a.elevation_m ? fmtElev(a.elevation_m) : '—'),
        h('td', { class: 'r hide-sm' }, a.avg_hr ? `${Math.round(a.avg_hr)}` : '—'),
        h('td', { class: 'r' }, sourceBadge(a.sources))));
    }
    if (!offset) list.replaceChildren(h('div', { class: 'card empty' }, h('p', { class: 'muted' }, 'No activities for this filter.')));
    else {
      fill(list, h('div', { class: 'card' }, h('table', { class: 'list' },
        h('thead', {}, h('tr', {}, selecting ? h('th', {}, '') : null, h('th', {}, 'Activity'), h('th', { class: 'r' }, 'Distance'), h('th', { class: 'r hide-sm' }, 'Time'), h('th', { class: 'r hide-sm' }, 'Climb'), h('th', { class: 'r hide-sm' }, 'Avg HR'), h('th', { class: 'r' }, 'Source'))),
        tbody)), r.items.length === 50 && !query ? h('p', { style: null }, more) : null);
    }
  }
  load(true);
}

// A square 256 px copy of a chosen picture. Drawing it again also drops its camera details.
async function squareJpeg(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  canvas.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
  const url = canvas.toDataURL('image/jpeg', 0.85);
  return url.slice(url.indexOf(',') + 1);
}

// A person's picture, or a stand-in until it loads (or if they have none).
function pic(userId, fallback, cls = 'avatar') {
  const box = h('span', { class: cls, 'aria-hidden': 'true' }, fallback);
  const img = new Image();
  img.className = 'pic-img';
  img.alt = '';
  img.onload = () => box.replaceChildren(img);
  img.src = `/api/avatar/${userId}`;
  return box;
}

// The Home pages share one layout: your week on the left, the page in the middle, the plan on the right.
function sides(main) {
  const left = h('div', { class: 'side-slot side-l' }, skeleton(h, 'lines'));
  const right = h('div', { class: 'side-slot side-r' }, skeleton(h, 'lines'));
  api(`/api/side?today=${localDate()}`).then((side) => { const [l, r] = sidePanels(side, activityContext()); left.replaceWith(l); right.replaceWith(r); }).catch(() => { /* the panels are optional */ });
  return h('div', { class: 'cols' }, left, h('section', { class: 'main-col' }, main), right);
}

const activityContext = () => ({
  pic, sides,
  h, api, shell, fill, showError, nav, go, render, openDay, barChart, lineChart, fmtDist, fmtElev, fmtDate, fmtDuration, sourceBadge, yearPicker, mi, sports: SPORT_LABEL, metric: METRIC, axisOf,
  sportsCard, bodyTiles,
  year: () => state.year, weekStart: () => state.me.settings.weekStart,
  icon, toast, me: () => state.me,
  settings: () => state.me.settings, reloadMe: async () => { state.me = await api('/api/me'); },
});


// What each source has sent lately and anything that looks off.
async function drawDataHealth(card) {
  let r;
  try { r = await api('/api/data-health'); } catch (e) { return card.remove(); }
  const when = (t) => (t ? new Date(t * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Never');
  let imports = [];
  try { imports = (await api('/api/imports')).items; } catch { /* the rest still shows */ }
  const undoMsg = h('div', { role: 'status' });
  const kinds = { files: 'Activity files', apple: 'Apple Health export' };
  fill(card, h('h2', {}, 'Data health'),
    r.sources.length ? h('ul', { class: 'plain source-health' }, r.sources.map((x) => h('li', {},
      h('strong', {}, x.name),
      h('span', { class: 'muted small' }, `${x.recent_activities} workout${x.recent_activities === 1 ? '' : 's'} and ${x.days_with_data} day${x.days_with_data === 1 ? '' : 's'} of readings in the last 14 days`),
      h('span', { class: 'muted small' }, `Last received ${when(x.last_received)}`)))) : h('p', { class: 'muted' }, 'Nothing has come in yet.'),
    r.issues.length ? h('ul', { class: 'plain health-issues' }, r.issues.map((i) => h('li', { class: i.level }, h('span', { 'aria-hidden': 'true' }, i.level === 'warn' ? '⚠️' : 'ℹ️'), h('span', {}, i.text)))) : h('p', { class: 'muted small' }, 'Everything that should be arriving is arriving.'),
    imports.length ? h('div', { class: 'stack' }, h('h3', {}, 'Recent imports'), h('ul', { class: 'plain source-health' }, imports.map((x) => h('li', {},
      h('div', { class: 'row' }, h('div', { class: 'grow' }, h('strong', {}, kinds[x.kind] || x.kind), h('div', { class: 'muted small' }, `${when(x.at)} · ${x.n} recording${x.n === 1 ? '' : 's'} added`)),
        h('button', { class: 'danger', onclick: async () => {
          if (!confirm(`Take back the ${x.n} recording${x.n === 1 ? '' : 's'} this import added? Workouts that other sources also recorded stay. Daily readings from an Apple Health export are not removed.`)) return;
          try { const r = await api(`/api/imports/${x.id}/undo`, { method: 'POST' }); toast(`Removed ${r.removed} recording${r.removed === 1 ? '' : 's'}`); drawDataHealth(card); } catch (e) { showError(undoMsg, e); }
        } }, 'Undo'))))), undoMsg) : null);
}

// Workouts that look like one session recorded twice. Nothing is merged until the person says so.
async function drawDuplicates(card) {
  let r;
  try { r = await api('/api/duplicates'); } catch { return card.replaceChildren(); }
  if (!r.items.length) return card.replaceChildren();
  const msg = h('div', { role: 'status' });
  const brief = (x) => `${fmtDate(x.local_date)}${x.local_time ? ` at ${x.local_time}` : ''} · ${x.name || SPORT_LABEL[x.sport] || x.sport}${x.distance_m ? ` · ${fmtDist(x.distance_m, 1)}` : ''}${x.duration_s ? ` · ${Math.round(x.duration_s / 60)} min` : ''}`;
  const names = { garmin: 'Garmin', apple: 'Apple Health', strava: 'Strava', google_health: 'Google Health', oura: 'Oura', polar: 'Polar', manual: 'By hand', file: 'File' };
  const row = ({ a, b }) => h('li', { class: 'dup' },
    h('div', { class: 'dup-pair' }, [a, b].map((x) => h('div', {}, h('a', { href: `/activities/${x.id}`, onclick: nav }, brief(x)), h('div', { class: 'muted tiny' }, String(x.sources || '').split(',').filter(Boolean).map((s) => names[s] || s).join(' + '))))),
    h('div', { class: 'dup-actions' },
      h('a', { class: 'btn small', href: `/compare?a=${a.id}&b=${b.id}`, onclick: nav }, 'Compare'),
      h('button', { class: 'small primary', onclick: async () => {
        try { await api('/api/activities/bulk', { method: 'POST', body: { action: 'merge', ids: [a.id, b.id] } }); toast('Put together'); drawDuplicates(card); } catch (e) { showError(msg, e); }
      } }, 'Put together'),
      h('button', { class: 'small', onclick: async () => {
        try { await api('/api/duplicates/dismiss', { method: 'POST', body: { a: a.id, b: b.id } }); drawDuplicates(card); } catch (e) { showError(msg, e); }
      } }, 'Not the same')));
  const SHOWN = 3;
  const list = h('ul', { class: 'plain dup-list' }, r.items.slice(0, SHOWN).map(row));
  const more = r.items.length > SHOWN ? h('button', { class: 'small', onclick: () => { list.replaceChildren(...r.items.map(row)); more.remove(); } }, `Show ${r.items.length === r.total ? 'all ' : ''}${r.items.length}`) : null;
  fill(card, h('h2', {}, `Possible duplicates (${r.total ?? r.items.length})`),
    h('p', { class: 'small muted' }, 'Each pair looks like one session recorded twice. Put it together to keep one.'),
    list, more, msg);
}

function haeCard() {
  const haeUrl = `${location.origin}/api/ingest/apple`;
  return h('div', { class: 'card stack' }, h('h2', {}, 'Health Auto Export'),
    h('p', { class: 'small' }, 'Instead of a Shortcut, the Health Auto Export app can send your Health data here by itself in the background. Its automations need the app’s Premium plan.'),
    h('ol', { class: 'small steps' },
      h('li', {}, 'In the app, open Automations and add a new one of type REST API.'),
      h('li', {}, 'Set the URL to ', h('code', {}, haeUrl), ' and add the header ', h('code', {}, 'Authorization'), ' with the value ', h('code', {}, 'Bearer'), ' followed by a space and a token from the Shortcut card.'),
      h('li', {}, 'Choose JSON. For Health Metrics pick steps, resting heart rate, sleep, weight, HRV, blood pressure and the food items, with the period set to the previous 7 days and the data grouped by day.'),
      h('li', {}, 'Add a second automation for Workouts, with the same URL and header. Turn on Include Route Data to get each workout\'s map, and set the period to the previous 7 days.')),
    h('p', { class: 'muted tiny' }, 'Both the Shortcut and this app can run together. Anything sent twice is kept once.'));
}

function drawSources(card, src) {
  const g = src.garmin;
  const ap = src.log.find((l) => l.source === 'apple');
  const applePresent = src.activityRecords.apple || src.dailyRecords.apple;
  const msg = h('div', { role: 'status' });
  const run = (full) => async (e) => {
    e.target.disabled = true;
    try { await api('/api/garmin/sync', { method: 'POST', body: full ? { full: true } : {} }); toast(full ? 'Re-syncing everything…' : 'Syncing…'); setTimeout(viewSync, 800); } catch (err) { showError(msg, err); e.target.disabled = false; }
  };
  const syncService = async (key, full, e) => {
    e.target.disabled = true;
    try { await api(`/api/providers/${key}/sync`, { method: 'POST', body: full ? { full: true } : {} }); toast(full ? 'Re-syncing everything…' : 'Syncing…'); setTimeout(viewSync, 800); } catch (err) { showError(msg, err); e.target.disabled = false; }
  };
  const status = g.status === 'ok' ? h('span', { class: 'badge ok' }, 'OK') : g.status === 'auth_error' ? h('span', { class: 'badge err' }, 'Key rejected') : g.status === 'error' ? h('span', { class: 'badge err' }, 'Failed') : null;
  fill(card, h('h2', {}, 'Last synced'),
    h('div', { class: 'src-row' },
      h('div', {}, h('span', { class: 'badge garmin' }, 'Garmin'), ' ', status),
      h('div', { class: 'small' }, g.connected ? (g.running ? 'Syncing now…' : `Synced ${fmtWhen(g.last_sync_at)}`) : 'Not connected', g.last_error ? h('div', { class: 'notice err small' }, g.last_error) : null),
      g.connected ? h('div', { class: 'row' }, h('button', { class: 'small', disabled: g.running, onclick: run(false) }, 'Sync now'), h('button', { class: 'small', disabled: g.running, onclick: run(true) }, 'Re-sync everything'))
        : h('a', { class: 'btn small', href: '/profile?tab=connections', onclick: nav }, 'Connect')),
    (src.providers || []).filter((x) => x.connected).map((x) => h('div', { class: 'src-row' },
      h('div', {}, h('span', { class: `badge ${x.key}` }, x.label), ' ', x.status === 'auth_error' ? h('span', { class: 'badge err' }, 'Sign in again') : x.status === 'error' ? h('span', { class: 'badge err' }, 'Failed') : x.status === 'ok' ? h('span', { class: 'badge ok' }, 'OK') : null),
      h('div', { class: 'small' }, x.running ? 'Syncing now…' : `Synced ${fmtWhen(x.last_sync_at)}`, x.last_error ? h('div', { class: 'notice err small' }, x.last_error) : null),
      h('div', { class: 'row' },
        h('button', { class: 'small', disabled: x.running, onclick: (e) => syncService(x.key, false, e) }, 'Sync now'),
        h('button', { class: 'small', disabled: x.running, onclick: (e) => syncService(x.key, true, e) }, 'Re-sync everything')))),
    h('div', { class: 'src-row' },
      h('div', {}, h('span', { class: 'badge apple' }, 'Apple Health')),
      h('div', { class: 'small' }, applePresent ? `Last data ${src.dailyRecords.apple?.latest ? fmtDate(src.dailyRecords.apple.latest) : '—'}${ap ? ` · received ${fmtWhen(ap.at)}` : ''}` : 'No data yet',
        h('div', { class: 'muted tiny' }, 'Your phone sends it. To resync, run the Shortcut in the Shortcuts app.')),
      applePresent ? null : h('a', { class: 'btn small', href: '/profile?tab=connections', onclick: nav }, 'Set up')),
    h('p', { class: 'small muted' }, `${count(src.merged, 'session')} recorded by both ${src.merged === 1 ? 'is' : 'are'} counted once. `, h('a', { href: '/profile?tab=connections', onclick: nav }, 'Manage connections and tokens in Profile'), '.'),
    msg);
}

async function viewSync() {
  const sourcesCard = h('div', { class: 'card stack' }, skeleton(h, 'lines'));
  const logCard = h('div', { class: 'card' });
  const healthCard = h('div', { class: 'card stack' }, h('h2', {}, 'Data health'), skeleton(h, 'lines'));
  const dupCard = h('div', { class: 'card stack' });
  shell(h('div', {}, h('h1', {}, 'Sync'),
    h('div', { class: 'stack page-stack' },
      h('p', { class: 'muted' }, 'When each source last brought in data. When both record the same workout or day, Voyageur keeps it once.'),
      sourcesCard, healthCard, dupCard, logCard)));
  drawDataHealth(healthCard);
  drawDuplicates(dupCard);

  let src;
  try { src = await api('/api/sources'); } catch (e) { return showError(sourcesCard, e); }
  drawSources(sourcesCard, src);
  const drawLog = (src) => fill(logCard, h('h2', {}, 'Recent syncs'), src.log.length ? h('table', { class: 'list' }, h('tbody', {}, src.log.map((l) => h('tr', {},
    h('td', {}, h('span', { class: `badge ${l.source}` }, ({ garmin: 'Garmin', apple: 'Apple', strava: 'Strava', google_health: 'Google Health', oura: 'Oura', polar: 'Polar' })[l.source] || l.source)),
    h('td', { class: 'small' }, h('div', {}, l.summary || ''), h('div', { class: 'muted' }, fmtWhen(l.at))),
    h('td', { class: 'r' }, h('span', { class: `badge ${l.ok ? 'ok' : 'err'}` }, l.ok ? 'OK' : 'Error')))))) : h('p', { class: 'muted' }, 'No syncs yet.'));
  drawLog(src);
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
      setTimeout(viewProfile, 1500);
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
      h('p', { class: 'muted small' }, `${count(src.activityRecords.garmin || 0, 'activity', 'activities')} and ${count(src.dailyRecords.garmin?.n || 0, 'daily value')} from Garmin.`),
      h('div', { class: 'row' },
        h('button', { onclick: async (e) => { e.target.disabled = true; try { await api('/api/garmin/sync', { method: 'POST', body: {} }); setTimeout(viewProfile, 800); } catch (err) { showError(msg, err); } } }, 'Sync now'),
        h('button', { onclick: async (e) => { e.target.disabled = true; try { await api('/api/garmin/sync', { method: 'POST', body: { full: true } }); setTimeout(viewProfile, 800); } catch (err) { showError(msg, err); } } }, 'Full re-sync'))) : h('div', {},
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
          try { await api(`/api/garmin${purge.checked ? '?purge=1' : ''}`, { method: 'DELETE' }); viewProfile(); } catch (e) { showError(msg, e); }
        } }, 'Disconnect'))) : null,
  );
}

function renderApple(card, src) {
  const fileInput = h('input', { type: 'file', accept: '.zip,.xml,application/zip,text/xml' });
  const since = h('input', { type: 'date', 'aria-label': 'Only import from this date' });
  const bar = h('div');
  const progress = h('div', { class: 'progress', hidden: true }, bar);
  const msg = h('div');
  const go = h('button', { class: 'primary', onclick: () => importApple().finally(() => { state.importing = false; }) }, 'Import');

  async function importApple() {
    const file = fileInput.files[0];
    if (!file) { msg.replaceChildren(h('div', { class: 'notice err' }, 'Choose your export.zip first.')); return; }
    go.disabled = true;
    state.importing = true;
    progress.hidden = false;
    msg.replaceChildren(h('p', { class: 'muted small' }, 'Reading the export on this device. Nothing leaves your phone until it is summarised. Keep this screen open.'));
    const worker = new Worker(new URL('./apple-worker.js', import.meta.url), { type: 'module' });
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

    msg.replaceChildren(h('p', { class: 'muted small' }, `Found ${count(result.workouts.length, 'workout')} and ${count(result.daily.length, 'day')}. Uploading…`));
    try {
      const totals = { created: 0, merged: 0, updated: 0, daily: 0 };
      const batch = crypto.randomUUID();
      const W = 1000;
      const D = 4000;
      const batches = Math.max(Math.ceil(result.workouts.length / W), Math.ceil(result.daily.length / D), 1);
      for (let i = 0; i < batches; i++) {
        const last = i === batches - 1;
        const r = await api('/api/apple/import', { method: 'POST', headers: { 'X-Import-Batch': batch }, body: {
          workouts: result.workouts.slice(i * W, (i + 1) * W).map(({ route, ...w }) => w),
          daily: result.daily.slice(i * D, (i + 1) * D),
          ...(i === 0 && result.bp?.length ? { bp: result.bp.slice(-2000) } : {}),
          final: last,
          summary: last ? `Export file: ${result.workouts.length} workouts, ${result.daily.length} days` : undefined,
        } });
        for (const k of Object.keys(totals)) totals[k] += r.counts[k];
        bar.style.width = `${90 + ((i + 1) / batches) * 10}%`;
      }
      let routes;
      try { routes = await uploadRoutes(file, result.workouts.filter((w) => w.route)); } catch (e) { throw new Error(`Your workouts were imported, but adding routes stopped: ${e.message}`); }
      msg.replaceChildren(h('div', { class: 'notice' },
        `Done. ${totals.created} new workouts, ${totals.merged} matched ones already here (kept once), ${totals.updated} unchanged or updated, ${totals.daily} daily values, ${routes} routes.`));
      fileInput.value = '';
    } catch (e) { showError(msg, e); }
    go.disabled = false;
  }

  async function uploadRoutes(file, workouts) {
    if (!workouts.length || !/\.zip$/i.test(file.name)) return 0;
    let n = 0;
    for await (const r of readAppleRoutes(file, workouts)) {
      const send = () => api('/api/apple/route', { method: 'POST', body: r });
      try {
        let res;
        try { res = await send(); } catch (e) {
          if (!/Too many requests/.test(e.message)) throw e;
          await new Promise((ok) => setTimeout(ok, 61_000));
          res = await send();
        }
        if (res.attached) n += 1;
      } catch (e) { if (!/could not be accepted/.test(e.message)) throw e; }
      msg.replaceChildren(h('p', { class: 'muted small' }, `Adding routes: ${n} of ${workouts.length}. Keep this screen open.`));
    }
    return n;
  }

  fill(card, 
    h('h2', {}, 'Apple Health history', src.activityRecords.apple || src.dailyRecords.apple ? h('span', { class: 'badge apple' }, 'Has data') : null),
    h('p', { class: 'small' }, 'Use this to bring in your past Apple Health data, once. Import the export file from the Health app. It is read on your phone; only summaries and workout routes are uploaded.'),
    h('p', { class: 'small muted' }, 'To keep adding new Health data every day, use the Shortcuts in “Automatic Apple Health sync” below.'),
    h('ol', { class: 'steps small' },
      h('li', {}, 'Open the Health app, tap your picture (top right).'),
      h('li', {}, 'Tap “Export All Health Data”, then “Save to Files”.'),
      h('li', {}, 'Come back here and choose the export.zip.')),
    fileInput,
    h('label', { class: 'field small' }, h('span', {}, 'Only import from (optional, faster on large exports)'), since),
    h('div', { class: 'row' }, go), progress, msg,
    src.activityRecords.apple || src.dailyRecords.apple ? h('p', { class: 'muted small' },
      `${count(src.activityRecords.apple || 0, 'workout')} and ${count(src.dailyRecords.apple?.n || 0, 'daily value')} from Apple Health (latest ${src.dailyRecords.apple?.latest || '—'}).`) : null,
    src.activityRecords.apple || src.dailyRecords.apple ? h('details', {}, h('summary', { class: 'small muted' }, 'Remove Apple Health data'),
      h('button', { class: 'danger', style: null, onclick: async () => {
        if (!confirm('Delete all data that came from Apple Health? Garmin data stays.')) return;
        try { await api('/api/apple', { method: 'DELETE' }); viewProfile(); } catch (e) { showError(msg, e); }
      } }, 'Delete Apple Health data')) : null,
  );
}

function renderFiles(card, src) {
  const input = h('input', { type: 'file', multiple: true, accept: '.gpx,.tcx,.fit,.gz,.zip', 'aria-label': 'Activity files' });
  const msg = h('div', { role: 'status' });
  const button = h('button', { class: 'primary', onclick: async () => {
    if (!input.files.length) return fill(msg, h('div', { class: 'notice err' }, 'Choose one or more files first.'));
    button.disabled = true;
    state.importing = true;
    const n = { created: 0, merged: 0, updated: 0 };
    const failed = [];
    const batch = crypto.randomUUID();
    try {
      for await (const r of readActivityFiles([...input.files])) {
        if (r.error) { failed.push(`${r.name}: ${r.error}`); continue; }
        try {
          let res;
          try { res = await api('/api/files/import', { method: 'POST', headers: { 'X-Import-Batch': batch }, body: r.activity }); } catch (e) {
            if (!/Too many requests/.test(e.message)) throw e;
            await new Promise((ok) => setTimeout(ok, 61_000));
            res = await api('/api/files/import', { method: 'POST', headers: { 'X-Import-Batch': batch }, body: r.activity });
          }
          n[res.action] += 1;
        } catch (e) { failed.push(`${r.name}: ${e.message}`); }
        fill(msg, h('p', { class: 'muted small' }, `Imported ${n.created + n.merged + n.updated} so far. Keep this screen open.`));
      }
      fill(msg, h('div', { class: 'notice' }, `${n.created} new, ${n.merged} matched an existing activity, ${n.updated} updated.`),
        failed.length ? h('details', {}, h('summary', { class: 'small' }, `${failed.length} could not be read`), h('ul', { class: 'small' }, failed.slice(0, 50).map((f) => h('li', {}, f)))) : null);
    } finally { state.importing = false; button.disabled = false; }
  } }, 'Import files');
  fill(card, h('h2', {}, 'Activity files'),
    h('p', { class: 'small' }, 'Add GPX, TCX or FIT files, or a Strava export ZIP. You get routes, splits and exact best efforts. A workout you already have is matched, not duplicated.'),
    input, h('div', { class: 'row' }, button), msg,
    src.activityRecords.file ? h('details', {}, h('summary', { class: 'small muted' }, `Remove imported files (${src.activityRecords.file})`),
      h('button', { class: 'danger', onclick: async () => {
        if (!confirm('Delete everything that came from imported files, including routes? Synced data stays.')) return;
        try { await api('/api/files', { method: 'DELETE' }); viewProfile(); } catch (e) { showError(msg, e); }
      } }, 'Delete imported files')) : null);
}

// Keys that only read: for other apps and scripts that want your workouts and daily readings.
async function renderApiKeys(card) {
  const msg = h('div', { role: 'status' });
  const label = h('input', { type: 'text', placeholder: 'What will use it, e.g. “Home dashboard”', maxlength: 60, 'aria-label': 'Name for the key' });
  let keys = [];
  try { keys = (await api('/api/tokens')).items.filter((t) => t.scope === 'read'); } catch (e) { return showError(card, e); }
  fill(card, h('h2', {}, 'Read-only API keys'),
    h('p', { class: 'small' }, 'Let another app or script read your workouts and daily readings. A read key can never send or change anything.'),
    h('div', { class: 'row' }, label, h('button', { onclick: async () => {
      try {
        const r = await api('/api/tokens', { method: 'POST', body: { label: label.value || 'Read key', scope: 'read' } });
        let copied = false;
        try { await navigator.clipboard.writeText(r.token); copied = true; } catch { /* shown below */ }
        await renderApiKeys(card);
        card.append(h('div', { class: 'notice stack' }, h('strong', {}, copied ? 'Key copied. It will not be shown again.' : 'Copy this key now. It will not be shown again.'), h('div', { class: 'secret' }, r.token)));
      } catch (e) { showError(msg, e); }
    } }, 'Create read key')), msg,
    keys.length ? h('table', { class: 'list' }, h('tbody', {}, keys.map((t) => h('tr', {},
      h('td', {}, h('div', {}, t.label), h('div', { class: 'muted small' }, `${t.prefix}… · last used ${fmtWhen(t.last_used_at)}`)),
      h('td', { class: 'r' }, h('button', { class: 'danger', onclick: async () => {
        if (!confirm(`Revoke “${t.label}”? Anything using it will stop working.`)) return;
        await api(`/api/tokens/${t.id}`, { method: 'DELETE' });
        renderApiKeys(card);
      } }, 'Revoke')))))) : null,
    h('details', {}, h('summary', { class: 'small muted' }, 'How to use a key'),
      h('p', { class: 'small' }, 'Send it as a Bearer token. Add from and to (YYYY-MM-DD) to limit the dates.'),
      h('pre', { class: 'small code-block' }, `curl -H "Authorization: Bearer YOUR_KEY" \\\n  "${location.origin}/api/v1/activities?limit=10"\n\ncurl -H "Authorization: Bearer YOUR_KEY" \\\n  "${location.origin}/api/v1/daily?from=2026-12-01"`)));
}

async function renderShortcut(card) {
  const msg = h('div');
  const label = h('input', { type: 'text', placeholder: 'Name, e.g. “Jane’s iPhone”', maxlength: 60 });
  let link = null; let bpLink = null; let nutritionLink = null;
  try { ({ url: link, bpUrl: bpLink, nutritionUrl: nutritionLink } = await api('/api/shortcut-link')); } catch { /* the page still works without it */ }
  const copy = async (text, note) => {
    try { await navigator.clipboard.writeText(text); flash(msg, note); } catch { showError(msg, new Error('Copying was blocked. Select the text and copy it by hand.')); }
  };
  const linkInput = h('input', { type: 'url', placeholder: 'https://www.icloud.com/shortcuts/…', value: link || '', 'aria-label': 'Shared Shortcut link' });
  fill(card, h('h2', {}, 'Automatic Apple Health sync'),
    link ? h('div', { class: 'stack' },
      h('p', { class: 'small' }, 'Install the ready-made Shortcut, then type your server address and token into it once. After that it runs by itself, with no questions.'),
      h('ol', { class: 'small steps' },
        h('li', {}, 'Tap ', h('strong', {}, 'Add the Shortcut'), ', then ', h('strong', {}, 'Add Shortcut'), ' in the Shortcuts app.'),
        h('li', {}, 'Tap ', h('strong', {}, 'Copy server address'), ' here. In Shortcuts, open the new Shortcut for editing (tap ⋯ on it) and scroll to the last action, ', h('strong', {}, 'Get contents of URL'), '. Tap ', h('strong', {}, 'Ask Each Time'), ' in the URL box, clear it, and paste the address.'),
        h('li', {}, 'Come back and tap ', h('strong', {}, 'Create token and copy'), ' below. In the same action, tap ', h('strong', {}, 'Ask Each Time'), ' after ', h('code', {}, 'Bearer'), ', clear it, and paste the token. Keep the space after ', h('code', {}, 'Bearer'), '.'),
        h('li', {}, 'In the steps section, set the ', h('strong', {}, 'Source'), ' filter to your Apple Watch or iPhone (not both), or remove it.'),
        h('li', {}, 'Tap ▶ to run it once and tap ', h('strong', {}, 'Always Allow'), ' each time it asks about Health or the server, so it never asks again. A checkmark means it worked, and the token below shows “last used just now”.'),
        h('li', {}, 'In Shortcuts, open Automation → Time of Day → run the Shortcut, and turn off Ask Before Running.')),
      h('p', { class: 'muted tiny' }, 'Your copy of the Shortcut now holds your token, so do not share it.'),
      h('div', { class: 'row' },
        h('button', { type: 'button', onclick: () => copy(`${location.origin}/api/ingest/apple`, 'Server address copied.') }, 'Copy server address'),
        h('a', { class: 'btn primary', href: link, rel: 'noopener' }, 'Add the Shortcut')),
      bpLink || nutritionLink ? h('div', { class: 'stack' },
        bpLink ? h('div', {}, h('p', { class: 'small muted' }, 'Blood pressure readings from Health use a second Shortcut. Set it up the same way.'),
          h('div', { class: 'row' }, h('a', { class: 'btn primary', href: bpLink, rel: 'noopener' }, 'Add the blood pressure Shortcut'))) : null,
        nutritionLink ? h('div', {}, h('p', { class: 'small muted' }, 'Calories and macros from Health use a third Shortcut, set up the same way.'),
          h('div', { class: 'row' }, h('a', { class: 'btn primary', href: nutritionLink, rel: 'noopener' }, 'Add the nutrition Shortcut'))) : null) : null)
      : h('p', { class: 'small' }, 'A Shortcut on your iPhone can send your Health data here every morning. Make a token below, then follow the steps. An admin can also add a ready-made Shortcut link so this is one tap.'),
    shortcutGuide(activityContext(), { open: !link }),
    h('p', { class: 'small' }, 'Endpoint: ', h('code', {}, `${location.origin}/api/ingest/apple`)),
    state.me.user.isAdmin ? h('details', {}, h('summary', { class: 'small muted' }, 'Use a different Shortcut link (admin)'),
      h('div', { class: 'stack', style: 'margin-top:.5rem' }, h('p', { class: 'small muted' }, 'Voyageur ships with a ready-made Shortcut. To use your own copy instead, share it from the Shortcuts app (Share → Copy iCloud Link) and paste the link here. Leave it empty to go back to the built-in one.'),
        h('div', { class: 'row' }, linkInput, h('button', { type: 'button', onclick: async () => {
          try { await api('/api/admin/shortcut-link', { method: 'PUT', body: { url: linkInput.value } }); await renderShortcut(card); } catch (e) { showError(msg, e); }
        } }, 'Save')))) : null,
    h('div', { class: 'row' }, label, h('button', { onclick: async () => {
      try {
        const r = await api('/api/tokens', { method: 'POST', body: { label: label.value } });
        label.value = '';
        let copied = false;
        try { await navigator.clipboard.writeText(r.token); copied = true; } catch { /* shown below to copy by hand */ }
        await renderShortcut(card);
        card.append(h('div', { class: 'notice stack' }, h('strong', {}, copied ? 'Token copied. It will not be shown again.' : 'Copy this token now. It will not be shown again.'), h('div', { class: 'secret' }, r.token)));
      } catch (e) { showError(msg, e); }
    } }, link ? 'Create token and copy' : 'Create token')), msg);
  try {
    const items = (await api('/api/tokens')).items.filter((t) => t.scope !== 'read');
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

// ---------- Profile ----------
function passwordInput(id, label, auto) {
  const input = h('input', { type: 'password', id, autocomplete: auto, required: true });
  return { input, field: h('label', { class: 'field', for: id }, h('span', {}, label), input) };
}

function twoStep(on, msg) {
  const area = h('div', { class: 'stack' });
  const pw = passwordInput('twostep-pw', 'Your password', 'current-password');
  const call = async (path, body, then) => { try { then(await api(`/api/2fa/${path}`, { method: 'POST', body })); } catch (e) { showError(msg, e); } };
  const confirmStep = (r) => {
    const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 8, required: true, 'aria-label': '6-digit code' });
    fill(area,
      h('p', { class: 'small' }, 'On this iPhone, ', h('a', { href: r.uri }, 'add it to Passwords'), '. In another authenticator app, enter this key:'),
      h('div', { class: 'secret' }, r.secret),
      h('form', { class: 'row', onsubmit: (e) => {
        e.preventDefault();
        call('enable', { code: code.value }, (done) => fill(area, h('div', { class: 'notice' }, 'Two-step sign-in is on. Save these recovery codes now: each works once, and they are not shown again.'),
          h('div', { class: 'secret' }, done.recoveryCodes.map((c) => h('div', {}, c))), h('button', { onclick: viewProfile }, 'I saved them')));
      } }, code, h('button', { class: 'primary', type: 'submit' }, 'Turn on')));
  };
  fill(area, h('form', { class: 'stack', onsubmit: (e) => {
    e.preventDefault();
    if (on) call('disable', { password: pw.input.value }, () => viewProfile());
    else call('setup', { password: pw.input.value }, confirmStep);
  } }, pw.field, h('button', { type: 'submit', class: on ? 'danger' : 'primary' }, on ? 'Turn off two-step sign-in' : 'Continue')));
  return h('div', { class: 'stack' },
    h('div', { class: 'row' }, h('strong', {}, 'Two-step sign-in'), h('span', { class: `badge ${on ? 'ok' : ''}` }, on ? 'On' : 'Off')),
    h('details', {}, h('summary', { class: 'small' }, on ? 'Turn off' : 'Set up'), area));
}

// Ways to sign in: a password, and a link to Authentik that can be added or removed later.
function signInCard(p) {
  const si = p.signIn;
  const msg = h('div');
  const parts = [h('h2', {}, 'Ways to sign in')];

  if (si.localLogin) {
    const cur = passwordInput('pw-cur', 'Current password', 'current-password');
    const a = passwordInput('pw-new', si.hasPassword ? 'New password' : 'Password', 'new-password');
    const b = passwordInput('pw-new2', 'Again', 'new-password');
    parts.push(h('div', { class: 'stack' },
      h('div', { class: 'row' }, h('strong', {}, 'Password'), h('span', { class: `badge ${si.hasPassword ? 'ok' : ''}` }, si.hasPassword ? 'On' : 'Not set')),
      !si.hasPassword ? h('p', { class: 'muted small' }, 'Set a password to sign in without Authentik. Good as a backup if Authentik is ever down.') : null,
      h('details', {}, h('summary', { class: 'small' }, si.hasPassword ? 'Change password' : 'Set a password'),
        h('form', { class: 'stack', onsubmit: async (e) => {
          e.preventDefault();
          if (a.input.value !== b.input.value) { showError(msg, new Error('The two passwords are different.')); return; }
          try {
            await api('/api/password', { method: 'PUT', body: { current: si.hasPassword ? cur.input.value : undefined, next: a.input.value } });
            flash(msg, si.hasPassword ? 'Password changed. Your other devices were signed out.' : 'Password set.');
            setTimeout(viewProfile, 1200);
          } catch (x) { showError(msg, x); }
        } },
        si.hasPassword ? cur.field : null, a.field, b.field,
        h('p', { class: 'muted small' }, 'At least 12 characters. A few random words in a row is easy to remember and hard to guess.'),
        h('button', { class: 'primary', type: 'submit' }, 'Save password')))));
  }

  if (si.localLogin && si.hasPassword) parts.push(twoStep(si.twoStep, msg));

  if (si.oidcEnabled) {
    const linked = si.linked[0];
    parts.push(h('div', { class: 'stack' },
      h('div', { class: 'row' }, h('strong', {}, 'Authentik'), h('span', { class: `badge ${linked ? 'ok' : ''}` }, linked ? 'Linked' : 'Not linked')),
      linked
        ? h('p', { class: 'small' }, `Linked to ${linked.provider}${linked.email ? ` (${linked.email})` : ''} on ${fmtDay(linked.linkedAt)}. You can use “Sign in with Authentik” or your password.`)
        : h('p', { class: 'muted small' }, 'Link your Authentik account to sign in with one click and your usual two-factor. Your data stays with this account.'),
      linked
        ? h('div', {}, h('button', { class: 'danger', disabled: !si.hasPassword, title: si.hasPassword ? '' : 'Set a password first', onclick: async () => {
            if (!confirm('Unlink Authentik? You will sign in with your password instead.')) return;
            try { await api('/api/identity', { method: 'DELETE' }); viewProfile(); } catch (x) { showError(msg, x); }
          } }, 'Unlink Authentik'), !si.hasPassword ? h('span', { class: 'muted small' }, ' Set a password first so you cannot be locked out.') : null)
        : h('a', { class: 'btn primary', href: '/auth/link' }, 'Link Authentik')));
  } else {
    parts.push(h('p', { class: 'muted small' }, 'Authentik sign-in is not set up on this server yet. An admin can add it with “voyageur config”; you can link your account here afterwards.'));
  }
  return h('div', { class: 'card stack' }, parts, msg);
}

const PROFILE_TABS = [['account', 'Account'], ['appearance', 'Appearance'], ['preferences', 'Preferences'], ['goals', 'Goals'], ['connections', 'Connections'], ['data', 'Data']];
// /profile alone is the menu; each tab is one page of it.
const profileTab = () => { const t = new URLSearchParams(location.search).get('tab'); return PROFILE_TABS.some(([k]) => k === t) ? t : 'menu'; };

// Getting started and the guides for each service, in one place.
function viewGuides() {
  const step = (n, title, text, href, link) => h('li', {}, h('strong', {}, title), ' ', text, ' ', href ? h('a', { href, onclick: nav }, link) : null);
  shell(h('div', {}, h('a', { class: 'back', href: '/profile', onclick: nav }, '‹ Profile'), h('h1', {}, 'Guides'),
    h('div', { class: 'stack page-stack narrow' },
      h('div', { class: 'card stack' }, h('h2', {}, 'Getting started'),
        h('ol', { class: 'bullets' },
          step(1, 'Connect where your data lives.', 'Garmin, Apple Health, Strava and more.', '/profile?tab=connections', 'Open Connections'),
          step(2, 'Set a goal.', 'Steps, sleep, workouts or weight.', '/profile?tab=goals', 'Open Goals'),
          step(3, 'Log your day.', 'The Journal fills in what it can see and nudges your scores.', '/journal', 'Open the Journal'),
          step(4, 'Pick what is on your tab bar.', 'Everything else stays one tap away under More.', '/more', 'Customize'))),
      h('div', { class: 'card stack' }, h('h2', {}, 'Guides for each service'),
        h('p', { class: 'small muted' }, 'Services that cannot sign in directly have a step-by-step guide.'),
        h('ul', { class: 'plain' }, Object.entries(GUIDES).map(([k, g]) => h('li', {}, h('a', { href: `/profile?tab=connections&c=${k}`, onclick: nav }, `${g.icon} ${g.name}`), h('span', { class: 'muted small' }, ` · ${g.sub}`)))),
        h('p', { class: 'small' }, 'Apple Health sends data through a Shortcut on your iPhone. ', h('a', { href: '/profile?tab=connections', onclick: nav }, 'Open Connections'), ' and choose Apple Health for the steps.')))));
}
// Recent releases, newest first.
async function viewWhatsNew() {
  const body = h('div', { class: 'stack page-stack narrow' }, skeleton(h, 'page'));
  shell(h('div', {}, h('a', { class: 'back', href: '/profile', onclick: nav }, '‹ Profile'), h('h1', {}, 'What’s new'), body));
  try {
    const d = await api('/api/whats-new?all=1');
    fill(body, d.entries.map((e) => h('div', { class: 'card stack' }, h('h2', {}, `Version ${e.version}`, e.date ? h('span', { class: 'muted small' }, ` · ${fmtDate(e.date)}`) : null), h('ul', { class: 'bullets' }, e.items.map((t) => h('li', {}, t))))));
  } catch (e) { showError(body, e); }
}
async function viewProfile() {
  const msg = h('div');
  const wrap = h('div', { class: 'stack page-stack settings' }, skeleton(h, 'page'));
  const here = profileTab();
  shell(h('div', {}, here === 'menu' ? null : h('a', { class: 'back', href: '/profile', onclick: nav }, '‹ Profile'), h('h1', {}, here === 'menu' ? 'Profile' : (PROFILE_TABS.find(([k]) => k === here) || [, 'Profile'])[1]),
    msg, wrap));
  let p;
  let src;
  try { [p, src] = await Promise.all([api('/api/profile'), api('/api/sources')]); } catch (e) { return showError(wrap, e); }
  const st = state.me.settings;
  const save = async (patch, note = 'Saved.') => {
    try {
      await api('/api/settings', { method: 'PUT', body: patch });
      Object.assign(state.me.settings, patch);
      flash(msg, note);
    } catch (e) { showError(msg, e); }
  };
  const u = p.user;
  const initials = (u.name || u.email || '?').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('');

  const nick = h('input', { type: 'text', name: 'nickname', maxlength: 40, value: st.nickname || '', placeholder: (u.name || '').split(' ')[0] || 'Your first name' });
  const latest = new Date(); latest.setFullYear(latest.getFullYear() - 13);
  const birth = h('input', { type: 'date', name: 'birthday', min: '1900-01-01', max: latest.toISOString().slice(0, 10), value: st.birthday || '', 'aria-label': 'Birthday' });
  const imperial = st.units !== 'km';
  const sexSel = h('select', { name: 'sex', 'aria-label': 'Sex' }, [['', 'Not set'], ['female', 'Female'], ['male', 'Male']].map(([v, t]) => h('option', { value: v, selected: (st.sex || '') === v }, t)));
  const heightIn = h('input', { type: 'number', name: 'height', min: imperial ? 40 : 100, max: imperial ? 98 : 250, step: imperial ? 0.5 : 1, inputmode: 'decimal', 'aria-label': imperial ? 'Height in inches' : 'Height in centimetres',
    value: st.heightCm ? (imperial ? Math.round(st.heightCm / 2.54 * 2) / 2 : Math.round(st.heightCm)) : '' });
  const body = h('input', { type: 'checkbox', name: 'storyBody', checked: st.storyBody });

  // Preferences: change what you like, then one Save at the bottom keeps it all.
  const prefsForm = () => {
    const pick = (name, value, label, on) => h('label', { class: 'radio' }, h('input', { type: 'radio', name, value, checked: on }), label);
    const toggle = (name, on, label) => h('label', { class: 'radio' }, h('input', { type: 'checkbox', name, checked: on }), label);
    const note = h('div', { role: 'status' });
    const heightShown = heightIn.value;
    const heightNow = () => (heightIn.value === heightShown ? st.heightCm ?? null : heightIn.value === '' ? null : Math.round(Number(heightIn.value) * (imperial ? 2.54 : 1) * 10) / 10);
    const was = { nickname: st.nickname || '', game: st.game !== false, units: st.units === 'km' ? 'km' : 'mi', birthday: st.birthday || null, sex: st.sex || null, heightCm: st.heightCm ?? null, ringsStyle: st.ringsStyle || 'classic', whatsNew: st.whatsNew !== false, homeWeather: st.homeWeather === true, storyBody: !!st.storyBody };
    const f = h('form', { class: 'card stack', onsubmit: async (e) => {
      e.preventDefault();
      const els = f.elements;
      const now = { nickname: nick.value, game: els.game.checked, units: els.units.value, birthday: birth.value || null, sex: sexSel.value || null, heightCm: heightNow(), ringsStyle: els.ringsStyle.value, whatsNew: els.whatsNew.checked, homeWeather: els.homeWeather.checked, storyBody: body.checked };
      if (Number.isNaN(now.heightCm)) return showError(note, new Error('Height must be a number'));
      const patch = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== was[k]));
      if (!Object.keys(patch).length) return flash(note, 'Nothing to save.');
      try {
        await api('/api/settings', { method: 'PUT', body: patch });
        Object.assign(state.me.settings, patch);
        if ('whatsNew' in patch) state.news = undefined;
        if ('units' in patch) return viewProfile();
        Object.assign(was, now);
        flash(note, 'game' in patch ? 'Saved. Reload to see the change in the menu.' : 'Saved.');
      } catch (x) { showError(note, x); }
    } },
      h('h2', {}, 'Preferences'),
      h('label', { class: 'field' }, h('span', {}, 'What should we call you? (used in your year in review)'), nick),
      toggle('game', was.game, 'Show Journey: levels, badges, weekly quests and the friends league'),
      h('div', {}, h('div', { class: 'small muted' }, 'Units'), pick('units', 'mi', 'Miles, feet, lb', was.units === 'mi'), pick('units', 'km', 'Kilometres, metres, kg', was.units === 'km')),
      h('label', { class: 'field' }, h('span', {}, 'Birthday (for body age; stays on your server)'), birth,
        st.birthYear && !st.birthday ? h('span', { class: 'muted small' }, `Only your birth year (${st.birthYear}) is saved. Add your full birthday for an exact age.`) : null),
      h('label', { class: 'field' }, h('span', {}, 'Sex (for body age; optional, stays on your server)'), sexSel),
      h('label', { class: 'field' }, h('span', {}, `Height in ${imperial ? 'inches' : 'cm'} (for body age; optional)`), heightIn),
      h('div', {}, h('div', { class: 'small muted' }, 'Rings layout on Today'),
        ...[['classic', 'Classic: rings with details'], ['ring', 'Big ring with percentages'], ['bars', 'Progress bars'], ['compact', 'Compact: small ring and a week streak']].map(([k, t]) => pick('ringsStyle', k, t, was.ringsStyle === k))),
      toggle('whatsNew', was.whatsNew, 'Tell me about new features in Notifications'),
      toggle('homeWeather', was.homeWeather, 'Show the weather on the Overview'),
      h('p', { class: 'muted small' }, 'Asks Open-Meteo for conditions near where you last recorded a route, sending a position rounded to about 10 km. Off by default.'),
      h('label', { class: 'radio' }, body, 'Show heart rate, sleep and steps in my year in review'),
      h('p', { class: 'muted small' }, 'They are never on the share image either way.'),
      h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Save changes')), note);
    return f;
  };
  const priorityForm = () => {
    const note = h('div', { role: 'status' });
    const was = st.priority[0] === 'apple' ? 'apple' : 'garmin';
    const f = h('form', { class: 'card stack', onsubmit: async (e) => {
      e.preventDefault();
      const v = f.elements.prio.value;
      if (v === was) return flash(note, 'Nothing to save.');
      try {
        await api('/api/settings', { method: 'PUT', body: { priority: v === 'apple' ? ['apple', 'garmin'] : ['garmin', 'apple'] } });
        state.me.settings.priority = v === 'apple' ? ['apple', 'garmin'] : ['garmin', 'apple'];
        viewProfile();
      } catch (x) { showError(note, x); }
    } },
      h('h2', {}, 'When Garmin and Apple both have data'),
      h('p', { class: 'small muted' }, 'Workouts and days recorded by both are always kept once. This picks whose numbers are shown.'),
      h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'prio', value: 'garmin', checked: was === 'garmin' }), 'Prefer Garmin (recommended if you wear a Garmin)'),
      h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'prio', value: 'apple', checked: was === 'apple' }), 'Prefer Apple Health'),
      h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Save changes')), note);
    return f;
  };

  const importFile = h('input', { type: 'file', accept: 'application/json,.json', 'aria-label': 'Voyageur export file' });
  const sessionsCard = h('div', { class: 'card stack' });
  const renderSessions = (list) => fill(sessionsCard,
    h('div', { class: 'row' }, h('h2', {}, 'Signed-in devices'), h('span', { class: 'spacer' }),
      list.length > 1 ? h('button', { onclick: async () => {
        if (!confirm('Sign out every other device? This one stays signed in.')) return;
        try { await api('/api/sessions/revoke-others', { method: 'POST' }); viewProfile(); } catch (e) { showError(msg, e); }
      } }, 'Sign out other devices') : null),
    h('table', { class: 'list' }, h('tbody', {}, list.map((x) => h('tr', {},
      h('td', {}, h('div', {}, x.device, x.current ? h('span', { class: 'badge ok', style: 'margin-left:.5rem' }, 'This device') : null),
        h('div', { class: 'muted small' }, `Last active ${fmtWhen(x.lastSeenAt)} · signed in ${fmtWhen(x.createdAt)}${x.ip ? ` · ${x.ip}` : ''}`)),
      h('td', { class: 'r' }, x.current ? null : h('button', { class: 'danger', onclick: async () => {
        try { await api(`/api/sessions/${x.id}`, { method: 'DELETE' }); viewProfile(); } catch (e) { showError(msg, e); }
      } }, 'Sign out')))))),
    h('p', { class: 'muted small' }, 'Sessions end on their own after a week. Signing out here doesn’t sign you out of Authentik.'));
  renderSessions(p.sessions);

  const g = src.garmin;
  const confirmBox = h('input', { type: 'text', placeholder: 'Type DELETE', autocomplete: 'off' });
  const actionLabel = (a) => ({
    login: 'Signed in', logout: 'Signed out', 'login.blocked': 'Sign-in blocked (account disabled)', 'settings.changed': 'Changed settings',
    'provider.connected': 'Connected a service', 'provider.disconnected': 'Disconnected a service', 'garmin.connected': 'Connected Garmin', 'garmin.disconnected': 'Disconnected Garmin', 'apple.imported': 'Imported Apple Health',
    'apple.deleted': 'Deleted Apple Health data', 'token.created': 'Created a Shortcut token', 'token.revoked': 'Revoked a Shortcut token',
    'session.revoked': 'Signed out a device', 'admin.bootstrap': 'Became admin (first user)',
    'login.failed': 'Failed sign-in attempt', 'password.changed': 'Changed password', 'password.set': 'Set a password', 'password.failed': 'Wrong current password',
    'friend.added': 'Added a friend', 'friend.removed': 'Removed a friend', 'friend.requested': 'Sent a friend request', 'friend.handle': 'Changed personal link',
    'invite.created': 'Created an invite link', 'invite.emailed': 'Emailed an invitation', 'invite.revoked': 'Cancelled an invitation',
    'mfa.enabled': 'Turned on two-step sign-in', 'mfa.disabled': 'Turned off two-step sign-in', 'files.deleted': 'Deleted imported files', 'identity.linked': 'Linked Authentik', 'identity.unlinked': 'Unlinked Authentik', 'account.created': 'Account created',
  }[a] || a.replace(/^admin\./, 'Admin: ').replace(/_/g, ' '));

  const tab = profileTab();
  const signOut = h('div', { class: 'row' }, h('button', { onclick: async () => {
      try { Object.keys(localStorage).filter((k) => k.startsWith('vy.dash.')).forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ } try { const r = await api('/auth/logout', { method: 'POST' }); location.href = r.redirect || '/'; } catch (e) { showError(msg, e); }
    } }, 'Sign out'));
  const sections = {
    account: () => [
    h('div', { class: 'card profile-head' },
      pic(u.id, initials, 'avatar big'),
      h('div', {},
        h('h2', {}, u.name || u.email || 'You', u.isAdmin ? h('span', { class: 'badge both', style: 'margin-left:.5rem' }, 'Admin') : null),
        h('div', { class: 'muted' }, u.email || ''),
        h('div', { class: 'muted small' }, `${u.createdAt ? `Member since ${fmtDay(u.createdAt)} · ` : ''}last sign-in ${fmtWhen(u.lastLoginAt)}`),
        h('div', { class: 'row picture-row' },
          h('label', { class: 'btn small' }, 'Change picture', h('input', { type: 'file', accept: 'image/*', hidden: true, 'aria-label': 'Choose a profile picture', onchange: async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            try { await api('/api/avatar', { method: 'PUT', body: { jpeg: await squareJpeg(file) } }); viewProfile(); } catch (x) { showError(msg, x); }
          } })),
          h('button', { class: 'quiet small', type: 'button', onclick: async () => { try { await api('/api/avatar', { method: 'DELETE' }); viewProfile(); } catch (x) { showError(msg, x); } } }, 'Remove'),
          h('span', { class: 'muted tiny' }, 'You and your friends can see it.'))),
      h('span', { class: 'spacer' }),
      p.identityProvider && p.signIn.linked.length ? h('a', { class: 'btn', href: `${p.identityProvider}/if/user/#/settings`, target: '_blank', rel: 'noopener' }, 'Authentik settings ↗') : null),
    p.identityProvider && p.signIn.linked.length ? h('p', { class: 'muted small' }, 'Your name, email and two-factor settings are managed in Authentik. They update here the next time you sign in with it.') : null,
      signInCard(p),
      usernameCard({ h, api, fill, showError, flash, nav }),
      h('div', { class: 'row' }, signOut),
    ],
    preferences: () => [
      prefsForm(),
      priorityForm(),
      exportCard(activityContext()),
      emailCard({ h }, st.notify, save),
    ],
    menu: () => {
      const row = (href, ic, label, sub) => h('a', { class: 'set-row', href, onclick: nav }, h('span', { class: 'set-ico' }, icon(ic)), h('span', { class: 'grow' }, h('span', { class: 'set-label' }, label), sub ? h('span', { class: 'tiny muted set-sub' }, sub) : null), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›'));
      const group = (title, rows) => h('section', { class: 'stack' }, h('h3', { class: 'set-title' }, title), h('div', { class: 'card set-list' }, rows.filter(Boolean)));
      return [
        h('a', { class: 'card profile-head set-head', href: '/profile?tab=account', onclick: nav }, pic(u.id, initials, 'avatar big'),
          h('div', { class: 'grow' }, h('h2', {}, u.name || u.email || 'You', u.isAdmin ? h('span', { class: 'badge both', style: 'margin-left:.5rem' }, 'Admin') : null), h('p', { class: 'muted small' }, u.email || '')), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›')),
        group('General', [row('/profile?tab=account', 'profile', 'Account', 'Name, picture, password, sign-in'), row('/profile?tab=appearance', 'grid', 'Appearance', 'Light or dark, color theme, app icon'),
          row('/profile?tab=preferences', 'list', 'Preferences', 'Units, week start, email notifications'), row('/profile?tab=goals', 'trophy', 'Goals and shoes'), row('/more', 'more', 'Customize your tab bar', 'Choose which pages sit on the bar')]),
        group('Data', [row('/profile?tab=connections', 'sync', 'Connections', 'Add or remove services'), row('/records', 'gift', 'Records', 'Your personal bests'), row('/profile?tab=data', 'chart', 'Data and export', 'Export, import, delete'), row('/journal', 'heart', 'Journal and scores', 'Habits that adjust your scores'), u.isAdmin ? row('/admin', 'shield', 'Admin', 'Users, jobs and settings') : null]),
        group('Resources', [row('/whats-new', 'gift', 'What’s new', 'Recent changes'), row('/guides', 'list', 'Guides', 'Getting started and setting up each service'), row('/about', 'list', 'Privacy and about this server', 'Who runs it, what friends see, how to export or delete, report a problem'), reviewRow(row)]),
        signOut,
      ];
    },
    appearance: () => [
      h('div', { class: 'card stack' }, h('h2', {}, 'Appearance'),
        h('div', { role: 'radiogroup', 'aria-label': 'Appearance' }, THEMES.map(([v, l]) => h('label', { class: 'radio' },
          h('input', { type: 'radio', name: 'theme', value: v, checked: savedTheme() === v, onchange: () => applyTheme(v) }), l))),
        h('p', { class: 'muted small' }, 'Light or dark applies to this device.'),
        h('h3', {}, 'Color theme'),
        h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Color theme' }, ACCENT_LIST.map(([v, l, c]) => {
          const on = (state.me.settings.accent || '') === v;
          return h('button', { type: 'button', class: `swatch${on ? ' on' : ''}`, role: 'radio', 'aria-checked': String(on), 'aria-label': l, onclick: async () => {
            try { await api('/api/settings', { method: 'PUT', body: { accent: v } }); state.me.settings.accent = v; applyAccent(v); viewProfile(); } catch (x) { showError(msg, x); }
          } }, h('span', { class: 'dot', style: `background:${c}${v === 'black' ? ';border-color:#8a8f8c' : ''}` }), h('span', {}, l));
        })),
        h('p', { class: 'muted small' }, 'The color theme follows you to every device. Good, fair and low score colors stay the same so they always mean the same thing.')),
      h('div', { class: 'card stack' }, h('h2', {}, 'App icon'),
        h('div', { class: 'icon-picks' }, APP_ICONS.map((i) => h('label', { class: 'icon-pick' },
          h('input', { type: 'radio', name: 'app-icon', value: i.id, checked: currentIcon() === i.id, onchange: () => { chooseIcon(i.id); flash(msg, 'Icon changed.'); } }),
          h('img', { src: `/icons/${i.id}.svg`, alt: '' }), h('span', {}, i.name)))),
        h('p', { class: 'muted small' }, 'Applies to this device. To change the icon on your home screen, remove the app and add it again.')),
    ],
    goals: () => [goalSettings(activityContext()), shoesCard(activityContext())],
    connections: () => {
      const ap = src.log.find((l) => l.source === 'apple');
      const applePresent = src.activityRecords.apple || src.dailyRecords.apple;
      const gStatus = g.status === 'auth_error' ? h('span', { class: 'badge err' }, 'Key rejected') : g.status === 'error' ? h('span', { class: 'badge err' }, 'Failed') : null;
      const items = [
        { k: 'garmin', group: 'Wearables and apps', icon: '⌚', name: 'Garmin Connect', sub: g.connected ? `Synced ${fmtWhen(g.last_sync_at)}` : 'Not connected', connected: !!g.connected, badge: gStatus, render: renderGarmin },
        ...(src.providers || []).map((x) => ({ k: x.key, group: 'Wearables and apps', icon: SERVICE_ICONS[x.key] || '🔗', name: x.label,
          sub: x.connected ? (x.running ? 'Syncing now…' : `Synced ${fmtWhen(x.last_sync_at)}`) : x.configured ? 'Not connected' : (!x.shared ? 'Add your own app to connect' : u.isAdmin ? 'Add the app to enable' : 'Not set up by the admin'), connected: x.connected,
          badge: x.status === 'auth_error' ? h('span', { class: 'badge err' }, 'Sign in again') : x.status === 'error' ? h('span', { class: 'badge err' }, 'Failed') : null,
          build: () => (providerCard({ h, api, fill, showError, flash, nav, toast, fmtWhen, isAdmin: u.isAdmin, info: x, reload: viewProfile, copy: async (text, note) => { try { await navigator.clipboard.writeText(text); toast(note); } catch { toast('Copy failed. Select it by hand.'); } } })) })),
        ...Object.entries(GUIDES).map(([k, g]) => ({ k, group: 'Other watches and apps', icon: g.icon, name: g.name, sub: g.sub, action: 'How to', build: () => guideCard({ h, nav, guide: g }) })),
        { k: 'shortcuts', group: 'Wearables and apps', icon: '⚡', name: 'Apple Health Shortcuts', sub: ap ? `Last data received ${fmtWhen(ap.at)}` : 'Not set up', connected: !!ap, render: (c) => renderShortcut(c) },
        { k: 'hae', group: 'Wearables and apps', icon: '📲', name: 'Health Auto Export', sub: 'An app that sends Health data in the background', build: () => haeCard() },
        { k: 'apple', group: 'Import', icon: '❤️', name: 'Apple Health history', sub: applePresent ? `${count(src.activityRecords.apple || 0, 'workout')}, ${count(src.dailyRecords.apple?.n || 0, 'daily value')}` : 'Bring in your past data, once', connected: !!applePresent, render: renderApple },
        { k: 'files', group: 'Import', icon: '📁', name: 'Activity files', sub: 'GPX, TCX, FIT or a Strava ZIP', render: renderFiles },
        { k: 'tokens', group: 'Access', icon: '🔑', name: 'API tokens', sub: 'Tokens that let Shortcuts and apps send data', render: (c) => renderApiKeys(c) },
      ];
      const pick = items.find((x) => x.k === new URLSearchParams(location.search).get('c'));
      if (pick) {
        let card = pick.build ? pick.build() : null;
        if (!card) { card = h('div', { class: 'card stack' }); pick.render(card, src); }
        return [h('a', { class: 'back', href: '/profile?tab=connections', onclick: nav }, '‹ Connections'), card];
      }
      const groups = [...new Set(items.map((x) => x.group))];
      return [
        h('p', { class: 'muted small' }, 'Where your data comes from. Last synced times and resync buttons are on the ', h('a', { href: '/sync', onclick: nav }, 'Sync'), ' page.'),
        groups.map((gr) => h('div', { class: 'stack tight' }, h('h2', { class: 'conn-group' }, gr),
          h('div', { class: 'card conn-list' }, items.filter((x) => x.group === gr).map((x) => h('div', { class: 'conn-row' },
            h('span', { class: 'conn-tile', 'aria-hidden': 'true' }, x.icon),
            h('div', { class: 'conn-text' }, h('div', { class: 'conn-name' }, x.name, ' ', x.badge || null), h('div', { class: 'muted small' }, x.sub)),
            h('a', { class: 'btn small', href: `/profile?tab=connections&c=${x.k}`, onclick: nav }, x.action || (x.connected === false ? 'Connect' : 'Manage'))))))),
        phoneCard(activityContext()),
      ];
    },
    data: () => [
      h('div', { class: 'card stack' }, h('h2', {}, 'Your data'),
        h('p', { class: 'small' }, 'Download everything stored about you as a JSON file.'),
        h('a', { class: 'btn', href: '/api/export', download: 'voyageur-export.json' }, 'Export my data'),
      h('details', {}, h('summary', { class: 'small muted' }, 'Import a Voyageur export'),
        h('p', { class: 'small' }, 'Choose a file made by Export my data, from this server or another. Workouts and readings you already have are matched, not added twice. Your own notes and corrections come back only on workouts that have none yet. Strength sessions and photos are not part of an import.'),
        h('div', { class: 'row' }, importFile, h('button', { onclick: async () => {
          if (!importFile.files.length) return showError(msg, new Error('Choose an export file first.'));
          try {
            const body = JSON.parse(await importFile.files[0].text());
            const r = await api('/api/import', { method: 'POST', body });
            flash(msg, `Imported ${count(r.counts.workouts, 'new workout')} (${count(r.counts.recordings, 'recording')}), ${count(r.counts.tracks, 'route')} and ${count(r.counts.daily, 'daily value')}.`);
          } catch (e) { showError(msg, e instanceof SyntaxError ? new Error('That file is not valid JSON.') : e); }
        } }, 'Import')))),
      sessionsCard,
    h('div', { class: 'card stack' }, h('h2', {}, 'Recent account activity'),
      p.activity.length ? h('table', { class: 'list' }, h('tbody', {}, p.activity.map((a) => h('tr', {},
        h('td', {}, h('div', {}, actionLabel(a.action), a.byAdmin ? h('span', { class: 'muted small' }, ` · by admin ${a.byAdmin}`) : null),
          a.detail ? h('div', { class: 'muted small' }, a.detail) : null),
        h('td', { class: 'r muted small' }, fmtWhen(a.at), a.ip ? h('div', {}, a.ip) : null))))) : h('p', { class: 'muted' }, 'Nothing yet.')),
      h('div', { class: 'card stack' }, h('h2', {}, 'Delete account'),
        h('details', {}, h('summary', { class: 'small muted' }, 'Delete my account'),
          h('div', { class: 'stack', style: 'margin-top:.75rem' },
            h('p', { class: 'small' }, 'Removes your account, all synced data, your Garmin key, your tokens and your sessions from this server. It cannot be undone. Your Authentik account is not affected.'),
            confirmBox,
            h('button', { class: 'danger', onclick: async () => {
              if (confirmBox.value !== 'DELETE') { showError(msg, new Error('Type DELETE in the box to confirm.')); return; }
              try { await api('/api/account', { method: 'DELETE', body: { confirm: 'DELETE' } }); location.href = '/'; } catch (e) { showError(msg, e); }
            } }, 'Delete account and data')))),
    ],
  };
  fill(wrap, ...sections[tab]());
}

function flash(where, text) {
  where.replaceChildren(h('div', { class: 'notice' }, text));
  setTimeout(() => { if (where.firstChild?.textContent === text) where.replaceChildren(); }, 3000);
}

// ---------- Admin ----------
const fmtDay = (t) => new Date(t * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const fmtAgo = (t) => { const s = Date.now() / 1000 - t; return s < 3600 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${count(Math.round(s / 86400), 'day')} ago`; };
const fmtBytes = (b) => (b == null ? '—' : b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fmtUptime = (s) => (s > 86400 ? `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h` : s > 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}m`);

async function viewAdmin() {
  if (!state.me.user.isAdmin) { shell(h('div', { class: 'card empty' }, h('h2', {}, 'Admins only'), h('p', { class: 'muted' }, 'Ask an admin if you need access.'))); return; }
  const tab = new URLSearchParams(location.search).get('tab') || 'overview';
  const tabs = [['overview', 'Overview'], ['people', 'People'], ['email', 'Email'], ['jobs', 'Jobs & backups'], ['audit', 'Audit log']];
  const msg = h('div');
  const body = h('div', { class: 'stack page-stack' }, skeleton(h, 'page'));
  shell(h('div', {},
    h('h1', {}, 'Admin'),
    h('nav', { class: 'subtabs' }, tabs.map(([k, label]) => h('a', { href: `/admin?tab=${k}`, 'aria-current': k === tab ? 'page' : null, onclick: nav }, label))),
    msg, body));
  try {
    if (tab === 'people') await adminPeople(body, msg);
    else if (tab === 'email') await adminEmail(body, msg, { h, api, fill, showError, flash, myEmail: state.me.user.email });
    else if (tab === 'jobs') await adminJobs(body, msg);
    else if (tab === 'audit') await adminAudit(body);
    else await adminOverview(body);
  } catch (e) { showError(body, e); }
}

function updateCard() {
  const out = h('div', { role: 'status' });
  const button = h('button', { onclick: async () => {
    button.disabled = true;
    try {
      const r = await api('/api/admin/update-check', { method: 'POST' });
      fill(out, r.error ? h('div', { class: 'notice err' }, r.error)
        : r.newer ? h('div', { class: 'notice' }, `Version ${r.latest} is available. On the server, run: `, h('code', {}, 'vy update'))
          : h('div', { class: 'notice' }, `You are on the latest release (${r.current}).`));
    } catch (e) { showError(out, e); }
    button.disabled = false;
  } }, 'Check for updates');
  return h('div', { class: 'card stack update-card' }, h('h2', {}, 'Updates'), h('p', { class: 'muted small' }, 'Asks GitHub for the newest release, only when you press the button.'), h('div', {}, button), out);
}

async function adminOverview(body) {
  const o = await api('/api/admin/overview');
  const c = o.counts;
  const tile = (label, value, sub) => h('div', { class: 'card tile' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), sub ? h('div', { class: 'delta' }, sub) : null);
  const backupAge = o.lastBackupAt ? (Date.now() / 1000 - o.lastBackupAt) / 3600 : null;
  const gs = Object.fromEntries(o.garmin.map((x) => [x.status, x.n]));
  const kv = (k, v) => h('tr', {}, h('td', { class: 'muted' }, k), h('td', {}, v));
  fill(body, updateCard(),
    h('div', { class: 'grid tiles' },
      tile('Version', o.version, `Node ${o.node} · up ${fmtUptime(o.uptime_s)}`),
      tile('People', c.users, c.disabled ? `${c.disabled} disabled` : `${c.sessions} active sessions`),
      tile('Activities', c.activities.toLocaleString(), `${c.merged.toLocaleString()} merged from both sources`),
      tile('Daily values', c.daily_values.toLocaleString(), `${c.source_records.toLocaleString()} source records`),
      tile('Database', fmtBytes(o.dbBytes), o.disk ? `${fmtBytes(o.disk.free)} disk free` : null),
      tile('Last backup', o.lastBackupAt ? fmtAgo(o.lastBackupAt) : 'Never', backupAge === null || backupAge > 48 ? '⚠ Make one under Jobs & backups' : `${fmtDay(o.lastBackupAt)} · ${o.backups.length} kept`)),
    h('div', { class: 'grid cols-2' },
      h('div', { class: 'card stack' }, h('h2', {}, 'Garmin'),
        h('p', {}, `${(gs.ok || 0) + (gs.syncing || 0) + (gs.new || 0)} healthy · ${gs.error || 0} with errors · ${gs.auth_error || 0} with a rejected key`),
        h('p', { class: 'muted small' }, o.garminSyncHours ? `Automatic sync every ${o.garminSyncHours} hour${o.garminSyncHours === 1 ? '' : 's'}.` : 'Automatic sync is off (GARMIN_SYNC_HOURS=0).'),
        o.recentErrors.length ? h('table', { class: 'list' }, h('tbody', {}, o.recentErrors.map((e) => h('tr', {},
          h('td', { class: 'small' }, h('div', {}, e.email), h('div', { class: 'muted' }, e.summary)),
          h('td', { class: 'r muted small' }, fmtWhen(e.at)))))) : h('p', { class: 'muted small' }, 'No recent sync errors.')),
      h('div', { class: 'card stack' }, h('h2', {}, 'Configuration'),
        h('table', { class: 'list small' }, h('tbody', {},
          kv('Public URL', o.appUrl),
          kv('Identity provider', o.issuer),
          kv('Allowed groups', o.allowedGroups.join(', ') || 'Anyone Authentik lets in'),
          kv('Admin groups', o.adminGroups.join(', ') || 'None (admins set in Voyageur)'),
          kv('Backups', o.backupHours ? `Every ${o.backupHours} h` : 'Off'),
          kv('Memory', fmtBytes(o.memory_rss)))),
        h('p', { class: 'muted small' }, 'Change settings with ', h('code', {}, 'voyageur config'), ' in the container.'))));
}

async function adminPeople(body, msg) {
  const { me, items, localLogin } = await api('/api/admin/users');
  const suggest = () => {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const raw = [...bytes].map((x) => chars[x % chars.length]).join('');
    return raw.match(/.{4}/g).join('-');
  };
  const addForm = localLogin ? h('details', { class: 'card' },
    h('summary', {}, h('strong', {}, 'Add a person with a password')),
    (() => {
      const em = h('input', { type: 'email', id: 'add-email', autocomplete: 'off', required: true, autocapitalize: 'none' });
      const nm = h('input', { type: 'text', id: 'add-name', autocomplete: 'off', maxlength: 80 });
      const pw = h('input', { type: 'text', id: 'add-pw', autocomplete: 'off', required: true, minlength: 12, value: suggest() });
      const ad = h('input', { type: 'checkbox' });
      return h('form', { class: 'stack', onsubmit: async (e) => {
        e.preventDefault();
        try {
          await api('/api/admin/users', { method: 'POST', body: { email: em.value, name: nm.value, password: pw.value, admin: ad.checked } });
          flash(msg, `Created ${em.value}. Give them the temporary password; they will choose their own at first sign-in.`);
          adminPeople(body, msg);
        } catch (x) { showError(msg, x); }
      } },
      h('label', { class: 'field', for: 'add-email' }, h('span', {}, 'Email'), em),
      h('label', { class: 'field', for: 'add-name' }, h('span', {}, 'Name (optional)'), nm),
      h('label', { class: 'field', for: 'add-pw' }, h('span', {}, 'Temporary password'),
        h('div', { class: 'row' }, pw, h('button', { type: 'button', onclick: () => { pw.value = suggest(); } }, 'New'))),
      h('label', { class: 'radio' }, ad, 'Make this person an admin'),
      h('p', { class: 'muted small' }, 'They are asked to replace the temporary password the first time they sign in. They can link Authentik later from their profile.'),
      h('button', { class: 'primary', type: 'submit' }, 'Create account'));
    })()) : null;
  const resetPw = async (u) => {
    const pw = prompt(`Temporary password for ${u.email} (12+ characters). They will be signed out everywhere and must choose a new one:`, suggest());
    if (!pw) return;
    try { await api(`/api/admin/users/${u.id}`, { method: 'POST', body: { action: 'set_password', password: pw } }); flash(msg, 'Password reset. Give them the temporary password.'); adminPeople(body, msg); } catch (x) { showError(msg, x); }
  };
  const act = async (u, action, question) => {
    if (question && !confirm(question)) return;
    try { await api(`/api/admin/users/${u.id}`, { method: 'POST', body: { action } }); flash(msg, 'Done.'); adminPeople(body, msg); } catch (e) { showError(msg, e); }
  };
  const del = async (u) => {
    const typed = prompt(`This deletes ${u.email || u.name} and ALL their data. Type their email (or DELETE) to confirm:`);
    if (!typed) return;
    try { await api(`/api/admin/users/${u.id}`, { method: 'DELETE', body: { confirm: typed } }); flash(msg, 'Deleted.'); adminPeople(body, msg); } catch (e) { showError(msg, e); }
  };
  fill(body,
    h('p', { class: 'muted small' }, 'People appear here when they sign in with Authentik or when you add them. Disabling someone signs them out and blocks sign-in; their data stays.'),
    addForm,
    h('div', { class: 'card' }, h('table', { class: 'list' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Person'), h('th', { class: 'hide-sm' }, 'Last seen'), h('th', { class: 'r hide-sm' }, 'Activities'), h('th', { class: 'hide-sm' }, 'Garmin'), h('th', { class: 'r' }, ''))),
      h('tbody', {}, items.map((u) => {
        const self = u.id === me;
        const menu = h('select', { 'aria-label': `Actions for ${u.email}`, onchange: (e) => {
          const v = e.target.value;
          e.target.value = '';
          if (v === 'sync') act(u, 'sync');
          if (v === 'signout') act(u, 'signout', `Sign ${u.email} out everywhere?`);
          if (v === 'disable') act(u, 'disable', `Disable ${u.email}? They will be signed out and can't sign in until enabled.`);
          if (v === 'enable') act(u, 'enable');
          if (v === 'make_admin') act(u, 'make_admin', `Make ${u.email} an admin?`);
          if (v === 'remove_admin') act(u, 'remove_admin', `Remove admin rights from ${u.email}?`);
          if (v === 'reset_password') resetPw(u);
          if (v === 'delete') del(u);
        } },
        h('option', { value: '' }, 'Actions…'),
        u.garmin_status ? h('option', { value: 'sync' }, 'Sync Garmin now') : null,
        self || !localLogin ? null : h('option', { value: 'reset_password' }, u.has_password ? 'Reset password…' : 'Set a password…'),
        self ? null : h('option', { value: 'signout' }, 'Sign out everywhere'),
        self ? null : u.disabled ? h('option', { value: 'enable' }, 'Enable') : h('option', { value: 'disable' }, 'Disable'),
        u.is_admin || u.admin_local ? (self || u.is_admin ? null : h('option', { value: 'remove_admin' }, 'Remove admin')) : h('option', { value: 'make_admin' }, 'Make admin'),
        self ? null : h('option', { value: 'delete' }, 'Delete account…'));
        return h('tr', {},
          h('td', {},
            h('div', {}, u.name || '—', self ? h('span', { class: 'muted small' }, ' (you)') : null),
            h('div', { class: 'muted small' }, u.email || ''),
            h('div', { class: 'row', style: 'gap:.3rem;margin-top:.2rem' },
              u.is_admin ? h('span', { class: 'badge both', title: 'Through an Authentik group' }, 'Admin (group)') : u.admin_local ? h('span', { class: 'badge both' }, 'Admin') : null,
              u.has_password ? h('span', { class: 'badge', title: u.must_change_password ? 'Temporary password: they must choose a new one' : 'Can sign in with a password' }, u.must_change_password ? 'Password (temporary)' : 'Password') : null,
              u.linked ? h('span', { class: 'badge', title: 'Linked to Authentik' }, 'Authentik') : null,
              u.disabled ? h('span', { class: 'badge err' }, 'Disabled') : null,
              u.running ? h('span', { class: 'badge garmin' }, 'Syncing') : null)),
          h('td', { class: 'small hide-sm' }, fmtWhen(u.last_seen_at || u.last_login_at), h('div', { class: 'muted' }, `${u.sessions} session${u.sessions === 1 ? '' : 's'}`)),
          h('td', { class: 'r hide-sm' }, u.activities.toLocaleString()),
          h('td', { class: 'small hide-sm' }, u.garmin_status ? h('span', { class: `badge ${u.garmin_status === 'ok' ? 'ok' : u.garmin_status.includes('error') ? 'err' : 'garmin'}` }, u.garmin_status) : h('span', { class: 'muted' }, '—'),
            u.apple_last_import ? h('div', { class: 'muted' }, `Apple ${fmtWhen(u.apple_last_import).split(',')[0]}`) : null),
          h('td', { class: 'r' }, menu));
      })))));
}

async function adminJobs(body, msg) {
  const o = await api('/api/admin/overview');
  const job = (key, title, text, question) => h('div', { class: 'job' },
    h('div', {}, h('strong', {}, title), h('div', { class: 'muted small' }, text)),
    h('button', { onclick: async (e) => {
      if (question && !confirm(question)) return;
      e.target.disabled = true;
      try { const r = await api('/api/admin/jobs', { method: 'POST', body: { job: key } }); flash(msg, r.message); adminJobs(body, msg); } catch (err) { showError(msg, err); }
      e.target.disabled = false;
    } }, 'Run'));
  const cmd = (c, what) => h('tr', {}, h('td', {}, h('code', {}, `voyageur ${c}`)), h('td', { class: 'muted small' }, what));
  fill(body,
    h('div', { class: 'grid cols-2' },
      h('div', { class: 'card stack' }, h('h2', {}, 'Jobs'),
        job('sync_all', 'Sync everyone’s Garmin now', 'Runs in the background, one account at a time.'),
        job('backup', 'Back up now', `Also runs automatically every ${o.backupHours || '—'} h; the newest ones are kept.`),
        job('cleanup', 'Clean up expired sessions', 'Removes ended sessions and unfinished sign-ins.'),
        job('recompute', 'Re-apply source priorities', 'Rebuilds every merged activity from its Garmin/Apple records. Safe to run any time.'),
        job('integrity', 'Check the database', 'SQLite integrity check.'),
        job('vacuum', 'Compact the database', 'Reclaims space after deletions. Briefly blocks writes.', 'Compact the database now?')),
      h('div', { class: 'card stack' }, h('h2', {}, 'Backups'),
        o.backups.length ? h('table', { class: 'list small' }, h('tbody', {}, o.backups.map((b) => h('tr', {},
          h('td', { class: 'nowrap' }, h('code', {}, b.file)), h('td', { class: 'r nowrap' }, fmtBytes(b.size)), h('td', { class: 'r muted nowrap' }, fmtAgo(b.at)),
          h('td', { class: 'r' }, h('button', { type: 'button', onclick: async (e) => { try { await navigator.clipboard.writeText(`voyageur restore ${b.file}`); toast('Restore command copied'); } catch { toast('Copying was blocked', { error: true }); } } }, 'Copy restore command')))))) : h('p', { class: 'muted' }, 'No backups yet.'),
        h('p', { class: 'muted small' }, 'Stored inside the container in /var/lib/voyageur/backups. To restore, run ', h('code', {}, 'voyageur restore FILE'), ' in the container. Also add the container to a Proxmox backup job.'))),
    offsiteCard(),
    h('div', { class: 'card stack' }, h('h2', {}, 'Command line'),
      h('p', { class: 'small' }, 'Inside the container (', h('code', {}, 'pct enter <CTID>'), '), or from the Proxmox host with ', h('code', {}, 'pct exec <CTID> -- /usr/local/bin/voyageur …'), ':'),
      h('table', { class: 'list' }, h('tbody', {},
        cmd('status', 'Is it running? Users, Garmin syncs, last backup'),
        cmd('logs -f', 'Follow the log'),
        cmd('check', 'Settings, database, encryption key and backups'),
        cmd('users', 'Everyone with role and status'),
        cmd('make-admin EMAIL', 'Give admin rights (also: remove-admin)'),
        cmd('disable EMAIL', 'Block sign-in, keep data (also: enable)'),
        cmd('signout EMAIL|--all', 'End sessions'),
        cmd('sync [EMAIL|--all]', 'Garmin sync now'),
        cmd('backup · backups · restore FILE', 'Backups'),
        cmd('audit [N]', 'Last N audit entries'),
        cmd('show-key', 'Print SECRET_KEY to store offline'),
        cmd('config', 'Edit settings, then restart'),
        cmd('restart', 'Restart the app')))));
}

function offsiteCard() {
  const box = h('div', { class: 'card stack' }, h('h2', {}, 'Off-server backups'), skeleton(h, 'lines'));
  const msg = h('div', { role: 'status' });
  const show = (s) => {
    const input = (label, props) => { const el = h('input', props); return [el, h('label', { class: 'field' }, h('span', {}, label), el)]; };
    const [url, urlF] = input('WebDAV folder address', { type: 'url', required: true, value: s.url || '', placeholder: 'https://cloud.example.com/remote.php/dav/files/me/voyageur/' });
    const [user, userF] = input('User name', { type: 'text', value: s.username || '', autocomplete: 'off' });
    const [pw, pwF] = input(s.hasPassword ? 'Password (leave empty to keep)' : 'Password', { type: 'password', autocomplete: 'new-password' });
    const [keep, keepF] = input('Copies to keep', { type: 'number', min: 1, max: 90, value: s.keep || 7 });
    const act = (fn) => async () => { try { await fn(); } catch (e) { showError(msg, e); } };
    const save = act(async () => { const next = await api('/api/admin/offsite', { method: 'PUT', body: { url: url.value, username: user.value, password: pw.value, keep: Number(keep.value) } }); show(next); flash(msg, 'Saved.'); });
    const st = s.status;
    fill(box, h('h2', {}, 'Off-server backups', st?.error ? h('span', { class: 'badge' }, 'Last copy failed') : st?.at ? h('span', { class: 'badge ok' }, 'Working') : null),
      h('p', { class: 'small muted' }, 'Each new backup is also copied to a folder on a NAS or cloud drive that supports WebDAV. The copies hold everyone’s data and are not encrypted separately, so use storage you trust. Restoring also needs your SECRET_KEY, which is not copied.'),
      st ? h('p', { class: 'small' }, st.error ? `${fmtAgo(st.failedAt)}: ${st.error}` : `${st.file} copied ${fmtAgo(st.at)}.`) : null,
      h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); save(); } }, urlF, h('div', { class: 'form-grid' }, userF, pwF, keepF),
        h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Save'),
          s.configured ? h('button', { type: 'button', onclick: act(async () => { const r = await api('/api/admin/offsite/send', { method: 'POST', body: {} }); show(await api('/api/admin/offsite')); flash(msg, r.message); }) }, 'Send latest now') : null,
          s.configured ? h('button', { type: 'button', class: 'danger', onclick: act(async () => { if (confirm('Stop copying backups? Copies already sent stay where they are.')) show(await api('/api/admin/offsite', { method: 'DELETE' })); }) }, 'Remove') : null)),
      msg);
  };
  api('/api/admin/offsite').then(show, (e) => showError(box, e));
  return box;
}

async function adminAudit(body) {
  const params = new URLSearchParams(location.search);
  const page = Number(params.get('page')) || 1;
  const user = params.get('user') || '';
  const action = params.get('action') || '';
  const [r, people] = await Promise.all([
    api(`/api/admin/audit?page=${page}&user=${encodeURIComponent(user)}&action=${encodeURIComponent(action)}`),
    api('/api/admin/users'),
  ]);
  const who = h('select', { 'aria-label': 'Person' }, h('option', { value: '' }, 'Everyone'), people.items.map((u) => h('option', { value: u.id, selected: String(u.id) === user }, u.email || u.name)));
  const kind = h('select', { 'aria-label': 'Action' }, [['', 'All actions'], ['login', 'Sign-ins'], ['admin', 'Admin actions'], ['garmin', 'Garmin'], ['apple', 'Apple Health'], ['token', 'Tokens'], ['friend', 'Friends'], ['invite', 'Invitations'], ['session', 'Sessions'], ['settings', 'Settings'], ['account', 'Account deletions']]
    .map(([v, l]) => h('option', { value: v, selected: v === action }, l)));
  const link = (pg) => `/admin?tab=audit&page=${pg}&user=${who.value}&action=${kind.value}`;
  const apply = () => go(link(1));
  who.onchange = apply;
  kind.onchange = apply;
  fill(body,
    h('div', { class: 'row' }, who, kind),
    h('div', { class: 'card' }, r.items.length ? h('table', { class: 'list small' },
      h('thead', {}, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'Action'), h('th', {}, 'Person'), h('th', { class: 'hide-sm' }, 'Detail'), h('th', { class: 'hide-sm' }, 'IP'))),
      h('tbody', {}, r.items.map((a) => h('tr', { class: /failed|denied|blocked|deleted/.test(a.action) ? 'warn-row' : null },
        h('td', { class: 'nowrap' }, fmtWhen(a.at)),
        h('td', {}, h('code', {}, a.action)),
        h('td', {}, a.user_email || a.user_name || '—', a.actor_id && a.actor_id !== a.user_id && a.actor_name ? h('div', { class: 'muted' }, `by ${a.actor_name}`) : null),
        h('td', { class: 'hide-sm' }, a.detail || ''),
        h('td', { class: 'hide-sm muted' }, a.ip || ''))))) : h('p', { class: 'muted' }, 'No entries.')),
    h('div', { class: 'row' },
      page > 1 ? h('a', { class: 'btn', href: link(page - 1), onclick: nav }, '← Newer') : null,
      r.more ? h('a', { class: 'btn', href: link(page + 1), onclick: nav }, 'Older →') : null));
}

// This year's review opens from December 15; a past year with workouts can be replayed any time.
function reviewRow(row) {
  const last = new Date().getFullYear() - 1;
  if (reviewOn()) return row('/wrapped', 'gift', 'Year in review');
  return (state.me.years || []).includes(last) ? row(`/wrapped?year=${last}`, 'gift', `Your ${last} in review`) : null;
}

async function viewWrapped() {
  const year = Number(new URLSearchParams(location.search).get('year')) || new Date().getFullYear();
  state.year = year;
  state.route = '/';
  viewDashboard();
  try {
    const [w, mod] = await Promise.all([api(`/api/wrapped?year=${year}&today=${localDate()}`), import('./wrapped.js')]);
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

async function viewLogin() {
  let methods = { local: false, oidc: true };
  try { methods = await (await fetch('/api/auth/methods', { cache: 'no-store' })).json(); } catch { /* offer Authentik */ }
  const err = h('div', { role: 'alert' });
  const email = h('input', { type: 'email', id: 'login-email', autocomplete: 'username', required: true, autocapitalize: 'none', spellcheck: 'false' });
  const pw = h('input', { type: 'password', id: 'login-password', autocomplete: 'current-password', required: true });
  const submit = h('button', { class: 'primary', type: 'submit' }, 'Sign in');
  const code = h('input', { type: 'text', id: 'login-code', inputmode: 'text', autocomplete: 'one-time-code', autocapitalize: 'characters', spellcheck: 'false' });
  const codeField = h('label', { class: 'field', for: 'login-code', hidden: true }, h('span', {}, 'Code from your authenticator app, or a recovery code'), code);
  const form = methods.local ? h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault();
    submit.disabled = true;
    err.replaceChildren();
    try {
      const res = await fetch('/auth/local', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email: email.value, password: pw.value, code: code.value || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.mfa) {
        const first = codeField.hidden;
        codeField.hidden = false;
        code.value = '';
        code.focus();
        if (first) return;
      }
      if (!res.ok) throw new Error(data.error || `Sign-in failed (${res.status})`);
      location.assign('/');
    } catch (x) {
      showError(err, x);
      if (codeField.hidden) { pw.value = ''; pw.focus(); }
    } finally { submit.disabled = false; }
  } },
  h('label', { class: 'field', for: 'login-email' }, h('span', {}, 'Email'), email),
  h('label', { class: 'field', for: 'login-password' }, h('span', {}, 'Password'), pw),
  codeField, err, submit,
  h('p', { class: 'small' }, h('a', { href: '/reset', onclick: (e) => { e.preventDefault(); history.pushState({}, '', '/reset'); state.route = '/reset'; viewReset(); } }, 'Forgot your password?'))) : null;
  const sso = methods.oidc ? h('a', { class: methods.local ? 'btn' : 'btn primary', href: '/auth/login' }, 'Sign in with Authentik') : null;
  $app.replaceChildren(h('main', { class: 'login-page' }, loginBackdrop(h),
    h('div', { class: 'login-card' },
      h('img', { src: `/icons/${currentIcon()}.svg`, alt: '', class: 'brand-icon' }),
      h('h1', {}, 'Voyageur'),
      h('p', { class: 'muted' }, 'Your training, on your own server.'),
      form,
      form && sso ? h('div', { class: 'or' }, h('span', {}, 'or')) : null,
      sso,
      !form && !sso ? h('p', { class: 'notice err' }, 'No sign-in method is set up on this server. The admin can fix this with: voyageur check') : null)));
  if (form) email.focus();
}

// Forgot password: ask for a link by email, then (with the link) choose a new password.
function viewReset() {
  const token = location.hash.slice(1);
  const msg = h('div', { role: 'alert' });
  const done = (text) => $app.replaceChildren(h('main', { class: 'login-page' }, loginBackdrop(h), h('div', { class: 'login-card' }, h('img', { src: `/icons/${currentIcon()}.svg`, alt: '', class: 'brand-icon' }), h('h1', {}, 'Voyageur'), text, h('a', { class: 'btn primary', href: '/', onclick: (e) => { e.preventDefault(); history.replaceState({}, '', '/'); state.route = '/'; viewLogin(); } }, 'Back to sign in'))));
  let form;
  if (token) {
    const pw = h('input', { type: 'password', id: 'reset-pw', autocomplete: 'new-password', required: true, minlength: 12 });
    const go2 = h('button', { class: 'primary', type: 'submit' }, 'Set new password');
    form = h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault(); go2.disabled = true;
      try {
        await fetch('/api/auth/reset', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password: pw.value }) })
          .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`); });
        history.replaceState({}, '', '/reset');
        done(h('p', {}, 'Your password is changed and any other devices were signed out. Sign in with the new one.'));
      } catch (x) { showError(msg, x); go2.disabled = false; }
    } }, h('p', { class: 'muted' }, 'Choose a new password.'), h('label', { class: 'field', for: 'reset-pw' }, h('span', {}, 'New password (12 or more characters)'), pw), msg, go2);
  } else {
    const email = h('input', { type: 'email', id: 'reset-email', autocomplete: 'username', required: true, autocapitalize: 'none', spellcheck: 'false' });
    const send = h('button', { class: 'primary', type: 'submit' }, 'Email me a link');
    form = h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault(); send.disabled = true;
      try {
        const r = await fetch('/api/auth/forgot', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.value }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`);
        done(h('p', {}, d.message));
      } catch (x) { showError(msg, x); send.disabled = false; }
    } }, h('p', { class: 'muted' }, 'Enter the email address on your account and we will email you a link to choose a new password.'), h('label', { class: 'field', for: 'reset-email' }, h('span', {}, 'Email'), email), msg, send,
      h('p', { class: 'small muted' }, 'No email on this server, or you sign in with Authentik? Ask the person who runs it to reset your password.'));
  }
  $app.replaceChildren(h('main', { class: 'login-page' }, loginBackdrop(h), h('div', { class: 'login-card' }, h('img', { src: `/icons/${currentIcon()}.svg`, alt: '', class: 'brand-icon' }), h('h1', {}, 'Reset password'), form,
    h('p', { class: 'small' }, h('a', { href: '/', onclick: (e) => { e.preventDefault(); history.replaceState({}, '', '/'); state.route = '/'; viewLogin(); } }, 'Back to sign in')))));
}

// Shown when an admin gave the account a temporary password.
function viewMustChange() {
  const msg = h('div');
  const cur = h('input', { type: 'password', id: 'mc-cur', autocomplete: 'current-password', required: true });
  const a = h('input', { type: 'password', id: 'mc-new', autocomplete: 'new-password', required: true, minlength: 12 });
  const b = h('input', { type: 'password', id: 'mc-new2', autocomplete: 'new-password', required: true, minlength: 12 });
  $app.replaceChildren(h('main', { class: 'login-page' }, loginBackdrop(h), h('div', { class: 'login-card' },
    h('img', { src: `/icons/${currentIcon()}.svg`, alt: '', class: 'brand-icon' }),
    h('h1', {}, 'Choose a new password'),
    h('p', { class: 'muted' }, 'You signed in with a temporary password. Pick your own to continue (12 or more characters).'),
    h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault();
      if (a.value !== b.value) { showError(msg, new Error('The two new passwords are different.')); return; }
      try { await api('/api/password', { method: 'PUT', body: { current: cur.value, next: a.value } }); location.assign('/'); } catch (x) { showError(msg, x); }
    } },
    h('label', { class: 'field', for: 'mc-cur' }, h('span', {}, 'Temporary password'), cur),
    h('label', { class: 'field', for: 'mc-new' }, h('span', {}, 'New password'), a),
    h('label', { class: 'field', for: 'mc-new2' }, h('span', {}, 'New password again'), b),
    msg,
    h('button', { class: 'primary', type: 'submit' }, 'Save and continue'),
    h('button', { type: 'button', onclick: async () => { try { Object.keys(localStorage).filter((k) => k.startsWith('vy.dash.')).forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ } try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ } location.assign('/'); } }, 'Sign out')))));
}

const isInviteRoute = (r) => r === '/invite' || r.startsWith('/friend/');
const showInvite = () => viewInvite({ h, api, showError, $app, signedIn: !!state.me, signIn: () => { history.pushState({}, '', '/'); state.route = '/'; viewLogin(); } });

function render() {
  if (state.route === '/reset' && !state.me) return viewReset();
  if (!state.me) return isInviteRoute(state.route) ? showInvite() : viewLogin();
  if (state.me.user.mustChangePassword) return viewMustChange();
  if (isInviteRoute(state.route)) return showInvite();
  if (state.route === '/friends/people') return viewFindPeople({ h, api, shell, fill, showError, nav, flash });
  if (state.route === '/more') return viewMore(activityContext());
  if (state.route === '/friends') return viewFriends({ h, api, shell, fill, showError, fmtDist, fmtDuration, nav });
  if (state.route === '/wrapped') return viewWrapped();
  if (state.route === '/activities') return viewActivities();
  if (state.route === '/plan') return viewPlan(activityContext());
  if (state.route === '/challenges') return viewChallenges(activityContext());
  if (state.route === '/journey') return viewJourney(activityContext());
  if (state.route === '/about') return viewAbout(activityContext());
  if (state.route === '/whats-new') return viewWhatsNew();
  if (state.route === '/guides') return viewGuides();
  if (state.route === '/progress') return viewProgress(activityContext());
  if (state.route === '/records') return viewRecords(activityContext());
  if (state.route === '/month') { history.replaceState({}, '', '/trends?period=month'); state.route = '/trends'; return render(); }
  if (state.route === '/trends') return viewDashboard(true);
  if (state.route === '/history') return viewHistory(activityContext());
  // Old addresses: the calendar and the year heat map now fold out under Activities, and route repeats show on
  // each workout, so these open Activities without leaving an entry that Back would bounce off.
  if (state.route === '/calendar' || state.route === '/heatmap') return moveTo('/activities#calendar');
  if (state.route === '/segments') return moveTo('/activities');
  if (state.route === '/journal') return viewJournal(activityContext());
  if (state.route === '/body') return viewBody(activityContext());
  if (state.route === '/nutrition') return viewNutrition(activityContext());
  if (state.route === '/timeline') {
    // The day page now lives on Today: keep old links working.
    const d = new URLSearchParams(location.search).get('date');
    history.replaceState({}, '', d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d < localDate() ? `/?date=${d}` : '/');
    state.route = '/';
    return render();
  }
  if (state.route === '/compare') return viewCompare(activityContext());
  if (state.route === '/strength') return viewStrength(activityContext());
  if (state.route.startsWith('/activities/')) return viewActivity(activityContext(), state.route.split('/')[2]);
  if (state.route === '/sync') return viewSync();
  if (state.route === '/settings' || state.route === '/profile') return viewProfile();
  if (state.route === '/admin') return viewAdmin();
  if (state.route === '/' || state.route === '/index.html' || state.route === '/reset') return viewDashboard();
  return viewNotFound();
}

// The same as go(), but in place of the current history entry: for an old address that now lives elsewhere.
function moveTo(path) {
  history.replaceState({}, '', path);
  state.route = path.split(/[?#]/)[0];
  lastUrl = location.pathname + location.search + location.hash;
  return render();
}

function viewNotFound() {
  shell(h('div', { class: 'stack page-stack narrow' }, h('h1', {}, 'Page not found'),
    h('div', { class: 'card stack' }, h('p', {}, 'There is no page at this address. It may have moved, or the link may be mistyped.'),
      h('div', { class: 'row' }, h('a', { class: 'btn primary', href: '/', onclick: nav }, 'Go to Today')))));
}

// An installed app is resumed rather than reopened, so on return: pick up a new release, and
// refresh figures that have had time to go stale.
let hiddenAt = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  if (!state.me || !hiddenAt || Date.now() - hiddenAt < 60_000) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || document.body.classList.contains('w-open')) return;
  try {
    const me = await api('/api/me');
    if (me.build !== state.me.build) return location.reload();
    state.me = me;
    if (['/', '/trends', '/progress', '/records', '/month', '/history', '/activities', '/calendar', '/friends'].includes(state.route)) render();
  } catch { /* offline: keep what is on screen */ }
});

async function boot() {
  capturePending();
  state.route = location.pathname;
  if (new URLSearchParams(location.search).get('linked') === '1') history.replaceState({}, '', location.pathname);
  try {
    state.me = await api('/api/me');
  } catch {
    state.me = null;
  }
  // Back from signing in with an invitation still waiting: return to it.
  if (state.me && state.route === '/' && pendingInvite()) {
    history.replaceState({}, '', '/invite');
    state.route = '/invite';
  }
  render();
  pullToRefresh();
  // The bell's number stays fresh while the app is open and visible.
  setInterval(() => { if (state.me && document.visibilityState === 'visible') refreshUnread(activityContext(), state); }, 60_000);
  if ('serviceWorker' in navigator) {
    const v = new URL(import.meta.url).pathname.split('/')[2];
    navigator.serviceWorker.register(`/sw.js?v=${v}`).catch(() => {});
  }
}
boot();
