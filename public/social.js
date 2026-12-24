import { areaTabs } from './areas.js';
import { skeleton } from './skeleton.js';
import { count } from './format.js';
// Kudos, comments and monthly challenges.
const METRIC = { distance: 'Distance', sessions: 'Sessions', time: 'Time', steps: 'Steps' };

export const friendTabs = (c, current) => areaTabs(c, current);

// Small line icons for the kudos and comment buttons.
export const GLYPHS = {
  kudos: 'M7 11v9H4v-9zM7 11l4-7c1.5 0 2.5 1 2 3l-1 3h6a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 16.8 20H7',
  comment: 'M4 5h16v11H9l-5 4z',
  addFriend: 'M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M3 20c0-3.5 3-6 7-6M18 13v7M14.5 16.5h7',
};
export function glyph(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'glyph');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', GLYPHS[name]);
  svg.append(path);
  return svg;
}

// Kudos button and comments under one workout. `own` is true on your own activity page. On a friend's
// workout the first comment shows under the buttons until the comments are opened; `who` names the owner.
export function reactionBar(c, activityId, start, { own = false, open: startOpen = own, who = '' } = {}) {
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
      own ? h('div', { class: 'row' },
        h('span', {}, r.kudos ? `👏 ${r.from.join(', ')}` : 'No kudos yet'),
        startOpen ? null : h('button', { class: 'chip', onclick: () => { open = !open; draw(r); } }, `💬 ${r.comments.length || 'Comment'}`))
        : h('div', { class: 'row react-row' },
          h('button', { class: `chip react${r.mine ? ' on' : ''}`, 'aria-pressed': String(r.mine), 'aria-label': `${r.kudos ? `Kudos ${r.kudos}` : 'Kudos'}${who ? `, for ${who}` : ''}`, onclick: () => act(r.mine ? 'DELETE' : 'POST', `/api/activities/${activityId}/kudos`) },
            h('span', { class: 'react-ico' }, glyph('kudos')), r.kudos ? `Kudos ${r.kudos}` : 'Kudos'),
          h('button', { class: 'chip react', 'aria-expanded': String(open), 'aria-label': r.comments.length ? count(r.comments.length, 'comment') : 'Comment', onclick: () => { open = !open; draw(r); if (open) box.querySelector('input')?.focus(); } },
            h('span', { class: 'react-ico muted' }, glyph('comment')), r.comments.length ? String(r.comments.length) : 'Comment')),
      !own && !open && r.comments.length ? h('p', { class: 'comment-peek' }, h('strong', {}, r.comments[0].mine ? 'You' : r.comments[0].name), ` ${r.comments[0].text}`) : null,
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
  const title = h('input', { type: 'text', maxlength: 80 });
  const metric = h('select', {}, Object.entries(METRIC).map(([k, v]) => h('option', { value: k }, v)));
  const sport = h('select', {}, h('option', { value: '' }, 'All sports'), Object.entries(c.sports).map(([k, v]) => h('option', { value: k }, v)));
  metric.addEventListener('change', () => { sport.disabled = metric.value === 'steps'; if (sport.disabled) sport.value = ''; });
  const month = h('select', {}, [0, 1, 2].map((n) => { const x = new Date(now.getFullYear(), now.getMonth() + n, 1); const v = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; return h('option', { value: v }, monthName(v)); }));
  const error = h('div', { role: 'alert' });
  // Race = the usual monthly leaderboard, Team = everyone pools toward one goal, Duel = one friend, one week.
  const kind = h('select', {}, h('option', { value: 'race' }, 'Race (monthly leaderboard)'), h('option', { value: 'team' }, 'Team goal (everyone adds up)'), h('option', { value: 'duel' }, 'Duel (one friend, one week)'));
  const goal = h('input', { type: 'number', min: 1, step: 'any' });
  const opponent = h('select', {}, h('option', { value: '' }, 'Choose a friend'));
  const week = h('select', {}, h('option', { value: 'this' }, 'This week (Mon–Sun)'), h('option', { value: 'next' }, 'Next week'));
  const goalField = field('Team goal', goal); const oppField = field('Opponent', opponent); const weekField = field('Week', week); const monthField = field('Month', month);
  const goalUnit = () => (metric.value === 'distance' ? (c.mi() ? 'mi' : 'km') : metric.value === 'time' ? 'hours' : metric.value === 'steps' ? 'steps' : 'workouts');
  const toRaw = (v) => (metric.value === 'distance' ? v * (c.mi() ? 1609.344 : 1000) : metric.value === 'time' ? v * 3600 : v);
  const sync = () => {
    goalField.hidden = kind.value !== 'team'; oppField.hidden = weekField.hidden = kind.value !== 'duel'; monthField.hidden = kind.value === 'duel';
    goalField.firstChild.textContent = `Team goal (${goalUnit()})`;
    if (kind.value === 'duel' && metric.value === 'steps') metric.value = 'distance';
    for (const o of metric.options) if (o.value === 'steps') o.disabled = kind.value === 'duel';
  };
  kind.addEventListener('change', sync); metric.addEventListener('change', sync);
  c.api('/api/friends').then((f) => { for (const x of f.friends || []) opponent.append(h('option', { value: x.id }, x.name)); }).catch(() => {});
  const create = async (e) => {
    e.preventDefault();
    if (kind.value === 'duel' && !opponent.value) return c.showError(error, new Error('Choose a friend to duel'));
    if (metric.value === 'steps' && !confirm('You join your own challenge, so your step total for that month is shared with everyone who joins. Continue?')) return;
    try { await c.api('/api/challenges', { method: 'POST', body: { kind: kind.value, title: title.value, metric: metric.value, sport: sport.value, month: month.value, goal: kind.value === 'team' ? toRaw(Number(goal.value)) : undefined, opponent: kind.value === 'duel' ? Number(opponent.value) : undefined, week: week.value } }); popup.close(); viewChallenges(c); } catch (x) { c.showError(error, x); }
  };
  const form = h('form', { class: 'stack', onsubmit: create },
    h('div', { class: 'form-grid' }, field('Type', kind), field('Name', title), field('Count', metric), field('Sport', sport), monthField, goalField, oppField, weekField),
    h('p', { class: 'muted small' }, 'Your friends can see it and choose to join. People who join see each other’s names and totals.'),
    error,
    h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { type: 'button', onclick: () => popup.close() }, 'Cancel'), h('button', { class: 'primary', type: 'submit' }, 'Create challenge')));
  // A click on the dimmed area behind the pop-up closes it.
  const popup = h('dialog', { class: 'modal', 'aria-labelledby': 'new-challenge', onclick: (e) => { if (e.target === popup) popup.close(); } },
    h('div', { class: 'stack' }, h('div', { class: 'modal-head' }, h('h2', { id: 'new-challenge' }, 'Start a challenge'), h('button', { type: 'button', class: 'quiet', 'aria-label': 'Close', onclick: () => popup.close() }, '✕')), form));
  const start = () => { c.fill(error); form.reset(); sport.disabled = false; sync(); popup.showModal(); };
  c.fill(body, msg,
    d.items.length ? h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'primary', onclick: start }, 'Start a challenge')) : null,
    d.items.length ? d.items.map((x, i) => h('div', { class: `card stack challenge-card pastel-${(i % 4) + 1}` },
      h('h2', {}, x.title),
      h('p', { class: 'muted small' }, `${METRIC[x.metric]} · ${x.sport ? c.sports[x.sport] : 'All sports'} · ${x.kind === 'duel' ? `${c.fmtDate(x.from)} – ${c.fmtDate(x.to)}` : monthName(x.month)} · ${x.kind === 'duel' ? `duel: ${x.mine ? x.opponent : x.creator}` : `by ${x.mine ? 'you' : x.creator}`} · ${x.members} joined`),
      x.kind === 'team' && x.goal && x.total != null ? h('div', { class: 'stack' }, h('p', { class: 'small' }, `🤝 Together: ${amount(x.metric, x.total)} of ${amount(x.metric, x.goal)}${x.total >= x.goal ? ' · goal reached 🎉' : ''}`), h('progress', { class: 'team-bar', max: x.goal, value: Math.min(x.total, x.goal) })) : x.kind === 'team' && x.goal ? h('p', { class: 'small muted' }, `Goal: ${amount(x.metric, x.goal)} together`) : null,
      x.board ? h('ol', { class: 'board' }, x.board.map((r) => h('li', { class: r.me ? 'me' : null }, h('span', { class: 'grow' }, r.me ? 'You' : r.name), h('strong', {}, amount(x.metric, r.value)))))
        : h('p', { class: 'small' }, x.metric === 'steps' ? `Friends don’t normally see your steps. Joining shows your step total for ${monthName(x.month)} to everyone in this challenge, including friends of ${x.creator}.` : `Joining shows your ${METRIC[x.metric].toLowerCase()} for this challenge to everyone in it, including friends of ${x.creator}.`),
      h('div', { class: 'row' },
        x.joined ? h('button', { onclick: run('DELETE', `/api/challenges/${x.id}/join`) }, 'Leave') : h('button', { class: 'primary', onclick: () => { if (x.metric !== 'steps' || confirm('Share your step total for this month with everyone in this challenge?')) run('POST', `/api/challenges/${x.id}/join`)(); } }, 'Join'),
        x.mine ? h('button', { class: 'danger', onclick: () => { if (confirm(`Delete “${x.title}” for everyone?`)) run('DELETE', `/api/challenges/${x.id}`)(); } }, 'Delete') : null)))
      : h('div', { class: 'card empty' }, h('p', { class: 'muted' }, 'No challenges yet. Start one for you and your friends.'), h('button', { class: 'primary', onclick: start }, 'Start a challenge')),
    popup);
}
