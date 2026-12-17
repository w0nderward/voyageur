// Strava, Google Health, Oura, Polar and WHOOP: one row each in Connections.
// Google Health: an admin adds one app for the whole server. Strava, Oura and Polar: each person adds their own
// app's client ID and secret (kept for them alone), then signs in to their own account.
export const SERVICE_ICONS = { strava: '🏃', google_health: '💚', oura: '💍', polar: '❄️', whoop: '🟢', withings: '⚖️' };

// What a source has brought in, from the numbers /api/sources gives: how many workouts and daily values, and how far back.
// Dates stay as YYYY-MM-DD. Empty when nothing has arrived.
export function coverageText(c) {
  if (!c || (!c.activities && !c.daily)) return '';
  const days = [c.activityFrom, c.dailyFrom].filter(Boolean).sort();
  const last = [c.activityTo, c.dailyTo].filter(Boolean).sort();
  const n = (k, one, many) => (k ? `${k.toLocaleString('en-US')} ${k === 1 ? one : many}` : null);
  const what = [n(c.activities, 'workout', 'workouts'), n(c.daily, 'daily value', 'daily values')].filter(Boolean).join(' and ');
  return `${what}${days.length ? `, from ${days[0]} to ${last[last.length - 1]}` : ''}.`;
}

// The coverage numbers of one source out of what /api/sources returned.
export function coverageOf(src, key) {
  const d = src.dailyRecords?.[key];
  const a = src.activitySpan?.[key];
  return { activities: src.activityRecords?.[key] || 0, activityFrom: a?.earliest || null, activityTo: a?.latest || null, daily: d?.n || 0, dailyFrom: d?.earliest || null, dailyTo: d?.latest || null };
}

// A button that shows or hides a box below it, for a setup guide inside a source's row.
export function fold(h, label, kids, { open = false } = {}) {
  const box = h('div', { class: 'stack conn-fold', hidden: !open }, kids);
  const button = h('button', { type: 'button', class: 'small conn-fold-btn', 'aria-expanded': String(open), onclick: () => {
    box.hidden = !box.hidden;
    button.setAttribute('aria-expanded', String(!box.hidden));
  } }, label);
  return { button, box };
}

