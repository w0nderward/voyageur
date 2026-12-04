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

function routeShape(lines, style = '') {
  const all = lines.flat();
  if (all.length < 2) return null;
  const k = Math.cos((all[0][1] * Math.PI) / 180);
  const xy = all.map((p) => [p[2] * k, -p[1]]);
  const range = (i) => xy.reduce(([lo, hi], p) => [Math.min(lo, p[i]), Math.max(hi, p[i])], [Infinity, -Infinity]);
  const [[x0, x1], [y0, y1]] = [range(0), range(1)];
  const size = Math.max(x1 - x0, y1 - y0) || 1;
  const at = ([x, y]) => [((x - x0) / size) * 300 + 8, ((y - y0) / size) * 300 + 8];
  let n = 0;
  const d = lines.map((line) => line.map((_, i) => { const [x, y] = at(xy[n++]); return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`; }).join('')).join('');
  const el = svg('svg', { viewBox: `0 0 ${((x1 - x0) / size) * 300 + 16} ${((y1 - y0) / size) * 300 + 16}`, class: `route ${style}`, role: 'img', 'aria-label': 'Route' }, svg('path', { d }));
  if (lines.length === 1) for (const [p, cls] of [[xy[0], 'start'], [xy[xy.length - 1], 'finish']]) { const [cx, cy] = at(p); el.append(svg('circle', { cx, cy, r: 5, class: cls })); }
  return el;
}

const remember = (on) => { try { localStorage.setItem('vy-map', on ? '1' : ''); } catch { /* not kept */ } };
const remembered = () => { try { return localStorage.getItem('vy-map') === '1'; } catch { return false; } };

// Routes on their own until the person asks for the street map; the choice is kept on this device.
export function mapCard(h, tracks, title, style = '') {
  const lines = tracks.map((points) => points.filter((p) => p[1] != null && p[2] != null)).filter((l) => l.length > 1);
  if (!lines.length) return null;
  const area = h('div', { class: 'stack' });
  const show = (on) => {
    area.replaceChildren(...[title ? h('h2', {}, title) : null, on ? routeMap(h, lines, style) : routeShape(lines, style),
      h('p', { class: 'muted small' }, on ? 'Map tiles come from OpenStreetMap, which can see the area shown. Friends never see your routes.'
        : 'Showing the map loads tiles from OpenStreetMap, which can see the area shown. Friends never see your routes.'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: on ? 'quiet' : 'primary', onclick: () => { remember(!on); show(!on); } }, on ? 'Hide map' : 'Show map'))].filter(Boolean));
  };
  show(remembered());
  return h('div', { class: 'card' }, area);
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

export function trackCards(c, track) {
  const { h } = c;
  const unit = c.mi() ? 1609.344 : 1000;
  const elevation = profile(track.points, 4, 'Elevation along the route');
  const heart = profile(track.points, 5, 'Heart rate along the route');
  const each = splits(track.points, unit);
  const efforts = Object.entries(track.efforts);
  const card = (title, ...kids) => h('div', { class: 'card stack' }, h('h2', {}, title), kids);
  return h('div', { class: 'stack' },
    mapCard(h, [track.points], 'Route'),
    elevation ? card('Elevation', elevation) : null,
    heart ? card('Heart rate', heart) : null,
    efforts.length ? card('Best efforts', h('table', { class: 'list' }, h('tbody', {}, efforts.map(([k, v]) => h('tr', {}, h('td', {}, LABEL[k]), h('td', { class: 'r' }, clock(v))))))) : null,
    each.length ? card('Splits', h('table', { class: 'list' }, h('tbody', {}, each.map((s, i) => h('tr', {}, h('td', {}, `${c.mi() ? 'Mile' : 'Km'} ${i + 1}`), h('td', { class: 'r' }, clock(s))))))) : null);
}
