// Workout cards: the friends feed, and the detailed view of your own activities.
import { reactionBar } from './social.js';
import { routeMap } from './map.js';
import { skeleton } from './skeleton.js';

const ICON = { run: '🏃', ride: '🚴', swim: '🏊', walk: '🚶', hike: '🥾', strength: '🏋️', yoga: '🧘', row: '🚣', ski: '⛷️', cardio: '❤️', other: '⭐' };

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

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
    const invite = !r.friends ? h('div', { class: 'card empty' }, h('h2', {}, 'No friends yet'), h('p', { class: 'muted' }, 'Invite someone by email or with a link and their workouts appear here.'), h('a', { class: 'btn primary', href: '/profile#friends', onclick: c.nav }, 'Invite a friend')) : null;
    if (!r.items.length) return c.fill(box, invite || h('div', { class: 'card empty' }, h('p', { class: 'muted' }, `No friend workouts in the last ${r.days} days.`)));
    c.fill(box, invite, compact ? h('div', { class: 'card' }, h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, 'Workout'), h('th', { class: 'r' }, 'Distance'), h('th', { class: 'r hide-sm' }, 'Time'))), rows)) : cards, msg, h('div', {}, more),
      h('p', { class: 'muted small' }, `Friends’ workouts from the last ${r.days} days.${compact ? '' : ' Map tiles come from OpenStreetMap, which can see the area shown.'}`));
  }
  load();
  return box;
}

// Your own activities as cards, a page at a time.
export function ownCards(c, { year, sport, source = '', tag = '' }) {
  const { h } = c;
  const box = h('div', { class: 'feed' }, skeleton(h, 'feed'));
  const cards = h('div', { class: 'feed' });
  const msg = h('div', { role: 'alert' });
  let offset = 0;
  const more = h('button', { onclick: () => load() }, 'Show more');
  async function load() {
    more.disabled = true;
    let r;
    try { r = await c.api(`/api/activities/cards?year=${year}&sport=${encodeURIComponent(sport)}&source=${source}&tag=${encodeURIComponent(tag)}&offset=${offset}`); } catch (e) { more.disabled = false; return c.showError(offset ? msg : box, e); }
    const first = !offset;
    offset += r.items.length;
    cards.append(...r.items.map((a) => activityCard(c, a)));
    more.disabled = false;
    more.hidden = !r.more;
    if (!first) return;
    if (!offset) return c.fill(box, h('div', { class: 'card empty' }, h('p', { class: 'muted' }, 'No activities for this filter.')));
    c.fill(box, cards, msg, h('div', {}, more), h('p', { class: 'muted small' }, 'Map tiles come from OpenStreetMap, which can see the area shown.'));
  }
  load();
  return box;
}
