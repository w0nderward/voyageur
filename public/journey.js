import { skeleton } from './skeleton.js';

// The Journey: your level, this week's quests, the friends league and badges. Also the small card on Today.

const ring = (h, level, pct) => {
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const r = 44; const c = 2 * Math.PI * r;
  const svg = el('svg', { viewBox: '0 0 100 100', class: 'level-ring', role: 'img', 'aria-label': `Level ${level}, ${Math.round(pct * 100)} percent to the next` });
  svg.append(el('circle', { cx: 50, cy: 50, r, fill: 'none', 'stroke-width': 9, class: 'level-track' }),
    el('circle', { cx: 50, cy: 50, r, fill: 'none', 'stroke-width': 9, 'stroke-linecap': 'round', class: 'level-fill', 'stroke-dasharray': `${(c * pct).toFixed(1)} ${c.toFixed(1)}`, transform: 'rotate(-90 50 50)' }));
  const t = el('text', { x: 50, y: 58, 'text-anchor': 'middle', class: 'level-num' }); t.textContent = String(level);
  svg.append(t);
  return svg;
};
const bar = (h, value, goal, label) => h('div', { class: 'bar-track', role: 'img', 'aria-label': label }, h('div', { class: 'bar-fill', style: `width:${Math.min(100, (value / goal) * 100).toFixed(0)}%` }));

// "5 of 10 mi", "3 of 4 days"
function progress(c, q) {
  if (q.unit === 'm') return `${c.fmtDist(q.value, 1)} of ${c.fmtDist(q.goal, 0)}`;
  if (q.unit === 'min') return `${q.value} of ${q.goal} min`;
  return `${q.value} of ${q.goal}`;
}

