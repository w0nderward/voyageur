// You: your account, the pages that have no tab of their own, settings and help, on one page.
import { moreGroups, reviewOn } from './areas.js';

export function viewMore(c, avatar) {
  const { h } = c;
  const u = c.me().user;
  const groups = Object.fromEntries(moreGroups({ admin: u.isAdmin, game: c.settings().game !== false, review: reviewOn() }));
  // Outside the review window, last year's review can still be replayed.
  const last = new Date().getFullYear() - 1;
  const replay = !reviewOn() && (c.me().years || []).includes(last) ? [[`/wrapped?year=${last}`, 'gift', `Your ${last} in review`]] : [];
  const msg = h('div', { role: 'alert' });
  const chev = () => h('span', { class: 'chev', 'aria-hidden': 'true' }, '›');
  const row = ([href, , label, hint]) => h('a', { class: 'you-row', href, onclick: c.nav }, h('span', { class: 'grow' }, h('strong', {}, label), hint ? h('span', { class: 'small muted' }, hint) : null), chev());
  const list = (title, rows) => h('section', { class: 'stack more-group' }, h('h2', { class: 'more-title' }, title), h('div', { class: 'card you-list' }, rows.map(row)));
  const signOut = async () => {
    try { Object.keys(localStorage).filter((k) => k.startsWith('vy.dash.')).forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
    try { const r = await c.api('/auth/logout', { method: 'POST' }); location.href = r.redirect || '/'; } catch (e) { c.showError(msg, e); }
  };
  const [account, ...settings] = groups.Settings;
  const name = u.name || u.email || 'You';
  c.shell(h('div', {}, h('h1', {}, 'You'), h('div', { class: 'stack page-stack narrow' }, msg,
    h('a', { class: 'card you-me', href: account[0], onclick: c.nav }, avatar(u.id, name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join(''), 'avatar big'),
      h('span', { class: 'grow' }, h('strong', {}, name), h('span', { class: 'small muted' }, account[3])), chev()),
    h('nav', { class: 'you-tiles', 'aria-label': 'Health and training' }, [...groups.Health, ...groups.Training, ...replay].map(([href, icon, label]) => h('a', { class: 'card you-tile', href, onclick: c.nav }, c.icon(icon), h('span', {}, label)))),
    list('Settings', settings), list('Help', groups.Help),
    h('button', { type: 'button', class: 'card you-out', onclick: signOut }, 'Sign out'))));
}
