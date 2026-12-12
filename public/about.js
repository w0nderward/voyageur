// About this server: who runs it, what friends can and cannot see, how to get your data out, and how to report a problem.
export async function viewAbout(c) {
  const { h, api, shell, fill, showError, nav } = c;
  const body = h('div', { class: 'stack page-stack narrow' });
  shell(h('div', {}, h('h1', {}, 'About this server'), body));
  let d;
  try { d = await api('/api/about'); } catch (e) { return showError(body, e); }
  const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.contact);
  const subject = encodeURIComponent(`Voyageur problem (version ${d.version})`);
  const msg = h('div', { role: 'status' });
  const contact = h('input', { type: 'text', maxlength: 200, value: d.contact, placeholder: 'you@example.com, or a phone number or chat handle' });
  const showName = h('input', { type: 'checkbox', checked: !!d.showName });
  const note = h('textarea', { rows: 4, maxlength: 1500, placeholder: 'Anything your friends should know: house rules, when it might be down, who to ask.' }, d.note);
  fill(body,
    h('div', { class: 'card stack' }, h('h2', {}, 'Who runs it'),
      h('p', {}, d.admins.length ? `Voyageur on this server is run by ${d.admins.join(' and ')}.` : 'Voyageur on this server is run by the person who invited you.',
        ' It is a private training dashboard, not a company service.'),
      d.note ? h('p', { class: 'note-text' }, d.note) : null,
      d.contact ? h('p', {}, 'Contact: ', looksLikeEmail ? h('a', { href: `mailto:${d.contact}?subject=${subject}` }, d.contact) : d.contact) : h('p', { class: 'muted' }, 'No contact was added. Ask the person who invited you.'),
      looksLikeEmail ? h('a', { class: 'btn', href: `mailto:${d.contact}?subject=${subject}` }, 'Report a problem') : null),

    h('div', { class: 'card stack' }, h('h2', {}, 'Your data'),
      h('ul', { class: 'bullets' },
        h('li', {}, 'Your workouts, sleep, heart rate and the rest are stored on this server. The person who runs it can technically see everything stored here, as with any server they run. Ask them if you are unsure how it is handled.'),
        h('li', {}, 'It is backed up every day, so a deleted item can survive in an older backup for a while.'),
        h('li', {}, 'Street maps are loaded from OpenStreetMap, which sees your internet address and the area you are looking at. Weather is looked up at Open-Meteo with a location rounded to about 1 km. Services you connect, such as Garmin, exchange data with this server only after you connect them.'),
        h('li', {}, 'Nothing is sold, shared with advertisers or used to train AI models.')),
      h('p', {}, h('a', { href: '/profile', onclick: nav }, 'Export or delete your data in Profile'), '.')),

    h('div', { class: 'card stack' }, h('h2', {}, 'What friends can see'),
      h('ul', { class: 'bullets' },
        h('li', {}, 'Friends only ever see training summaries: sessions, distance, time, streak and your level, each behind a switch you control.'),
        h('li', {}, 'Heart rate, sleep, weight, your email address and your notes are never shared. Steps are shared only as a total for the period of a steps challenge you joined, with the others who joined it.'),
        h('li', {}, 'Workout names, route maps and photos are each behind a switch too. Route maps leave out a hidden zone around where you start and finish, placed so it doesn’t point at your door. You pick its size, small, medium or large, and very short routes may not show at all. A single workout can be kept from friends.'),
        h('li', {}, 'In a challenge, the people who joined see each other’s totals. Someone you are not friends with shows as “Another member”.'),
        h('li', {}, 'A workout page you share can be opened by anyone with its address. It shows the name, the totals and the route without the hidden zone, never heart rate, notes or photos. You can turn the address off any time.'),
        h('li', {}, 'Nobody can add you without your approval, and you can remove a friend any time.')),
      h('p', {}, h('a', { href: '/friends/people', onclick: nav }, 'Change what friends see'), '.')),

    d.canEdit ? h('details', { class: 'card stack' }, h('summary', {}, 'Edit this page (admins)'),
      h('label', { class: 'field' }, h('span', {}, 'Contact for problems'), contact),
      h('label', { class: 'field' }, h('span', {}, 'Note for friends (optional)'), note),
      h('label', { class: 'row' }, showName, h('span', {}, 'Show my name under Who runs it')),
      msg, h('div', {}, h('button', { class: 'primary', onclick: async () => {
        try {
          await api('/api/admin/about', { method: 'PUT', body: { contact: contact.value, note: note.value } });
          if (showName.checked !== !!d.showName) await api('/api/settings', { method: 'PUT', body: { aboutShowName: showName.checked } });
          c.go('/about');
        } catch (e) { showError(msg, e); }
      } }, 'Save'))) : null,
    h('p', { class: 'muted small' }, `Voyageur ${d.version}`));
}
