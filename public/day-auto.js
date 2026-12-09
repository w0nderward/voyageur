// The Automatic part of a day: measures worked out from synced data. Tap one to see where it came from or set it by hand.
import { openModal, tappable } from './scores.js';

export function autoSection(c, entry, date, reload) {
  const { h } = c;
  const list = entry?.measures || [];
  if (!list.length) return null;
  const save = async (overrides) => {
    const habits = Object.fromEntries(Object.entries(entry.habits || {}).filter(([k]) => !(entry.auto || {})[k]));
    await c.api('/api/journal', { method: 'PUT', body: { date, habits, mood: entry.mood ?? null, note: entry.note || '', off: entry.off || [], overrides } });
  };
  const status = (m) => {
    if (m.met) return h('span', { class: 'auto-state ok', 'aria-label': 'Done' }, '✓');
    if (m.kind === 'check' || m.overridden) return h('span', { class: 'auto-state no', 'aria-label': 'Not done' }, '✕');
    const pct = m.target ? Math.max(0, Math.min(1, m.value / m.target)) : 0;
    return h('span', { class: 'auto-state ring', style: `--p:${Math.round(pct * 100)}`, role: 'img', 'aria-label': `${Math.round(pct * 100)} percent` });
  };
  const open = (m) => {
    const note = h('div', { role: 'alert' });
    const choose = async (v) => {
      const next = { ...(entry.overrides || {}) };
      if (v === null) delete next[m.key]; else next[m.key] = v;
      try { await save(next); popup.close(); reload(); } catch (e) { c.showError(note, e); }
    };
    const options = h('div', { class: 'stack', hidden: true },
      h('button', { type: 'button', onclick: () => choose(true) }, 'Mark as done'),
      h('button', { type: 'button', onclick: () => choose(false) }, 'Mark as not done'),
      m.overridden ? h('button', { type: 'button', class: 'quiet', onclick: () => choose(null) }, 'Go back to automatic') : null);
    const popup = openModal(c, 'auto-title', `${m.emoji} ${m.label}`,
      h('p', {}, m.met ? 'Done' : 'Not done yet', m.overridden ? ' (set by you)' : '', m.text ? ` · ${m.text}` : ''),
      h('p', { class: 'muted' }, m.about),
      m.rows?.length ? h('table', { class: 'list small' }, h('tbody', {}, m.rows.map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', { class: 'r' }, v))))) : null,
      h('button', { type: 'button', class: 'danger', onclick: (e) => { options.hidden = !options.hidden; e.currentTarget.setAttribute('aria-expanded', String(!options.hidden)); } }, 'Manually override'),
      options, note);
  };
  return h('section', { class: 'stack journal-group auto-group' },
    h('h3', {}, 'Automatic'),
    h('p', { class: 'muted small' }, 'Worked out from your synced data. Tap one to see where it came from.'),
    h('div', { class: 'auto-list' }, list.map((m) => tappable(
      h('div', { class: 'auto-row' }, h('span', { class: 'auto-emoji', 'aria-hidden': 'true' }, m.emoji), h('span', { class: 'grow' }, m.label),
        h('span', { class: 'muted small' }, m.overridden ? 'set by you' : m.text), status(m)),
      m.label, () => open(m), 'where this comes from'))));
}
