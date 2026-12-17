import { skeleton } from './skeleton.js';
import { count } from './format.js';
import { zoneReading, predictionSource, runName } from './progress-text.js';
// Cards built from your history: weekly recap, how you feel, race predictions, efficiency, sleep and sync health.
const pad = (n) => String(n).padStart(2, '0');
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const clock = (s) => { const t = Math.round(s); const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); return h ? `${h}:${pad(m)}:${pad(t % 60)}` : `${m}:${pad(t % 60)}`; };
const paceOf = (c, secPerKm) => `${clock(c.mi() ? secPerKm * 1.609344 : secPerKm)} /${c.mi() ? 'mi' : 'km'}`;
const arrow = (a, b) => (!b ? '' : a > b ? ` ▲ ${Math.round(((a - b) / b) * 100)}%` : a < b ? ` ▼ ${Math.round(((b - a) / b) * 100)}%` : ' =');

function loading(c, title) {
  return c.h('div', { class: 'card stack' }, c.h('h2', {}, title), skeleton(c.h, 'lines'));
}

// Last week against the one before, and a note when resting heart rate and HRV say to go easy.
export function recapCard(c) {
  const { h } = c;
  const card = loading(c, 'Your week');
  c.api(`/api/recap?today=${localDate()}`).then(({ recap: r, wellness: w }) => {
    const t = r.totals;
    const stat = (label, now, before, fmt) => h('div', {}, h('div', { class: 'dash-label' }, label), h('div', { class: 'dash-value' }, fmt(now)), h('div', { class: 'tiny muted' }, `${arrow(now, before)}`.trim() || ' '));
    const warn = w.level === 'warn'
      ? h('p', { class: 'warn' }, '🤒 Your resting heart rate is up and HRV is down for a few days. Your body may be fighting something. Make today an easy day or rest, and let the plan catch up later.')
      : w.level === 'watch'
        ? h('p', { class: 'small' }, '👀 One recovery sign is off for a few days (resting heart rate or HRV). Keep today easy if you feel run down.')
        : null;
    c.fill(card, h('h2', {}, 'Your week'), h('p', { class: 'small muted' }, `${c.fmtDate(r.start)} to ${c.fmtDate(r.end)} · arrows compare with the week before`),
      t.sessions ? h('div', { class: 'dash-stats' }, stat('Sessions', t.sessions, r.prev.sessions, String), stat('Distance', t.distance_m, r.prev.distance_m, (v) => c.fmtDist(v, 1)),
        stat('Time', t.duration_s, r.prev.duration_s, (v) => c.fmtDuration(v)), stat('Active days', t.active_days, r.prev.active_days, String)) : h('p', { class: 'muted' }, 'No activities last week.'),
      r.longest ? h('p', { class: 'small' }, `Longest: `, h('a', { href: `/activities/${r.longest.id}`, onclick: c.nav }, r.longest.name || c.sports[r.longest.sport]), ` · ${c.fmtDist(r.longest.distance_m, 1)}`) : null,
      warn);
  }).catch(() => card.remove());
  return card;
}

// What you could run each race distance in today, from your best recent effort, with the best 5K equivalent
// over time folded away underneath.
export function predictCard(c) {
  const { h } = c;
  const card = loading(c, 'Race predictor');
  c.api(`/api/predict?today=${localDate()}`).then((d) => {
    if (!d.predictions.length) return c.fill(card, h('h2', {}, 'Race predictor'), h('p', { class: 'muted small' }, 'Run at least 3 km outdoors in the last 4 months to see what you could run.'));
    const src = predictionSource(d.predictions);
    const runLink = (f) => h('a', { href: `/activities/${f.id}`, onclick: c.nav }, c.fmtDate(f.date));
    c.fill(card, h('div', {}, h('h2', {}, 'Race predictor'),
      h('p', { class: 'small muted' }, src ? ['From your ', runName(src, c.fmtDist(src.distance_m, 1)), ' on ', runLink(src)] : 'From your best recent runs. The date opens the run each time came from.')),
    h('table', { class: 'list race-predict' }, h('tbody', {}, d.predictions.map((p) => h('tr', {}, h('th', { scope: 'row' }, p.label), h('td', { class: 'r' }, h('strong', { class: 'num' }, clock(p.seconds))),
      h('td', { class: 'r small muted num' }, paceOf(c, p.seconds / (p.meters / 1000))),
      src ? null : h('td', { class: 'r small' }, runLink(p.from)))))),
    h('p', { class: 'tiny muted' }, 'Worked out with the Riegel formula. Longer races need a longer run to predict well.'),
    d.history.length > 1 ? h('details', { class: 'stack' }, h('summary', { class: 'small' }, 'Best 5K equivalent over time'),
      c.lineChart(d.history.map((x) => [x.date, x.seconds]), { height: 110, y: 'Time (min:sec)', x: 'Date', fmt: clock }),
      h('p', { class: 'tiny muted' }, `${count(d.history.length, 'personal best')}. Lower is faster.`)) : null);
  }).catch(() => card.remove());
  return card;
}

