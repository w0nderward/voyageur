// Connections: one row per source with its status and one action, and each source's setup guide inside its
// row. Data health, imports and API tokens sit below. All user data goes in with textContent, never innerHTML.
import { count } from './format.js';
import { skeleton } from './skeleton.js';
import { shortcutGuide } from './shortcut-guide.js';
import { readActivityFiles, readAppleRoutes } from './tracks.js';
import { providerPanel, guidePanel, GUIDES, fold } from './providers.js';
import { coverageOf, coverageText } from './providers.js';
import { phoneCard } from './phone.js';

// ---------- pure helpers (tested in test/connections.test.js) ----------

// "just now", "12 min ago", "2 h ago", "3 days ago".
export function ago(t, now = Date.now() / 1000) {
  const s = Math.max(0, now - t);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${count(Math.floor(s / 86400), 'day')} ago`;
}

const synced = (t, now) => (t ? `Synced ${ago(t, now)}` : 'Waiting for the first sync');
const attention = { tone: 'warn', status: 'Needs attention', action: 'fix' };

export function garminState(g = {}, now) {
  if (!g.connected) return { tone: 'off', status: 'Not connected', action: 'connect' };
  if (g.running) return { tone: 'ok', status: 'Syncing now…', action: 'resync', busy: true };
  if (g.status === 'auth_error' || g.status === 'error') return attention;
  return { tone: 'ok', status: synced(g.last_sync_at, now), action: 'resync' };
}

export function providerState(x, isAdmin, now) {
  if (x.enabled === false) return { tone: 'off', status: 'Switched off by the admin', action: null };
  if (!x.connected) {
    if (x.configured) return { tone: 'off', status: 'Not connected', action: 'connect' };
    if (!x.shared) return { tone: 'off', status: 'Add your own app to connect', action: 'connect' };
    return isAdmin ? { tone: 'off', status: 'Add the app to enable', action: 'connect' } : { tone: 'off', status: 'Not set up by the admin', action: null };
  }
  if (x.running) return { tone: 'ok', status: 'Syncing now…', action: 'resync', busy: true };
  if (x.status === 'auth_error' || x.status === 'error') return attention;
  return { tone: 'ok', status: synced(x.last_sync_at, now), action: 'resync' };
}

// Apple Health has nothing to re-sync from here: the phone sends it. The device is the token it used last, when
// that token was used at the time the data came in.
export function appleState(src, health, tokens = [], now = Date.now() / 1000) {
  const sent = (src.log || []).find((l) => l.source === 'apple');
  const seen = health?.sources?.find((s) => s.source === 'apple');
  const last = Math.max(sent?.at || 0, seen?.last_received || 0) || null;
  const has = !!(src.activityRecords?.apple || src.dailyRecords?.apple);
  if (!has && !last) return { tone: 'off', status: 'Not set up', action: 'setup' };
  if (!last) return { tone: 'ok', status: 'Has data', action: null };
  const device = tokens.filter((t) => t.scope !== 'read' && t.last_used_at && Math.abs(t.last_used_at - last) < 900)
    .sort((a, b) => b.last_used_at - a.last_used_at)[0];
  return { tone: now - last >= 3 * 86400 ? 'warn' : 'ok', status: `Last data ${ago(last, now)}${device?.label ? `, from ${device.label}` : ''}`, action: null };
}

const ICON_OF = { strava: 'route', google_health: 'pulse', oura: 'ring', polar: 'watch', whoop: 'pulse', withings: 'heart' };
// One row per source, in the order they show.
export function sourceRows(src, { health = null, tokens = [], isAdmin = false, now = Date.now() / 1000 } = {}) {
  return [
    { key: 'garmin', name: 'Garmin Connect', icon: 'watch', ...garminState(src.garmin, now) },
    { key: 'apple', name: 'Apple Health', icon: 'heart', ...appleState(src, health, tokens, now) },
    ...(src.providers || []).filter((x) => x.enabled !== false || isAdmin || x.connected).map((x) => ({ key: x.key, name: x.label, icon: ICON_OF[x.key] || 'link', ...providerState(x, isAdmin, now) })),
    { key: 'watches', name: 'Other watches', icon: 'watch', tone: 'off', status: 'COROS, Suunto and more', action: null },
  ];
}

// The one line under Data health.
export function healthLine(health, duplicates = 0) {
  const dups = duplicates ? ` ${count(duplicates, 'possible duplicate')}.` : '';
  if (!health) return `Could not check right now.${dups}`;
  const warns = health.issues.filter((i) => i.level === 'warn').length;
  const first = !health.sources.length ? 'Nothing has come in yet.' : warns ? `${count(warns, 'thing')} to look at.` : 'All sources arriving.';
  return `${first}${dups}`;
}

// Old addresses and guide names that open a row: ?c=<key>.
const ALIAS = { shortcuts: ['apple', true], hae: ['apple', true], coros: ['watches', 'coros'], suunto: ['watches', 'suunto'], other: ['watches', 'other'] };
export function rowOf(c, keys = []) {
  if (!c) return null;
  if (ALIAS[c]) return { key: ALIAS[c][0], guide: ALIAS[c][1] };
  return keys.includes(c) ? { key: c, guide: false } : null;
}

// /profile?tab=connections&c=strava&oauth=ok becomes /connections?c=strava&oauth=ok.
export function fromProfile(search) {
  const from = new URLSearchParams(search);
  const to = new URLSearchParams();
  for (const k of ['c', 'oauth']) if (from.get(k)) to.set(k, from.get(k));
  const q = to.toString();
  return q ? `/connections?${q}` : '/connections';
}

// ---------- icons ----------
const PATHS = {
  watch: 'M8 7h8v10H8zM9 7l1-4h4l1 4M9 17l1 4h4l1-4',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  route: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4M18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4M6 15V9a3 3 0 0 1 3-3h7M18 9v6a3 3 0 0 1-3 3H8',
  ring: 'M12 20a7 7 0 1 0 0-14 7 7 0 0 0 0 14M10 4h4',
  pulse: 'M3 12h4l3-8 4 16 3-8h4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  key: 'M15 10a4 4 0 1 0-3.5 4L5 20.5V22h3v-2h2v-2l3.2-3.2',
  phone: 'M8 3h8v18H8zM11 18h2',
  check: 'M5 12l5 5 9-10',
  alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  down: 'M6 9l6 6 6-6',
};
const NS = 'http://www.w3.org/2000/svg';
function svg(name) {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('class', 'ico');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', PATHS[name] || PATHS.link);
  el.append(p);
  return el;
}

const LOG_NAMES = { garmin: 'Garmin', apple: 'Apple', strava: 'Strava', google_health: 'Google Health', oura: 'Oura', polar: 'Polar', whoop: 'WHOOP', withings: 'Withings' };
const SOURCE_NAMES = { garmin: 'Garmin', apple: 'Apple Health', strava: 'Strava', google_health: 'Google Health', oura: 'Oura', polar: 'Polar', whoop: 'WHOOP', withings: 'Withings', manual: 'By hand', file: 'File' };
const when = (t) => (t ? new Date(t * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Never');

export async function viewConnections(c) {
  const { h, api, fill, showError, nav, toast, fmtWhen, fmtDate } = c;
  const isAdmin = c.me().user.isAdmin;
  const open = new Set();
  const rows = new Map();
  let first = true;
  let src = null;
  let imports = [];

  const sourcesCard = h('div', { class: 'card conn-list' }, skeleton(h, 'lines'));
  const healthCard = h('section', { class: 'card conn-health pastel-2', 'aria-label': 'Data health' }, skeleton(h, 'lines'));
  const importsCard = h('div', { class: 'card conn-list' });
  const advancedCard = h('div', { class: 'card conn-list' });
  const section = (id, title, card) => h('section', { class: 'conn-section', 'aria-labelledby': id }, h('h2', { id }, title), card);
  c.shell(h('div', { class: 'conn-page' }, h('a', { class: 'back', href: '/more', onclick: nav }, '‹ More'), h('h1', {}, 'Connections'),
    h('div', { class: 'stack page-stack narrow' },
      h('p', { class: 'muted small' }, 'Where your data comes from. A workout two sources both record is kept once.'),
      section('conn-sources', 'Sources', sourcesCard),
      healthCard,
      section('conn-imports', 'Imports', importsCard),
      section('conn-advanced', 'Advanced', advancedCard))));

  const copy = async (text, note) => { try { await navigator.clipboard.writeText(text); toast(note); } catch { toast('Copy failed. Select it by hand.'); } };
  const openRow = (key, opts) => rows.get(key)?.openRow(opts);
  const link = (key, label) => h('a', { class: 'btn small', href: `/connections?c=${key}`, onclick: (e) => { e.preventDefault(); openRow(key); } }, label);
  const fail = (e, err) => { if (e?.target) e.target.disabled = false; if (!err.cancelled) toast(err.message, { error: true }); };

  // One row: an icon, the name and status (tap to open), and one action. The details are built on first open.
  function row({ key, name, status, tone = 'off', icon, action, label, primary = false, busy = false, onAction, build }) {
    const panel = h('div', { class: 'conn-panel stack', id: `conn-${key}-panel`, hidden: true });
    const toggle = h('button', { type: 'button', class: 'conn-toggle', 'aria-expanded': 'false', 'aria-controls': panel.id, onclick: () => setOpen(panel.hidden) },
      h('span', { class: 'conn-name' }, name),
      h('span', { class: `conn-status ${tone}` }, tone === 'off' ? null : h('span', { class: 'conn-dot', 'aria-hidden': 'true' }), status));
    const side = action
      ? h('button', { type: 'button', class: `small conn-act${primary ? ' primary' : ''}`, 'aria-label': `${label} ${name}`, disabled: busy, onclick: onAction }, label)
      : h('span', { class: 'conn-chev', 'aria-hidden': 'true', onclick: () => setOpen(panel.hidden) }, svg('down'));
    const el = h('div', { class: 'conn-item' }, h('div', { class: 'conn-head' }, h('span', { class: `conn-ico ${key}` }, svg(icon)), toggle, side), panel);
    let built = false;
    function setOpen(on, opts) {
      if (on && (!built || opts)) { fill(panel, build(opts || {})); built = true; }
      panel.hidden = !on;
      toggle.setAttribute('aria-expanded', String(on));
      el.classList.toggle('open', on);
      if (on) open.add(key); else open.delete(key);
    }
    el.openRow = (opts) => { setOpen(true, opts); el.scrollIntoView?.({ block: 'nearest' }); };
    el.toggleRow = () => setOpen(panel.hidden);
    if (open.has(key)) setOpen(true);
    rows.set(key, el);
    return el;
  }

  // ---- Sources ----
  const resync = (url) => async (e) => {
    e.target.disabled = true;
    try { await api(url, { method: 'POST', body: {} }); toast('Syncing…'); setTimeout(load, 800); } catch (err) { fail(e, err); }
  };
  const connectProvider = (key) => async (e, msg) => {
    e.target.disabled = true;
    try { const { url } = await api(`/api/providers/${key}/connect`, { method: 'POST', body: {} }); location.href = url; } catch (err) { if (msg) { showError(msg, err); e.target.disabled = false; } else fail(e, err); }
  };

  function garminPanel({ guide }) {
    const g = src.garmin;
    const msg = h('div', { role: 'status' });
    const keyInput = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Paste your Garmin personal API key', 'aria-label': 'Garmin API key' });
    const save = h('button', { class: 'primary', onclick: async () => {
      save.disabled = true;
      msg.replaceChildren(h('p', { class: 'muted small' }, 'Checking the key with Garmin…'));
      try {
        const r = await api('/api/garmin', { method: 'PUT', body: { apiKey: keyInput.value } });
        keyInput.value = '';
        msg.replaceChildren(h('div', { class: 'notice' }, r.message));
        setTimeout(load, 1500);
      } catch (e) { showError(msg, e); }
      save.disabled = false;
    } }, g.connected ? 'Replace key' : 'Connect');
    const setup = [
      h('ol', { class: 'steps small' },
        h('li', {}, 'Sign in to Garmin Connect on the web and open your account settings.'),
        h('li', {}, 'Create a personal API key (read-only access to your own data).'),
        h('li', {}, 'Paste it below. It is checked with Garmin, then stored encrypted on this server.')),
      keyInput, h('div', { class: 'row' }, save)];
    if (!g.connected) return [...setup, msg];
    const fold1 = fold(h, 'Setup guide', [h('p', { class: 'small muted' }, 'To use a new key, make one in Garmin Connect and paste it here. It replaces the old one.'), ...setup], { open: guide });
    const full = async (e) => {
      e.target.disabled = true;
      try { await api('/api/garmin/sync', { method: 'POST', body: { full: true } }); toast('Re-syncing everything…'); setTimeout(load, 800); } catch (err) { showError(msg, err); e.target.disabled = false; }
    };
    const purge = h('input', { type: 'checkbox', id: 'purge-garmin' });
    return [
      h('p', { class: 'small muted' }, `${coverageText(coverageOf(src, 'garmin')) ? `Brought in so far: ${coverageText(coverageOf(src, 'garmin'))}` : `${count(src.activityRecords.garmin || 0, 'activity', 'activities')} and ${count(src.dailyRecords.garmin?.n || 0, 'daily value')}.`} Syncs by itself every few hours.`),
      g.status === 'auth_error' ? h('div', { class: 'notice err small' }, 'Garmin rejected the key. Make a new one and paste it under Setup guide.') : null,
      g.last_error ? h('div', { class: 'notice err small' }, g.last_error) : null,
      h('div', { class: 'row conn-actions' }, h('button', { class: 'small', disabled: g.running, onclick: full }, 'Full re-sync'), fold1.button),
      fold1.box,
      h('details', { class: 'conn-danger' }, h('summary', {}, 'Disconnect Garmin'),
        h('div', { class: 'stack' },
          h('label', { class: 'radio small', for: 'purge-garmin' }, purge, 'Also delete the data that came from Garmin'),
          h('div', { class: 'row' }, h('button', { class: 'danger', onclick: async () => {
            if (!confirm(purge.checked ? 'Disconnect Garmin and delete its data? Apple Health data stays.' : 'Disconnect Garmin? Your synced data stays.')) return;
            try { await api(`/api/garmin${purge.checked ? '?purge=1' : ''}`, { method: 'DELETE' }); load(); } catch (e) { showError(msg, e); }
          } }, 'Disconnect')))),
      msg];
  }

  function applePanel({ guide }) {
    const has = src.activityRecords.apple || src.dailyRecords.apple;
    const msg = h('div', { role: 'status' });
    const shortcut = h('div', { class: 'stack' }, skeleton(h, 'lines'));
    renderShortcut(shortcut);
    const setup = fold(h, 'Setup guide', [shortcut, haeGuide()], { open: guide || !has });
    const latest = src.dailyRecords.apple?.latest;
    return [
      h('p', { class: 'small muted' }, has
        ? `${count(src.activityRecords.apple || 0, 'workout')} and ${count(src.dailyRecords.apple?.n || 0, 'daily value')}${latest ? `, latest ${fmtDate(latest)}` : ''}. Your iPhone sends new data by itself. To send it now, run the Shortcut in the Shortcuts app.`
        : 'Your iPhone sends Health data here with a Shortcut, or with the Health Auto Export app. The setup guide has the steps.'),
      h('div', { class: 'row conn-actions' }, setup.button), setup.box,
      h('p', { class: 'small muted' }, 'For the data you already have, use ', link('history', 'Apple Health history'), ' under Imports.'),
      has ? h('details', { class: 'conn-danger' }, h('summary', {}, 'Remove Apple Health data'),
        h('div', { class: 'row' }, h('button', { class: 'danger', onclick: async () => {
          if (!confirm('Delete all data that came from Apple Health? Garmin data stays.')) return;
          try { await api('/api/apple', { method: 'DELETE' }); load(); } catch (e) { showError(msg, e); }
        } }, 'Delete Apple Health data'))) : null,
      msg];
  }

  function haeGuide() {
    const haeUrl = `${location.origin}/api/ingest/apple`;
    return h('div', { class: 'stack' }, h('h3', {}, 'Health Auto Export'),
      h('p', { class: 'small' }, 'Instead of a Shortcut, the Health Auto Export app can send your Health data here by itself in the background. Its automations need the app’s Premium plan.'),
      h('ol', { class: 'small steps' },
        h('li', {}, 'In the app, open Automations and add a new one of type REST API.'),
        h('li', {}, 'Set the URL to ', h('code', {}, haeUrl), ' and add the header ', h('code', {}, 'Authorization'), ' with the value ', h('code', {}, 'Bearer'), ' followed by a space and a token from the Shortcut steps above.'),
        h('li', {}, 'Choose JSON. For Health Metrics pick steps, resting heart rate, sleep, weight, HRV, blood pressure and the food items, with the period set to the previous 7 days and the data grouped by day.'),
        h('li', {}, 'Add a second automation for Workouts, with the same URL and header. Turn on Include Route Data to get each workout\'s map, and set the period to the previous 7 days.')),
      h('p', { class: 'muted tiny' }, 'Both the Shortcut and this app can run together. Anything sent twice is kept once.'));
  }

  // Tokens that send data: made and revoked here and in the Shortcut steps.
  async function writeTokens(box, buttonLabel = 'Create token') {
    const msg = h('div', { role: 'status' });
    const label = h('input', { type: 'text', placeholder: 'Name, e.g. “Jane’s iPhone”', maxlength: 60, 'aria-label': 'Name for the token' });
    let items = [];
    try { items = (await api('/api/tokens')).items.filter((t) => t.scope !== 'read'); } catch (e) { showError(msg, e); }
    fill(box, h('div', { class: 'row' }, label, h('button', { onclick: async () => {
      try {
        const r = await api('/api/tokens', { method: 'POST', body: { label: label.value } });
        let copied = false;
        try { await navigator.clipboard.writeText(r.token); copied = true; } catch { /* shown below to copy by hand */ }
        await writeTokens(box, buttonLabel);
        box.append(h('div', { class: 'notice stack' }, h('strong', {}, copied ? 'Token copied. It will not be shown again.' : 'Copy this token now. It will not be shown again.'), h('div', { class: 'secret' }, r.token)));
      } catch (e) { showError(msg, e); }
    } }, buttonLabel)), msg,
    items.length ? h('table', { class: 'list' }, h('tbody', {}, items.map((t) => h('tr', {},
      h('td', {}, h('div', {}, t.label), h('div', { class: 'muted small' }, `${t.prefix}… · last used ${fmtWhen(t.last_used_at)}`)),
      h('td', { class: 'r' }, h('button', { class: 'danger', onclick: async () => {
        if (!confirm(`Revoke “${t.label}”? Shortcuts using it will stop working.`)) return;
        try { await api(`/api/tokens/${t.id}`, { method: 'DELETE' }); writeTokens(box, buttonLabel); } catch (e) { showError(msg, e); }
      } }, 'Revoke')))))) : null);
  }

  async function renderShortcut(card) {
    const msg = h('div');
    let link = null; let bpLink = null; let nutritionLink = null;
    try { ({ url: link, bpUrl: bpLink, nutritionUrl: nutritionLink } = await api('/api/shortcut-link')); } catch { /* the page still works without it */ }
    const copyHere = async (text, note) => {
      try { await navigator.clipboard.writeText(text); c.flash(msg, note); } catch { showError(msg, new Error('Copying was blocked. Select the text and copy it by hand.')); }
    };
    const linkInput = h('input', { type: 'url', placeholder: 'https://www.icloud.com/shortcuts/…', value: link || '', 'aria-label': 'Shared Shortcut link' });
    const tokens = h('div', { class: 'stack' });
    fill(card, h('h3', {}, 'Apple Health Shortcut'),
      link ? h('div', { class: 'stack' },
        h('p', { class: 'small' }, 'Install the ready-made Shortcut, then type your server address and token into it once. After that it runs by itself, with no questions.'),
        h('ol', { class: 'small steps' },
          h('li', {}, 'Tap ', h('strong', {}, 'Add the Shortcut'), ', then ', h('strong', {}, 'Add Shortcut'), ' in the Shortcuts app.'),
          h('li', {}, 'Tap ', h('strong', {}, 'Copy server address'), ' here. In Shortcuts, open the new Shortcut for editing (tap ⋯ on it) and scroll to the last action, ', h('strong', {}, 'Get contents of URL'), '. Tap ', h('strong', {}, 'Ask Each Time'), ' in the URL box, clear it, and paste the address.'),
          h('li', {}, 'Come back and tap ', h('strong', {}, 'Create token and copy'), ' below. In the same action, tap ', h('strong', {}, 'Ask Each Time'), ' after ', h('code', {}, 'Bearer'), ', clear it, and paste the token. Keep the space after ', h('code', {}, 'Bearer'), '.'),
          h('li', {}, 'In the steps section, set the ', h('strong', {}, 'Source'), ' filter to your Apple Watch or iPhone (not both), or remove it.'),
          h('li', {}, 'Tap ▶ to run it once and tap ', h('strong', {}, 'Always Allow'), ' each time it asks about Health or the server, so it never asks again. A checkmark means it worked, and the token below shows “last used just now”.'),
          h('li', {}, 'In Shortcuts, open Automation → Time of Day → run the Shortcut, and turn off Ask Before Running.')),
        h('p', { class: 'muted tiny' }, 'Your copy of the Shortcut now holds your token, so do not share it.'),
        h('div', { class: 'row' },
          h('button', { type: 'button', onclick: () => copyHere(`${location.origin}/api/ingest/apple`, 'Server address copied.') }, 'Copy server address'),
          h('a', { class: 'btn primary', href: link, rel: 'noopener' }, 'Add the Shortcut')),
        bpLink || nutritionLink ? h('div', { class: 'stack' },
          bpLink ? h('div', {}, h('p', { class: 'small muted' }, 'Blood pressure readings from Health use a second Shortcut. Set it up the same way.'),
            h('div', { class: 'row' }, h('a', { class: 'btn primary', href: bpLink, rel: 'noopener' }, 'Add the blood pressure Shortcut'))) : null,
          nutritionLink ? h('div', {}, h('p', { class: 'small muted' }, 'Calories and macros from Health use a third Shortcut, set up the same way.'),
            h('div', { class: 'row' }, h('a', { class: 'btn primary', href: nutritionLink, rel: 'noopener' }, 'Add the nutrition Shortcut'))) : null) : null)
        : h('p', { class: 'small' }, 'A Shortcut on your iPhone can send your Health data here every morning. Make a token below, then follow the steps. An admin can also add a ready-made Shortcut link so this is one tap.'),
      shortcutGuide(c, { open: !link }),
      h('p', { class: 'small' }, 'Endpoint: ', h('code', {}, `${location.origin}/api/ingest/apple`)),
      isAdmin ? h('details', {}, h('summary', { class: 'small muted' }, 'Use a different Shortcut link (admin)'),
        h('div', { class: 'stack', style: 'margin-top:.5rem' }, h('p', { class: 'small muted' }, 'Voyageur ships with a ready-made Shortcut. To use your own copy instead, share it from the Shortcuts app (Share → Copy iCloud Link) and paste the link here. Leave it empty to go back to the built-in one.'),
          h('div', { class: 'row' }, linkInput, h('button', { type: 'button', onclick: async () => {
            try { await api('/api/admin/shortcut-link', { method: 'PUT', body: { url: linkInput.value } }); await renderShortcut(card); } catch (e) { showError(msg, e); }
          } }, 'Save')))) : null,
      tokens, msg);
    await writeTokens(tokens, link ? 'Create token and copy' : 'Create token');
  }

  function watchesPanel({ guide }) {
    return [h('p', { class: 'small muted' }, 'These watches cannot sign in to Voyageur directly. Each guide shows a way that works.'),
      Object.entries(GUIDES).map(([k, g]) => h('details', { class: 'conn-guide', open: guide === k || undefined },
        h('summary', {}, g.name, h('span', { class: 'muted small' }, ` · ${g.sub}`)), guidePanel({ h, guide: g, link })))];
  }

  function drawSources(health, tokens) {
    fill(sourcesCard, sourceRows(src, { health, tokens, isAdmin }).map((r) => {
      const found = (src.providers || []).find((x) => x.key === r.key);
      const info = found && { ...found, coverage: coverageOf(src, r.key) };
      const syncUrl = r.key === 'garmin' ? '/api/garmin/sync' : `/api/providers/${r.key}/sync`;
      const act = {
        resync: ['Re-sync', resync(syncUrl)],
        fix: ['Fix', () => openRow(r.key, { guide: r.key === 'garmin' && src.garmin.status === 'auth_error' })],
        connect: ['Connect', info?.configured ? connectProvider(r.key) : () => openRow(r.key, { guide: true })],
        setup: ['Set up', () => openRow(r.key, { guide: true })],
      }[r.action];
      const build = r.key === 'garmin' ? garminPanel : r.key === 'apple' ? applePanel : r.key === 'watches' ? watchesPanel
        : ({ guide }) => providerPanel({ h, api, showError, toast, fmtWhen, isAdmin, info, reload: load, copy, connect: connectProvider(r.key), guideOpen: guide });
      return row({ ...r, label: act?.[0], onAction: act?.[1], primary: r.action === 'fix', build });
    }));
  }

  // ---- Data health ----
  function drawHealth(health, duplicates) {
    const bad = !health || health.issues.some((i) => i.level === 'warn') || duplicates > 0;
    const details = h('div', { class: 'stack conn-panel', id: 'conn-health-panel', hidden: true });
    let built = false;
    const review = h('button', { type: 'button', class: 'small conn-act', 'aria-expanded': 'false', 'aria-controls': details.id, 'aria-label': 'Review data health', onclick: () => {
      if (!built) {
        const healthBox = h('div', { class: 'stack' }, skeleton(h, 'lines'));
        const dupBox = h('div', { class: 'stack' });
        fill(details, healthBox, dupBox, syncLog());
        drawDataHealth(healthBox);
        drawDuplicates(dupBox);
        built = true;
      }
      details.hidden = !details.hidden;
      review.setAttribute('aria-expanded', String(!details.hidden));
      if (details.hidden) open.delete('health'); else open.add('health');
    } }, 'Review');
    fill(healthCard, h('div', { class: 'conn-head' }, h('span', { class: `conn-ico ${bad ? 'warn' : 'ok'}` }, svg(bad ? 'alert' : 'check')),
      h('div', { class: 'conn-text' }, h('h2', {}, 'Data health'), h('p', { class: 'small muted' }, healthLine(health, duplicates))), review), details);
    if (open.has('health')) { open.delete('health'); review.click(); }
  }

  function syncLog() {
    return h('div', { class: 'stack' }, h('h3', {}, 'Recent syncs'),
      src.merged ? h('p', { class: 'small muted' }, `${count(src.merged, 'session')} recorded by more than one source ${src.merged === 1 ? 'is' : 'are'} counted once.`) : null,
      src.log.length ? h('table', { class: 'list' }, h('tbody', {}, src.log.map((l) => h('tr', {},
        h('td', {}, h('span', { class: `badge ${l.source}` }, LOG_NAMES[l.source] || l.source)),
        h('td', { class: 'small' }, h('div', {}, l.summary || ''), h('div', { class: 'muted' }, fmtWhen(l.at))),
        h('td', { class: 'r' }, h('span', { class: `badge ${l.ok ? 'ok' : 'err'}` }, l.ok ? 'OK' : 'Error')))))) : h('p', { class: 'muted small' }, 'No syncs yet.'));
  }

  // What each source has sent lately and anything that looks off.
  async function drawDataHealth(box) {
    let r;
    try { r = await api('/api/data-health'); } catch (e) { return showError(box, e); }
    fill(box, h('h3', {}, 'Last 14 days'),
      r.sources.length ? h('ul', { class: 'plain source-health' }, r.sources.map((x) => h('li', {},
        h('strong', {}, x.name),
        h('span', { class: 'muted small' }, `${count(x.recent_activities, 'workout')} and ${count(x.days_with_data, 'day')} of readings in the last 14 days`),
        h('span', { class: 'muted small' }, `Last received ${when(x.last_received)}`)))) : h('p', { class: 'muted' }, 'Nothing has come in yet.'),
      r.issues.length ? h('ul', { class: 'plain health-issues' }, r.issues.map((i) => h('li', { class: i.level }, h('span', { 'aria-hidden': 'true' }, i.level === 'warn' ? '⚠️' : 'ℹ️'), h('span', {}, i.text)))) : h('p', { class: 'muted small' }, 'Everything that should be arriving is arriving.'));
  }

  // Workouts that look like one session recorded twice. Nothing is merged until the person says so.
  async function drawDuplicates(box) {
    let r;
    try { r = await api('/api/duplicates'); } catch { return box.replaceChildren(); }
    if (!r.items.length) return box.replaceChildren();
    const msg = h('div', { role: 'status' });
    const brief = (x) => `${fmtDate(x.local_date)}${x.local_time ? ` at ${x.local_time}` : ''} · ${x.name || c.sports[x.sport] || x.sport}${x.distance_m ? ` · ${c.fmtDist(x.distance_m, 1)}` : ''}${x.duration_s ? ` · ${Math.round(x.duration_s / 60)} min` : ''}`;
    const item = ({ a, b }) => h('li', { class: 'dup' },
      h('div', { class: 'dup-pair' }, [a, b].map((x) => h('div', {}, h('a', { href: `/activities/${x.id}`, onclick: nav }, brief(x)), h('div', { class: 'muted tiny' }, String(x.sources || '').split(',').filter(Boolean).map((s) => SOURCE_NAMES[s] || s).join(' + '))))),
      h('div', { class: 'dup-actions' },
        h('a', { class: 'btn small', href: `/compare?a=${a.id}&b=${b.id}`, onclick: nav }, 'Compare'),
        h('button', { class: 'small primary', onclick: async () => {
          try { await api('/api/activities/bulk', { method: 'POST', body: { action: 'merge', ids: [a.id, b.id] } }); toast('Put together'); drawDuplicates(box); } catch (e) { showError(msg, e); }
        } }, 'Put together'),
        h('button', { class: 'small', onclick: async () => {
          try { await api('/api/duplicates/dismiss', { method: 'POST', body: { a: a.id, b: b.id } }); drawDuplicates(box); } catch (e) { showError(msg, e); }
        } }, 'Not the same')));
    const SHOWN = 3;
    const list = h('ul', { class: 'plain dup-list' }, r.items.slice(0, SHOWN).map(item));
    const more = r.items.length > SHOWN ? h('button', { class: 'small', onclick: () => { list.replaceChildren(...r.items.map(item)); more.remove(); } }, `Show ${r.items.length === r.total ? 'all ' : ''}${r.items.length}`) : null;
    fill(box, h('h3', {}, `Possible duplicates (${r.total ?? r.items.length})`),
      h('p', { class: 'small muted' }, 'Each pair looks like one session recorded twice. Put it together to keep one.'),
      list, more, msg);
  }

  // ---- Imports ----
  // "3 recordings and 120 daily readings", leaving out a part with none.
  const what = (n, days) => [n || !days ? count(n, 'recording') : null, days ? count(days, 'daily reading') : null].filter(Boolean).join(' and ');
  // The imports of one kind, newest first, each with Undo.
  function recentImports(kind) {
    const mine = imports.filter((x) => x.kind === kind);
    if (!mine.length) return null;
    const msg = h('div', { role: 'status' });
    return h('div', { class: 'stack' }, h('h3', {}, 'Recent imports'), h('ul', { class: 'plain source-health' }, mine.map((x) => h('li', {},
      h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'small' }, when(x.at)), h('div', { class: 'muted small' }, `${what(x.n, x.days)} added`)),
        h('button', { class: 'danger small', onclick: async () => {
          if (!confirm(`Take back the ${what(x.n, x.days)} this import added? Workouts that other sources also recorded stay. Daily readings go back to what they were before the import, and any that came in after it stay.`)) return;
          try { const r = await api(`/api/imports/${x.id}/undo`, { method: 'POST' }); toast(`Took back ${what(r.removed, r.daily || 0)}`); load(); } catch (e) { showError(msg, e); }
        } }, 'Undo'))))), msg);
  }

  function historyPanel() {
    const box = h('div', { class: 'stack' });
    renderApple(box);
    return [box, recentImports('apple')];
  }

  function renderApple(card) {
    const fileInput = h('input', { type: 'file', accept: '.zip,.xml,application/zip,text/xml', 'aria-label': 'Apple Health export' });
    const since = h('input', { type: 'date', 'aria-label': 'Only import from this date' });
    const bar = h('div');
    const progress = h('div', { class: 'progress', hidden: true }, bar);
    const msg = h('div');
    const start = h('button', { class: 'primary', onclick: () => importApple().finally(() => { c.importing(false); }) }, 'Import');

    async function importApple() {
      const file = fileInput.files[0];
      if (!file) { msg.replaceChildren(h('div', { class: 'notice err' }, 'Choose your export.zip first.')); return; }
      start.disabled = true;
      c.importing(true);
      progress.hidden = false;
      msg.replaceChildren(h('p', { class: 'muted small' }, 'Reading the export on this device. Nothing leaves your phone until it is summarised. Keep this screen open.'));
      const worker = new Worker(new URL('./apple-worker.js', import.meta.url), { type: 'module' });
      const result = await new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => {
          if (data.type === 'progress') bar.style.width = `${(data.p * 90).toFixed(1)}%`;
          else if (data.type === 'done') resolve(data.result);
          else if (data.type === 'error') reject(new Error(data.message));
        };
        worker.onerror = (e) => reject(new Error(e.message || 'The import failed in the browser.'));
        worker.postMessage({ file, since: since.value || '' });
      }).catch((e) => { showError(msg, e); return null; }).finally(() => worker.terminate());
      if (!result) { start.disabled = false; return; }

      msg.replaceChildren(h('p', { class: 'muted small' }, `Found ${count(result.workouts.length, 'workout')} and ${count(result.daily.length, 'day')}. Uploading…`));
      try {
        const totals = { created: 0, merged: 0, updated: 0, daily: 0 };
        const batch = crypto.randomUUID();
        const W = 1000;
        const D = 4000;
        const batches = Math.max(Math.ceil(result.workouts.length / W), Math.ceil(result.daily.length / D), 1);
        for (let i = 0; i < batches; i++) {
          const last = i === batches - 1;
          const r = await api('/api/apple/import', { method: 'POST', headers: { 'X-Import-Batch': batch }, body: {
            workouts: result.workouts.slice(i * W, (i + 1) * W).map(({ route, ...w }) => w),
            daily: result.daily.slice(i * D, (i + 1) * D),
            ...(i === 0 && result.bp?.length ? { bp: result.bp.slice(-2000) } : {}),
            final: last,
            summary: last ? `Export file: ${result.workouts.length} workouts, ${result.daily.length} days` : undefined,
          } });
          for (const k of Object.keys(totals)) totals[k] += r.counts[k];
          bar.style.width = `${90 + ((i + 1) / batches) * 10}%`;
        }
        let routes;
        try { routes = await uploadRoutes(file, result.workouts.filter((w) => w.route)); } catch (e) { throw new Error(`Your workouts were imported, but adding routes stopped: ${e.message}`); }
        msg.replaceChildren(h('div', { class: 'notice' },
          `Done. ${totals.created} new workouts, ${totals.merged} matched ones already here (kept once), ${totals.updated} unchanged or updated, ${totals.daily} daily values, ${routes} routes.`));
        fileInput.value = '';
      } catch (e) { showError(msg, e); }
      start.disabled = false;
    }

    async function uploadRoutes(file, workouts) {
      if (!workouts.length || !/\.zip$/i.test(file.name)) return 0;
      let n = 0;
      for await (const r of readAppleRoutes(file, workouts)) {
        const send = () => api('/api/apple/route', { method: 'POST', body: r });
        try {
          let res;
          try { res = await send(); } catch (e) {
            if (!/Too many requests/.test(e.message)) throw e;
            await new Promise((ok) => setTimeout(ok, 61_000));
            res = await send();
          }
          if (res.attached) n += 1;
        } catch (e) { if (!/could not be accepted/.test(e.message)) throw e; }
        msg.replaceChildren(h('p', { class: 'muted small' }, `Adding routes: ${n} of ${workouts.length}. Keep this screen open.`));
      }
      return n;
    }

    const has = src.activityRecords.apple || src.dailyRecords.apple;
    fill(card,
      h('p', { class: 'small' }, 'Bring in your past Apple Health data, once. Import the export file from the Health app. It is read on your phone; only summaries and workout routes are uploaded.'),
      h('p', { class: 'small muted' }, 'To keep adding new Health data every day, use the ', link('apple', 'Apple Health'), ' setup guide under Sources.'),
      h('ol', { class: 'steps small' },
        h('li', {}, 'Open the Health app, tap your picture (top right).'),
        h('li', {}, 'Tap “Export All Health Data”, then “Save to Files”.'),
        h('li', {}, 'Come back here and choose the export.zip.')),
      fileInput,
      h('label', { class: 'field small' }, h('span', {}, 'Only import from (optional, faster on large exports)'), since),
      h('div', { class: 'row' }, start), progress, msg,
      has ? h('p', { class: 'muted small' },
        `${count(src.activityRecords.apple || 0, 'workout')} and ${count(src.dailyRecords.apple?.n || 0, 'daily value')} from Apple Health (latest ${src.dailyRecords.apple?.latest || '—'}).`) : null);
  }

  function filesPanel() {
    const input = h('input', { type: 'file', multiple: true, accept: '.gpx,.tcx,.fit,.gz,.zip', 'aria-label': 'Activity files' });
    const msg = h('div', { role: 'status' });
    const button = h('button', { class: 'primary', onclick: async () => {
      if (!input.files.length) return fill(msg, h('div', { class: 'notice err' }, 'Choose one or more files first.'));
      button.disabled = true;
      c.importing(true);
      const n = { created: 0, merged: 0, updated: 0 };
      const failed = [];
      const batch = crypto.randomUUID();
      try {
        for await (const r of readActivityFiles([...input.files])) {
          if (r.error) { failed.push(`${r.name}: ${r.error}`); continue; }
          try {
            let res;
            try { res = await api('/api/files/import', { method: 'POST', headers: { 'X-Import-Batch': batch }, body: r.activity }); } catch (e) {
              if (!/Too many requests/.test(e.message)) throw e;
              await new Promise((ok) => setTimeout(ok, 61_000));
              res = await api('/api/files/import', { method: 'POST', headers: { 'X-Import-Batch': batch }, body: r.activity });
            }
            n[res.action] += 1;
          } catch (e) { failed.push(`${r.name}: ${e.message}`); }
          fill(msg, h('p', { class: 'muted small' }, `Imported ${n.created + n.merged + n.updated} so far. Keep this screen open.`));
        }
        fill(msg, h('div', { class: 'notice' }, `${n.created} new, ${n.merged} matched an existing activity, ${n.updated} updated.`),
          failed.length ? h('details', {}, h('summary', { class: 'small' }, `${failed.length} could not be read`), h('ul', { class: 'small' }, failed.slice(0, 50).map((f) => h('li', {}, f)))) : null);
      } finally { c.importing(false); button.disabled = false; }
    } }, 'Import files');
    return [
      h('p', { class: 'small' }, 'Add GPX, TCX or FIT files, or a Strava export ZIP. You get routes, splits and exact best efforts. A workout you already have is matched, not duplicated.'),
      input, h('div', { class: 'row' }, button), msg,
      recentImports('files'),
      src.activityRecords.file ? h('details', { class: 'conn-danger' }, h('summary', {}, `Remove imported files (${src.activityRecords.file})`),
        h('div', { class: 'row' }, h('button', { class: 'danger', onclick: async () => {
          if (!confirm('Delete everything that came from imported files, including routes? Synced data stays.')) return;
          try { await api('/api/files', { method: 'DELETE' }); load(); } catch (e) { showError(msg, e); }
        } }, 'Delete imported files'))) : null];
  }

  function drawImports() {
    const toggle = (key) => () => rows.get(key)?.toggleRow();
    fill(importsCard,
      row({ key: 'history', name: 'Apple Health history', status: 'Your past data, once', icon: 'heart', action: 'open', label: 'Import', onAction: toggle('history'), build: historyPanel }),
      row({ key: 'files', name: 'Activity files', status: 'GPX, TCX, FIT or Strava ZIP', icon: 'file', action: 'open', label: 'Add files', onAction: toggle('files'), build: filesPanel }));
  }

  // ---- Advanced ----
  // Keys that only read: for other apps and scripts that want your workouts and daily readings.
  async function renderApiKeys(card) {
    const msg = h('div', { role: 'status' });
    const label = h('input', { type: 'text', placeholder: 'What will use it, e.g. “Home dashboard”', maxlength: 60, 'aria-label': 'Name for the key' });
    let keys = [];
    try { keys = (await api('/api/tokens')).items.filter((t) => t.scope === 'read'); } catch (e) { return showError(card, e); }
    fill(card, h('h3', {}, 'Read-only API keys'),
      h('p', { class: 'small' }, 'Let another app or script read your workouts and daily readings. A read key can never send or change anything.'),
      h('div', { class: 'row' }, label, h('button', { onclick: async () => {
        try {
          const r = await api('/api/tokens', { method: 'POST', body: { label: label.value || 'Read key', scope: 'read' } });
          let copied = false;
          try { await navigator.clipboard.writeText(r.token); copied = true; } catch { /* shown below */ }
          await renderApiKeys(card);
          card.append(h('div', { class: 'notice stack' }, h('strong', {}, copied ? 'Key copied. It will not be shown again.' : 'Copy this key now. It will not be shown again.'), h('div', { class: 'secret' }, r.token)));
        } catch (e) { if (!e.cancelled) showError(msg, e); }
      } }, 'Create read key')), msg,
      keys.length ? h('table', { class: 'list' }, h('tbody', {}, keys.map((t) => h('tr', {},
        h('td', {}, h('div', {}, t.label), h('div', { class: 'muted small' }, `${t.prefix}… · last used ${fmtWhen(t.last_used_at)}`)),
        h('td', { class: 'r' }, h('button', { class: 'danger', onclick: async () => {
          if (!confirm(`Revoke “${t.label}”? Anything using it will stop working.`)) return;
          try { await api(`/api/tokens/${t.id}`, { method: 'DELETE' }); renderApiKeys(card); } catch (e) { showError(msg, e); }
        } }, 'Revoke')))))) : null,
      h('details', {}, h('summary', { class: 'small muted' }, 'How to use a key'),
        h('p', { class: 'small' }, 'Send it as a Bearer token. Add from and to (YYYY-MM-DD) to limit the dates.'),
        h('pre', { class: 'small code-block' }, `curl -H "Authorization: Bearer YOUR_KEY" \\\n  "${location.origin}/api/v1/activities?limit=10"\n\ncurl -H "Authorization: Bearer YOUR_KEY" \\\n  "${location.origin}/api/v1/daily?from=2026-12-01"`)));
  }

  function tokensPanel() {
    const send = h('div', { class: 'stack' }, skeleton(h, 'lines'));
    const read = h('div', { class: 'stack' }, skeleton(h, 'lines'));
    writeTokens(send);
    renderApiKeys(read);
    return [h('div', { class: 'stack' }, h('h3', {}, 'Tokens that send data'),
      h('p', { class: 'small' }, 'The Apple Health Shortcut and Health Auto Export use one of these to send your Health data here. A token can only add data to your own account.'), send), read];
  }

  function drawAdvanced() {
    fill(advancedCard,
      row({ key: 'tokens', name: 'API tokens', status: 'For Shortcuts and other apps', icon: 'key', build: tokensPanel }),
      row({ key: 'phone', name: 'On your phone', status: 'Reminders, calendar feed and widget', icon: 'phone', build: () => phoneCard(c) }));
  }

  async function load() {
    let health; let dups; let tokens;
    try {
      [src, health, dups, tokens, imports] = await Promise.all([
        api('/api/sources'),
        api('/api/data-health').catch(() => null),
        api('/api/duplicates').catch(() => null),
        api('/api/tokens').then((r) => r.items).catch(() => []),
        api('/api/imports').then((r) => r.items).catch(() => []),
      ]);
    } catch (e) { return showError(sourcesCard, e); }
    drawSources(health, tokens);
    drawHealth(health, dups ? dups.total ?? dups.items.length : 0);
    // A running import keeps its own progress on screen, so its card is left alone.
    if (!c.importing()) drawImports();
    if (first) drawAdvanced();
    if (first) {
      first = false;
      const want = rowOf(new URLSearchParams(location.search).get('c'), [...rows.keys()]);
      if (want) openRow(want.key, { guide: want.guide });
    }
  }
  await load();
}
