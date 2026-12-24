import { qrSvg } from './qr.js';
import { canScan, scanFriendCode } from './scan.js';
import { loginBackdrop } from './photos.js';
// Friends: the feed, the Add friends page, the username card on Profile, invitation pages and the admin Email tab.
// Everything shared with app.js is passed in. The only state here is the feed's filter and layout.

import { friendTabs, glyph } from './social.js';
import { friendCards, activityDetail } from './feed.js';
import { count } from './format.js';
import { skeleton } from './skeleton.js';

const PENDING = 'vy-pending';
const ZONE_LABELS = [['small', 'Small (about 300 to 450 m)'], ['medium', 'Medium (about 600 to 900 m)'], ['large', 'Large (about 1.2 to 1.8 km)']];
const SHARE_LABELS = [['week', 'Sessions this week'], ['streak', 'Current day streak'], ['sessions', 'Number of sessions this year'], ['distance', 'Distance'], ['time', 'Training time'], ['recent', 'Workouts in their feed (sport and date)'], ['name', 'Workout names'], ['map', 'Route maps (start and end areas hidden)'], ['photos', 'Workout photos'], ['game', 'Your Journey level and weekly XP (friends league)'], ['splits', 'Splits and elevation on a workout (off until you turn it on)']];
const store = {
  get() { try { return JSON.parse(sessionStorage.getItem(PENDING)); } catch { return null; } },
  set(v) { try { sessionStorage.setItem(PENDING, JSON.stringify(v)); } catch { /* private mode */ } },
  clear() { try { sessionStorage.removeItem(PENDING); } catch { /* private mode */ } },
};
let memory = null; // fallback when sessionStorage is not available

// Remember an invitation or personal address across sign-in (including the trip to Authentik).
export function capturePending() {
  const personal = location.pathname.match(/^\/friend\/([a-z0-9-]{3,30})$/);
  let found = null;
  if (location.pathname === '/invite' && location.hash.length > 1) found = { token: location.hash.slice(1) };
  else if (personal) found = { handle: personal[1] };
  if (!found) return;
  memory = found;
  store.set(found);
  if (found.token) history.replaceState({}, '', '/invite');
}
export const pendingInvite = () => store.get() || memory;
function forget() { memory = null; store.clear(); }

