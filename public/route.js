// Route, charts and splits for an activity with a recorded track.
import { routeMap } from './map.js';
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

export const mapNote = 'Map tiles come from OpenStreetMap, which can see the area shown. Friends never see your routes.';

export function mapCard(h, tracks, title, style = '') {
  const lines = tracks.map((points) => points.filter((p) => p[1] != null && p[2] != null)).filter((l) => l.length > 1);
  if (!lines.length) return null;
  return h('div', { class: 'card stack' }, title ? h('h2', {}, title) : null, routeMap(h, lines, style), h('p', { class: 'muted small' }, mapNote));
}

function profile(points, column, label) {
  const have = points.filter((p) => p[column] != null);
  if (have.length < 2) return null;
  const vs = have.map((p) => p[column]);
  const [lo, hi] = [Math.min(...vs), Math.max(...vs)];
  const total = have[have.length - 1][3] || 1;
  return line(have.map((p) => [(p[3] / total) * 600, 86 - ((p[column] - lo) / (hi - lo || 1)) * 80]), { width: 600, height: 90, cls: 'spark', label });
}

export function splits(points, unit) {
  const out = [];
  let from = 0;
  let mark = unit;
  for (let i = 1; i < points.length; i++) {
    while (points[i][3] >= mark) {
      const [a, b] = [points[i - 1], points[i]];
      const t = a[0] + ((mark - a[3]) / (b[3] - a[3] || 1)) * (b[0] - a[0]);
      out.push(t - from);
      from = t;
      mark += unit;
    }
  }
  return out;
}

// Indoor recordings have no positions, and their second-by-second distance is only the watch's guess.
const outdoors = (points) => points.filter((p) => p[1] != null && p[2] != null).length * 2 >= points.length;

export function trackCards(c, track, activity) {
  const pool = activity?.sport === 'swim';
  const { h } = c;
  const unit = c.mi() ? 1609.344 : 1000;
  const elevation = profile(track.points, 4, 'Elevation along the route');
  const heart = profile(track.points, 5, 'Heart rate along the route');
  const gps = outdoors(track.points);
  const total = track.points[track.points.length - 1]?.[3] || 0;
  // Calibrating the watch afterwards changes only the total, so indoor splits are scaled to match it.
  const scale = !gps && total && activity?.distance_m ? activity.distance_m / total : 1;
  const each = splits(scale === 1 ? track.points : track.points.map((p) => [p[0], p[1], p[2], p[3] * scale]), unit);
  const efforts = gps ? Object.entries(track.efforts) : [];
  const card = (title, ...kids) => h('div', { class: 'card stack' }, h('h2', {}, title), kids);
  return h('div', { class: 'stack' },
    mapCard(h, [track.points], 'Route'),
    elevation ? card('Elevation', elevation) : null,
    heart ? card('Heart rate', heart) : null,
    efforts.length ? card('Best efforts', h('table', { class: 'list' }, h('tbody', {}, efforts.map(([k, v]) => h('tr', {}, h('td', {}, LABEL[k]), h('td', { class: 'r' }, clock(v))))))) : null,
    each.length ? card('Splits', gps ? null : h('p', { class: 'muted small' }, `No GPS, so these are evened out to match the activity’s total distance${pool ? '.' : ', including any treadmill calibration. Treadmill and other indoor cardio doesn’t count toward records.'}`), h('table', { class: 'list' }, h('tbody', {}, each.map((s, i) => h('tr', {}, h('td', {}, `${c.mi() ? 'Mile' : 'Km'} ${i + 1}`), h('td', { class: 'r' }, clock(s))))))) : null);
}
