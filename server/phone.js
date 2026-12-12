// Evening streak reminders, a private calendar feed, and a read-only feed for a home screen widget.
import { dailyScores } from './scores.js';
import { INDOOR_SQL } from './wrapped.js';
import { createHash, randomBytes } from 'node:crypto';
import { trainingPlan } from './plan.js';
import { HttpError } from './security.js';
import { now } from './db.js';
import { encrypt, newVapidKeys, vapidHeader, allowedEndpoint } from './push.js';
import { stepStreak, weekStreak, offDays, dayNum, iso } from './streaks.js';
import { wellnessCheck, weeklyRecap } from './analysis.js';

const hash = (t) => createHash('sha256').update(t).digest('hex');
const KINDS = ['calendar', 'widget'];

export function localNow(at, zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(at * 1000)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

const validZone = (z) => { try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return typeof z === 'string' && z.length < 60; } catch { return false; } };

// What the evening reminder says, or null when there is nothing to remind about.
export function reminderText(settings, steps, weekly, today) {
  if (offDays(settings.timeOff).has(dayNum(today))) return null;
  const lines = [];
  if (steps?.goal && !(steps.today >= steps.goal)) {
    const keep = steps.current ? ` Keep your ${steps.current}-day streak going.` : '';
    lines.push(steps.today == null ? `Today’s steps have not synced yet.${keep}` : `${(steps.goal - steps.today).toLocaleString('en-US')} steps to go today.${keep}`);
  }
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  const sunday = dow === 0;
  const left = weekly?.goal ? weekly.goal - weekly.thisWeek : 0;
  const daysLeft = sunday ? 1 : 8 - dow; // today included, through Sunday
  // Like Strava, one activity in the week keeps the streak, so it is only at risk on Sunday with nothing logged.
  if (sunday && !weekly?.thisWeek && weekly?.current > 0) lines.push(`Log a workout today to keep your ${weekly.current}-week streak.`);
  // Otherwise only when the weekly goal is getting tight: at most one spare day left.
  else if (left > 0 && left >= daysLeft - 1) lines.push(`${left} more workout${left === 1 ? '' : 's'} to hit your weekly goal, with ${daysLeft} days left including today.`);
  return lines.length ? lines.join(' ') : null;
}

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/[;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

// A race and the sessions still ahead in its plan, as all-day events.
export function planEvents(userId, race, plan, today) {
  const days = (plan?.weeks || []).flatMap((w) => w.days).filter((d) => d.date >= today && d.type !== 'rest' && d.type !== 'race' && !d.skipped);
  return [{ id: `race-${userId}-${race.date}-${race.distance_m}`, from: race.date, to: race.date, title: `Race: ${race.name}`, text: plan?.weeks.at(-1).days.find((d) => d.type === 'race')?.detail },
    ...days.map((d) => ({ id: `run-${userId}-${race.date}-${race.distance_m}-${d.orig}`, from: d.date, to: d.date, title: `${d.title} (${race.name})`, text: d.note ? `${d.detail}\nNote: ${d.note}` : d.detail }))];
}

// Calendar files keep lines short: a long one continues on the next, after a space.
function fold(line) {
  const parts = [''];
  let size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > 73) { parts.push(''); size = 0; }
    parts[parts.length - 1] += ch;
    size += n;
  }
  return parts.join('\r\n ');
}