// How far you go per heartbeat, and how you run after short and long nights.
export function trendsCard(c) {
  const { h } = c;
  const card = loading(c, 'Fitness trends');
  c.api(`/api/trends?today=${localDate()}`).then((d) => {
    const eff = d.efficiency;
    const sleep = d.sleep.filter((b) => b.pace_s_per_km);
    const habits = d.habits || [];
    if (eff.length < 2 && sleep.length < 2 && !habits.length) return card.remove();
    c.fill(card, h('h2', {}, 'Fitness trends'),
      eff.length > 1 ? h('div', { class: 'stack' }, h('h3', {}, 'Efficiency'),
        c.lineChart(eff.map((x) => [`${x.month}-15`, x.value]), { height: 110, y: 'Metres per heartbeat', x: 'Month', fmt: (v) => v.toFixed(2) }),
        h('p', { class: 'tiny muted' }, 'Speed divided by heart rate for runs of 3 km or more. A rising line means the same effort takes you further.'),
        h('p', { class: 'small' }, `Latest month: ${paceOf(c, eff.at(-1).pace_s_per_km)} at ${eff.at(-1).avg_hr} bpm.`)) : null,
      sleep.length > 1 ? h('div', { class: 'stack' }, h('h3', {}, 'Sleep and running'),
        h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, 'Sleep that night'), h('th', { class: 'r' }, 'Average pace'), h('th', { class: 'r' }, 'Runs'))),
          h('tbody', {}, d.sleep.map((b) => h('tr', {}, h('td', {}, b.label), h('td', { class: 'r' }, b.pace_s_per_km ? paceOf(c, b.pace_s_per_km) : 'not enough runs'), h('td', { class: 'r muted' }, String(b.runs)))))),
        h('p', { class: 'tiny muted' }, 'Runs of 3 to 16 km. This shows a pattern, not a cause: harder days also change how you sleep.')) : null,
      habits.length ? h('div', { class: 'stack' }, h('h3', {}, 'Habits and your next run'),
        h('table', { class: 'list small' }, h('thead', {}, h('tr', {}, h('th', {}, 'Day before'), h('th', { class: 'r' }, 'Runs'), h('th', { class: 'r' }, 'Efficiency'), h('th', { class: 'r' }, 'Pace'))),
          h('tbody', {}, habits.map((x) => h('tr', {}, h('td', {}, x.label), h('td', { class: 'r muted' }, `${x.runs} / ${x.runs + x.without}`),
            h('td', { class: 'r' }, `${x.efficiency_pct > 0 ? '+' : x.efficiency_pct < 0 ? '−' : ''}${Math.abs(x.efficiency_pct)}%`),
            h('td', { class: 'r' }, x.pace_diff_s === 0 ? 'same' : `${Math.abs(x.pace_diff_s)} s/km ${x.pace_diff_s < 0 ? 'faster' : 'slower'}`))))),
        h('p', { class: 'tiny muted' }, 'Runs of 3 to 16 km with a heart rate, the day after a Journal habit against the day after one without it. It needs 4 runs of each. A pattern, not a cause.')) : null);
  }).catch(() => card.remove());
  return card;
}

const SHORT = { steps: 'Steps', sleep_s: 'Sleep', resting_hr: 'Resting heart rate', hrv_sdnn: 'HRV (SDNN)', hrv_rmssd: 'HRV (RMSSD)', weight_kg: 'Weight', vo2max: 'VO2 max', stress: 'Stress' };
const SRC = { garmin: 'Garmin', apple: 'Apple', strava: 'Strava', google_health: 'Google Health', oura: 'Oura', polar: 'Polar', whoop: 'WHOOP', withings: 'Withings', manual: 'By hand' };

