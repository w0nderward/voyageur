// The Activity list: your own workouts as one continuous list grouped by week, with search, filter chips and
// bulk select (merge, change type, remove). More weeks load as you scroll.
import { KINDS } from './kinds.js';
import { areaTabs } from './areas.js';
import { removedList } from './activities.js';
import { skeleton } from './skeleton.js';
import { count, minSec, clock } from './format.js';
import { ICON } from './feed.js';

const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d, 12); };

// The first day of the week that holds `iso`: Monday, or Sunday when `startDow` is 0.
export function weekStartOf(iso, startDow = 1) {
  const d = dateOf(iso);
  d.setDate(d.getDate() - ((d.getDay() - startDow + 7) % 7));
  return isoOf(d);
}

// "This week · Dec 6 – 12", "Nov 29 – Dec 5", and the year too for a week in another year: "Dec 28 – Jan 3, 2025".
export function weekLabel(start, today, startDow = 1, locale = undefined) {
  const a = dateOf(start);
  const b = dateOf(start);
  b.setDate(b.getDate() + 6);
  const mon = (d) => d.toLocaleDateString(locale, { month: 'short' });
  const range = `${mon(a)} ${a.getDate()} – ${a.getMonth() === b.getMonth() ? '' : `${mon(b)} `}${b.getDate()}`;
  if (start === weekStartOf(today, startDow)) return `This week · ${range}`;
  return a.getFullYear() === dateOf(today).getFullYear() ? range : `${range}, ${a.getFullYear()}`;
}

// Workouts (newest first) in runs of the same week, keeping their order.
export function groupByWeek(items, startDow = 1) {
  const out = [];
  for (const a of items) {
    const start = weekStartOf(a.local_date, startDow);
    if (out.at(-1)?.start !== start) out.push({ start, items: [] });
    out.at(-1).items.push(a);
  }
  return out;
}

// "3 workouts · 9.1 mi · 2h 12m". Distance is left out of a week with none.
export function weekSummary(items, fmtDist, fmtDuration) {
  const dist = items.reduce((t, a) => t + (a.distance_m || 0), 0);
  const time = items.reduce((t, a) => t + (a.duration_s || 0), 0);
  return [count(items.length, 'workout'), dist ? fmtDist(dist, 1) : null, time ? fmtDuration(time) : null].filter(Boolean).join(' · ');
}

// "Fri · 6:42 AM", or just the day when the start time is not known.
export function rowWhen(date, time, locale = undefined) {
  const day = dateOf(date).toLocaleDateString(locale, { weekday: 'short' });
  const m = /^(\d{1,2}):(\d{2})/.exec(time || '');
  if (!m) return day;
  const at = dateOf(date);
  at.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return `${day} · ${at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}`;
}

