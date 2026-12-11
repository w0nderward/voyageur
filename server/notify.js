// Opt-in emails: a warning when syncing stops, and weekly or monthly training recaps.
// Recaps carry training totals only, never health measurements.
import { now } from './db.js';

const DAY = 86400;
const STALE = { garmin: 2 * DAY, apple: 3 * DAY };
const NAME = { garmin: 'Garmin', apple: 'your iPhone Shortcut' };

export const NOTIFY_KEYS = ['syncAlert', 'weekly', 'monthly'];
export const notifyOf = (settings) => Object.fromEntries(NOTIFY_KEYS.map((k) => [k, settings?.notify?.[k] === true]));

const isoDay = (t) => new Date(t * 1000).toISOString().slice(0, 10);

export function recapText({ title, activities, units, appUrl }) {
  const total = (f) => activities.reduce((s, a) => s + (a[f] || 0), 0);
  const dist = (m) => (units !== 'km' ? `${(m / 1609.344).toFixed(1)} mi` : `${(m / 1000).toFixed(1)} km`);
  const hours = (s) => `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
  const lines = [title, ''];
  if (!activities.length) lines.push('No sessions this time. Rest counts too.');
  else {
    lines.push(`Sessions: ${activities.length}`, `Active days: ${new Set(activities.map((a) => a.local_date)).size}`, `Time: ${hours(total('duration_s'))}`);
    if (total('distance_m') > 0) lines.push(`Distance: ${dist(total('distance_m'))}`);
  }
  lines.push('', appUrl, '', 'You can turn these emails off in your Profile.');
  return `${lines.join('\n')}\n`;
}

export function createNotifier({ cfg, db, mailer, log }) {
  const q = {
    users: db.prepare("SELECT id, email, settings FROM users WHERE disabled = 0 AND email IS NOT NULL AND email <> ''"),
    garmin: db.prepare('SELECT status, created_at FROM garmin_accounts WHERE user_id = ?'),
    lastOk: db.prepare('SELECT MAX(at) AS at FROM sync_log WHERE user_id = ? AND source = ? AND ok = 1'),
    lastShortcut: db.prepare("SELECT MAX(at) AS at FROM sync_log WHERE user_id = ? AND source = 'apple' AND summary LIKE 'Shortcut:%'"),
    range: db.prepare('SELECT local_date, duration_s, distance_m FROM activities WHERE user_id = ? AND hidden = 0 AND local_date >= ? AND local_date <= ?'),
    get: db.prepare('SELECT v FROM meta WHERE k = ?'),
    set: db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v'),
  };

  async function once(key, marker, message) {
    if (q.get.get(key)?.v === marker) return false;
    await mailer.send(message);
    q.set.run(key, marker);
    return true;
  }

  async function run(at = now()) {
    if (!mailer.configured()) return 0;
    let sent = 0;
    const date = new Date(at * 1000);
    const today = Math.floor(at / DAY);
    const monday = today - ((date.getUTCDay() + 6) % 7);
    for (const u of q.users.all()) {
      let settings = {};
      try { settings = JSON.parse(u.settings || '{}'); } catch { /* defaults */ }
      const want = notifyOf(settings);
      const units = settings.units === 'km' ? 'km' : 'mi';
      const attempt = async (...args) => {
        try { if (await once(...args)) sent += 1; } catch (e) { log.warn(`notification to user=${u.id} failed: ${e.message}`); }
      };
      if (want.syncAlert) {
        const acct = q.garmin.get(u.id);
        const stalled = [];
        if (acct) {
          const ok = q.lastOk.get(u.id, 'garmin').at;
          if (at - (ok || acct.created_at) > STALE.garmin) stalled.push(['garmin', ok || acct.created_at]);
        }
        const shortcut = q.lastShortcut.get(u.id).at;
        if (shortcut && at - shortcut > STALE.apple) stalled.push(['apple', shortcut]);
        // One warning per outage: the marker is the last good sync, which only moves once it recovers.
        for (const [source, since] of stalled) {
          await attempt(`alert:${u.id}:${source}`, String(since), {
            to: u.email, subject: `Voyageur: ${NAME[source]} has stopped syncing`,
            text: `Nothing has arrived from ${NAME[source]} since ${isoDay(since)}.\n\nCheck it here: ${cfg.appUrl}/sync\n\nYou can turn these emails off in your Profile.\n`,
          });
        }
      }
      const recap = async (kind, marker, title, from, to) => attempt(`${kind}:${u.id}`, marker, {
        to: u.email, subject: `Voyageur: ${title}`, text: recapText({ title, units, appUrl: cfg.appUrl, activities: q.range.all(u.id, from, to) }),
      });
      // Sent from midday UTC on Monday, and on the first days of a month.
      if (want.weekly && (today > monday || date.getUTCHours() >= 12)) {
        const from = isoDay((monday - 7) * DAY);
        await recap('weekly', from, `your week from ${from}`, from, isoDay((monday - 1) * DAY));
      }
      if (want.monthly && date.getUTCDate() <= 3 && (date.getUTCDate() > 1 || date.getUTCHours() >= 12)) {
        const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 0));
        const month = end.toISOString().slice(0, 7);
        const label = end.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
        await recap('monthly', month, `your ${label}`, `${month}-01`, end.toISOString().slice(0, 10));
      }
    }
    return sent;
  }

  function start() {
    const tick = () => run().catch((e) => log.warn(`notifications: ${e.message}`));
    const timers = [setTimeout(tick, 90_000).unref(), setInterval(tick, 3600_000).unref()];
    return () => timers.forEach(clearTimeout);
  }
  return { run, start };
}