// When each value last arrived, days missing lately, and days where two sources disagree.
export function syncHealthCard(c) {
  const { h } = c;
  const card = loading(c, 'Sync health');
  c.api(`/api/sync-health?today=${localDate()}`).then((d) => {
    const rows = d.metrics.filter((m) => m.last);
    const days = (iso) => Math.round((Date.parse(`${d.today}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / 86400_000);
    const ago = (iso) => { const n = days(iso); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`; };
    c.fill(card, h('h2', {}, 'Sync health'),
      h('p', { class: 'small muted' }, `Last 60 days. Missing counts the last ${d.metrics[0]?.days || 14} days before today. ⚠️ means two sources were more than 20% apart on that many days.`),
      rows.length ? h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, 'Value'), h('th', { class: 'r' }, 'Latest'), h('th', { class: 'r' }, 'Missing'), h('th', { class: 'r hide-sm' }, 'Sources'))),
        h('tbody', {}, rows.map((m) => h('tr', {},
          h('td', {}, h('a', { href: `/history?metric=${m.metric}&days=90`, onclick: c.nav }, SHORT[m.metric] || m.metric), m.differs ? ` ⚠️ ${m.differs}` : ''),
          h('td', { class: `r${days(m.last) > 2 ? ' warn' : ''}` }, ago(m.last)),
          h('td', { class: `r${m.missing > 3 ? ' warn' : ''}` }, String(m.missing)),
          h('td', { class: 'r small muted hide-sm' }, Object.entries(m.sources).map(([s, v]) => `${SRC[s] || s} ${ago(v.last)}`).join(' · '))))))
        : h('p', { class: 'muted' }, 'No synced values yet.'),
      d.activities.length ? h('p', { class: 'small muted' }, `Workouts last updated: ${d.activities.map((a) => `${SRC[a.source] || a.source} ${new Date(a.at * 1000).toLocaleDateString()}`).join(' · ')}`) : null);
  }).catch(() => card.remove());
  return card;
}

// Download everything as a spreadsheet file.
export function exportCard(c) {
  const { h } = c;
  return h('div', { class: 'card stack' }, h('h2', {}, 'Export'),
    h('p', { class: 'small muted' }, 'Every activity as a CSV file you can open in a spreadsheet. A single route can be saved as GPX from its activity page.'),
    h('div', {}, h('a', { class: 'btn', href: '/api/export/activities.csv', download: 'voyageur-activities.csv' }, 'Download activities (CSV)')));
}

// Labels you put on an activity, and a way to filter by them.
export const tagChips = (c, tags) => (tags?.length ? c.h('div', { class: 'row tags' }, tags.map((t) => c.h('span', { class: 'badge' }, `#${t}`))) : null);

const ZONE = ['Z1 Warm-up', 'Z2 Easy', 'Z3 Steady', 'Z4 Hard', 'Z5 Max'];
const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

// Time in each heart rate zone for each of the last four weeks. Mostly easy time is the usual aim. The maximum
// heart rate the zones come from can be changed at the bottom; `reload` redraws the page after a change.
export function zonesCard(c, reload = null) {
  const { h } = c;
  const card = loading(c, 'Heart rate zones');
  const maxForm = (max) => {
    const msg = h('div', { role: 'alert' });
    const input = h('input', { type: 'text', inputmode: 'numeric', required: true, 'aria-label': 'Maximum heart rate', value: max && !max.estimated ? String(max.value) : '' });
    const form = h('form', { class: 'row', onsubmit: async (e) => {
      e.preventDefault();
      try { await c.api('/api/settings', { method: 'PUT', body: { maxHr: Number(input.value) } }); (reload || (() => c.render()))(); } catch (x) { c.showError(msg, x); }
    } }, input, h('button', { type: 'submit' }, 'Save'));
    return h('details', {}, h('summary', { class: 'small' }, max ? `Maximum heart rate ${max.value} bpm${max.estimated ? ' (highest recorded)' : ''}` : 'Set your maximum heart rate'), form, msg);
  };
  c.api(`/api/zones-weekly?today=${localDate()}`).then((d) => {
    const weeks = d.weeks.slice(-4);
    const reading = d.max ? zoneReading(weeks) : null;
    if (!reading) {
      return c.fill(card, h('h2', {}, 'Heart rate zones'),
        h('p', { class: 'muted small' }, d.max ? 'No heart rate in the last 4 weeks. Zones come from workouts that recorded heart rate.' : 'Set your maximum heart rate, or sync a workout with heart rate, to see your time in each zone.'),
        maxForm(d.max));
    }
    c.fill(card, h('div', {}, h('h2', {}, 'Heart rate zones'), h('p', { class: 'small muted' }, `Last 4 weeks · max ${d.max.value} bpm`)),
      h('div', { class: 'stack zone-weeks' }, weeks.map((w) => h('div', { class: 'zone-week' },
        h('span', { class: 'small muted zone-label' }, shortDay(w.start)),
        w.total_s ? h('div', { class: 'zone-bar', role: 'img', 'aria-label': `Week of ${c.fmtDate(w.start)}: ${w.zones.map((s, i) => `${ZONE[i]} ${count(Math.round(s / 60), 'minute')}`).join(', ')}` },
          w.zones.map((s, i) => (s ? h('span', { class: `z${i + 1}`, style: `width:${((s / w.total_s) * 100).toFixed(1)}%` }) : null))) : h('div', { class: 'zone-bar empty', role: 'img', 'aria-label': `Week of ${c.fmtDate(w.start)}: no heart rate` }),
        h('span', { class: 'small num zone-total' }, w.total_s ? c.fmtDuration(w.total_s) : '–')))),
      h('div', { class: 'zone-legend small' }, ZONE.map((z, i) => h('span', {}, h('i', { class: `zdot z${i + 1}`, 'aria-hidden': 'true' }), ` ${z}`))),
      h('p', {}, reading.text),
      maxForm(d.max));
  }).catch(() => card.remove());
  return card;
}