export async function viewJourney(c) {
  const { h, api, shell, fill, showError } = c;
  const body = h('div', { class: 'stack page-stack narrow' }, skeleton(h, 'page'));
  shell(h('div', {}, h('h1', {}, 'Journey'), body));
  let d;
  try { d = await api('/api/game'); } catch (e) { return showError(body, e); }
  if (!d.enabled) {
    return fill(body, h('div', { class: 'card stack empty' }, h('h2', {}, 'Journey is off'),
      h('p', { class: 'muted' }, 'Levels, badges and quests are hidden. Nothing about them is shown to your friends either.'),
      h('button', { class: 'primary', onclick: async () => { await api('/api/settings', { method: 'PUT', body: { game: true } }); await c.reloadMe(); c.go('/journey'); } }, 'Turn Journey on')));
  }
  const L = d.level;
  const earned = d.badges.filter((b) => b.earned_at);
  const hrShare = d.method.hr + d.method.time ? d.method.hr : 0;
  fill(body,
    h('div', { class: 'card stack journey-head' },
      h('div', { class: 'row' }, ring(h, L.level, L.into / L.span),
        h('div', { class: 'grow' }, h('h2', {}, `Level ${L.level}`), h('p', { class: 'num big' }, `${L.xp.toLocaleString()} XP`),
          h('p', { class: 'muted small' }, `${(L.to - L.xp).toLocaleString()} XP to level ${L.level + 1} · ${d.week_xp.toLocaleString()} XP this week`))),
      bar(h, L.into, L.span, `${L.into} of ${L.span} XP to the next level`),
      h('p', { class: 'muted small' }, d.maxHr
        ? `XP comes from your heart rate zones${d.method.time ? `. ${d.method.time} workout${d.method.time === 1 ? '' : 's'} with no heart rate use time and effort instead` : ''}. Harder minutes earn more.`
        : 'XP comes from minutes and how hard that kind of workout usually is. Record heart rate and set a maximum in Profile to count zones instead.')),

    h('div', { class: 'card stack' }, h('h2', {}, 'This week’s quests'),
      h('p', { class: 'muted small' }, 'Set from what you have been doing lately, so they are within reach. Each one finished earns 75 XP. Rest days never count against you.'),
      d.quests.items.map((q) => h('div', { class: `quest${q.done ? ' done' : ''}` },
        h('div', { class: 'row' }, h('span', { 'aria-hidden': 'true' }, q.done ? '✅' : '🎯'), h('span', { class: 'grow' }, q.id === 'distance' ? `Cover ${c.fmtDist(q.goal, 0)}` : q.label), h('span', { class: 'muted small' }, q.done ? `+${q.xp} XP` : progress(c, q))),
        bar(h, q.value, q.goal, `${q.label}: ${progress(c, q)}`)))),

    d.league.length > 1 ? h('div', { class: 'card stack' }, h('h2', {}, 'Friends league this week'),
      h('ol', { class: 'league' }, d.league.map((r, i) => h('li', { class: r.me ? 'me' : '' },
        h('span', { class: 'rank num' }, String(i + 1)), h('span', { class: 'grow' }, h('strong', {}, r.name), r.username ? h('span', { class: 'muted small' }, ` @${r.username}`) : null),
        h('span', { class: 'muted small' }, `Lv ${r.level}`), h('strong', { class: 'num' }, `${r.week_xp.toLocaleString()} XP`)))),
      h('p', { class: 'muted small' }, 'Every week starts fresh on Monday. Workouts people keep from friends do not count here, and friends can turn their Journey off.'))
      : h('div', { class: 'card stack' }, h('h2', {}, 'Friends league'), h('p', { class: 'muted' }, 'Add friends and compete on weekly XP. Heart rate does the work, so an easy walk and a hard run are not the same.'), h('a', { class: 'btn', href: '/friends/people', onclick: c.nav }, 'Add a friend')),

    h('div', { class: 'card stack' }, h('h2', {}, `Badges (${earned.length} of ${d.badges.length})`),
      h('div', { class: 'trophies' }, d.badges.map((b) => h('div', { class: `trophy${b.earned_at ? ' on' : ''}`, title: b.desc },
        h('div', { class: 'trophy-ico', 'aria-hidden': 'true' }, b.earned_at ? b.emoji : '🔒'), h('div', { class: 'small' }, h('strong', {}, b.name)),
        h('div', { class: 'tiny muted' }, b.earned_at ? new Date(`${b.earned_at}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : b.desc),
        !b.earned_at && b.goal ? bar(h, b.value, b.goal, `${b.name}: ${b.value} of ${b.goal}`) : null)))),

    d.recent.length ? h('div', { class: 'card stack' }, h('h2', {}, 'Latest XP'),
      h('table', { class: 'list' }, h('tbody', {}, d.recent.map((a) => h('tr', {}, h('td', {}, h('a', { href: `/activities/${a.id}`, onclick: c.nav }, a.name || c.sports?.[a.sport] || a.sport), h('div', { class: 'muted small' }, `${a.date} · ${a.method === 'hr' ? 'heart rate' : 'time and effort'}`)), h('td', { class: 'r num' }, `+${a.xp} XP`)))))) : null,

    h('div', { class: 'card stack' }, h('h2', {}, 'Settings'),
      h('p', { class: 'muted small' }, 'Turn this off to hide levels, badges and quests everywhere, including from your friends.'),
      h('div', { class: 'row' }, h('button', { onclick: async () => { await api('/api/settings', { method: 'PUT', body: { game: false } }); await c.reloadMe(); c.go('/'); } }, 'Hide Journey'))));
}

// A small reference on Today: level, progress and quests done.
export function journeyCard(c) {
  const { h, api, nav } = c;
  const card = h('a', { class: 'card journey-card', href: '/journey', onclick: nav, hidden: true, 'aria-label': 'Open your Journey' });
  api('/api/game').then((d) => {
    if (!d.enabled) return;
    const done = d.quests.items.filter((q) => q.done).length;
    card.hidden = false;
    card.replaceChildren(h('div', { class: 'row' }, ring(h, d.level.level, d.level.into / d.level.span),
      h('div', { class: 'grow' }, h('h2', {}, 'Journey'), h('p', { class: 'small' }, `Level ${d.level.level} · ${d.week_xp.toLocaleString()} XP this week`),
        h('p', { class: 'muted small' }, `${done} of ${d.quests.items.length} quests done`))), bar(h, d.level.into, d.level.span, `${d.level.into} of ${d.level.span} XP to the next level`));
  }).catch(() => {});
  return card;
}
