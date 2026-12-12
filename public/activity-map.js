// Map: every route you recorded in a year on one street map. Tap a line, or a workout in the list under the
// map, to open it. Only your own workouts; removed ones are left out by the server.
import { routeMap } from './map.js';
import { mapNote } from './route.js';
import { areaTabs } from './areas.js';
import { skeleton } from './skeleton.js';
import { count } from './format.js';

const SHOWN = 20;

// Where most routes start: the start with the most other starts within `km`, so a trip far from home does not
// pull the map out to the whole world. Lines are lists of [latitude, longitude].
export function busiestStart(lines, km = 20) {
  const starts = lines.filter((l) => l.length).map((l) => l[0]);
  if (!starts.length) return null;
  const near = (a, b) => {
    const dy = (a[0] - b[0]) * 111.32;
    const dx = (a[1] - b[1]) * 111.32 * Math.cos((a[0] * Math.PI) / 180);
    return dx * dx + dy * dy <= km * km;
  };
  let best = starts[0];
  let most = -1;
  for (const a of starts) {
    let n = 0;
    for (const b of starts) if (near(a, b)) n += 1;
    if (n > most) { most = n; best = a; }
  }
  return best;
}

export function viewActivityMap(c) {
  const { h, nav } = c;
  const years = [...new Set([new Date().getFullYear(), ...(c.me().years || []).map(Number)])].sort((a, b) => b - a);
  let year = years.includes(c.year()) ? c.year() : years[0];
  let sport = '';
  let data = null;
  const body = h('div', { class: 'stack' }, skeleton(h, 'page'));
  const yearSel = h('select', { class: 'chip-select', 'aria-label': 'Year', onchange: (e) => { year = Number(e.target.value); sport = ''; load(); } },
    years.map((y) => h('option', { value: y, selected: y === year }, y)));
  const sportBox = h('span');
  c.shell(h('div', {}, h('h1', {}, 'Map'), areaTabs(c, '/map'),
    h('div', { class: 'stack page-stack' }, h('div', { class: 'wk-chips', role: 'group', 'aria-label': 'Filters' }, yearSel, sportBox), body)));

  async function load() {
    body.replaceChildren(skeleton(h, 'page'));
    try { data = await c.api(`/api/activities/map?year=${year}`); } catch (e) { return c.showError(body, e); }
    const sports = [...new Set(data.routes.map((r) => r.sport))];
    sportBox.replaceChildren(sports.length > 1 ? h('select', { class: 'chip-select', 'aria-label': 'Sport', onchange: (e) => { sport = e.target.value; draw(); } },
      h('option', { value: '' }, 'All sports'), sports.map((s) => h('option', { value: s, selected: s === sport }, c.sports[s] || s))) : '');
    draw();
  }

  function draw() {
    const routes = data.routes.filter((r) => !sport || r.sport === sport);
    if (!routes.length) {
      return c.fill(body, h('div', { class: 'card empty stack' }, h('h2', {}, `No routes in ${year}`),
        h('p', { class: 'muted' }, 'Workouts recorded with GPS show here as lines on one map. Garmin sync brings them in, and you can import GPX, TCX or FIT files in Profile → Connections.'),
        h('div', { class: 'row' }, h('a', { class: 'btn', href: '/activities', onclick: nav }, 'See your workouts'))));
    }
    const open = (r) => c.go(`/activities/${r.id}`);
    const lines = routes.map((r) => r.line);
    const map = routeMap(h, lines.map((l) => l.map(([lat, lon]) => [0, lat, lon])), 'heat-lines', lines.length > 1 ? busiestStart(lines) : null, { onPick: (i) => open(routes[i]) });
    map.classList.add('big', 'pick-map');
    map.setAttribute('aria-label', `Map of ${count(routes.length, 'route')} in ${year}. The list under it has each one.`);
    const title = (r) => r.name || c.sports[r.sport] || r.sport;
    const entry = (r) => h('li', {}, h('a', { class: 'wk-row', href: `/activities/${r.id}`, onclick: nav },
      h('span', { class: 'wk-main' }, h('span', { class: 'wk-name' }, title(r)), h('span', { class: 'wk-when' }, c.fmtDate(r.local_date))),
      h('span', { class: 'wk-nums' }, h('span', { class: 'wk-dist' }, r.distance_m ? c.fmtDist(r.distance_m, 1) : '—'), h('span', { class: 'wk-time' }, r.duration_s ? c.fmtDuration(r.duration_s) : ''))));
    const listBox = h('ul', { class: 'plain wk-rows' }, routes.slice(0, SHOWN).map(entry));
    const rest = routes.length - SHOWN;
    const all = rest > 0 ? h('button', { type: 'button', class: 'quiet small', onclick: () => { listBox.replaceChildren(...routes.map(entry)); all.remove(); } }, `Show all ${routes.length}`) : null;
    const capped = data.total > data.routes.length && !sport;
    c.fill(body,
      h('div', { class: 'card stack' },
        h('div', { class: 'row' }, h('h2', { class: 'grow' }, `${count(routes.length, 'route')} in ${year}`), lines.length > 1 ? h('button', { type: 'button', class: 'quiet small', onclick: () => map.showAll() }, 'Show all routes') : null),
        map,
        h('p', { class: 'muted small' }, `Tap a line to open that workout.${capped ? ` Showing your newest ${data.routes.length} of ${data.total}.` : ''}`)),
      h('div', { class: 'stack' }, h('h2', {}, 'Workouts on this map'), listBox, all),
      h('p', { class: 'muted small' }, mapNote));
  }
  load();
}
