import { openModal } from './scores.js';
import { drawArc, toneColor } from './arc.js';
import { skeleton } from './skeleton.js';
import { shareCard } from './share-card.js';
import { count } from './format.js';

// The date where the person is, so the server's "today" matches theirs.
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// The Journey: your level, this week's quests, the friends league and badges. Also the small card on Today.

const ring = (h, level, pct) => {
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const svg = el('svg', { viewBox: '0 0 100 100', class: 'level-ring', role: 'img', 'aria-label': `Level ${level}, ${Math.round(pct * 100)} percent to the next` });
  svg.append(el('circle', { cx: 50, cy: 50, r: 43, fill: 'none', 'stroke-width': 11, class: 'level-track' }));
  drawArc(svg, { mid: 50, rad: 43, width: 11, frac: Math.min(1, pct), color: toneColor });
  const t = el('text', { x: 50, y: 58, 'text-anchor': 'middle', class: 'level-num' }); t.textContent = String(level);
  svg.append(t);
  return svg;
};
const more = (h, label, ...body) => h('details', { class: 'more-info' }, h('summary', {}, label), body);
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
  let page = 0;
  let pageCount = 1;
  const PER = 5;
  const isOn = (f, t) => (f.period === 'life' ? !!t.earned_at : t.now);
  const ever = (t) => (t.times || 0) > 0;
  const list = h('div', { class: 'stack badge-list' });
  const tabs = h('div', { class: 'switch', role: 'group', 'aria-label': 'Badge kind' });
  const catSel = h('select', { 'aria-label': 'Category', onchange: (e) => { cat = e.target.value; page = 0; draw(); } });
  const showSel = h('select', { 'aria-label': 'Show', onchange: (e) => { show = e.target.value; page = 0; draw(); } },
    [['all', 'Everything'], ['earned', 'Earned'], ['todo', 'Not yet earned']].map(([v, l]) => h('option', { value: v }, l)));
  const title = h('h2', {});
  const pager = h('div', { class: 'pager row' });
  const go = (n) => { page = n; draw(); };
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
          f.period !== 'life' && t.times ? h('span', { class: 'tiny muted r' }, `${t.times}×`) : null,
          t.earned_at ? h('button', { type: 'button', class: 'quiet small', 'aria-label': `Share ${t.name}`, onclick: () => shareCard(c, { kicker: 'Badge earned', emoji: f.emoji, title: t.name, sub: t.desc, foot: fmtDay(t.earned_at) }) }, '↗') : null)),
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
    const pages = Math.max(1, Math.ceil(shown.length / PER));
    pageCount = pages;
    page = Math.min(page, pages - 1);
    list.replaceChildren(...(shown.length ? shown.slice(page * PER, page * PER + PER).map(family) : [h('p', { class: 'muted small' }, 'Nothing here yet.')]));
    pager.hidden = pages < 2;
    pager.replaceChildren(
      h('button', { type: 'button', class: 'small', disabled: page === 0, 'aria-label': 'Previous page', onclick: () => go(page - 1) }, '‹ Prev'),
      h('span', { class: 'grow pager-dots', role: 'group', 'aria-label': `Page ${page + 1} of ${pages}` }, Array.from({ length: Math.min(pages, 12) }, (_, i) => h('i', { class: i === page ? 'on' : '' })),
        h('span', { class: 'tiny muted' }, ` ${page + 1} / ${pages}`)),
      h('button', { type: 'button', class: 'small', disabled: page >= pages - 1, 'aria-label': 'Next page', onclick: () => go(page + 1) }, 'Next ›'));
  }
  for (const [p, label] of PERIODS) tabs.append(h('button', { type: 'button', 'data-p': p, onclick: () => { period = p; page = 0; draw(); } }, label));
  const card = h('div', { class: 'card stack' }, title,
    h('p', { class: 'muted small' }, 'Week, month and year badges start fresh each time and can be earned again. Lifetime badges are earned once. Missing a week never takes anything away.'),
    tabs, h('div', { class: 'row' }, catSel, showSel), list, pager);
  // Swipe left or right on the list to change page.
  let x0 = null;
  list.addEventListener('touchstart', (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
  list.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; const n = page + (dx < 0 ? 1 : -1); if (Math.abs(dx) > 60 && n >= 0 && n < pageCount) go(n); }, { passive: true });
  draw();
  return card;
}

