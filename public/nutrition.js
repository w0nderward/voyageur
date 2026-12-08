import { skeleton } from './skeleton.js';
import { healthTabs } from './wellbeing.js';
// Food eaten each day (from Apple Health, MyFitnessPal and the like), against an estimate of what was burned.

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const num = (v) => Math.round(v).toLocaleString('en-US');
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const hm = (s) => `${Math.floor(s / 3600)}h ${pad(Math.floor((s % 3600) / 60))}m`;

const SHORTCUT_PROMPT = 'Add Dietary Energy, Protein, Carbohydrates and Total Fat to the Shortcut. For each, Find Health Samples from the last 7 days, then add them to a "nutrition" list with date, type and value, and send it with the rest.';

function empty(c) {
  const { h } = c;
  return h('div', { class: 'card stack' }, h('h2', {}, 'No food logged yet'),
    h('p', { class: 'muted' }, 'Voyageur reads what your food app writes into Apple Health. MyFitnessPal, Cronometer and Lose It can all do that: switch on Health sharing for nutrition in the food app, then add it to your Voyageur Shortcut.'),
    h('p', { class: 'small' }, 'In the Shortcuts app, open your Voyageur shortcut and use Describe a change with:'),
    h('p', { class: 'card inset small' }, SHORTCUT_PROMPT),
    h('p', { class: 'tiny muted' }, 'Each sample is added into its day, so meals logged all day add up. The shortcut sends them in a list called nutrition, each with a date, a type (Dietary Energy, Protein, Carbohydrates, Total Fat or Fiber) and a value.'));
}

function tiles(c, d) {
  const { h } = c;
  const food = d.days.filter((x) => x.intake_kcal !== null);
  const week = food.filter((x) => x.date > d.days.at(-8)?.date);
  const today = d.days.at(-1);
  const tile = (title, value, sub, share, tone) => h('div', { class: 'score-tile' }, h('div', { class: 'tiny muted' }, title), h('div', { class: 'score-value' }, value),
    share == null ? null : h('div', { class: `meter ${tone || ''}`, role: 'presentation' }, h('i', { style: `width:${Math.round(Math.min(1, Math.max(0, share)) * 100)}%` })), h('div', { class: 'tiny muted' }, sub));
  const wAvg = (k) => avg(week.map((x) => x[k]).filter((v) => v !== null));
  const kcal = wAvg('intake_kcal');
  const burn = avg(d.days.slice(-7).map((x) => x.out_kcal).filter((v) => v !== null));
  const protein = wAvg('protein_g');
  return h('div', { class: 'score-tiles' },
    tile('Today', today.intake_kcal === null ? 'Not yet' : num(today.intake_kcal), today.intake_kcal === null ? 'Nothing logged today' : `calories${today.out_kcal ? ` of about ${num(today.out_kcal)} burned` : ''}`, today.intake_kcal !== null && today.out_kcal ? today.intake_kcal / today.out_kcal : null),
    tile('7 day average', kcal === null ? '–' : num(kcal), burn ? `calories a day, about ${num(burn)} burned` : 'calories a day'),
    tile('Protein', protein === null ? '–' : `${Math.round(protein)} g`, protein !== null && d.weightKg ? `${(protein / d.weightKg).toFixed(1)} g per kg a day` : 'a day, 7 day average'),
    tile('Carbs', wAvg('carbs_g') === null ? '–' : `${Math.round(wAvg('carbs_g'))} g`, d.weightKg && wAvg('carbs_g') ? `${(wAvg('carbs_g') / d.weightKg).toFixed(1)} g per kg a day` : 'a day, 7 day average'),
    tile('Fat', wAvg('fat_g') === null ? '–' : `${Math.round(wAvg('fat_g'))} g`, 'a day, 7 day average'));
}

function split(c, d) {
  const { h } = c;
  const week = d.days.slice(-7).filter((x) => x.protein_g !== null && x.carbs_g !== null && x.fat_g !== null);
  if (!week.length) return null;
  const a = (k) => avg(week.map((x) => x[k]));
  const parts = [['Carbs', a('carbs_g') * 4], ['Protein', a('protein_g') * 4], ['Fat', a('fat_g') * 9]];
  const total = parts.reduce((t, [, v]) => t + v, 0);
  return h('div', { class: 'card stack' }, h('h2', {}, 'Where the calories come from'),
    h('p', { class: 'small muted' }, `Average of the last ${week.length} ${week.length === 1 ? 'day' : 'days'} with all three logged. Carbs and protein count 4 calories a gram, fat 9.`),
    parts.map(([label, v]) => h('div', { class: 'stack tight' }, h('div', { class: 'row between small' }, h('span', {}, label), h('span', { class: 'muted' }, `${Math.round((v / total) * 100)}% · ${num(v)} cal`)),
      h('div', { class: 'meter', role: 'presentation' }, h('i', { style: `width:${Math.round((v / total) * 100)}%` })))));
}

function inOut(c, d) {
  const { h } = c;
  const rows = d.days.slice(-7).reverse();
  if (d.restingKcal === null) return h('div', { class: 'card stack' }, h('h2', {}, 'Calories in and out'),
    h('p', { class: 'muted' }, 'To estimate what you burn, Voyageur needs your weight, height, sex and birthday. Add them in Profile and this fills in.'),
    h('a', { href: '/profile', onclick: c.nav }, 'Open Profile'));
  const diff = (x) => (x.intake_kcal === null || x.date === rows[0].date && x.date === d.days.at(-1).date ? null : x.intake_kcal - x.out_kcal); // today is not finished
  return h('div', { class: 'card stack' }, h('h2', {}, 'Calories in and out'),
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
  const eaten = h('div', { class: 'card stack' }, h('h2', {}, 'Calories eaten'), draw('intake_kcal', 'Calories', 150));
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
  return [eaten, h('div', { class: 'card stack' }, h('h2', {}, 'Protein, carbs and fat'), tabs, chart)];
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

export async function viewNutrition(c) {
  const { h } = c;
  const body = h('div', { class: 'stack page-stack narrow' }, skeleton(h, 'page'));
  c.shell(h('div', {}, h('h1', {}, 'Nutrition'), healthTabs(c, '/nutrition'), body));
  let d;
  try { d = await c.api(`/api/nutrition?today=${localDate()}&days=365`); } catch (e) { return c.showError(body, e); }
  if (!d.hasFood) return c.fill(body, empty(c));
  c.fill(body, tiles(c, d), split(c, d), inOut(c, d), ...charts(c, d), fuel(c, d),
    h('p', { class: 'tiny muted' }, 'Food comes from Apple Health. Days with nothing logged are left blank, not counted as zero.'));
}
