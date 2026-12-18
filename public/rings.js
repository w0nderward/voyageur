// Close your rings: three rings drawn one inside the other, a month view, and a way to choose what each ring counts.
import { skeleton } from './skeleton.js';
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
// How each kind of ring is shown. Values and goals come in base units; miles and feet are converted here.
const M_PER_MI = 1609.344; const FT_PER_M = 3.28084;
const unitOf = (c, kind) => ({ min: 'min', steps: 'steps', kcal: 'kcal', hours: 'h', g: 'g', cups: 'cups', count: '', score: '', strain: '', dist: c.mi() ? 'mi' : 'km', elev: c.mi() ? 'ft' : 'm' }[kind] || '');
const toShown = (c, kind, v) => (kind === 'dist' ? v / (c.mi() ? M_PER_MI : 1000) : kind === 'elev' ? (c.mi() ? v * FT_PER_M : v) : v);
const toBase = (c, kind, v) => (kind === 'dist' ? v * (c.mi() ? M_PER_MI : 1000) : kind === 'elev' ? (c.mi() ? v / FT_PER_M : v) : v);
const num = (kind, v) => { if (v == null) return '–'; const n = Number(v); return kind === 'steps' || kind === 'kcal' ? Math.round(n).toLocaleString() : kind === 'dist' || kind === 'hours' || kind === 'strain' ? String(Math.round(n * 10) / 10) : String(Math.round(n)); };
const show = (c, r) => { const u = unitOf(c, r.kind); return `${num(r.kind, r.value == null ? null : toShown(c, r.kind, r.value))} ${r.low ? '≤' : '/'} ${num(r.kind, toShown(c, r.kind, r.goal))}${u ? ` ${u}` : ''}`; };

// Three rings drawn one inside the other. `laps` lets a ring keep going past 100%; the month view draws just one lap.
let shadeId = 0;
function ringsSvg(rings, { laps = true, cls = 'rings-svg' } = {}) {
  const svg = el('svg', { viewBox: '0 0 120 120', class: cls, 'aria-hidden': 'true' });
  // The shadow under an end cap is a radial gradient, not a CSS filter: Safari ignores filters on SVG shapes.
  const gid = `rgs${++shadeId}`;
  const defs = el('defs', {}); const grad = el('radialGradient', { id: gid });
  for (const [o, a] of [[0, 0.8], [0.45, 0.5], [1, 0]]) grad.append(el('stop', { offset: o, 'stop-color': '#000', 'stop-opacity': a }));
  defs.append(grad); svg.append(defs);
  // Measured from Apple's rings. Colour depends on the distance behind the head: brightest at the head, a turn behind it the darkest.
  const TONE = { 0: { head: [337, 80, 60], tail: [354, 68, 52] }, 1: { head: [79, 97, 66], tail: [93, 78, 56] }, 2: { head: [162, 90, 72], tail: [184, 60, 60] } };
  const mix = (a, b, t) => `hsl(${(a[0] + (b[0] - a[0]) * t).toFixed(1)} ${(a[1] + (b[1] - a[1]) * t).toFixed(1)}% ${(a[2] + (b[2] - a[2]) * t).toFixed(1)}%)`;
  const RADII = [52.5, 38.4, 24.3]; const capR = 6.4;
  const at = (rad, frac) => { const ang = frac * 2 * Math.PI - Math.PI / 2; return [60 + rad * Math.cos(ang), 60 + rad * Math.sin(ang)]; };
  const cap = (rad, frac, color) => {
    const [x, y] = at(rad, frac);
    const c = el('circle', { class: 'rg-cap', cx: x.toFixed(2), cy: y.toFixed(2), r: capR });
    c.style.fill = color; return c;
  };
  rings.forEach((r, i) => {
    const rad = RADII[i] ?? 24.3 - (i - 2) * 14.1; const len = 2 * Math.PI * rad;
    const tone = TONE[r.slot] || TONE[0];
    const colorAt = (sPos, total) => mix(tone.head, tone.tail, Math.min(1, total - sPos));
    svg.append(el('circle', { class: `rg-track rg-${r.slot}`, cx: 60, cy: 60, r: rad, transform: 'rotate(-90 60 60)' }));
    const total = Math.min(laps ? r.pct : 1, 4);
    if (!(total > 0.005)) return;
    const n = Math.ceil(total);
    for (let k = 0; k < n; k++) {
      const a0 = k; const a1 = Math.min(total, k + 1);
      const pieces = Math.max(8, Math.round(90 * (a1 - a0)));
      for (let g = 0; g < pieces; g++) {
        const sA = a0 + ((a1 - a0) * g) / pieces; const sB = a0 + ((a1 - a0) * (g + 1)) / pieces;
        svg.append(el('circle', { class: 'rg-seg', cx: 60, cy: 60, r: rad, stroke: colorAt((sA + sB) / 2, total), 'stroke-dasharray': `${((sB - sA) * len + (g < pieces - 1 ? 1.4 : 0)).toFixed(2)} ${len.toFixed(2)}`, 'stroke-dashoffset': (-(sA - k) * len).toFixed(2), transform: 'rotate(-90 60 60)' }));
      }
    }
    // Past one full turn the start is buried under the second lap, so it gets no cap of its own.
    if (total <= 1) svg.append(cap(rad, 0, colorAt(0, total)));
    // The head: its shadow falls ahead of it, on the lap below (or the empty track), then the cap goes on top.
    const frac = total % 1 || 1;
    const [sx, sy] = at(rad, frac + 3.4 / len);
    const sh = el('circle', { class: 'rg-shade', cx: sx.toFixed(2), cy: sy.toFixed(2), r: (capR * 1.55).toFixed(2) });
    sh.style.fill = `url(#${gid})`; svg.append(sh);
    svg.append(cap(rad, frac, colorAt(total, total)));
  });
  return svg;
}

