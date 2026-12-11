// Workout cards: the friends feed, and the detailed view of your own activities.
import { reactionBar } from './social.js';
import { routeMap } from './map.js';
import { skeleton } from './skeleton.js';
import { minSec as clock } from './format.js';

const ICON = { run: '🏃', ride: '🚴', swim: '🏊', walk: '🚶', hike: '🥾', strength: '🏋️', yoga: '🧘', row: '🚣', ski: '⛷️', cardio: '❤️', other: '⭐' };


// Pace for going on foot or in the water, speed on wheels.
function rate(c, a) {
  if (!a.distance_m || !a.duration_s) return null;
  const unit = c.mi() ? 1609.344 : 1000;
  if (['run', 'walk', 'hike'].includes(a.sport)) return ['Pace', `${clock(Math.round(a.duration_s / (a.distance_m / unit)))} /${c.mi() ? 'mi' : 'km'}`];
  if (a.sport === 'ride') return ['Speed', `${(a.distance_m / unit / (a.duration_s / 3600)).toFixed(1)} ${c.mi() ? 'mph' : 'km/h'}`];
  if (a.sport === 'swim') return ['Pace', `${clock(Math.round(a.duration_s / (a.distance_m / 100)))} /100 m`];
  return null;
}

// Maps are drawn as their card comes near the screen, so a long list does not fetch every tile at once.
function laterMap(c, lines) {
  const holder = c.h('div', { class: 'feed-map' });
  const draw = () => holder.replaceChildren(routeMap(c.h, lines.map((line) => line.map(([lat, lon]) => [0, lat, lon])), '', null, { still: true }));
  if (!('IntersectionObserver' in window)) { draw(); return holder; }
  const watch = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) { watch.disconnect(); draw(); } }, { rootMargin: '300px' });
  watch.observe(holder);
  return holder;
}

export function activityCard(c, a) {
  const { h, nav } = c;
  const sport = c.sports[a.sport] || 'Other';
  const stats = [
    a.distance_m ? ['Distance', c.fmtDist(a.distance_m, 2)] : null,
    a.duration_s ? ['Time', c.fmtDuration(a.duration_s)] : null,
    rate(c, a),
    a.elevation_m ? ['Climb', c.fmtElev(a.elevation_m)] : null,
    a.avg_hr ? ['Avg HR', `${Math.round(a.avg_hr)}`] : null,
  ].filter(Boolean);
  const title = a.name || sport;
  const when = `${c.fmtDate(a.local_date)}${a.local_time ? ` at ${a.local_time.slice(0, 5)}` : ''}`;
  return h('article', { class: 'card feed-card' },
    h('header', { class: 'feed-head' },
      c.pic(a.owner.id, ICON[a.sport] || ICON.other),
      h('div', { class: 'grow' }, h('strong', {}, a.owner.name), h('div', { class: 'muted small' }, `${when} · ${sport}`))),
    h('h2', { class: 'feed-title' }, a.mine ? h('a', { href: `/activities/${a.id}`, onclick: nav }, title) : title),
    stats.length ? h('dl', { class: 'feed-stats' }, stats.map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', { class: 'num' }, value)))) : null,
    a.route.length ? laterMap(c, a.route) : null,
    a.photos.length ? h('div', { class: 'feed-photos' }, a.photos.map((token) => h('a', { href: `/api/photos/${token}`, target: '_blank', rel: 'noopener' }, h('img', { src: `/api/photos/${token}`, alt: `Photo from ${title}`, loading: 'lazy' })))) : null,
    reactionBar(c, a.id, a.reactions, { own: a.mine, open: false }));
}

// Your friends' workouts, newest first. Never yours.
export function friendCards(c, { sport = '', compact = false } = {}) {
  const { h } = c;
  const box = h('div', { class: 'feed' }, skeleton(h, 'feed'));
  const cards = h('div', { class: 'feed' });
  const rows = h('tbody');
  let next = null;
  const msg = h('div', { role: 'alert' });
  const more = h('button', { onclick: () => load() }, 'Show more');
  async function load() {
    more.disabled = true;
    let r;
    try { r = await c.api(`/api/feed?sport=${encodeURIComponent(sport)}${next ? `&before=${next}` : ''}`); } catch (e) { more.disabled = false; return c.showError(next ? msg : box, e); }
    const first = !next;
    next = r.next;
    if (compact) {
      rows.append(...r.items.map((a) => h('tr', {},
        h('td', {}, h('div', {}, a.name || c.sports[a.sport] || a.sport), h('div', { class: 'muted small' }, `${a.owner.name} · ${c.fmtDate(a.local_date)} · ${c.sports[a.sport] || a.sport}`)),
        h('td', { class: 'r' }, a.distance_m ? c.fmtDist(a.distance_m, 2) : '—'), h('td', { class: 'r hide-sm' }, a.duration_s ? c.fmtDuration(a.duration_s) : '—'))));
    } else cards.append(...r.items.map((a) => activityCard(c, a)));
    more.disabled = false;
    more.hidden = !next;
    if (!first) return;
    const invite = !r.friends ? h('div', { class: 'card empty' }, h('h2', {}, 'No friends yet'), h('p', { class: 'muted' }, 'Invite someone by email or with a link and their workouts appear here.'), h('a', { class: 'btn primary', href: '/friends/people#friends', onclick: c.nav }, 'Invite a friend')) : null;
    if (!r.items.length) return c.fill(box, invite || h('div', { class: 'card empty' }, h('p', { class: 'muted' }, `No friend workouts in the last ${r.days} days.`)));
    c.fill(box, invite, compact ? h('div', { class: 'card' }, h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, 'Workout'), h('th', { class: 'r' }, 'Distance'), h('th', { class: 'r hide-sm' }, 'Time'))), rows)) : cards, msg, h('div', {}, more),
      h('p', { class: 'muted small' }, `Friends’ workouts from the last ${r.days} days.${compact ? '' : ' Map tiles come from OpenStreetMap, which can see the area shown.'}`));
  }
  load();
  return box;
}

