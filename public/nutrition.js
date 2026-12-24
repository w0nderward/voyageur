import { drawArc, toneColor } from './arc.js';
import { skeleton } from './skeleton.js';
import { openModal, tappable } from './scores.js';
// Food eaten each day (from Apple Health, MyFitnessPal and the like), against an estimate of what was burned.

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const num = (v) => Math.round(v).toLocaleString('en-US');
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const hm = (s) => `${Math.floor(s / 3600)}h ${pad(Math.floor((s % 3600) / 60))}m`;


function empty(c) {
  const { h, nav } = c;
  return h('div', { class: 'card stack' }, h('h2', {}, 'No food logged yet'),
    h('p', { class: 'muted' }, 'Voyageur reads what your food app writes into Apple Health. MyFitnessPal, Cronometer and Lose It can all do that: switch on Health sharing for nutrition in the food app first.'),
    h('p', {}, 'Then get it here with Health Auto Export: in its Health Metrics automation, add Dietary Energy, Protein, Carbohydrates, Total Fat and Fiber, set the period to the previous 7 days and group by day.'),
    h('div', { class: 'row' }, h('a', { class: 'btn', href: '/connections?c=apple', onclick: nav }, 'Set it up in Connections')),
    h('p', { class: 'tiny muted' }, 'Each sample is added into its day, so meals logged all day add up. Connections also has the steps for the iOS Shortcut if you prefer that.'));
}

function split(c, d) {
  const { h } = c;
  const week = d.days.slice(-7).filter((x) => x.protein_g !== null && x.carbs_g !== null && x.fat_g !== null);
  if (!week.length) return null;
  const a = (k) => avg(week.map((x) => x[k]));
  const parts = [['Carbs', a('carbs_g') * 4], ['Protein', a('protein_g') * 4], ['Fat', a('fat_g') * 9]];
  const total = parts.reduce((t, [, v]) => t + v, 0);
  return h('div', { class: 'stack' }, h('h3', {}, 'Where the calories come from'),
    h('p', { class: 'small muted' }, `Average of the last ${week.length} ${week.length === 1 ? 'day' : 'days'} with all three logged. Carbs and protein count 4 calories a gram, fat 9.`),
    parts.map(([label, v]) => h('div', { class: 'stack tight' }, h('div', { class: 'row between small' }, h('span', {}, label), h('span', { class: 'muted' }, `${Math.round((v / total) * 100)}% · ${num(v)} cal`)),
      h('div', { class: 'meter', role: 'presentation' }, h('i', { style: `width:${Math.round((v / total) * 100)}%` })))));
}

function inOut(c, d) {
  const { h } = c;
  const rows = d.days.slice(-7).reverse();
  if (d.restingKcal === null) return h('div', { class: 'stack' }, h('h3', {}, 'Calories in and out'),
    h('p', { class: 'muted' }, 'To estimate what you burn, Voyageur needs your weight, height, sex and birthday. Add them in Profile and this fills in.'),
    h('a', { href: '/profile', onclick: c.nav }, 'Open Profile'));
  const diff = (x) => (x.intake_kcal === null || x.date === rows[0].date && x.date === d.days.at(-1).date ? null : x.intake_kcal - x.out_kcal); // today is not finished
  return h('div', { class: 'stack' }, h('h3', {}, 'Calories in and out'),
    h('p', { class: 'small muted' }, `Burned is an estimate: about ${num(d.restingKcal)} a day at rest from your weight, height, age and sex, plus the calories your workouts recorded. Daily steps are not added on top. Treat it as a guide, not a measurement.`),
    h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Day'), h('th', { class: 'r' }, 'Eaten'), h('th', { class: 'r' }, 'Burned'), h('th', { class: 'r' }, 'Difference'))),
      h('tbody', {}, rows.map((x) => { const df = diff(x); return h('tr', {}, h('td', {}, c.fmtDate(x.date)), h('td', { class: 'r' }, x.intake_kcal === null ? '–' : num(x.intake_kcal)),
        h('td', { class: 'r muted' }, num(x.out_kcal)), h('td', { class: 'r nowrap' }, df === null ? (x.intake_kcal !== null ? 'so far' : '–') : `${df > 0 ? '+' : df < 0 ? '−' : ''}${num(Math.abs(df))}`)); })))));
}

