// More: every page that is not pinned to the tab bar, and the controls for choosing what is pinned.
import { AREAS, NAV_DEFAULT, areaHref, reviewOn } from './areas.js';
import { watch } from './guard.js';
import { openModal } from './scores.js';

export function viewMore(c) {
  const { h } = c;
  const admin = c.me().user.isAdmin;
  const pinned = () => c.me().settings.nav;
  const row = (href, icon, label, hint) => h('a', { class: 'more-row', href, onclick: c.nav },
    c.icon(icon), h('span', { class: 'grow' }, h('span', { class: 'more-label' }, label), h('span', { class: 'tiny muted' }, hint)), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›'));
  const links = h('div', { class: 'card more-list' });
  const editor = h('details', { class: 'card stack tabs-editor' });
  let draft = [...pinned()];
  const msg = h('div', { role: 'status' });

  function drawLinks() {
    const rest = Object.keys(AREAS).filter((k) => !pinned().includes(k) && (k !== 'journey' || c.settings().game !== false) && k !== 'trends' && k !== 'journey');
    c.fill(links,
      rest.map((k) => row(areaHref(k), AREAS[k].icon, AREAS[k].label, AREAS[k].hint)),
      reviewOn() ? row('/wrapped', 'gift', 'Year in review', 'Your Wrapped') : null,
      row('/about', 'list', 'About this server', 'Who runs it, what friends see, report a problem'),
      admin ? row('/admin', 'shield', 'Admin', 'Users, jobs and settings') : null);
  }

  function drawEditor() {
    const full = draft.length >= 4;
    const move = (i, d) => { const j = i + d; if (j < 0 || j >= draft.length) return; [draft[i], draft[j]] = [draft[j], draft[i]]; drawEditor(); };
    const toggle = (k) => { draft = draft.includes(k) ? draft.filter((x) => x !== k) : [...draft, k]; drawEditor(); };
    const order = [...draft, ...Object.keys(AREAS).filter((k) => !draft.includes(k))];
    const changed = JSON.stringify(draft) !== JSON.stringify(pinned());
    const save = async (list, note) => {
      try {
        await c.api('/api/settings', { method: 'PUT', body: { nav: list } });
        c.me().settings.nav = list;
        draft = [...list];
        c.toast(note);
        c.render();
      } catch (e) { c.fill(msg, h('div', { class: 'notice err' }, e.message)); }
    };
    c.fill(editor,
      h('summary', {}, 'Customize your tab bar'),
      h('p', { class: 'muted small' }, 'Pin up to 4 pages. They appear in this order. More is always the last tab and holds everything else.'),
      h('ul', { class: 'pin-list' }, order.map((k) => {
        const on = draft.includes(k);
        const i = draft.indexOf(k);
        return h('li', { class: on ? 'on' : '' },
          h('label', { class: 'pin-pick' },
            h('input', { type: 'checkbox', checked: on, disabled: (!on && full) || (on && draft.length === 1), onchange: () => toggle(k) }),
            c.icon(AREAS[k].icon), h('span', {}, AREAS[k].label)),
          on ? h('span', { class: 'pin-move' },
            h('button', { type: 'button', class: 'quiet', 'aria-label': `Move ${AREAS[k].label} earlier`, disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
            h('button', { type: 'button', class: 'quiet', 'aria-label': `Move ${AREAS[k].label} later`, disabled: i === draft.length - 1, onclick: () => move(i, 1) }, '↓')) : null);
      })),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'primary', disabled: !changed, onclick: () => save(draft, 'Tab bar saved') }, 'Save'),
        h('button', { type: 'button', class: 'quiet', onclick: () => save([...NAV_DEFAULT], 'Tab bar reset') }, 'Reset')),
      msg);
    editor.open = true;
    watch('tabbar', editor, () => JSON.stringify(draft) !== JSON.stringify(pinned()));
  }

  drawLinks();
  drawEditor();
  editor.open = false;
  c.shell(h('div', {}, h('h1', {}, 'More'), h('div', { class: 'stack page-stack narrow' }, links, editor)));
}

// The More tab as a pop-up card over the current page. The full page (with the tab bar editor) is one tap away.
export function openMore(c) {
  const { h } = c;
  const admin = c.me().user.isAdmin;
  let pop = null;
  const go = (e) => { pop.close(); c.nav(e); };
  const row = (href, icon, label, hint) => h('a', { class: 'more-row', href, onclick: go },
    c.icon(icon), h('span', { class: 'grow' }, h('span', { class: 'more-label' }, label), h('span', { class: 'tiny muted' }, hint)), h('span', { class: 'muted', 'aria-hidden': 'true' }, '›'));
  const rest = Object.keys(AREAS).filter((k) => !c.me().settings.nav.includes(k) && (k !== 'journey' || c.settings().game !== false) && k !== 'trends' && k !== 'journey');
  pop = openModal(c, 'more-title', 'More',
    h('div', { class: 'more-list' },
      rest.map((k) => row(areaHref(k), AREAS[k].icon, AREAS[k].label, AREAS[k].hint)),
      reviewOn() ? row('/wrapped', 'gift', 'Year in review', 'Your Wrapped') : null,
      row('/about', 'list', 'About this server', 'Who runs it, what friends see, report a problem'),
      admin ? row('/admin', 'shield', 'Admin', 'Users, jobs and settings') : null),
    h('a', { class: 'small', href: '/more', onclick: go }, 'Customize your tab bar'));
  pop.classList.add('more-pop');
  return pop;
}
