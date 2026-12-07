import { skeleton } from './skeleton.js';
// Kudos, comments and monthly challenges.
const METRIC = { distance: 'Distance', sessions: 'Sessions', time: 'Time', steps: 'Steps' };

export const friendTabs = ({ h, nav }, current) => h('nav', { class: 'subtabs', 'aria-label': 'Friend views' },
  [['/friends', 'Friends'], ['/challenges', 'Challenges']].map(([href, label]) => h('a', { href, onclick: nav, 'aria-current': current === href ? 'page' : null }, label)));

// Kudos button and comments under one workout. `own` is true on your own activity page.
export function reactionBar(c, activityId, start, { own = false, open: startOpen = own } = {}) {
  const { h } = c;
  const box = h('div', { class: 'reactions' });
  const msg = h('div', { role: 'alert' });
  let open = startOpen;
  const draw = (r) => {
    const act = async (method, path, body) => {
      try { await c.api(path, { method, body }); draw(await c.api(`/api/activities/${activityId}/reactions`)); } catch (e) { c.showError(msg, e); }
    };
    const input = h('input', { type: 'text', maxlength: 500, placeholder: own ? 'Reply' : 'Say something', 'aria-label': 'Comment' });
    c.fill(box,
      h('div', { class: 'row' },
        own ? h('span', {}, r.kudos ? `👏 ${r.from.join(', ')}` : 'No kudos yet')
          : h('button', { class: `chip${r.mine ? ' on' : ''}`, 'aria-pressed': String(r.mine), onclick: () => act(r.mine ? 'DELETE' : 'POST', `/api/activities/${activityId}/kudos`) }, `👏 ${r.kudos || 'Kudos'}`),
        own && startOpen ? null : h('button', { class: 'chip', onclick: () => { open = !open; draw(r); } }, `💬 ${r.comments.length || 'Comment'}`)),
      open ? [r.comments.map((x) => h('div', { class: 'comment' }, h('span', { class: 'grow' }, h('strong', {}, x.mine ? 'You' : x.name), ` ${x.text}`),
        x.mine || own ? h('button', { class: 'quiet', 'aria-label': 'Delete comment', onclick: () => act('DELETE', `/api/comments/${x.id}`) }, '✕') : null)),
      h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) act('POST', `/api/activities/${activityId}/comments`, { text: input.value }); } }, h('span', { class: 'grow' }, input), h('button', { type: 'submit' }, 'Send'))] : null,
      msg);
  };
  draw(start);
  return box;
}

export async function viewChallenges(c) {
  const { h } = c;
  const body = h('div', { class: 'stack page-stack cards' }, skeleton(h, 'feed'));
  c.shell(h('div', {}, h('h1', {}, 'Challenges'), friendTabs(c, '/challenges'), body));
  let d;
  try { d = await c.api('/api/challenges'); } catch (e) { return c.showError(body, e); }
  const msg = h('div', { role: 'alert' });
  const run = (method, path, json) => async () => { try { await c.api(path, { method, body: json }); viewChallenges(c); } catch (e) { c.showError(msg, e); } };
  const amount = (m, v) => (m === 'distance' ? c.fmtDist(v, 1) : m === 'time' ? `${(v / 3600).toFixed(1)} h` : v.toLocaleString());
  const monthName = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const field = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
  const now = new Date();
  const title = h('input', { type: 'text', maxlength: 80, required: true });
  const metric = h('select', {}, Object.entries(METRIC).map(([k, v]) => h('option', { value: k }, v)));
  const sport = h('select', {}, h('option', { value: '' }, 'All sports'), Object.entries(c.sports).map(([k, v]) => h('option', { value: k }, v)));
  metric.addEventListener('change', () => { sport.disabled = metric.value === 'steps'; if (sport.disabled) sport.value = ''; });
  const month = h('select', {}, [0, 1, 2].map((n) => { const x = new Date(now.getFullYear(), now.getMonth() + n, 1); const v = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; return h('option', { value: v }, monthName(v)); }));
  const error = h('div', { role: 'alert' });
  const create = async (e) => {
    e.preventDefault();
    if (metric.value === 'steps' && !confirm('You join your own challenge, so your step total for that month is shared with everyone who joins. Continue?')) return;
    try { await c.api('/api/challenges', { method: 'POST', body: { title: title.value, metric: metric.value, sport: sport.value, month: month.value } }); popup.close(); viewChallenges(c); } catch (x) { c.showError(error, x); }
  };
  const form = h('form', { class: 'stack', onsubmit: create },
    h('div', { class: 'form-grid' }, field('Name', title), field('Count', metric), field('Sport', sport), field('Month', month)),
    h('p', { class: 'muted small' }, 'Your friends can see it and choose to join. People who join see each other’s names and totals.'),
    error,
    h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { type: 'button', onclick: () => popup.close() }, 'Cancel'), h('button', { class: 'primary', type: 'submit' }, 'Create challenge')));
  // A click on the dimmed area behind the pop-up closes it.
  const popup = h('dialog', { class: 'modal', 'aria-labelledby': 'new-challenge', onclick: (e) => { if (e.target === popup) popup.close(); } },
    h('div', { class: 'stack' }, h('div', { class: 'modal-head' }, h('h2', { id: 'new-challenge' }, 'Start a challenge'), h('button', { type: 'button', class: 'quiet', 'aria-label': 'Close', onclick: () => popup.close() }, '✕')), form));
  const start = () => { c.fill(error); form.reset(); sport.disabled = false; popup.showModal(); };
  c.fill(body, msg,
    d.items.length ? h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'primary', onclick: start }, 'Start a challenge')) : null,
    d.items.length ? d.items.map((x) => h('div', { class: 'card stack' },
      h('h2', {}, x.title),
      h('p', { class: 'muted small' }, `${METRIC[x.metric]} · ${x.sport ? c.sports[x.sport] : 'All sports'} · ${monthName(x.month)} · by ${x.mine ? 'you' : x.creator} · ${x.members} joined`),
      x.board ? h('ol', { class: 'board' }, x.board.map((r) => h('li', { class: r.me ? 'me' : null }, h('span', { class: 'grow' }, r.me ? 'You' : r.name), h('strong', {}, amount(x.metric, r.value)))))
        : h('p', { class: 'small' }, x.metric === 'steps' ? `Friends don’t normally see your steps. Joining shows your step total for ${monthName(x.month)} to everyone in this challenge, including friends of ${x.creator}.` : `Joining shows your ${METRIC[x.metric].toLowerCase()} for this challenge to everyone in it, including friends of ${x.creator}.`),
      h('div', { class: 'row' },
        x.joined ? h('button', { onclick: run('DELETE', `/api/challenges/${x.id}/join`) }, 'Leave') : h('button', { class: 'primary', onclick: () => { if (x.metric !== 'steps' || confirm('Share your step total for this month with everyone in this challenge?')) run('POST', `/api/challenges/${x.id}/join`)(); } }, 'Join'),
        x.mine ? h('button', { class: 'danger', onclick: () => { if (confirm(`Delete “${x.title}” for everyone?`)) run('DELETE', `/api/challenges/${x.id}`)(); } }, 'Delete') : null)))
      : h('div', { class: 'card empty' }, h('p', { class: 'muted' }, 'No challenges yet. Start one for you and your friends.'), h('button', { class: 'primary', onclick: start }, 'Start a challenge')),
    popup);
}
