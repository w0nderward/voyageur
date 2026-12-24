// Voyageur HTTP server. No third-party dependencies: Node's own http, crypto and sqlite.
import { dataHealth } from './data-health.js';
import { findDuplicates } from './duplicates.js';
import { workoutRecovery } from './recovery-time.js';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash, hkdfSync } from 'node:crypto';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { openDb, now, fillTrackStats } from './db.js';
import { createAuth, escapeHtml } from './auth.js';
import { createStore, priorityOf, SOURCES } from './store.js';
import { createGarminClient, createGarminSync } from './garmin.js';
import { createProviders, PROVIDERS } from './providers.js';
import { normalizeApplePayload, NOT_A_WORKOUT } from './apple.js';
import { buildDashboard } from './stats.js';
import { buildWrapped, RACE_MIN_M, INDOOR_SQL } from './wrapped.js';
import { parseChanges, parseNewActivity } from './manual.js';
import { parseGoals, parseRaces, stampRaces, goalProgress, trainingLoad, recoveryWeeks, racePlans, allTimeRecords, achievements } from './progress.js';
import { stepStreak, dayStreak, weekStreak, parseTimeOff, dayNum, iso, sleepGoalOf } from './streaks.js';
import { readiness, fitnessSeries, weightTrend, onThisDay, zoneSeconds, zonesFromHist, SEEN_MAX_HR_SQL, seenMaxHr } from './insights.js';
import { createSocial } from './social.js';
import { createNotifications } from './notifications.js';
import { createShare } from './share.js';
import { createJourney } from './journey.js';
import { createReset } from './reset.js';
import { loadChangelog, unseen } from './changelog.js';
import { ROUTES } from './trips.js';
import { FRAMES } from './game.js';
import { mondayOf } from './game.js';
import { parseFileActivity, parseTrack } from './files.js';
import { searchActivities, sourcePair } from './search.js';
import { rangeReview, parseRange } from './range.js';
import { metricHistory, HISTORY_METRICS } from './history.js';
import { habitRunEffects, heatPace, routeGroups, predictRaces, prHistory, weeklyRecap, wellnessCheck, efficiencyTrend, sleepVsRunning, syncHealth, zonesByWeek, baselines } from './analysis.js';
import { csvOf, gpxOf, hasPosition } from './exporting.js';
import { workoutSteps, encodeWorkout } from './workout-file.js';
import { parseFilters } from './filters.js';
import { parseShoes, shoeMileage } from './shoes.js';
import { createPlaces } from './places.js';
import { createLog, stripJpeg } from './log.js';
import { createPhone, calendarFeed, planEvents } from './phone.js';
import { dailyScores, ageOn, biologicalAge, scoreHistory, ringsMonth } from './scores.js';
import { RING_OPTIONS } from './rings.js';
import { nutritionDays, fueling } from './nutrition.js';
import { createWellbeing, HABITS } from './wellbeing.js';
import { NUDGING } from './journal-scores.js';
import { muscleLoad, EXERCISES, plateCalc } from './muscles.js';
import { loadCards } from './load-cards.js';
import { createOffsite } from './offsite.js';
import { trainingPlan } from './plan.js';
import { editPlan } from './plan-edit.js';
import { createFeed, ZONE_SIZES, zoneSizeOf } from './feed.js';
import { createNotifier, notifyOf, NOTIFY_KEYS } from './notify.js';
import { checkForUpdate, isNewer } from './updates.js';
import { parseOwnRecords, matchRecords, withOwnRecords, withOwnRaces } from './own-records.js';
import { createAudit } from './audit.js';
import { createMailer } from './mailer.js';
import { createFriends, sharingOf, SHARE_KEYS } from './friends.js';
import { backupNow, listBackups } from './backup.js';
import { statfsSync } from 'node:fs';
import {
  HttpError, RateLimiter, clientIp, readJson, readBody, dropJsonKeys, securityHeaders, makeSealer, randomToken, sha256,
} from './security.js';

// The ready-made Apple Health Shortcut. It asks for nothing when installed: each person types their server address and token into it once. An admin can point this at their own copy.
const DEFAULT_SHORTCUT_URL = 'https://www.icloud.com/shortcuts/62e3162ca6214ade9b7118ab59b58ce7';
const BP_SHORTCUT_URL = 'https://www.icloud.com/shortcuts/3b892136ddcf4171ab2bde0e6419303e'; // blood pressure readings, set up the same way
const NUTRITION_SHORTCUT_URL = 'https://www.icloud.com/shortcuts/d3810f8856474cef91950c87de2ed42d'; // calories and macros, set up the same way

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
const ACTIVITY_ROUTE = /^\/(activities\/(new|\d{1,12})|friends\/activity\/\d{1,12})$/;
const SPA_ROUTES = new Set(['/', '/journal', '/body', '/nutrition', '/timeline', '/challenges', '/journey', '/reset', '/about', '/whats-new', '/guides', '/progress', '/trends', '/records', '/month', '/history', '/calendar', '/map', '/heatmap', '/segments', '/compare', '/strength', '/activities', '/connections', '/sync', '/settings', '/profile', '/admin', '/wrapped', '/friends', '/friends/people', '/plan', '/more', '/invite']);
const PERSONAL_ROUTE = /^\/friend\/[a-z0-9-]{3,30}$/;
// Uploads that can be large and come over a phone's connection get longer than two minutes to arrive.
const LONG_UPLOADS = new Set(['/api/import', '/api/apple/import', '/api/ingest/apple']);
const REQUEST_TIMEOUT_MS = 120_000;
const LONG_UPLOAD_TIMEOUT_MS = 30 * 60_000;
// The pages a person can pin to the bottom bar. Everything else sits under More, which is always there.
export const NAV_KEYS = ['today', 'activity', 'journal', 'body', 'nutrition', 'friends', 'journey', 'trends', 'plan', 'sync', 'profile'];
export const NAV_DEFAULT = ['today', 'activity', 'friends', 'plan'];
// Health was split into Journal, Body and Nutrition, which live under More; a saved Health tab is dropped.
const navOf = (settings) => {
  const nav = Array.isArray(settings?.nav) ? [...new Set(settings.nav.filter((k) => k !== 'health'))] : [];
  return nav.length && nav.every((k) => NAV_KEYS.includes(k)) ? nav : NAV_DEFAULT;
};
export const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const STARTED = Date.now();

function makeLogger(level) {
  const order = { debug: 0, info: 1, warn: 2, error: 3 };
  const min = order[level] ?? 1;
  const out = (lvl) => (...a) => { if (order[lvl] >= min) console[lvl === 'debug' ? 'log' : lvl](`[${lvl}]`, ...a); };
  return { debug: out('debug'), info: out('info'), warn: out('warn'), error: out('error') };
}

// Static files are loaded into memory once; only these exact paths can ever be served.
// The pages load scripts and styles from /v/<build>/..., where <build> is a hash of every file, so a
// browser or caching proxy can never mix an old script with a new release.
function loadStatic(dir) {
  const files = new Map();
  const walk = (d, prefix) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p, `${prefix}${name}/`);
      else if (TYPES[extname(name)]) files.set(`/${prefix}${name}`, { body: readFileSync(p), type: TYPES[extname(name)] });
    }
  };
  walk(dir, '');
  const hash = createHash('sha256');
  for (const name of [...files.keys()].sort()) hash.update(name).update(files.get(name).body);
  const build = hash.digest('hex').slice(0, 12);
  const rewrite = (name, fn) => { const f = files.get(name); if (f) f.body = Buffer.from(fn(f.body.toString('utf8'))); };
  rewrite('/index.html', (s) => s.replace('href="/styles.css"', `href="/v/${build}/styles.css"`).replace('src="/app.js"', `src="/v/${build}/app.js"`));
  rewrite('/sw.js', (s) => s.replace("const BASE = '';", `const BASE = '/v/${build}';`));
  return { files, build };
}

// The date where the person is, as their device reports it. Anything more than a day from UTC is ignored.
const batchOf = (req) => { const v = String(req.headers['x-import-batch'] || ''); return /^[A-Za-z0-9-]{8,40}$/.test(v) ? v : null; };
const tagParam = (url) => String(url.searchParams.get('tag') || '').toLowerCase().replace(/[^a-z0-9 -]/g, '').slice(0, 24);
function localToday(url) {
  const utc = new Date().toISOString().slice(0, 10);
  const d = url.searchParams.get('today') || '';
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && Math.abs(Date.parse(`${d}T00:00:00Z`) - Date.parse(`${utc}T00:00:00Z`)) <= 86400_000 ? d : utc;
}

// A year's review can only be watched during December of that year.
// The year in review is open from December 15 to the end of the year and gone on New Year's Day.
export const reviewOpen = (year, today) => today >= `${year}-12-15` && today.startsWith(`${year}-12-`);
// A finished year can be replayed any time; the year under way only in its review window.
export const reviewAllowed = (year, today, open = reviewOpen) => Number(year) < Number(today.slice(0, 4)) || open(year, today);

