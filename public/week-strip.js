import { openModal } from './scores.js';

// The week at a glance: a dot under every day you trained. Tap a day to open it; the month name opens the whole month.
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shift = (date, n) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + n); return localDate(d); };

const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1, 12); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };

export function weekStrip(c) {
  const { h, nav } = c;
  const box = h('div', { class: 'card week-card' });
  let anchor = localDate();
  const trained = new Map();
  async function days(year) {
    if (trained.has(year)) return trained.get(year);
    const set = new Set();
    try { for (const a of (await c.api(`/api/calendar?year=${year}`)).items) set.add(a.local_date); } catch { /* the strip still works without dots */ }
    trained.set(year, set);
    return set;
  }
  // The whole month in a popup: a dot on the days you trained, tap a day to open it.
  async function monthSheet(start) {
    let ym = start.slice(0, 7);
    const grid = h('div', { class: 'stack' });
    const dlg = openModal(c, 'month-title', 'Month', grid);
    const paint = async () => {
      const [y, m] = ym.split('-').map(Number);
      const set = await days(y);
      const first = new Date(y, m - 1, 1, 12);
      const lead = c.weekStart() === 'sun' ? first.getDay() : (first.getDay() + 6) % 7;
      const count = new Date(y, m, 0).getDate();
      const today = localDate();
      const heads = (c.weekStart() === 'sun' ? ['S', 'M', 'T', 'W', 'T', 'F', 'S'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S']);
      const cells = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, n) => `${ym}-${pad(n + 1)}`)];
      c.fill(grid,
        h('div', { class: 'dash-head' }, h('strong', {}, first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })), h('span', { class: 'row' },
          h('button', { type: 'button', class: 'quiet', 'aria-label': 'Earlier month', onclick: () => { ym = shiftMonth(ym, -1); paint(); } }, '‹'),
          h('button', { type: 'button', class: 'quiet', 'aria-label': 'Later month', disabled: shiftMonth(ym, 1) > today.slice(0, 7), onclick: () => { ym = shiftMonth(ym, 1); paint(); } }, '›'))),
        h('div', { class: 'month-grid' }, heads.map((x) => h('span', { class: 'tiny muted' }, x)), cells.map((dt) => (dt === null ? h('span', {}) : h('a', { class: `day-pick${dt === today ? ' on' : ''}`, href: `/timeline?date=${dt}`, 'aria-label': `${c.fmtDate(dt)}${set.has(dt) ? ', you trained' : ''}`, onclick: (e) => { dlg.close(); nav(e); } },
          h('strong', {}, String(Number(dt.slice(8)))), h('span', { class: `dot${set.has(dt) ? ' on' : ''}`, 'aria-hidden': 'true' }))))),
        h('p', { class: 'small' }, h('a', { href: '/calendar', onclick: (e) => { dlg.close(); nav(e); } }, 'Open the full-year calendar')));
    };
    paint();
  }
  async function draw() {
    const dow = new Date(`${anchor}T12:00:00`).getDay();
    const lead = c.weekStart() === 'sun' ? dow : (dow + 6) % 7;
    const start = shift(anchor, -lead);
    const end = shift(start, 6);
    const set = new Set([...(await days(Number(start.slice(0, 4)))), ...(await days(Number(end.slice(0, 4))))]);
    const today = localDate();
    const month = new Date(`${anchor}T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    c.fill(box,
      h('div', { class: 'dash-head' }, h('button', { type: 'button', class: 'week-month quiet', onclick: () => monthSheet(anchor) }, month, ' ›'),
        h('span', { class: 'row' },
          h('button', { type: 'button', class: 'quiet', 'aria-label': 'Earlier week', onclick: () => { anchor = shift(anchor, -7); draw(); } }, '‹'),
          h('button', { type: 'button', class: 'quiet', 'aria-label': 'Later week', disabled: shift(start, 7) > today, onclick: () => { anchor = shift(anchor, 7); draw(); } }, '›'))),
      h('div', { class: 'day-strip' }, Array.from({ length: 7 }, (_, n) => {
        const dt = shift(start, n);
        return h('a', { class: `day-pick${dt === today ? ' on' : ''}`, href: `/timeline?date=${dt}`, onclick: nav, 'aria-label': `${c.fmtDate(dt)}${set.has(dt) ? ', you trained' : ''}`, 'aria-current': dt === today ? 'date' : null },
          h('span', { class: 'tiny muted' }, new Date(`${dt}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' })), h('strong', {}, String(Number(dt.slice(8)))), h('span', { class: `dot${set.has(dt) ? ' on' : ''}`, 'aria-hidden': 'true' }));
      })));
  }
  draw();
  return box;
}