// A small drawing of a route (lines of [lat, lon]) that fits a W by H box, or null with fewer than two points.
export function sketchPath(lines, W = 56, H = 48, P = 5) {
  const pts = lines.flat();
  if (pts.length < 2) return null;
  const kx = Math.cos((pts.reduce((t, p) => t + p[0], 0) / pts.length) * Math.PI / 180);
  const xs = pts.map((p) => p[1] * kx);
  const ys = pts.map((p) => -p[0]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0;
  const hh = Math.max(...ys) - y0;
  const k = Math.min((W - 2 * P) / (w || 1), (H - 2 * P) / (hh || 1));
  const ox = (W - w * k) / 2;
  const oy = (H - hh * k) / 2;
  return lines.filter((l) => l.length).map((line) => line.map((p, i) => `${i ? 'L' : 'M'}${((p[1] * kx - x0) * k + ox).toFixed(1)} ${((-p[0] - y0) * k + oy).toFixed(1)}`).join('')).join('');
}

const SVGNS = 'http://www.w3.org/2000/svg';
function sketchSvg(lines) {
  const d = sketchPath(lines);
  if (!d) return null;
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', '0 0 56 48');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVGNS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('class', 'wk-line');
  svg.append(path);
  return svg;
}

// "36:12" under an hour, "1:38:40" from an hour up.
export const rowTime = (sec) => (!sec ? '—' : sec < 3600 ? minSec(sec) : clock(sec));

const PAGE = 60;
const FROM = { garmin: 'Garmin', apple: 'Apple', both: 'Garmin + Apple', manual: 'Added by hand' };

// `f` holds the filters, kept while you move around the app: year, sport, from (the source) and tag.
export function viewActivityList(c, f) {
  const { h, nav } = c;
  const startDow = c.weekStart() === 'sun' ? 0 : 1;
  const today = isoOf(new Date());
  let query = '';
  let selecting = false;
  const picked = new Set();
  let items = [];
  let offset = 0;
  let more = false;
  let busy = false;
  let gen = 0;
  const sections = new Map();
  const list = h('div', { class: 'wk-list' }, skeleton(h, 'list'));
  const msg = h('div', { role: 'alert' });
  const foot = h('div', { class: 'wk-foot' });
  const removed = h('div', { class: 'removed' });
  const bar = h('div', { class: 'row select-bar', role: 'region', 'aria-label': 'Selected workouts' });

  // Filters: search, sport, year and source as chips; tags and saved filters behind More filters.
  const search = h('input', { type: 'search', class: 'search', placeholder: 'Search workouts', 'aria-label': 'Search workouts', oninput: (e) => { clearTimeout(search.t); search.t = setTimeout(() => { query = e.target.value.trim(); load(true); }, 250); } });
  const choose = h('button', { type: 'button', class: 'wk-select', 'aria-pressed': 'false', onclick: () => { selecting = !selecting; picked.clear(); if (busy && !items.length) showBar(); else redraw(); } }, 'Select');
  const chip = (el, label) => { el.classList.add('chip-select'); el.setAttribute('aria-label', label); return el; };
  const sportSel = chip(h('select', { onchange: (e) => { f.sport = e.target.value; load(true); } },
    h('option', { value: '' }, 'All sports'), Object.entries(c.sports).flatMap(([k, v]) => [h('option', { value: k, selected: k === f.sport }, v),
      ...Object.entries(KINDS[k] || {}).map(([kk, kv]) => h('option', { value: `${k}:${kk}`, selected: `${k}:${kk}` === f.sport }, `\u00a0\u00a0${kv}`))])), 'Sport');
  const yearSel = chip(c.yearPicker(() => load(true)), 'Year');
  const sourceSel = chip(h('select', { onchange: (e) => { f.from = e.target.value; load(true); } },
    h('option', { value: '' }, 'All sources'), Object.entries(FROM).map(([k, v]) => h('option', { value: k, selected: k === f.from }, v))), 'Source');
  const tagSel = h('select', { 'aria-label': 'Tag', hidden: true, onchange: (e) => { f.tag = e.target.value; load(true); } }, h('option', { value: '' }, 'Any tag'));
  c.api('/api/tags').then((r) => { if (!r.tags.length) return; tagSel.hidden = false; tagSel.append(...r.tags.map((x) => h('option', { value: x.tag, selected: x.tag === f.tag }, `#${x.tag} (${x.n})`))); }).catch(() => { /* optional filter */ });
  // Saved filters: one tap to bring back a sport, source and tag together.
  const saved = h('div', { class: 'row tags', 'aria-label': 'Saved filters' });
  let filters = [];
  const saveFilters = async (next) => { try { filters = (await c.api('/api/filters', { method: 'PUT', body: { filters: next } })).filters; drawSaved(); } catch (e) { c.showError(msg, e); } };
  const drawSaved = () => saved.replaceChildren(...filters.map((x) => h('span', { class: 'chip-group' },
    h('button', { type: 'button', class: 'quiet small', onclick: () => { f.sport = x.sport; f.from = x.source; f.tag = x.tag; sportSel.value = x.sport; sourceSel.value = x.source; tagSel.value = x.tag; load(true); } }, x.name),
    h('button', { type: 'button', class: 'quiet small', 'aria-label': `Delete the filter ${x.name}`, onclick: () => saveFilters(filters.filter((y) => y.id !== x.id)) }, '×'))),
  h('button', { type: 'button', class: 'quiet small', onclick: () => { const name = prompt('Name this filter'); if (name) saveFilters([...filters, { name, sport: f.sport, source: f.from, tag: f.tag }]); } }, '＋ Save these filters'));
  c.api('/api/filters').then((r) => { filters = r.filters; drawSaved(); }).catch(() => { drawSaved(); });
  const panel = h('div', { class: 'filter-panel stack', hidden: !f.tag }, h('label', { class: 'field' }, h('span', { class: 'small muted' }, 'Tag'), tagSel), h('div', { class: 'small muted' }, 'Saved filters'), saved);
  const moreBtn = h('button', { type: 'button', class: 'chip-select wk-more', 'aria-expanded': String(!panel.hidden), onclick: () => { panel.hidden = !panel.hidden; moreBtn.setAttribute('aria-expanded', String(!panel.hidden)); } });
  const drawMoreBtn = () => moreBtn.replaceChildren('More filters', f.tag ? h('span', { class: 'filter-count', 'aria-label': '1 more filter on' }, '1') : '');
  const note = h('p', { class: 'tiny muted wk-note', hidden: true }, 'Search looks through every year.');

  c.shell(h('div', {},
    h('div', { class: 'section-title page-title' }, h('h1', {}, 'Activity'), h('a', { class: 'btn primary plus-btn', href: '/activities/new', onclick: nav, 'aria-label': 'Add an activity' }, '+')),
    areaTabs(c, '/activities'),
    c.sides(h('div', {},
      h('div', { class: 'wk-top' },
        h('div', { class: 'row wk-search' }, search, choose),
        h('div', { class: 'wk-chips', role: 'group', 'aria-label': 'Filters' }, sportSel, yearSel, sourceSel, moreBtn),
        panel, note),
      bar, msg, list, foot, removed))));
  removedList(c, removed);

  // Rows and week sections. New pages add to the last week or start new ones below it.
  const title = (a) => a.name || c.sports[a.sport] || a.sport;
  // Route drawings arrive after each page of rows, and are kept so a redraw does not ask again.
  const routes = new Map();
  const thumbs = new Map();
  const thumb = (a) => {
    const svg = routes.get(a.id) && sketchSvg(routes.get(a.id));
    const el = h('span', { class: svg ? 'wk-ico has-route' : 'wk-ico', 'aria-hidden': 'true' }, svg || ICON[a.sport] || ICON.other);
    thumbs.set(a.id, el);
    return el;
  };
  async function fetchSketches(got, my) {
    const ids = got.filter((a) => a.distance_m > 0 && !routes.has(a.id)).map((a) => a.id);
    for (let i = 0; i < ids.length; i += 100) {
      let r;
      try { r = await c.api(`/api/activities/sketches?ids=${ids.slice(i, i + 100).join(',')}`); } catch { return; /* the icons stay */ }
      if (my !== gen) return;
      for (const id of ids.slice(i, i + 100)) {
        routes.set(id, r.sketches[id] || null);
        const svg = r.sketches[id] && sketchSvg(r.sketches[id]);
        const el = thumbs.get(id);
        if (svg && el?.isConnected) { el.classList.add('has-route'); el.replaceChildren(svg); }
      }
    }
  }
  const row = (a) => {
    const inner = [
      thumb(a),
      h('span', { class: 'wk-main' }, h('span', { class: 'wk-name' }, title(a)), h('span', { class: 'wk-when' }, rowWhen(a.local_date, a.local_time), c.sourceBadge(a.sources))),
      h('span', { class: 'wk-nums' }, h('span', { class: 'wk-dist' }, a.distance_m ? c.fmtDist(a.distance_m, 1) : '—'), h('span', { class: 'wk-time' }, rowTime(a.duration_s))),
    ];
    if (!selecting) return h('a', { class: 'wk-row', href: `/activities/${a.id}`, onclick: nav }, inner);
    const box = h('input', { type: 'checkbox', class: 'pick', value: a.id, checked: picked.has(a.id), 'aria-label': `Select ${title(a)}, ${c.fmtDate(a.local_date)}`,
      onchange: (e) => { if (e.target.checked) picked.add(a.id); else picked.delete(a.id); showBar(); } });
    return h('label', { class: 'wk-row picking' }, box, inner);
  };
  function add(got) {
    for (const g of groupByWeek(got, startDow)) {
      let s = sections.get(g.start);
      if (!s) {
        s = { items: [], sum: h('p', { class: 'small muted wk-sum' }), rows: h('div', { class: 'wk-rows' }) };
        sections.set(g.start, s);
        list.append(h('section', { class: 'wk' }, h('div', { class: 'wk-head' }, h('h2', {}, weekLabel(g.start, today, startDow)), s.sum), s.rows));
      }
      s.items.push(...g.items);
      s.rows.append(...g.items.map(row));
      s.sum.textContent = weekSummary(s.items, c.fmtDist, c.fmtDuration);
    }
  }
  function redraw() {
    sections.clear();
    list.replaceChildren();
    showBar();
    if (!items.length) return list.append(emptyCard());
    add(items);
  }
  function emptyCard() {
    const why = query ? `No workouts match “${query}”.` : f.sport || f.from || f.tag ? 'No workouts for these filters.' : `No workouts in ${f.year} yet.`;
    return h('div', { class: 'card empty stack' }, h('p', { class: 'muted' }, why),
      query || f.sport || f.from || f.tag ? null : h('div', { class: 'row' }, h('a', { class: 'btn', href: '/activities/new', onclick: nav }, 'Add a workout')));
  }

  // The bar that shows while selecting: merge, change type or remove what is ticked.
  function showBar() {
    choose.textContent = selecting ? 'Done' : 'Select';
    choose.setAttribute('aria-pressed', String(selecting));
    bar.replaceChildren(...(selecting ? [h('span', { class: 'grow' }, picked.size ? `${picked.size} selected` : 'Tick the workouts to change'),
      h('button', { type: 'button', onclick: () => { for (const cb of list.querySelectorAll('input.pick')) { cb.checked = true; picked.add(Number(cb.value)); } showBar(); } }, 'Select shown'),
      h('button', { type: 'button', disabled: picked.size < 2 || picked.size > 6, title: 'Put 2 to 6 workouts together as one', onclick: mergePicked }, 'Merge'),
      h('button', { type: 'button', disabled: !picked.size, onclick: changeType }, 'Change type'),
      h('button', { type: 'button', class: 'danger', disabled: !picked.size, onclick: removePicked }, picked.size ? `Remove ${picked.size}` : 'Remove')] : []));
  }
  const bulk = async (body) => {
    try { await c.api('/api/activities/bulk', { method: 'POST', body: { ...body, ids: [...picked] } }); } catch (e) { return c.showError(msg, e); }
    picked.clear(); selecting = false; c.render();
  };
  const mergePicked = () => { if (confirm(`Put these ${picked.size} workouts together as one? Their recordings, pictures and comments move to the earliest one. You can pull a recording back out on its page.`)) bulk({ action: 'merge' }); };
  const changeType = () => {
    const pick = h('select', { 'aria-label': 'New type' }, Object.entries(c.sports).flatMap(([k, v]) => [h('option', { value: k }, v),
      ...Object.entries(KINDS[k] || {}).map(([kk, kv]) => h('option', { value: `${k}:${kk}` }, `\u00a0\u00a0${kv}`))]));
    const apply = () => { const [sport, kind] = pick.value.split(':'); bulk({ action: 'type', sport, kind: kind || null }); };
    bar.replaceChildren(h('span', { class: 'grow' }, `Set ${picked.size} to`), pick, h('button', { type: 'button', class: 'primary', onclick: apply }, 'Apply'), h('button', { type: 'button', onclick: showBar }, 'Cancel'));
  };
  const removePicked = () => { if (picked.size && confirm(`Remove ${count(picked.size, 'workout')} from your totals? You can restore them from the Removed list at the end of this page.`)) bulk({ action: 'remove' }); };

  // The end of the list: more weeks as it comes into view (or with Show more), then where the year ends.
  function drawFoot() {
    if (more) {
      foot.replaceChildren(h('p', { class: 'small muted' }, 'Earlier weeks load as you scroll'), h('button', { type: 'button', class: 'quiet small', disabled: busy, onclick: () => load(false) }, 'Show more'));
      return;
    }
    const earlier = (c.me().years || []).map(Number).filter((y) => y < f.year).sort((a, b) => b - a)[0];
    foot.replaceChildren(...[
      query && items.length >= 100 ? h('p', { class: 'small muted' }, 'Showing the newest 100 matches. Add a word to narrow it down.') : null,
      !query && items.length ? h('p', { class: 'small muted' }, `That’s every workout for ${f.year}${f.sport || f.from || f.tag ? ' with these filters' : ''}.`) : null,
      !query && earlier ? h('button', { type: 'button', class: 'quiet small', onclick: () => { f.year = earlier; yearSel.value = String(earlier); load(true); window.scrollTo({ top: 0 }); } }, `Go on to ${earlier}`) : null,
    ].filter(Boolean));
  }
  const watch = 'IntersectionObserver' in window ? new IntersectionObserver((seen) => {
    if (!foot.isConnected) return watch.disconnect();
    if (seen.some((x) => x.isIntersecting) && more && !busy) load(false);
  }, { rootMargin: '400px' }) : null;
  watch?.observe(foot);

  async function load(reset) {
    if (!reset && busy) return;
    if (reset) {
      gen += 1; items = []; offset = 0; more = false; sections.clear(); thumbs.clear(); msg.replaceChildren();
      list.replaceChildren(skeleton(h, 'list')); foot.replaceChildren();
    }
    const my = gen;
    drawMoreBtn();
    note.hidden = !query;
    busy = true;
    const filter = `sport=${encodeURIComponent(f.sport)}&source=${encodeURIComponent(f.from)}&tag=${encodeURIComponent(f.tag || '')}`;
    let r;
    try {
      r = await c.api(query ? `/api/search?q=${encodeURIComponent(query)}&${filter}` : `/api/activities?year=${f.year}&${filter}&offset=${offset}&limit=${PAGE}`);
    } catch (e) {
      if (my !== gen) return;
      busy = false;
      if (!items.length) return c.showError(list, e);
      c.showError(msg, e);
      return drawFoot();
    }
    if (my !== gen) return;
    busy = false;
    offset += r.items.length;
    more = !query && r.items.length === PAGE;
    if (!items.length) list.replaceChildren();
    items.push(...r.items);
    if (!items.length) list.append(emptyCard());
    else add(r.items);
    fetchSketches(r.items, my);
    showBar();
    drawFoot();
    // The observer only speaks up when the end comes into view, so on a tall screen keep going while it already is.
    if (more && watch) requestAnimationFrame(() => { if (foot.isConnected && foot.getBoundingClientRect().top < window.innerHeight + 400) load(false); });
  }
  load(true);
}
