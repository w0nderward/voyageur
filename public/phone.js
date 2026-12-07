import { skeleton } from './skeleton.js';
// Evening reminders, the calendar feed and the home screen widget, set up from Profile.
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));

// A Scriptable widget. The address and key are filled in on this device.
export const widgetScript = (origin, token) => `// Voyageur widget for the Scriptable app
const now = new Date();
const day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
const req = new Request('${origin}/api/widget?today=' + day);
req.headers = { Authorization: 'Bearer ${token}' };
const d = await req.loadJSON();
const w = new ListWidget();
w.backgroundColor = new Color('#14423a');
const line = (text, size, bold) => { const t = w.addText(text); t.textColor = Color.white(); t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size); };
line('Voyageur', 12, true);
w.addSpacer(6);
if (d.stepGoal) {
  line('🔥 ' + d.stepStreak + ' days', 22, true);
  line((d.steps == null ? 'No steps yet' : d.steps.toLocaleString() + ' steps') + ' / ' + d.stepGoal.toLocaleString(), 12);
}
if (d.weeklyGoal) line(d.weekWorkouts + ' of ' + d.weeklyGoal + ' workouts this week', 12);
Script.setWidget(w);
w.presentSmall();
Script.complete();
`;

export function phoneCard(c) {
  const { h } = c;
  const box = h('div', { class: 'card stack' }, h('h2', {}, 'On your phone'), skeleton(h, 'lines'));
  const load = async () => {
    let s;
    try { s = await c.api('/api/phone'); } catch (e) { return c.showError(box, e); }
    const msg = h('div', { role: 'status' });
    const out = h('div', { class: 'stack' });
    const act = (fn) => async () => { try { await fn(); } catch (e) { c.showError(msg, e); } };
    const hour = h('select', { 'aria-label': 'Reminder time' }, Array.from({ length: 16 }, (_, i) => i + 7).map((n) => h('option', { value: n, selected: n === (s.reminder?.hour ?? 19) }, new Date(2026, 0, 1, n).toLocaleTimeString(undefined, { hour: 'numeric' }))));
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const turnOn = act(async () => {
      if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked. Allow them in your phone’s settings.');
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(s.publicKey) });
      await c.api('/api/phone/subscribe', { method: 'POST', body: sub.toJSON() });
      await c.api('/api/settings', { method: 'PUT', body: { reminder: { hour: Number(hour.value), zone: Intl.DateTimeFormat().resolvedOptions().timeZone } } });
      load();
    });
    const turnOff = act(async () => {
      const sub = await (await navigator.serviceWorker?.ready)?.pushManager?.getSubscription();
      if (sub) { await c.api('/api/phone/subscribe', { method: 'DELETE', body: { endpoint: sub.endpoint } }); await sub.unsubscribe(); }
      await c.api('/api/settings', { method: 'PUT', body: { reminder: null } });
      load();
    });
    const copy = (text) => h('div', { class: 'stack' }, h('div', { class: 'secret' }, text), h('div', { class: 'row' }, h('button', { onclick: act(async () => { await navigator.clipboard.writeText(text); c.fill(msg, h('div', { class: 'notice' }, 'Copied.')); }) }, 'Copy')));
    const make = (kind) => act(async () => {
      if (s.feeds[kind] && !confirm('Make a new one? The old one stops working.')) return;
      const { token } = await c.api(`/api/phone/feeds/${kind}`, { method: 'POST', body: {} });
      if (kind === 'calendar') {
        const url = `${location.origin}/feed/${token}.ics`;
        c.fill(out, h('p', { class: 'small' }, h('a', { href: url.replace(/^https?:/, 'webcal:') }, 'Subscribe on this device'), ', or copy the address. It is shown once.'), copy(url));
      } else c.fill(out, h('p', { class: 'small' }, '1. Install Scriptable from the App Store. 2. Tap + and paste this script. 3. Add a Scriptable widget to your home screen and choose the script. It contains a private key, so don’t share it.'), copy(widgetScript(location.origin, token)));
      s.feeds[kind] = Date.now();
    });
    const remove = (kind) => act(async () => { await c.api(`/api/phone/feeds/${kind}`, { method: 'DELETE' }); load(); });
    c.fill(box, h('h2', {}, 'On your phone'),
      h('h3', {}, 'Streak reminder', s.reminder ? h('span', { class: 'badge ok' }, 'On') : null),
      supported ? [h('p', { class: 'small muted' }, 'An evening notification when a goal is still open. On iPhone, add Voyageur to your home screen first and turn this on there.'),
        h('div', { class: 'row' }, hour, h('button', { class: 'primary', onclick: turnOn }, s.reminder ? 'Save on this device' : 'Turn on'),
          s.reminder ? h('button', { onclick: turnOff }, 'Turn off') : null,
          s.reminder ? h('button', { class: 'quiet', onclick: act(async () => { const r = await c.api('/api/phone/test', { method: 'POST', body: {} }); c.fill(msg, h('div', { class: 'notice' }, r.sent ? 'Test sent.' : 'No device accepted it.')); }) }, 'Send a test') : null)]
        : h('p', { class: 'small muted' }, 'This browser can’t receive notifications. On iPhone, add Voyageur to your home screen and open it from there.'),
      [['calendar', 'Calendar feed', 'Races, each day of your training plans and days off, kept up to date in your phone’s calendar.'], ['widget', 'Home screen widget', 'Your streaks on the home screen, using the free Scriptable app.']].map(([kind, title, text]) => [
        h('h3', {}, title, s.feeds[kind] ? h('span', { class: 'badge ok' }, 'Set up') : null), h('p', { class: 'small muted' }, text),
        h('div', { class: 'row' }, h('button', { onclick: make(kind) }, s.feeds[kind] ? 'Make a new one' : 'Create'), s.feeds[kind] ? h('button', { class: 'quiet', onclick: remove(kind) }, 'Turn off') : null)]),
      out, msg);
  };
  load();
  return box;
}
