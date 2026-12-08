// Strava, Google Health and Oura: one card each in Profile → Connections.
// Google Health: an admin adds one app for the whole server. Strava, Oura and Polar: each person adds their own
// app's client ID and secret (kept for them alone), then signs in to their own account.
export const SERVICE_ICONS = { strava: '🏃', google_health: '💚', oura: '💍', polar: '❄️' };

export function providerCard({ h, api, fill, showError, flash, nav, toast, fmtWhen, isAdmin, info, reload, copy }) {
  const card = h('div', { class: 'card stack' });
  const msg = h('div', { role: 'status' });
  const outcome = new URLSearchParams(location.search).get('oauth');
  const idInput = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'Client ID', 'aria-label': `${info.label} client ID` });
  const secretInput = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Client secret', 'aria-label': `${info.label} client secret` });
  const saveApp = h('button', { class: 'primary', onclick: async () => {
    try { await api(appUrl, { method: 'PUT', body: { clientId: idInput.value, clientSecret: secretInput.value } }); reload(); } catch (e) { showError(msg, e); }
  } }, 'Save');
  const appUrl = info.shared ? `/api/admin/oauth/${info.key}` : `/api/providers/${info.key}/app`;
  const adminForm = () => h('div', { class: 'stack' },
    h('p', { class: 'small' }, info.help),
    h('p', { class: 'small' }, 'Redirect address: ', h('code', {}, info.redirectUri), ' ',
      h('button', { class: 'small', type: 'button', onclick: () => copy(info.redirectUri, 'Redirect address copied.') }, 'Copy')),
    h('p', { class: 'small' }, h('a', { href: info.setupUrl, target: '_blank', rel: 'noopener' }, `Open the ${info.label} developer page`)),
    idInput, secretInput,
    h('div', { class: 'row' }, saveApp),
    h('p', { class: 'muted tiny' }, info.shared ? 'The secret is stored encrypted on this server. Never paste it anywhere else.' : 'Only you can use this. It is stored encrypted on this server and nobody else, including the admin, can see or change it. Never paste it anywhere else.'));
  const status = info.status === 'auth_error' ? h('span', { class: 'badge err' }, 'Sign in again') : info.status === 'error' ? h('span', { class: 'badge err' }, 'Last sync failed') : info.connected ? h('span', { class: 'badge ok' }, 'Connected') : null;
  const purge = h('input', { type: 'checkbox', id: `purge-${info.key}` });
  const act = (full) => async (e) => {
    e.target.disabled = true;
    try { await api(`/api/providers/${info.key}/sync`, { method: 'POST', body: full ? { full: true } : {} }); toast(full ? 'Re-syncing everything…' : 'Syncing…'); setTimeout(reload, 1200); } catch (err) { showError(msg, err); e.target.disabled = false; }
  };
  const connect = async (e) => {
    e.target.disabled = true;
    try { const { url } = await api(`/api/providers/${info.key}/connect`, { method: 'POST', body: {} }); location.href = url; } catch (err) { showError(msg, err); e.target.disabled = false; }
  };
  const body = [];
  if (outcome === 'ok') body.push(h('div', { class: 'notice' }, `${info.label} is connected. The first sync can take a minute.`));
  if (outcome === 'failed') body.push(h('div', { class: 'notice err' }, `Could not connect ${info.label}. Check the client ID, secret and redirect address, then try again.`));
  if (outcome === 'denied') body.push(h('div', { class: 'notice err' }, `${info.label} was not allowed access.`));
  if (info.connected) {
    body.push(h('p', { class: 'small' }, info.running ? 'Syncing now…' : `Last synced ${fmtWhen(info.last_sync_at)}. Syncs by itself every few hours.`));
    if (info.last_error) body.push(h('div', { class: 'notice err small' }, info.last_error));
    body.push(h('div', { class: 'row' },
      h('button', { disabled: info.running, onclick: act(false) }, 'Sync now'),
      h('button', { disabled: info.running, onclick: act(true) }, 'Re-sync everything'),
      info.status === 'auth_error' ? h('button', { class: 'primary', onclick: connect }, 'Sign in again') : null));
    body.push(h('details', {}, h('summary', { class: 'small muted' }, `Disconnect ${info.label}`),
      h('div', { class: 'stack' },
        h('label', { class: 'radio small', for: `purge-${info.key}` }, purge, `Also delete the data that came from ${info.label}`),
        h('button', { class: 'danger', onclick: async () => {
          if (!confirm(purge.checked ? `Disconnect ${info.label} and delete its data?` : `Disconnect ${info.label}? Your synced data stays.`)) return;
          try { await api(`/api/providers/${info.key}${purge.checked ? '?purge=1' : ''}`, { method: 'DELETE' }); reload(); } catch (err) { showError(msg, err); }
        } }, 'Disconnect'))));
  } else if (info.configured) {
    body.push(h('p', { class: 'small' }, `Sign in to ${info.label} and allow Voyageur to read your workouts and daily data. It cannot change anything.`));
    body.push(h('div', { class: 'row' }, h('button', { class: 'primary', onclick: connect }, `Connect ${info.label}`)));
  } else if (isAdmin || !info.shared) {
    body.push(adminForm());
  } else {
    body.push(h('p', { class: 'small' }, `${info.label} is not set up on this server yet. Ask the admin to add it in Profile → Connections.`));
  }
  if (info.configured && (isAdmin || !info.shared)) {
    body.push(h('details', {}, h('summary', { class: 'small muted' }, info.shared ? `${info.label} app settings (admin)` : `Your ${info.label} app`),
      info.shared ? null : h('p', { class: 'small' }, 'Client ID: ', h('code', {}, info.clientId || '')),
      adminForm(),
      h('div', { class: 'row' }, h('button', { class: 'danger', onclick: async () => {
        if (!confirm(info.shared ? `Remove the ${info.label} app from this server? Everyone will have to connect again.` : `Remove your ${info.label} app? This also disconnects ${info.label}. Data already synced stays.`)) return;
        try { await api(appUrl, { method: 'PUT', body: { clientId: '', clientSecret: '' } }); reload(); } catch (err) { showError(msg, err); }
      } }, 'Remove the app'))));
  }
  fill(card, h('h2', {}, info.label, status), ...body, msg);
  return card;
}