// A virtual journey: the miles you cover move you along a famous route, with a postcard at each stop.
function tripCard(c, d, again) {
  const { h, api } = c;
  const set = async (trip) => { try { await api(`/api/settings?today=${localDate()}`, { method: 'PUT', body: { trip } }); again(); } catch (e) { c.showError(card, e); } };
  const card = h('div', { class: 'card stack trip-card dk dk-teal' });
  const tr = d.trip;
  if (!tr) {
    c.fill(card, h('h2', {}, 'Virtual journey'),
      h('p', { class: 'muted small' }, 'Pick a famous route and your own miles carry you along it, with a postcard at each stop. Runs, walks and hikes count in full and rides count a third. It starts counting today.'),
      d.routes.map((r) => h('button', { class: 'trip-pick', onclick: () => set({ route: r.id }) }, h('strong', {}, r.name), h('span', { class: 'tiny muted block' }, `${r.where} · ${c.fmtDist(r.km * 1000, 0)} · ${r.blurb}`))));
    return card;
  }
  const frac = tr.done_m / tr.total_m;
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const W = 300; const Hh = 80;
  const at = (f) => ({ x: 14 + f * (W - 28), y: 40 + Math.sin(f * 11) * 18 + Math.cos(f * 5) * 8 });
  const pts = Array.from({ length: 61 }, (_, i) => at(i / 60));
  const pathD = (list) => list.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const svg = el('svg', { viewBox: `0 0 ${W} ${Hh}`, class: 'trip-map', role: 'img', 'aria-label': `${Math.round(frac * 100)} percent of the ${tr.name}` });
  svg.append(el('path', { d: pathD(pts), class: 'trip-road', fill: 'none' }),
    el('path', { d: pathD(pts.slice(0, Math.max(2, Math.round(frac * 60) + 1))), class: 'trip-done', fill: 'none' }));
  for (const p of tr.points) { const q = at(p.km / tr.km); svg.append(el('circle', { cx: q.x, cy: q.y, r: 3.5, class: p.date ? 'trip-stop on' : 'trip-stop' })); }
  const me = at(frac);
  svg.append(el('circle', { cx: me.x, cy: me.y, r: 5.5, class: 'trip-me' }));
  const reached = tr.points.filter((p) => p.date && p.km > 0).reverse();
  c.fill(card,
    h('div', { class: 'row' }, h('h2', { class: 'grow' }, tr.name), h('span', { class: 'muted small' }, tr.where)),
    svg,
    h('p', { class: 'num big' }, `${c.fmtDist(tr.done_m, 1)} of ${c.fmtDist(tr.total_m, 0)}`),
    bar(h, tr.done_m, tr.total_m, `${tr.name}: ${Math.round(frac * 100)} percent`),
    h('p', { class: 'small' }, tr.finished ? `You finished the ${tr.name}! 🎉` : tr.next ? `Next stop: ${tr.next.name}, ${c.fmtDist(tr.next.left_m, 1)} away.` : ''),
    reached.length ? h('div', { class: 'stack' }, h('h3', {}, 'Postcards'), reached.map((p) => h('div', { class: 'row badge-tier on' },
      h('span', { 'aria-hidden': 'true' }, '💌'),
      h('span', { class: 'grow' }, h('strong', { class: 'small' }, p.name), h('div', { class: 'tiny muted' }, p.card), h('div', { class: 'tiny muted' }, fmtDay(p.date))),
      h('button', { type: 'button', class: 'quiet small', 'aria-label': `Share the postcard from ${p.name}`, onclick: () => shareCard(c, { kicker: `Postcard from the ${tr.name}`, emoji: '💌', title: p.name, sub: p.card, foot: fmtDay(p.date) }) }, '↗')))) : null,
    h('div', { class: 'row' }, h('button', { class: 'small', onclick: () => { if (confirm('Start this route again from today?')) set({ route: tr.id }); } }, 'Start over'),
      h('button', { class: 'small', onclick: () => set(null) }, 'Pick another route')));
  return card;
}