export function createApp(cfg, { log = makeLogger(cfg.logLevel), db = openDb(cfg.dataDir), mailOptions = {}, updateOptions = {}, reviewWindow = reviewOpen, weatherOptions = {}, pushOptions = {}, requestTimeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  // Preview only (DEV_LOGIN): fill gaps in the made-up data so every screen shows something. Adds only what is missing.
  if (cfg.devAuth) import('../scripts/demo-fill.js').then((m) => m.fillDemo(db)).catch(() => {});
  const audit = createAudit(db);
  const auth = createAuth(cfg, db, log, audit);
  const store = createStore(db);
  const sealer = makeSealer(cfg.secretKey);
  const mailer = createMailer(db, sealer, mailOptions);
  const friends = createFriends({ cfg, db, auth, audit, mailer, log });
  const social = createSocial({ db, friends, stepsOf: (userId, from, to) => Object.values(store.daily(userId, from, to, priorityFor(userId))).reduce((n, day) => n + (day.steps?.value || 0), 0) });
  // Picks where each privacy zone sits on shared routes; stays the same as long as SECRET_KEY does.
  const zoneKey = Buffer.from(hkdfSync('sha256', cfg.secretKey, Buffer.alloc(0), 'voyageur/privacy-zones/v1', 32));
  const share = createShare({ db, zoneKey });
  const journey = createJourney({ db, friends });
  const changelog = loadChangelog(join(ROOT, 'CHANGELOG.md'));
  const reset = createReset({ cfg, db, auth, mailer, audit, log });
  const notifications = createNotifications({
    db, friends, social,
    // Only what an admin's own "check for updates" found; the server never asks GitHub by itself.
    updateNote: () => {
      try {
        const v = JSON.parse(db.prepare("SELECT v FROM meta WHERE k = 'update_latest'").get()?.v || 'null');
        return v && isNewer(v.latest, VERSION) ? v : null;
      } catch { return null; }
    },
  });
  const feed = createFeed({ db, friends, social, zoneKey });
  friends.attach(social);
  const notifier = createNotifier({ cfg, db, mailer, log });
  const garmin = createGarminClient(cfg, log);
  const { files: statics, build } = loadStatic(join(ROOT, 'public'));
  const headers = securityHeaders(cfg);

  db.prepare("UPDATE garmin_accounts SET status = 'ok' WHERE status = 'syncing'").run();

  const q = {
    settings: db.prepare('SELECT settings FROM users WHERE id = ?'),
    saveSettings: db.prepare('UPDATE users SET settings = ? WHERE id = ?'),
    getAvatar: db.prepare('SELECT data FROM avatars WHERE user_id = ?'),
    setAvatar: db.prepare('INSERT INTO avatars (user_id, data, updated_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at'),
    delAvatar: db.prepare('DELETE FROM avatars WHERE user_id = ?'),
    runsBefore: db.prepare(`SELECT a.id, local_date, start_utc, sport, duration_s, distance_m, edits, t.efforts, t.gps, t.track_m, a.sources, ${INDOOR_SQL} FROM activities a
      LEFT JOIN activity_tracks t ON t.activity_id = a.id
      WHERE a.user_id = ? AND hidden = 0 AND sport = 'run' AND local_date < ? AND distance_m >= ?`),
    activitiesRange: db.prepare(`SELECT a.*, t.efforts, t.gps, t.track_m, ${INDOOR_SQL} FROM activities a LEFT JOIN activity_tracks t ON t.activity_id = a.id WHERE a.user_id = ? AND hidden = 0 AND local_date >= ? AND local_date <= ? ORDER BY start_utc`),
    activitiesPage: db.prepare(`SELECT id, start_utc, local_date, local_time, sport, kind, sport_raw, name, duration_s, distance_m, elevation_m, avg_hr, kcal, sources
      FROM activities WHERE user_id = ? AND hidden = 0 AND local_date >= ? AND local_date <= ? AND (? = '' OR sport = ? OR sport || ':' || COALESCE(kind, '') = ?) AND (? = '' OR sources LIKE '%' || ? || '%') AND (? = '' OR sources LIKE '%' || ? || '%') AND (? = '' OR ',' || COALESCE(tags, '') || ',' LIKE '%,' || ? || ',%') ORDER BY start_utc DESC LIMIT ? OFFSET ?`),
    activityMonths: db.prepare(`SELECT substr(local_date, 1, 7) AS m, COUNT(*) AS n
      FROM activities WHERE user_id = ? AND hidden = 0 AND local_date >= ? AND local_date <= ? AND (? = '' OR sport = ? OR sport || ':' || COALESCE(kind, '') = ?) AND (? = '' OR sources LIKE '%' || ? || '%') AND (? = '' OR sources LIKE '%' || ? || '%') AND (? = '' OR ',' || COALESCE(tags, '') || ',' LIKE '%,' || ? || ',%') GROUP BY m`),
    years: db.prepare('SELECT DISTINCT substr(local_date,1,4) AS y FROM activities WHERE user_id = ? AND hidden = 0 ORDER BY y DESC'),
    allActivities: db.prepare(`SELECT a.*, t.efforts, t.gps, t.track_m, ${INDOOR_SQL} FROM activities a LEFT JOIN activity_tracks t ON t.activity_id = a.id WHERE a.user_id = ? AND hidden = 0 ORDER BY start_utc`),
    activityDates: db.prepare('SELECT local_date, duration_s FROM activities WHERE user_id = ? AND hidden = 0'),
    sameDay: db.prepare('SELECT id, local_date, sport, name, distance_m, duration_s FROM activities WHERE user_id = ? AND hidden = 0 AND substr(local_date, 6) = ? AND local_date < ?'),
    exportTracks: db.prepare('SELECT activity_id, points, efforts FROM activity_tracks WHERE user_id = ?'),
    calendar: db.prepare('SELECT id, local_date, sport, name, duration_s, distance_m FROM activities WHERE user_id = ? AND hidden = 0 AND local_date >= ? AND local_date <= ? ORDER BY start_utc'),
    removed: db.prepare('SELECT id, local_date, sport, name, duration_s, distance_m FROM activities WHERE user_id = ? AND hidden = 1 ORDER BY start_utc DESC LIMIT 200'),
    garminAcct: db.prepare('SELECT status, last_error, last_sync_at, last_full_sync_at, created_at FROM garmin_accounts WHERE user_id = ?'),
    garminUpsert: db.prepare(`INSERT INTO garmin_accounts (user_id, key_enc, status, created_at) VALUES (?,?,'new',?)
      ON CONFLICT(user_id) DO UPDATE SET key_enc = excluded.key_enc, status = 'new', last_error = NULL`),
    garminDelete: db.prepare('DELETE FROM garmin_accounts WHERE user_id = ?'),
    syncLog: db.prepare('SELECT source, at, ok, summary FROM sync_log WHERE user_id = ? ORDER BY at DESC LIMIT 15'),
    sourceCounts: db.prepare('SELECT source, COUNT(*) AS n FROM activity_sources WHERE user_id = ? GROUP BY source'),
    sourceSpan: db.prepare('SELECT s.source AS source, MIN(a.local_date) AS earliest, MAX(a.local_date) AS latest FROM activity_sources s JOIN activities a ON a.id = s.activity_id WHERE s.user_id = ? GROUP BY s.source'),
    dailyCounts: db.prepare('SELECT source, COUNT(*) AS n, MIN(date) AS earliest, MAX(date) AS latest FROM daily_values WHERE user_id = ? GROUP BY source'),
    mergedCount: db.prepare("SELECT COUNT(*) AS n FROM activities WHERE user_id = ? AND hidden = 0 AND sources LIKE '%apple%' AND sources LIKE '%garmin%'"),
    tokens: db.prepare('SELECT id, label, prefix, created_at, last_used_at, scope FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC'),
    tokenCount: db.prepare('SELECT COUNT(*) AS n FROM api_tokens WHERE user_id = ?'),
    addToken: db.prepare('INSERT INTO api_tokens (user_id, token_hash, label, prefix, created_at, scope) VALUES (?,?,?,?,?,?) RETURNING id'),
    delToken: db.prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?'),
    tokenLookup: db.prepare('SELECT id, user_id, scope FROM api_tokens WHERE token_hash = ?'),
    tokenUsed: db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?'),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
    exportActivities: db.prepare('SELECT * FROM activities WHERE user_id = ? ORDER BY start_utc'),
    exportSources: db.prepare('SELECT activity_id, source, external_id, data FROM activity_sources WHERE user_id = ?'),
    recentDaily: db.prepare('SELECT date, metric, source, value, updated_at FROM daily_values WHERE user_id = ? AND date >= ?'),
    tagRows: db.prepare("SELECT tags FROM activities WHERE user_id = ? AND hidden = 0 AND tags IS NOT NULL"),
    historyDaily: db.prepare('SELECT date, source, value, updated_at FROM daily_values WHERE user_id = ? AND metric = ? AND date >= ?'),
    exportDaily: db.prepare('SELECT date, metric, source, value FROM daily_values WHERE user_id = ? ORDER BY date'),
    log: db.prepare('INSERT INTO sync_log (user_id, source, at, ok, summary) VALUES (?,?,?,?,?)'),
    mySessions: db.prepare('SELECT id_hash, created_at, last_seen_at, expires_at, user_agent, ip FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen_at DESC'),
    delMySession: db.prepare('DELETE FROM sessions WHERE user_id = ? AND substr(id_hash, 1, 16) = ? AND id_hash != ?'),
    delOtherSessions: db.prepare('DELETE FROM sessions WHERE user_id = ? AND id_hash != ?'),
    delAllSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
    userRow: db.prepare('SELECT id, email, name, is_admin, admin_local, disabled, created_at, last_login_at, password_hash IS NOT NULL AS has_password FROM users WHERE id = ?'),
    identitiesOf: db.prepare('SELECT id, iss, email, linked_at FROM identities WHERE user_id = ? ORDER BY linked_at'),
    delIdentities: db.prepare('DELETE FROM identities WHERE user_id = ?'),
    adminUsers: db.prepare(`SELECT u.id, u.email, u.name, u.is_admin, u.admin_local, u.disabled, u.created_at, u.last_login_at,
        (u.password_hash IS NOT NULL) AS has_password, u.must_change_password,
        (SELECT COUNT(*) FROM identities i WHERE i.user_id = u.id) AS linked,
        (SELECT COUNT(*) FROM activities a WHERE a.user_id = u.id AND a.hidden = 0) AS activities,
        (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS sessions,
        (SELECT MAX(last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen_at,
        g.status AS garmin_status, g.last_sync_at AS garmin_last_sync,
        (SELECT MAX(at) FROM sync_log l WHERE l.user_id = u.id AND l.source = 'apple') AS apple_last_import
      FROM users u LEFT JOIN garmin_accounts g ON g.user_id = u.id ORDER BY u.created_at`),
    setDisabled: db.prepare('UPDATE users SET disabled = ? WHERE id = ?'),
    setAdminLocal: db.prepare('UPDATE users SET admin_local = ? WHERE id = ?'),
    counts: db.prepare(`SELECT (SELECT COUNT(*) FROM users) users, (SELECT COUNT(*) FROM users WHERE disabled = 1) disabled,
      (SELECT COUNT(*) FROM activities) activities, (SELECT COUNT(*) FROM activity_sources) source_records,
      (SELECT COUNT(*) FROM activities WHERE sources LIKE '%,%') merged, (SELECT COUNT(*) FROM daily_values) daily_values,
      (SELECT COUNT(*) FROM sessions WHERE expires_at > ?) sessions, (SELECT COUNT(*) FROM api_tokens) tokens`),
    garminStatus: db.prepare('SELECT status, COUNT(*) n, MAX(last_sync_at) last FROM garmin_accounts GROUP BY status'),
    garminAll: db.prepare("SELECT user_id FROM garmin_accounts WHERE status != 'auth_error'"),
    recentErrors: db.prepare('SELECT l.at, l.source, l.summary, u.email FROM sync_log l JOIN users u ON u.id = l.user_id WHERE l.ok = 0 ORDER BY l.at DESC LIMIT 10'),
    expiredSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
    expiredFlows: db.prepare('DELETE FROM login_flows WHERE expires_at < ?'),
    allUserIds: db.prepare('SELECT id FROM users'),
    metaGet: db.prepare('SELECT v FROM meta WHERE k = ?'),
    metaSet: db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v'),
  };

  const settingsOf = (userId) => {
    try { return JSON.parse(q.settings.get(userId)?.settings || '{}'); } catch { return {}; }
  };
  const wellnessFor = (userId, today) => wellnessCheck(store.daily(userId, new Date(Date.parse(today) - 40 * 86400_000).toISOString().slice(0, 10), today, priorityFor(userId)), today);
  const priorityFor = (userId) => priorityOf(settingsOf(userId));
  // Every race with its plan, built one way for the Plan page, the calendar, the downloaded file and the phone feed.
  const plansFor = (userId, settings, today) => {
    const { races } = stampRaces(settings.races || [], today);
    const everything = q.allActivities.all(userId);
    const lifts = diary.strength(userId).sessions.map((x) => x.date);
    return racePlans(races, everything, today).map((race) => {
      let plan = null;
      try { plan = trainingPlan(race, everything, today, { units: settings.units, timeOff: settings.timeOff || [], others: races, shoes: settings.shoes || [], wellness: wellnessFor(userId, today), lifts }); } catch { plan = null; }
      return { race, plan };
    });
  };
  store.fillKinds(priorityFor);
  try { store.refreshSkiDistances(priorityFor); } catch (e) { log?.error?.('ski distances', e); }
  try { const n = store.dropNonWorkouts(priorityFor, (t) => NOT_A_WORKOUT.test(t)); if (n) log?.info?.(`Removed ${n} Health exercise-time minutes that were stored as workouts`); } catch (e) { log?.error?.('exercise time clean-up', e); }
  // Older tracks get their stored figures a few at a time, so start-up stays quick.
  const fillStats = () => { try { if (fillTrackStats(db)) setTimeout(fillStats, 20).unref(); } catch (e) { log?.error?.('track stats', e); } };
  setTimeout(fillStats, 200).unref();
  const sync = createGarminSync({ cfg, db, store, garmin, sealer, log, priorityFor });
  const providers = createProviders({ cfg, db, store, sealer, log, priorityFor });
  const phone = createPhone({ cfg, db, store, sealer, log, priorityOf, plansFor, ...pushOptions });

  const offsite = createOffsite({ db, sealer, dataDir: cfg.dataDir, log });

  const runBackup = (actor = null) => {
    // The time it started is kept, so the next one is due exactly BACKUP_HOURS later, not that plus how long this took.
    const started = now();
    const r = backupNow(db, cfg.dataDir, { keep: cfg.backupKeep });
    q.metaSet.run('last_backup_at', String(started));
    audit.log('admin.backup', { actor, detail: `${r.file} (${Math.round(r.size / 1024)} KB)` });
    offsite.afterBackup();
    return r;
  };
  function startBackups() {
    if (cfg.dataDir === ':memory:' || !cfg.backupHours) return;
    const tick = () => {
      const last = Number(q.metaGet.get('last_backup_at')?.v || 0);
      // The hourly check drifts by a little each time, so a backup due within the next few minutes is made now.
      if (now() - last >= cfg.backupHours * 3600 - 300) {
        try { runBackup(); log.info('automatic backup done'); } catch (e) { log.error('automatic backup failed', e.message); }
      }
    };
    setTimeout(tick, 60_000).unref();
    setInterval(tick, 3600_000).unref();
  }

  function overview() {
    let dbBytes = 0;
    for (const f of ['voyageur.db', 'voyageur.db-wal']) {
      try { dbBytes += statSync(join(cfg.dataDir, f)).size; } catch { /* none */ }
    }
    let disk = null;
    try {
      const st = statfsSync(cfg.dataDir === ':memory:' ? '/' : cfg.dataDir);
      disk = { free: st.bavail * st.bsize, total: st.blocks * st.bsize };
    } catch { /* unsupported */ }
    return {
      version: VERSION,
      node: process.version,
      uptime_s: Math.floor((Date.now() - STARTED) / 1000),
      appUrl: cfg.appUrl,
      issuer: cfg.devAuth ? 'dev login' : cfg.oidc.enabled ? cfg.oidc.issuer : null,
      localLogin: cfg.localLogin,
      allowedGroups: cfg.oidc.allowedGroups,
      adminGroups: cfg.oidc.adminGroups,
      garminSyncHours: cfg.garminSyncHours,
      backupHours: cfg.backupHours,
      dbBytes,
      disk,
      memory_rss: process.memoryUsage().rss,
      counts: q.counts.get(now()),
      garmin: q.garminStatus.all(),
      lastBackupAt: Number(q.metaGet.get('last_backup_at')?.v || 0) || null,
      backups: cfg.dataDir === ':memory:' ? [] : listBackups(cfg.dataDir).map(({ file, size, at }) => ({ file, size, at })),
      recentErrors: q.recentErrors.all(),
    };
  }

  const describeUA = (ua) => {
    if (!ua) return 'Unknown device';
    const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device';
    const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    return `${br} on ${os}`;
  };

  const limits = {
    global: new RateLimiter(600, 60_000),
    auth: new RateLimiter(30, 60_000),
    ingest: new RateLimiter(120, 60_000),
    garminKey: new RateLimiter(10, 3600_000),
    manualSync: new RateLimiter(6, 3600_000),
    restore: new RateLimiter(5, 3600_000), // a full export restore is heavy: a few an hour per person
  };

  function send(res, status, body, extra = {}) {
    const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
    res.writeHead(status, {
      ...headers,
      'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extra,
    });
    res.end(isJson ? JSON.stringify(body) : body);
  }

  const requireSession = (req) => {
    const s = auth.session(req);
    if (!s) throw new HttpError(401, 'Not signed in');
    return s;
  };
  const requireAdmin = (req, { mutate = false } = {}) => {
    const s = requireSession(req);
    if (!s.isAdmin) throw new HttpError(403, 'Admins only');
    if (mutate) auth.requireCsrf(req, s);
    return s;
  };
  const mutating = (req) => {
    const s = requireSession(req);
    auth.requireCsrf(req, s);
    return s;
  };
  const yearParam = (url) => {
    const y = Number(url.searchParams.get('year') || new Date().getUTCFullYear());
    if (!Number.isInteger(y) || y < 1990 || y > 2100) throw new HttpError(400, 'Invalid year');
    return y;
  };

  const diary = createLog(db);
  const wellbeing = createWellbeing({ db });
  // What you logged in the Journal, for the scores. Null when the person switched that off.
  const strengthDays = (userId) => { const out = {}; for (const x of diary.sessions(userId)) out[x.date] = (out[x.date] || 0) + 1; return out; };
  const journalFor = (s, today, days, dm) => (s.settings.journalScores === false ? null : wellbeing.habitMap(s.userId, iso(dayNum(today) - days), today, dm));

  // Every run still to come in the plans for upcoming races, with the race itself.
  const plannedDays = (s, today) => plansFor(s.userId, s.settings, today).flatMap(({ race, plan }) => (race.date < today ? [] : (plan?.weeks || []).flatMap((w) => w.days)
    .filter((d) => d.type !== 'rest' && !d.skipped && d.date >= today).map((d) => ({ date: d.date, title: d.title, type: d.type, detail: d.detail || '', race: race.name }))))
    .sort((a, b) => a.date.localeCompare(b.date));
  const places = createPlaces({ db, ...weatherOptions });
  const topHr = db.prepare(SEEN_MAX_HR_SQL);
  const histRows = db.prepare('SELECT a.id, a.local_date AS date, t.hr_hist FROM activity_tracks t JOIN activities a ON a.id = t.activity_id WHERE t.user_id = ? AND a.hidden = 0 AND a.local_date >= ? AND t.hr_hist IS NOT NULL');
  const maxHrOf = (s) => (s.settings.maxHr ? { value: s.settings.maxHr, estimated: false } : (() => { const top = seenMaxHr(topHr.all(s.userId)); return top ? { value: top, estimated: true } : null; })());
  // Seconds in heart rate zone 2 on one day, or null when there is no maximum heart rate or no heart rate detail.
  function zone2On(s, date) {
    const max = maxHrOf(s);
    if (!max) return null;
    const rows = histRows.all(s.userId, date).filter((r) => r.date === date);
    if (!rows.length) return null;
    return rows.reduce((t, r) => t + zonesFromHist(JSON.parse(r.hr_hist), max.value)[1], 0);
  }
  function zonesSince(s, activities, from) {
    const max = maxHrOf(s);
    const seconds = [0, 0, 0, 0, 0];
    if (max) for (const r of histRows.all(s.userId, from)) zonesFromHist(JSON.parse(r.hr_hist), max.value).forEach((v, i) => { seconds[i] += v; });
    return { max, seconds };
  }

  // Finished page results, kept per person. Any write to their data makes them stale; a background pass then
  // rebuilds the ones used recently, so opening a page usually just reads a ready answer.
  const results = new Map();
  const RECENT_MS = 24 * 3600_000;
  let warmTimer = null;
  const settledSettings = (userId) => ({ userId, settings: settingsOf(userId) });
  const cached = (key, build) => {
    const hit = results.get(key);
    if (hit && hit.gen === db.changes.gen) { hit.used = Date.now(); return hit.body; }
    const gen = db.changes.gen;
    const body = build();
    results.set(key, { body, gen, used: Date.now(), build });
    if (results.size > 300) for (const k of results.keys()) { if (results.size <= 200) break; results.delete(k); }
    return body;
  };
  const warm = () => {
    warmTimer = null;
    const due = [...results].filter(([, e]) => e.gen !== db.changes.gen && Date.now() - e.used < RECENT_MS).map(([k]) => k);
    const next = () => {
      const key = due.shift();
      if (!key) return;
      const e = results.get(key);
      try { if (e) { const gen = db.changes.gen; e.body = e.build(); e.gen = gen; } } catch { results.delete(key); }
      setImmediate(next);
    };
    next();
  };
  db.changes.on(() => { if (!warmTimer) { warmTimer = setTimeout(warm, 2000); warmTimer.unref(); } });

  async function api(req, res, url, ip) {
    const p = url.pathname;
    const m = req.method;

    // What the sign-in page should offer (public).
    if (p === '/api/auth/methods' && m === 'GET') {
      return send(res, 200, { build, local: cfg.localLogin, oidc: cfg.oidc.enabled || cfg.devAuth, issuerHost: cfg.oidc.enabled ? new URL(cfg.oidc.issuer).host : null });
    }
    // An account with a temporary password may only change it (or sign out) until it does.
    if (p !== '/api/me' && p !== '/api/password' && p !== '/auth/logout') {
      const early = auth.session(req);
      if (early?.mustChangePassword) throw new HttpError(403, 'Choose a new password first', true, { mustChangePassword: true });
    }

    if (p === '/api/me' && m === 'GET') {
      const s = requireSession(req);
      return send(res, 200, {
        user: { id: s.userId, name: s.name, email: s.email, isAdmin: s.isAdmin, mustChangePassword: s.mustChangePassword },
        csrf: s.csrf,
        build,
        settings: {
          units: s.settings.units === 'km' ? 'km' : 'mi',
          priority: priorityOf(s.settings),
          nickname: s.settings.nickname || '',
          storyBody: s.settings.storyBody !== false,
          journalScores: s.settings.journalScores !== false,
          frame: FRAMES.some((f) => f.id === s.settings.frame) ? s.settings.frame : '',
          weekStart: s.settings.weekStart === 'sun' ? 'sun' : 'mon',
          nav: navOf(s.settings),
          share: sharingOf(s.settings),
          zoneSize: zoneSizeOf(s.settings),
          notify: notifyOf(s.settings),
          birthYear: Number.isInteger(s.settings.birthYear) ? s.settings.birthYear : null,
          birthday: /^\d{4}-\d{2}-\d{2}$/.test(s.settings.birthday || '') ? s.settings.birthday : null,
          sex: ['male', 'female'].includes(s.settings.sex) ? s.settings.sex : null,
          heightCm: Number.isFinite(s.settings.heightCm) ? s.settings.heightCm : null,
          cycleTracking: s.settings.cycleTracking === true,
          homeWeather: s.settings.homeWeather === true,
          whatsNew: s.settings.whatsNew !== false,
          ringsStyle: ['classic', 'bars', 'ring', 'compact'].includes(s.settings.ringsStyle) ? s.settings.ringsStyle : 'classic',
        },
        years: q.years.all(s.userId).map((r) => Number(r.y)),
      });
    }

    if (p === '/api/settings' && m === 'PUT') {
      const s = mutating(req);
      const b = await readJson(req, 4096);
      const next = { ...s.settings };
      if (b.units !== undefined) {
        if (!['km', 'mi'].includes(b.units)) throw new HttpError(400, 'units must be km or mi');
        next.units = b.units;
      }
      if (b.birthday !== undefined) {
        if (b.birthday === null) { delete next.birthday; delete next.birthYear; } else {
          const today = new Date().toISOString().slice(0, 10);
          const ok = typeof b.birthday === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.birthday) && iso(dayNum(b.birthday)) === b.birthday && ageOn(today, { birthday: b.birthday }) != null;
          if (!ok) throw new HttpError(400, 'Enter a birthday at least 13 years ago');
          next.birthday = b.birthday;
          next.birthYear = Number(b.birthday.slice(0, 4));
        }
      }
      if (b.birthYear !== undefined) {
        if (b.birthYear !== null && !(Number.isInteger(b.birthYear) && b.birthYear >= 1900 && b.birthYear <= new Date().getUTCFullYear() - 13)) throw new HttpError(400, 'Birth year must be a year between 1900 and 13 years ago');
        delete next.birthday;
        if (b.birthYear === null) delete next.birthYear; else next.birthYear = b.birthYear;
      }
      if (b.sex !== undefined) {
        if (b.sex !== null && !['male', 'female'].includes(b.sex)) throw new HttpError(400, 'sex must be male, female or empty');
        if (b.sex === null) delete next.sex; else next.sex = b.sex;
      }
      if (b.heightCm !== undefined) {
        if (b.heightCm !== null && !(typeof b.heightCm === 'number' && b.heightCm >= 100 && b.heightCm <= 250)) throw new HttpError(400, 'Height must be between 100 and 250 cm');
        if (b.heightCm === null) delete next.heightCm; else next.heightCm = Math.round(b.heightCm * 10) / 10;
      }
      if (b.ringsStyle !== undefined) {
        if (!['classic', 'bars', 'ring', 'compact'].includes(b.ringsStyle)) throw new HttpError(400, 'ringsStyle must be classic, bars, ring or compact');
        next.ringsStyle = b.ringsStyle;
      }
      if (b.whatsNew !== undefined) {
        if (typeof b.whatsNew !== 'boolean') throw new HttpError(400, 'whatsNew must be true or false');
        next.whatsNew = b.whatsNew;
      }
      if (b.homeWeather !== undefined) {
        if (typeof b.homeWeather !== 'boolean') throw new HttpError(400, 'homeWeather must be true or false');
        next.homeWeather = b.homeWeather;
      }
      if (b.aboutShowName !== undefined) {
        if (typeof b.aboutShowName !== 'boolean') throw new HttpError(400, 'aboutShowName must be true or false');
        next.aboutShowName = b.aboutShowName;
      }
      if (b.cycleTracking !== undefined) {
        if (typeof b.cycleTracking !== 'boolean') throw new HttpError(400, 'cycleTracking must be true or false');
        next.cycleTracking = b.cycleTracking;
      }
      for (const [key, lo, hi, label] of [['calorieGoal', 500, 10000, 'calorie'], ['proteinGoalG', 10, 500, 'protein'], ['carbsGoalG', 10, 1500, 'carb'], ['fatGoalG', 10, 500, 'fat']]) {
        if (b[key] === undefined) continue;
        if (b[key] !== null && !(Number.isInteger(b[key]) && b[key] >= lo && b[key] <= hi)) throw new HttpError(400, `A ${label} goal is a whole number from ${lo} to ${hi}`);
        if (b[key] === null) delete next[key]; else next[key] = b[key];
      }
      if (b.nickname !== undefined) {
        if (typeof b.nickname !== 'string' || b.nickname.length > 40) throw new HttpError(400, 'Nickname must be text up to 40 characters');
        next.nickname = b.nickname.replace(/[\u0000-\u001f]/g, '').trim();
      }
      if (b.stepGoal !== undefined) {
        if (b.stepGoal !== null && !(Number.isInteger(b.stepGoal) && b.stepGoal >= 100 && b.stepGoal <= 200_000)) throw new HttpError(400, 'A step goal is a whole number from 100 to 200,000');
        next.stepGoal = b.stepGoal;
      }
      if (b.rings !== undefined) {
        if (b.rings !== null) {
          const ok = Array.isArray(b.rings) && b.rings.length === 3 && b.rings.every((r) => r && RING_OPTIONS[r.metric] && (r.goal == null || (typeof r.goal === 'number' && r.goal > 0 && r.goal <= 1e7)))
            && new Set(b.rings.map((r) => r.metric)).size === 3;
          if (!ok) throw new HttpError(400, 'Choose three different rings, each with a goal above zero');
        }
        next.rings = b.rings === null ? null : b.rings.map((r) => ({ metric: r.metric, goal: r.goal ?? null }));
      }
      if (b.moveGoalMin !== undefined) {
        if (b.moveGoalMin !== null && !(Number.isInteger(b.moveGoalMin) && b.moveGoalMin >= 5 && b.moveGoalMin <= 300)) throw new HttpError(400, 'A move goal is 5 to 300 minutes');
        next.moveGoalMin = b.moveGoalMin;
      }
      if (b.journalScores !== undefined) {
        if (typeof b.journalScores !== 'boolean') throw new HttpError(400, 'Journal scores is on or off');
        if (b.journalScores) delete next.journalScores; else next.journalScores = false;
      }
      if (b.trip !== undefined) {
        if (b.trip === null) delete next.trip;
        else {
          if (!ROUTES[b.trip?.route]) throw new HttpError(400, 'Pick one of the listed routes');
          const start = /^\d{4}-\d{2}-\d{2}$/.test(b.trip.start || '') ? b.trip.start : localToday(url);
          next.trip = { route: b.trip.route, start };
        }
      }
      if (b.frame !== undefined) {
        if (b.frame !== '' && !FRAMES.some((f) => f.id === b.frame)) throw new HttpError(400, 'Pick one of the listed frames');
        if (b.frame) next.frame = b.frame; else delete next.frame;
      }
      if (b.sleepGoalH !== undefined) {
        if (b.sleepGoalH !== null && !(typeof b.sleepGoalH === 'number' && b.sleepGoalH >= 3 && b.sleepGoalH <= 14)) throw new HttpError(400, 'A sleep goal is between 3 and 14 hours');
        next.sleepGoalH = b.sleepGoalH;
      }
      if (b.weeklyGoal !== undefined) {
        if (b.weeklyGoal !== null && !(Number.isInteger(b.weeklyGoal) && b.weeklyGoal >= 1 && b.weeklyGoal <= 30)) throw new HttpError(400, 'A weekly goal is 1 to 30 workouts');
        next.weeklyGoal = b.weeklyGoal;
      }
      if (b.weightGoalKg !== undefined) {
        if (b.weightGoalKg !== null && !(typeof b.weightGoalKg === 'number' && b.weightGoalKg >= 20 && b.weightGoalKg <= 400)) throw new HttpError(400, 'Enter a goal weight');
        next.weightGoalKg = b.weightGoalKg;
      }
      if (b.startedDismissed !== undefined) {
        if (typeof b.startedDismissed !== 'boolean') throw new HttpError(400, 'startedDismissed must be true or false');
        next.startedDismissed = b.startedDismissed;
      }
      if (b.seenVersion !== undefined) {
        if (typeof b.seenVersion !== 'string' || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(b.seenVersion)) throw new HttpError(400, 'seenVersion must look like 1.2.3');
        next.seenVersion = b.seenVersion;
      }
      if (b.game !== undefined) {
        if (typeof b.game !== 'boolean') throw new HttpError(400, 'game must be true or false');
        next.game = b.game;
      }
      if (b.maxHr !== undefined) {
        if (b.maxHr !== null && !(Number.isInteger(b.maxHr) && b.maxHr >= 100 && b.maxHr <= 240)) throw new HttpError(400, 'Maximum heart rate is a whole number from 100 to 240');
        next.maxHr = b.maxHr;
      }
      if (b.reminder !== undefined) next.reminder = phone.parseReminder(b.reminder);
      if (b.storyBody !== undefined) {
        if (typeof b.storyBody !== 'boolean') throw new HttpError(400, 'storyBody must be true or false');
        next.storyBody = b.storyBody;
      }
      if (b.share !== undefined) {
        const valid = b.share && typeof b.share === 'object' && Object.entries(b.share).every(([k, v]) => SHARE_KEYS.includes(k) && typeof v === 'boolean');
        if (!valid) throw new HttpError(400, `share can set ${SHARE_KEYS.join(', ')} to true or false`);
        next.share = { ...sharingOf(s.settings), ...b.share };
      }
      if (b.zoneSize !== undefined) {
        if (!Object.hasOwn(ZONE_SIZES, String(b.zoneSize))) throw new HttpError(400, `zoneSize is one of ${Object.keys(ZONE_SIZES).join(', ')}`);
        next.zoneSize = b.zoneSize;
      }
      if (b.nav !== undefined) {
        const ok = Array.isArray(b.nav) && b.nav.length >= 1 && b.nav.length <= 4 && new Set(b.nav).size === b.nav.length && b.nav.every((k) => NAV_KEYS.includes(k));
        if (!ok) throw new HttpError(400, 'Pin 1 to 4 pages from the list');
        next.nav = b.nav;
      }
      if (b.notify !== undefined) {
        const valid = b.notify && typeof b.notify === 'object' && Object.entries(b.notify).every(([k, v]) => NOTIFY_KEYS.includes(k) && typeof v === 'boolean');
        if (!valid) throw new HttpError(400, `notify can set ${NOTIFY_KEYS.join(', ')} to true or false`);
        next.notify = { ...notifyOf(s.settings), ...b.notify };
      }
      let reprioritise = false;
      if (b.priority !== undefined) {
        if (!Array.isArray(b.priority) || !b.priority.length || b.priority.length > SOURCES.length || new Set(b.priority).size !== b.priority.length || !b.priority.every((x) => SOURCES.includes(x))) {
          throw new HttpError(400, `priority must list some of ${SOURCES.join(', ')}`);
        }
        const ordered = priorityOf({ priority: b.priority }); // sources left out go last
        reprioritise = JSON.stringify(ordered) !== JSON.stringify(priorityOf(s.settings));
        next.priority = ordered;
      }
      q.saveSettings.run(JSON.stringify(next), s.userId);
      audit.log('settings.changed', { user: s.userId, detail: Object.keys(b).join(', '), ip });
      if (reprioritise) store.recomputeAll(s.userId, priorityOf(next));
      return send(res, 200, { ok: true });
    }

    // How each day of a month went for the three rings, for the month view.
    if (p === '/api/rings/month' && m === 'GET') {
      const s = requireSession(req);
      const today = localToday(url);
      const month = url.searchParams.get('month') || today.slice(0, 7);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > today.slice(0, 7) || month < '2000-01') throw new HttpError(400, 'Choose the month');
      const end = month === today.slice(0, 7) ? today : `${month}-31`;
      const prio = priorityOf(s.settings);
      const history = store.daily(s.userId, '0000-01-01', end, prio);
      return send(res, 200, ringsMonth({ activities: q.allActivities.all(s.userId).filter((a) => a.local_date <= end), daily: history, month, today, maxHr: maxHrOf(s)?.value ?? null, settings: s.settings, journal: journalFor(s, end, 40, history), strength: strengthDays(s.userId) }));
    }
    if (p === '/api/timeline' && m === 'GET') {
      const s = requireSession(req);
      const today = localToday(url);
      const date = url.searchParams.get('date') || today;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`))) throw new HttpError(400, 'Choose the date');
      const prio = priorityOf(s.settings);
      const all = q.allActivities.all(s.userId).filter((a) => a.local_date <= date);
      const history = store.daily(s.userId, '0000-01-01', date, prio);
      const day = history[date] || {};
      const reflections = new Map(wellbeing.reflectionsOn(s.userId, date).map((r) => [r.activity_id, r]));
      const acts = q.activitiesRange.all(s.userId, date, date).map((a) => ({ id: a.id, time: a.local_time, name: a.name, sport: a.sport, kind: a.kind, duration_s: a.duration_s, distance_m: a.distance_m, avg_hr: a.avg_hr, kcal: a.kcal, reflection: reflections.get(a.id) ? { feel: reflections.get(a.id).feel, note: reflections.get(a.id).note } : null }));
      const planned = plannedDays(s, today).filter((d) => d.date === date);
      return send(res, 200, {
        date, today,
        scores: dailyScores({ activities: all, daily: history, today: date, maxHr: maxHrOf(s)?.value ?? null, settings: s.settings, journal: journalFor(s, date, 9, history), now: date === today ? Math.floor(Date.now() / 1000) : null, strength: strengthDays(s.userId) }),
        body: Object.fromEntries(['sleep_s', 'resting_hr', 'hrv_rmssd', 'hrv_sdnn', 'steps', 'weight_kg', 'stress'].filter((k) => day[k]).map((k) => [k, day[k].value])),
        activities: acts,
        strength: diary.sessions(s.userId).filter((x) => x.date === date).map((x) => ({ id: x.id, sets: x.sets?.length ?? null })),
        pressure: wellbeing.bpDay(s.userId, date),
        journal: wellbeing.journalDay(s.userId, date),
        planned,
        timeOff: (s.settings.timeOff || []).find((x) => date >= x.from && date <= x.to) || null,
      });
    }

    if (p === '/api/weather/now' && m === 'GET') {
      const s = requireSession(req);
      if (s.settings.homeWeather !== true) return send(res, 200, { enabled: false });
      return send(res, 200, { enabled: true, weather: await places.currentWeather(s.userId) });
    }
    // What changed since this person last looked. Someone who just joined starts up to date.
    if (p === '/api/whats-new' && m === 'GET') {
      const s = requireSession(req);
      if (url.searchParams.get('all') === '1') return send(res, 200, { version: VERSION, entries: changelog.slice(0, 8) });
      if (s.settings.whatsNew === false) return send(res, 200, { version: VERSION, entries: [] });
      const seen = s.settings.seenVersion;
      const joined = db.prepare('SELECT created_at FROM users WHERE id = ?').get(s.userId)?.created_at || 0;
      if (!seen && joined > Math.floor(Date.now() / 1000) - 86400) return send(res, 200, { version: VERSION, entries: [] });
      return send(res, 200, { version: VERSION, entries: unseen(changelog, seen || '0.0.0', seen ? 2 : 1) });
    }
    // Who runs this server and how to reach them: written by an admin, shown to everyone who signs in. An admin's
    // name is listed only when that admin chose to show it.
    if (p === '/api/about' && m === 'GET') {
      const s = requireSession(req);
      const get = (k) => db.prepare('SELECT v FROM meta WHERE k = ?').get(k)?.v || '';
      const admins = db.prepare('SELECT name, settings FROM users WHERE (is_admin = 1 OR admin_local = 1) AND disabled = 0 ORDER BY id').all().map((u) => {
        let st = {}; try { st = JSON.parse(u.settings || '{}') || {}; } catch { /* none */ }
        return st.aboutShowName === true ? String(st.nickname || u.name || '').slice(0, 60) : '';
      }).filter(Boolean);
      return send(res, 200, { version: VERSION, contact: get('about_contact'), note: get('about_note'), admins, canEdit: s.isAdmin, showName: s.isAdmin ? s.settings.aboutShowName === true : undefined });
    }
    if (p === '/api/admin/about' && m === 'PUT') {
      const s = requireAdmin(req); mutating(req);
      const b = await readJson(req, 4096);
      const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
      const set = db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v');
      set.run('about_contact', clean(b.contact, 200)); set.run('about_note', clean(b.note, 1500));
      audit.log('admin.about', { actor: s.userId, detail: 'Updated the About page', ip });
      return send(res, 200, { ok: true });
    }
    // The "Get started" checklist on Today: what a new person has done, so the card can tick it off and then go away.
    if (p === '/api/getting-started' && m === 'GET') {
      const s = requireSession(req);
      const st = s.settings;
      const row = db.prepare('SELECT handle FROM users WHERE id = ?').get(s.userId);
      const steps = [
        { id: 'username', done: !!row?.handle, title: 'Choose a username', hint: 'Friends find you with it.', href: '/profile?tab=account' },
        { id: 'source', done: !!db.prepare('SELECT 1 FROM activities WHERE user_id = ? LIMIT 1').get(s.userId), title: 'Bring in your workouts', hint: 'Connect Garmin or import from Apple Health.', href: '/connections' },
        { id: 'heart', done: !!(st.birthday || st.maxHr), title: 'Add your birthday or maximum heart rate', hint: 'Heart rate zones, XP and your body age use it.', href: '/profile?tab=preferences' },
        { id: 'friend', done: friends.league(s.userId).length > 0, title: 'Add a friend', hint: 'Scan their QR code or enter their username.', href: '/friends/people' },
      ];
      return send(res, 200, { dismissed: st.startedDismissed === true, steps });
    }
    // Levels, badges, this week's quests and the friends league. Off for anyone who turned the game layer off.
    if (p === '/api/game' && m === 'GET') {
      const s = requireSession(req);
      if (s.settings.game === false) return send(res, 200, { enabled: false });
      const today = localToday(url);
      // Sessions the training plan has this week, including days already done.
      const week = mondayOf(today);
      const planned = plansFor(s.userId, s.settings, today).reduce((n, { race, plan }) => n + (race.date < week ? 0 : (plan?.weeks || []).flatMap((w) => w.days).filter((d) => d.type !== 'rest' && !d.skipped && mondayOf(d.date) === week).length), 0);
      return send(res, 200, { enabled: true, ...journey.own(s.userId, { today, planned, lite: url.searchParams.get('lite') === '1' }), league: journey.league(s.userId, today) });
    }
    if (p === '/api/weather/week' && m === 'GET') {
      const s = requireSession(req);
      if (s.settings.homeWeather !== true) return send(res, 200, { enabled: false });
      return send(res, 200, { enabled: true, days: await places.weekAhead(s.userId) });
    }
    if (p === '/api/load-cards' && m === 'GET') {
      const s = requireSession(req);
      return send(res, 200, loadCards(q.allActivities.all(s.userId), diary.sessions(s.userId), localToday(url), maxHrOf(s)?.value ?? null));
    }
    if (p === '/api/strength/muscles' && m === 'GET') {
      const s = requireSession(req);
      const today = localToday(url);
      const load = trainingLoad(q.allActivities.all(s.userId), today);
      return send(res, 200, { muscles: muscleLoad(diary.sessions(s.userId), today), cardio: load, exercises: EXERCISES });
    }
    if (p === '/api/plates' && m === 'GET') {
      requireSession(req);
      const num = (k, d) => { const v = Number(url.searchParams.get(k) ?? d); return Number.isFinite(v) ? v : d; };
      const plates = String(url.searchParams.get('plates') || '').split(',').map(Number).filter((n) => n > 0 && n <= 100).slice(0, 12);
      return send(res, 200, plateCalc(num('target', 0), num('bar', 20), plates.length ? plates : undefined) || { ok: false, side: [], left: 0, total: 0 });
    }

    if (await wellbeing.route(req, res, url, { send, requireSession, mutating, todayOf: localToday, daily: (u, t) => store.daily(u, '0000-01-01', t, priorityFor(u)), zone2: (s, date) => zone2On(s, date) })) return;

    // ?part=core is the year's figures, quick to build. ?part=extras is everything that reads the whole history
    // (today's scores, streaks, goals), so the page can show the first while the second is still being worked out.
    if (p === '/api/dashboard' && m === 'GET') {
      const user = requireSession(req);
      const year = yearParam(url);
      const part = url.searchParams.get('part');
      const today = localToday(url);
      return send(res, 200, cached(`dash|${user.userId}|${year}|${today}|${part}`, () => {
        const s = settledSettings(user.userId);
        const prio = priorityOf(s.settings);
        const out = {};
        if (part !== 'extras') {
          const activities = q.activitiesRange.all(s.userId, `${year}-01-01`, `${year}-12-31`);
          const prevActivities = q.activitiesRange.all(s.userId, `${year - 1}-01-01`, `${year - 1}-12-31`);
          const daily = store.daily(s.userId, `${year - 1}-11-01`, `${year}-12-31`, prio);
          const earlier = q.activitiesRange.all(s.userId, `${year - 2}-12-01`, `${year - 2}-12-31`);
          Object.assign(out, buildDashboard({ year, today, activities, prevActivities, daily, earlier, activityDates: q.activityDates.all(s.userId) }));
        }
        if (part !== 'core') {
          // Scores, readiness and goals only look back a few months, so they read a recent window. Streaks need
          // every date, and "On this day" only the matching dates, so those read light lists instead of every activity.
          const history = store.daily(s.userId, '0000-01-01', today, prio);
          const { stepGoal, sleepGoalH, weeklyGoal, timeOff = [] } = s.settings;
          const windowFrom = iso(dayNum(today) - 120);
          const from = windowFrom < `${today.slice(0, 4)}-01-01` ? windowFrom : `${today.slice(0, 4)}-01-01`;
          const recent = q.activitiesRange.all(s.userId, from, today);
          const recentDaily = Object.fromEntries(Object.entries(history).filter(([d]) => d >= windowFrom));
          const journal = journalFor(s, today, 9, history);
          Object.assign(out, {
            steps: stepStreak(history, stepGoal, today, timeOff),
            // With no goal of their own, sleep is followed against the usual goal once there is sleep to follow.
            sleep: dayStreak(history, 'sleep_s', sleepGoalH || Object.values(history).some((v) => v.sleep_s?.value != null) ? sleepGoalOf(s.settings) * 3600 : null, today, timeOff),
            weekly: weekStreak(q.activityDates.all(s.userId), weeklyGoal, today, timeOff),
            goals: (s.settings.goals || []).map((g) => goalProgress(g, recent, today)),
            weight: weightTrend(history, s.settings.weightGoalKg, today),
            readiness: readiness(recent, recentDaily, today, journal?.[iso(dayNum(today) - 1)] || null),
            scores: (() => { const sc = dailyScores({ activities: recent, daily: recentDaily, today, maxHr: maxHrOf(s)?.value ?? null, settings: s.settings, journal, now: Math.floor(Date.now() / 1000), strength: strengthDays(s.userId) }); journey.recordRings(s.userId, sc.rings.week); return sc; })(),
            onThisDay: onThisDay(q.sameDay.all(s.userId, today.slice(5), today), history, today),
            review: reviewWindow(year, today),
          });
        }
        return out;
      }));
    }

    if (p === '/api/wrapped' && m === 'GET') {
      const s = requireSession(req);
      const year = yearParam(url);
      if (!reviewAllowed(year, localToday(url), reviewWindow)) throw new HttpError(403, 'A year in review opens on December 15 of that year');
      const activities = q.activitiesRange.all(s.userId, `${year}-01-01`, `${year}-12-31`);
      const prevActivities = q.activitiesRange.all(s.userId, `${year - 1}-01-01`, `${year - 1}-12-31`);
      const daily = store.daily(s.userId, `${year}-01-01`, `${year}-12-31`, priorityOf(s.settings));
      const earlierRuns = q.runsBefore.all(s.userId, `${year}-01-01`, RACE_MIN_M);
      const w = buildWrapped({ year, today: localToday(url), activities, prevActivities, earlierRuns, daily });
      if (s.settings.storyBody === false && w.body) w.body = {};
      if (w.races && s.settings.records?.length) w.races = withOwnRaces(w.races, matchRecords(s.settings.records, activities, diary.sessions(s.userId)), year);
      return send(res, 200, { name: s.settings.nickname || s.name, ...w });
    }

    if (p === '/api/activities' && m === 'GET') {
      const s = requireSession(req);
      const year = yearParam(url);
      const sport = (url.searchParams.get('sport') || '').slice(0, 20);
      const src = sourcePair(url.searchParams.get('source') || '');
      const tag = tagParam(url);
      const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 50));
      const offset = Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0));
      // With month=1..12, only that month of the year: the Activity list shows a month a page.
      const month = url.searchParams.get('month');
      if (month !== null && !(Number.isInteger(Number(month)) && Number(month) >= 1 && Number(month) <= 12)) throw new HttpError(400, 'Invalid month');
      const mm = month === null ? null : String(Number(month)).padStart(2, '0');
      const [from, to] = mm ? [`${year}-${mm}-01`, `${year}-${mm}-31`] : [`${year}-01-01`, `${year}-12-31`];
      const filters = [sport, sport, sport, ...src.flatMap((x) => [x, x]), tag, tag];
      const items = q.activitiesPage.all(s.userId, from, to, ...filters, limit, offset);
      if (!mm) return send(res, 200, { items });
      // How many workouts each month of the year holds with these filters, so the pages can skip empty months.
      const months = Object.fromEntries(q.activityMonths.all(s.userId, `${year}-01-01`, `${year}-12-31`, ...filters).map((r) => [r.m, r.n]));
      return send(res, 200, { items, months });
    }

    if (p === '/api/range' && m === 'GET') {
      const s = requireSession(req);
      const today = localToday(url);
      const all = q.allActivities.all(s.userId);
      const first = all.reduce((x, a) => (!x || a.local_date < x ? a.local_date : x), null);
      const r = parseRange(url.searchParams.get('from'), url.searchParams.get('to'), today, first);
      if (r.error) throw new HttpError(400, r.error);
      return send(res, 200, { ...rangeReview(all, r.from, r.to, today, url.searchParams.get('unit')), trimmed: r.trimmed });
    }

    // Body age at the end of each week for the last year, worked out the same way as today's, from what was known then.
    if (p === '/api/body-age/history' && m === 'GET') {
      const user = requireSession(req);
      const today = localToday(url);
      return send(res, 200, cached(`bodyage|${user.userId}|${today}`, () => {
        const s = settledSettings(user.userId);
        const t = dayNum(today);
        const first = iso(t - 52 * 7 - 120);
        const daily = store.daily(s.userId, first, today, priorityOf(s.settings));
        const activities = q.activitiesRange.all(s.userId, first, today);
        const points = [];
        for (let w = 52; w >= 0; w--) {
          const day = iso(t - w * 7);
          const r = biologicalAge({ birthYear: s.settings.birthYear, birthday: s.settings.birthday, sex: s.settings.sex, heightCm: s.settings.heightCm, daily, activities, today: day });
          if (r) points.push({ date: day, bioAge: r.bioAge, age: r.age });
        }
        return { points };
      }));
    }

    // Recovery, strain, sleep, stress and energy for each of the last 90 days, for the charts in the score popups.
    if (p === '/api/scores/history' && m === 'GET') {
      const user = requireSession(req);
      const today = localToday(url);
      return send(res, 200, cached(`scorehist|${user.userId}|${today}`, () => {
        const s = settledSettings(user.userId);
        const first = iso(dayNum(today) - 90 - 40);
        const daily = store.daily(s.userId, first, today, priorityOf(s.settings));
        const activities = q.activitiesRange.all(s.userId, first, today);
        const journal = journalFor(s, today, 135, daily);
        // The evening before a morning's score: what was logged then, to show on the charts.
        const labelOf = new Map(HABITS.map((x) => [x.key, x.label]));
        const marks = {};
        for (const [date, habits] of Object.entries(journal || {})) {
          const names = Object.entries(habits).filter(([k, v]) => v && labelOf.has(k) && NUDGING.includes(k) && !(typeof v === 'number' && k === 'water' && v < 8)).map(([k, v]) => (v === true ? labelOf.get(k) : `${labelOf.get(k)} ${v}`));
          if (names.length) marks[iso(dayNum(date) + 1)] = names;
        }
        return { days: scoreHistory({ activities, daily, today, maxHr: maxHrOf(s)?.value ?? null, goalH: sleepGoalOf(s.settings), days: 90, journal }), marks: journal ? marks : {} };
      }));
    }

    // Food eaten per day, the estimated burn, and the longest runs with what was eaten around them.
    if (p === '/api/nutrition' && m === 'GET') {
      const s = requireSession(req);
      const today = localToday(url);
      const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 90, 7), 3650);
      const from = iso(dayNum(today) - Math.max(days, 200));
      const daily = store.daily(s.userId, from, today, priorityOf(s.settings));
      const activities = q.activitiesRange.all(s.userId, from, today);
      const profile = { birthday: s.settings.birthday, birthYear: s.settings.birthYear, sex: s.settings.sex, heightCm: s.settings.heightCm };
      const out = nutritionDays({ daily, activities, profile, today, days });
      const hasFood = out.days.some((d) => d.intake_kcal !== null);
      const sg = s.settings;
      return send(res, 200, { ...out, hasFood, goals: { calorieGoal: sg.calorieGoal ?? null, proteinGoalG: sg.proteinGoalG ?? null, carbsGoalG: sg.carbsGoalG ?? null, fatGoalG: sg.fatGoalG ?? null }, fueling: fueling({ daily, activities, today, weightKg: out.weightKg }) });
    }

    if (p === '/api/history' && m === 'GET') {
      const s = requireSession(req);
      const metric = url.searchParams.get('metric') || 'steps';
      if (!HISTORY_METRICS.includes(metric)) throw new HttpError(400, 'Unknown metric');
      const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 60, 7), 3650);
      const from = new Date(Date.now() - (days - 1) * 86400_000).toISOString().slice(0, 10);
      return send(res, 200, { metric, days: metricHistory(q.historyDaily.all(s.userId, metric, from), priorityFor(s.userId)) });
    }

    if (p === '/api/sync-health' && m === 'GET') {
      const s = requireSession(req);
      const today = localToday(url);
      const from = new Date(Date.parse(today) - 60 * 86400_000).toISOString().slice(0, 10);
      const activitySources = db.prepare('SELECT source, MAX(updated_at) AS at FROM activity_sources WHERE user_id = ? GROUP BY source').all(s.userId);
      return send(res, 200, { today, metrics: syncHealth(q.recentDaily.all(s.userId, from), today, HISTORY_METRICS), activities: activitySources });
    }
    if (p === '/api/recap' && m === 'GET') {
      const user = requireSession(req);
      const today = localToday(url);
      return send(res, 200, cached(`recap|${user.userId}|${today}`, () => {
        const from = new Date(Date.parse(today) - 40 * 86400_000).toISOString().slice(0, 10);
        const daily = store.daily(user.userId, from, today, priorityFor(user.userId));
        return { recap: weeklyRecap(q.allActivities.all(user.userId), today), wellness: wellnessCheck(daily, today) };
      }));
    }
    if (p === '/api/predict' && m === 'GET') {
      const s = requireSession(req);
      const activities = q.allActivities.all(s.userId);
      return send(res, 200, { predictions: predictRaces(activities, localToday(url)), history: prHistory(activities) });
    }
    if (p === '/api/trends' && m === 'GET') {
      const s = requireSession(req);
      const activities = q.allActivities.all(s.userId);
      const daily = store.daily(s.userId, '1990-01-01', localToday(url), priorityFor(s.userId));
      const today = localToday(url);
      const habits = habitRunEffects(activities, wellbeing.habitMap(s.userId, iso(dayNum(today) - 400), today, daily), HABITS);
      return send(res, 200, { efficiency: efficiencyTrend(activities), sleep: sleepVsRunning(activities, daily), habits });
    }
    if (p === '/api/zones-weekly' && m === 'GET') {
      const s = requireSession(req);
      const today = localToday(url);
      const max = maxHrOf(s);
      if (!max) return send(res, 200, { max: null, weeks: [] });
      const from = new Date(Date.parse(today) - 12 * 7 * 86400_000).toISOString().slice(0, 10);
      const rows = histRows.all(s.userId, from).map((r) => ({ date: r.date, points: JSON.parse(r.hr_hist) }));
      return send(res, 200, { max, weeks: zonesByWeek(rows, max.value, today, 12, zonesFromHist) });
    }
    if (p === '/api/baselines' && m === 'GET') {
      const s = requireSession(req);
      const today = localToday(url);
      const from = new Date(Date.parse(today) - 150 * 86400_000).toISOString().slice(0, 10);
      return send(res, 200, baselines(store.daily(s.userId, from, today, priorityFor(s.userId)), q.allActivities.all(s.userId), today));
    }
    if (p === '/api/routes' && m === 'GET') {
      const s = requireSession(req);
      const rows = db.prepare(`SELECT a.id, a.sport, a.name, a.local_date, a.distance_m, a.duration_s, json_extract(t.points, '$[0][1]') AS lat, json_extract(t.points, '$[0][2]') AS lon
        FROM activity_tracks t JOIN activities a ON a.id = t.activity_id WHERE t.user_id = ? AND a.hidden = 0 AND a.sport IN ('run', 'ride', 'walk', 'hike')`).all(s.userId);
      return send(res, 200, { routes: routeGroups(rows) });
    }
    if (p === '/api/tags' && m === 'GET') {
      const s = requireSession(req);
      const counts = {};
      for (const r of q.tagRows.all(s.userId)) for (const t of r.tags.split(',')) counts[t] = (counts[t] || 0) + 1;
      return send(res, 200, { tags: Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([tag, n]) => ({ tag, n })) });
    }
    if (p === '/api/export/activities.csv' && m === 'GET') {
      const s = requireSession(req);
      return send(res, 200, csvOf(q.allActivities.all(s.userId), s.settings.units === 'km' ? 'km' : 'mi'), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="voyageur-activities.csv"' });
    }
    const gpx = p.match(/^\/api\/activities\/(\d{1,12})\/gpx$/);
    if (gpx && m === 'GET') {
      const found = store.activity(requireSession(req).userId, Number(gpx[1])) || (() => { throw new HttpError(404, 'Activity not found'); })();
      if (!found.track || !found.track.points.some(hasPosition)) throw new HttpError(404, 'This activity has no route');
      return send(res, 200, gpxOf(found.activity, found.track.points), { 'Content-Type': 'application/gpx+xml; charset=utf-8', 'Content-Disposition': `attachment; filename="voyageur-${found.activity.id}.gpx"` });
    }

    if (p === '/api/search' && m === 'GET') {
      const s = requireSession(req);
      // The filters on the list apply to search results too.
      const sportF = (url.searchParams.get('sport') || '').slice(0, 20);
      const srcF = sourcePair(url.searchParams.get('source') || '').filter(Boolean);
      const tagF = tagParam(url);
      const hasTag = (a) => String(a.tags || '').toLowerCase().split(',').map((t) => t.trim()).includes(tagF);
      const items = searchActivities(q.allActivities.all(s.userId), url.searchParams.get('q') || '', { filter: (a) => (!sportF || a.sport === sportF || `${a.sport}:${a.kind || ''}` === sportF)
          && srcF.every((x) => String(a.sources || '').includes(x)) && (!tagF || hasTag(a)) }).map((a) => ({ id: a.id, start_utc: a.start_utc, local_date: a.local_date, local_time: a.local_time, sport: a.sport, kind: a.kind, sport_raw: a.sport_raw, name: a.name, duration_s: a.duration_s, distance_m: a.distance_m, elevation_m: a.elevation_m, avg_hr: a.avg_hr, kcal: a.kcal, sources: a.sources }));
      return send(res, 200, { items });
    }

    if (p === '/api/shoes' && m === 'GET') {
      const s = requireSession(req);
      return send(res, 200, { shoes: shoeMileage(s.settings.shoes || [], q.allActivities.all(s.userId)) });
    }

    if (p === '/api/shoes' && m === 'PUT') {
      const s = mutating(req);
      const b = await readJson(req, 16 * 1024);
      let shoes;
      try { shoes = parseShoes(b.shoes); } catch (e) { throw new HttpError(400, e.message); }
      s.settings = { ...s.settings, shoes };
      q.saveSettings.run(JSON.stringify(s.settings), s.userId);
      return send(res, 200, { shoes: shoeMileage(s.settings.shoes, q.allActivities.all(s.userId)) });
    }

    if (p === '/api/filters' && m === 'GET') return send(res, 200, { filters: requireSession(req).settings.savedFilters || [] });
    if (p === '/api/filters' && m === 'PUT') {
      const s = mutating(req);
      const b = await readJson(req, 8 * 1024);
      let savedFilters;
      try { savedFilters = parseFilters(b.filters); } catch (e) { throw new HttpError(400, e.message); }
      s.settings = { ...s.settings, savedFilters };
      q.saveSettings.run(JSON.stringify(s.settings), s.userId);
      return send(res, 200, { filters: savedFilters });
    }

    if (p === '/api/progress' && m === 'GET') {
      const s = requireSession(req);
      const today = localToday(url);
      const activities = q.allActivities.all(s.userId);
      const from = new Date(Date.now() - 100 * 86400_000).toISOString().slice(0, 10);
      const stamped = stampRaces(s.settings.races || [], today);
      if (stamped.changed) { s.settings = { ...s.settings, races: stamped.races }; q.saveSettings.run(JSON.stringify(s.settings), s.userId); }
      return send(res, 200, {
        goals: (s.settings.goals || []).map((g) => goalProgress(g, activities, today)),
        races: racePlans(stamped.races, activities, today).map((r) => ({ ...r, plan: trainingPlan(r, activities, today, { units: s.settings.units, timeOff: s.settings.timeOff || [], others: stamped.races, shoes: s.settings.shoes || [], wellness: wellnessFor(s.userId, today), lifts: diary.strength(s.userId).sessions.map((x) => x.date) }) })),
        load: trainingLoad(activities, today),
        ready: (() => { const dm = store.daily(s.userId, '0000-01-01', today, priorityOf(s.settings)); const jn = journalFor(s, today, 2, dm); const r = readiness(activities, dm, today, jn?.[iso(dayNum(today) - 1)] || null); return r && !r.pending ? { score: r.score, level: r.level } : null; })(),
        recovery: recoveryWeeks(activities, store.daily(s.userId, from, today, priorityOf(s.settings)), today),
        timeOff: s.settings.timeOff || [],
        // The workouts-a-week goal, with this week's count and the weekly streak, for the Goals card.
        weekly: weekStreak(activities, s.settings.weeklyGoal, today, s.settings.timeOff || []),
        fitness: fitnessSeries(activities, today, maxHrOf(s)?.value),
        weight: weightTrend(store.daily(s.userId, '0000-01-01', today, priorityOf(s.settings)), s.settings.weightGoalKg, today),
        zones: zonesSince(s, activities, new Date(Date.now() - 28 * 86400_000).toISOString().slice(0, 10)),
      });
    }
    if (p === '/api/records' && m === 'GET') {
      const s = requireSession(req);
      const activities = q.allActivities.all(s.userId);
      const own = matchRecords(s.settings.records || [], activities, diary.sessions(s.userId));
      return send(res, 200, { ...withOwnRecords(allTimeRecords(activities), diary.lifts(s.userId, activities), own), achievements: achievements(activities, s.settings.units === 'km' ? 'km' : 'mi') });
    }
    if (p === '/api/goals' && m === 'GET') {
      const s = requireSession(req);
      const { stepGoal = null, sleepGoalH = null, weeklyGoal = null, weightGoalKg = null, moveGoalMin = null, calorieGoal = null, proteinGoalG = null, carbsGoalG = null, fatGoalG = null, goals = [] } = s.settings;
      const activities = q.allActivities.all(s.userId);
      return send(res, 200, { stepGoal, sleepGoalH, weeklyGoal, weightGoalKg, moveGoalMin, calorieGoal, proteinGoalG, carbsGoalG, fatGoalG, goals: goals.map((g) => goalProgress(g, activities, localToday(url))) });
    }
    // Resting heart rate, HRV and sleep today against your own usual range over the last 30 days.
    if (p === '/api/monitor' && m === 'GET') {
      const s = requireSession(req);
      const today = localToday(url);
      const t = dayNum(today);
      const daily = store.daily(s.userId, iso(t - 40), today, priorityOf(s.settings));
      const one = (key, label, unit, metrics, worseWhen) => {
        const metric = metrics.find((mm) => daily[today]?.[mm]?.value != null);
        if (!metric) return null;
        const value = daily[today][metric].value;
        const before = Array.from({ length: 30 }, (_, i) => daily[iso(t - 1 - i)]?.[metric]?.value).filter((v) => v != null);
        if (before.length < 7) return { key, label, unit, value, status: null };
        const mean = before.reduce((a, b) => a + b, 0) / before.length;
        const sd = Math.max(Math.sqrt(before.reduce((a, b) => a + (b - mean) ** 2, 0) / before.length), Math.abs(mean) * 0.04);
        const z = (value - mean) / sd;
        return { key, label, unit, value, mean, low: mean - sd, high: mean + sd, z: Math.max(-2, Math.min(2, z)), status: Math.abs(z) <= 1 ? 'normal' : z < 0 ? 'lower' : 'higher', worse: Math.abs(z) > 1 && ((z > 0) === (worseWhen === 'higher')) };
      };
      return send(res, 200, { items: [one('resting_hr', 'RHR', 'bpm', ['resting_hr'], 'higher'), one('hrv', 'HRV', 'ms', ['hrv_rmssd', 'hrv_sdnn'], 'lower'), one('sleep', 'Sleep', 'h', ['sleep_s'], 'lower')].filter(Boolean) });
    }
    if (p === '/api/own-records' && m === 'GET') {
      const s = requireSession(req);
      return send(res, 200, { records: matchRecords(s.settings.records || [], q.allActivities.all(s.userId), diary.sessions(s.userId)) });
    }
    if (p === '/api/own-records' && m === 'PUT') {
      const s = mutating(req);
      const records = parseOwnRecords((await readJson(req, 16384)).records);
      q.saveSettings.run(JSON.stringify({ ...s.settings, records }), s.userId);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/time-off' && m === 'PUT') {
      const s = mutating(req);
      const timeOff = parseTimeOff((await readJson(req, 64 * 1024)).timeOff);
      q.saveSettings.run(JSON.stringify({ ...s.settings, timeOff }), s.userId);
      return send(res, 200, { ok: true });
    }
    if ((p === '/api/goals' || p === '/api/races') && m === 'PUT') {
      const s = mutating(req);
      const b = await readJson(req, 16384);
      const next = p === '/api/goals' ? { goals: parseGoals(b.goals) } : { races: parseRaces(b.races) };
      q.saveSettings.run(JSON.stringify({ ...s.settings, ...next }), s.userId);
      return send(res, 200, { ok: true });
    }

    if (p === '/api/calendar' && m === 'GET') {
      const s = requireSession(req);
      const year = yearParam(url);
      return send(res, 200, { year, items: q.calendar.all(s.userId, `${year}-01-01`, `${year}-12-31`), timeOff: s.settings.timeOff || [], planned: plannedDays(s, localToday(url)).filter((d) => d.date.startsWith(`${year}-`)) });
    }

    if (p === '/api/activities' && m === 'POST') {
      const s = mutating(req);
      const { rec, extra } = parseNewActivity(await readJson(req, 8192));
      const id = store.addManual(s.userId, rec, extra, priorityOf(s.settings));
      return send(res, 201, { id });
    }
    if (p === '/api/activities/bulk' && m === 'POST') {
      const s = mutating(req);
      const b = await readJson(req, 8192);
      const ids = Array.isArray(b?.ids) ? [...new Set(b.ids.map(Number))].filter((n) => Number.isInteger(n) && n > 0) : [];
      if (!ids.length || ids.length > 500 || ids.length !== b.ids.length) throw new HttpError(400, 'Choose between 1 and 500 activities');
      if (b.action === 'type') {
        // Sets the sport (and kind) of every chosen activity; it survives later syncs like any other edit.
        const c = parseChanges({ sport: b.sport, kind: b.kind ?? null });
        if (!c.sport) throw new HttpError(400, 'Choose a sport');
        const priority = priorityOf(s.settings);
        return send(res, 200, { changed: ids.reduce((n, id) => n + (store.edit(s.userId, id, { sport: c.sport, kind: c.kind }, priority) ? 1 : 0), 0) });
      }
      if (b.action === 'merge') {
        const r = store.merge(s.userId, ids, priorityOf(s.settings));
        if (!r) throw new HttpError(400, 'Choose between 2 and 6 of your own activities to put together');
        return send(res, 200, { changed: r.merged + 1, id: r.id });
      }
      if (b.action !== 'remove' && b.action !== 'restore') throw new HttpError(400, 'Unknown action');
      return send(res, 200, { changed: store.setHiddenMany(s.userId, ids, b.action === 'remove') });
    }
    const priv = p.match(/^\/api\/activities\/(\d{1,12})\/privacy$/);
    if (priv && m === 'POST') {
      const s = mutating(req);
      const b = await readJson(req, 256);
      if (!store.setPrivate(s.userId, Number(priv[1]), b?.private === true)) throw new HttpError(404, 'Activity not found');
      return send(res, 200, { ok: true, private: b?.private === true });
    }
    if (p === '/api/activities/removed' && m === 'GET') {
      const s = requireSession(req);
      return send(res, 200, { items: q.removed.all(s.userId) });
    }
    const extra = p.match(/^\/api\/activities\/(\d{1,12})\/(related|weather)$/);
    if (extra && extra[2] === 'related' && m === 'GET') return send(res, 200, places.related(requireSession(req).userId, Number(extra[1])));
    if (extra && extra[2] === 'weather' && m === 'POST') {
      const s = mutating(req);
      if (!limits.manualSync.take(`wx${s.userId}`)) throw new HttpError(429, 'Too many weather lookups. Try again later.');
      return send(res, 200, await places.fetchWeather(s.userId, Number(extra[1])));
    }
    // Calendar apps and widgets cannot sign in, so each has its own secret that can only read these summaries.
    if (p === '/api/feed' && m === 'GET') return send(res, 200, feed.feed(requireSession(req).userId, url.searchParams.get('before'), String(url.searchParams.get('sport') || '').slice(0, 20)));
    const friendWorkout = /^\/api\/feed\/(\d{1,12})$/.exec(p);
    if (friendWorkout && m === 'GET') return send(res, 200, feed.one(requireSession(req).userId, Number(friendWorkout[1])));
    if (p === '/api/activities/sketches' && m === 'GET') {
      const s = requireSession(req);
      const ids = String(url.searchParams.get('ids') || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
      if (ids.length > 100) throw new HttpError(400, 'Ask for at most 100 workouts at a time');
      return send(res, 200, feed.sketches(s.userId, [...new Set(ids)]));
    }
    if (p === '/api/activities/cards' && m === 'GET') {
      const s = requireSession(req);
      const offset = Math.max(0, Math.min(100000, Number(url.searchParams.get('offset')) || 0));
      return send(res, 200, feed.own(s.userId, yearParam(url), String(url.searchParams.get('sport') || ''), Math.trunc(offset), url.searchParams.get('source') || '', tagParam(url), Math.max(1, Math.min(50, Math.trunc(Number(url.searchParams.get('per'))) || 12))));
    }
    // The small panels beside the activity list: this week, your streak, the latest workout, goals and the plan.
    if (p === '/api/side' && m === 'GET') {
      const user = requireSession(req);
      const today = localToday(url);
      return send(res, 200, cached(`side|${user.userId}|${today}`, () => {
        const s = settledSettings(user.userId);
        const all = q.allActivities.all(s.userId);
        const mon = dayNum(today) - ((dayNum(today) + 3) % 7);
        const week = all.filter((a) => dayNum(a.local_date) >= mon);
        const latest = all.at(-1);
        const stamped = stampRaces(s.settings.races || [], today).races;
        const next = stamped.map((r, n) => ({ r, n })).filter((x) => x.r.date >= today).sort((a, b) => a.r.date.localeCompare(b.r.date))[0];
        const plan = next ? trainingPlan(next.r, all, today, { units: s.settings.units }) : null;
        const days = plan?.weeks.flatMap((w) => w.days).filter((d) => d.type !== 'rest') || [];
        const inWeek = days.filter((d) => dayNum(d.date) >= mon && dayNum(d.date) < mon + 7);
        return {
          week: { distance_m: week.reduce((t, a) => t + (a.distance_m || 0), 0), duration_s: week.reduce((t, a) => t + (a.duration_s || 0), 0), sessions: week.length },
          streak: weekStreak(all, s.settings.weeklyGoal, today, s.settings.timeOff || []),
          latest: latest && { id: latest.id, name: latest.name, sport: latest.sport, local_date: latest.local_date, distance_m: latest.distance_m, duration_s: latest.duration_s },
          goals: (s.settings.goals || []).slice(0, 3).map((g) => goalProgress(g, all, today)),
          plan: next && { name: next.r.name, date: next.r.date, daysLeft: dayNum(next.r.date) - dayNum(today), today: days.filter((d) => d.date === today), week: inWeek.map(({ date, type, title, status, distance_m }) => ({ date, type, title, status, distance_m })) },
        };
      }));
    }
    if (p === '/api/races/plan' && m === 'POST') {
      const s = mutating(req);
      const b = await readJson(req, 65536);
      const races = stampRaces(s.settings.races || [], localToday(url)).races;
      const n = Number(b.n);
      if (!Number.isInteger(n) || !races[n]) throw new HttpError(404, 'Race not found');
      const today = localToday(url);
      const out = editPlan(races[n], b, { activities: q.allActivities.all(s.userId), today, units: s.settings.units });
      if (!b.preview) q.saveSettings.run(JSON.stringify({ ...s.settings, races: races.map((r, i) => (i === n ? out.race : r)) }), s.userId);
      return send(res, 200, { before: out.before, after: out.after, rebuilt: out.rebuilt, saved: !b.preview });
    }
    if (p === '/api/races/calendar.ics' && m === 'GET') {
      const s = requireSession(req);
      const n = Number(url.searchParams.get('race'));
      const today = localToday(url);
      const found = plansFor(s.userId, s.settings, today).find((x) => x.race.n === n);
      if (!found) throw new HttpError(404, 'Race not found');
      const { race, plan } = found;
      return send(res, 200, calendarFeed(planEvents(s.userId, race, plan, today), `${today.replaceAll('-', '')}T000000Z`), { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="voyageur-training-plan.ics"' });
    }
    if (p === '/api/races/workout.fit' && m === 'GET') {
      const s = requireSession(req);
      const today = localToday(url);
      const found = plansFor(s.userId, s.settings, today).find((x) => x.race.n === Number(url.searchParams.get('race')));
      if (!found?.plan) throw new HttpError(404, 'Race not found');
      const { race, plan } = found;
      const day = plan?.weeks.flatMap((w) => w.days).find((d) => d.date === url.searchParams.get('date'));
      const steps = day && workoutSteps(day, plan.paces);
      if (!steps) throw new HttpError(404, 'There is no run planned that day');
      const file = encodeWorkout(day.title.replace(/[^A-Za-z0-9 ]/g, '').trim() || 'Run', steps);
      return send(res, 200, file, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="voyageur-${day.date}.fit"` });
    }
    const sharedPage = p.match(/^\/s\/([A-Za-z0-9_-]{32})$/);
    if (sharedPage && m === 'GET') {
      if (!limits.ingest.take(`share${ip}`)) throw new HttpError(429, 'Too many requests');
      const page = share.html(sharedPage[1]);
      if (!page) throw new HttpError(404, 'Not found');
      return send(res, 200, page, { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'no-referrer' });
    }
    const shareApi = p.match(/^\/api\/activities\/(\d{1,12})\/share$/);
    if (shareApi) {
      const id = Number(shareApi[1]);
      if (m === 'GET') { const s = requireSession(req); return send(res, 200, { path: share.path(s.userId, id) }); }
      if (m === 'POST') { const s = mutating(req); let path; try { path = share.create(s.userId, id); } catch { throw new HttpError(404, 'Activity not found'); } return send(res, 200, { path }); }
      if (m === 'DELETE') { const s = mutating(req); share.revoke(s.userId, id); return send(res, 200, { path: null }); }
    }
    const subscribed = p.match(/^\/feed\/([A-Za-z0-9_-]{32})\.ics$/);
    if (subscribed && m === 'GET') {
      if (!limits.ingest.take(`feed${ip}`)) throw new HttpError(429, 'Too many requests');
      const text = phone.calendar(subscribed[1]);
      if (!text) throw new HttpError(404, 'Not found');
      return send(res, 200, text, { 'Content-Type': 'text/calendar; charset=utf-8' });
    }
    if (p === '/api/widget' && m === 'GET') {
      if (!limits.ingest.take(`widget${ip}`)) throw new HttpError(429, 'Too many requests');
      const data = phone.widget(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''), localToday(url));
      if (!data) throw new HttpError(401, 'Unknown widget key');
      return send(res, 200, data);
    }
    if (p === '/api/phone' && m === 'GET') { const s = requireSession(req); return send(res, 200, { ...phone.status(s.userId, s.settings), publicKey: phone.publicKey() }); }
    if (p === '/api/phone/subscribe' && (m === 'POST' || m === 'DELETE')) {
      const s = mutating(req);
      const b = await readJson(req, 4096);
      if (m === 'POST') phone.subscribe(s.userId, b); else phone.unsubscribe(s.userId, b.endpoint);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/phone/test' && m === 'POST') {
      const s = mutating(req);
      if (!limits.manualSync.take(`push${s.userId}`)) throw new HttpError(429, 'Too many tests. Try again later.');
      return send(res, 200, { sent: await phone.notify(s.userId, { title: 'Voyageur', body: 'Reminders are working.' }) });
    }
    const key = p.match(/^\/api\/phone\/feeds\/(calendar|widget)$/);
    if (key && (m === 'POST' || m === 'DELETE')) {
      const s = mutating(req);
      if (m === 'DELETE') { phone.removeFeed(s.userId, key[1]); return send(res, 200, { ok: true }); }
      return send(res, 201, { token: phone.createFeed(s.userId, key[1]) });
    }
    if (p === '/api/strength' && m === 'GET') return send(res, 200, diary.strength(requireSession(req).userId));
    if (p === '/api/strength' && m === 'POST') { const s = mutating(req); return send(res, 201, { id: diary.addSession(s.userId, await readJson(req, 32 * 1024)) }); }
    if (p === '/api/strength/rename' && m === 'POST') { const s = mutating(req); diary.rename(s.userId, await readJson(req, 1024)); return send(res, 200, { ok: true }); }
    const lift = p.match(/^\/api\/strength\/(\d{1,12})$/);
    if (lift && m === 'PUT') { const s = mutating(req); diary.editSession(s.userId, Number(lift[1]), await readJson(req, 32 * 1024)); return send(res, 200, { ok: true }); }
    if (lift && m === 'DELETE') { diary.removeSession(mutating(req).userId, Number(lift[1])); return send(res, 200, { ok: true }); }
    // A profile picture: your own and your friends' only.
    if (p === '/api/avatar' && m === 'PUT') {
      const s = mutating(req);
      const b = await readJson(req, 300_000);
      const data = stripJpeg(Buffer.from(String(b.jpeg || ''), 'base64'));
      if (data.length > 150_000) throw new HttpError(400, 'That picture is too large');
      q.setAvatar.run(s.userId, data, Math.floor(Date.now() / 1000));
      return send(res, 200, { ok: true });
    }
    if (p === '/api/avatar' && m === 'DELETE') { q.delAvatar.run(mutating(req).userId); return send(res, 200, { ok: true }); }
    const avatar = p.match(/^\/api\/avatar\/(\d{1,12})$/);
    if (avatar && m === 'GET') {
      const s = requireSession(req);
      const id = Number(avatar[1]);
      const row = id === s.userId || friends.areFriends(s.userId, id) ? q.getAvatar.get(id) : null;
      if (!row) return send(res, 204, '');
      return send(res, 200, Buffer.from(row.data), { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=300' });
    }
    const upload = p.match(/^\/api\/activities\/(\d{1,12})\/photos$/);
    if (upload && m === 'POST') { const s = mutating(req); const b = await readJson(req, 1_300_000); return send(res, 201, { token: diary.addPhoto(s.userId, Number(upload[1]), b.jpeg) }); }
    const photo = p.match(/^\/api\/photos\/([0-9a-f-]{36})$/);
    if (photo && m === 'GET') return send(res, 200, Buffer.from(feed.photo(requireSession(req).userId, photo[1])), { 'Content-Type': 'image/jpeg' });
    if (photo && m === 'DELETE') { diary.removePhoto(mutating(req).userId, photo[1]); return send(res, 200, { ok: true }); }
    if (p === '/api/heatmap' && m === 'GET') return send(res, 200, { tracks: places.heatmap(requireSession(req).userId) });
    // Your own routes for one year, thinned, for the Map page. Removed workouts are left out; private ones are still yours.
    if (p === '/api/activities/map' && m === 'GET') return send(res, 200, places.yearMap(requireSession(req).userId, yearParam(url)));
    if (p === '/api/segments' && m === 'GET') return send(res, 200, { items: places.segments(requireSession(req).userId) });
    if (p === '/api/segments' && m === 'POST') { const s = mutating(req); return send(res, 201, { id: places.addSegment(s.userId, await readJson(req, 2048)) }); }
    const seg = p.match(/^\/api\/segments\/(\d{1,12})$/);
    if (seg && m === 'DELETE') { places.removeSegment(mutating(req).userId, Number(seg[1])); return send(res, 200, { ok: true }); }
    const splitOne = p.match(/^\/api\/activities\/(\d{1,12})\/recordings\/(\d{1,12})\/split$/);
    if (splitOne && m === 'POST') {
      const s = mutating(req);
      const done = store.splitRecording(s.userId, Number(splitOne[1]), Number(splitOne[2]), priorityOf(s.settings));
      if (!done) throw new HttpError(400, 'That recording is the only one in this activity');
      return send(res, 200, done);
    }
    const one = p.match(/^\/api\/activities\/(\d{1,12})\/recordings\/(\d{1,12})$/);
    if (one && m === 'DELETE') {
      const s = mutating(req);
      const done = store.removeRecording(s.userId, Number(one[1]), Number(one[2]), priorityOf(s.settings));
      if (!done) throw new HttpError(404, 'Recording not found');
      return send(res, 200, done);
    }
    const am = p.match(/^\/api\/activities\/(\d{1,12})(\/restore)?$/);
    if (am) {
      const id = Number(am[1]);
      const missing = () => { throw new HttpError(404, 'Activity not found'); };
      if (!am[2] && m === 'GET') {
        const s = requireSession(req);
        const found = store.activity(s.userId, id) || missing();
        const max = found.track ? maxHrOf(s) : null;
        // Recovery is only worked out for the last couple of weeks, where the readings still say something.
        const today = localToday(url);
        let recovery = null;
        if (found.activity.local_date >= iso(dayNum(today) - 14) && found.activity.local_date <= today) {
          const history = store.daily(s.userId, iso(dayNum(found.activity.local_date) - 1), today, priorityOf(s.settings));
          recovery = workoutRecovery(found.activity, { daily: history, journal: journalFor(s, today, 16, history), today, now: Math.floor(Date.now() / 1000), maxHr: maxHrOf(s)?.value ?? null, goalH: sleepGoalOf(s.settings) });
        }
        return send(res, 200, { ...found, recovery, weather: places.storedWeather(s.userId, id), heat: heatPace(found.activity, places.storedWeather(s.userId, id)), photos: diary.photos(s.userId, id), lifting: diary.forActivity(s.userId, id), zones: max && found.track.points.some((x) => x[5]) ? { max, seconds: zoneSeconds(found.track.points, max.value) } : null });
      }
      if (!am[2] && m === 'PUT') {
        const s = mutating(req);
        if (!store.edit(s.userId, id, parseChanges(await readJson(req, 8192)), priorityOf(s.settings))) missing();
        return send(res, 200, { ok: true });
      }
      if ((!am[2] && m === 'DELETE') || (am[2] && m === 'POST')) {
        const s = mutating(req);
        if (!store.setHidden(s.userId, id, m === 'DELETE')) missing();
        return send(res, 200, { ok: true });
      }
    }

    if (p === '/api/shortcut-link' && m === 'GET') {
      requireSession(req);
      return send(res, 200, { url: q.metaGet.get('shortcut_url')?.v || DEFAULT_SHORTCUT_URL, bpUrl: BP_SHORTCUT_URL, nutritionUrl: NUTRITION_SHORTCUT_URL });
    }

    if (p === '/api/admin/shortcut-link' && m === 'PUT') {
      const s = requireAdmin(req, { mutate: true });
      const b = await readJson(req, 1024);
      const url = typeof b.url === 'string' ? b.url.trim() : '';
      if (url && !/^https:\/\/(www\.)?icloud\.com\/shortcuts\/[0-9a-f]{32}\/?$/i.test(url)) throw new HttpError(400, 'Paste the shared link from the Shortcuts app. It looks like https://www.icloud.com/shortcuts/…');
      if (url) q.metaSet.run('shortcut_url', url); else db.prepare("DELETE FROM meta WHERE k = 'shortcut_url'").run();
      audit.log('admin.shortcut_link', { actor: s.userId, detail: url ? 'set' : 'removed', ip });
      return send(res, 200, { url: url || DEFAULT_SHORTCUT_URL });
    }

    if (p === '/api/data-health' && m === 'GET') {
      const s = requireSession(req);
      return send(res, 200, dataHealth(db, s.userId));
    }

    if (p === '/api/sources' && m === 'GET') {
      const s = requireSession(req);
      const acct = q.garminAcct.get(s.userId);
      return send(res, 200, {
        garmin: acct ? { connected: true, ...acct, running: sync.isRunning(s.userId) } : { connected: false },
        providers: providers.listFor(s.userId),
        activityRecords: Object.fromEntries(q.sourceCounts.all(s.userId).map((r) => [r.source, r.n])),
        dailyRecords: Object.fromEntries(q.dailyCounts.all(s.userId).map((r) => [r.source, { n: r.n, earliest: r.earliest, latest: r.latest }])),
        activitySpan: Object.fromEntries(q.sourceSpan.all(s.userId).map((r) => [r.source, { earliest: r.earliest, latest: r.latest }])),
        merged: q.mergedCount.get(s.userId).n,
        log: q.syncLog.all(s.userId),
      });
    }

    // An admin switches a service on or off for everyone. Off: nobody can connect it and it stops syncing; sign-ins and data stay.
    const enabledMatch = /^\/api\/admin\/providers\/([a-z_]+)\/enabled$/.exec(p);
    if (enabledMatch && m === 'PUT') {
      const s = requireAdmin(req, { mutate: true });
      if (!PROVIDERS[enabledMatch[1]]) throw new HttpError(404, 'Unknown service');
      const b = await readJson(req, 512);
      if (typeof b.enabled !== 'boolean') throw new HttpError(400, 'enabled must be true or false');
      const on = providers.setEnabled(enabledMatch[1], b.enabled);
      audit.log('admin.provider_enabled', { actor: s.userId, detail: `${enabledMatch[1]} ${on ? 'on' : 'off'}`, ip });
      return send(res, 200, { ok: true, enabled: on });
    }

    // A service's webhook: a signed "new data is there" ping for one person's own app. Cookies are ignored; the signature is the proof.
    const hookMatch = /^\/api\/webhooks\/([a-z_]+)\/(\d{1,9})$/.exec(p);
    if (hookMatch && m === 'GET') {
      if (!limits.ingest.take(`ip${ip}`)) throw new HttpError(429, 'Too many requests');
      const out = providers.handleHandshake(hookMatch[1], Number(hookMatch[2]), url.searchParams);
      return send(res, out.status, out.body || { ok: false });
    }
    if (hookMatch && m === 'POST') {
      if (!limits.ingest.take(`ip${ip}`)) throw new HttpError(429, 'Too many requests');
      const raw = (await readBody(req, 64 * 1024)).toString('utf8');
      const out = providers.handleWebhook(hookMatch[1], Number(hookMatch[2]), req.headers, raw);
      return send(res, out.status, { ok: out.status === 200 });
    }

    // Google Health: the admin adds one app for everyone. Strava, Oura and Polar: each person adds their own app. Then each person signs in to their own account.
    const oauthMatch = /^\/api\/(?:providers|oauth|admin\/oauth)\/([a-z_]+)(?:\/(callback|connect|sync|app))?$/.exec(p);
    if (oauthMatch && PROVIDERS[oauthMatch[1]]) {
      const [, key, action] = oauthMatch;
      const readApp = async () => {
        const b = await readJson(req, 2048);
        const clientId = typeof b.clientId === 'string' ? b.clientId.trim() : '';
        const clientSecret = typeof b.clientSecret === 'string' ? b.clientSecret.trim() : '';
        if ((clientId || clientSecret) && (!clientId || !clientSecret || clientId.length > 300 || clientSecret.length > 300 || /\s/.test(clientId + clientSecret))) throw new HttpError(400, 'Enter both the client ID and the client secret');
        return { clientId, clientSecret };
      };
      if (p.startsWith('/api/admin/oauth/') && m === 'PUT') {
        const s = requireAdmin(req, { mutate: true });
        if (!PROVIDERS[key].shared) throw new HttpError(400, `${PROVIDERS[key].label} uses each person's own app`);
        const { clientId, clientSecret } = await readApp();
        const set = providers.setApp(key, clientId, clientSecret);
        audit.log('admin.oauth_app', { actor: s.userId, detail: `${key} ${set ? 'set' : 'removed'}`, ip });
        return send(res, 200, { ok: true, configured: set });
      }
      if (p.startsWith('/api/providers/') && action === 'app' && m === 'PUT') {
        const s = mutating(req);
        if (PROVIDERS[key].shared) throw new HttpError(400, `${PROVIDERS[key].label} is set up by an admin`);
        const { clientId, clientSecret } = await readApp();
        let set;
        try { set = providers.setApp(key, clientId, clientSecret, s.userId); } catch (e) { throw new HttpError(e.status || 400, e.message); }
        audit.log('provider.app', { user: s.userId, detail: `${key} ${set ? 'set' : 'removed'}`, ip });
        return send(res, 200, { ok: true, configured: set });
      }
      if (p.startsWith('/api/oauth/') && action === 'callback' && m === 'GET') {
        const s = requireSession(req);
        const back = (note) => res.writeHead(302, { Location: `/connections?c=${key}${note}`, 'Cache-Control': 'no-store' }).end();
        if (url.searchParams.get('error')) return back('&oauth=denied');
        try { await providers.finishAuth(s.userId, key, url.searchParams.get('state'), url.searchParams.get('code')); } catch (e) { log.warn(`${key} sign-in failed: ${e.message}`); return back(`&oauth=failed`); }
        audit.log('provider.connected', { user: s.userId, detail: key, ip });
        return back('&oauth=ok');
      }
      if (p.startsWith('/api/providers/') && action === 'connect' && m === 'POST') {
        const s = mutating(req);
        try { return send(res, 200, { url: providers.startAuth(s.userId, key) }); } catch (e) { throw new HttpError(e.status || 400, e.message); }
      }
      if (p.startsWith('/api/providers/') && action === 'sync' && m === 'POST') {
        const s = mutating(req);
        if (!providers.listFor(s.userId).find((x) => x.key === key)?.connected) throw new HttpError(400, `${PROVIDERS[key].label} is not connected`);
        if (!limits.manualSync.take(`u${s.userId}`)) throw new HttpError(429, 'Too many manual syncs. Try again later.');
        const b = await readJson(req, 1024).catch(() => ({}));
        providers.syncUser(s.userId, key, { full: b.full === true }).catch((e) => log.warn(`${key} sync failed: ${e.message}`));
        return send(res, 202, { ok: true });
      }
      if (p.startsWith('/api/providers/') && !action && m === 'DELETE') {
        const s = mutating(req);
        const purge = url.searchParams.get('purge') === '1';
        providers.disconnect(s.userId, key, { purge });
        audit.log('provider.disconnected', { user: s.userId, detail: `${key}${purge ? ' and deleted its data' : ''}`, ip });
        return send(res, 200, { ok: true });
      }
    }

    if (p === '/api/garmin' && m === 'PUT') {
      const s = mutating(req);
      if (!limits.garminKey.take(`u${s.userId}`)) throw new HttpError(429, 'Too many attempts. Try again later.');
      const b = await readJson(req, 4096);
      const key = typeof b.apiKey === 'string' ? b.apiKey.trim() : '';
      if (key.length < 10 || key.length > 512 || /\s/.test(key)) throw new HttpError(400, 'That does not look like a Garmin personal API key');
      try {
        await garmin.check(s.userId, key);
      } catch (e) {
        throw new HttpError(400, `Garmin did not accept this key: ${e.message}`);
      }
      q.garminUpsert.run(s.userId, sealer.seal(key, `garmin:${s.userId}`), now());
      audit.log('garmin.connected', { user: s.userId, ip });
      sync.syncUser(s.userId, { full: true }).catch((e) => log.warn(`garmin sync failed: ${e.message}`));
      return send(res, 200, { ok: true, message: 'Key saved. The first sync has started and can take several minutes.' });
    }

    if (p === '/api/garmin' && m === 'DELETE') {
      const s = mutating(req);
      q.garminDelete.run(s.userId);
      garmin.forget(s.userId);
      const purge = url.searchParams.get('purge') === '1';
      if (purge) store.deleteSource(s.userId, 'garmin', priorityOf(s.settings));
      audit.log('garmin.disconnected', { user: s.userId, detail: purge ? 'and deleted Garmin data' : null, ip });
      return send(res, 200, { ok: true });
    }

    if (p === '/api/garmin/sync' && m === 'POST') {
      const s = mutating(req);
      if (!q.garminAcct.get(s.userId)) throw new HttpError(400, 'Garmin is not connected');
      if (!limits.manualSync.take(`u${s.userId}`)) throw new HttpError(429, 'Too many manual syncs. Try again later.');
      const b = await readJson(req, 1024).catch(() => ({}));
      sync.syncUser(s.userId, { full: b.full === true }).catch((e) => log.warn(`garmin sync failed: ${e.message}`));
      return send(res, 202, { ok: true });
    }

    if (p === '/api/apple/import' && m === 'POST') {
      const s = mutating(req);
      const body = await readJson(req, 8 * 1024 * 1024);
      const norm = normalizeApplePayload(body);
      const counts = store.ingest(s.userId, 'apple', priorityOf(s.settings), norm, batchOf(req));
      if (norm.bp.length) counts.bp = wellbeing.addBpMany(s.userId, norm.bp);
      if (norm.nutritionDays) counts.nutrition = norm.nutritionDays;
      if (body.final === true) audit.log('apple.imported', { user: s.userId, detail: String(body.summary || '').slice(0, 200), ip });
      if (body.final === true) q.log.run(s.userId, 'apple', now(), 1, String(body.summary || 'Apple Health export imported').slice(0, 300));
      return send(res, 200, { ok: true, counts, rejected: norm.rejected, ...(norm.why.length ? { why: norm.why } : {}) });
    }

    if (p === '/api/files/import' && m === 'POST') {
      const s = mutating(req);
      const r = store.addFile(s.userId, parseFileActivity(await readJson(req, 256 * 1024)), priorityOf(s.settings), batchOf(req));
      return send(res, 200, { ok: true, activityId: r.activityId, action: r.action });
    }
    if (p === '/api/duplicates' && m === 'GET') {
      const s = requireSession(req);
      const gone = new Set(db.prepare('SELECT a_id, b_id FROM duplicate_dismissed WHERE user_id = ?').all(s.userId).map((r) => `${r.a_id}:${r.b_id}`));
      const withTrack = new Set(db.prepare('SELECT activity_id FROM activity_tracks WHERE user_id = ?').all(s.userId).map((r) => r.activity_id));
      const brief = (a) => ({ id: a.id, name: a.name, sport: a.sport, local_date: a.local_date, local_time: a.local_time, duration_s: a.duration_s, distance_m: a.distance_m, sources: a.sources, route: withTrack.has(a.id) });
      const pairs = findDuplicates(q.allActivities.all(s.userId), gone);
      return send(res, 200, { total: pairs.length, items: pairs.slice(0, 50).map(([a, b]) => ({ a: brief(a), b: brief(b) })) });
    }
    if (p === '/api/duplicates/dismiss' && m === 'POST') {
      const s = mutating(req);
      const b = await readJson(req, 512);
      const [x, y] = [Number(b?.a), Number(b?.b)];
      if (!Number.isInteger(x) || !Number.isInteger(y) || x === y || !db.prepare('SELECT 1 FROM activities WHERE id = ? AND user_id = ?').get(x, s.userId) || !db.prepare('SELECT 1 FROM activities WHERE id = ? AND user_id = ?').get(y, s.userId)) throw new HttpError(400, 'Choose two of your own activities');
      db.prepare('INSERT OR IGNORE INTO duplicate_dismissed (user_id, a_id, b_id) VALUES (?,?,?)').run(s.userId, Math.min(x, y), Math.max(x, y));
      return send(res, 200, { ok: true });
    }
    if (p === '/api/imports' && m === 'GET') {
      const s = requireSession(req);
      return send(res, 200, { items: store.importBatches(s.userId) });
    }
    const undoMatch = p.match(/^\/api\/imports\/([A-Za-z0-9-]{8,40})\/undo$/);
    if (undoMatch && m === 'POST') {
      const s = mutating(req);
      const { removed, daily } = store.undoBatch(s.userId, undoMatch[1], priorityOf(s.settings));
      audit.log('import.undone', { user: s.userId, detail: `${removed} recordings, ${daily} daily readings`, ip });
      return send(res, 200, { ok: true, removed, daily });
    }
    if (p === '/api/files' && m === 'DELETE') {
      const s = mutating(req);
      store.deleteSource(s.userId, 'file', priorityOf(s.settings));
      audit.log('files.deleted', { user: s.userId, ip });
      return send(res, 200, { ok: true });
    }

    if (p === '/api/apple/route' && m === 'POST') {
      const s = mutating(req);
      const b = await readJson(req, 256 * 1024);
      const [workout] = normalizeApplePayload({ workouts: [b.workout], daily: [] }).activities;
      if (!workout) throw new HttpError(400, 'Unknown workout');
      return send(res, 200, { ok: true, attached: store.addAppleRoute(s.userId, workout.external_id, parseTrack(b.track || {})) });
    }

    if (p === '/api/apple' && m === 'DELETE') {
      const s = mutating(req);
      store.deleteSource(s.userId, 'apple', priorityOf(s.settings));
      audit.log('apple.deleted', { user: s.userId, ip });
      return send(res, 200, { ok: true });
    }

    if (p === '/api/ingest/apple' && m === 'POST') {
      // Machine endpoint for iOS Shortcuts: bearer token only, cookies are ignored.
      const h = String(req.headers.authorization || '');
      const tok = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
      if (!limits.ingest.take(`ip${ip}`)) throw new HttpError(429, 'Too many requests');
      const row = tok && tok.length < 200 ? q.tokenLookup.get(sha256(tok)) : null;
      if (!row) throw new HttpError(401, 'Invalid token');
      if (row.scope !== 'ingest') throw new HttpError(403, 'This key can only read. Create a token that sends data.');
      q.tokenUsed.run(now(), row.id);
      const norm = normalizeApplePayload(await readJson(req, 32 * 1024 * 1024));
      const counts = store.ingest(row.user_id, 'apple', priorityFor(row.user_id), norm);
      if (norm.bp.length) counts.bp = wellbeing.addBpMany(row.user_id, norm.bp);
      if (norm.nutritionDays) counts.nutrition = norm.nutritionDays;
      q.log.run(row.user_id, 'apple', now(), 1, `${req.headers['user-agent']?.includes('Health Auto Export') ? 'Health Auto Export' : 'Shortcut'}: ${norm.activities.length} workouts, ${counts.daily} daily values`);
      return send(res, 200, { ok: true, counts, rejected: norm.rejected, ...(norm.why.length ? { why: norm.why } : {}) });
    }

    // Read-only access for other apps: a key made for reading, sent as a Bearer token.
    const v1 = p.match(/^\/api\/v1\/(me|activities|daily)$/);
    if (v1 && m === 'GET') {
      const h = String(req.headers.authorization || '');
      const tok = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
      if (!limits.ingest.take(`ip${ip}`)) throw new HttpError(429, 'Too many requests');
      const row = tok && tok.length < 200 ? q.tokenLookup.get(sha256(tok)) : null;
      if (!row) throw new HttpError(401, 'Invalid key');
      if (row.scope !== 'read') throw new HttpError(403, 'This token sends data. Create a read key to read it.');
      q.tokenUsed.run(now(), row.id);
      const day = (k, d) => { const v = url.searchParams.get(k) || ''; return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : d; };
      const from = day('from', '0000-01-01');
      const to = day('to', '9999-12-31');
      if (v1[1] === 'me') return send(res, 200, { version: VERSION, units: 'metric' });
      if (v1[1] === 'daily') return send(res, 200, { days: store.daily(row.user_id, from, to, priorityFor(row.user_id)) });
      const limit = Math.min(1000, Math.max(1, Number(url.searchParams.get('limit')) || 200));
      const items = q.allActivities.all(row.user_id).filter((a) => a.local_date >= from && a.local_date <= to).reverse().slice(0, limit)
        .map((a) => ({ id: a.id, start_utc: a.start_utc, local_date: a.local_date, local_time: a.local_time, sport: a.sport, kind: a.kind, name: a.name, duration_s: a.duration_s, distance_m: a.distance_m, elevation_m: a.elevation_m, avg_hr: a.avg_hr, kcal: a.kcal, tags: a.tags ? String(a.tags).split(',') : [] }));
      return send(res, 200, { items });
    }
    if (p === '/api/tokens' && m === 'GET') {
      const s = requireSession(req);
      return send(res, 200, { items: q.tokens.all(s.userId) });
    }
    if (p === '/api/tokens' && m === 'POST') {
      const s = mutating(req);
      const b = await readJson(req, 2048);
      const label = (typeof b.label === 'string' ? b.label : '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60) || 'iOS Shortcut';
      if (q.tokenCount.get(s.userId).n >= 10) throw new HttpError(400, 'You already have 10 tokens. Revoke one first.');
      const token = `vy_${randomToken(32)}`;
      const scope = b.scope === 'read' ? 'read' : 'ingest';
      if (scope === 'read') await auth.confirmIdentity(s, b.password, ip);
      const id = q.addToken.get(s.userId, sha256(token), label, token.slice(0, 9), now(), scope).id;
      audit.log('token.created', { user: s.userId, detail: label, ip });
      return send(res, 201, { id, token, label });
    }
    const tm = p.match(/^\/api\/tokens\/(\d{1,12})$/);
    if (tm && m === 'DELETE') {
      const s = mutating(req);
      if (q.delToken.run(Number(tm[1]), s.userId).changes) audit.log('token.revoked', { user: s.userId, detail: `#${tm[1]}`, ip });
      return send(res, 200, { ok: true });
    }

    if (p === '/api/export' && m === 'GET') {
      const s = requireSession(req);
      const body = {
        exported_at: new Date().toISOString(),
        activities: q.exportActivities.all(s.userId),
        activity_sources: q.exportSources.all(s.userId).map((r) => ({ ...r, data: JSON.parse(r.data) })),
        daily_values: q.exportDaily.all(s.userId),
        strength_sessions: diary.sessions(s.userId),
        photos: diary.exportPhotos(s.userId),
        activity_tracks: q.exportTracks.all(s.userId).map((r) => ({ activity_id: r.activity_id, points: JSON.parse(r.points), efforts: JSON.parse(r.efforts) })),
      };
      return send(res, 200, body, { 'Content-Disposition': 'attachment; filename="voyageur-export.json"' });
    }

    if (p === '/api/import' && m === 'POST') {
      const s = mutating(req);
      if (!limits.restore.take(`u${s.userId}`)) throw new HttpError(429, 'Too many imports. Try again in an hour.');
      let r;
      // Pictures and strength sessions are not restored, so they are dropped as they arrive and do not count
      // toward the limit: a file of several years with pictures in it can still be imported.
      const body = await readJson(req, 256 * 1024 * 1024, { filter: dropJsonKeys(['photos', 'strength_sessions']), rawLimit: 1024 * 1024 * 1024 });
      try { r = store.restoreExport(s.userId, body, priorityOf(s.settings)); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(400, `That is not a Voyageur export: ${e.message}`); }
      audit.log('data.imported', { user: s.userId, detail: `${r.recordings} recordings, ${r.daily} daily values`, ip });
      return send(res, 200, { ok: true, counts: r });
    }

    if (p === '/api/account' && m === 'DELETE') {
      const s = mutating(req);
      const b = await readJson(req, 1024).catch(() => ({}));
      if (b.confirm !== 'DELETE') throw new HttpError(400, 'Type DELETE to confirm');
      await auth.confirmIdentity(s, b.password, ip);
      garmin.forget(s.userId);
      q.deleteUser.run(s.userId);
      audit.log('account.deleted', { actor: null, detail: `${s.email || s.name || 'user'} deleted their own account`, ip });
      await auth.logout(null, res);
      return send(res, 200, { ok: true });
    }

    if (p === '/auth/logout' && m === 'POST') {
      const s = auth.session(req);
      if (s) auth.requireCsrf(req, s);
      const redirect = await auth.logout(s, res, ip);
      return send(res, 200, { redirect });
    }

    // ----- profile -----
    if (p === '/api/profile' && m === 'GET') {
      const s = requireSession(req);
      const u = q.userRow.get(s.userId);
      return send(res, 200, {
        user: { id: s.userId, name: u.name, email: u.email, createdAt: u.created_at, lastLoginAt: u.last_login_at, isAdmin: s.isAdmin, adminVia: s.adminVia },
        identityProvider: cfg.oidc.enabled ? new URL(cfg.oidc.issuer).origin : null,
        signIn: {
          localLogin: cfg.localLogin,
          hasPassword: !!u.has_password,
          twoStep: auth.mfa.enabled(s.userId),
          oidcEnabled: cfg.oidc.enabled,
          linked: q.identitiesOf.all(s.userId).map((i) => ({ provider: (() => { try { return new URL(i.iss).host; } catch { return i.iss; } })(), email: i.email, linkedAt: i.linked_at })),
        },
        sessions: q.mySessions.all(s.userId, now()).map((r) => ({
          id: r.id_hash.slice(0, 16), current: r.id_hash === s.idHash, device: describeUA(r.user_agent), ip: r.ip,
          createdAt: r.created_at, lastSeenAt: r.last_seen_at, expiresAt: r.expires_at,
        })),
        activity: audit.list({ userId: s.userId, limit: 25 }).map((a) => ({ at: a.at, action: a.action, detail: a.detail, ip: a.ip, byAdmin: a.actor_id && a.actor_id !== s.userId ? a.actor_name : null })),
      });
    }
    if (p === '/api/password' && m === 'PUT') {
      const s = mutating(req);
      if (!limits.garminKey.take(`pw${s.userId}`)) throw new HttpError(429, 'Too many attempts. Try again later.');
      const b = await readJson(req, 2048);
      // Setting a first password (Authentik-only account) needs a fresh sign-in, as there is no old one to check.
      if (!q.userRow.get(s.userId).has_password) await auth.confirmIdentity(s, null, ip);
      await auth.changePassword(s.userId, { current: b.current, next: b.next, keepSession: s.idHash, ip });
      return send(res, 200, { ok: true });
    }
    const tf = p.match(/^\/api\/2fa\/(setup|enable|disable)$/);
    if (tf && m === 'POST') {
      const s = mutating(req);
      if (!cfg.localLogin) throw new HttpError(403, 'Password sign-in is turned off on this server');
      const b = await readJson(req, 2048);
      if (tf[1] === 'enable') {
        if (!limits.garminKey.take(`2fa${s.userId}`)) throw new HttpError(429, 'Too many attempts. Try again later.');
        const codes = auth.mfa.confirm(s.userId, b.code);
        if (!codes) throw new HttpError(400, 'That code is not right. Check the time on your phone and try the newest code.');
        auth.signOutOthers(s.userId, s.idHash);
        audit.log('mfa.enabled', { user: s.userId, ip });
        return send(res, 200, { recoveryCodes: codes });
      }
      await auth.confirmPassword(s.userId, b.password, ip);
      if (tf[1] === 'setup') {
        if (auth.mfa.enabled(s.userId)) throw new HttpError(400, 'Two-step sign-in is already on');
        return send(res, 200, auth.mfa.begin(s.userId));
      }
      auth.mfa.disable(s.userId);
      audit.log('mfa.disabled', { user: s.userId, ip });
      return send(res, 200, { ok: true });
    }
    if (p === '/api/identity' && m === 'DELETE') {
      const s = mutating(req);
      const u = q.userRow.get(s.userId);
      if (!u.has_password || !cfg.localLogin) throw new HttpError(400, 'Set a password first, otherwise you would be locked out');
      const n = q.identitiesOf.all(s.userId).length;
      if (!n) throw new HttpError(400, 'Authentik is not linked to this account');
      await auth.confirmIdentity(s, (await readJson(req, 1024).catch(() => ({}))).password, ip);
      q.delIdentities.run(s.userId);
      audit.log('identity.unlinked', { user: s.userId, detail: 'Authentik unlinked', ip });
      return send(res, 200, { ok: true });
    }
    const sm = p.match(/^\/api\/sessions\/([0-9a-f]{16})$/);
    if (sm && m === 'DELETE') {
      const s = mutating(req);
      if (q.delMySession.run(s.userId, sm[1], s.idHash).changes) audit.log('session.revoked', { user: s.userId, ip });
      return send(res, 200, { ok: true });
    }
    if (p === '/api/sessions/revoke-others' && m === 'POST') {
      const s = mutating(req);
      const n = q.delOtherSessions.run(s.userId, s.idHash).changes;
      const keys = auth.revokeReadKeys(s.userId);
      audit.log('session.revoked', { user: s.userId, detail: `signed out ${n} other device(s)${keys ? `, removed ${keys} read key(s)` : ''}`, ip });
      return send(res, 200, { ok: true, revoked: n });
    }

    // ----- admin -----
    if (p === '/api/admin/update-check' && m === 'POST') {
      requireAdmin(req, { mutate: true });
      const found = await checkForUpdate({ current: VERSION, ...updateOptions });
      if (found.latest) q.metaSet.run('update_latest', JSON.stringify({ latest: found.latest, at: now() }));
      return send(res, 200, found);
    }
    if (p === '/api/admin/overview' && m === 'GET') {
      requireAdmin(req);
      return send(res, 200, overview());
    }
    if (p === '/api/admin/users' && m === 'GET') {
      const s = requireAdmin(req);
      return send(res, 200, { me: s.userId, localLogin: cfg.localLogin, items: q.adminUsers.all(now()).map((u) => ({ ...u, running: sync.isRunning(u.id) })) });
    }
    if (p === '/api/admin/users' && m === 'POST') {
      const s = requireAdmin(req, { mutate: true });
      if (!cfg.localLogin) throw new HttpError(400, 'Password accounts are turned off (LOCAL_LOGIN=0)');
      const b = await readJson(req, 2048);
      const id = await auth.createLocalUser({ email: b.email, name: b.name, password: b.password, admin: b.admin === true, mustChange: true, actor: s.userId, ip });
      return send(res, 200, { ok: true, id });
    }
    const um = p.match(/^\/api\/admin\/users\/(\d{1,12})$/);
    if (um && (m === 'POST' || m === 'DELETE')) {
      const s = requireAdmin(req, { mutate: true });
      const target = q.userRow.get(Number(um[1]));
      if (!target) throw new HttpError(404, 'No such user');
      const who = target.email || target.name || `#${target.id}`;
      const self = target.id === s.userId;
      if (m === 'DELETE') {
        const b = await readJson(req, 1024);
        if (self) throw new HttpError(400, 'Use your profile to delete your own account');
        if (b.confirm !== target.email && b.confirm !== 'DELETE') throw new HttpError(400, 'Confirmation did not match');
        garmin.forget(target.id);
        q.deleteUser.run(target.id);
        audit.log('admin.user_deleted', { actor: s.userId, detail: who, ip });
        return send(res, 200, { ok: true });
      }
      const body = await readJson(req, 2048);
      const { action } = body;
      switch (action) {
        case 'set_password':
          if (!cfg.localLogin) throw new HttpError(400, 'Password accounts are turned off (LOCAL_LOGIN=0)');
          if (self) throw new HttpError(400, 'Change your own password on your profile');
          await auth.changePassword(target.id, { next: body.password, mustChange: true, actor: s.userId, ip, requireCurrent: false });
          break;
        case 'disable':
          if (self) throw new HttpError(400, 'You cannot disable yourself');
          q.setDisabled.run(1, target.id);
          q.delAllSessions.run(target.id);
          break;
        case 'enable': q.setDisabled.run(0, target.id); break;
        case 'signout':
          if (self) throw new HttpError(400, 'Use "Sign out other devices" on your profile');
          q.delAllSessions.run(target.id);
          break;
        case 'make_admin': q.setAdminLocal.run(1, target.id); break;
        case 'remove_admin':
          if (self) throw new HttpError(400, 'You cannot remove your own admin rights');
          if (target.is_admin) throw new HttpError(400, 'This person is an admin through their Authentik group. Change it in Authentik.');
          q.setAdminLocal.run(0, target.id);
          break;
        case 'sync':
          if (!q.garminAcct.get(target.id)) throw new HttpError(400, 'This person has not connected Garmin');
          sync.syncUser(target.id).catch((e) => log.warn(`garmin sync failed: ${e.message}`));
          break;
        default: throw new HttpError(400, 'Unknown action');
      }
      audit.log(`admin.${action}`, { user: target.id, actor: s.userId, detail: who, ip });
      return send(res, 200, { ok: true });
    }
    if (p === '/api/admin/offsite' && m === 'GET') { requireAdmin(req); return send(res, 200, offsite.publicSettings()); }
    if (p === '/api/admin/offsite' && (m === 'PUT' || m === 'DELETE')) {
      const s = requireAdmin(req, { mutate: true });
      if (m === 'DELETE') { offsite.clear(); audit.log('admin.offsite_removed', { actor: s.userId, ip }); }
      else audit.log('admin.offsite_saved', { actor: s.userId, detail: offsite.save(await readJson(req, 4096)), ip });
      return send(res, 200, offsite.publicSettings());
    }
    if (p === '/api/admin/offsite/send' && m === 'POST') {
      requireAdmin(req, { mutate: true });
      try { return send(res, 200, { message: `Copied ${await offsite.send()}` }); } catch (e) { throw new HttpError(400, e.message); }
    }
    if (p === '/api/admin/jobs' && m === 'POST') {
      const s = requireAdmin(req, { mutate: true });
      const { job } = await readJson(req, 1024);
      let result;
      if (job === 'sync_all') {
        const ids = q.garminAll.all().map((r) => r.user_id);
        (async () => { for (const id of ids) await sync.syncUser(id); })().catch((e) => log.warn(`garmin sync failed: ${e.message}`));
        result = `Garmin sync started for ${ids.length} account(s)`;
      } else if (job === 'backup') {
        let r;
        try { r = runBackup(s.userId); } catch (e) { throw new HttpError(400, `Backup failed: ${e.message}`); }
        return send(res, 200, { ok: true, message: `Backup saved: ${r.file}` });
      } else if (job === 'cleanup') {
        const n1 = q.expiredSessions.run(now()).changes;
        const n2 = q.expiredFlows.run(now()).changes;
        result = `Removed ${n1} expired session(s) and ${n2} unfinished sign-in(s)`;
      } else if (job === 'recompute') {
        for (const { id } of q.allUserIds.all()) store.recomputeAll(id, priorityFor(id));
        result = 'Re-applied source priorities to every activity';
      } else if (job === 'vacuum') {
        db.exec('VACUUM');
        result = 'Database compacted';
      } else if (job === 'integrity') {
        const r = db.prepare('PRAGMA integrity_check').all().map((x) => x.integrity_check).join('; ');
        result = `Integrity check: ${r}`;
      } else throw new HttpError(400, 'Unknown job');
      audit.log(`admin.job.${job}`, { actor: s.userId, detail: result, ip });
      return send(res, 200, { ok: true, message: result });
    }
    if (p === '/api/admin/audit' && m === 'GET') {
      requireAdmin(req);
      const page = Math.max(1, Math.min(10000, Number(url.searchParams.get('page')) || 1));
      const userId = Number(url.searchParams.get('user')) || null;
      const action = (url.searchParams.get('action') || '').slice(0, 40);
      const rows = audit.list({ userId, action, limit: 101, offset: (page - 1) * 100 });
      return send(res, 200, { items: rows.slice(0, 100), more: rows.length > 100, page });
    }

    if (await social.route(req, res, url, { send, requireSession, mutating })) return;
    if (await notifications.route(req, res, url, { send, requireSession, mutating })) return;
    if (await friends.route(req, res, url, ip, { send, requireSession, requireAdmin, mutating })) return;

    throw new HttpError(404, 'Not found');
  }

  async function handle(req, res) {
    const ip = clientIp(req, cfg.trustProxy);
    let url;
    try {
      url = new URL(req.url, cfg.appUrl);
    } catch {
      return send(res, 400, 'Bad request');
    }
    // Node's own limit for receiving a request is long enough for big imports and Shortcut uploads; any
    // other request still has two minutes to arrive.
    if (!LONG_UPLOADS.has(url.pathname)) {
      const timer = setTimeout(() => {
        if (req.complete) return;
        if (res.headersSent) { req.socket?.destroy(); return; }
        res.writeHead(408, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' });
        res.end('Request timeout', () => req.socket?.destroy());
      }, requestTimeoutMs);
      timer.unref();
      req.on('end', () => clearTimeout(timer));
      res.on('close', () => clearTimeout(timer));
    }
    try {
      if (!limits.global.take(ip)) throw new HttpError(429, 'Too many requests');
      const p = url.pathname;
      if (p === '/healthz') return send(res, 200, { ok: true });

      if ((p === '/api/auth/forgot' || p === '/api/auth/reset') && req.method === 'POST') {
        auth.checkOrigin(req);
        const b = await readJson(req, 2048);
        return send(res, 200, p === '/api/auth/forgot' ? await reset.request(b.email, ip) : await reset.complete(b.token, b.password, ip));
      }
      if (p === '/auth/local') {
        if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
        if (!limits.auth.take(ip)) throw new HttpError(429, 'Too many sign-in attempts');
        const out = await auth.localLogin(req, res, ip, await readJson(req, 2048));
        return send(res, 200, out);
      }
      if (p === '/auth/login' || p === '/auth/callback' || p === '/auth/link') {
        if (req.method !== 'GET') throw new HttpError(405, 'Method not allowed');
        if (!limits.auth.take(ip)) throw new HttpError(429, 'Too many sign-in attempts');
        for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
        if (p === '/auth/link') {
          const s = auth.session(req);
          if (!s) throw new HttpError(401, 'Sign in first');
          return await auth.login(req, res, { linkUser: s.userId });
        }
        return p === '/auth/login' ? await auth.login(req, res) : await auth.callback(req, res, url);
      }

      if (p.startsWith('/api/') || p.startsWith('/feed/') || p.startsWith('/s/') || p === '/auth/logout') {
        // Slow requests are logged (path only, no query or token) so a sluggish page can be traced.
        const began = performance.now();
        res.on('close', () => { const ms = Math.round(performance.now() - began); if (ms >= 1000) log.warn(`slow request ${req.method} ${p.replace(/^\/(feed|s)\/.*/, '/$1/…')} ${ms} ms`); });
        return await api(req, res, url, ip);
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
      const versioned = p.match(/^\/v\/([0-9a-f]{12})(\/.+)$/);
      const file = statics.get(versioned ? versioned[2] : SPA_ROUTES.has(p) || PERSONAL_ROUTE.test(p) || ACTIVITY_ROUTE.test(p) ? '/index.html' : p);
      if (!file) throw new HttpError(404, 'Not found');
      res.writeHead(200, {
        ...headers,
        'Content-Type': file.type,
        // Only an address that names the current build may be kept; everything else is rechecked.
        'Cache-Control': !versioned ? 'no-cache' : versioned[1] === build ? 'public, max-age=31536000, immutable' : 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : file.body);
    } catch (e) {
      if (res.headersSent) { res.destroy(); return; }
      if (e instanceof HttpError) {
        if (req.method === 'GET' && url.pathname.startsWith('/auth/') && !res.headersSent) {
          res.writeHead(e.status, { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          return res.end(`<!doctype html><meta charset="utf-8"><title>Sign-in problem</title><link rel="stylesheet" href="/styles.css"><main class="center-card"><h1>Sign-in problem</h1><p>${escapeHtml(e.message)}</p><p><a class="btn" href="/">Back</a></p></main>`);
        }
        // A body that was too large may still be arriving: close the connection once the answer is sent.
        return send(res, e.status, { error: e.message, ...(e.extra || {}) }, e.status === 413 ? { Connection: 'close' } : {});
      }
      log.error('unhandled error', req.method, url.pathname.replace(/^\/feed\/.*/, '/feed/…'), e);
      return send(res, 500, { error: 'Something went wrong' });
    }
  }

  const server = createServer({ requestTimeout: LONG_UPLOAD_TIMEOUT_MS, headersTimeout: 20_000, maxHeaderSize: 16 * 1024 }, handle);
  return { server, db, sync, providers, store, audit, auth, notifier, phone, runBackup, overview, startBackups, close: () => { server.close(); db.close(); } };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let cfg;
  try {
    cfg = loadConfig();
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  const app = createApp(cfg);
  app.sync.startScheduler();
  app.providers.startScheduler();
  app.notifier.start();
  app.phone.start();
  app.startBackups();
  if (cfg.trustProxyLegacy) {
    console.warn('[warn] TRUST_PROXY=1 trusts X-Forwarded-For from any private-network address. Set TRUSTED_PROXIES to your reverse proxy\'s address instead (see .env.example).');
  }
  // A thrown error still stops the server (systemd starts it again); this only makes sure the reason is in the log.
  process.on('uncaughtExceptionMonitor', (e) => console.error('[error] Voyageur stopped on an uncaught error:', e));
  app.server.listen(cfg.port, cfg.host, () => {
    console.log(`[info] Voyageur listening on http://${cfg.host}:${cfg.port} (public URL ${cfg.appUrl})`);
    // Once running, a promise that failed with nobody waiting for it (a background job) is logged instead of
    // stopping the server. Before this point such a failure still stops start-up.
    process.on('unhandledRejection', (e) => console.error('[error] unhandled rejection:', e));
  });
  const stop = () => { app.server.close(() => { app.db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
