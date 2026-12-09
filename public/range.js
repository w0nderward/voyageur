// The time frames on Trends.

const pad = (n) => String(n).padStart(2, '0');
export const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shiftDays = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return isoOf(d); };

export const PERIODS = [['year', 'This year'], ['week', 'This week'], ['7d', 'Last 7 days'], ['month', 'This month'], ['lastmonth', 'Last month'],
  ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['12m', 'Last 12 months'], ['all', 'All time'], ['custom', 'Custom range…']];

// The first and last day of a period, from the date on the device.
export function periodDates(key, today, custom = {}) {
  const d = new Date(`${today}T12:00:00`);
  const first = (y, m) => isoOf(new Date(y, m, 1, 12));
  switch (key) {
    case 'year': return { from: first(d.getFullYear(), 0), to: today };
    case 'week': return { from: shiftDays(today, -((d.getDay() + 6) % 7)), to: today };
    case '7d': return { from: shiftDays(today, -6), to: today };
    case 'month': return { from: first(d.getFullYear(), d.getMonth()), to: today };
    case 'lastmonth': return { from: first(d.getFullYear(), d.getMonth() - 1), to: shiftDays(first(d.getFullYear(), d.getMonth()), -1) };
    case '30d': return { from: shiftDays(today, -29), to: today };
    case '90d': return { from: shiftDays(today, -89), to: today };
    case '12m': return { from: shiftDays(today, -364), to: today };
    case 'all': return { from: '1990-01-01', to: today };
    case 'custom': return { from: custom.from || shiftDays(today, -29), to: custom.to || today };
    default: return null;
  }
}

// The dropdown, and two date boxes when "Custom range" is chosen. Changing it opens the Summary for that period.
export function periodPicker(c, key) {
  const { h } = c;
  const open = (k) => c.go(k === 'year' ? '/trends' : `/trends?period=${k}`);
  const main = [['year', 'Year'], ['month', 'Month'], ['week', 'Week']];
  return h('div', { class: 'stack period-picker' }, h('div', { class: 'switch period-switch', role: 'group', 'aria-label': 'Time frame' },
    main.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(k === key), onclick: () => open(k) }, l))));
}