// COROS, Suunto and other apps with no personal API: how to get their workouts in another way.
export const GUIDES = {
  coros: {
    name: 'COROS', icon: '⌚', sub: 'Through Apple Health or files',
    intro: 'COROS only gives direct API access to approved companies, not individuals, so Voyageur cannot sign in to COROS itself. Two ways work today:',
    steps: [
      'Apple Health: in the COROS app open Profile → Settings → 3rd Party Apps → Data Sync → Apple Health and choose what to share. Then the Apple Health Shortcuts bring it into Voyageur every day.',
      'Files: export a workout from the COROS app as a FIT or GPX file and add it under Activity files.',
      'If you also use Strava, COROS can send workouts there; Strava’s data export ZIP can be imported under Activity files.',
    ],
  },
  suunto: {
    name: 'Suunto', icon: '🧭', sub: 'Through Apple Health or files',
    intro: 'Suunto’s API is only for companies in its partner program, not individuals, so Voyageur cannot sign in to Suunto itself. Two ways work today:',
    steps: [
      'Files: export a workout from the Suunto app as a FIT or GPX file and add it under Activity files.',
      'Apple Health: apps that copy workouts between fitness apps and Apple Health (Health Sync is one) can move Suunto workouts into Apple Health, and the Apple Health Shortcuts then bring them into Voyageur.',
      'If you use Strava, Suunto can send workouts there; Strava’s data export ZIP can be imported under Activity files.',
    ],
  },
  other: {
    name: 'Other fitness apps', icon: '🔗', sub: 'Wahoo, Zwift, Amazfit, WHOOP and more',
    intro: 'Many apps do not offer personal API access. Almost all of them can do at least one of these:',
    steps: [
      'Write workouts to Apple Health. Switch it on in the app’s settings; the Apple Health Shortcuts then bring the data into Voyageur every day.',
      'Export workouts as FIT, GPX or TCX files and add them under Activity files.',
      'Send data through Health Auto Export if the app writes to Apple Health.',
    ],
  },
};

export function guideCard({ h, nav, guide }) {
  const link = (c, label) => h('a', { class: 'btn', href: `/profile?tab=connections&c=${c}`, onclick: nav }, label);
  return h('div', { class: 'card stack' }, h('h2', {}, guide.name),
    h('p', { class: 'small' }, guide.intro),
    h('ol', { class: 'steps small' }, guide.steps.map((t) => h('li', {}, t))),
    h('div', { class: 'row' }, link('shortcuts', 'Apple Health Shortcuts'), link('files', 'Activity files'), link('apple', 'Apple Health history')));
}
