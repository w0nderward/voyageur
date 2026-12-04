// Readiness, "on this day", fitness and fatigue, weight goal and heart rate zones.
const NS = 'http://www.w3.org/2000/svg';
const LEVEL = { good: ['ok', 'Ready'], fair: ['', 'Fair'], low: ['err', 'Take it easy'] };
const ZONES = ['Zone 1 · very easy', 'Zone 2 · easy', 'Zone 3 · moderate', 'Zone 4 · hard', 'Zone 5 · maximum'];
const hm = (v) => `${Math.floor(v / 3600)}h ${String(Math.floor((v % 3600) / 60)).padStart(2, '0')}m`;
const PART = {
  sleep: ['Sleep', hm], resting_hr: ['Resting heart rate', (v) => `${Math.round(v)} bpm`], hrv: ['HRV', (v) => `${Math.round(v)} ms`], load: ['Training, 7 days', hm],
};

export function readinessCard(c, r) {
  if (!r) return null;
  const { h } = c;
  const [cls, label] = LEVEL[r.level];
  return h('div', { class: 'card stack' }, h('h2', {}, 'Readiness', h('span', { class: `badge ${cls}` }, label)),
    h('div', { class: 'big-time' }, `${r.score} / 100`),
    h('table', { class: 'list' }, h('tbody', {}, r.parts.map((p) => h('tr', {}, h('td', {}, PART[p.key][0]), h('td', { class: 'r' }, PART[p.key][1](p.value), h('div', { class: 'muted small' }, `usual ${PART[p.key][1](p.usual)}`)), h('td', { class: 'r' }, p.points > 0 ? `+${p.points}` : String(p.points)))))),
    h('p', { class: 'muted small' }, 'A simple comparison with your last 30 days, not medical advice.'));
}

export function onThisDayCard(c, years) {
  if (!years?.length) return null;
  const { h, nav } = c;
  return h('div', { class: 'card stack' }, h('h2', {}, 'On this day'),
    years.map((y) => h('div', {}, h('strong', {}, String(y.year)), y.steps ? h('span', { class: 'muted small' }, ` · ${y.steps.toLocaleString('en-US')} steps`) : null,
      y.items.map((a) => h('div', { class: 'small' }, h('a', { href: `/activities/${a.id}`, onclick: nav }, a.name || c.sports[a.sport] || a.sport), a.distance_m ? ` · ${c.fmtDist(a.distance_m, 1)}` : '')))));
}

function lines(series, keys, label) {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', '0 0 600 130');
  el.setAttribute('preserveAspectRatio', 'none');
  el.setAttribute('class', 'trend');
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', label);
  const top = Math.max(1, ...series.flatMap((p) => keys.map((k) => p[k])));
  for (const k of keys) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', series.map((p, i) => `${i ? 'L' : 'M'}${((i / Math.max(1, series.length - 1)) * 600).toFixed(1)},${(124 - (p[k] / top) * 118).toFixed(1)}`).join(''));
    path.setAttribute('class', k);
    el.append(path);
  }
  return el;
}

export function fitnessCard(c, series) {
  const { h } = c;
  if (series.length < 14) return h('div', { class: 'card stack' }, h('h2', {}, 'Fitness and fatigue'), h('p', { class: 'muted' }, 'A few weeks of training are needed first.'));
  const now = series[series.length - 1];
  const form = Math.round(now.fitness - now.fatigue);
  return h('div', { class: 'card stack' }, h('h2', {}, 'Fitness and fatigue'),
    h('div', { class: 'row' }, h('span', { class: 'key fitness' }, `Fitness ${Math.round(now.fitness)}`), h('span', { class: 'key fatigue' }, `Fatigue ${Math.round(now.fatigue)}`), h('strong', {}, `Form ${form > 0 ? '+' : ''}${form}`)),
    lines(series, ['fatigue', 'fitness'], 'Fitness and fatigue over the last six months'),
    h('p', { class: 'muted small' }, 'Fitness builds over about six weeks of training; fatigue follows the last week. Positive form means you are fresh. Based on time and, where known, heart rate.'));
}

