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

// Badges come in families that climb through tiers. Week, month and year badges start fresh each period and can be
// earned again; lifetime badges are earned once.
const PERIODS = [['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['life', 'Lifetime']];
const fmtDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
function badgesCard(c, families) {
  const { h } = c;
  let period = 'life';
  let cat = '';
  let show = 'all';
  const isOn = (f, t) => (f.period === 'life' ? !!t.earned_at : t.now);
  const ever = (t) => (t.times || 0) > 0;
  const list = h('div', { class: 'stack badge-list' });
  const tabs = h('div', { class: 'switch', role: 'group', 'aria-label': 'Badge kind' });
  const catSel = h('select', { 'aria-label': 'Category', onchange: (e) => { cat = e.target.value; draw(); } });
  const showSel = h('select', { 'aria-label': 'Show', onchange: (e) => { show = e.target.value; draw(); } },
    [['all', 'Everything'], ['earned', 'Earned'], ['todo', 'Not yet earned']].map(([v, l]) => h('option', { value: v }, l)));
  const title = h('h2', {});
  const family = (f) => {
    const on = f.tiers.filter((t) => isOn(f, t)).length;
    const next = f.tiers.find((t) => !isOn(f, t));
    const times = f.tiers.reduce((n, t) => n + (t.times || 0), 0);
    const single = f.tiers.length === 1;
    const status = single ? (on ? '✅' : '🔒') : `${on} of ${f.tiers.length}`;
    return h('details', { class: `badge-fam${on ? ' on' : ''}` },
      h('summary', {},
        h('span', { class: 'badge-emoji', 'aria-hidden': 'true' }, on ? f.emoji : '🔒'),
        h('span', { class: 'grow' }, h('strong', {}, f.base),
          h('span', { class: 'tiers', 'aria-hidden': 'true' }, single ? null : f.tiers.map((t) => h('i', { class: isOn(f, t) ? 'on' : '' }))),
          next ? h('span', { class: 'tiny muted block' }, next.desc) : h('span', { class: 'tiny muted block' }, 'All tiers earned 🎉')),
        h('span', { class: 'small muted' }, status)),
      h('div', { class: 'stack badge-tiers' },
        next && f.value != null && f.unit !== 'pace' && f.unit !== 'once' && next.goal ? bar(h, f.value, next.goal, `${f.base}: ${f.value} of ${next.goal}`) : null,
        f.tiers.map((t) => h('div', { class: `row badge-tier${isOn(f, t) ? ' on' : ''}` },
          h('span', { 'aria-hidden': 'true' }, isOn(f, t) ? f.emoji : ever(t) ? '🏅' : '🔒'),
          h('span', { class: 'grow' }, h('strong', { class: 'small' }, t.name), h('div', { class: 'tiny muted' }, t.desc),
            f.period === 'life' ? (t.earned_at ? h('div', { class: 'tiny muted' }, `Earned ${fmtDay(t.earned_at)}`) : null)
              : (t.earned_at ? h('div', { class: 'tiny muted' }, `${isOn(f, t) ? 'Earned now · ' : ''}last ${fmtDay(t.earned_at)}`) : null)),
          f.period !== 'life' && t.times ? h('span', { class: 'tiny muted r' }, `${t.times}×`) : null)),
        f.period !== 'life' && times ? h('p', { class: 'tiny muted' }, `Earned ${times} time${times === 1 ? '' : 's'} in all. Starts fresh every ${f.period}.`) : null));
  };
  function draw() {
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.p === period));
    const inPeriod = families.filter((f) => f.period === period);
    const cats = [...new Set(inPeriod.map((f) => f.cat))].sort();
    if (cat && !cats.includes(cat)) cat = '';
    catSel.replaceChildren(h('option', { value: '' }, 'All categories'), ...cats.map((x) => h('option', { value: x, selected: x === cat }, x)));
    const byCat = inPeriod.filter((f) => !cat || f.cat === cat);
    const shown = show === 'earned' ? byCat.filter((f) => f.tiers.some((t) => isOn(f, t))) : show === 'todo' ? byCat.filter((f) => f.tiers.some((t) => !isOn(f, t))) : byCat;
    const total = inPeriod.reduce((n, f) => n + f.tiers.length, 0);
    const got = inPeriod.reduce((n, f) => n + f.tiers.filter((t) => isOn(f, t)).length, 0);
    title.textContent = `Badges · ${got} of ${total}`;
    list.replaceChildren(...(shown.length ? shown.map(family) : [h('p', { class: 'muted small' }, 'Nothing here yet.')]));
  }
  for (const [p, label] of PERIODS) tabs.append(h('button', { type: 'button', 'data-p': p, onclick: () => { period = p; draw(); } }, label));
  const card = h('div', { class: 'card stack' }, title,
    h('p', { class: 'muted small' }, 'Week, month and year badges start fresh each time and can be earned again. Lifetime badges are earned once. Missing a week never takes anything away.'),
    tabs, h('div', { class: 'row' }, catSel, showSel), list);
  draw();
  return card;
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

    badgesCard(c, d.badges),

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
  api('/api/game?lite=1').then((d) => {
    if (!d.enabled) return;
    const done = d.quests.items.filter((q) => q.done).length;
    card.hidden = false;
    card.replaceChildren(h('div', { class: 'row' }, ring(h, d.level.level, d.level.into / d.level.span),
      h('div', { class: 'grow' }, h('h2', {}, 'Journey'), h('p', { class: 'small' }, `Level ${d.level.level} · ${d.week_xp.toLocaleString()} XP this week`),
        h('p', { class: 'muted small' }, `${done} of ${d.quests.items.length} quests done`))), bar(h, d.level.into, d.level.span, `${d.level.into} of ${d.level.span} XP to the next level`));
  }).catch(() => {});
  return card;
}