async function publicPost(path, body) {
  const res = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// The page behind an invitation link or a personal address, signed in or not.
export async function viewInvite({ h, api, showError, $app, signedIn, signIn }) {
  const pending = pendingInvite();
  const msg = h('div', { role: 'alert' });
  const card = h('div', { class: 'login-card' });
  $app.replaceChildren(h('main', { class: 'login-page' }, loginBackdrop(h), card));
  const show = (title, ...kids) => card.replaceChildren(h('img', { src: '/icon.svg', alt: '' }), h('h1', {}, title), ...kids.filter(Boolean));
  const leave = (label = 'Not now') => h('button', { type: 'button', onclick: () => { forget(); location.assign('/'); } }, label);
  const done = (text) => { forget(); show(text, h('a', { class: 'btn primary', href: '/friends' }, 'See your friends')); };

  if (!pending) return show('No invitation', h('p', { class: 'muted' }, 'Open the invitation link again.'), h('a', { class: 'btn primary', href: '/' }, 'Continue'));

  if (pending.handle) {
    if (!signedIn) return show('Add a friend', h('p', { class: 'muted' }, `Sign in to send a friend request to “${pending.handle}”.`), h('button', { class: 'primary', onclick: signIn }, 'Sign in'), leave());
    return show('Add a friend', h('p', {}, `Send a friend request to “${pending.handle}”? They choose whether to accept.`), msg,
      h('button', { class: 'primary', onclick: async () => {
        try { await api('/api/friends/requests', { method: 'POST', body: { handle: pending.handle } }); done('Request sent'); } catch (e) { showError(msg, e); }
      } }, 'Send request'), leave());
  }

  show('Invitation', skeleton(h, 'lines'));
  let inv;
  try { inv = await publicPost('/api/invites/preview', { token: pending.token }); } catch (e) {
    forget();
    return show('Invitation', h('div', { class: 'notice err' }, e.message), h('a', { class: 'btn primary', href: '/' }, 'Continue'));
  }
  if (signedIn) {
    return show(`${inv.from} invited you`, h('p', {}, 'Friends can see each other’s training totals, streaks and workouts, including names, photos and route maps with the ends hidden. You choose what you share on your Profile. Heart rate, sleep, weight and steps are never shared.'), msg,
      h('button', { class: 'primary', onclick: async () => {
        try { await api('/api/invites/accept', { method: 'POST', body: { token: pending.token } }); done('You are now friends'); } catch (e) { showError(msg, e); }
      } }, 'Accept'), leave());
  }

  const field = (id, label, attrs) => {
    const input = h('input', { id, required: true, ...attrs });
    return { input, el: h('label', { class: 'field', for: id }, h('span', {}, label), input) };
  };
  let form = null;
  if (inv.canSignUp) {
    const name = field('inv-name', 'Your name', { type: 'text', maxlength: 80, autocomplete: 'name' });
    const email = field('inv-email', 'Email', { type: 'email', autocomplete: 'username', autocapitalize: 'none', value: inv.email || '', readonly: !!inv.email });
    const username = field('inv-user', 'Username (friends find you by this; you can change it later)', { type: 'text', maxlength: 30, minlength: 3, autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', pattern: '[A-Za-z0-9\\-]{3,30}', placeholder: 'your-name' });
    name.input.addEventListener('blur', () => { if (!username.input.value) username.input.value = name.input.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30); });
    const pw = field('inv-pw', 'Choose a password (12 or more characters)', { type: 'password', autocomplete: 'new-password', minlength: 12 });
    const code = field('inv-code', 'Code from the email we just sent', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 8, required: false });
    code.el.hidden = true;
    const submit = h('button', { class: 'primary', type: 'submit' }, 'Create account');
    form = h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      try {
        const r = await publicPost('/api/invites/signup', { token: pending.token, name: name.input.value, username: username.input.value, email: email.input.value, password: pw.input.value, code: code.input.value || undefined });
        if (r?.needsCode) {
          code.el.hidden = false;
          code.input.required = true;
          code.input.value = '';
          code.input.focus();
          msg.replaceChildren(h('div', { class: 'notice' }, `We emailed a code to ${r.email}. Enter it to finish.`));
          submit.disabled = false;
          return;
        }
        forget();
        location.assign('/friends');
      } catch (x) { showError(msg, x); submit.disabled = false; }
    } }, name.el, username.el, email.el, pw.el, code.el, msg, submit);
  }
  show(`${inv.from} invited you`,
    h('p', { class: 'muted' }, inv.canSignUp ? 'Create your account to become friends.' : 'Sign in to accept. If you don’t have an account here yet, ask the server admin for one first.'),
    form,
    h('button', { class: form ? '' : 'primary', onclick: signIn }, 'I already have an account'));
}

// The Friends home page: friends' workouts as cards, newest first, with an Add button for finding people.
let feedSport = ''; // the sport filter, kept while the app is open
let feedCompact = false; // a short list instead of cards
export async function viewFriendActivity(c, id) {
  const body = c.h('div', { class: 'stack page-stack narrow prog friend-workout' }, skeleton(c.h, 'page'));
  c.shell(c.h('div', {}, c.h('a', { class: 'back', href: '/friends', onclick: c.nav }, '‹ Friends'), body));
  let a;
  try { a = await c.api(`/api/feed/${Number(id) || 0}`); } catch (e) { return c.showError(body, e); }
  c.fill(body, activityDetail(c, a));
}