export function weightCard(c, w, reload) {
  const { h } = c;
  const lb = c.mi();
  const show = (kg, d = 1) => `${(lb ? kg * 2.20462 : kg).toFixed(d)} ${lb ? 'lb' : 'kg'}`;
  const msg = h('div', { role: 'alert' });
  const input = h('input', { type: 'text', inputmode: 'decimal', required: true, 'aria-label': `Goal weight in ${lb ? 'lb' : 'kg'}`, value: w.goal ? (lb ? w.goal * 2.20462 : w.goal).toFixed(1) : '' });
  const save = async (v) => { try { await c.api('/api/settings', { method: 'PUT', body: { weightGoalKg: v } }); reload(); } catch (e) { c.showError(msg, e); } };
  const form = h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); const n = Number(input.value.replace(',', '.')); save(Math.round((lb ? n / 2.20462 : n) * 100) / 100); } }, input, h('button', { class: 'primary', type: 'submit' }, 'Save goal'));
  const line = !w.goal ? 'Set a goal weight to follow your trend toward it.'
    : w.reached ? 'You are at your goal.'
      : w.eta ? `At this rate you reach ${show(w.goal)} around ${c.fmtDate(w.eta)}.` : `${show(Math.abs(w.goal - w.latest))} from your goal of ${show(w.goal)}.`;
  return h('div', { class: 'card stack' }, h('h2', {}, 'Weight'),
    w.series.length ? [h('div', { class: 'big-time' }, show(w.latest)), w.perWeek !== null ? h('div', { class: 'muted small' }, `${w.perWeek > 0 ? '+' : '−'}${show(Math.abs(w.perWeek), 2)} a week over the last 60 days`) : null,
      w.series.length > 1 ? c.lineChart(w.series.map(([d, v]) => [d, lb ? v * 2.20462 : v])) : null] : h('p', { class: 'muted' }, 'No weight readings yet.'),
    h('p', { class: 'small' }, line), form, w.goal ? h('div', { class: 'row' }, h('button', { class: 'quiet', onclick: () => save(null) }, 'Remove goal')) : null,
    h('p', { class: 'muted small' }, 'Only you can see your weight.'), msg);
}

export function zoneRows(c, seconds) {
  const { h } = c;
  const total = seconds.reduce((a, b) => a + b, 0);
  return seconds.map((s, i) => h('div', { class: 'goal' }, h('div', { class: 'row small' }, h('span', { class: 'grow' }, ZONES[i]), h('span', {}, `${Math.round(s / 60)} min`)),
    h('div', { class: 'progress' }, h('div', { style: `width:${total ? ((s / total) * 100).toFixed(1) : 0}%` }))));
}

export function zonesCard(c, z, reload) {
  const { h } = c;
  const msg = h('div', { role: 'alert' });
  const input = h('input', { type: 'text', inputmode: 'numeric', required: true, 'aria-label': 'Maximum heart rate', value: z.max ? String(z.max.value) : '' });
  const form = h('form', { class: 'row', onsubmit: async (e) => { e.preventDefault(); try { await c.api('/api/settings', { method: 'PUT', body: { maxHr: Number(input.value) } }); reload(); } catch (x) { c.showError(msg, x); } } }, input, h('button', { type: 'submit' }, 'Save'));
  return h('div', { class: 'card stack' }, h('h2', {}, 'Heart rate zones, last 28 days'),
    z.max && z.seconds.some(Boolean) ? zoneRows(c, z.seconds) : h('p', { class: 'muted' }, 'Zones come from workouts imported as GPX, TCX or FIT files that recorded heart rate.'),
    h('details', {}, h('summary', { class: 'small' }, z.max ? `Maximum heart rate ${z.max.value} bpm${z.max.estimated ? ' (highest recorded)' : ''}` : 'Set your maximum heart rate'), form), msg);
}