// Everything for one service inside its row on Connections: the latest sync, a full re-sync, signing in again,
// its setup guide (the app's client ID and secret) and disconnecting.
export function providerPanel({ h, api, showError, toast, fmtWhen, isAdmin, info, reload, copy, connect, guideOpen = false }) {
  const msg = h('div', { role: 'status' });
  const outcome = new URLSearchParams(location.search).get('oauth');
  const mine = new URLSearchParams(location.search).get('c') === info.key;
  const idInput = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'Client ID', 'aria-label': `${info.label} client ID` });
  const secretInput = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Client secret', 'aria-label': `${info.label} client secret` });
  const appUrl = info.shared ? `/api/admin/oauth/${info.key}` : `/api/providers/${info.key}/app`;
  const saveApp = h('button', { class: 'primary', onclick: async () => {
    try { await api(appUrl, { method: 'PUT', body: { clientId: idInput.value, clientSecret: secretInput.value } }); reload(); } catch (e) { showError(msg, e); }
  } }, 'Save');
  const adminForm = () => h('div', { class: 'stack' },
    h('p', { class: 'small' }, info.help),
    h('p', { class: 'small' }, 'Redirect address: ', h('code', {}, info.redirectUri), ' ',
      h('button', { class: 'small', type: 'button', onclick: () => copy(info.redirectUri, 'Redirect address copied.') }, 'Copy')),
    info.webhookUrl && info.webhookAuto ? h('p', { class: 'small muted' }, `New data arrives within a minute: once you connect, Voyageur registers its webhook with ${info.label} itself (needs this server to have an https address). Address: `, h('code', {}, info.webhookUrl)) : null,
    info.webhookUrl && !info.webhookAuto ? h('p', { class: 'small' }, 'Webhook address (optional, makes new data arrive within a minute): ', h('code', {}, info.webhookUrl), ' ',
      h('button', { class: 'small', type: 'button', onclick: () => copy(info.webhookUrl, 'Webhook address copied.') }, 'Copy')) : null,
    h('p', { class: 'small' }, h('a', { href: info.setupUrl, target: '_blank', rel: 'noopener' }, `Open the ${info.label} developer page`)),
    idInput, secretInput,
    h('div', { class: 'row' }, saveApp),
    h('p', { class: 'muted tiny' }, info.shared ? 'The secret is stored encrypted on this server. Never paste it anywhere else.' : 'Only you can use this. It is stored encrypted on this server and nobody else, including the admin, can see or change it. Never paste it anywhere else.'));
  const appSettings = () => (info.configured && (isAdmin || !info.shared) ? h('div', { class: 'stack' },
    h('strong', { class: 'small' }, info.shared ? `${info.label} app settings (admin)` : `Your ${info.label} app`),
    info.shared ? null : h('p', { class: 'small' }, 'Client ID: ', h('code', {}, info.clientId || '')),
    adminForm(),
    h('div', { class: 'row' }, h('button', { class: 'danger', onclick: async () => {
      if (!confirm(info.shared ? `Remove the ${info.label} app from this server? Everyone will have to connect again.` : `Remove your ${info.label} app? This also disconnects ${info.label}. Data already synced stays.`)) return;
      try { await api(appUrl, { method: 'PUT', body: { clientId: '', clientSecret: '' } }); reload(); } catch (err) { showError(msg, err); }
    } }, 'Remove the app'))) : null);
  const signIn = (label, primary) => h('button', { class: primary ? 'primary' : '', onclick: (e) => connect(e, msg) }, label);
  const purge = h('input', { type: 'checkbox', id: `purge-${info.key}` });
  const full = async (e) => {
    e.target.disabled = true;
    try { await api(`/api/providers/${info.key}/sync`, { method: 'POST', body: { full: true } }); toast('Re-syncing everything…'); setTimeout(reload, 1200); } catch (err) { showError(msg, err); e.target.disabled = false; }
  };
  const body = [];
  if (isAdmin) {
    const sw = h('input', { type: 'checkbox', id: `on-${info.key}`, checked: info.enabled !== false });
    sw.onchange = async () => {
      try { await api(`/api/admin/providers/${info.key}/enabled`, { method: 'PUT', body: { enabled: sw.checked } }); reload(); } catch (e) { sw.checked = !sw.checked; showError(msg, e); }
    };
    body.push(h('label', { class: 'radio small', for: `on-${info.key}` }, sw, `Switched on for everyone (admin). Off: nobody can connect ${info.label} and it stops syncing; sign-ins and data stay.`));
  }
  if (info.enabled === false) body.push(h('div', { class: 'notice small' }, `${info.label} is switched off on this server.`));
  if (mine && outcome === 'ok') body.push(h('div', { class: 'notice' }, `${info.label} is connected. The first sync can take a minute.`));
  if (mine && outcome === 'failed') body.push(h('div', { class: 'notice err' }, `Could not connect ${info.label}. Check the client ID, secret and redirect address, then try again.`));
  if (mine && outcome === 'denied') body.push(h('div', { class: 'notice err' }, `${info.label} was not allowed access.`));
  const guideText = h('p', { class: 'small' }, `Voyageur signs in to your ${info.label} account and only reads your workouts and daily data. It cannot change anything.`);
  if (info.connected) {
    body.push(h('p', { class: 'small muted' }, info.running ? 'Syncing now…' : `Last synced ${fmtWhen(info.last_sync_at)}. Syncs by itself every few hours${info.webhookUrl ? ' and when the service says there is new data' : ''}.`));
    const cover = coverageText(info.coverage);
    if (cover) body.push(h('p', { class: 'small muted' }, `Brought in so far: ${cover}`));
    if (info.last_error) body.push(h('div', { class: 'notice err small' }, info.last_error));
    const guide = fold(h, 'Setup guide', [guideText, appSettings()], { open: guideOpen });
    body.push(h('div', { class: 'row conn-actions' },
      info.status === 'auth_error' ? signIn('Sign in again', true) : null,
      h('button', { class: 'small', disabled: info.running, onclick: full }, 'Full re-sync'),
      guide.button), guide.box);
    body.push(h('details', { class: 'conn-danger' }, h('summary', {}, `Disconnect ${info.label}`),
      h('div', { class: 'stack' },
        h('label', { class: 'radio small', for: `purge-${info.key}` }, purge, `Also delete the data that came from ${info.label}`),
        h('div', { class: 'row' }, h('button', { class: 'danger', onclick: async () => {
          if (!confirm(purge.checked ? `Disconnect ${info.label} and delete its data?` : `Disconnect ${info.label}? Your synced data stays.`)) return;
          try { await api(`/api/providers/${info.key}${purge.checked ? '?purge=1' : ''}`, { method: 'DELETE' }); reload(); } catch (err) { showError(msg, err); }
        } }, 'Disconnect')))));
  } else if (info.configured) {
    const settings = appSettings();
    const guide = settings ? fold(h, 'Setup guide', [settings], { open: guideOpen }) : null;
    body.push(guideText, h('div', { class: 'row conn-actions' }, signIn(`Connect ${info.label}`, true), guide?.button), guide?.box);
  } else if (isAdmin || !info.shared) {
    body.push(adminForm());
  } else {
    body.push(h('p', { class: 'small' }, `${info.label} is not set up on this server yet. Ask the admin to add it in Connections.`));
  }
  body.push(msg);
  return body;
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
    name: 'Other fitness apps', icon: '🔗', sub: 'Wahoo, Zwift, Amazfit and more',
    intro: 'Many apps do not offer personal API access. Almost all of them can do at least one of these:',
    steps: [
      'Write workouts to Apple Health. Switch it on in the app’s settings; the Apple Health Shortcuts then bring the data into Voyageur every day.',
      'Export workouts as FIT, GPX or TCX files and add them under Activity files.',
      'Send data through Health Auto Export if the app writes to Apple Health.',
    ],
  },
};

// How to bring in a watch that cannot be connected directly. `link(key, label)` opens another row on Connections.
export function guidePanel({ h, guide, link }) {
  return h('div', { class: 'stack' },
    h('p', { class: 'small' }, guide.intro),
    h('ol', { class: 'steps small' }, guide.steps.map((t) => h('li', {}, t))),
    h('div', { class: 'row' }, link('apple', 'Apple Health Shortcut'), link('files', 'Activity files'), link('history', 'Apple Health history')));
}