// Frames for your picture and a title, unlocked by level. Cosmetic only.
function rewardsCard(c, d) {
  const { h, api } = c;
  const mine = c.settings().frame || '';
  const pick = async (id) => { try { await api('/api/settings', { method: 'PUT', body: { frame: id } }); await c.reloadMe(); c.go('/journey'); } catch (e) { c.showError(card, e); } };
  const card = h('div', { class: 'card stack pastel-1' }, h('h2', {}, 'Rewards'),
    h('p', { class: 'small' }, `Your title: `, h('strong', {}, d.title), ` · level ${d.level.level}`),
    h('p', { class: 'muted small' }, 'Frames go around your picture. They unlock as you level up and only change how things look.'),
    h('div', { class: 'row frames' }, [{ id: '', name: 'None', level: 1, unlocked: true }, ...d.frames].map((f) => h('button', { type: 'button', class: `frame-pick${mine === f.id ? ' on' : ''}`, disabled: !f.unlocked, 'aria-pressed': String(mine === f.id), onclick: () => pick(f.id) },
      h('span', { class: `frame-sample ${f.id}` }), h('span', { class: 'tiny' }, f.unlocked ? f.name : `🔒 Level ${f.level}`)))),
    h('div', { class: 'row' }, h('button', { class: 'small', onclick: () => shareCard(c, { kicker: 'Level up', emoji: '🏔️', title: `Level ${d.level.level}`, sub: `${d.title} · ${d.level.xp.toLocaleString()} XP` }) }, 'Share my level')));
  return card;
}

