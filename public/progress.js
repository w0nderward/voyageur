// Goals, race plans, training load, recovery trends, records, achievements and email choices.
const pad = (n) => String(n).padStart(2, '0');
const clock = (sec) => { const s = Math.round(sec); const h = Math.floor(s / 3600); return h ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`; };
const METRIC = { distance: 'Distance', sessions: 'Sessions', time: 'Hours' };
const PERIOD = { week: 'this week', month: 'this month', year: 'this year' };
const RACE = [['5K', 5000], ['10K', 10000], ['Half marathon', 21097.5], ['Marathon', 42195]];

export const homeTabs = ({ h, nav }, current) => h('nav', { class: 'subtabs', 'aria-label': 'Home views' },
  [['/', 'Overview'], ['/progress', 'Progress'], ['/records', 'Records']].map(([href, label]) => h('a', { href, onclick: nav, 'aria-current': current === href ? 'page' : null }, label)));

const bar = (h, share) => h('div', { class: 'progress' }, h('div', { style: `width:${Math.min(100, Math.max(0, share * 100)).toFixed(1)}%` }));
const field = (h, label, input) => h('label', { class: 'field' }, h('span', {}, label), input);

function amount(c, metric, v) {
  if (metric === 'distance') return c.fmtDist(v, v >= (c.mi() ? 16093 : 10000) ? 0 : 1);
  if (metric === 'time') return `${Math.round((v / 3600) * 10) / 10} h`;
  return `${Math.round(v * 10) / 10}`;
}

function goalsCard(c, goals, reload) {
  const { h } = c;
  const msg = h('div', { role: 'alert' });
  const plain = goals.map(({ metric, period, sport, target }) => ({ metric, period, sport, target }));
  const save = async (list) => { try { await c.api('/api/goals', { method: 'PUT', body: { goals: list } }); reload(); } catch (e) { c.showError(msg, e); } };
  const metric = h('select', { 'aria-label': 'Measure' }, Object.entries(METRIC).map(([k, v]) => h('option', { value: k }, v)));
  const period = h('select', { 'aria-label': 'Period' }, ['week', 'month', 'year'].map((k) => h('option', { value: k, selected: k === 'year' }, `Per ${k}`)));
  const sport = h('select', { 'aria-label': 'Sport' }, h('option', { value: '' }, 'All sports'), Object.entries(c.sports).map(([k, v]) => h('option', { value: k }, v)));
  const target = h('input', { type: 'text', inputmode: 'decimal', required: true });
  return h('div', { class: 'card stack' }, h('h2', {}, 'Goals'),
    goals.length ? goals.map((g, i) => h('div', { class: 'goal' },
      h('div', { class: 'row' }, h('strong', { class: 'grow' }, `${g.sport ? c.sports[g.sport] : 'All sports'} · ${METRIC[g.metric].toLowerCase()} ${PERIOD[g.period]}`),
        h('button', { class: 'quiet', 'aria-label': 'Delete goal', onclick: () => { if (confirm('Delete this goal?')) save(plain.filter((_, k) => k !== i)); } }, '✕')),
      bar(h, g.done / g.target),
      h('div', { class: 'small' }, `${amount(c, g.metric, g.done)} of ${amount(c, g.metric, g.target)} · `,
        g.state === 'done' ? h('span', { class: 'badge ok' }, 'Reached')
          : g.state === 'ahead' ? h('span', { class: 'badge ok' }, 'On pace')
            : h('span', { class: 'badge err' }, `${amount(c, g.metric, g.expected - g.done)} behind pace`),
        h('span', { class: 'muted' }, ` · ${g.daysLeft} day${g.daysLeft === 1 ? '' : 's'} left`))))
      : h('p', { class: 'muted' }, 'Set a target and see whether you are on pace for it.'),
    h('details', {}, h('summary', {}, 'Add a goal'), h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      const n = Number(target.value.replace(',', '.'));
      const scale = metric.value === 'distance' ? (c.mi() ? 1609.344 : 1000) : metric.value === 'time' ? 3600 : 1;
      save([...plain, { metric: metric.value, period: period.value, sport: sport.value, target: n * scale }]);
    } }, h('div', { class: 'form-grid' }, field(h, 'Measure', metric), field(h, 'Period', period), field(h, 'Sport', sport), field(h, `Target (${c.mi() ? 'miles' : 'km'}, sessions or hours)`, target)),
    h('button', { class: 'primary', type: 'submit' }, 'Add goal'))), msg);
}

function racesCard(c, races, reload) {
  const { h } = c;
  const msg = h('div', { role: 'alert' });
  const plain = races.map(({ name, date, distance_m, goal_s }) => ({ name, date, distance_m, goal_s }));
  const save = async (list) => { try { await c.api('/api/races', { method: 'PUT', body: { races: list } }); reload(); } catch (e) { c.showError(msg, e); } };
  const name = h('input', { type: 'text', maxlength: 80, required: true });
  const date = h('input', { type: 'date', required: true });
  const dist = h('select', {}, RACE.map(([label, m]) => h('option', { value: m }, label)));
  const goal = h('input', { type: 'text', placeholder: 'h:mm:ss (optional)' });
  return h('div', { class: 'card stack' }, h('h2', {}, 'Race planner'),
    races.length ? races.map((r, i) => {
      const unit = c.mi() ? 1609.344 : 1000;
      const per = r.goal_s ? Math.round(r.goal_s / (r.distance_m / unit)) : null;
      return h('div', { class: 'goal' },
        h('div', { class: 'row' }, h('strong', { class: 'grow' }, r.name),
          h('button', { class: 'quiet', 'aria-label': 'Delete race', onclick: () => { if (confirm(`Delete ${r.name}?`)) save(plain.filter((_, k) => k !== i)); } }, '✕')),
        h('div', { class: 'small' }, `${c.fmtDate(r.date)} · ${c.fmtDist(r.distance_m, 1)} · `, h('strong', {}, r.daysLeft > 0 ? `${r.daysLeft} days to go` : r.daysLeft === 0 ? 'Race day!' : 'Finished')),
        per ? h('div', { class: 'small muted' }, `Goal ${clock(r.goal_s)}, which is ${clock(per)} per ${c.mi() ? 'mile' : 'km'}.`) : null,
        r.daysLeft >= 0 ? [c.barChart(r.weeks.map((w) => w.run_m / unit), { labels: r.weeks.map((w) => String(Number(w.start.slice(8)))), height: 90, highlightLast: true }),
          h('div', { class: 'small muted' }, `Running per week, last 8 weeks (${c.mi() ? 'miles' : 'km'})`)] : null);
    }) : h('p', { class: 'muted' }, 'Add a race to get a countdown and watch your weekly running build up to it.'),
    h('details', {}, h('summary', {}, 'Add a race'), h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      let goalS = null;
      if (goal.value.trim()) {
        const p = goal.value.trim().split(':').map(Number);
        goalS = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : NaN;
        if (!Number.isFinite(goalS)) return c.showError(msg, new Error('Write the goal time as h:mm:ss or mm:ss'));
      }
      save([...plain, { name: name.value, date: date.value, distance_m: Number(dist.value), goal_s: goalS }]);
    } }, h('div', { class: 'form-grid' }, field(h, 'Race', name), field(h, 'Date', date), field(h, 'Distance', dist), field(h, 'Goal time', goal)),
    h('button', { class: 'primary', type: 'submit' }, 'Add race'))), msg);
}

const LOAD = {
  spike: ['err', 'Big jump', 'The last 7 days are well above your recent weeks. An easier day or two lowers the strain.'],
  steady: ['ok', 'Steady', 'The last 7 days are in line with your recent weeks.'],
  light: ['', 'Light week', 'Less than half your recent weekly time. Fine if you meant it as rest.'],
  unknown: ['', 'Not enough history', 'A few more weeks of training are needed before comparing.'],
};

export function stepCard(c, s, reload) {
  const { h } = c;
  const msg = h('div', { role: 'alert' });
  const input = h('input', { type: 'text', inputmode: 'numeric', required: true, value: String(s.goal || 10000), 'aria-label': 'Daily step goal' });
  const save = async (stepGoal) => { try { await c.api('/api/settings', { method: 'PUT', body: { stepGoal } }); reload(); } catch (e) { c.showError(msg, e); } };
  const form = h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); save(Number(input.value.replace(/[,.\s]/g, ''))); } }, input, h('button', { class: 'primary', type: 'submit' }, 'Save'));
  const n = (v) => v.toLocaleString('en-US');
  if (!s.goal) return h('div', { class: 'card stack' }, h('h2', {}, 'Step streak'), h('p', { class: 'muted' }, 'Set a daily step goal to start counting your streak.'), form, msg);
  const days = (v) => `${n(v)} day${v === 1 ? '' : 's'}`;
  const done = s.today != null && s.today >= s.goal;
  const line = s.today == null ? `No steps received for today yet.${s.lastDate ? ` Latest: ${c.fmtDate(s.lastDate)}.` : ''}`
    : done ? `Goal reached today with ${n(s.today)} steps.` : `${n(s.today)} steps today, ${n(s.goal - s.today)} to go.`;
  return h('div', { class: 'card stack' }, h('h2', {}, 'Step streak', done ? h('span', { class: 'badge ok' }, 'Done today') : null),
    h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'big-time' }, `🔥 ${days(s.current)}`), h('div', { class: 'muted small' }, `at ${n(s.goal)} steps a day`)),
      h('div', {}, h('div', {}, h('strong', {}, days(s.best))), h('div', { class: 'muted small' }, 'best streak'))),
    bar(h, (s.today || 0) / s.goal), h('div', { class: 'small' }, line),
    s.waiting ? h('div', { class: 'small muted' }, 'Yesterday’s steps have not arrived yet. Sync to update your streak.') : null,
    h('div', { class: 'stepdays', role: 'img', 'aria-label': `Goal reached on ${s.days.filter((d) => d.steps >= s.goal).length} of the last 14 days` },
      s.days.map((d) => h('span', { class: d.steps >= s.goal ? 'hit' : d.steps == null ? 'none' : '', title: `${c.fmtDate(d.date)}: ${d.steps == null ? 'no data' : n(d.steps)}` }, String(Number(d.date.slice(8)))))),
    h('details', {}, h('summary', { class: 'small' }, 'Change goal'), form, h('button', { class: 'quiet', onclick: () => save(null) }, 'Turn off step goal')), msg);
}

export async function viewProgress(c) {
  const { h } = c;
  const body = h('div', { class: 'stack page-stack' }, h('p', { class: 'muted' }, 'Loading…'));
  c.shell(h('div', {}, h('h1', {}, 'Progress'), homeTabs(c, '/progress'), body));
  let d;
  try { d = await c.api('/api/progress'); } catch (e) { return c.showError(body, e); }
  const reload = () => viewProgress(c);
  const l = d.load;
  const [cls, title, line] = LOAD[l.state];
  const week = (w) => `${Number(w.start.slice(5, 7))}/${Number(w.start.slice(8))}`;
  const trend = (label, key, fmt) => {
    const have = d.recovery.filter((w) => w[key] != null);
    return have.length < 2 ? null : h('tr', {}, h('td', {}, label), h('td', { class: 'r' }, fmt(have[have.length - 1][key])), h('td', { class: 'r muted' }, fmt(have.reduce((s, w) => s + w[key], 0) / have.length)));
  };
  const rows = [trend('Sleep a night', 'sleep_s', (v) => `${Math.floor(v / 3600)}h ${pad(Math.round((v % 3600) / 60) % 60)}m`), trend('Resting heart rate', 'resting_hr', (v) => `${Math.round(v)} bpm`), trend('HRV', 'hrv', (v) => `${Math.round(v)} ms`),
    trend('Training a week', 'training_s', (v) => `${(v / 3600).toFixed(1)} h`)].filter(Boolean);
  c.fill(body,
    goalsCard(c, d.goals, reload),
    racesCard(c, d.races, reload),
    h('div', { class: 'card stack' }, h('h2', {}, 'Training load', h('span', { class: `badge ${cls}` }, title)),
      h('p', {}, `${(l.recent_s / 3600).toFixed(1)} h in the last 7 days. Your recent average is ${(l.usual_s / 3600).toFixed(1)} h a week.`),
      h('p', { class: 'muted small' }, line),
      c.barChart(l.weeks.map((w) => w.duration_s / 3600), { labels: l.weeks.map((w, i) => (i % 3 === 2 ? week(w) : '')), height: 110, highlightLast: true }),
      h('p', { class: 'muted small' }, 'Hours per week. A simple guide based on time only, not medical advice.')),
    h('div', { class: 'card stack' }, h('h2', {}, 'Recovery trends'),
      rows.length ? [h('table', { class: 'list' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { class: 'r' }, 'Latest week'), h('th', { class: 'r' }, '12-week average'))), h('tbody', {}, rows)),
        ...[['sleep_s', 'Sleep (hours)', 3600], ['resting_hr', 'Resting heart rate', 1], ['hrv', 'HRV (ms)', 1]].filter(([k]) => d.recovery.filter((w) => w[k] != null).length > 1)
          .map(([k, label, scale]) => h('div', {}, h('div', { class: 'small muted' }, label), c.barChart(d.recovery.map((w) => (w[k] || 0) / scale), { labels: d.recovery.map((w, i) => (i % 3 === 2 ? week(w) : '')), height: 90, highlightLast: true })))]
        : h('p', { class: 'muted' }, 'Sync sleep, resting heart rate or HRV to compare them with your training.'),
      h('p', { class: 'muted small' }, 'Only you can see these.')));
}

export async function viewRecords(c) {
  const { h, nav } = c;
  const body = h('div', { class: 'stack page-stack' }, h('p', { class: 'muted' }, 'Loading…'));
  c.shell(h('div', {}, h('h1', {}, 'Records'), homeTabs(c, '/records'), body));
  let d;
  try { d = await c.api('/api/records'); } catch (e) { return c.showError(body, e); }
  const r = d.records;
  const rec = (label, x, value) => (x ? h('a', { class: 'card tile link', href: `/activities/${x.id}`, onclick: nav }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), h('div', { class: 'delta' }, c.fmtDate(x.date))) : null);
  const tiles = [...r.longest.map((x) => rec(`Longest ${c.sports[x.sport].toLowerCase()}`, x, c.fmtDist(x.value, x.sport === 'swim' ? 2 : 1))),
    rec('Longest session', r.longestTime, clock(r.longestTime?.value || 0)), rec('Most climbing', r.mostClimb, c.fmtElev(r.mostClimb?.value))].filter(Boolean);
  if (!tiles.length) return c.fill(body, h('div', { class: 'card empty' }, h('p', { class: 'muted' }, 'Records appear once you have some activities.')));
  const approx = (e) => `${e.estimated ? '≈' : ''}${clock(e.time_s)}`;
  const earned = d.achievements.filter((a) => a.date).sort((a, b) => a.date.localeCompare(b.date));
  const coming = d.achievements.filter((a) => !a.date && a.progress > 0);
  c.fill(body,
    r.races.length ? h('div', { class: 'card stack' }, h('h2', {}, 'Race distances'),
      r.races.map((x) => h('div', { class: 'goal' },
        h('div', { class: 'row' }, h('strong', { class: 'grow' }, x.label), h('span', { class: 'big-time' }, approx(x.fastest))),
        h('div', { class: 'small muted' }, `Best set ${c.fmtDate(x.fastest.date)} · first ${c.fmtDate(x.first.date)} · ${x.count} run${x.count === 1 ? '' : 's'}`),
        x.byYear.length > 1 ? h('div', { class: 'small' }, x.byYear.map((y) => `${y.year}: ${approx(y)}`).join('  ·  ')) : null)),
      h('p', { class: 'muted small' }, '≈ means estimated from the average pace of a longer run. Faster stretches inside a run are not detected yet.')) : null,
    h('div', { class: 'grid tiles' }, tiles),
    h('div', { class: 'card stack' }, h('h2', {}, `Achievements (${earned.length})`),
      h('div', { class: 'badges' }, [...earned].reverse().map((a) => h('div', { class: 'medal' }, h('span', { 'aria-hidden': 'true' }, '🏅'), h('strong', {}, a.title), h('span', { class: 'small muted' }, c.fmtDate(a.date))))),
      coming.length ? [h('h3', {}, 'Coming up'), coming.sort((a, b) => b.progress - a.progress).slice(0, 4).map((a) => h('div', { class: 'goal' }, h('div', { class: 'small' }, `${a.title} · ${Math.floor(a.progress * 100)}%`), bar(h, a.progress)))] : null));
}

export function emailCard(c, notify, save) {
  const { h } = c;
  const box = (key, label) => h('label', { class: 'radio' }, h('input', { type: 'checkbox', checked: notify[key], onchange: (e) => { notify[key] = e.target.checked; save({ notify: { [key]: e.target.checked } }); } }), label);
  return h('div', { class: 'card stack' }, h('h2', {}, 'Emails'),
    box('syncAlert', 'Tell me if Garmin or my iPhone Shortcut stops syncing'),
    box('weekly', 'Weekly recap, on Mondays'),
    box('monthly', 'Monthly recap'),
    h('p', { class: 'muted small' }, 'Recaps contain training totals only. Needs email to be set up by your admin.'));
}
