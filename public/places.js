// Heatmap, segments, comparing two workouts, repeats of a route, weather and a share card.
import { mapCard, mapNote } from './route.js';
import { routeMap } from './map.js';
import { activityTabs } from './activities.js';
import { skeleton } from './skeleton.js';
import { areaTabs } from './areas.js';

const pad = (n) => String(n).padStart(2, '0');
const clock = (sec) => { const s = Math.round(sec); const h = Math.floor(s / 3600); return h ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`; };
const loading = (h) => h('div', { class: 'stack page-stack' }, skeleton(h, 'page'));
const asTrack = (line) => line.map(([lat, lon]) => [0, lat, lon]);
const pace = (c, a) => {
  if (!a.distance_m || !a.duration_s) return '—';
  const s = a.duration_s / (a.distance_m / (c.mi() ? 1609.344 : 1000));
  return `${clock(s)} /${c.mi() ? 'mi' : 'km'}`;
};

export async function viewHeatmap(c) {
  const { h } = c;
  const body = loading(h);
  c.shell(h('div', {}, h('h1', {}, 'Heatmap'), activityTabs(c, '/heatmap'), body));
  let d;
  try { d = await c.api('/api/heatmap'); } catch (e) { return c.showError(body, e); }
  if (!d.tracks.length) return c.fill(body, h('div', { class: 'card empty' }, h('p', { class: 'muted' }, 'Your routes appear here, layered on one map. Garmin sync brings them in; you can also import files in Profile → Connections.')));
  const sports = [...new Set(d.tracks.map((t) => t.sport))];
  const area = h('div');
  const msg = h('p', { class: 'muted small', role: 'status' });
  let map = null;
  let position = null;
  const draw = (sport) => {
    const list = d.tracks.filter((t) => !sport || t.sport === sport);
    const lines = list.map((t) => asTrack(t.points));
    // Until the position is known (or if it is refused), open on where the latest route started.
    map = routeMap(h, lines, 'heat-lines', position || lines[0][0].slice(1, 3));
    map.classList.add('big');
    c.fill(area, h('div', { class: 'card stack' }, h('h2', {}, `${list.length} route${list.length === 1 ? '' : 's'}`), map));
    if (position) map.goTo(...position);
  };
  const locate = (asked) => {
    const failed = () => c.fill(msg, 'Your location isn’t available, so the map shows the area of your latest route. Browsers only share it over https, and only if you allow it.');
    if (!navigator.geolocation) return failed();
    navigator.geolocation.getCurrentPosition((p) => {
      position = [p.coords.latitude, p.coords.longitude];
      c.fill(msg);
      map.goTo(...position, asked);
    }, failed, { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
  };
  const pick = sports.length > 1 ? h('select', { 'aria-label': 'Sport', onchange: (e) => draw(e.target.value) }, h('option', { value: '' }, 'All sports'), sports.map((s) => h('option', { value: s }, c.sports[s] || s))) : null;
  draw('');
  c.fill(body, pick, h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => locate(true) }, 'My location'), h('button', { type: 'button', onclick: () => map.showAll() }, 'All routes')), msg, area,
    h('p', { class: 'muted small' }, `${mapNote} Your location is used on this device to place the map and isn’t saved.`));
  locate(false);
}

export async function viewSegments(c) {
  const { h, nav } = c;
  const body = loading(h);
  c.shell(h('div', {}, h('h1', {}, 'Segments'), activityTabs(c, '/segments'), body));
  let d;
  try { d = await c.api('/api/segments'); } catch (e) { return c.showError(body, e); }
  if (!d.items.length) return c.fill(body, h('div', { class: 'card empty' }, h('p', { class: 'muted' }, 'Open a workout with a route and save a stretch of it as a segment. Every time you cover it is listed here.')));
  c.fill(body, d.items.map((s) => h('div', { class: 'card stack' }, h('h2', {}, s.name),
    h('div', { class: 'muted small' }, `${c.sports[s.sport] || s.sport} · ${c.fmtDist(s.length_m, 2)} · ${s.count} time${s.count === 1 ? '' : 's'}`),
    mapCard(h, [asTrack(s.shape)], null),
    h('table', { class: 'list' }, h('tbody', {}, s.efforts.map((e, i) => h('tr', {}, h('td', {}, `${i + 1}.`), h('td', {}, h('a', { href: `/activities/${e.id}`, onclick: nav }, c.fmtDate(e.local_date))), h('td', { class: 'r' }, clock(e.time_s)))))),
    h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: async () => { if (confirm(`Delete the segment ${s.name}?`)) { try { await c.api(`/api/segments/${s.id}`, { method: 'DELETE' }); viewSegments(c); } catch (e) { c.showError(body, e); } } } }, 'Delete segment')))));
}

export async function viewCompare(c) {
  const { h, nav } = c;
  const body = loading(h);
  c.shell(h('div', {}, h('h1', {}, 'Compare'), areaTabs(c, '/compare'), body));
  const params = new URLSearchParams(location.search);
  if (!params.get('a') || !params.get('b')) {
    return c.fill(body, h('div', { class: 'card stack' }, h('h2', {}, 'Put two workouts side by side'),
      h('p', { class: 'muted' }, 'Open any workout and use Compare near the bottom to pick another. You get both sets of numbers and both routes together.'),
      h('div', { class: 'row' }, h('a', { class: 'btn', href: '/activities', onclick: nav }, 'Choose a workout'))));
  }
  let pair;
  try { pair = await Promise.all(['a', 'b'].map((k) => c.api(`/api/activities/${Number(params.get(k))}`))); } catch (e) { return c.showError(body, e); }
  const [a, b] = pair.map((x) => x.activity);
  const rows = [['Distance', (x) => (x.distance_m ? c.fmtDist(x.distance_m, 2) : '—')], ['Time', (x) => (x.duration_s ? clock(x.duration_s) : '—')], ['Pace', (x) => pace(c, x)],
    ['Climb', (x) => (x.elevation_m != null ? c.fmtElev(x.elevation_m) : '—')], ['Heart rate', (x) => (x.avg_hr ? `${Math.round(x.avg_hr)} bpm` : '—')], ['Effort', (x) => (x.effort ? `${x.effort} / 10` : '—')]];
  const head = (x) => h('th', { class: 'r' }, h('a', { href: `/activities/${x.id}`, onclick: nav }, c.fmtDate(x.local_date)));
  c.fill(body, h('div', { class: 'card' }, h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, ''), head(a), head(b))),
    h('tbody', {}, rows.map(([label, f]) => h('tr', {}, h('td', {}, label), h('td', { class: 'r' }, f(a)), h('td', { class: 'r' }, f(b))))))),
  pair.every((x) => x.track) ? mapCard(h, pair.map((x) => x.track.points), 'Both routes', '', [a, b].map((x) => `${c.fmtDate(x.local_date)}${x.local_time ? ` ${x.local_time}` : ''}`)) : null);
}

// Repeats of the same route, comparing, and saving a segment, shown under an activity.
export function placeCards(c, d) {
  const { h, nav } = c;
  const a = d.activity;
  const box = h('div', { class: 'stack' });
  c.api(`/api/activities/${a.id}/related`).then((r) => {
    const select = h('select', { 'aria-label': 'Workout to compare with' }, r.others.map((o) => h('option', { value: o.id }, `${c.fmtDate(o.local_date)} · ${o.name || c.sports[o.sport] || o.sport}`)));
    const here = r.sameRoute.find((x) => x.current);
    c.fill(box,
      r.sameRoute.length ? h('div', { class: 'card stack' }, h('h2', {}, `This route (${r.sameRoute.length} times)`), h('table', { class: 'list' }, h('tbody', {}, r.sameRoute.slice(0, 12).map((x) => h('tr', {},
        h('td', {}, x.current ? h('strong', {}, `${c.fmtDate(x.local_date)} (this one)`) : h('a', { href: `/compare?a=${a.id}&b=${x.id}`, onclick: nav }, c.fmtDate(x.local_date))),
        h('td', { class: 'r' }, clock(x.duration_s || 0)),
        h('td', { class: 'r muted' }, x.current || !here ? '' : `${x.duration_s > here.duration_s ? '+' : '−'}${clock(Math.abs(x.duration_s - here.duration_s))}`)))))) : null,
      r.others.length ? h('div', { class: 'card stack' }, h('h2', {}, 'Compare'), h('div', { class: 'row' }, select, h('button', { onclick: () => c.go(`/compare?a=${a.id}&b=${select.value}`) }, 'Compare'))) : null,
      d.track?.points.some((p) => p[1] != null) ? segmentForm(c, d) : null);
  }).catch((e) => c.showError(box, e));
  return box;
}

function segmentForm(c, d) {
  const { h } = c;
  const unit = c.mi() ? 1609.344 : 1000;
  const total = d.track.points[d.track.points.length - 1][3] / unit;
  const msg = h('div', { role: 'status' });
  const name = h('input', { type: 'text', maxlength: 80, required: true });
  const from = h('input', { type: 'text', inputmode: 'decimal', required: true, value: '0' });
  const to = h('input', { type: 'text', inputmode: 'decimal', required: true, value: Math.min(1, total).toFixed(2) });
  const field = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
  const u = c.mi() ? 'mile' : 'km';
  return h('div', { class: 'card' }, h('details', {}, h('summary', {}, 'Save a segment'), h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault();
    const m = (v) => Number(v.value.replace(',', '.')) * unit;
    try {
      await c.api('/api/segments', { method: 'POST', body: { activityId: d.activity.id, name: name.value, from_m: m(from), to_m: m(to) } });
      c.fill(msg, h('div', { class: 'notice' }, 'Saved. See it under Activities, Segments.'));
    } catch (x) { c.showError(msg, x); }
  } }, h('div', { class: 'form-grid' }, field('Name', name), field(`Starts at ${u}`, from), field(`Ends at ${u}`, to)), h('p', { class: 'muted small' }, `This route is ${total.toFixed(2)} ${u}s long.`), h('button', { class: 'primary', type: 'submit' }, 'Save segment'), msg)));
}

const SKY = [[0, 'Clear'], [3, 'Cloudy'], [48, 'Fog'], [57, 'Drizzle'], [67, 'Rain'], [77, 'Snow'], [82, 'Showers'], [86, 'Snow showers'], [99, 'Thunderstorm']];

const coolPace = (c, perKm) => { const sec = Math.round(perKm * (c.mi() ? 1.609344 : 1)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} /${c.mi() ? 'mi' : 'km'}`; };

