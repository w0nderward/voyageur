// More: every page that is not on the tab bar, in four groups.
import { moreGroups, reviewOn } from './areas.js';

export function viewMore(c) {
  const { h } = c;
  const row = (href, icon, label, hint) => h('a', { class: 'more-row', href, onclick: c.nav },
    c.icon(icon), h('span', { class: 'grow' }, h('span', { class: 'more-label' }, label), h('span', { class: 'tiny muted' }, hint)), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›'));
  const groups = moreGroups({ admin: c.me().user.isAdmin, game: c.settings().game !== false, review: reviewOn() });
  c.shell(h('div', {}, h('h1', {}, 'More'),
    h('div', { class: 'stack page-stack narrow' }, groups.map(([title, rows]) => h('section', { class: 'stack more-group' },
      h('h2', { class: 'more-title' }, title),
      h('div', { class: 'card more-list' }, rows.map(([href, icon, label, hint]) => row(href, icon, label, hint))))))));
}