const SVGNS = 'http://www.w3.org/2000/svg';

// The shape of a route as a small line drawing, with no map tiles to fetch.
function sketch(lines) {
  const pts = lines.flat();
  if (pts.length < 2) return null;
  const kx = Math.cos((pts.reduce((t, p) => t + p[0], 0) / pts.length) * Math.PI / 180);
  const xs = pts.map((p) => p[1] * kx);
  const ys = pts.map((p) => -p[0]);
  const x0 = Math.min(...xs); const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0; const hh = Math.max(...ys) - y0;
  const W = 92; const H = 76; const P = 9;
  const k = Math.min((W - 2 * P) / (w || 1), (H - 2 * P) / (hh || 1));
  const ox = (W - w * k) / 2; const oy = (H - hh * k) / 2;
  const d = lines.map((line) => line.map((p, i) => `${i ? 'L' : 'M'}${((p[1] * kx - x0) * k + ox).toFixed(1)} ${((-p[0] - y0) * k + oy).toFixed(1)}`).join('')).join('');
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVGNS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('class', 'oc-line');
  svg.append(path);
  return svg;
}

// One of your own activities in the list. The whole card opens the activity.
export function ownCard(c, a) {
  const { h, nav } = c;
  const sport = c.sports[a.sport] || 'Other';
  const when = `${c.fmtDate(a.local_date)}${a.local_time ? ` · ${a.local_time.slice(0, 5)}` : ''}`;
  const stats = [
    a.distance_m ? ['Distance', c.fmtDist(a.distance_m, 2)] : null,
    a.duration_s ? ['Time', c.fmtDuration(a.duration_s)] : null,
    rate(c, a),
    !a.distance_m && a.kcal ? ['Energy', `${Math.round(a.kcal)} kcal`] : null,
  ].filter(Boolean).slice(0, 2);
  const drawing = sketch(a.route || []);
  return h('a', { class: 'own-card', href: `/activities/${a.id}`, onclick: nav },
    h('div', { class: 'oc-thumb' }, drawing || h('span', { class: 'oc-icon', 'aria-hidden': 'true' }, ICON[a.sport] || ICON.other)),
    h('div', { class: 'oc-body' },
      h('div', { class: 'oc-top' }, h('strong', { class: 'oc-title' }, a.name || sport), a.effort ? h('span', { class: 'oc-effort', title: `Effort ${a.effort} of 10` }, `${a.effort}/10`) : null),
      h('div', { class: 'muted small' }, `${when} · ${sport}`),
      stats.length ? h('dl', { class: 'oc-stats' }, stats.map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', { class: 'num' }, value)))) : null));
}

// Your own activities as cards, five to a page, with Prev and Next (or a swipe) to move between pages.
export function ownCards(c, { year, sport, source = '', tag = '' }) {
  const { h } = c;
  const PER = 5;
  const box = h('div', { class: 'feed' }, skeleton(h, 'feed'));
  const cards = h('div', { class: 'own-list' });
  const msg = h('div', { role: 'alert' });
  const pager = h('div', { class: 'pager row' });
  // The page is kept with this entry of the browser history, so Back from a workout returns to it.
  const key = [year, sport, source, tag].join('|');
  const kept = history.state?.cards;
  let page = kept?.key === key && Number.isInteger(kept.page) && kept.page > 0 ? kept.page : 0;
  let more = false;
  let drawn = false;
  const go = (n) => load(n);
  async function load(n) {
    let r;
    try { r = await c.api(`/api/activities/cards?year=${year}&sport=${encodeURIComponent(sport)}&source=${source}&tag=${encodeURIComponent(tag)}&offset=${n * PER}&per=${PER}`); } catch (e) { return c.showError(drawn ? msg : box, e); }
    if (!r.items.length && n > 0) return load(n - 1);
    if (!r.items.length) return c.fill(box, h('div', { class: 'card empty' }, h('p', { class: 'muted' }, 'No activities for this filter.')));
    page = n;
    more = r.more;
    if (box.isConnected) { try { history.replaceState({ ...history.state, cards: { key, page } }, ''); } catch { /* history is full */ } }
    cards.replaceChildren(...r.items.map((a) => ownCard(c, a)));
    pager.hidden = page === 0 && !more;
    pager.replaceChildren(
      h('button', { type: 'button', class: 'small', disabled: page === 0, 'aria-label': 'Previous page', onclick: () => go(page - 1) }, '‹ Prev'),
      h('span', { class: 'grow tiny muted pager-dots', role: 'status' }, `Page ${page + 1}`),
      h('button', { type: 'button', class: 'small', disabled: !more, 'aria-label': 'Next page', onclick: () => go(page + 1) }, 'Next ›'));
    msg.replaceChildren();
    if (!drawn) { drawn = true; c.fill(box, cards, msg, pager); }
  }
  // Swipe left or right on the list to change page.
  let x0 = null;
  cards.addEventListener('touchstart', (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
  cards.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 60 && (dx < 0 ? more : page > 0)) go(page + (dx < 0 ? 1 : -1));
  }, { passive: true });
  load(page);
  return box;
}
