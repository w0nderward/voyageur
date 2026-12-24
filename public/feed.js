// Workout cards for the friends feed, and the sport icons the activity list also uses.
import { reactionBar } from './social.js';
import { routeMap } from './map.js';
import { splitBars } from './route.js';
import { skeleton } from './skeleton.js';
import { minSec as clock, stopwatch, initials, feedWhen } from './format.js';

export const ICON = { run: '🏃', ride: '🚴', swim: '🏊', walk: '🚶', hike: '🥾', strength: '🏋️', yoga: '🧘', row: '🚣', ski: '⛷️', cardio: '❤️', other: '⭐' };


// Pace for going on foot or in the water, speed on wheels.
export function rate(c, a) {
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

// One friend's workout in the feed: who and when, the name, up to four figures, the map and pictures, then
// kudos and comments.
export function activityCard(c, a) {
  const { h, nav } = c;
  const sport = c.sports[a.sport] || 'Other';
  // A workout with a distance shows distance, time, pace or speed and climb; one without, like strength,
  // shows time and heart rate. Friends never get heart rate, so for them it is time alone.
  const stats = [
    a.distance_m ? ['Distance', c.fmtDist(a.distance_m, 2)] : null,
    a.duration_s ? ['Time', stopwatch(a.duration_s)] : null,
    rate(c, a),
    a.elevation_m ? ['Climb', c.fmtElev(a.elevation_m)] : null,
    a.avg_hr ? ['Avg HR', `${Math.round(a.avg_hr)}`] : null,
  ].filter(Boolean).slice(0, 4);
  const title = a.name || sport;
  const when = feedWhen(a.local_date, a.local_time, { fmtDate: c.fmtDate });
  const href = a.mine ? `/activities/${a.id}` : `/friends/activity/${a.id}`;
  // The title is the link; a tap anywhere else on the card, other than on a control, follows it.
  const link = h('a', { href, onclick: nav }, title);
  return h('article', { class: `card feed-card tappable-card pastel-${((Number(a.owner.id) || 0) % 4) + 1}`, onclick: (e) => { if (!e.target.closest('a, button, input, form, .reactions')) link.click(); } },
    h('header', { class: 'feed-head' },
      c.pic(a.owner.id, initials(a.owner.name)),
      h('div', { class: 'grow' }, h('strong', {}, a.owner.name), h('div', { class: 'muted small' }, `${when} · ${sport}`))),
    h('h2', { class: 'feed-title' }, link),
    stats.length ? h('dl', { class: 'feed-stats' }, stats.map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', { class: 'num' }, value)))) : null,
    a.route.length ? laterMap(c, a.route) : null,
    a.photos.length ? h('div', { class: 'feed-photos' }, a.photos.map((token) => h('a', { href: `/api/photos/${token}`, target: '_blank', rel: 'noopener' }, h('img', { src: `/api/photos/${token}`, alt: `Photo from ${title}`, loading: 'lazy' })))) : null,
    reactionBar(c, a.id, a.reactions, { own: a.mine, open: false, who: a.owner.name }));
}

// Everything a friend shares about one workout.
export function activityDetail(c, a) {
  const { h } = c;
  const sport = c.sports[a.sport] || 'Other';
  const title = a.name || sport;
  const stats = [
    a.distance_m ? ['Distance', c.fmtDist(a.distance_m, 2)] : null,
    rate(c, a),
    a.duration_s ? ['Time', stopwatch(a.duration_s)] : null,
    a.climb_m ? ['Climb', c.fmtElev(a.climb_m)] : null,
  ].filter(Boolean);
  const each = a.splits?.[c.mi() ? 'mi' : 'km'] || [];
  const splitRows = each.length ? splitBars(h, each) : [];
  return [
    h('header', { class: 'feed-head' }, c.pic(a.owner.id, initials(a.owner.name)),
      h('div', { class: 'grow' }, h('strong', {}, a.owner.name), h('div', { class: 'muted small' }, `${feedWhen(a.local_date, a.local_time, { fmtDate: c.fmtDate })} · ${sport}`))),
    h('h1', {}, title),
    a.route.length ? [laterMap(c, a.route), h('p', { class: 'tiny muted' }, 'Parts near home stay hidden. The map comes from OpenStreetMap, which can see the area shown.')] : null,
    stats.length ? h('dl', { class: 'card friend-stats' }, stats.map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', { class: 'num' }, value)))) : null,
    a.photos.length ? h('div', { class: 'feed-photos' }, a.photos.map((token) => h('a', { href: `/api/photos/${token}`, target: '_blank', rel: 'noopener' }, h('img', { src: `/api/photos/${token}`, alt: `Photo from ${title}` })))) : null,
    h('div', { class: 'card' }, reactionBar(c, a.id, a.reactions, { own: false, open: true, who: a.owner.name })),
    splitRows.length ? h('div', { class: 'card stack' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Splits'), h('span', { class: 'small muted' }, `per ${c.mi() ? 'mile' : 'km'}`)), splitRows) : null,
    a.elevation.length > 1 ? h('div', { class: 'card stack' }, h('h2', {}, 'Elevation'), elevationShape(c, a.elevation)) : null,
  ].flat().filter(Boolean);
}

// The ups and downs along the shared part of a route. No axis, since parts near home are left out.
function elevationShape(c, values) {
  const NS = 'http://www.w3.org/2000/svg';
  const lo = Math.min(...values);
  const range = Math.max(10, Math.max(...values) - lo);
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * 100).toFixed(1)} ${(48 - ((v - lo) / range) * 44).toFixed(1)}`).join('');
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 100 50', preserveAspectRatio: 'none', class: 'climb-shape', role: 'img', 'aria-label': 'Elevation along the route' })) svg.setAttribute(k, v);
  for (const [cls, d] of [['area', `${line}L100 50L0 50Z`], ['line', line]]) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('class', cls);
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

// Your friends' workouts, newest first. Never yours.
export function friendCards(c, { sport = '', compact = false } = {}) {
  const { h } = c;
  const box = h('div', { class: 'feed' }, skeleton(h, 'feed'));
  const cards = h('div', { class: 'feed' });
  const rows = h('tbody');
  const foot = h('p', { class: 'muted small feed-foot' });
  let next = null;
  let maps = false;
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
        h('td', {}, h('div', {}, h('a', { href: `/friends/activity/${a.id}`, onclick: c.nav }, a.name || c.sports[a.sport] || a.sport)), h('div', { class: 'muted small' }, `${a.owner.name} · ${c.fmtDate(a.local_date)} · ${c.sports[a.sport] || a.sport}`)),
        h('td', { class: 'r' }, a.distance_m ? c.fmtDist(a.distance_m, 2) : '—'), h('td', { class: 'r hide-sm' }, a.duration_s ? c.fmtDuration(a.duration_s) : '—'))));
    } else cards.append(...r.items.map((a) => activityCard(c, a)));
    maps ||= !compact && r.items.some((a) => a.route.length);
    foot.textContent = `Friends’ workouts from the last ${r.days} days.${maps ? ' Map tiles come from OpenStreetMap, which can see the area shown.' : ''}`;
    more.disabled = false;
    more.hidden = !next;
    if (!first) return;
    if (!r.friends) {
      return c.fill(box, h('div', { class: 'card empty stack' }, h('h2', {}, 'No friends yet'),
        h('p', { class: 'muted' }, 'Add a friend or invite someone, and their workouts show up here.'),
        h('div', {}, h('a', { class: 'btn primary', href: '/friends/people', onclick: c.nav }, 'Add a friend'))));
    }
    if (!r.items.length) return c.fill(box, h('div', { class: 'card empty' }, h('p', { class: 'muted' }, sport ? `No ${String(c.sports[sport] || sport).toLowerCase()} workouts from friends in the last ${r.days} days.` : `No friend workouts in the last ${r.days} days.`)));
    c.fill(box, compact ? h('div', { class: 'card' }, h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, 'Workout'), h('th', { class: 'r' }, 'Distance'), h('th', { class: 'r hide-sm' }, 'Time'))), rows)) : cards, msg, h('div', {}, more), foot);
  }
  load();
  return box;
}
