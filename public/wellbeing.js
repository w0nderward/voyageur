import { areaTabs } from './areas.js';
import { skeleton } from './skeleton.js';
import { ringsCard } from './rings.js';
import { scoresCard } from './scores.js';
import { autoSection } from './day-auto.js';
import { dirtyForms, confirmLeave, forget } from './guard.js';
import { count } from './format.js';
import { openModal } from './scores.js';
// The journal, the body log (blood pressure, lab results, cycle), the day view and how a workout felt.
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shift = (date, n) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + n); return localDate(d); };
const hm = (s) => `${Math.floor(s / 3600)}h ${pad(Math.floor((s % 3600) / 60))}m`;
const FEEL = ['Awful', 'Tough', 'Okay', 'Good', 'Great'];
const MOOD = ['Low', 'Down', 'Okay', 'Good', 'Great'];
const BAND = { normal: 'Normal', elevated: 'Elevated', stage1: 'High (stage 1)', stage2: 'High (stage 2)', crisis: 'Very high' };

export const healthTabs = (c, current) => areaTabs(c, current);

// A chart needs readings on two different days: two on one day would draw a line straight up.
const dayCount = (list) => new Set(list.map((r) => r.date)).size;
const field = (h, label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
const flash = (c, box, text) => { box.replaceChildren(c.h('p', { class: 'small', role: 'status' }, text)); };

// ---------------------------------------------------------------- journal
export async function viewJournal(c) {
  const { h } = c;
  const body = h('div', { class: 'stack page-stack prog journal-page' }, skeleton(h, 'page'));
  c.shell(h('div', {}, h('h1', {}, 'Journal'), body));
  const msg = h('div', { role: 'alert' });
  let d;
  try { d = await c.api(`/api/journal?today=${localDate()}`); } catch (e) { return c.showError(body, e); }
  let date = localDate();
  const form = h('div', { class: 'journal-tiles' });
  const effects = h('div', { class: 'card stack' });

  async function paint(entry) {
    const habits = { ...entry.habits };
    let mood = entry.mood;
    const auto = entry.auto || {};
    const flagBoxes = {};
    let refreshSaid = () => {};
    const tickFlag = (key) => { habits[key] = true; if (flagBoxes[key]) flagBoxes[key].checked = true; refreshSaid(); };
    const flags = d.habits.filter((x) => x.kind === 'flag').map((x) => {
      const box = h('input', { type: 'checkbox', checked: habits[x.key] === true, onchange: (e) => { if (e.target.checked) habits[x.key] = true; else delete habits[x.key]; } });
      flagBoxes[x.key] = box;
      box.dataset.label = x.label;
      return [x.group, h('label', { class: 'radio chip-check', title: auto[x.key] || null }, box, x.label, auto[x.key] ? h('span', { class: 'muted tiny' }, auto[x.key].replace(/(\d\d:\d\d):\d\d/, '$1')) : null)];
    });
    // Adding a cup of caffeine on today's page after 2 pm ticks "Caffeine after 2 pm" by itself.
    const noteCaffeine = (key, added) => { if (key === 'caffeine' && added > 0 && date === localDate() && new Date().getHours() >= 14) tickFlag('late_caffeine'); };
    const counts = d.habits.filter((x) => x.kind === 'count').map((x) => {
      const input = h('input', { type: 'number', min: 0, max: x.max, step: 1, inputmode: 'numeric', value: String(habits[x.key] || 0), 'aria-label': `${x.label}, ${x.unit}`, onchange: (e) => { const was = habits[x.key] || 0; habits[x.key] = Math.max(0, Math.min(x.max, Math.trunc(Number(e.target.value) || 0))); e.target.value = String(habits[x.key]); noteCaffeine(x.key, habits[x.key] - was); } });
      const step = (n) => () => { const was = Number(input.value) || 0; input.value = String(Math.max(0, Math.min(x.max, was + n))); habits[x.key] = Number(input.value); noteCaffeine(x.key, habits[x.key] - was); };
      return [x.group, h('div', { class: 'journal-count' }, h('span', {}, `${x.label} `, h('span', { class: 'muted small' }, `(${x.unit})`)), h('div', { class: 'stepper' }, h('button', { type: 'button', 'aria-label': `One less ${x.label.toLowerCase()}`, onclick: step(-1) }, '−'), input, h('button', { type: 'button', 'aria-label': `One more ${x.label.toLowerCase()}`, onclick: step(1) }, '+')))];
    });
    const note = h('textarea', { rows: 3, maxlength: 500, 'aria-label': 'Note' }, entry.note || '');
    const moods = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Mood' }, MOOD.map((m, i) => h('label', {}, h('input', { type: 'radio', name: 'mood', value: i + 1, checked: mood === i + 1, onchange: () => { mood = i + 1; } }), m)));
    // Another day replaces what is on the form, so unsaved changes get the usual question first.
    const go = async (to) => {
      if (!to || to > localDate()) return;
      if (to !== date && dirtyForms().includes(form) && !(await confirmLeave())) { day.value = date; return; }
      date = to;
      try { paint(await c.api(`/api/journal/day?date=${date}`)); forget(form); } catch (x) { c.showError(msg, x); }
    };
    const day = h('input', { type: 'date', value: date, max: localDate(), 'aria-label': 'Any day', 'data-noguard': true, onchange: (e) => go(e.target.value) });
    // The week around the day you are on, with a tick on the days you logged.
    const logged = new Set([...d.recent.map((e) => e.date), ...(Object.keys(habits).length || mood || entry.note ? [date] : [])]);
    const dow = new Date(`${date}T12:00:00`).getDay();
    const lead = c.weekStart() === 'sun' ? dow : (dow + 6) % 7;
    const start = shift(date, -lead);
    const strip = h('div', { class: 'day-strip', role: 'group', 'aria-label': 'Week' },
      h('button', { type: 'button', class: 'quiet', 'aria-label': 'Earlier week', onclick: () => go(shift(date, -7)) }, '‹'),
      ...Array.from({ length: 7 }, (_, n) => {
        const dt = shift(start, n);
        const future = dt > localDate();
        return h('button', { type: 'button', class: `day-pick${dt === date ? ' on' : ''}`, disabled: future, 'aria-current': dt === date ? 'date' : null, 'aria-label': c.fmtDate(dt), onclick: () => go(dt) },
          h('span', { class: 'tiny muted' }, new Date(`${dt}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' })), h('strong', {}, String(Number(dt.slice(8)))), h('span', { class: `dot${logged.has(dt) ? ' on' : ''}`, 'aria-hidden': 'true' }));
      }),
      h('button', { type: 'button', class: 'quiet', 'aria-label': 'Later week', disabled: shift(start, 7) > localDate(), onclick: () => go(shift(date, 7)) }, '›'));
    // Water, alcohol and caffeine are three tiles; soreness is a row of numbers; habits fold by group.
    const tiles = h('div', { class: 'journal-counts' });
    const scales = [];
    for (const x of d.habits.filter((y) => y.kind === 'count')) {
      const el = counts.find(([, node]) => node.querySelector('input').getAttribute('aria-label') === `${x.label}, ${x.unit}`)[1];
      if (x.key !== 'soreness') { tiles.append(h('div', { class: 'card journal-tile' }, el)); continue; }
      const seg = h('div', { class: 'p-seg six', role: 'group', 'aria-label': `${x.label}, ${x.unit}` }, Array.from({ length: x.max + 1 }, (_, n) => h('button', { type: 'button', 'aria-pressed': String((habits[x.key] || 0) === n), onclick: () => {
        const input = el.querySelector('input'); input.value = String(n); input.dispatchEvent(new Event('change', { bubbles: true }));
        seg.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === n)));
      } }, String(n))));
      el.hidden = true;
      scales.push(h('div', { class: 'card stack' }, h('div', { class: 'row' }, h('strong', { class: 'grow' }, x.label), h('span', { class: 'small muted' }, x.unit)), seg, el));
    }
    const folds = d.groups.map(([key, label]) => {
      const fs = flags.filter(([g]) => g === key).map(([, el]) => el);
      if (!fs.length) return null;
      const said = h('span', { class: 'small muted' });
      const say = () => { said.textContent = fs.map((el) => el.querySelector('input')).filter((i) => i.checked).map((i) => i.dataset.label).join(', ') || 'Nothing logged'; };
      const fold = h('details', { class: 'fold journal-group', onchange: say }, h('summary', {}, h('strong', {}, label), said), h('div', { class: 'chips' }, fs));
      fold.say = say;
      say();
      return fold;
    }).filter(Boolean);
    refreshSaid = () => folds.forEach((x) => x.say());
    c.fill(form,
      h('section', { class: 'card stack journal-week' }, h('div', { class: 'dash-head' }, h('h2', {}, date === localDate() ? 'Today' : c.fmtDate(date)), day), strip),
      h('section', { class: 'card stack' }, h('strong', {}, 'Mood'), moods),
      tiles, ...scales,
      h('h2', { class: 'section-title' }, 'Habits'),
      h('div', { class: 'card p-list p-folds' }, folds),
      h('section', { class: 'card stack journal-auto' }, autoSection(c, entry, date, () => go(date))),
      h('section', { class: 'card stack journal-save' }, field(h, 'Note', note),
        h('button', { class: 'primary journal-go', onclick: async () => {
          try { await c.api('/api/journal', { method: 'PUT', body: { date, habits, mood, note: note.value, off: Object.keys(auto).filter((k) => habits[k] !== true) } }); flash(c, msg, 'Saved.'); } catch (x) { c.showError(msg, x); }
        } }, 'Save'), h('span', { class: 'muted small' }, 'Sleep and recovery readings are matched to the next morning.'),
        Object.keys(auto).length ? h('p', { class: 'muted tiny' }, 'Habits with a reason beside them were ticked from your own data. Untick any that are wrong.') : null, msg));
  }
  paint(d.today);

  const row = (e) => `${hm(Math.abs(e.diff))}`;
  const eff = d.effects.filter((x) => x.sleep || x.resting_hr || x.hrv);
  c.fill(effects, h('h2', {}, 'What your nights say'),
    eff.length ? h('table', { class: 'list small' }, h('thead', {}, h('tr', {}, h('th', {}, 'Habit'), h('th', { class: 'r' }, 'Days'), h('th', { class: 'r' }, 'Sleep'), h('th', { class: 'r' }, 'Resting HR'), h('th', { class: 'r' }, 'HRV'))),
      h('tbody', {}, eff.map((x) => h('tr', {}, h('td', {}, x.label), h('td', { class: 'r muted' }, `${x.days} / ${x.days + x.without}`),
        h('td', { class: 'r' }, x.sleep ? `${x.sleep.diff < 0 ? '−' : '+'}${Math.round(Math.abs(x.sleep.diff) / 60)} min` : '–'),
        h('td', { class: 'r' }, x.resting_hr ? `${x.resting_hr.diff < 0 ? '−' : '+'}${Math.abs(x.resting_hr.diff).toFixed(1)} bpm` : '–'),
        h('td', { class: 'r' }, x.hrv ? `${x.hrv.diff < 0 ? '−' : '+'}${Math.abs(x.hrv.diff).toFixed(0)} ms` : '–')))))
      : h('p', { class: 'muted' }, `Log for a few weeks and this fills in. It needs at least 4 days with and without a habit. You have ${count(d.days, 'day')} logged so far.`),
    h('p', { class: 'tiny muted' }, 'The next morning on days you did it, against the next morning on days you did not. A pattern, not a cause.'));
  const on = c.settings().journalScores !== false;
  const scoresBox = h('input', { type: 'checkbox', id: 'journal-scores', checked: on, onchange: async (e) => {
    const next = e.target.checked;
    try { await c.api('/api/settings', { method: 'PUT', body: { journalScores: next } }); c.settings().journalScores = next; flash(c, scoresMsg, next ? 'Your Journal now adjusts your scores.' : 'Your scores ignore the Journal.'); } catch (x) { e.target.checked = !next; c.showError(scoresMsg, x); }
  } });
  const scoresMsg = h('div', { role: 'status' });
  const scoresCard = h('div', { class: 'card stack' }, h('h2', {}, 'In your scores'),
    h('p', { class: 'small' }, 'What you log here nudges your scores a little. Habits from today count toward tomorrow morning’s Recovery and Sleep (alcohol, nicotine, caffeine after 2 pm, a late meal, screens before bed, being ill, high soreness, a hot or noisy room, stress, travel, daylight, stretching, meditation, water). A stressful day or travel adds a little to that day’s Strain. Energy follows from those. Each score shows the nudge on its own line, and the most it can move is 6 points for Recovery, 10 for Sleep and 1 for Strain. These are rules of thumb, not measurements of you.'),
    h('label', { class: 'radio small', for: 'journal-scores' }, scoresBox, 'Let my Journal adjust my scores'), scoresMsg);
  const recent = h('div', { class: 'card stack' }, h('h2', {}, 'Recent days'),
    d.recent.length ? h('ul', { class: 'plain' }, d.recent.map((e) => h('li', {}, h('strong', {}, c.fmtDate(e.date)), ' ',
      h('span', { class: 'muted small' }, [e.mood ? `Mood ${MOOD[e.mood - 1].toLowerCase()}` : null, ...Object.entries(e.habits).map(([k, v]) => { const x = d.habits.find((y) => y.key === k); return x ? (v === true ? x.label : `${x.label} ${v}`) : null; })].filter(Boolean).join(' · ')),
      e.note ? h('div', { class: 'small' }, e.note) : null))) : h('p', { class: 'muted' }, 'Nothing logged yet.'));
  const fold = (title, card) => h('details', { class: 'fold' }, h('summary', {}, h('strong', {}, title)), card);
  body.append(h('div', { class: 'card p-list p-folds' }, fold('How this changes your scores', scoresCard), fold('What your nights say', effects), fold('Recent days', recent)));
  body.prepend(form);
  body.querySelector(':scope > .skeleton')?.remove();
}

// ---------------------------------------------------------------- body: blood pressure, labs, cycle
const BODY_TABS = [['pressure', 'Blood pressure'], ['labs', 'Lab results'], ['cycle', 'Cycle']];

export async function viewBody(c) {
  const { h, nav } = c;
  const tab = BODY_TABS.some(([k]) => k === new URLSearchParams(location.search).get('tab')) ? new URLSearchParams(location.search).get('tab') : 'pressure';
  const body = h('div', { class: 'stack page-stack prog body-page' }, skeleton(h, 'page'));
  c.shell(h('div', {}, h('h1', {}, 'Body'),
    h('nav', { class: 'subtabs small-tabs', 'aria-label': 'Body log' }, BODY_TABS.map(([k, label]) => h('a', { href: `/body?tab=${k}`, onclick: nav, 'aria-current': k === tab ? 'page' : null }, label))), body));
  try { await ({ pressure, labs, cycle }[tab])(c, body); } catch (e) { c.showError(body, e); }
}

async function pressure(c, body) {
  const { h } = c;
  const d = await c.api(`/api/bp?today=${localDate()}`);
  const msg = h('div', { role: 'alert' });
  const date = h('input', { type: 'date', value: localDate(), max: localDate(), 'aria-label': 'Date' });
  const time = h('input', { type: 'time', 'aria-label': 'Time' });
  const sys = h('input', { type: 'number', inputmode: 'numeric', min: 50, max: 260, required: true, 'aria-label': 'Top number (systolic)' });
  const dia = h('input', { type: 'number', inputmode: 'numeric', min: 30, max: 160, required: true, 'aria-label': 'Bottom number (diastolic)' });
  const pulse = h('input', { type: 'number', inputmode: 'numeric', min: 20, max: 250, 'aria-label': 'Pulse (optional)' });
  const avg = d.average;
  const readings = d.readings;
  const addForm = h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault();
      try {
        const r = await c.api('/api/bp', { method: 'POST', body: { date: date.value, time: time.value || null, systolic: Number(sys.value), diastolic: Number(dia.value), pulse: pulse.value ? Number(pulse.value) : null } });
        if (r.band.key === 'crisis') { msg.replaceChildren(h('div', { class: 'notice', role: 'alert' }, 'That reading is very high. If you have chest pain, trouble breathing or weakness, call emergency services. Otherwise rest, measure again in 5 minutes and get medical advice if it stays this high.')); return; }
        document.querySelector('dialog[open]')?.close(); viewBody(c);
      } catch (x) { c.showError(msg, x); }
    } },       h('div', { class: 'grid2' }, field(h, 'Date', date), field(h, 'Time (optional)', time), field(h, 'Top number', sys), field(h, 'Bottom number', dia), field(h, 'Pulse (optional)', pulse)),
      h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Add'), h('span', { class: 'muted small' }, 'Readings from Apple Health come in with an export import or the Shortcut.')), msg);
  c.fill(body,
    h('div', { class: 'card stack lead-tile dk dk-plum' }, h('h2', {}, 'Blood pressure'),
      avg ? h('div', {}, h('div', { class: 'dash-value' }, `${avg.systolic}/${avg.diastolic}`, h('span', { class: 'muted small' }, ' mmHg')), h('div', { class: `small band ${avg.band.key}` }, `${avg.band.label} · average of ${count(avg.n, 'reading')} in 30 days`)) : h('p', { class: 'muted' }, 'No readings in the last 30 days.'),
      dayCount(readings) > 1 ? bpChart(c, readings.slice(0, 30).reverse()) : null,
      h('p', { class: 'tiny muted' }, 'Bands follow the American Heart Association. A guide, not a diagnosis. For a reading of 180/120 or more, or with chest pain, breathlessness or weakness, get medical help.')),
    h('button', { type: 'button', class: 'primary journal-go', onclick: () => openModal(c, 'bp-add', 'Add a reading', addForm) }, 'Add a reading'),
    readingsCard(c, readings, msg));
}

// Top and bottom numbers on one small chart, with the range and the dates named.
function bpChart(c, list) {
  const NS = 'http://www.w3.org/2000/svg';
  const all = list.flatMap((r) => [r.systolic, r.diastolic]);
  const lo = Math.min(...all); const hi = Math.max(...all);
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 100 50', preserveAspectRatio: 'none', class: 'bp-chart', role: 'img', 'aria-label': `Readings from ${c.fmtDate(list[0].date)} to ${c.fmtDate(list.at(-1).date)}, between ${lo} and ${hi} mmHg` })) svg.setAttribute(k, v);
  for (const key of ['systolic', 'diastolic']) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', list.map((r, i) => `${i ? 'L' : 'M'}${((i / (list.length - 1)) * 100).toFixed(1)} ${(47 - ((r[key] - lo) / (hi - lo || 1)) * 44).toFixed(1)}`).join(''));
    path.setAttribute('class', key);
    svg.append(path);
  }
  return c.h('div', {}, svg, c.h('div', { class: 'row tiny muted' }, c.h('span', { class: 'bp-key systolic' }, 'Top'), c.h('span', { class: 'bp-key diastolic' }, 'Bottom'), c.h('span', { class: 'grow' }), c.h('span', {}, `${lo} to ${hi} mmHg · ${c.fmtDate(list[0].date)} to ${c.fmtDate(list.at(-1).date)}`)));
}

// The last three readings, and the rest on request.
function readingsCard(c, readings, msg) {
  const { h } = c;
  const row = (r) => h('div', { class: 'p-row' },
    h('span', { class: 'grow' }, h('strong', { class: 'num' }, `${r.systolic}/${r.diastolic}`), h('span', { class: 'small muted' }, `${c.fmtDate(r.date)}${r.time ? ` ${r.time}` : ''}${r.pulse ? ` · ${r.pulse} bpm` : ''}`)),
    h('span', { class: `small band ${r.band}` }, BAND[r.band]),
    h('button', { class: 'quiet small', 'aria-label': `Delete the reading from ${c.fmtDate(r.date)}`, onclick: async () => { if (!confirm('Delete this reading?')) return; try { await c.api(`/api/bp/${r.id}`, { method: 'DELETE' }); viewBody(c); } catch (x) { c.showError(msg, x); } } }, 'Delete'));
  const list = h('div', { class: 'card p-list' }, readings.slice(0, 3).map(row));
  const all = readings.length > 3 ? h('button', { type: 'button', class: 'link-btn p-center', onclick: () => { list.append(...readings.slice(3, 60).map(row)); all.remove(); } }, `Show all ${readings.length}`) : null;
  return h('div', { class: 'stack' }, h('h2', { class: 'section-title' }, 'Readings'), readings.length ? list : h('p', { class: 'muted' }, 'Nothing yet.'), all, msg);
}

async function labs(c, body) {
  const { h } = c;
  const d = await c.api('/api/labs');
  const msg = h('div', { role: 'alert' });
  const f = Object.fromEntries(['name', 'value', 'unit', 'low', 'high'].map((k) => [k, h('input', { type: k === 'value' || k === 'low' || k === 'high' ? 'number' : 'text', step: 'any', 'aria-label': k, maxlength: 60 })]));
  const date = h('input', { type: 'date', value: localDate(), max: localDate(), 'aria-label': 'Date' });
  const paste = h('textarea', { rows: 4, placeholder: '2026-01-05, Ferritin, 48, ng/mL, 30, 300', 'aria-label': 'Paste rows' });
  const FLAG = { low: 'Below range', high: 'Above range', ok: 'In range' };
  c.fill(body,
    d.tests.length ? d.tests.map((t) => h('div', { class: 'card stack' },
      h('div', { class: 'dash-head' }, h('h2', {}, t.name), h('span', { class: `small band ${t.latest.flag === 'ok' ? 'normal' : t.latest.flag ? 'stage1' : ''}` }, t.latest.flag ? FLAG[t.latest.flag] : '')),
      h('div', { class: 'dash-value' }, `${t.latest.value}`, h('span', { class: 'muted small' }, ` ${t.unit || ''} · ${c.fmtDate(t.latest.date)}`)),
      t.latest.low != null || t.latest.high != null ? h('div', { class: 'small muted' }, `Range ${t.latest.low ?? '…'} to ${t.latest.high ?? '…'}`) : null,
      t.change != null ? h('div', { class: 'small muted' }, `${t.change > 0 ? '+' : t.change < 0 ? '−' : ''}${Math.abs(Math.round(t.change * 100) / 100)} since the one before`) : null,
      dayCount(t.results) > 1 ? c.lineChart(t.results.map((r) => [r.date, r.value]), { height: 80, y: t.unit || 'Result', x: 'Date', fmt: (v) => String(Math.round(v * 100) / 100) }) : null,
      h('details', {}, h('summary', { class: 'small muted' }, t.results.length === 1 ? 'The one result' : `All ${t.results.length} results`), h('table', { class: 'list small' }, h('tbody', {}, t.results.slice().reverse().map((r) => h('tr', {}, h('td', {}, c.fmtDate(r.date)), h('td', { class: 'num' }, `${r.value} ${r.unit || ''}`), h('td', { class: 'muted' }, r.flag ? FLAG[r.flag] : ''),
        h('td', { class: 'r' }, h('button', { class: 'quiet small', 'aria-label': `Delete ${t.name} from ${c.fmtDate(r.date)}`, onclick: async () => { try { await c.api(`/api/labs/${r.id}`, { method: 'DELETE' }); viewBody(c); } catch (x) { c.showError(msg, x); } } }, 'Delete')))))))))
      : h('div', { class: 'card' }, h('h2', {}, 'Lab results'), h('p', { class: 'muted' }, 'Add results from blood tests to follow them over time. They stay on your server and are never shared with friends.')),
    h('form', { class: 'card stack', onsubmit: async (e) => {
      e.preventDefault();
      try { await c.api('/api/labs', { method: 'POST', body: { date: date.value, name: f.name.value, value: f.value.value, unit: f.unit.value, low: f.low.value, high: f.high.value } }); viewBody(c); } catch (x) { c.showError(msg, x); }
    } }, h('h2', {}, 'Add a result'),
      h('div', { class: 'grid2' }, field(h, 'Date', date), field(h, 'Test (for example LDL)', f.name), field(h, 'Result', f.value), field(h, 'Unit', f.unit), field(h, 'Lower limit (optional)', f.low), field(h, 'Upper limit (optional)', f.high)),
      h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Add'))),
    h('div', { class: 'card stack' }, h('h2', {}, 'Paste several'),
      h('p', { class: 'small muted' }, 'One result per line: date, test, result, unit, lower limit, upper limit. Commas, tabs or semicolons. A header line is skipped.'), paste,
      h('div', { class: 'row' }, h('button', { onclick: async () => {
        try {
          const r = await c.api('/api/labs/import', { method: 'POST', body: { text: paste.value } });
          if (r.rejected.length) { msg.replaceChildren(h('div', { class: 'notice' }, `Added ${r.added}. Skipped: ${r.rejected.slice(0, 5).join('; ')}`)); const next = await c.api('/api/labs'); d.tests = next.tests; } else viewBody(c);
        } catch (x) { c.showError(msg, x); }
      } }, 'Import')), msg),
    h('p', { class: 'tiny muted' }, 'Reference ranges differ between labs, so use the limits printed on your report. Voyageur only compares a result with the limits you give it.'));
}

async function cycle(c, body) {
  const { h } = c;
  if (!c.settings().cycleTracking) {
    return c.fill(body, h('div', { class: 'card stack' }, h('h2', {}, 'Cycle tracking'),
      h('p', {}, 'Mark period days to see your usual cycle length and when the next one is likely. It is off until you turn it on, stays on your server, and is never shared with friends.'),
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: async () => { await c.api('/api/settings', { method: 'PUT', body: { cycleTracking: true } }); await c.reloadMe(); viewBody(c); } }, 'Turn on cycle tracking'))));
  }
  const d = await c.api(`/api/cycle?today=${localDate()}`);
  const set = new Set(d.days);
  const msg = h('div', { role: 'alert' });
  const grid = h('div', { class: 'cycle-grid', role: 'group', 'aria-label': 'Last 6 weeks. Press a day to mark or clear it.' });
  const today = localDate();
  const days = Array.from({ length: 42 }, (_, i) => shift(today, i - 41));
  for (const date of days) {
    const on = set.has(date);
    grid.append(h('button', { type: 'button', class: `cycle-day${on ? ' on' : ''}${date === today ? ' today' : ''}`, 'aria-pressed': String(on), 'aria-label': c.fmtDate(date), title: c.fmtDate(date), onclick: async (e) => {
      const now = e.currentTarget.getAttribute('aria-pressed') !== 'true';
      try { await c.api('/api/cycle', { method: 'PUT', body: now ? { add: [date] } : { remove: [date] } }); e.currentTarget.setAttribute('aria-pressed', String(now)); e.currentTarget.classList.toggle('on', now); if (now) set.add(date); else set.delete(date); } catch (x) { c.showError(msg, x); }
    } }, String(Number(date.slice(8)))));
  }
  c.fill(body,
    h('div', { class: 'card stack' }, h('h2', {}, 'Cycle'),
      d.last ? h('div', { class: 'dash-value' }, d.day ? `Day ${d.day}` : 'Between cycles', h('span', { class: 'muted small' }, ` · last started ${c.fmtDate(d.last)}`)) : h('p', { class: 'muted' }, 'Mark your period days below to begin.'),
      h('div', { class: 'small muted' }, d.avgCycle ? `Usual cycle ${d.avgCycle} days${d.avgPeriod ? `, period about ${d.avgPeriod} days` : ''}. ${d.next ? `Next likely around ${c.fmtDate(d.next)}.` : ''}` : 'After two full cycles this shows your usual length and a forecast.'),
      h('p', { class: 'tiny muted' }, 'A forecast from your own past dates, not birth control and not a medical prediction.')),
    h('div', { class: 'card stack' }, h('h3', {}, 'Mark period days'), grid, msg),
    h('div', { class: 'card stack' }, h('h3', {}, 'Turn off'), h('p', { class: 'small muted' }, 'Hides this section. Your marked days stay until you clear them.'),
      h('div', { class: 'row' }, h('button', { onclick: async () => { await c.api('/api/settings', { method: 'PUT', body: { cycleTracking: false } }); await c.reloadMe(); viewBody(c); } }, 'Turn off'))));
}

// ---------------------------------------------------------------- day view
// Everything recorded on one day: its scores and rings, the body readings, the events and the journal.
// The Day page and the Summary page (when a past day is chosen at the top) both show this.
export async function dayContent(c, body, want, goTo) {
  const { h, nav } = c;
  const go = (date) => (e) => { e.preventDefault(); goTo(date); };
  let d;
  let je = null;
  try { [d, je] = await Promise.all([c.api(`/api/timeline?date=${want}&today=${localDate()}`), c.api(`/api/journal/day?date=${want}`).catch(() => null)]); } catch (e) { return c.showError(body, e); }
  const sc = d.scores;
  const bits = [];
  const b = d.body;
  if (b.sleep_s) bits.push(['Sleep', hm(b.sleep_s)]);
  if (b.resting_hr) bits.push(['Resting HR', `${Math.round(b.resting_hr)} bpm`]);
  const hrv = b.hrv_rmssd ?? b.hrv_sdnn;
  if (hrv) bits.push(['HRV', `${Math.round(hrv)} ms`]);
  if (b.steps) bits.push(['Steps', Math.round(b.steps).toLocaleString('en-US')]);
  if (b.stress) bits.push(['Stress', `${Math.round(b.stress)} of 100`]);
  if (b.weight_kg) bits.push(['Weight', c.mi() ? `${(b.weight_kg * 2.20462).toFixed(1)} lb` : `${b.weight_kg.toFixed(1)} kg`]);
  const item = (time, title, sub, href) => h('li', { class: 'tl-item' }, h('span', { class: 'tl-time muted small' }, time || ''), h('div', {}, href ? h('a', { href, onclick: nav }, title) : h('strong', {}, title), sub ? h('div', { class: 'small muted' }, sub) : null));
  const items = [
    ...d.activities.map((a) => ({ at: a.time || '12:00', node: item(a.time, a.name || c.sports[a.sport] || a.sport, [a.distance_m ? c.fmtDist(a.distance_m, 1) : null, a.duration_s ? hm(a.duration_s) : null, a.reflection?.feel ? `Felt ${FEEL[a.reflection.feel - 1].toLowerCase()}` : null].filter(Boolean).join(' · '), `/activities/${a.id}`) })),
    ...d.strength.map(() => ({ at: '12:30', node: item('', 'Strength session', null, '/strength') })),
    ...d.pressure.map((r) => ({ at: r.time || '08:00', node: item(r.time, `Blood pressure ${r.systolic}/${r.diastolic}`, r.pulse ? `${r.pulse} bpm` : null, '/body') })),
    ...d.planned.map((p) => ({ at: '23:59', node: item('Planned', p.title, `${p.race}${p.detail ? ` · ${p.detail}` : ''}`, '/plan') })),
  ].sort((x, y) => x.at.localeCompare(y.at));
  const j = d.journal;
  c.fill(body,
    h('div', { class: 'dash-head' }, h('a', { class: 'btn small', href: `/?date=${shift(want, -1)}`, onclick: go(shift(want, -1)), 'aria-label': 'Previous day' }, '‹'),
      h('h2', {}, want === localDate() ? 'Today' : c.fmtDate(want)),
      want < localDate() ? h('a', { class: 'btn small', href: `/?date=${shift(want, 1)}`, onclick: go(shift(want, 1)), 'aria-label': 'Next day' }, '›') : h('span', {})),
    // The same Today card as Summary, filled with that day's readings.
    scoresCard(c, sc, sc.rings ? ringsCard(c, sc.rings, { embed: true, xp: want === localDate() }) : null, { title: want === localDate() ? 'Today' : 'Scores', past: want !== localDate() }),
    je ? autoSection(c, je, want, () => dayContent(c, body, want, goTo)) : null,
    d.timeOff ? h('div', { class: 'notice' }, `${{ rest: 'Rest', illness: 'Illness', injury: 'Injury' }[d.timeOff.kind]} day${d.timeOff.note ? `: ${d.timeOff.note}` : ''}`) : null,
    bits.length ? h('div', { class: 'card' }, h('div', { class: 'timeline-body' }, bits.map(([l, v]) => h('div', {}, h('div', { class: 'tiny muted' }, l), h('div', {}, v))))) : null,
    h('div', { class: 'card stack' }, h('h2', {}, 'Events'), items.length ? h('ul', { class: 'plain timeline' }, items.map((x) => x.node)) : h('p', { class: 'muted' }, 'Nothing recorded this day.')),
    j ? h('div', { class: 'card stack' }, h('h2', {}, 'Journal'), h('p', { class: 'small' }, [j.mood ? `Mood ${MOOD[j.mood - 1].toLowerCase()}` : null, ...Object.entries(j.habits).map(([k, v]) => (v === true ? k.replace(/_/g, ' ') : `${k.replace(/_/g, ' ')} ${v}`))].filter(Boolean).join(' · ')), j.note ? h('p', {}, j.note) : null, h('a', { class: 'small', href: '/journal', onclick: nav }, 'Edit in the journal'))
      : h('div', { class: 'card row' }, h('span', { class: 'grow muted' }, 'Nothing in the journal for this day.'), h('a', { class: 'btn small', href: '/journal', onclick: nav }, 'Open journal')));
}

// ---------------------------------------------------------------- how a workout felt
export function reflectionCard(c, activityId, effort0 = null) {
  const { h } = c;
  const card = h('div', { class: 'card stack' }, h('h2', {}, 'How did it feel?'), skeleton(h, 'lines'));
  c.api(`/api/reflections/${activityId}`).then((r) => {
    let feel = r.feel;
    let effort = effort0 > 0 ? effort0 : null;
    // How hard it was, 1 to 10. It stays "Not set" until the slider is moved.
    const slider = h('input', { type: 'range', min: 1, max: 10, step: 1, value: effort || 5, class: 'effort-range', 'aria-label': 'Effort, 1 to 10', 'aria-valuetext': effort ? `${effort} of 10` : 'Not set' });
    const shown = h('strong', {}, effort ? `${effort} / 10` : 'Not set');
    const clear = h('button', { type: 'button', class: 'quiet small', hidden: !effort, onclick: () => { effort = null; shown.textContent = 'Not set'; clear.hidden = true; slider.setAttribute('aria-valuetext', 'Not set'); } }, 'Clear');
    slider.addEventListener('input', () => { effort = Number(slider.value); shown.textContent = `${effort} / 10`; clear.hidden = false; slider.setAttribute('aria-valuetext', `${effort} of 10`); });
    const effortRow = h('div', { class: 'effort-row' }, h('div', { class: 'row tight' }, h('span', { class: 'grow small muted' }, 'Effort'), shown, clear), slider, h('div', { class: 'row effort-ends tiny muted' }, h('span', {}, 'Easy'), h('span', { class: 'spacer' }), h('span', {}, 'All out')));
    const msg = h('div', { role: 'status' });
    const note = h('textarea', { rows: 2, maxlength: 500, placeholder: 'Legs, breathing, anything to remember', 'aria-label': 'Note about how it felt' }, r.note || '');
    c.fill(card, h('h2', {}, 'How did it feel?'),
      h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'How it felt' }, FEEL.map((l, i) => h('label', {}, h('input', { type: 'radio', name: `feel${activityId}`, checked: feel === i + 1, onchange: () => { feel = i + 1; } }), l))),
      effortRow, note, h('div', { class: 'row' }, h('button', { onclick: async () => { try { if (effort !== (effort0 > 0 ? effort0 : null)) { await c.api(`/api/activities/${activityId}`, { method: 'PUT', body: { effort } }); effort0 = effort; } await c.api(`/api/reflections/${activityId}`, { method: 'PUT', body: { feel, note: note.value } }); flash(c, msg, 'Saved.'); } catch (x) { c.showError(msg, x); } } }, 'Save'), msg));
  }).catch(() => card.remove());
  return card;
}
