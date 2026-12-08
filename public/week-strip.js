// The week at a glance: a dot under every day you trained. Tap a day to open it; the month name opens the calendar.
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shift = (date, n) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + n); return localDate(d); };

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
  async function draw() {
    const dow = new Date(`${anchor}T12:00:00`).getDay();
    const lead = c.weekStart() === 'sun' ? dow : (dow + 6) % 7;
    const start = shift(anchor, -lead);
    const end = shift(start, 6);
    const set = new Set([...(await days(Number(start.slice(0, 4)))), ...(await days(Number(end.slice(0, 4))))]);
    const today = localDate();
    const month = new Date(`${anchor}T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    c.fill(box,
      h('div', { class: 'dash-head' }, h('a', { class: 'week-month', href: '/calendar', onclick: nav }, month, ' ›'),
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
