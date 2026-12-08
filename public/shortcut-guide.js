// Step-by-step guide for building the Apple Health Shortcut by hand. Every value you have to type has a Copy button.

export function shortcutGuide(c, { open = false, admin = false } = {}) {
  const { h } = c;
  const address = `${location.origin}/api/ingest/apple`;
  const note = h('span', { class: 'muted tiny', role: 'status' });
  let timer = 0;
  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); note.textContent = `${what} copied ✅`; } catch { note.textContent = 'Copying was blocked. Select the text and copy it by hand.'; }
    clearTimeout(timer); timer = setTimeout(() => { note.textContent = ''; }, 3000);
  };
  const code = (t) => h('code', {}, t);
  const btn = (label, text, what) => h('button', { type: 'button', class: 'small', onclick: () => copy(text, what) }, label);
  const b = (t) => h('strong', {}, t);
  const sub = (...items) => h('ol', { class: 'guide-sub' }, items.map((i) => h('li', {}, i)));
  const part = (n, title, intro, ...body) => h('li', { class: 'guide-part' }, h('h3', {}, `${n}. ${title}`), intro ? h('p', { class: 'small muted' }, intro) : null, ...body);

  const steps = h('ol', { class: 'guide' },
    part(1, 'Get your two values', 'You will paste them into the Shortcut in a minute.',
      sub(
        ['Tap ', b('Create token'), ' above. The token is copied and shown once. Paste it into Notes for now so you do not lose it.'],
        ['Copy the server address: ', btn('Copy server address', address, 'Address'), h('div', { class: 'muted tiny' }, code(address))])),

    part(2, 'Make a new Shortcut', null,
      sub(
        ['Open the ', b('Shortcuts'), ' app on your iPhone and tap ', b('+'), ' at the top right.'],
        ['Tap the name at the top and call it ', code('Voyageur sync'), '.'])),

    part(3, 'Read your steps from Health', 'Steps first. You can add more later.',
      sub(
        ['Tap ', b('Add Action'), ', search ', code('Find Health Samples'), ' and tap it. (Not “Log Health Sample”, that one writes to Health.)'],
        ['Tap ', b('Add Filter'), ' and set ', b('Type'), ' to ', b('Steps'), '.'],
        ['Add another filter: ', b('Start Date'), ' is in the last ', b('3'), ' ', b('days'), '.'],
        ['Add a filter ', b('Source'), ' is your ', b('Apple Watch'), ' (or your iPhone if you have no Watch). Pick one, not both, or your steps count twice.'],
        ['Tap ', b('Show More'), ' and set ', b('Group By'), ' to ', b('Day'), '.'])),

    part(4, 'Turn each day into a line of data', 'This part sits inside a loop, so it runs once per day.',
      sub(
        ['Add the action ', code('Repeat with Each'), '. It picks up the Health Samples automatically.'],
        ['Inside the loop add ', code('Format Date'), '. Tap ', b('Date'), ' and choose ', b('Repeat Item'), ' then ', b('Start Date'), '. Set the date format to ', b('Custom'), ' and type ', code('yyyy-MM-dd'), ' ', btn('Copy', 'yyyy-MM-dd', 'Date format'), '.'],
        ['Under it add ', code('Dictionary'), '. Add three items:',
          h('ul', { class: 'guide-keys' },
            h('li', {}, 'Text ', code('type'), ' with value ', code('steps'), ''),
            h('li', {}, 'Text ', code('date'), ' with value ', b('Formatted Date'), '.'),
            h('li', {}, 'Number ', code('value'), ' with value ', b('Repeat Item'), '.'))],
        ['Under the Dictionary add ', code('Add to Variable'), ' and name the variable ', code('metrics'), '', '.'],
        ['Make sure these three actions are ', b('inside'), ' the loop, above ', b('End Repeat'), '.'])),

    part(5, 'Send it to Voyageur', 'This goes after End Repeat, outside the loop.',
      sub(
        ['Add ', code('Get Contents of URL'), '. In the URL box paste the address from step 1.'],
        ['Tap ', b('Show More'), '. Set ', b('Method'), ' to ', b('POST'), '.'],
        ['Tap ', b('Add new header'), '. Name: ', code('Authorization'), ' ', btn('Copy', 'Authorization', 'Header name'), ' Value: type ', code('Bearer'), ' then a space, then paste your token.'],
        ['Set ', b('Request Body'), ' to ', b('JSON'), '. Tap ', b('Add new field'), ', choose ', b('Array'), ', name it ', code('metrics'), ', and for its value choose the variable ', b('metrics'), '.'])),

    part(6, 'Run it once', 'A quick test shows if everything is wired up.',
      sub(
        ['Tap the ▶ button. When iOS asks for access to Steps, tap ', b('Allow'), '.'],
        ['Add ', code('Show Result'), ' at the end if you want to see the reply. A good one says ', code('"ok": true'), '.'],
        ['Come back to this page. Your token now shows ', b('last used just now'), '. Your steps appear on Today after a refresh. 🎉'])),

    part(7, 'Make it run by itself', null,
      sub(
        ['In Shortcuts open the ', b('Automation'), ' tab and tap ', b('+'), ', then ', b('Time of Day'), '.'],
        ['Pick a time (7:00 AM is good), set it to ', b('Daily'), ', tap ', b('Next'), '.'],
        ['Choose ', b('Run Shortcut'), ' and pick ', code('Voyageur sync'), '. Tap ', b('Next'), '.'],
        ['Turn ', b('Ask Before Running'), ' off and tap ', b('Done'), '.'])),

    admin ? part(8, 'Share it with everyone on this server (admin)', 'Do this once and every member gets a one-tap Add button.',
      sub(
        ['Open your Shortcut, tap the ⓘ button, then ', b('Add Import Question'), ' for the two places where you pasted the address and the token. Use ', code('Text'), ' actions for both so they can be asked.'],
        ['Tap ', b('Share'), ' then ', b('Copy iCloud Link'), '.'],
        ['Paste the link into ', b('Add a shared Shortcut link'), ' below and save.'])) : null);

  const fixes = h('div', { class: 'stack' },
    h('h3', {}, 'If something goes wrong'),
    h('dl', { class: 'guide-faq small' },
      h('dt', {}, '“Health access to Steps is off”'),
      h('dd', {}, 'Open the Health app, tap your picture, then ', b('Privacy'), ' → ', b('Apps'), ' → ', b('Shortcuts'), ' and turn on Steps. If Shortcuts is not listed, run the action once and tap Allow.'),
      h('dt', {}, 'Steps look doubled'),
      h('dd', {}, 'The Source filter is missing in step 3. Add it and run again. A day sent twice is overwritten, so it fixes itself.'),
      h('dt', {}, '“Invalid token” or 401'),
      h('dd', {}, 'The header value should be ', code('Bearer'), ', a space, then the whole token, with nothing after it. Make a new token above if you lost it.'),
      h('dt', {}, 'More than steps?'),
      h('dd', {}, 'Copy steps 3 and 4 and change the Health type and the ', code('type'), ' text: ', code('resting_hr'), ', ', code('hrv'), ', ', code('weight_kg'), ' or ', code('sleep_hours'), '.')));

  const d = h('details', { class: 'guide-box', open: open || undefined },
    h('summary', {}, 'Build the Shortcut yourself, step by step'),
    h('div', { class: 'stack guide-body' },
      h('p', { class: 'small' }, 'About 10 minutes, once. It takes the last 3 days of steps from Apple Health and sends them here every morning.'),
      steps, h('div', { class: 'row' }, note), fixes));
  return d;
}