// A label under every bar would run together, so only every fortnight gets one.
const sparse = (pts) => pts.map((x, i) => (i % 14 === 0 ? x.date.slice(5) : ''));

function charts(c, d) {
  const { h } = c;
  const draw = (key, unit, height) => {
    const pts = d.days.filter((x) => x[key] !== null);
    if (pts.length < 2) return h('p', { class: 'muted small' }, 'Not enough days yet.');
    return c.barChart(pts.map((x) => x[key]), { dates: pts.map((x) => x.date), labels: sparse(pts), height, x: 'Day', y: unit === 'Calories' ? 'Calories' : 'Grams', describe: (i) => `${c.fmtDate(pts[i].date)}: ${num(pts[i][key])} ${unit === 'Calories' ? 'calories' : 'g'}` });
  };
  const eaten = h('div', { class: 'stack' }, h('h3', {}, 'Calories eaten'), draw('intake_kcal', 'Calories', 150));
  const MACROS = [['protein_g', 'Protein'], ['carbs_g', 'Carbs'], ['fat_g', 'Fat'], ['fiber_g', 'Fiber']].filter(([k]) => d.days.some((x) => x[k] !== null));
  if (!MACROS.length) return [eaten];
  let cur = MACROS[0][0];
  const chart = h('div', {});
  const tabs = h('nav', { class: 'subtabs small-tabs', 'aria-label': 'Nutrient' });
  const paint = () => {
    tabs.replaceChildren(...MACROS.map(([k, label]) => h('a', { href: '#', 'aria-current': k === cur ? 'page' : null, onclick: (e) => { e.preventDefault(); cur = k; paint(); } }, label)));
    chart.replaceChildren(draw(cur, 'Grams', 150));
  };
  paint();
  return [eaten, h('div', { class: 'stack' }, h('h3', {}, 'Protein, carbs and fat'), tabs, chart)];
}

function fuel(c, d) {
  const { h } = c;
  if (!d.fueling.length) return null;
  const g = (v) => (v === null || v === undefined ? '–' : `${Math.round(v)} g`);
  const kg = (v) => (v === null || v === undefined ? '' : ` (${v} g/kg)`);
  return h('div', { class: 'card stack' }, h('h2', {}, 'Fueling your long runs'),
    h('p', { class: 'small muted' }, 'Runs of 90 minutes or more, with what you ate around them. Runners aiming for a long effort often target roughly 6 to 10 g of carbs per kg of body weight the day before, and 1.2 to 2 g of protein per kg a day for recovery. These are common sports nutrition guidelines, not advice for you in particular.'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Run'), h('th', { class: 'r' }, 'Carbs the day before'), h('th', { class: 'r hide-sm' }, 'Eaten that day'), h('th', { class: 'r' }, 'Protein the next day'))),
      h('tbody', {}, d.fueling.map((r) => h('tr', {},
        h('td', {}, h('a', { href: `/activities/${r.id}`, onclick: c.nav }, `${c.fmtDate(r.date)} · ${c.fmtDist(r.distance_m, 1)}`), h('div', { class: 'tiny muted' }, hm(r.duration_s))),
        h('td', { class: 'r nowrap' }, g(r.before.carbs_g), kg(r.before.carbs_per_kg)),
        h('td', { class: 'r hide-sm nowrap' }, r.day.kcal === null ? '–' : `${num(r.day.kcal)} cal`),
        h('td', { class: 'r nowrap' }, r.after ? [g(r.after.protein_g), kg(r.after.protein_per_kg)] : 'Not yet')))))));
}

// ---------------------------------------------------------------- the screen
export const MACRO = [['fat_g', 'Fat', 'fat', 9], ['carbs_g', 'Carbs', 'carbs', 4], ['protein_g', 'Protein', 'protein', 4]];