export function calendarFeed(events, stamp) {
  const day = (d) => d.replaceAll('-', '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Voyageur//EN', 'X-WR-CALNAME:Voyageur', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.id}@voyageur`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day(e.from)}`, `DTEND;VALUE=DATE:${day(iso(dayNum(e.to) + 1))}`, `SUMMARY:${esc(e.title)}`, ...(e.text ? [`DESCRIPTION:${esc(e.text)}`] : []), 'TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

export function createPhone({ cfg, db, store, sealer, log, priorityOf, plansFor: plans, fetchImpl = fetch }) {
  const q = {
    subs: db.prepare('SELECT endpoint, p256dh, auth FROM push_subs WHERE user_id = ?'),
    subUsers: db.prepare('SELECT DISTINCT u.id, u.settings FROM users u JOIN push_subs s ON s.user_id = u.id WHERE u.disabled = 0'),
    countSubs: db.prepare('SELECT count(*) AS n FROM push_subs WHERE user_id = ?'),
    addSub: db.prepare(`INSERT INTO push_subs (endpoint, user_id, p256dh, auth, created_at) VALUES (?,?,?,?,?)
      ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth
      WHERE push_subs.user_id = excluded.user_id OR push_subs.auth = excluded.auth`),
    delSub: db.prepare('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?'),
    dropSub: db.prepare('DELETE FROM push_subs WHERE endpoint = ?'),
    activities: db.prepare(`SELECT a.id, a.local_date, a.sport, a.duration_s, a.distance_m, a.sources, ${INDOOR_SQL} FROM activities a WHERE a.user_id = ? AND a.hidden = 0 ORDER BY a.start_utc`),
    setFeed: db.prepare('INSERT INTO feed_tokens (user_id, kind, token_hash, created_at) VALUES (?,?,?,?) ON CONFLICT(user_id, kind) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at'),
    delFeed: db.prepare('DELETE FROM feed_tokens WHERE user_id = ? AND kind = ?'),
    feeds: db.prepare('SELECT kind, created_at FROM feed_tokens WHERE user_id = ?'),
    byToken: db.prepare('SELECT u.id, u.settings FROM feed_tokens f JOIN users u ON u.id = f.user_id WHERE f.token_hash = ? AND f.kind = ? AND u.disabled = 0'),
    get: db.prepare('SELECT v FROM meta WHERE k = ?'),
    set: db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v'),
  };
  // The app passes the one shared plan builder; on its own, build each race's plan from the saved settings.
  const plansFor = plans || ((userId, settings, today) => (settings.races || []).map((race) => ({ race, plan: trainingPlan(race, q.activities.all(userId), today, { units: settings.units }) })));
  const parse = (s) => { try { return JSON.parse(s || '{}'); } catch { return {}; } };

  function vapid() {
    const saved = q.get.get('vapid')?.v;
    if (saved) {
      try { return JSON.parse(sealer.open(saved, 'vapid')); } catch {
        // SECRET_KEY changed. Devices subscribed with the old key cannot be reached any more.
        log.warn('notification key could not be read; reminders need turning on again');
        db.prepare('DELETE FROM push_subs').run();
      }
    }
    const keys = newVapidKeys();
    q.set.run('vapid', sealer.seal(JSON.stringify(keys), 'vapid'));
    return keys;
  }

  async function notify(userId, message) {
    const keys = vapid();
    let sent = 0;
    for (const s of q.subs.all(userId)) {
      try {
        const res = await fetchImpl(s.endpoint, {
          method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15_000),
          headers: { Authorization: vapidHeader(s.endpoint, keys, cfg.appUrl.startsWith('https:') ? cfg.appUrl : 'mailto:admin@localhost', now()), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '14400' },
          body: encrypt(JSON.stringify(message), s.p256dh, s.auth),
        });
        if (res.status === 404 || res.status === 410) q.dropSub.run(s.endpoint);
        else if (res.ok) sent += 1;
        else log.warn(`push for user=${userId} was refused (${res.status})`);
      } catch (e) { log.warn(`push for user=${userId} failed: ${e.message}`); }
    }
    return sent;
  }

  // Miles (or km) this week since Monday, the usual weekly distance goal if one is set, and the next race.
  function weekDistance(userId, settings, today) {
    const t = dayNum(today);
    const monday = t - ((new Date(t * 86400_000).getUTCDay() + 6) % 7);
    const metres = q.activities.all(userId).filter((a) => dayNum(a.local_date) >= monday && dayNum(a.local_date) <= t).reduce((n, a) => n + (a.distance_m || 0), 0);
    const goal = (settings.goals || []).find((g) => g.period === 'week' && g.metric === 'distance' && !g.sport);
    const race = (settings.races || []).filter((r) => r.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
    const unit = settings.units === 'km' ? 'km' : 'mi';
    const per = unit === 'km' ? 1000 : 1609.344;
    return { unit, weekDistance: Math.round((metres / per) * 10) / 10, weekDistanceGoal: goal ? Math.round((goal.target / per) * 10) / 10 : null, nextRace: race ? { name: race.name, date: race.date, daysLeft: dayNum(race.date) - t } : null };
  }

  function standing(userId, settings, today) {
    const daily = store.daily(userId, '0000-01-01', today, priorityOf(settings));
    return { steps: stepStreak(daily, settings.stepGoal, today, settings.timeOff), weekly: weekStreak(q.activities.all(userId), settings.weeklyGoal, today, settings.timeOff) };
  }

  async function run(at = now()) {
    let sent = 0;
    for (const u of q.subUsers.all()) {
      const settings = parse(u.settings);
      const r = settings.reminder;
      if (!r) continue;
      const here = localNow(at, r.zone);
      const key = `reminder:${u.id}`;
      // Within three hours of the chosen time, once a day, so a restart never sends a late-night nudge.
      if (here.hour < r.hour || here.hour > r.hour + 2 || q.get.get(key)?.v === here.date) continue;
      const { steps, weekly } = standing(u.id, settings, here.date);
      const text = reminderText(settings, steps, weekly, here.date);
      q.set.run(key, here.date);
      if (text) sent += await notify(u.id, { title: 'Voyageur', body: text });
      // A heads-up when resting heart rate is up and HRV down, once a day, and a one-line recap on Mondays.
      const warnKey = `unwell:${u.id}`;
      if (q.get.get(warnKey)?.v !== here.date) {
        const w = wellnessCheck(store.daily(u.id, iso(dayNum(here.date) - 40), here.date, priorityOf(settings)), here.date);
        if (w.level === 'warn') { q.set.run(warnKey, here.date); sent += await notify(u.id, { title: 'Voyageur', body: 'Resting heart rate is up and HRV is down for a few days. Consider an easy day.' }); }
      }
      const recapKey = `recap:${u.id}`;
      if (new Date(`${here.date}T12:00:00Z`).getUTCDay() === 1 && q.get.get(recapKey)?.v !== here.date) {
        const r = weeklyRecap(q.activities.all(u.id), here.date);
        q.set.run(recapKey, here.date);
        if (r.totals.sessions) {
          const per = settings.units === 'km' ? 1000 : 1609.344;
          sent += await notify(u.id, { title: 'Last week', body: `${r.totals.sessions} sessions, ${(r.totals.distance_m / per).toFixed(1)} ${settings.units === 'km' ? 'km' : 'mi'}, ${r.totals.active_days} active days.` });
        }
      }
    }
    return sent;
  }

  return {
    run,
    notify,
    publicKey: () => vapid().publicKey,
    start() {
      const tick = () => run().catch((e) => log.warn(`reminders: ${e.message}`));
      const timer = setInterval(tick, 600_000).unref();
      return () => clearInterval(timer);
    },
    status: (userId, settings) => ({ reminder: settings.reminder || null, devices: q.countSubs.get(userId).n, feeds: Object.fromEntries(q.feeds.all(userId).map((f) => [f.kind, f.created_at])) }),
    subscribe(userId, b) {
      if (!allowedEndpoint(b?.endpoint)) throw new HttpError(400, 'This browser’s notification service is not supported');
      const key = Buffer.from(String(b.keys?.p256dh || ''), 'base64url');
      if (key.length !== 65 || Buffer.from(String(b.keys?.auth || ''), 'base64url').length !== 16) throw new HttpError(400, 'Invalid notification keys');
      if (q.countSubs.get(userId).n >= 10) throw new HttpError(400, 'Too many devices. Turn reminders off on one first.');
      // A device that already gets another account's reminders only moves over when it proves it holds that
      // subscription (its secret auth key), so knowing someone's device address is not enough to take it.
      if (!q.addSub.run(b.endpoint, userId, b.keys.p256dh, b.keys.auth, now()).changes) throw new HttpError(409, 'This device already gets reminders for another account');
    },
    unsubscribe: (userId, endpoint) => q.delSub.run(String(endpoint || ''), userId),
    parseReminder(v) {
      if (v === null) return null;
      if (!(Number.isInteger(v?.hour) && v.hour >= 0 && v.hour <= 23 && validZone(v.zone))) throw new HttpError(400, 'Choose a reminder time');
      return { hour: v.hour, zone: v.zone };
    },
    // A new token replaces the old one. Only its hash is kept.
    createFeed(userId, kind) {
      if (!KINDS.includes(kind)) throw new HttpError(404, 'Not found');
      const token = randomBytes(24).toString('base64url');
      q.setFeed.run(userId, kind, hash(token), now());
      return token;
    },
    removeFeed: (userId, kind) => q.delFeed.run(userId, kind),
    calendar(token, at = now()) {
      const u = q.byToken.get(hash(token), 'calendar');
      if (!u) return null;
      const s = parse(u.settings);
      const today = iso(Math.floor(at / 86400));
      // Today here is the UTC date, which in the Americas turns over in the afternoon or evening. Planned days from
      // the day before are kept too, so the workout planned for the person's own today stays in their calendar.
      const yesterday = iso(Math.floor(at / 86400) - 1);
      const events = [];
      plansFor(u.id, s, today).forEach(({ race, plan }) => events.push(...planEvents(u.id, race, plan, yesterday)));
      // Only the kind of day off, never the private note.
      (s.timeOff || []).forEach((x) => events.push({ id: `off-${u.id}-${x.from}-${x.kind}`, from: x.from, to: x.to, title: { rest: 'Rest', illness: 'Day off', injury: 'Day off' }[x.kind] }));
      return calendarFeed(events, `${today.replaceAll('-', '')}T000000Z`);
    },
    widget(token, today) {
      const u = q.byToken.get(hash(token), 'widget');
      if (!u) return null;
      const s = parse(u.settings);
      const { steps, weekly } = standing(u.id, s, today);
      // Only the figures, so a widget can show them. No dates or readings behind them.
      const sc = dailyScores({ activities: q.activities.all(u.id), daily: store.daily(u.id, '0000-01-01', today, priorityOf(s)), today, maxHr: s.maxHr || null, settings: s });
      return { date: today, steps: steps?.today ?? null, stepGoal: steps?.goal ?? null, stepStreak: steps?.current ?? null, weekWorkouts: weekly.thisWeek, weeklyGoal: weekly.goal, weekStreak: weekly.current ?? null, recovery: sc.recovery?.score ?? null, strain: sc.strain.value, sleepScore: sc.sleep?.score ?? null, energy: sc.energy?.value ?? null, ...weekDistance(u.id, s, today) };
    },
  };
}