export function viewFriends(c) {
  const { h, api, shell, nav } = c;
  const requests = h('div', { class: 'friend-requests' });
  const list = h('div', {});
  const sportSel = h('select', { class: 'small-select', 'aria-label': 'Sport', onchange: (e) => { feedSport = e.target.value; draw(); } },
    h('option', { value: '' }, 'All sports'), Object.entries(c.sports).map(([k, v]) => h('option', { value: k, selected: k === feedSport }, v)));
  const layout = h('button', { type: 'button', class: 'quiet small', onclick: () => { feedCompact = !feedCompact; draw(); } });
  const tools = h('div', { class: 'row feed-tools', hidden: true }, h('span', { class: 'spacer' }), sportSel, layout);
  // Where you stand in the first challenge you joined.
  const standing = h('div', {});
  api('/api/challenges').then((d) => {
    const x = d.items.find((i) => i.joined && i.board?.some((r) => r.me));
    if (!x) return;
    const amount = (v) => (x.metric === 'distance' ? c.fmtDist(v, 1) : x.metric === 'time' ? `${(v / 3600).toFixed(1)} h` : v.toLocaleString());
    const mine = x.board.findIndex((r) => r.me);
    const top = Math.max(...x.board.map((r) => r.value), 1);
    const shown = mine > 1 ? [x.board[0], x.board[mine]] : x.board.slice(0, 2);
    standing.replaceChildren(h('a', { class: 'card stack dk dk-plum standing', href: '/challenges', onclick: nav },
      h('div', { class: 'row' }, h('strong', { class: 'grow' }, x.title), h('span', { class: 'small muted' }, `You are #${mine + 1} of ${x.board.length} ›`)),
      shown.map((r) => { const fill = h('i', {}); fill.style.width = `${(r.value / top) * 100}%`; return h('div', {}, h('div', { class: 'row small' }, h('span', { class: 'grow' }, r.me ? 'You' : r.name), h('strong', { class: 'num' }, amount(r.value))), h('div', { class: 'standing-bar' }, fill)); })));
  }).catch(() => { /* the feed still shows */ });
  const draw = () => {
    layout.textContent = feedCompact ? 'Show cards' : 'Show a list';
    list.replaceChildren(friendCards(c, { sport: feedSport, compact: feedCompact }));
  };
  shell(h('div', {},
    h('div', { class: 'section-title page-title' }, h('h1', {}, 'Friends'),
      h('a', { class: 'btn add-btn', href: '/friends/people', onclick: nav, 'aria-label': 'Add friends or find people' }, glyph('addFriend'), 'Add')),
    friendTabs(c, '/friends'),
    h('div', { class: 'stack page-stack narrow prog friends-feed' }, requests, standing, tools, list)));
  draw();
  // Requests are answered on the Add friends page, so point there when some are waiting.
  api('/api/friends').then((d) => {
    tools.hidden = !d.friends.length && !feedSport;
    if (d.requests.length) requests.replaceChildren(h('a', { class: 'btn small', href: '/friends/people', onclick: nav }, `${count(d.requests.length, 'friend request')} waiting`));
  }).catch(() => { /* the feed still shows */ });
}

// Add friends: answer requests, find someone, invite people, share your friend link, see and remove your
// friends, choose what they see, and how each friend is doing this year.
export function viewFindPeople(c) {
  const { h, api, shell, fill, showError, nav } = c;
  const totals = h('div', { class: 'stack' });
  shell(h('div', {}, h('a', { class: 'back', href: '/friends', onclick: nav }, '‹ Friends'), h('h1', {}, 'Add friends'),
    h('div', { class: 'stack page-stack narrow' }, friendsCard(c), totals)));
  api('/api/friends').then((d) => {
    if (!d.friends.length) return;
    // A null value means the friend chose not to share it.
    const stat = (value, label, fmt = (x) => x) => (value === null ? null : h('div', {}, h('div', { class: 'value num' }, fmt(value)), h('div', { class: 'muted small' }, label)));
    fill(totals, h('h2', {}, 'How your friends are doing'),
      h('div', { class: 'grid cols-2' }, d.friends.map((f) => h('div', { class: 'card stack' },
        h('h3', {}, f.name),
        h('div', { class: 'friend-stats' },
          stat(f.thisWeek, 'this week'), stat(f.streak, 'day streak'), stat(f.totals.sessions, `sessions in ${f.year}`),
          stat(f.totals.distance_m, `distance in ${f.year}`, (m) => c.fmtDist(m, 0)), stat(f.totals.duration_s, `time in ${f.year}`, c.fmtDuration))))));
  }).catch((e) => showError(totals, e));
}