// What each day is measured against: your own goals from Profile, else sensible defaults from your weight and burn.
export function targetsFor(d, day) {
  const g = d.goals || {};
  const kcal = g.calorieGoal ?? day?.out_kcal ?? null;
  const protein = g.proteinGoalG ?? (d.weightKg ? Math.round(d.weightKg * 1.6) : kcal ? Math.round((kcal * 0.25) / 4) : null);
  const fat = g.fatGoalG ?? (kcal ? Math.round((kcal * 0.3) / 9) : null);
  const carbs = g.carbsGoalG ?? (kcal && protein !== null && fat !== null ? Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4)) : null);
  return { kcal, fat_g: fat, carbs_g: carbs, protein_g: protein, own: { kcal: g.calorieGoal != null } };
}

export const dialSvg = (frac, over) => {
  const cx = 150; const cy = 105; const r = 84; const n = 72; let out = '';
  for (let i = 0; i < n; i++) {
    const a = ((-210 + i * (240 / (n - 1))) * Math.PI) / 180;
    out += `<line class="nd-tick${frac > 0 && i / (n - 1) <= frac ? ` on${over ? ' over' : ''}` : ''}" x1="${(cx + Math.cos(a) * (r - 10)).toFixed(1)}" y1="${(cy + Math.sin(a) * (r - 10)).toFixed(1)}" x2="${(cx + Math.cos(a) * r).toFixed(1)}" y2="${(cy + Math.sin(a) * r).toFixed(1)}"/>`;
  }
  return `<svg viewBox="0 0 300 175" aria-hidden="true">${out}</svg>`;
};
const miniRing = (frac, cls) => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 22 22', width: 34, height: 34, class: `macro-ring ${cls}`, 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const track = document.createElementNS(ns, 'circle');
  for (const [k, v] of Object.entries({ class: 'nm-track', cx: 11, cy: 11, r: 8.5 })) track.setAttribute(k, v);
  svg.append(track);
  drawArc(svg, { mid: 11, rad: 8.5, width: 3.6, frac: Math.min(1, frac), color: toneColor, detail: 30 });
  return svg;
};
export const dots = (frac, cls) => {
  let out = '';
  const fill = Math.round(Math.min(1, frac) * 80);
  for (let k = 0; k < 80; k++) out += `<circle class="nd-dot ${cls}${k < fill ? ' on' : ''}" cx="${(k % 10) * 10 + 5}" cy="${(7 - Math.floor(k / 10)) * 10 + 5}" r="3.2"/>`;
  return `<svg viewBox="0 0 100 80" aria-hidden="true">${out}</svg>`;
};
export const html = (h, tag, cls, markup) => { const el = h(tag, { class: cls }); el.innerHTML = markup; return el; };

