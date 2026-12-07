// Shoes and other gear: how far each pair has gone, and when to think about replacing it.
const SPORT = { run: 'Running', walk: 'Walking', hike: 'Hiking', ride: 'Cycling' };
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function shoesCard(c) {
  const { h } = c;
  const card = h('div', { class: 'card stack' }, h('p', { class: 'muted' }, 'Loading gear…'));
  const unit = c.mi() ? 1609.344 : 1000;
  const label = c.mi() ? 'mi' : 'km';
  let list = [];
  const save = async (next) => {
    try { list = (await c.api('/api/shoes', { method: 'PUT', body: { shoes: next.map(({ id, name, sport, from, to, limit_m }) => ({ id, name, sport, from, to, limit_m })) } })).shoes; draw(); } catch (e) { c.showError(card, e); }
  };

  function draw() {
    const name = h('input', { type: 'text', maxlength: 40, placeholder: 'Pair name', 'aria-label': 'Pair name' });
    const sport = h('select', { 'aria-label': 'Sport' }, Object.entries(SPORT).map(([k, v]) => h('option', { value: k }, v)));
    const from = h('input', { type: 'date', value: todayIso(), 'aria-label': 'First day' });
    const limit = h('input', { type: 'number', min: 50, max: 20000, step: 'any', placeholder: label === 'km' ? '800' : '500', 'aria-label': `Replace after (${label})` });
    const row = (s) => {
      const lim = s.limit_m;
      const pct = lim ? Math.min(1, s.used_m / lim) : 0;
      const tone = !lim ? '' : s.used_m >= lim ? 'err' : pct >= 0.85 ? 'warn' : '';
      return h('div', { class: `shoe${s.to ? ' retired' : ''}` },
        h('div', { class: 'row' }, h('strong', {}, s.name), s.to ? h('span', { class: 'badge' }, 'Retired') : null, h('span', { class: 'spacer' }),
          s.to ? null : h('button', { class: 'quiet small', onclick: () => save(list.map((x) => (x.id === s.id ? { ...x, to: todayIso() } : x))) }, 'Retire'),
          h('button', { class: 'quiet small', 'aria-label': `Remove ${s.name}`, onclick: () => { if (confirm(`Remove ${s.name}? Your workouts are not affected.`)) save(list.filter((x) => x.id !== s.id)); } }, 'Remove')),
        lim ? h('div', { class: `bar-track shoe-bar ${tone}`, role: 'img', 'aria-label': `${Math.round(pct * 100)} percent of the limit used` }, h('div', { class: 'bar-fill', style: `width:${(pct * 100).toFixed(0)}%` })) : null,
        h('div', { class: 'small muted' }, `${(s.used_m / unit).toFixed(0)} ${label}${lim ? ` of ${(lim / unit).toFixed(0)} ${label}` : ''} · ${s.sessions} ${s.sessions === 1 ? 'session' : 'sessions'} · ${SPORT[s.sport].toLowerCase()} since ${c.fmtDate(s.from)}${s.to ? `, until ${c.fmtDate(s.to)}` : ''}`),
        !s.to && lim && s.used_m >= lim ? h('div', { class: 'small warn' }, '⚠️ Past the limit you chose. Time to think about a new pair.') : null);
    };
    c.fill(card, h('h2', {}, 'Shoes and gear'),
      h('p', { class: 'small muted' }, 'Each session goes to the pair you started most recently for that sport, until you retire it.'),
      list.length ? h('div', { class: 'stack' }, list.map(row)) : h('p', { class: 'muted' }, 'No gear yet.'),
      h('details', {}, h('summary', { class: 'small' }, 'Add a pair'),
        h('div', { class: 'stack', style: 'margin-top:.75rem' },
          h('label', { class: 'field' }, h('span', {}, 'Name'), name),
          h('div', { class: 'row' }, h('label', { class: 'field' }, h('span', {}, 'For'), sport), h('label', { class: 'field' }, h('span', {}, 'First day (earlier counts past runs)'), from),
            h('label', { class: 'field' }, h('span', {}, `Replace after (${label}, optional)`), limit)),
          h('div', {}, h('button', { class: 'primary', onclick: () => {
            if (!name.value.trim()) return c.showError(card, new Error('Give the pair a name.'));
            const lim = limit.value ? Math.round(Number(limit.value) * unit) : sport.value === 'ride' ? null : Math.round(800_000);
            save([...list, { id: '', name: name.value, sport: sport.value, from: from.value, to: null, limit_m: lim }]);
          } }, 'Add')))));
  }

  c.api('/api/shoes').then((r) => { list = r.shoes; draw(); }).catch((e) => c.showError(card, e));
  return card;
}
