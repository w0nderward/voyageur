// Close your rings: Move, Strain and Steps, drawn one inside the other, with the last seven days underneath.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
// How each kind of ring is shown. Values and goals come in base units; miles and feet are converted here.
const M_PER_MI = 1609.344; const FT_PER_M = 3.28084;
const unitOf = (c, kind) => ({ min: 'min', steps: 'steps', kcal: 'kcal', hours: 'h', count: '', strain: '', dist: c.mi() ? 'mi' : 'km', elev: c.mi() ? 'ft' : 'm' }[kind] || '');
const toShown = (c, kind, v) => (kind === 'dist' ? v / (c.mi() ? M_PER_MI : 1000) : kind === 'elev' ? (c.mi() ? v * FT_PER_M : v) : v);
const toBase = (c, kind, v) => (kind === 'dist' ? v * (c.mi() ? M_PER_MI : 1000) : kind === 'elev' ? (c.mi() ? v / FT_PER_M : v) : v);
const num = (kind, v) => { const n = Number(v); return kind === 'steps' || kind === 'kcal' ? Math.round(n).toLocaleString() : kind === 'dist' || kind === 'hours' || kind === 'strain' ? String(Math.round(n * 10) / 10) : String(Math.round(n)); };
const show = (c, r) => { const u = unitOf(c, r.kind); return `${num(r.kind, toShown(c, r.kind, r.value))} / ${num(r.kind, toShown(c, r.kind, r.goal))}${u ? ` ${u}` : ''}`; };

// Choose what each of the three rings counts, and how much closes it.
function customizeDialog(c, rings) {
  const { h } = c;
  const opts = rings.options || [];
  const error = h('div', { role: 'alert' });
  const rows = rings.config.map((cfg, slot) => {
    const pick = h('select', { 'aria-label': `Ring ${slot + 1}` }, opts.map((o) => h('option', { value: o.id, selected: o.id === cfg.metric }, o.label)));
    const goal = h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', 'aria-label': `Goal for ring ${slot + 1}` });
    const kindOf = () => opts.find((o) => o.id === pick.value)?.kind;
    const fit = (first) => {
      const o = opts.find((x) => x.id === pick.value); const u = unitOf(c, o.kind);
      goal.placeholder = o.id === 'strain' ? 'auto' : `${num(o.kind, toShown(c, o.kind, o.def))}${u ? ` ${u}` : ''}`;
      goal.value = first && cfg.goal ? String(Math.round(toShown(c, o.kind, cfg.goal) * 100) / 100) : '';
    };
    pick.addEventListener('change', () => fit(false)); fit(true);
    return { pick, goal, kindOf, node: h('div', { class: 'ring-row' }, h('i', { class: `rg-dot rg-${slot}` }), pick, goal) };
  });
  const save = async (body) => { try { await c.api('/api/settings', { method: 'PUT', body: { rings: body } }); popup.close(); c.render(); } catch (e) { c.showError(error, e); } };
  const popup = h('dialog', { class: 'modal', 'aria-labelledby': 'rings-title', onclick: (e) => { if (e.target === popup) popup.close(); } },
    h('form', { class: 'stack', method: 'dialog', onsubmit: (e) => {
      e.preventDefault();
      const chosen = rows.map((r) => r.pick.value);
      if (new Set(chosen).size < 3) return c.showError(error, new Error('Choose three different rings'));
      save(rows.map((r) => ({ metric: r.pick.value, goal: r.goal.value !== '' && Number(r.goal.value) > 0 ? toBase(c, r.kindOf(), Number(r.goal.value)) : null })));
    } },
      h('h2', { id: 'rings-title' }, 'Your rings'),
      h('p', { class: 'small muted' }, 'Pick what each ring counts. Leave a goal empty to use the usual one.'),
      ...rows.map((r) => r.node), error,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'quiet', onclick: () => save(null) }, 'Reset'), h('span', { class: 'spacer' }), h('button', { type: 'button', onclick: () => popup.close() }, 'Cancel'), h('button', { class: 'primary', type: 'submit' }, 'Save'))));
  return popup;
}

export function ringsCard(c, rings, { xp: showXp = true } = {}) {
  const { h, nav } = c;
  if (!rings) return null;
  const svg = el('svg', { viewBox: '0 0 120 120', class: 'rings-svg', 'aria-hidden': 'true' });
  rings.rings.forEach((r, i) => {
    const rad = 52 - i * 16; const len = 2 * Math.PI * rad;
    svg.append(el('circle', { class: `rg-track rg-${r.slot}`, cx: 60, cy: 60, r: rad, transform: 'rotate(-90 60 60)' }));
    // Each lap past 100% is drawn on top of the last, a shade lighter, with a dot at the end of the lap.
    const laps = Math.ceil(r.pct);
    for (let k = 0; k < Math.min(laps, 4); k++) {
      const part = k < laps - 1 ? 1 : r.pct - (laps - 1) || 1;
      if (part > 0) svg.append(el('circle', { class: `rg-fill rg-${r.slot} lap${Math.min(k, 3)}`, cx: 60, cy: 60, r: rad, 'stroke-dasharray': `${(Math.min(1, part) * len).toFixed(1)} ${len.toFixed(1)}`, transform: 'rotate(-90 60 60)' }));
    }
    });
  const label = rings.rings.map((r) => `${r.label} ${Math.round(r.pct * 100)} percent`).join(', ');
  const letter = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' });
  const xp = h('p', { class: 'tiny muted rings-xp' }, '1 ring +10 XP · 2 rings +25 · all 3 +50 · +5 per extra lap');
  if (showXp) c.api('/api/game?lite=1').then((d) => {
    if (!d.enabled || !d.rings) return;
    xp.textContent = `${d.rings.today ? `+${d.rings.today} XP today` : '1 ring +10 XP · 2 rings +25 · all 3 +50 · +5 per extra lap'}${d.rings.run ? ` · 🔥 ${d.rings.run} day${d.rings.run === 1 ? '' : 's'} in a row (×${d.rings.mult.toFixed(1)})` : ''}`;
  }).catch(() => {});
  const popup = showXp && rings.config ? customizeDialog(c, rings) : null;
  return h('section', { class: 'card rings-card' },
    h('div', { class: 'dash-head' }, h('div', {}, h('h2', {}, rings.all ? 'Rings closed 🎉' : showXp ? 'Close your rings' : 'Rings'), h('span', { class: 'small muted' }, `${rings.closed} of 3 closed${showXp ? ' today' : ''}`)),
      showXp && rings.config ? h('button', { type: 'button', class: 'small', onclick: () => popup.showModal() }, 'Customize') : null),
    h('div', { class: 'rings-body', role: 'img', 'aria-label': label }, svg,
      h('ul', { class: 'plain rings-list' }, rings.rings.map((r) => h('li', { title: (rings.options || []).find((o) => o.id === r.id)?.about || r.label }, h('i', { class: `rg-dot rg-${r.slot}` }), h('span', { class: 'grow' }, h('strong', {}, r.label), h('div', { class: 'tiny muted num' }, show(c, r))), h('span', { class: 'small num muted' }, `${Math.round(r.pct * 100)}%`), r.closed ? h('span', { 'aria-label': 'closed' }, '✅') : null)))),
    h('div', { class: 'rings-week', role: 'group', 'aria-label': 'Last seven days' }, rings.week.map((d) => h('span', { class: `rg-day${d.all ? ' all' : ''}`, title: `${d.date}: ${d.closed} of 3 closed` }, h('i', {}, d.all ? '✓' : String(d.closed)), h('span', { class: 'tiny muted' }, letter(d.date))))),
    showXp ? xp : null, popup);
}