export async function viewNutrition(c) {
  const { h } = c;
  const body = h('div', { class: 'stack page-stack nut-page' }, skeleton(h, 'page'));
  c.shell(h('div', {}, h('h1', {}, 'Nutrition'), body));
  let d;
  try { d = await c.api(`/api/nutrition?today=${localDate()}&days=365`); } catch (e) { return c.showError(body, e); }
  if (!d.hasFood) return c.fill(body, empty(c));
  const today = localDate();
  const first = d.days.find((x) => x.intake_kcal !== null)?.date || d.days[0].date;
  let date = today;
  const sign = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${num(Math.abs(v))}`;
  const pop = (id, title, ...kids) => openModal(c, id, title, ...kids);

  const paint = () => {
    const i = d.days.findIndex((x) => x.date === date);
    const day = d.days[i] || { date };
    const logged = day.intake_kcal !== null;
    const t = targetsFor(d, day);
    const eaten = day.intake_kcal ?? 0;
    const over = t.kcal ? eaten > t.kcal : false;
    const go = (to) => { if (to > today || to < d.days[0].date) return; date = to; paint(); };
    const shiftDay = (n) => new Date(new Date(`${date}T12:00:00`).getTime() + n * 86400000).toLocaleDateString('en-CA');

    const nav = h('div', { class: 'nut-nav' },
      h('button', { type: 'button', class: 'quiet', 'aria-label': 'Previous day', disabled: date <= d.days[0].date, onclick: () => go(shiftDay(-1)) }, '‹'),
      h('strong', {}, date === today ? `Today, ${c.fmtDate(date)}` : c.fmtDate(date)),
      h('button', { type: 'button', class: 'quiet', 'aria-label': 'Next day', disabled: date >= today, onclick: () => go(shiftDay(1)) }, '›'));

    // Calorie dial.
    const frac = t.kcal ? eaten / t.kcal : 0;
    const dial = tappable(h('div', { class: 'card nut-dial dk dk-teal' },
      html(h, 'div', 'nd-svg', dialSvg(Math.min(1, frac), over)),
      h('div', { class: 'nd-center' }, h('div', { class: 'nd-big' }, logged ? num(eaten) : '–'), h('div', { class: 'small muted' }, logged ? 'calories eaten' : 'nothing logged')),
      h('div', { class: 'nd-foot small' }, t.kcal ? h('span', {}, over ? `${num(eaten - t.kcal)} over` : `${num(t.kcal - eaten)} left`) : h('a', { href: '/profile?tab=goals', onclick: c.nav }, 'Set a calorie goal ›'), h('span', { class: 'muted' }, t.kcal ? `${t.own.kcal ? 'goal' : 'burned about'} ${num(t.kcal)}` : ''))),
    'Calories', () => pop('nut-cal', 'Calories', h('div', { class: 'trends-big' }, logged ? `${num(eaten)} eaten` : 'Nothing logged'),
      h('table', { class: 'list small' }, h('tbody', {},
        [['Eaten', logged ? num(eaten) : '–'], ['Goal', t.own.kcal ? num(t.kcal) : 'Not set'], ['Burned (estimate)', day.out_kcal ? num(day.out_kcal) : '–'], ['At rest', d.restingKcal ? num(d.restingKcal) : '–'], ['Workouts', num(day.active_kcal || 0)]]
          .map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', { class: 'r' }, v))))),
      h('p', { class: 'small muted' }, t.own.kcal ? 'Your calorie goal from Profile → Goals.' : 'With no goal set, the target is what you are estimated to burn. Set one in Profile → Goals.'),
      h('a', { href: '/profile?tab=goals', onclick: (e) => { document.querySelector('dialog[open]')?.close(); c.nav(e); } }, 'Set nutrition goals →')), 'where these numbers come from');

    // Macro goal cards.
    const left = (k, v) => (t[k] === null || t[k] === undefined ? (v === null || v === undefined ? '–' : `${Math.round(v)} g eaten`) : t[k] - (v ?? 0) >= 0 ? `${Math.round(t[k] - (v ?? 0))} g left` : `${Math.round((v ?? 0) - t[k])} g over`);
    const macroDetail = (k, label) => () => pop(`nut-${k}`, label, h('div', { class: 'trends-big' }, day[k] === null ? '–' : `${Math.round(day[k])} g`),
      h('p', { class: 'muted' }, t[k] === null ? 'No target yet. Set one in Profile → Goals.' : `Target ${t[k]} g. ${left(k, day[k])}.`),
      d.weightKg && day[k] !== null ? h('p', { class: 'small' }, `${(day[k] / d.weightKg).toFixed(1)} g per kg of body weight.`) : null,
      day[k] !== null && day.intake_kcal ? h('p', { class: 'small' }, `${Math.round(((day[k] * MACRO.find((m) => m[0] === k)[3]) / day.intake_kcal) * 100)}% of the day’s calories.`) : null,
      ...charts(c, d).slice(1));
    const goals = h('div', { class: 'card stack pastel-1' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Goals'), h('a', { class: 'small', href: '/profile?tab=goals', onclick: c.nav }, 'Edit ›')),
      h('div', { class: 'nut-macros' }, MACRO.map(([k, label, cls]) => tappable(h('div', { class: 'nut-macro' }, h('span', { class: 'nm-ring' }, miniRing(t[k] ? (day[k] ?? 0) / t[k] : 0, cls)), h('div', { class: 'small muted' }, label), h('strong', {}, logged ? left(k, day[k]) : '–')),
        label, macroDetail(k, label), 'more detail'))));

    // Dot grids, in grams or as a share of calories.
    let unit = 'g';
    const detailsBody = h('div', { class: 'nut-dots' });
    const drawDots = () => detailsBody.replaceChildren(...MACRO.map(([k, label, cls, kc]) => {
      const share = day.intake_kcal ? ((day[k] ?? 0) * kc) / day.intake_kcal : 0;
      return tappable(h('div', { class: 'nut-dotcol' }, html(h, 'div', '', dots(t[k] ? (day[k] ?? 0) / t[k] : 0, cls)),
        h('strong', {}, day[k] === null ? '–' : unit === 'g' ? `${Math.round(day[k] * 10) / 10} g` : `${Math.round(share * 100)}%`), h('div', { class: `small nm-label ${cls}` }, label)), label, macroDetail(k, label), 'more detail');
    }));
    drawDots();
    const toggle = h('div', { class: 'switch', role: 'group', 'aria-label': 'Units' }, ['g', '%'].map((u) => h('button', { type: 'button', 'aria-pressed': String(u === unit), onclick: (e) => { unit = u; drawDots(); toggle.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === u))); } }, u)));
    const details = h('div', { class: 'card stack' }, h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Nutritional details'), toggle), detailsBody,
      day.fiber_g !== null ? h('p', { class: 'small muted' }, `Fiber ${Math.round(day.fiber_g)} g`) : null);

    // Net energy.
    const net = logged && day.out_kcal ? day.eaten_net ?? eaten - day.out_kcal : null;
    const scale = net === null ? 1700 : Math.max(1700, Math.ceil(Math.abs(net) / 850) * 850);
    const pos = net === null ? 50 : 50 + Math.max(-1, Math.min(1, net / scale)) * 50;
    const netCard = tappable(h('div', { class: 'card stack pastel-3' }, h('div', { class: 'row between' }, h('div', {}, h('div', { class: 'tiny muted' }, 'Net energy'), h('div', { class: 'trends-big' }, net === null ? '–' : `${sign(net)} kcal`)),
      h('div', { class: 'small muted nut-inout' }, h('span', {}, `Burned ${day.out_kcal ? num(day.out_kcal) : '–'}`), h('span', {}, `Eaten ${logged ? num(eaten) : '–'}`))),
      h('div', { class: 'nut-net', role: 'img', 'aria-label': net === null ? 'No net energy yet' : `Net energy ${sign(net)} calories` }, (() => { const i = h('i'); i.style.left = `${pos}%`; return i; })()),
      h('div', { class: 'nut-scale tiny muted' }, [-scale, -scale / 2, 0, scale / 2, scale].map((v) => h('span', {}, v === 0 ? '0' : `${v < 0 ? '−' : ''}${Math.abs(v) >= 1000 ? `${Math.round(Math.abs(v) / 100) / 10}k` : Math.round(Math.abs(v))}`))),
      date === today ? h('p', { class: 'tiny muted' }, 'Today is not finished, so this moves as you eat and move.') : null),
    'Net energy', () => pop('nut-net', 'Calories in and out', inOut(c, d)), 'the last 7 days');

    // Trends.
    const last7 = d.days.filter((x) => x.date <= date).slice(-7);
    const avgOf = (k) => avg(last7.map((x) => x[k]).filter((v) => v !== null));
    const barsMini = (vals, cls) => { const mx = Math.max(...vals.map((v) => Math.abs(v ?? 0)), 1); return h('div', { class: `nut-bars ${cls || ''}`, 'aria-hidden': 'true' }, vals.map((v) => { const i = h('i', { class: v === null ? 'nb-none' : '' }); i.style.height = `${Math.max(6, Math.round((Math.abs(v ?? 0) / mx) * 100))}%`; return i; })); };
    const avgKcal = avgOf('intake_kcal');
    const grams = (k) => avgOf(k) ?? 0;
    const totalG = grams('protein_g') + grams('carbs_g') + grams('fat_g');
    const nets = last7.map((x) => (x.intake_kcal !== null && x.out_kcal && x.date !== today ? x.intake_kcal - x.out_kcal : null));
    const netAvg = avg(nets.filter((v) => v !== null));
    const trend = (title, value, sub, art, open, hint) => tappable(h('div', { class: `card nut-trend pastel-${title.startsWith('Calories') ? 2 : title.startsWith('Macro') ? 1 : 3}` }, h('div', {}, h('div', { class: 'tiny muted' }, title), h('div', { class: 'trends-big' }, value), h('div', { class: 'small muted' }, sub)), art), title, open, hint);
    const trends = [
      trend('Calories eaten', avgKcal === null ? '–' : num(avgKcal), '7 day average', barsMini(last7.map((x) => x.intake_kcal)), () => pop('nut-t1', 'Calories eaten', ...charts(c, d).slice(0, 1)), 'the full history'),
      trend('Macro balance', totalG ? `${Math.round(totalG)} g` : '–', totalG ? `${Math.round((grams('carbs_g') / totalG) * 100)}% carbs · ${Math.round((grams('protein_g') / totalG) * 100)}% protein · ${Math.round((grams('fat_g') / totalG) * 100)}% fat` : 'a day, 7 day average',
        h('div', { class: 'nut-stack' }, MACRO.map(([k, , cls]) => { const i = h('i', { class: cls }); i.style.flex = String(Math.max(1, Math.round(grams(k)))); return i; })), () => pop('nut-t2', 'Macro balance', split(c, d) || h('p', { class: 'muted' }, 'Log protein, carbs and fat to see this.'), ...charts(c, d).slice(1)), 'how your macros split'),
      trend('Net energy', netAvg === null ? '–' : `${sign(netAvg)} kcal`, netAvg === null ? 'needs weight, height, sex and birthday' : netAvg < 0 ? 'Deficit' : 'Surplus', barsMini(nets, 'net'), () => pop('nut-t3', 'Calories in and out', inOut(c, d)), 'the last 7 days'),
    ];
    c.fill(body, nav, logged ? null : h('div', { class: 'notice' }, 'Nothing logged for this day.'), dial, goals, details, netCard,
      h('h2', { class: 'nut-title' }, 'Trends'), ...trends, fuel(c, d),
      h('p', { class: 'tiny muted' }, 'Food comes from Apple Health. Days with nothing logged are left blank, not counted as zero.'));
  };
  paint();
}

// Today's food on the Today page: calories against the target, and protein, carbs and fat as dot grids.
export function nutritionCard(c) {
  const { h } = c;
  const box = h('div');
  c.api(`/api/nutrition?today=${localDate()}&days=7`).then((d) => {
    const day = d.days.find((x) => x.date === localDate());
    if (!d.hasFood) return;
    if (!day || day.intake_kcal === null) {
      const empty = h('div', { class: 'card nutcard' }, h('div', { class: 'row' }, h('h3', { class: 'grow' }, 'Today’s food'), h('span', { class: 'muted' }, '›')),
        h('p', { class: 'muted small' }, 'No food logged yet today.'));
      return c.fill(box, h('h2', { class: 'section-title' }, 'Nutrition'), tappable(empty, 'Nutrition', () => c.go('/nutrition'), 'the nutrition page'));
    }
    const t = targetsFor(d, day);
    const frac = t.kcal ? day.intake_kcal / t.kcal : 0;
    const card = h('div', { class: 'card nutcard' },
      h('div', { class: 'row' }, h('h3', { class: 'grow' }, 'Today’s food'), h('span', { class: 'muted' }, '›')),
      h('div', { class: 'nutcard-body' },
        h('div', { class: 'nutcard-dial' }, html(h, 'div', 'nd-svg', dialSvg(Math.min(1, frac), t.kcal ? day.intake_kcal > t.kcal : false)),
          h('div', { class: 'nutcard-kcal' }, h('strong', {}, num(day.intake_kcal)), h('div', { class: 'tiny muted' }, t.kcal ? `of ${num(t.kcal)} cal` : 'calories'))),
        h('div', { class: 'nutcard-dots' }, MACRO.slice().reverse().map(([k, label, cls]) => h('div', { class: 'nut-dotcol' }, h('strong', { class: `nm-label ${cls}` }, day[k] === null ? '–' : `${Math.round(day[k])} g`), html(h, 'div', '', dots(t[k] ? (day[k] ?? 0) / t[k] : 0, cls)), h('div', { class: 'tiny muted' }, label))))));
    c.fill(box, h('h2', { class: 'section-title' }, 'Nutrition'), tappable(card, 'Nutrition', () => c.go('/nutrition'), 'the nutrition page'));
  }).catch(() => { /* optional */ });
  return box;
}