// Everything for managing friends, on the Add friends page.
export function friendsCard({ h, api, fill, showError, flash, nav }) {
  const card = h('div', { class: 'card stack', id: 'friends' }, skeleton(h, 'lines'));
  const msg = h('div', { role: 'status' });
  let stopScan = null; // the camera, while scanning
  let link = null; // shown once: the server keeps only a hash of it

  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); flash(msg, 'Copied.'); } catch { flash(msg, 'Select the link and copy it.'); }
  };
  const run = (fn, note) => async () => {
    try { await fn(); if (note) flash(msg, note); await load(); } catch (e) { showError(msg, e); }
  };

  async function load() {
    let d;
    try { d = await api('/api/friends'); } catch (e) { return showError(card, e); }
    const email = h('input', { type: 'email', id: 'inv-to', placeholder: 'friend@example.com', required: true, autocomplete: 'off', autocapitalize: 'none' });
    const scanArea = h('div', { class: 'stack scan-area' });
    const find = h('input', { type: 'text', id: 'find', placeholder: 'username or email', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: 120 });
    const handle = h('input', { type: 'text', id: 'handle', maxlength: 30, value: d.handle || '', placeholder: 'your-name', autocapitalize: 'none', spellcheck: 'false' });
    const row = (title, sub, ...buttons) => h('tr', {}, h('td', {}, h('div', {}, title), sub ? h('div', { class: 'muted small' }, sub) : null), h('td', { class: 'r' }, h('div', { class: 'row end' }, buttons)));
    const table = (rows) => h('table', { class: 'list' }, h('tbody', {}, rows));
    fill(card,
      msg,
      d.requests.length ? h('div', { class: 'stack' }, h('h3', {}, 'Friend requests'), table(d.requests.map((r) => row(r.name, [r.username ? `@${r.username}` : null, r.email].filter(Boolean).join(' · '),
        h('button', { class: 'primary', onclick: run(() => api(`/api/friends/requests/${r.id}`, { method: 'POST' }), 'You are now friends.') }, 'Accept'),
        h('button', { onclick: run(() => api(`/api/friends/requests/${r.id}`, { method: 'DELETE' })) }, 'Decline'))))) : null,

      h('div', { class: 'stack' }, h('h3', {}, 'Add a friend'),
        d.handle ? null : h('p', { class: 'notice' }, 'Choose a username in ', h('a', { href: '/profile?tab=account', onclick: nav }, 'Account'), ' so friends can find you.'),
        h('form', { class: 'row', onsubmit: async (e) => {
          e.preventDefault();
          const button = e.submitter; const term = find.value.trim();
          if (!term) return;
          if (button) button.disabled = true;
          // The answer is the same whether or not someone matches, so nobody can list who is on this server.
          await run(() => api('/api/friends/requests', { method: 'POST', body: { query: term } }), 'If that username or email belongs to someone here, a request is on its way. They choose whether to accept.')();
          if (button) button.disabled = false;
        } }, h('label', { class: 'grow', for: 'find' }, h('span', { class: 'sr-only' }, 'Username or email'), find), h('button', { class: 'primary', type: 'submit' }, 'Send request')),
        h('p', { class: 'muted small' }, 'Search by exact username or email address. Names are not searched, so nobody can browse the member list.'),
        scanArea,
        canScan()
          ? h('div', {}, h('button', { type: 'button', onclick: () => {
            stopScan?.();
            stopScan = scanFriendCode({ h, mount: scanArea, onError: (t) => flash(msg, t), onUsername: async (name) => {
              if (!confirm(`Send a friend request to @${name}?`)) return;
              await run(() => api('/api/friends/requests', { method: 'POST', body: { handle: name } }), `If @${name} is on this server, a request is on its way. They choose whether to accept.`)();
            } });
          } }, '📷 Scan a QR code'))
          : h('p', { class: 'muted small' }, 'To scan a friend’s code, open your phone’s camera app and point it at their QR code. It opens their address here.')),

      h('div', { class: 'stack' }, h('h3', {}, 'Invite a friend'),
        d.emailReady ? h('form', { class: 'row', onsubmit: async (e) => {
          e.preventDefault();
          const button = e.submitter;
          if (button) button.disabled = true;
          await run(() => api('/api/invites', { method: 'POST', body: { email: email.value } }), `Invitation sent to ${email.value}.`)();
          if (button) button.disabled = false;
        } }, h('label', { class: 'grow', for: 'inv-to' }, h('span', { class: 'sr-only' }, 'Friend’s email'), email), h('button', { class: 'primary', type: 'submit' }, 'Email invite'))
          : h('p', { class: 'muted small' }, 'Email invitations are off until an admin sets up email (Admin → Email).'),
        h('div', {}, h('button', { onclick: run(async () => { link = (await api('/api/invites', { method: 'POST', body: {} })).url; }) }, 'Create invite link')),
        link ? h('div', { class: 'stack' }, h('div', { class: 'secret' }, link),
          h('div', { class: 'row' }, h('button', { onclick: () => copy(link) }, 'Copy link'), h('span', { class: 'muted small' }, 'Shown only now. Works once.'))) : null,
        h('p', { class: 'muted small' }, `Invitations last ${d.inviteDays} days. ${d.canInviteNewPeople ? 'Someone without an account can create one from your invitation.' : 'Your invitations work for people who already have an account here.'}`)),

      d.invites.length ? h('div', { class: 'stack' }, h('h3', {}, 'Open invitations'), table(d.invites.map((i) => row(i.email || 'One-time link', `Expires ${new Date(i.expires_at * 1000).toLocaleDateString()}`,
        h('button', { class: 'danger', onclick: run(() => api(`/api/invites/${i.id}`, { method: 'DELETE' }), 'Invitation cancelled.') }, 'Cancel'))))) : null,

      h('div', { class: 'stack' }, h('h3', {}, 'Your friend link'),
        d.personalUrl ? [
          h('p', { class: 'muted small' }, 'Friends add you with this link or code. People who open it can only ask; you approve each one. Your username is ', h('strong', {}, `@${d.handle}`), '. ', h('a', { href: '/profile?tab=account', onclick: nav }, 'Change it in Account'), '.'),
          h('div', { class: 'row' }, h('div', { class: 'secret grow' }, d.personalUrl), h('button', { onclick: () => copy(d.personalUrl) }, 'Copy')),
          h('div', { class: 'stack qr-box' }, qrSvg(d.personalUrl, { label: `QR code for ${d.personalUrl}` }), h('p', { class: 'muted small' }, 'Show this to a friend. They scan it with their camera and send you a request.'))]
          : h('p', { class: 'notice' }, 'Choose a username to get your friend link and QR code. ', h('a', { href: '/profile?tab=account', onclick: nav }, 'Open Account'), '.')),

      h('div', { class: 'stack' }, h('h3', {}, `Your friends (${d.friends.length})`),
        d.friends.length ? table(d.friends.map((f) => row(f.name, f.username ? `@${f.username}` : null, h('button', { class: 'danger', onclick: async () => {
          if (confirm(`Remove ${f.name}? You will stop seeing each other’s training.`)) await run(() => api(`/api/friends/${f.id}`, { method: 'DELETE' }), 'Removed.')();
        } }, 'Remove')))) : h('p', { class: 'muted small' }, 'None yet.'),
      ),

      h('fieldset', { class: 'share' }, h('legend', {}, 'What your friends can see'),
        SHARE_LABELS.map(([key, label]) => h('label', { class: 'radio' }, h('input', { type: 'checkbox', checked: d.share[key], onchange: (e) => run(() => api('/api/settings', { method: 'PUT', body: { share: { [key]: e.target.checked } } }), 'Saved.')() }), label)),
        h('label', { class: 'stack' }, 'Hidden zone around where your routes start and finish',
          h('select', { onchange: (e) => run(() => api('/api/settings', { method: 'PUT', body: { zoneSize: e.target.value } }), 'Saved.')() },
            ZONE_LABELS.map(([v, label]) => h('option', { value: v, selected: d.zoneSize === v }, label)))),
        h('p', { class: 'muted small' }, 'Your choices apply to all friends and to workout pages you share. Distance and time also apply to the feed. Route maps leave out the hidden zone around where you started and finished, placed so it doesn’t point at your door. A larger zone hides more, but short routes may not show at all. Photos are shown as they are, so check what is in them. Heart rate, sleep, weight and your email are never shared, and steps only as a total in a steps challenge you joined.')));
  }
  load().then(() => { if (location.hash === '#friends') card.scrollIntoView(); });
  return card;
}

