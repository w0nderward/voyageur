// A small street map under a route, using OpenStreetMap tiles. The tile server learns which area is
// being viewed, which the page says under each map.
const NS = 'http://www.w3.org/2000/svg';
const TILE = 256;
const AREA_ZOOM = 12; // roughly a town and its surroundings

// Web Mercator position of a place, as a share of the whole world (0 to 1).
export function project(lat, lon) {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}

// The closest zoom level at which the whole route fits, and the middle of it.
export function fit(points, width, height) {
  const xy = points.map((p) => project(p[1], p[2]));
  const range = (i) => xy.reduce(([lo, hi], p) => [Math.min(lo, p[i]), Math.max(hi, p[i])], [1, 0]);
  const [x0, x1] = range(0);
  const [y0, y1] = range(1);
  let z = 17;
  while (z > 2 && ((x1 - x0) * TILE * 2 ** z > width - 40 || (y1 - y0) * TILE * 2 ** z > height - 40)) z -= 1;
  return { xy, z, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

// Which line passes closest to a point on the map (in pixels from its top left), within `reach` pixels, or -1.
export function nearestLine(lines, view, width, height, px, py, reach = 18) {
  const world = TILE * 2 ** view.z;
  const left = view.cx * world - width / 2;
  const top = view.cy * world - height / 2;
  let best = -1;
  let bestD = reach;
  let k = 0;
  lines.forEach((line, i) => {
    let prev = null;
    for (let n = 0; n < line.length; n++) {
      const [x, y] = view.xy[k++];
      const p = [x * world - left, y * world - top];
      const d = prev ? toSegment(px, py, prev, p) : Math.hypot(px - p[0], py - p[1]);
      if (d < bestD) { bestD = d; best = i; }
      prev = p;
    }
  });
  return best;
}
function toSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// `lines` holds one or more routes, each a list of [seconds, latitude, longitude, ...]. With
// `around` ([latitude, longitude]) the map opens on that area instead of fitting every route. With `onPick`,
// a tap (not a drag) on or near a line calls it with that line's index.
export function routeMap(h, lines, style = '', around = null, { still = false, colors = null, onPick = null } = {}) {
  const geo = lines.flat();
  const box = h('div', { class: 'map', role: 'img', 'aria-label': 'Map of the route' });
  const tiles = h('div', {});
  const overlay = document.createElementNS(NS, 'svg');
  overlay.setAttribute('class', `route ${style}`);
  const path = document.createElementNS(NS, 'path');
  const dots = ['start', 'finish'].map((cls) => { const c = document.createElementNS(NS, 'circle'); c.setAttribute('class', cls); c.setAttribute('r', '6'); return c; });
  const single = lines.length === 1;
  // Routes that are being compared each get their own colour.
  const paths = colors && lines.length > 1 ? lines.map((_, i) => { const x = document.createElementNS(NS, 'path'); x.style.stroke = colors[i % colors.length]; return x; }) : [path];
  overlay.append(...paths, ...(single ? dots : []));
  const here = document.createElementNS(NS, 'circle');
  here.setAttribute('class', 'here');
  here.setAttribute('r', '8');
  const shown = new Map();
  let view = null;
  let area = around;
  let located = null;

  function draw() {
    const width = box.clientWidth;
    const height = box.clientHeight;
    if (!width || !height) return;
    if (!view) {
      view = fit(geo, width, height);
      if (area) { [view.cx, view.cy] = project(...area); view.z = AREA_ZOOM; }
    }
    const world = TILE * 2 ** view.z;
    const left = view.cx * world - width / 2;
    const top = view.cy * world - height / 2;
    const wanted = new Set();
    for (let x = Math.floor(left / TILE); x * TILE < left + width; x++) {
      for (let y = Math.floor(top / TILE); y * TILE < top + height; y++) {
        const count = 2 ** view.z;
        if (y < 0 || y >= count) continue;
        const key = `${view.z}/${((x % count) + count) % count}/${y}`;
        wanted.add(key);
        let img = shown.get(key);
        if (!img) {
          // OpenStreetMap requires a referrer; only this server's address is sent, never the page.
          img = h('img', { alt: '', referrerpolicy: 'origin', draggable: 'false' });
          img.src = `https://tile.openstreetmap.org/${key}.png`;
          shown.set(key, img);
          tiles.append(img);
        }
        img.style.transform = `translate(${Math.round(x * TILE - left)}px, ${Math.round(y * TILE - top)}px)`;
      }
    }
    for (const [key, img] of shown) if (!wanted.has(key)) { img.remove(); shown.delete(key); }
    const at = ([x, y]) => [x * world - left, y * world - top];
    overlay.setAttribute('viewBox', `0 0 ${width} ${height}`);
    let k = 0;
    const draw = (line) => line.map((_, i) => `${i ? 'L' : 'M'}${at(view.xy[k++]).map((v) => v.toFixed(1)).join(',')}`).join('');
    if (paths.length > 1) lines.forEach((line, i) => paths[i].setAttribute('d', draw(line)));
    else path.setAttribute('d', lines.map(draw).join(''));
    [view.xy[0], view.xy[view.xy.length - 1]].forEach((p, i) => { const [x, y] = at(p); dots[i].setAttribute('cx', x.toFixed(1)); dots[i].setAttribute('cy', y.toFixed(1)); });
    if (located) {
      const [x, y] = at(project(...located));
      here.setAttribute('cx', x.toFixed(1));
      here.setAttribute('cy', y.toFixed(1));
      if (!here.parentNode) overlay.append(here);
    }
  }

  let moved = false;
  box.showAll = () => { moved = true; area = null; view = null; draw(); };
  // Moves to the person's own position, unless they have already started looking somewhere else.
  box.goTo = (lat, lon, asked) => {
    located = [lat, lon];
    if (asked || !moved) { area = located; view = null; }
    draw();
  };
  const zoom = (by) => { moved = true; if (view) { view.z = Math.max(2, Math.min(18, view.z + by)); draw(); } };
  let drag = null;
  let tap = null;
  box.addEventListener('pointerdown', (e) => { if (still || e.target.closest('button, a')) return; moved = true; drag = [e.clientX, e.clientY]; tap = drag; box.setPointerCapture(e.pointerId); });
  box.addEventListener('pointermove', (e) => {
    if (!drag || !view) return;
    const world = TILE * 2 ** view.z;
    view.cx -= (e.clientX - drag[0]) / world;
    view.cy -= (e.clientY - drag[1]) / world;
    drag = [e.clientX, e.clientY];
    draw();
  });
  for (const end of ['pointerup', 'pointercancel']) box.addEventListener(end, () => { drag = null; });
  if (onPick) {
    box.addEventListener('pointerup', (e) => {
      const at = tap;
      tap = null;
      if (!at || !view || Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 8) return;
      const r = box.getBoundingClientRect();
      const i = nearestLine(lines, view, box.clientWidth, box.clientHeight, e.clientX - r.left, e.clientY - r.top);
      if (i >= 0) onPick(i);
    });
  }
  if (still) box.classList.add('still');
  box.append(...[tiles, overlay,
    still ? null : h('div', { class: 'map-zoom' }, h('button', { type: 'button', 'aria-label': 'Zoom in', onclick: () => zoom(1) }, '+'), h('button', { type: 'button', 'aria-label': 'Zoom out', onclick: () => zoom(-1) }, '−')),
    h('a', { class: 'map-credit', href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener noreferrer' }, '© OpenStreetMap contributors')].filter(Boolean));
  new ResizeObserver(draw).observe(box);
  return box;
}
