// Cards built from your history: weekly recap, how you feel, race predictions, efficiency, sleep and sync health.
const pad = (n) => String(n).padStart(2, '0');
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const clock = (s) => { const t = Math.round(s); const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); return h ? `${h}:${pad(m)}:${pad(t % 60)}` : `${m}:${pad(t % 60)}`; };
const paceOf = (c, secPerKm) => `${clock(c.mi() ? secPerKm * 1.609344 : secPerKm)} /${c.mi() ? 'mi' : 'km'}`;
const arrow = (a, b) => (!b ? '' : a > b ? ` ▲ ${Math.round(((a - b) / b) * 100)}%` : a < b ? ` ▼ ${Math.round(((b - a) / b) * 100)}%` : ' =');

function loading(c, title) {
  return c.h('div', { class: 'card stack' }, c.h('h2', {}, title), c.h('p', { class: 'muted' }, 'Loading…'));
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

// Equivalent race times from recent runs, and your best 5K equivalent over time.
export function predictCard(c) {
  const { h } = c;
  const card = loading(c, 'Race predictor');
  c.api(`/api/predict?today=${localDate()}`).then((d) => {
    if (!d.predictions.length) return c.fill(card, h('h2', {}, 'Race predictor'), h('p', { class: 'muted small' }, 'Run at least 3 km outdoors in the last 4 months to see what you could run.'));
    c.fill(card, h('h2', {}, 'Race predictor'),
      h('p', { class: 'small muted' }, 'What you could run today, from your best recent effort (Riegel formula). Longer races need a longer run to predict well.'),
      h('table', { class: 'list' }, h('tbody', {}, d.predictions.map((p) => h('tr', {}, h('td', {}, p.label), h('td', { class: 'r' }, h('strong', {}, clock(p.seconds))),
        h('td', { class: 'r small muted hide-sm' }, paceOf(c, p.seconds / (p.meters / 1000))),
        h('td', { class: 'r small' }, h('a', { href: `/activities/${p.from.id}`, onclick: c.nav }, c.fmtDate(p.from.date))))))),
      d.history.length > 1 ? h('div', { class: 'stack' }, h('h3', {}, 'Best 5K equivalent over time'),
        c.lineChart(d.history.map((x) => [x.date, x.seconds]), { height: 110, y: 'Time (min:sec)', x: 'Date', fmt: clock }),
        h('p', { class: 'tiny muted' }, `${d.history.length} personal bests. Lower is faster.`)) : null);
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
    if (eff.length < 2 && sleep.length < 2) return card.remove();
    c.fill(card, h('h2', {}, 'Fitness trends'),
      eff.length > 1 ? h('div', { class: 'stack' }, h('h3', {}, 'Efficiency'),
        c.lineChart(eff.map((x) => [`${x.month}-15`, x.value]), { height: 110, y: 'Metres per heartbeat', x: 'Month', fmt: (v) => v.toFixed(2) }),
        h('p', { class: 'tiny muted' }, 'Speed divided by heart rate for runs of 3 km or more. A rising line means the same effort takes you further.'),
        h('p', { class: 'small' }, `Latest month: ${paceOf(c, eff.at(-1).pace_s_per_km)} at ${eff.at(-1).avg_hr} bpm.`)) : null,
      sleep.length > 1 ? h('div', { class: 'stack' }, h('h3', {}, 'Sleep and running'),
        h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, 'Sleep that night'), h('th', { class: 'r' }, 'Average pace'), h('th', { class: 'r' }, 'Runs'))),
          h('tbody', {}, d.sleep.map((b) => h('tr', {}, h('td', {}, b.label), h('td', { class: 'r' }, b.pace_s_per_km ? paceOf(c, b.pace_s_per_km) : 'not enough runs'), h('td', { class: 'r muted' }, String(b.runs)))))),
        h('p', { class: 'tiny muted' }, 'Runs of 3 to 16 km. This shows a pattern, not a cause: harder days also change how you sleep.')) : null);
  }).catch(() => card.remove());
  return card;
}

const SHORT = { steps: 'Steps', sleep_s: 'Sleep', resting_hr: 'Resting heart rate', hrv_sdnn: 'HRV (SDNN)', hrv_rmssd: 'HRV (RMSSD)', weight_kg: 'Weight', vo2max: 'VO2 max', stress: 'Stress' };
const SRC = { garmin: 'Garmin', apple: 'Apple', manual: 'By hand' };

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
