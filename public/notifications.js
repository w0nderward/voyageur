import { skeleton } from './skeleton.js';
// The bell: a count in the header and a list of what is new. Friend requests and challenge invitations
// can be answered right there. All text is inserted with textContent, never innerHTML.
const when = (t) => {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - t);
  if (s < 90) return 'Just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 172800) return 'Yesterday';
  return new Date(t * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() / 1000; };

// Sentence for each kind of news: [parts, where tapping it goes]. Strings in `bold` are shown bold.
function describe(c, n) {
  const b = (t) => c.h('b', {}, t);
  const sport = (a) => c.sports[a] || a || 'workout';
  switch (n.type) {
    case 'friend_request': return [[b(n.who), ' wants to be friends'], '/friends/people'];
    case 'kudos': return [[b(n.who), ' gave you kudos on ', sport(n.activity)], `/activities/${n.activityId}`];
    case 'comment': return [[b(n.who), ` commented on ${sport(n.activity)}: “${n.text}”`], `/activities/${n.activityId}`];
    case 'challenge_join': return [[b(n.who), ' joined ', b(n.title)], '/challenges'];
    case 'challenge_invite': return [[b(n.who), ' invited you to ', b(n.title)], '/challenges'];
    case 'challenge_end': return [[b(n.title), ` ended. You finished ${n.place} of ${n.of}.`], '/challenges'];
    case 'admin_sync': return [[b(n.who), ` had a ${n.source} sync problem${n.text ? `: ${n.text}` : ''}`], '/admin'];
    case 'admin_reconnect': return [[b(n.who), ' needs to reconnect Garmin'], '/admin'];
    case 'admin_joined': return [[b(n.who), ' joined Voyageur'], '/admin'];
    case 'admin_update': return [['Update available: Voyageur ', b(n.latest)], '/admin'];
    default: return [[''], '/'];
  }
}
const initial = (n) => (n.admin ? (n.type === 'admin_update' ? '↑' : '!') : n.type.startsWith('challenge') ? '🏁' : (n.who || '?').trim().charAt(0).toUpperCase());

export const unreadLabel = (n) => (n ? `Notifications, ${n} unread` : 'Notifications');

// Keeps the bell's number in step with the server.
export async function refreshUnread(c, state) {
  try {
    const r = await c.api('/api/notifications?count=1');
    if (state.news === undefined) state.news = await c.api('/api/whats-new').catch(() => ({ entries: [] }));
    state.unread = (r.unread || 0) + (state.news?.entries?.length ? 1 : 0);
    for (const el of document.querySelectorAll('.bell')) {
      el.setAttribute('aria-label', unreadLabel(state.unread));
      const badge = el.querySelector('.count');
      if (badge) { badge.textContent = state.unread > 9 ? '9+' : String(state.unread); badge.hidden = !state.unread; }
    }
  } catch { /* offline: keep the last number */ }
}

export function bell(c, state) {
  const n = state.unread || 0;
  return c.h('button', { type: 'button', class: 'bell', 'aria-label': unreadLabel(n), title: 'Notifications', onclick: () => openNotifications(c, state) },
    c.icon('bell'), c.h('span', { class: 'count', hidden: !n }, n > 9 ? '9+' : String(n)));
}

// New features are one item in the list. Opening it shows the changes in a pop-up and counts as read.
function openNews(c, state, popup) {
  const { h } = c;
  const news = state.news;
  const done = () => {
    state.news = { ...news, entries: [] };
    c.api('/api/settings', { method: 'PUT', body: { seenVersion: news.version } }).then(() => { c.settings().seenVersion = news.version; }).catch(() => {});
    refreshUnread(c, state);
  };
  popup?.close();
  const dlg = h('dialog', { class: 'modal wide', 'aria-labelledby': 'news-title', onclick: (e) => { if (e.target === dlg) dlg.close(); }, onclose: () => dlg.remove() },
    h('div', { class: 'stack' },
      h('div', { class: 'modal-head' }, h('h2', { id: 'news-title' }, '🆕 What’s new'), h('button', { type: 'button', class: 'quiet', 'aria-label': 'Close', onclick: () => dlg.close() }, '✕')),
      news.entries.map((e) => h('div', { class: 'stack' }, h('h3', {}, `Version ${e.version}`), h('ul', { class: 'bullets' }, e.items.map((t) => h('li', {}, t))))),
      h('div', {}, h('button', { class: 'primary', onclick: () => dlg.close() }, 'Got it'))));
  document.body.append(dlg);
  dlg.showModal();
  done();
}