export async function viewJourney(c) {
  const { h, api, shell, fill, showError } = c;
  const body = h('div', { class: 'stack page-stack prog journey-page' }, skeleton(h, 'page'));
  shell(h('div', {}, h('h1', {}, 'Journey'), body));
  let d;
  try { d = await api(`/api/game?today=${localDate()}`); } catch (e) { return showError(body, e); }
  if (!d.enabled) {
    return fill(body, h('div', { class: 'card stack empty' }, h('h2', {}, 'Journey is off'),
      h('p', { class: 'muted' }, 'Levels, badges and quests are hidden. Nothing about them is shown to your friends either.'),
      h('button', { class: 'primary', onclick: async () => { await api('/api/settings', { method: 'PUT', body: { game: true } }); await c.reloadMe(); c.go('/journey'); } }, 'Turn Journey on')));
  }
  const L = d.level;
  const mine = d.league.findIndex((r) => r.me);
  const streakCard = h('div', { class: 'card stack pastel-3' }, h('h2', {}, 'Weekly streak'),
      h('div', { class: 'row' }, h('span', { class: 'num big' }, `${d.streak.run} week${d.streak.run === 1 ? '' : 's'}`), h('span', { class: 'spacer' }),
        h('span', { class: 'num big', title: 'Freezes you are holding', 'aria-label': `${d.streak.tokens} freezes held` }, `${d.streak.tokens} freeze${d.streak.tokens === 1 ? '' : 's'}`)),
      h('p', { class: 'small' }, `${d.streak.thisWeek} of ${count(d.streak.need, 'workout')} so far this week. ${d.streak.tokens >= 2 ? 'You are holding the most freezes you can.' : `${count(d.streak.toNext, 'more week', 'more weeks')} in a row earns a freeze.`}${d.streak.used.length ? ` A freeze held your streak the week of ${fmtDay(d.streak.used.at(-1))}.` : ''}`),
      more(h, 'How streaks work', h('p', { class: 'muted small' }, `Hit ${count(d.streak.need, 'workout')} in a week to keep it going (change this with your weekly goal in Profile). A freeze covers a missed week on its own, and weeks you mark as rest, illness or injury never break it. Your best is ${d.streak.best}.`)));
  const leagueCard = d.league.length > 1 ? h('div', { class: 'card stack' }, h('h2', {}, 'Friends league this week'),
      h('ol', { class: 'league' }, d.league.map((r, i) => h('li', { class: r.me ? 'me' : '' },
        h('span', { class: 'rank num' }, String(i + 1)), h('span', { class: 'grow' }, h('strong', {}, r.name), r.username ? h('span', { class: 'muted small' }, ` @${r.username}`) : null),
        h('span', { class: 'muted small' }, `Lv ${r.level}`), h('strong', { class: 'num' }, `${r.week_xp.toLocaleString()} XP`)))),
      more(h, 'How the league works', h('p', { class: 'muted small' }, 'Every week starts fresh on Monday. Workouts people keep from friends do not count here, and friends can turn their Journey off.')))
      : h('div', { class: 'card stack' }, h('h2', {}, 'Friends league'), h('p', { class: 'muted' }, 'Add friends and compete on weekly XP. Heart rate does the work, so an easy walk and a hard run are not the same.'), h('a', { class: 'btn', href: '/friends/people', onclick: c.nav }, 'Add a friend'));
  const latestCard = d.recent.length ? h('div', { class: 'card stack' }, h('h2', {}, 'Latest XP'),
      h('table', { class: 'list' }, h('tbody', {}, d.recent.map((a) => h('tr', {}, h('td', {}, h('a', { href: `/activities/${a.id}`, onclick: c.nav }, a.name || c.sports?.[a.sport] || a.sport), h('div', { class: 'muted small' }, `${a.date} · ${a.method === 'hr' ? 'heart rate' : 'time and effort'}`)), h('td', { class: 'r num' }, `+${a.xp} XP`, a.comeback ? h('div', { class: 'tiny muted' }, 'Comeback ×2 💪') : null)))))) : null;
  const settingsCard = h('div', { class: 'card stack' }, h('h2', {}, 'Settings'),
      h('p', { class: 'muted small' }, 'Turn this off to hide levels, badges and quests everywhere, including from your friends.'),
      h('div', { class: 'row' }, h('button', { onclick: async () => { await api('/api/settings', { method: 'PUT', body: { game: false } }); await c.reloadMe(); c.go('/'); } }, 'Hide Journey')));
  const tile = (label, value, sub, open) => h('button', { type: 'button', class: 'card p-tile', onclick: open },
    h('span', { class: 'p-tile-head' }, h('strong', {}, label), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›')), h('span', { class: 'p-value num' }, value), h('span', { class: 'small muted' }, sub));
  const fold = (title, card) => h('details', { class: 'fold' }, h('summary', {}, h('strong', {}, title)), card);
  fill(body,
    h('div', { class: 'card stack journey-head dk dk-plum' },
      h('div', { class: 'row' }, ring(h, L.level, L.into / L.span),
        h('div', { class: 'grow' }, h('h2', {}, `Level ${L.level}`), h('p', { class: 'num big' }, `${L.xp.toLocaleString()} XP`),
          h('p', { class: 'muted small' }, `${(L.to - L.xp).toLocaleString()} XP to level ${L.level + 1} · ${d.week_xp.toLocaleString()} XP this week`))),
      bar(h, L.into, L.span, `${L.into} of ${L.span} XP to the next level`),
      more(h, 'How XP works',
        h('p', { class: 'muted small' }, d.maxHr
        ? `XP comes from your heart rate zones${d.method.time ? `. ${d.method.time} workout${d.method.time === 1 ? '' : 's'} with no heart rate use time and effort instead` : ''}. Harder minutes earn more.`
        : 'XP comes from minutes and how hard that kind of workout usually is. Record heart rate and set a maximum in Profile to count zones instead.'),
      h('p', { class: 'muted small' }, `Rings: close one for 10 XP, two for 25, all three for 50. All three on days in a row adds 10% for each day, up to double. Each extra lap past 100% on a ring adds 5 XP (up to three laps per ring).${d.rings.run ? ` You are on ${d.rings.run} day${d.rings.run === 1 ? '' : 's'} in a row (×${d.rings.mult.toFixed(1)}).` : ''} ${d.rings.xp.toLocaleString()} XP from rings so far.`))),

    h('div', { class: 'card stack dk dk-moss' }, h('h2', {}, 'This week’s quests'),
      more(h, 'How quests work', h('p', { class: 'muted small' }, 'Set from what you have been doing lately, so they are within reach. Each one finished earns 75 XP. Rest days never count against you.')),
      d.quests.items.map((q) => h('div', { class: `quest${q.done ? ' done' : ''}` },
        h('div', { class: 'row' }, h('span', { class: q.done ? 'tick on' : 'tick', 'aria-hidden': 'true' }), h('span', { class: 'grow' }, q.id === 'distance' ? `Cover ${c.fmtDist(q.goal, 0)}` : q.label), h('span', { class: 'muted small' }, q.done ? `+${q.xp} XP` : progress(c, q))),
        bar(h, q.value, q.goal, `${q.label}: ${progress(c, q)}`)))),

    h('div', { class: 'p-grid' },
      tile('Streak', String(d.streak.run), `${d.streak.run === 1 ? 'week' : 'weeks'} · ${count(d.streak.tokens, 'freeze')}`, () => openModal(c, 'streak-title', 'Weekly streak', streakCard).classList.add('p-sheet')),
      tile('League', mine >= 0 && d.league.length > 1 ? `#${mine + 1}` : '–', d.league.length > 1 ? `${d.week_xp.toLocaleString()} XP this week` : 'add friends to compete', () => openModal(c, 'league-title', 'Friends league', leagueCard).classList.add('p-sheet'))),
    h('div', { class: 'card p-list p-folds' },
      fold(`Badges · ${d.badges.reduce((n, x) => n + x.tiers.filter((t) => (x.period === 'life' ? t.earned_at : t.now)).length, 0)} of ${d.badges.reduce((n, x) => n + x.tiers.length, 0)}`, badgesCard(c, d.badges)),
      fold('Virtual journey', tripCard(c, d, () => viewJourney(c))),
      fold('Rewards', rewardsCard(c, d)),
      latestCard ? fold('Latest XP', latestCard) : null,
      fold('Settings', settingsCard)));
}

// A small reference on Today: level, progress and quests done.
// The last answer is kept so that Today, which is redrawn as it fills in, draws this card at once instead of
// hiding it until the answer returns, which made it vanish and pop back and shifted the whole page down each time.
// With nothing kept yet the card holds its space (class `loading`) until the answer arrives.
let lastGame = null;
function paintJourney(c, card, d) {
  const { h } = c;
  const done = d.quests.items.filter((q) => q.done).length;
  card.hidden = false;
  card.classList.remove('loading');
  card.replaceChildren(h('div', { class: 'row' }, ring(h, d.level.level, d.level.into / d.level.span),
    h('div', { class: 'grow' }, h('div', { class: 'journey-line' }, h('strong', {}, `Journey · Level ${d.level.level}`), h('span', { class: 'muted small' }, `${d.week_xp.toLocaleString()} XP this week`)),
      h('div', { class: 'muted tiny' }, `${done} of ${d.quests.items.length} quests done · ${d.level.span - d.level.into} XP to level ${d.level.level + 1}`)), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›')),
    bar(h, d.level.into, d.level.span, `${d.level.into} of ${d.level.span} XP to the next level`));
}
export function journeyCard(c) {
  const { h, api, nav } = c;
  const card = h('a', { class: 'card dk dk-teal journey-card loading', href: '/journey', onclick: nav, 'aria-label': 'Open your Journey' });
  if (lastGame) paintJourney(c, card, lastGame);
  api(`/api/game?lite=1&today=${localDate()}`).then((d) => {
    lastGame = d.enabled ? d : null;
    if (!d.enabled) { card.hidden = true; return; }
    paintJourney(c, card, d);
  }).catch(() => { if (!lastGame) card.hidden = true; });
  return card;
}

// A short checklist for new people on Today. It ticks itself off and goes away when everything is done or dismissed.
export function startedCard(c) {
  const { h, api, nav } = c;
  const card = h('details', { class: 'more-row started-card', hidden: true });
  api('/api/getting-started').then((d) => {
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
    const touch = window.matchMedia?.('(pointer: coarse)').matches;
    const steps = [...d.steps, ...(touch ? [{ id: 'app', done: standalone, title: 'Add Voyageur to your home screen', hint: 'iPhone: Share, then Add to Home Screen. Android: menu, then Install app.' }] : [])];
    const left = steps.filter((s) => !s.done).length;
    if (d.dismissed || !left) return;
    card.hidden = false;
    c.fill(card,
      h('summary', {}, h('span', { class: 'grow' }, 'Get started'), h('span', { class: 'muted small' }, `${steps.length - left} of ${steps.length}`)),
      h('ul', { class: 'plain steps' }, steps.map((s) => h('li', { class: s.done ? 'done' : '' },
        h('span', { class: s.done ? 'tick on' : 'tick', 'aria-hidden': 'true' }),
        h('span', { class: 'grow' }, s.done || !s.href ? h('span', {}, s.title) : h('a', { href: s.href, onclick: nav }, s.title), s.done ? null : h('div', { class: 'muted small' }, s.hint))))),
      h('button', { class: 'quiet small', onclick: async () => { card.hidden = true; try { await api('/api/settings', { method: 'PUT', body: { startedDismissed: true } }); c.settings().startedDismissed = true; } catch { /* it stays hidden until the page reloads */ } } }, 'Hide this checklist'));
  }).catch(() => {});
  return card;
}

