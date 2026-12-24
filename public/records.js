// Records: personal bests at each race distance with the best of each year, best efforts, strength records and
// achievements. A switch shows all of them, running only or strength only. Every record opens its workout.
import { areaTabs } from './areas.js';
import { skeleton } from './skeleton.js';
import { count } from './format.js';
import { ownRecordsCard, lineIcon } from './progress.js';
import { openModal } from './scores.js';
import { yearBests, achievementSummary, runCount } from './progress-text.js';

const pad = (n) => String(n).padStart(2, '0');
const clock = (sec) => { const s = Math.round(sec); const h = Math.floor(s / 3600); return h ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`; };
const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const TROPHY = 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a2 2 0 0 0 3 4M16 6h3a2 2 0 0 1-3 4M12 13v4M8 20h8M10 17h4';

function svgIcon(d, cls) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: cls })) svg.setAttribute(k, String(v));
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

// `adding` opens Add a record straight away, as it is after saving one.
export async function viewRecords(c, { adding = false } = {}) {
  const { h, nav } = c;
  const body = h('div', { class: 'stack page-stack prog records-page' }, skeleton(h, 'page'));
  c.shell(h('div', {}, h('h1', {}, 'Progress'), areaTabs(c, '/records'), c.sides(body)));
  let d;
  try { d = await c.api('/api/records'); } catch (e) { return c.showError(body, e); }
  const r = d.records;
  // A record opens its workout, or the strength log entry. One typed in with no match opens Goals.
  const hrefOf = (x) => (x.activity || x.id ? `/activities/${x.activity || x.id}` : x.session ? `/strength?session=${x.session}` : '/profile?tab=goals');
  const when = (x) => [x.date ? c.fmtDate(x.date) : '', x.own ? 'entered by you' : ''].filter(Boolean).join(' · ');
  const chev = () => h('span', { class: 'muted chev', 'aria-hidden': 'true' }, '›');
  const time = (e) => [e.estimated ? h('span', { class: 'approx', title: 'Estimated' }, '≈') : null, clock(e.time_s)];

  // Personal bests: one row per race distance, its all-time best on the right and each year's best under it.
  const addBox = h('div', { class: 'pb-add', hidden: true });
  const addBtn = h('button', { type: 'button', class: 'link-btn', 'aria-expanded': 'false', onclick: () => {
    if (!addBox.childElementCount) addBox.append(ownRecordsCard(c, { embedded: true, onSaved: () => viewRecords(c, { adding: true }) }));
    addBox.hidden = !addBox.hidden;
    addBtn.setAttribute('aria-expanded', String(!addBox.hidden));
  } }, lineIcon('add'), 'Add a record');
  const raceRow = (x) => {
    const years = yearBests(x);
    const meta = [when(x.fastest) || 'entered by you', x.count ? runCount(x.count) : ''].filter(Boolean).join(' · ');
    return h('div', { class: 'pb-row' },
      h('a', { class: 'pb-main', href: hrefOf(x.fastest), onclick: nav },
        h('span', { class: 'grow' }, h('strong', {}, x.label), h('span', { class: 'small muted' }, meta)),
        h('span', { class: 'pb-time num' }, time(x.fastest)), chev()),
      years.length || (x.count > 1 && x.first) ? h('div', { class: 'pb-years tiny muted' },
        years.map((y) => h('a', { class: y.best ? 'best' : '', href: hrefOf(y), onclick: nav, 'aria-label': `Best of ${y.year}: ${clock(y.time_s)}` }, `${y.year} `, h('b', { class: 'num' }, time(y)))),
        x.count > 1 && x.first ? h('a', { href: hrefOf(x.first), onclick: nav }, `First ${c.fmtDate(x.first.date)}`) : null) : null);
  };
  // One tile per race distance. It opens every year's best and the first run.
  const pbTile = (x) => {
    const before = (x.byYear || []).filter((y) => y.year < Number((x.fastest.date || '').slice(0, 4))).sort((a, b) => b.year - a.year)[0];
    const gain = before && before.time_s > x.fastest.time_s ? `${clock(before.time_s - x.fastest.time_s)} faster` : runCount(x.count || 0);
    return h('button', { type: 'button', class: 'card p-tile dk dk-plum', onclick: () => openModal(c, 'pb-title', `${x.label} best`, h('div', { class: 'pb-list' }, raceRow(x))).classList.add('p-sheet') },
      h('span', { class: 'p-tile-head' }, h('strong', {}, x.label)),
      h('span', { class: 'p-value big num' }, time(x.fastest)),
      h('span', { class: 'small p-gain' }, gain),
      h('span', { class: 'tiny muted' }, when(x.fastest) || 'entered by you'));
  };
  const bests = h('div', { class: 'stack' },
    h('div', { class: 'row card-head' }, h('h2', { class: 'grow section-title' }, 'Personal bests'), addBtn),
    addBox,
    r.races.length ? h('div', { class: 'p-grid' }, r.races.map(pbTile)) : h('p', { class: 'muted small' }, 'Run a 5K or farther outdoors, or add a record from before your watch, to see your bests here.'),
    r.races.some((x) => x.fastest.estimated) ? h('p', { class: 'muted tiny' }, '≈ is estimated from the average pace of a longer run.') : null);
  if (adding) { addBox.append(ownRecordsCard(c, { embedded: true, onSaved: () => viewRecords(c, { adding: true }) })); addBox.hidden = false; addBtn.setAttribute('aria-expanded', 'true'); }

  // Best efforts: the longest and biggest single workouts, as rows.
  const effort = (label, x, value, group = '') => (x ? h('a', { class: 'p-row', 'data-group': group, href: hrefOf(x), onclick: nav },
    h('span', { class: 'grow' }, h('strong', {}, label), h('span', { class: 'small muted' }, when(x))), h('strong', { class: 'p-row-value num' }, value)) : null);
  const LONGEST = { run: 'Longest run', ride: 'Longest ride', walk: 'Longest walk', hike: 'Longest hike', swim: 'Longest swim' };
  const distRow = (x) => effort(LONGEST[x.sport] || `Longest ${(c.sports[x.sport] || x.sport).toLowerCase()}`, x, c.fmtDist(x.value, x.sport === 'swim' ? 2 : 1), x.sport === 'run' ? 'run' : '');
  const first = ['run', 'ride', 'hike'].map((sport) => r.longest.find((x) => x.sport === sport)).filter(Boolean);
  const list = [...first.map(distRow), effort('Longest session', r.longestTime, c.fmtDuration(r.longestTime?.value || 0)), effort('Most climbing', r.mostClimb, c.fmtElev(r.mostClimb?.value)),
    ...r.longest.filter((x) => !first.includes(x)).map(distRow),
    effort('Longest strength session', r.longestStrength, c.fmtDuration(r.longestStrength?.value || 0), 'strength')].filter(Boolean);
  const SHORT_LIST = 5;
  const rows = h('div', { class: 'card p-list' }, list);
  let all = false;
  const showAll = h('button', { type: 'button', class: 'link-btn p-center', onclick: () => { all = true; pick('all'); } }, `Show all ${list.length}`);
  const efforts = h('div', { class: 'stack best-efforts' }, h('h2', { class: 'section-title' }, 'Best efforts'), list.length ? rows : null, list.length > SHORT_LIST ? showAll : null,
    h('p', { class: 'muted small' }, list.length ? 'Treadmill and other indoor cardio is left out.' : 'No records yet. Sync some workouts, or add your own records above.'));

  // Strength records: the top lifts with their heaviest set; each opens to all its records.
  const lb = c.mi();
  const weight = (kg) => `${Math.round(lb ? kg * 2.20462 : kg).toLocaleString('en-US')} ${lb ? 'lb' : 'kg'}`;
  const lift = (label, x, value) => (x ? h('li', {}, h('a', { href: hrefOf(x), onclick: nav },
    h('div', { class: 'grow' }, h('div', {}, label), h('div', { class: 'tiny muted' }, when(x))), h('strong', { class: 'num' }, value), chev())) : null);
  const SHOWN = 3;
  const liftRow = (x) => {
    const top = x.heaviest ? ['Heaviest', x.heaviest, `${weight(x.heaviest.value)} × ${x.heaviest.reps}`] : x.reps ? ['Most reps', x.reps, count(x.reps.value, 'rep')] : null;
    return h('details', { class: 'lift-row' },
      h('summary', {}, h('span', { class: 'name grow' }, h('strong', {}, x.exercise), top?.[1].date ? h('span', { class: 'tiny muted' }, `${top[0]} · ${shortDay(top[1].date)}`) : null), h('strong', { class: 'num' }, top ? top[2] : '')),
      h('ul', { class: 'dash-records' },
        lift('Heaviest', x.heaviest, x.heaviest ? `${weight(x.heaviest.value)} × ${x.heaviest.reps}` : ''),
        lift('One-rep max', x.oneRm, x.oneRm ? `${x.oneRm.estimated ? '≈' : ''}${weight(x.oneRm.value)}` : ''),
        lift('Most volume', x.volume, x.volume ? weight(x.volume.value) : ''),
        lift('Most reps', x.reps, x.reps ? count(x.reps.value, 'rep') : '')),
      x.sessions ? h('div', { class: 'tiny muted' }, count(x.sessions, 'session')) : null);
  };
  const rest = d.lifts.slice(SHOWN);
  const more = rest.length ? h('button', { type: 'button', class: 'wide-btn', onclick: () => more.replaceWith(...rest.map(liftRow)) }, `Show all ${count(d.lifts.length, 'lift')}`) : null;
  const lifts = d.lifts.length ? h('div', { class: 'card stack lift-records' }, h('h2', {}, 'Strength records'),
    h('div', {}, d.lifts.slice(0, SHOWN).map(liftRow), more),
    h('p', { class: 'muted tiny' }, 'Tap a lift for its records. ≈ is estimated from sets of up to 12 reps; volume is sets × reps × weight in one session.'))
    : h('div', { class: 'card stack' }, h('h2', {}, 'Strength records'), h('p', { class: 'muted small' }, 'Sync a strength workout from Garmin, or log your lifts, to see records for each exercise.'), h('div', {}, h('a', { href: '/strength', onclick: nav }, 'Open the strength log')));

  // Achievements: one row with the count and the latest; it opens to every medal and what is coming up.
  const earned = d.achievements.filter((a) => a.date).sort((a, b) => a.date.localeCompare(b.date));
  const coming = d.achievements.filter((a) => !a.date && a.progress > 0).sort((a, b) => b.progress - a.progress).slice(0, 4);
  const sum = achievementSummary(d.achievements);
  const game = c.settings?.().game !== false;
  const panel = h('div', { class: 'stack ach-panel', hidden: true },
    earned.length ? h('div', { class: 'badges' }, [...earned].reverse().map((a) => h(a.id ? 'a' : 'div', { class: 'medal', href: a.id ? `/activities/${a.id}` : null, onclick: a.id ? nav : null }, h('span', { 'aria-hidden': 'true' }, '🏅'), h('strong', {}, a.title), h('span', { class: 'small muted' }, c.fmtDate(a.date))))) : null,
    coming.length ? [h('h3', {}, 'Coming up'), coming.map((a) => h('div', { class: 'goal' }, h('div', { class: 'small' }, `${a.title} · ${Math.floor(a.progress * 100)}%`), h('div', { class: 'progress' }, h('div', { style: `width:${Math.min(100, a.progress * 100).toFixed(1)}%` }))))] : null,
    game ? h('a', { class: 'small', href: '/journey', onclick: nav }, 'Levels, badges and quests are in Journey ›') : null);
  const achRow = h('button', { type: 'button', class: 'ach-row', 'aria-expanded': 'false', 'aria-controls': 'achievements-list', onclick: () => {
    panel.hidden = !panel.hidden;
    achRow.setAttribute('aria-expanded', String(!panel.hidden));
  } }, h('span', { class: 'ach-icon' }, svgIcon(TROPHY, 'ico')),
  h('span', { class: 'grow' }, h('strong', {}, `Achievements · ${sum.count}`), h('span', { class: 'small muted' }, sum.latest ? `Latest: ${sum.latest.title}` : 'Your first workout earns the first one')), chev());
  panel.id = 'achievements-list';
  const achievements = h('div', { class: 'card stack achievements', id: 'achievements' }, achRow, panel);
  if (location.hash === '#achievements') { panel.hidden = false; achRow.setAttribute('aria-expanded', 'true'); }

  // Routes you keep repeating, as rows that open the best time on each.
  const routes = h('div', { class: 'stack' });
  const rate = (sport, perKm) => (sport === 'ride' ? `${((3600 / perKm) / (lb ? 1.609344 : 1)).toFixed(1)} ${lb ? 'mph' : 'km/h'}` : `${clock(lb ? perKm * 1.609344 : perKm)} /${lb ? 'mi' : 'km'}`);
  const routeRow = (x) => h('a', { class: 'p-row', href: `/activities/${x.best_id}`, onclick: nav },
    h('span', { class: 'grow' }, h('strong', {}, x.name && x.name !== c.sports[x.sport] ? x.name : `${c.fmtDist(x.distance_m, 1)} ${(c.sports[x.sport] || x.sport).toLowerCase()}`), h('span', { class: 'small muted' }, `${count(x.count, 'time')}, last ${shortDay(x.last_date)}`)),
    h('strong', { class: 'p-row-value num' }, rate(x.sport, x.best_pace_s_per_km)));
  c.api('/api/routes').then(({ routes: found }) => {
    if (!found.length) return;
    const box = h('div', { class: 'card p-list' }, found.slice(0, SHOWN).map(routeRow));
    const moreRoutes = found.length > SHOWN ? h('button', { type: 'button', class: 'link-btn p-center', onclick: () => { box.append(...found.slice(SHOWN).map(routeRow)); moreRoutes.remove(); } }, `Show all ${count(found.length, 'route')}`) : null;
    c.fill(routes, h('h2', { class: 'section-title' }, 'Routes you repeat'), box, moreRoutes);
  }).catch(() => { /* optional */ });

  // Each part says which choices of the switch it belongs to. Best efforts filter row by row.
  const part = (group, el) => { el.dataset.group = group; return el; };
  const parts = [part('run', bests), efforts, part('strength', lifts), part('', routes), part('', achievements)];
  const choices = [['all', 'All'], ['run', 'Running'], ['strength', 'Strength']];
  const buttons = choices.map(([key, label]) => h('button', { type: 'button', onclick: () => pick(key) }, label));
  const pick = (key) => {
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(choices[i][0] === key)));
    // Strength records sit under Strength only.
    for (const el of parts) if (el !== efforts) el.hidden = el.dataset.group === 'strength' ? key !== 'strength' : key !== 'all' && el.dataset.group !== key;
    let shown = 0;
    list.forEach((row, i) => { row.hidden = key === 'all' ? !all && i >= SHORT_LIST : row.dataset.group !== key; shown += row.hidden ? 0 : 1; });
    showAll.hidden = all || key !== 'all';
    rows.hidden = !shown;
    efforts.hidden = !shown && key !== 'all';
  };
  pick('all');
  c.fill(body, h('div', { class: 'switch p-chips', role: 'group', 'aria-label': 'Show records for' }, buttons), parts);
}