async function openNotifications(c, state) {
  const { h } = c;
  const body = h('div', { class: 'notif-list' }, skeleton(h, 'lines'));
  const popup = h('dialog', { class: 'modal notif', 'aria-labelledby': 'notif-title', onclick: (e) => { if (e.target === popup) popup.close(); }, onclose: () => popup.remove() },
    h('div', { class: 'modal-head' }, h('h2', { id: 'notif-title' }, 'Notifications'), h('button', { type: 'button', class: 'quiet', 'aria-label': 'Close', onclick: () => popup.close() }, '✕')),
    body);
  document.body.append(popup);
  popup.showModal();
  let data;
  try { data = await c.api('/api/notifications'); } catch (e) { return c.fill(body, h('p', { class: 'muted' }, e.message)); }

  const answer = (row, text, work) => async (ev) => {
    const buttons = [...row.querySelectorAll('button')];
    buttons.forEach((x) => { x.disabled = true; });
    try { await work(); const group = row.parentElement; row.remove(); if (group && !group.querySelector('.notif')) group.remove(); if (text) c.toast(text); refreshUnread(c, state); }
    catch (e) { buttons.forEach((x) => { x.disabled = false; }); c.toast(e.message, { error: true }); }
  };
  const row = (n) => {
    const [text, href] = describe(c, n);
    const el = h('div', { class: `notif${n.unread ? ' unread' : ''}` });
    const main = h('a', { class: 'notif-main', href, onclick: (ev) => { popup.close(); c.nav(ev); } },
      h('span', { class: `n-av${n.admin ? ' warn' : ''}`, 'aria-hidden': 'true' }, initial(n)),
      h('span', { class: 'grow' }, h('span', { class: 'notif-text' }, text), h('span', { class: 'tiny muted' }, when(n.at))));
    const actions = [];
    if (n.type === 'friend_request') {
      actions.push(h('button', { type: 'button', class: 'primary small', onclick: answer(el, `You and ${n.who} are friends`, () => c.api(`/api/friends/requests/${n.fromId}`, { method: 'POST' })) }, 'Accept'),
        h('button', { type: 'button', class: 'small', onclick: answer(el, null, () => c.api(`/api/friends/requests/${n.fromId}`, { method: 'DELETE' })) }, 'Deny'));
    }
    if (n.type === 'challenge_invite') {
      actions.push(h('button', { type: 'button', class: 'primary small', onclick: answer(el, `You joined ${n.title}`, () => c.api(`/api/challenges/${n.challengeId}/join`, { method: 'POST' })) }, 'Join'),
        h('button', { type: 'button', class: 'small', onclick: answer(el, null, async () => {}) }, 'Not now'));
    }
    el.append(main);
    if (actions.length) el.append(h('div', { class: 'notif-actions' }, actions));
    return el;
  };
  const section = (title, items) => (items.length ? h('section', { class: 'notif-group' }, h('h3', { class: 'eyebrow' }, title), items.map(row)) : null);
  const mine = data.items.filter((n) => !n.admin);
  const today = startOfToday();
  const requests = mine.filter((n) => n.type === 'friend_request');
  const rest = mine.filter((n) => n.type !== 'friend_request');
  const news = state.news?.entries?.length ? h('section', { class: 'notif-group' }, h('h3', { class: 'eyebrow' }, 'New'),
    h('div', { class: 'notif unread' }, h('a', { class: 'notif-main', href: '/whats-new', onclick: (ev) => { ev.preventDefault(); openNews(c, state, popup); } },
      h('span', { class: 'n-av', 'aria-hidden': 'true' }, '🆕'),
      h('span', { class: 'grow' }, h('span', { class: 'notif-text' }, h('b', {}, `What’s new in Voyageur ${state.news.version}`)), h('span', { class: 'tiny muted' }, 'Tap to see what changed'))))) : null;
  const kids = [
    news,
    section('Friend requests', requests),
    section('Today', rest.filter((n) => n.at >= today)),
    section('Earlier', rest.filter((n) => n.at < today)),
    section('Admin', data.items.filter((n) => n.admin)),
  ].filter(Boolean);
  c.fill(body, kids.length ? kids : h('p', { class: 'muted' }, 'You are all caught up.'));

  // Opening the list is what clears the count. The dots stay until it is closed.
  if (data.unread) {
    try { await c.api('/api/notifications/read', { method: 'POST' }); state.unread = state.news?.entries?.length ? 1 : 0; refreshUnread(c, state); } catch { /* try again next time */ }
  }
}