// One pop-up with two views: a month of ring results (tap a day to open it), and the editor for what each ring counts.
function ringsPopup(c, rings) {
  const { h } = c;
  const opts = rings.options || [];
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const thisMonth = iso(new Date()).slice(0, 7);
  // Open on the month of the day being looked at.
  const startMonth = rings.date && rings.date <= iso(new Date()) ? rings.date.slice(0, 7) : thisMonth;
  let month = startMonth;
  const monthPane = h('div', { class: 'stack' });
  const editPane = h('form', { class: 'stack', method: 'dialog' });
  const error = h('div', { role: 'alert' });
  const popup = h('dialog', { class: 'modal rings-modal', 'aria-labelledby': 'rings-title', onclick: (e) => { if (e.target === popup) popup.close(); } }, monthPane, editPane);
  const view = (name) => { monthPane.hidden = name !== 'month'; editPane.hidden = name !== 'edit'; };

  const shiftMonth = (n) => { const [y, m] = month.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return iso(d).slice(0, 7); };
  async function paintMonth() {
    c.fill(monthPane, h('h2', { id: 'rings-title' }, 'Your rings'), skeleton(h, 'lines'));
    let d;
    try { d = await c.api(`/api/rings/month?month=${month}&today=${iso(new Date())}`); } catch (e) { return c.showError(monthPane, e); }
    const first = new Date(`${month}-01T12:00:00`);
    const lead = (first.getDay() - (c.weekStart() === 'sun' ? 0 : 1) + 7) % 7;
    const names = c.weekStart() === 'sun' ? ['S', 'M', 'T', 'W', 'T', 'F', 'S'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    const closed = d.days.filter((x) => x.all).length;
    const cell = (x) => {
      const day = Number(x.date.slice(8));
      if (x.future) return h('span', { class: 'rm-day future' }, h('span', { class: 'rm-n' }, String(day)));
      return h('button', { type: 'button', class: `rm-day${x.all ? ' all' : ''}${x.date === iso(new Date()) ? ' today' : ''}`, 'aria-label': `${c.fmtDate(x.date)}: ${x.closed} of 3 rings closed`, onclick: () => { popup.close(); c.openDay(x.date); } },
        ringsSvg(x.rings, { laps: false, cls: 'rings-mini' }), h('span', { class: 'rm-n' }, String(day)));
    };
    c.fill(monthPane,
      h('div', { class: 'dash-head' }, h('h2', { id: 'rings-title' }, 'Your rings'), h('button', { type: 'button', class: 'small', onclick: () => { view('edit'); } }, 'Edit rings & goals')),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'quiet', 'aria-label': 'Earlier month', onclick: () => { month = shiftMonth(-1); paintMonth(); } }, '‹'),
        h('strong', { class: 'grow center' }, first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })),
        h('button', { type: 'button', class: 'quiet', 'aria-label': 'Later month', disabled: month >= thisMonth, onclick: () => { month = shiftMonth(1); paintMonth(); } }, '›')),
      h('p', { class: 'small muted' }, `${closed} day${closed === 1 ? '' : 's'} with all three rings closed. Tap a day to open it.`),
      h('div', { class: 'rm-grid' }, names.map((n) => h('span', { class: 'rm-head tiny muted' }, n)), Array.from({ length: lead }, () => h('span', {})), d.days.map(cell)),
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { type: 'button', onclick: () => popup.close() }, 'Close')));
  }

  function paintEdit() {
    const groups = [...new Set(opts.map((o) => o.group))];
    const rows = rings.config.map((cfg, slot) => {
      const pick = h('select', { 'aria-label': `Ring ${slot + 1}` }, groups.map((g) => h('optgroup', { label: g }, opts.filter((o) => o.group === g).map((o) => h('option', { value: o.id, selected: o.id === cfg.metric }, o.label)))));
      const goal = h('input', { type: 'number', min: 0, step: 'any', inputmode: 'decimal', 'aria-label': `Goal for ring ${slot + 1}` });
      const opt = () => opts.find((x) => x.id === pick.value);
      const about = h('div', { class: 'tiny muted' });
      const fit = (first) => {
        const o = opt(); const u = unitOf(c, o.kind);
        goal.placeholder = o.id === 'strain' ? 'auto' : `${num(o.kind, toShown(c, o.kind, o.def))}${u ? ` ${u}` : ''}`;
        goal.value = first && cfg.goal ? String(Math.round(toShown(c, o.kind, cfg.goal) * 100) / 100) : '';
        about.textContent = `${o.about}${o.low ? ' (a lower number is better)' : ''}`;
      };
      pick.addEventListener('change', () => fit(false)); fit(true);
      return { pick, goal, opt, node: h('div', { class: 'stack tight' }, h('div', { class: 'ring-row' }, h('i', { class: `rg-dot rg-${slot}` }), pick, goal), about) };
    });
    const save = async (body) => { try { await c.api('/api/settings', { method: 'PUT', body: { rings: body } }); popup.close(); c.render(); } catch (e) { c.showError(error, e); } };
    editPane.onsubmit = (e) => {
      e.preventDefault();
      if (new Set(rows.map((r) => r.pick.value)).size < 3) return c.showError(error, new Error('Choose three different rings'));
      save(rows.map((r) => ({ metric: r.pick.value, goal: r.goal.value !== '' && Number(r.goal.value) > 0 ? toBase(c, r.opt().kind, Number(r.goal.value)) : null })));
    };
    c.fill(editPane,
      h('h2', {}, 'Edit rings & goals'),
      h('p', { class: 'small muted' }, 'Pick what each ring counts. Leave a goal empty to use the usual one.'),
      ...rows.map((r) => r.node), error,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'quiet', onclick: () => save(null) }, 'Reset'), h('span', { class: 'spacer' }), h('button', { type: 'button', onclick: () => view('month') }, 'Back'), h('button', { class: 'primary', type: 'submit' }, 'Save')));
  }
  paintEdit();
  popup.openMonth = () => { view('month'); month = startMonth; paintMonth(); popup.showModal(); };
  popup.openEdit = () => { view('edit'); popup.showModal(); };
  return popup;
}

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function ringsCard(c, rings, { xp: showXp = true, embed = false } = {}) {
  const { h } = c;
  if (!rings) return null;
  const label = rings.rings.map((r) => `${r.label} ${Math.round(r.pct * 100)} percent`).join(', ');
  const letter = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' });
  const xp = h('p', { class: 'tiny muted rings-xp' }, '1 ring +10 XP · 2 rings +25 · all 3 +50 · +5 per extra lap');
  if (showXp) c.api(`/api/game?lite=1&today=${iso(new Date())}`).then((d) => {
    if (!d.enabled || !d.rings) return;
    xp.textContent = `${d.rings.today ? `+${d.rings.today} XP today` : '1 ring +10 XP · 2 rings +25 · all 3 +50 · +5 per extra lap'}${d.rings.run ? ` · 🔥 ${d.rings.run} day${d.rings.run === 1 ? '' : 's'} in a row (×${d.rings.mult.toFixed(1)})` : ''}`;
  }).catch(() => {});
  // The month view and editor are there on past days too, so you can keep moving between days.
  const popup = rings.config ? ringsPopup(c, rings) : null;
  // Tapping the card opens the month view; the buttons and links inside keep their own jobs.
  const open = (e) => { if (popup && !e.target.closest('button, a, dialog')) popup.openMonth(); };
  const style = ['classic', 'bars', 'ring', 'compact'].includes(c.settings?.().ringsStyle) ? c.settings().ringsStyle : 'classic';
  const about = (r) => (rings.options || []).find((o) => o.id === r.id)?.about || r.label;
  const pct = (r) => `${Math.round(r.pct * 100)}%`;
  const week = () => h('div', { class: 'rings-week', role: 'group', 'aria-label': 'Last seven days' }, rings.week.map((d) => h('button', { type: 'button', class: `rg-day${d.all ? ' all' : ''}${d.date === rings.date ? ' here' : ''}`, 'aria-label': `${c.fmtDate(d.date)}: ${d.closed} of 3 rings closed`, onclick: () => c.openDay(d.date) },
    d.rings ? ringsSvg(d.rings, { laps: false, cls: 'rings-mini' }) : h('i', {}, String(d.closed)), h('span', { class: 'tiny muted' }, letter(d.date)))));
  // Four ways to lay the rings out; Profile → Preferences picks one.
  const parts = () => {
    if (style === 'bars') return [h('div', { class: 'rings-bars', role: 'img', 'aria-label': label }, rings.rings.map((r) => h('div', { class: 'rings-bar', title: about(r) }, h('div', { class: 'rings-bar-head' }, h('i', { class: `rg-dot rg-${r.slot}` }), h('strong', { class: 'grow' }, r.label), h('span', { class: 'small num muted' }, show(c, r)), r.closed ? h('span', { 'aria-label': 'closed' }, '✅') : null),
      h('div', { class: 'meter', role: 'presentation' }, h('i', { class: `rg-${r.slot}`, style: `width:${Math.round(Math.min(1, r.pct) * 100)}%` }))))), week()];
    if (style === 'ring') return [h('div', { class: 'rings-body rings-big', role: 'img', 'aria-label': label }, ringsSvg(rings.rings),
      h('ul', { class: 'plain rings-list' }, rings.rings.map((r) => h('li', { title: about(r) }, h('i', { class: `rg-dot rg-${r.slot}` }), h('strong', { class: 'grow' }, r.label), h('span', { class: 'num' }, pct(r)), r.closed ? h('span', { 'aria-label': 'closed' }, '✅') : null)))), week()];
    if (style === 'compact') return [h('div', { class: 'rings-body rings-compact', role: 'img', 'aria-label': label }, ringsSvg(rings.rings),
      h('div', { class: 'grow' }, h('div', { class: 'small muted num' }, rings.rings.map((r) => `${r.label} ${pct(r)}`).join(' · ')),
        h('div', { class: 'rings-streak', 'aria-label': 'Last seven days' }, rings.week.map((d) => h('i', { class: d.all ? 'all' : d.closed ? 'some' : '', title: `${c.fmtDate(d.date)}: ${d.closed} of 3 closed` })))))];
    return [h('div', { class: 'rings-body', role: 'img', 'aria-label': label }, ringsSvg(rings.rings),
      h('ul', { class: 'plain rings-list' }, rings.rings.map((r) => h('li', { title: (rings.options || []).find((o) => o.id === r.id)?.about || r.label }, h('i', { class: `rg-dot rg-${r.slot}` }), h('span', { class: 'grow' }, h('strong', {}, r.label), h('div', { class: 'tiny muted num' }, show(c, r))), h('span', { class: 'small num muted' }, `${Math.round(r.pct * 100)}%`), r.closed ? h('span', { 'aria-label': 'closed' }, '✅') : null)))), week()];
  };
  return h(embed ? 'div' : 'section', { class: `${embed ? 'rings-embed' : 'card'} rings-card${popup ? ' tappable' : ''}`, onclick: open, onkeydown: (e) => { if (popup && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); popup.openMonth(); } }, ...(popup ? { tabindex: 0, role: 'button', 'aria-label': 'Your rings. Open the month view.' } : {}) },
    h('div', { class: 'dash-head' }, h('div', {}, h(embed ? 'h3' : 'h2', {}, rings.all ? 'Rings closed 🎉' : showXp ? 'Close your rings' : 'Rings'), h('span', { class: 'small muted' }, `${rings.closed} of 3 closed${showXp ? ' today' : ''}`)),
      // On another day the button takes you back to today; editing is still in the month view.
      !showXp ? h('button', { type: 'button', class: 'small primary', onclick: () => c.openDay(iso(new Date())) }, 'Go to Today') : popup ? h('button', { type: 'button', class: 'small', onclick: () => popup.openEdit() }, 'Customize') : null),
    ...parts(),
    showXp && style !== 'compact' ? xp : null, popup);
}