// A short checklist for new people on Today. It ticks itself off and goes away when everything is done or dismissed.
export function startedCard(c) {
  const { h, api, nav } = c;
  const card = h('div', { class: 'card stack started-card', hidden: true });
  api('/api/getting-started').then((d) => {
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
    const touch = window.matchMedia?.('(pointer: coarse)').matches;
    const steps = [...d.steps, ...(touch ? [{ id: 'app', done: standalone, title: 'Add Voyageur to your home screen', hint: 'iPhone: Share, then Add to Home Screen. Android: menu, then Install app.' }] : [])];
    const left = steps.filter((s) => !s.done).length;
    if (d.dismissed || !left) return;
    card.hidden = false;
    c.fill(card,
      h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Get started'), h('span', { class: 'muted small' }, `${steps.length - left} of ${steps.length}`),
        h('button', { class: 'quiet small', 'aria-label': 'Hide this checklist', onclick: async () => { card.hidden = true; try { await api('/api/settings', { method: 'PUT', body: { startedDismissed: true } }); c.settings().startedDismissed = true; } catch { /* it stays hidden until the page reloads */ } } }, 'Hide')),
      h('ul', { class: 'plain steps' }, steps.map((s) => h('li', { class: s.done ? 'done' : '' },
        h('span', { 'aria-hidden': 'true' }, s.done ? '✅' : '⬜'),
        h('span', { class: 'grow' }, s.done || !s.href ? h('span', {}, s.title) : h('a', { href: s.href, onclick: nav }, s.title), s.done ? null : h('div', { class: 'muted small' }, s.hint))))));
  }).catch(() => {});
  return card;
}

// "What's new": changes since the last version this person saw. Shown once, then marked as seen.
export function whatsNewCard(c) {
  const { h, api } = c;
  const card = h('div', { class: 'card stack whats-new', hidden: true });
  const seen = (v) => api('/api/settings', { method: 'PUT', body: { seenVersion: v } }).then(() => { c.settings().seenVersion = v; }).catch(() => {});
  api('/api/whats-new').then((d) => {
    if (!d.entries.length) { if (!c.settings().seenVersion) seen(d.version); return; }
    card.hidden = false;
    c.fill(card, h('h2', {}, '🆕 What’s new'),
      d.entries.map((e) => h('div', { class: 'stack' }, h('h3', {}, `Version ${e.version}`), h('ul', { class: 'bullets' }, e.items.map((t) => h('li', {}, t))))),
      h('div', {}, h('button', { class: 'primary', onclick: () => { card.hidden = true; seen(d.version); } }, 'Got it')));
  }).catch(() => {});
  return card;
}
