// Route, charts and splits for an activity with a recorded track.
import { routeMap } from './map.js';
import { framed, tidy } from './axes.js';
import { splits } from './tracks.js';
export { splits };
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs, ...kids) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); el.append(...kids); return el; };
const pad = (n) => String(n).padStart(2, '0');
const clock = (sec) => { const s = Math.round(sec); const h = Math.floor(s / 3600); return h ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`; };
const LABEL = { '5k': '5K', '10k': '10K', half: 'Half marathon', marathon: 'Marathon' };

function line(coords, { width, height, cls, label, stretch = true }) {
  const d = coords.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const el = svg('svg', { viewBox: `0 0 ${width} ${height}`, class: cls, role: 'img', 'aria-label': label }, svg('path', { d }));
  if (stretch) el.setAttribute('preserveAspectRatio', 'none');
  return el;
}

export const mapNote = 'Map tiles come from OpenStreetMap, which can see the area shown. Friends who see your workouts get the route without the area around where it starts and ends, unless you turn that off on your Profile.';

const ROUTE_COLORS = ['#c2410c', '#2563eb', '#7c3aed', '#0d9488'];

// With `labels` (one per track) the routes are drawn in different colours and named under the map.
export function mapCard(h, tracks, title, style = '', labels = null) {
  const kept = tracks.map((points, i) => ({ line: points.filter((p) => p[1] != null && p[2] != null), label: labels?.[i] })).filter((x) => x.line.length > 1);
  if (!kept.length) return null;
  const lines = kept.map((x) => x.line);
  return h('div', { class: 'card stack' }, title ? h('h2', {}, title) : null, routeMap(h, lines, style, null, labels ? { colors: ROUTE_COLORS } : {}),
    labels ? h('div', { class: 'row route-key' }, kept.map((x, i) => h('span', { class: 'route-swatch' }, h('i', { style: `background:${ROUTE_COLORS[i % ROUTE_COLORS.length]}` }), x.label))) : null,
    h('p', { class: 'muted small' }, mapNote));
}

// A reading along the workout: by distance, or by time when none was recorded. `along` is what the
// distances are multiplied by to match the activity's total.
function profile(c, points, column, { label, y, convert = (v) => v, along = 1 }) {
  const have = points.filter((p) => p[column] != null);
  if (have.length < 2) return null;
  const vs = have.map((p) => p[column]);
  const [lo, hi] = [Math.min(...vs), Math.max(...vs)];
  const by = have[have.length - 1][3] > 0 ? 3 : 0;
  const total = have[have.length - 1][by] || 1;
  const chart = line(have.map((p) => [(p[by] / total) * 600, 86 - ((p[column] - lo) / (hi - lo || 1)) * 80]), { width: 600, height: 90, cls: 'spark', label });
  const mark = (share) => (by === 3 ? tidy(Math.round(((total * share * along) / (c.mi() ? 1609.344 : 1000)) * 10) / 10) : clock(total * share));
  return framed(c.h, chart, { y, x: by === 3 ? `Distance (${c.mi() ? 'mi' : 'km'})` : 'Time', yTicks: [hi, (lo + hi) / 2, lo].map((v) => tidy(Math.round(convert(v)))), xTicks: [mark(0), mark(0.5), mark(1)] });
}

// One bar a split, longest for the fastest. Used on your own workouts and your friends'.
export function splitBars(h, each) {
  const fastest = Math.min(...each);
  return each.map((s, i) => {
    const fill = h('i', { class: s === fastest ? 'fastest' : '' });
    fill.style.width = `${(fastest / s) * 100}%`;
    return h('div', { class: 'split-row' }, h('span', { class: 'muted small' }, String(i + 1)), h('strong', { class: 'num' }, clock(s)), h('div', { class: 'split-bar' }, fill));
  });
}

// Indoor recordings have no positions, and their second-by-second distance is only the watch's guess.
const outdoors = (points) => points.filter((p) => p[1] != null && p[2] != null).length * 2 >= points.length;

export function trackCards(c, track, activity, { map = true } = {}) {
  const pool = activity?.sport === 'swim';
  const { h } = c;
  const unit = c.mi() ? 1609.344 : 1000;
  const gps = outdoors(track.points);
  const total = track.points[track.points.length - 1]?.[3] || 0;
  // Calibrating the watch afterwards changes only the total, so indoor splits are scaled to match it.
  const scale = !gps && total && activity?.distance_m ? activity.distance_m / total : 1;
  const elevation = profile(c, track.points, 4, { label: 'Elevation along the route', y: `Elevation (${c.mi() ? 'ft' : 'm'})`, convert: (v) => (c.mi() ? v * 3.28084 : v), along: scale });
  const heart = profile(c, track.points, 5, { label: 'Heart rate along the route', y: 'Heart rate (bpm)', along: scale });
  const each = splits(scale === 1 ? track.points : track.points.map((p) => [p[0], p[1], p[2], p[3] * scale]), unit);
  const efforts = gps ? Object.entries(track.efforts) : [];
  const card = (title, ...kids) => h('div', { class: 'card stack' }, h('h2', {}, title), kids);
  return h('div', { class: 'stack' },
    map ? mapCard(h, [track.points], 'Route') : null,
    each.length ? card('Splits', h('p', { class: 'muted small' }, `Per ${c.mi() ? 'mile' : 'kilometre'}.${gps ? '' : ` No GPS, so these are evened out to match the activity’s total distance${pool ? '.' : ', including any treadmill calibration.'}`}`), splitBars(h, each)) : null,
    elevation ? card('Elevation', elevation) : null,
    heart ? card('Heart rate', heart) : null,
    efforts.length ? card('Best efforts', h('table', { class: 'list' }, h('tbody', {}, efforts.map(([k, v]) => h('tr', {}, h('td', {}, LABEL[k]), h('td', { class: 'r' }, clock(v))))))) : null);
}
