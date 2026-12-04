// A small street map under a route, using OpenStreetMap tiles. Nothing is requested until the person
// asks for the map, because the tile server learns which area is being viewed.
const NS = 'http://www.w3.org/2000/svg';
const TILE = 256;
const HEIGHT = 320;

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

// `lines` holds one or more routes, each a list of [seconds, latitude, longitude, ...].
export function routeMap(h, lines, style = '') {
  const geo = lines.flat();
  const box = h('div', { class: 'map', role: 'img', 'aria-label': 'Map of the route' });
  const tiles = h('div', {});
  const overlay = document.createElementNS(NS, 'svg');
  overlay.setAttribute('class', `route ${style}`);
  const path = document.createElementNS(NS, 'path');
  const dots = ['start', 'finish'].map((cls) => { const c = document.createElementNS(NS, 'circle'); c.setAttribute('class', cls); c.setAttribute('r', '6'); return c; });
  const single = lines.length === 1;
  overlay.append(path, ...(single ? dots : []));
  const shown = new Map();
  let view = null;

  function draw() {
    const width = box.clientWidth;
    if (!width) return;
    view ||= fit(geo, width, HEIGHT);
    const world = TILE * 2 ** view.z;
    const left = view.cx * world - width / 2;
    const top = view.cy * world - HEIGHT / 2;
    const wanted = new Set();
    for (let x = Math.floor(left / TILE); x * TILE < left + width; x++) {
      for (let y = Math.floor(top / TILE); y * TILE < top + HEIGHT; y++) {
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
    overlay.setAttribute('viewBox', `0 0 ${width} ${HEIGHT}`);
    let k = 0;
    path.setAttribute('d', lines.map((line) => line.map((_, i) => `${i ? 'L' : 'M'}${at(view.xy[k++]).map((v) => v.toFixed(1)).join(',')}`).join('')).join(''));
    [view.xy[0], view.xy[view.xy.length - 1]].forEach((p, i) => { const [x, y] = at(p); dots[i].setAttribute('cx', x.toFixed(1)); dots[i].setAttribute('cy', y.toFixed(1)); });
  }

  const zoom = (by) => { if (view) { view.z = Math.max(2, Math.min(18, view.z + by)); draw(); } };
  let drag = null;
  box.addEventListener('pointerdown', (e) => { if (e.target.closest('button, a')) return; drag = [e.clientX, e.clientY]; box.setPointerCapture(e.pointerId); });
  box.addEventListener('pointermove', (e) => {
    if (!drag || !view) return;
    const world = TILE * 2 ** view.z;
    view.cx -= (e.clientX - drag[0]) / world;
    view.cy -= (e.clientY - drag[1]) / world;
    drag = [e.clientX, e.clientY];
    draw();
  });
  for (const end of ['pointerup', 'pointercancel']) box.addEventListener(end, () => { drag = null; });
  box.append(tiles, overlay,
    h('div', { class: 'map-zoom' }, h('button', { type: 'button', 'aria-label': 'Zoom in', onclick: () => zoom(1) }, '+'), h('button', { type: 'button', 'aria-label': 'Zoom out', onclick: () => zoom(-1) }, '−')),
    h('a', { class: 'map-credit', href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener noreferrer' }, '© OpenStreetMap contributors'));
  new ResizeObserver(draw).observe(box);
  return box;
}
