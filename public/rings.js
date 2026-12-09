// Close your rings: Move, Strain and Steps, drawn one inside the other, with the last seven days underneath.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
const WHAT = {
  move: 'Minutes of workouts today.',
  strain: 'Reach the effort that suits today’s Recovery (a rest day asks for very little).',
  steps: 'Steps today, against your step goal.',
};
const show = (r) => (r.id === 'steps' ? `${r.value.toLocaleString()} / ${r.goal.toLocaleString()}` : r.id === 'move' ? `${r.value} / ${r.goal} min` : `${r.value.toFixed(1)} / ${r.goal.toFixed(1)}`);

export function ringsCard(c, rings, { xp: showXp = true } = {}) {
  const { h, nav } = c;
  if (!rings) return null;
  const svg = el('svg', { viewBox: '0 0 120 120', class: 'rings-svg', 'aria-hidden': 'true' });
  rings.rings.forEach((r, i) => {
    const rad = 52 - i * 16; const len = 2 * Math.PI * rad;
    svg.append(el('circle', { class: `rg-track rg-${r.id}`, cx: 60, cy: 60, r: rad, transform: 'rotate(-90 60 60)' }));
    // Each lap past 100% is drawn on top of the last, a shade lighter, with a dot at the end of the lap.
    const laps = Math.ceil(r.pct);
    for (let k = 0; k < Math.min(laps, 4); k++) {
      const part = k < laps - 1 ? 1 : r.pct - (laps - 1) || 1;
      if (part > 0) svg.append(el('circle', { class: `rg-fill rg-${r.id} lap${Math.min(k, 3)}`, cx: 60, cy: 60, r: rad, 'stroke-dasharray': `${(Math.min(1, part) * len).toFixed(1)} ${len.toFixed(1)}`, transform: 'rotate(-90 60 60)' }));
    }
    });
  const label = rings.rings.map((r) => `${r.label} ${Math.round(r.pct * 100)} percent`).join(', ');
  const letter = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' });
  const xp = h('p', { class: 'tiny muted rings-xp' }, '1 ring +10 XP · 2 rings +25 · all 3 +50 · +5 per extra lap');
  if (showXp) c.api('/api/game?lite=1').then((d) => {
    if (!d.enabled || !d.rings) return;
    xp.textContent = `${d.rings.today ? `+${d.rings.today} XP today` : '1 ring +10 XP · 2 rings +25 · all 3 +50 · +5 per extra lap'}${d.rings.run ? ` · 🔥 ${d.rings.run} day${d.rings.run === 1 ? '' : 's'} in a row (×${d.rings.mult.toFixed(1)})` : ''}`;
  }).catch(() => {});
  return h('section', { class: 'card rings-card' },
    h('div', { class: 'dash-head' }, h('div', {}, h('h2', {}, rings.all ? 'Rings closed 🎉' : showXp ? 'Close your rings' : 'Rings'), h('span', { class: 'small muted' }, `${rings.closed} of 3 closed${showXp ? ' today' : ''}`)),
      h('a', { class: 'small', href: '/progress', onclick: nav }, 'Goals →')),
    h('div', { class: 'rings-body', role: 'img', 'aria-label': label }, svg,
      h('ul', { class: 'plain rings-list' }, rings.rings.map((r) => h('li', { title: WHAT[r.id] }, h('i', { class: `rg-dot rg-${r.id}` }), h('span', { class: 'grow' }, h('strong', {}, r.label), h('div', { class: 'tiny muted num' }, show(r))), h('span', { class: 'small num muted' }, `${Math.round(r.pct * 100)}%`), r.closed ? h('span', { 'aria-label': 'closed' }, '✅') : null)))),
    h('div', { class: 'rings-week', role: 'group', 'aria-label': 'Last seven days' }, rings.week.map((d) => h('span', { class: `rg-day${d.all ? ' all' : ''}`, title: `${d.date}: ${d.closed} of 3 closed` }, h('i', {}, d.all ? '✓' : String(d.closed)), h('span', { class: 'tiny muted' }, letter(d.date))))),
    showXp ? xp : null);
}
