// Gear: how far each item has gone since the day it was added, and when to think about replacing or servicing it.
import { KINDS } from './kinds.js';
import { skeleton } from './skeleton.js';
const CATEGORY = { shoes: 'Shoes', bike: 'Bike', watch: 'Watch', other: 'Other gear' };
const TYPE = { run: 'Running', ride: 'Cycling', walk: 'Walking', hike: 'Hiking', swim: 'Swimming', strength: 'Strength', yoga: 'Yoga & mobility', row: 'Rowing & paddling', ski: 'Snow sports', cardio: 'Cardio', ball: 'Ball sports', other: 'Other' };
const typeName = (t) => { const [s, k] = String(t).split(':'); return k ? `${TYPE[s] || s} · ${KINDS[s]?.[k] || k}` : TYPE[s] || s; };
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function shoesCard(c) {
  const { h } = c;
  const card = h('div', { class: 'card stack' }, skeleton(h, 'lines'));
  const unit = c.mi() ? 1609.344 : 1000;
  const label = c.mi() ? 'mi' : 'km';
  let list = [];
  const save = async (next) => {
    try { list = (await c.api('/api/shoes', { method: 'PUT', body: { shoes: next.map(({ id, name, category, type, sport, from, to, limit_m, parts }) => ({ id, name, category, type: type || sport, from, to, limit_m, parts: (parts || []).map(({ id, name, from, limit_m }) => ({ id, name, from, limit_m })) })) } })).shoes; draw(); } catch (e) { c.showError(card, e); }
  };

  function draw() {
    const name = h('input', { type: 'text', maxlength: 40, placeholder: 'Pair name', 'aria-label': 'Pair name' });
    const category = h('select', { 'aria-label': 'Kind of gear' }, Object.entries(CATEGORY).map(([k, v]) => h('option', { value: k }, v)));
    const sport = h('select', { 'aria-label': 'Default activity' }, Object.keys(TYPE).filter((k) => k !== 'other').flatMap((k) => [h('option', { value: k }, TYPE[k]),
      ...Object.entries(KINDS[k] || {}).map(([kk, kv]) => h('option', { value: `${k}:${kk}` }, `\u00a0\u00a0${TYPE[k]} · ${kv}`))]));
    const from = h('input', { type: 'date', value: todayIso(), 'aria-label': 'First day' });
    const limit = h('input', { type: 'number', min: 50, max: 20000, step: 'any', placeholder: label === 'km' ? '800' : '500', 'aria-label': `Replace after (${label})` });
    // Parts (a chain, a cassette, insoles): their own limit, counted from the day they were fitted.
    const partsBlock = (s) => {
      const parts = s.parts || [];
      const pn = h('input', { type: 'text', maxlength: 40, placeholder: 'Part, e.g. Chain', 'aria-label': 'Part name' });
      const pl = h('input', { type: 'number', min: 50, max: 20000, step: 'any', placeholder: label === 'km' ? '3000' : '2000', 'aria-label': `Replace part after (${label})` });
      const set = (next) => save(list.map((x) => (x.id === s.id ? { ...x, parts: next } : x)));
      return h('div', { class: 'stack parts' },
        parts.map((p) => {
          const pct = Math.min(1, p.used_m / p.limit_m);
          const tone = p.used_m >= p.limit_m ? 'err' : pct >= 0.85 ? 'warn' : '';
          return h('div', {}, h('div', { class: 'row small' }, h('span', {}, p.name), h('span', { class: 'spacer' }),
            h('span', { class: 'muted' }, `${Math.round(p.used_m / unit).toLocaleString('en-US')} of ${Math.round(p.limit_m / unit).toLocaleString('en-US')} ${label}`),
            h('button', { class: 'quiet small', onclick: () => set(parts.map((x) => (x.id === p.id ? { ...x, from: todayIso() } : x))) }, 'Replaced today'),
            h('button', { class: 'quiet small', 'aria-label': `Remove ${p.name}`, onclick: () => set(parts.filter((x) => x.id !== p.id)) }, 'Remove')),
          h('div', { class: `bar-track shoe-bar ${tone}`, role: 'img', 'aria-label': `${p.name}: ${Math.round(pct * 100)} percent of the limit used` }, h('div', { class: 'bar-fill', style: `width:${(pct * 100).toFixed(0)}%` })),
          p.used_m >= p.limit_m ? h('div', { class: 'small warn' }, `⚠️ ${p.name} is past its limit.`) : null);
        }),
        s.to || parts.length >= 8 ? null : h('details', {}, h('summary', { class: 'small muted' }, 'Add a part'),
          h('div', { class: 'row', style: 'margin-top:.5rem' }, h('label', { class: 'field' }, h('span', {}, 'Part'), pn), h('label', { class: 'field' }, h('span', {}, `Replace after (${label})`), pl),
            h('button', { class: 'quiet', onclick: () => { if (pn.value.trim() && pl.value) set([...parts, { id: '', name: pn.value, from: todayIso(), limit_m: Math.round(Number(pl.value) * unit) }]); } }, 'Add part'))));
    };
    const row = (s) => {
      const lim = s.limit_m;
      const pct = lim ? Math.min(1, s.used_m / lim) : 0;
      const tone = !lim ? '' : s.used_m >= lim ? 'err' : pct >= 0.85 ? 'warn' : '';
      return h('div', { class: `shoe${s.to ? ' retired' : ''}` },
        h('div', { class: 'row' }, h('strong', {}, s.name), h('span', { class: 'badge' }, CATEGORY[s.category] || 'Shoes'), s.to ? h('span', { class: 'badge' }, 'Retired') : null, h('span', { class: 'spacer' }),
          s.to ? null : h('button', { class: 'quiet small', onclick: () => save(list.map((x) => (x.id === s.id ? { ...x, to: todayIso() } : x))) }, 'Retire'),
          h('button', { class: 'quiet small', 'aria-label': `Remove ${s.name}`, onclick: () => { if (confirm(`Remove ${s.name}? Your workouts are not affected.`)) save(list.filter((x) => x.id !== s.id)); } }, 'Remove')),
        partsBlock(s),
        lim ? h('div', { class: `bar-track shoe-bar ${tone}`, role: 'img', 'aria-label': `${Math.round(pct * 100)} percent of the limit used` }, h('div', { class: 'bar-fill', style: `width:${(pct * 100).toFixed(0)}%` })) : null,
        h('div', { class: 'small muted' }, `${Math.round(s.used_m / unit).toLocaleString('en-US')} ${label}${lim ? ` of ${Math.round(lim / unit).toLocaleString('en-US')} ${label}` : ''} · ${s.sessions} ${s.sessions === 1 ? 'session' : 'sessions'} · ${typeName(s.type || s.sport).toLowerCase()} since ${c.fmtDate(s.from)}${s.to ? `, until ${c.fmtDate(s.to)}` : ''}`),
        !s.to && lim && s.used_m >= lim ? h('div', { class: 'small warn' }, '⚠️ Past the limit you chose. Time to replace or service it.') : null);
    };
    c.fill(card, h('h2', {}, 'Shoes and gear'),
      h('p', { class: 'small muted' }, 'Each item counts every activity of its default type from the day it was added until you retire it. For shoes, a session goes to the pair started most recently.'),
      list.length ? h('div', { class: 'stack' }, list.map(row)) : h('p', { class: 'muted' }, 'No gear yet.'),
      h('details', {}, h('summary', { class: 'small' }, 'Add gear'),
        h('div', { class: 'stack', style: 'margin-top:.75rem' },
          h('label', { class: 'field' }, h('span', {}, 'Name'), name),
          h('div', { class: 'row' }, h('label', { class: 'field' }, h('span', {}, 'Kind'), category), h('label', { class: 'field' }, h('span', {}, 'Default activity'), sport), h('label', { class: 'field' }, h('span', {}, 'Added on (earlier counts past activities)'), from),
            h('label', { class: 'field' }, h('span', {}, `Replace or service after (${label}, optional)`), limit)),
          h('div', {}, h('button', { class: 'primary', onclick: () => {
            if (!name.value.trim()) return c.showError(card, new Error('Give the pair a name.'));
            const lim = limit.value ? Math.round(Number(limit.value) * unit) : category.value === 'shoes' ? Math.round(800_000) : null;
            save([...list, { id: '', name: name.value, category: category.value, type: sport.value, from: from.value, to: null, limit_m: lim }]);
          } }, 'Add')))));
  }

  c.api('/api/shoes').then((r) => { list = r.shoes; draw(); }).catch((e) => c.showError(card, e));
  return card;
}
