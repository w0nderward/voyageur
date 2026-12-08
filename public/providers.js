// Strava, Google Health and Oura: one card each in Profile → Connections.
// An admin adds the service's client ID and secret once; each person then signs in to their own account.
export const SERVICE_ICONS = { strava: '🏃', google_health: '💚', oura: '💍' };

export function providerCard({ h, api, fill, showError, flash, nav, toast, fmtWhen, isAdmin, info, reload, copy }) {
  const card = h('div', { class: 'card stack' });
  const msg = h('div', { role: 'status' });
  const outcome = new URLSearchParams(location.search).get('oauth');
  const idInput = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'Client ID', 'aria-label': `${info.label} client ID` });
  const secretInput = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Client secret', 'aria-label': `${info.label} client secret` });
  const saveApp = h('button', { class: 'primary', onclick: async () => {
    try { await api(`/api/admin/oauth/${info.key}`, { method: 'PUT', body: { clientId: idInput.value, clientSecret: secretInput.value } }); reload(); } catch (e) { showError(msg, e); }
  } }, 'Save');
  const adminForm = () => h('div', { class: 'stack' },
    h('p', { class: 'small' }, info.help),
    h('p', { class: 'small' }, 'Redirect address: ', h('code', {}, info.redirectUri), ' ',
      h('button', { class: 'small', type: 'button', onclick: () => copy(info.redirectUri, 'Redirect address copied.') }, 'Copy')),
    h('p', { class: 'small' }, h('a', { href: info.setupUrl, target: '_blank', rel: 'noopener' }, `Open the ${info.label} developer page`)),
    idInput, secretInput,
    h('div', { class: 'row' }, saveApp),
    h('p', { class: 'muted tiny' }, 'The secret is stored encrypted on this server. Never paste it anywhere else.'));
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
  } else if (isAdmin) {
    body.push(adminForm());
  } else {
    body.push(h('p', { class: 'small' }, `${info.label} is not set up on this server yet. Ask the admin to add it in Profile → Connections.`));
  }
  if (isAdmin && info.configured) {
    body.push(h('details', {}, h('summary', { class: 'small muted' }, `${info.label} app settings (admin)`), adminForm(),
      h('div', { class: 'row' }, h('button', { class: 'danger', onclick: async () => {
        if (!confirm(`Remove the ${info.label} app from this server? Everyone will have to connect again.`)) return;
        try { await api(`/api/admin/oauth/${info.key}`, { method: 'PUT', body: { clientId: '', clientSecret: '' } }); reload(); } catch (err) { showError(msg, err); }
      } }, 'Remove the app'))));
  }
  fill(card, h('h2', {}, info.label, status), ...body, msg);
  return card;
}
