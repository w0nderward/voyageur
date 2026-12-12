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
        h('li', {}, 'Nothing is sold, shared with advertisers or used to train AI models.')),
      h('p', {}, h('a', { href: '/profile', onclick: nav }, 'Export or delete your data in Profile'), '.')),

    h('div', { class: 'card stack' }, h('h2', {}, 'What friends can see'),
      h('ul', { class: 'bullets' },
        h('li', {}, 'Friends only ever see training summaries: sessions, distance, time, streak and your level.'),
        h('li', {}, 'Heart rate, sleep, weight, steps, your email address and your notes are never shared.'),
        h('li', {}, 'Workout names, route maps (the area around where they start and end is hidden) and photos are each behind a switch you control. A single workout can be kept from friends.'),
        h('li', {}, 'Nobody can add you without your approval, and you can remove a friend any time.')),
      h('p', {}, h('a', { href: '/friends/people', onclick: nav }, 'Change what friends see'), '.')),

    d.canEdit ? h('details', { class: 'card stack' }, h('summary', {}, 'Edit this page (admins)'),
      h('label', { class: 'field' }, h('span', {}, 'Contact for problems'), contact),
      h('label', { class: 'field' }, h('span', {}, 'Note for friends (optional)'), note),
      msg, h('div', {}, h('button', { class: 'primary', onclick: async () => {
        try { await api('/api/admin/about', { method: 'PUT', body: { contact: contact.value, note: note.value } }); c.go('/about'); } catch (e) { showError(msg, e); }
      } }, 'Save'))) : null,
    h('p', { class: 'muted small' }, `Voyageur ${d.version}`));
}