export async function adminEmail(body, msg, { h, api, fill, showError, flash, myEmail }) {
  const { smtp, inviteSignup, localLogin } = await api('/api/admin/email');
  const reload = () => adminEmail(body, msg, { h, api, fill, showError, flash, myEmail });
  const input = (id, label, attrs) => {
    const el = h('input', { id, ...attrs });
    return { el, field: h('label', { class: 'field', for: id }, h('span', {}, label), el) };
  };
  const host = input('smtp-host', 'Mail server', { type: 'text', value: smtp.host, placeholder: 'smtp.example.com', required: true, autocapitalize: 'none' });
  const port = input('smtp-port', 'Port', { type: 'number', value: smtp.port, min: 1, max: 65535, required: true });
  const security = h('select', { id: 'smtp-sec', onchange: (e) => { if (['587', '465', '25'].includes(port.el.value)) port.el.value = { starttls: 587, tls: 465, none: 25 }[e.target.value]; } },
    [['starttls', 'STARTTLS (usually port 587)'], ['tls', 'TLS (usually port 465)'], ['none', 'None (local relay, no password)']].map(([v, l]) => h('option', { value: v, selected: smtp.security === v }, l)));
  const user = input('smtp-user', 'Username (leave empty if none)', { type: 'text', value: smtp.username, autocomplete: 'off', autocapitalize: 'none' });
  const pass = input('smtp-pass', 'Password', { type: 'password', autocomplete: 'new-password', placeholder: smtp.hasPassword ? 'Saved. Leave empty to keep it.' : '' });
  const from = input('smtp-from', 'From address', { type: 'email', value: smtp.from, placeholder: 'voyageur@example.com', required: true });
  const fromName = input('smtp-name', 'From name', { type: 'text', value: smtp.fromName, maxlength: 60 });
  const to = input('smtp-test', 'Send a test to', { type: 'email', value: myEmail || '' });
  const attempt = (fn) => async (e) => {
    e.preventDefault();
    try { const note = await fn(); flash(msg, note); await reload(); } catch (x) { showError(msg, x); }
  };
  fill(body,
    h('div', { class: 'grid cols-2' },
      h('form', { class: 'card stack', onsubmit: attempt(async () => {
        await api('/api/admin/email', { method: 'PUT', body: { host: host.el.value, port: Number(port.el.value), security: security.value, username: user.el.value, password: pass.el.value, from: from.el.value, fromName: fromName.el.value } });
        return 'Email settings saved. Send a test to check them.';
      }) },
      h('h2', {}, 'Email (SMTP)', h('span', { class: `badge ${smtp.configured ? 'ok' : ''}` }, smtp.configured ? 'Set up' : 'Off')),
      host.field, h('label', { class: 'field', for: 'smtp-sec' }, h('span', {}, 'Encryption'), security), port.field, user.field, pass.field, from.field, fromName.field,
      h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Save'),
        smtp.configured ? h('button', { type: 'button', class: 'danger', onclick: async (e) => { if (confirm('Remove the email settings?')) await attempt(async () => { await api('/api/admin/email', { method: 'DELETE' }); return 'Email settings removed.'; })(e); } }, 'Remove') : null),
      h('p', { class: 'muted small' }, 'The password is stored encrypted and never shown again.')),
      h('div', { class: 'stack' },
        smtp.configured ? h('form', { class: 'card stack', onsubmit: attempt(async () => (await api('/api/admin/email/test', { method: 'POST', body: { to: to.el.value } })).message) },
          h('h2', {}, 'Test'), to.field, h('button', { type: 'submit' }, 'Send test email')) : null,
        h('div', { class: 'card stack' }, h('h2', {}, 'Invitations'),
          h('label', { class: 'radio' }, h('input', { type: 'checkbox', checked: inviteSignup, disabled: !localLogin, onchange: (e) => attempt(async () => { await api('/api/admin/invites', { method: 'PUT', body: { signup: e.target.checked } }); return 'Saved.'; })(e) }),
            'Let every member invite new people'),
          h('p', { class: 'muted small' }, localLogin
            ? 'Admins’ invitations can always create a new password account. Turn this on to let everyone’s invitations do that. When off, other members can only befriend people who already have an account.'
            : 'Password accounts are turned off (LOCAL_LOGIN=0), so invitations only work for people who can already sign in.')))));
}