export function weatherCard(c, d) {
  const { h } = c;
  if (!d.track?.points.some((p) => p[1] != null)) return null;
  const box = h('div', { class: 'card stack' });
  const show = (w) => {
    const temp = c.mi() ? `${Math.round(w.temp_c * 1.8 + 32)} °F` : `${Math.round(w.temp_c)} °C`;
    const wind = w.wind_kmh == null ? null : c.mi() ? `wind ${Math.round(w.wind_kmh / 1.609)} mph` : `wind ${Math.round(w.wind_kmh)} km/h`;
    c.fill(box, h('h2', {}, 'Weather'), h('p', {}, [SKY.find(([max]) => w.code <= max)?.[1], temp, w.humidity == null ? null : `${Math.round(w.humidity)}% humidity`, wind, w.rain_mm ? `${w.rain_mm} mm rain` : null].filter(Boolean).join(' · ')),
      d.heat ? h('p', { class: 'small' }, `🌡️ About ${Math.round((d.heat.factor - 1) * 100)}% slower than cool weather. That pace would have been around ${coolPace(c, d.heat.cool_pace_s_per_km)} in cool weather. A rule of thumb, not a measurement.`) : null,
      h('p', { class: 'muted small' }, h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener noreferrer' }, 'Weather data by Open-Meteo.com')));
  };
  if (d.weather) show(d.weather);
  else {
    const msg = h('div');
    c.fill(box, h('h2', {}, 'Weather'), h('p', { class: 'muted small' }, 'Looking it up sends the date and the starting point, rounded to about a kilometre, to Open-Meteo.'),
      h('div', { class: 'row' }, h('button', { onclick: async () => { try { show(await c.api(`/api/activities/${d.activity.id}/weather`, { method: 'POST', body: {} })); } catch (e) { c.showError(msg, e); } } }, 'Get the weather')), msg);
  }
  return box;
}

export function drawShareCard(c, d, withRoute) {
  const a = d.activity;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1080;
  const g = canvas.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 1080, 1080);
  grad.addColorStop(0, '#0f3b33');
  grad.addColorStop(1, '#2f6f5e');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1080, 1080);
  g.fillStyle = '#fff';
  const text = (s, x, y, size, weight = 400) => { g.font = `${weight} ${size}px system-ui, sans-serif`; g.fillText(s, x, y, 920); };
  text(a.name || c.sports[a.sport] || a.sport, 80, 150, 72, 700);
  text(c.fmtDate(a.local_date), 80, 215, 40);
  const stats = [a.distance_m ? ['Distance', c.fmtDist(a.distance_m, 2)] : null, a.duration_s ? ['Time', clock(a.duration_s)] : null, a.distance_m && ['run', 'walk', 'hike'].includes(a.sport) ? ['Pace', pace(c, a)] : null].filter(Boolean);
  stats.forEach(([label, value], i) => { text(label, 80 + i * 320, 850, 34); g.save(); g.font = '700 56px system-ui, sans-serif'; g.fillText(value, 80 + i * 320, 920, 300); g.restore(); });
  text('Voyageur', 80, 1020, 34, 700);
  const geo = withRoute ? (d.track?.points || []).filter((p) => p[1] != null) : [];
  if (geo.length > 1) {
    const k = Math.cos((geo[0][1] * Math.PI) / 180);
    const xs = geo.map((p) => p[2] * k);
    const ys = geo.map((p) => -p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const scale = Math.min(920 / (x1 - x0 || 1), 480 / (y1 - y0 || 1));
    g.strokeStyle = '#ffb26b';
    g.lineWidth = 10;
    g.lineJoin = 'round';
    g.beginPath();
    xs.forEach((x, i) => { const px = 540 + (x - (x0 + x1) / 2) * scale; const py = 520 + (ys[i] - (y0 + y1) / 2) * scale; if (i) g.lineTo(px, py); else g.moveTo(px, py); });
    g.stroke();
  }
  return canvas;
}

export function shareCard(c, d) {
  const { h } = c;
  const route = h('input', { type: 'checkbox' });
  const msg = h('div', { role: 'status' });
  const share = () => drawShareCard(c, d, route.checked).toBlob(async (blob) => {
    const file = new File([blob], `voyageur-${d.activity.local_date}.png`, { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] });
      const link = h('a', { href: URL.createObjectURL(blob), download: file.name }, 'Save the image');
      c.fill(msg, link);
    } catch (e) { if (e.name !== 'AbortError') c.showError(msg, e); }
  }, 'image/png');
  return h('div', { class: 'card stack' }, h('h2', {}, 'Share card'),
    d.track ? h('label', { class: 'radio' }, route, 'Include the route shape (people may recognise where you were)') : null,
    h('div', { class: 'row' }, h('button', { onclick: share }, 'Make image')), msg);
}