// Resting heart rate and HRV against their usual, and weight beside running pace.
export function baselinesCard(c) {
  const { h } = c;
  const card = loading(c, 'Baselines');
  c.api(`/api/baselines?today=${localDate()}`).then((d) => {
    const parts = [];
    const side = (title, pts, unit, note) => {
      if (pts.length < 8) return;
      const last = pts.at(-1);
      parts.push(h('div', { class: 'stack' }, h('h3', {}, title),
        c.lineChart(pts.map((p) => [p.date, p.value]), { height: 100, y: unit, x: 'Date', fmt: (v) => String(Math.round(v)) }),
        h('p', { class: 'small' }, last.base ? `Latest ${Math.round(last.value)}, against a 28-day average of ${Math.round(last.base)}. ${note(last)}` : `Latest ${Math.round(last.value)}.`)));
    };
    side('Resting heart rate', d.resting_hr, 'Beats per minute', (l) => (l.value >= l.base + 5 ? 'Higher than usual. Watch for illness or heavy fatigue.' : l.value <= l.base - 3 ? 'Lower than usual, often a sign of good recovery.' : 'About normal.'));
    side(d.hrv_metric === 'hrv_rmssd' ? 'HRV (RMSSD)' : 'HRV (SDNN)', d.hrv, 'Milliseconds', (l) => (l.value <= l.base * 0.85 ? 'Lower than usual. Take it easy if you also feel tired.' : l.value >= l.base * 1.1 ? 'Higher than usual.' : 'About normal.'));
    if (d.weightPace.length >= 4) {
      const lb = c.mi();
      parts.push(h('div', { class: 'stack' }, h('h3', {}, 'Weight and running pace'),
        h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, 'Week of'), h('th', { class: 'r' }, 'Weight'), h('th', { class: 'r' }, 'Average pace'), h('th', { class: 'r hide-sm' }, 'Runs'))),
          h('tbody', {}, [...d.weightPace].reverse().slice(0, 12).map((w) => h('tr', {}, h('td', {}, c.fmtDate(w.start)), h('td', { class: 'r' }, `${(lb ? w.weight_kg * 2.20462 : w.weight_kg).toFixed(1)} ${lb ? 'lb' : 'kg'}`), h('td', { class: 'r' }, paceOf(c, w.pace_s_per_km)), h('td', { class: 'r muted hide-sm' }, String(w.runs)))))),
        h('p', { class: 'tiny muted' }, 'A pattern, not a rule: pace also moves with training, weather and routes.')));
    }
    if (!parts.length) return card.remove();
    c.fill(card, h('h2', {}, 'Baselines'), ...parts);
  }).catch(() => card.remove());
  return card;
}

const rate = (c, sport, perKm) => (sport === 'ride' ? `${((3600 / perKm) / (c.mi() ? 1.609344 : 1)).toFixed(1)} ${c.mi() ? 'mph' : 'km/h'}` : paceOf(c, perKm));

// Loops you keep repeating, to pick one again.
export function routesCard(c) {
  const { h } = c;
  const card = loading(c, 'Routes you repeat');
  c.api('/api/routes').then((d) => {
    if (!d.routes.length) return card.remove();
    c.fill(card, h('h2', {}, 'Routes you repeat'), h('p', { class: 'small muted' }, 'Runs, rides and walks that start in the same place and cover about the same distance.'),
      h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, 'Route'), h('th', { class: 'r' }, 'Times'), h('th', { class: 'r hide-sm' }, 'Average'), h('th', { class: 'r' }, 'Best'))),
        h('tbody', {}, d.routes.map((r) => h('tr', {},
          h('td', {}, h('a', { href: `/activities/${r.last_id}`, onclick: c.nav }, r.name || `${c.sports[r.sport]} loop`), h('div', { class: 'tiny muted' }, `${c.fmtDist(r.distance_m, 1)} · last ${c.fmtDate(r.last_date)}`)),
          h('td', { class: 'r' }, String(r.count)),
          h('td', { class: 'r small muted hide-sm' }, rate(c, r.sport, r.avg_pace_s_per_km)),
          h('td', { class: 'r' }, h('a', { href: `/activities/${r.best_id}`, onclick: c.nav }, rate(c, r.sport, r.best_pace_s_per_km))))))));
  }).catch(() => card.remove());
  return card;
}