// The username, on the Profile page. The friend link and QR code that use it are on Friends → Add.
export function usernameCard({ h, api, fill, showError, flash, nav }) {
  const card = h('div', { class: 'card stack', id: 'username' }, h('h2', {}, 'Username'), skeleton(h, 'lines'));
  const msg = h('div', { role: 'status' });
  async function load() {
    let d;
    try { d = await api('/api/friends'); } catch (e) { return showError(card, e); }
    const handle = h('input', { type: 'text', id: 'handle', maxlength: 30, minlength: 3, value: d.handle || '', placeholder: 'your-name', autocapitalize: 'none', spellcheck: 'false', autocomplete: 'off' });
    fill(card, h('h2', {}, 'Username'),
      h('p', { class: 'muted small' }, 'Friends find you by this. It must be unique on this server, and you can change it any time.'),
      d.handle ? null : h('p', { class: 'notice' }, 'Choose a username so friends can find you.'),
      h('form', { class: 'row', onsubmit: async (e) => {
        e.preventDefault();
        try { await api('/api/friends/handle', { method: 'PUT', body: { handle: handle.value } }); flash(msg, 'Saved.'); await load(); } catch (x) { showError(msg, x); }
      } }, h('label', { class: 'grow', for: 'handle' }, h('span', { class: 'sr-only' }, 'Username'), handle), h('button', { class: 'primary', type: 'submit' }, 'Save')),
      msg,
      d.personalUrl ? h('p', { class: 'muted small' }, 'Your friend link is ', h('code', {}, d.personalUrl), '. ', h('a', { href: '/friends/people', onclick: nav }, 'Open it with its QR code'), '.') : null);
  }
  load();
  return card;
}
