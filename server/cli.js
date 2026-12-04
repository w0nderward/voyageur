// Admin commands that work on the database. Called by the `ridgeline` shell command
// (deploy/ridgeline), which runs this as the ridgeline user with the server's settings loaded.
import { loadConfig } from './config.js';
import { openDb, now } from './db.js';
import { createStore, priorityOf } from './store.js';
import { createAudit } from './audit.js';
import { backupNow, listBackups } from './backup.js';
import { makeSealer } from './security.js';
import { createGarminClient, createGarminSync } from './garmin.js';

const [cmd, ...args] = process.argv.slice(2);
const cfg = loadConfig();
const db = openDb(cfg.dataDir);
const audit = createAudit(db);
const store = createStore(db);
const fmt = (t) => (t ? new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16) : '-');
const size = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`);
const die = (msg) => { console.error(msg); process.exit(1); };

function findUser(ref) {
  if (!ref) die('Give an email address or user id.');
  const u = /^\d+$/.test(ref)
    ? db.prepare('SELECT * FROM users WHERE id = ?').get(Number(ref))
    : db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(ref);
  if (!u) die(`No user matches "${ref}". See: ridgeline users`);
  return u;
}
const settingsOf = (id) => { try { return JSON.parse(db.prepare('SELECT settings FROM users WHERE id = ?').get(id).settings); } catch { return {}; } };
const logCli = (action, user, detail) => audit.log(action, { user, actor: null, detail: `${detail ? `${detail} ` : ''}(command line)` });

const commands = {
  info() {
    const c = db.prepare(`SELECT (SELECT COUNT(*) FROM users) users, (SELECT COUNT(*) FROM users WHERE is_admin = 1 OR admin_local = 1) admins,
      (SELECT COUNT(*) FROM activities) activities, (SELECT COUNT(*) FROM activities WHERE sources LIKE '%,%') merged,
      (SELECT COUNT(*) FROM garmin_accounts) garmin, (SELECT MAX(last_sync_at) FROM garmin_accounts) garmin_last,
      (SELECT COUNT(*) FROM garmin_accounts WHERE status IN ('error','auth_error')) garmin_err,
      (SELECT v FROM meta WHERE k = 'last_backup_at') last_backup`).get();
    const b = listBackups(cfg.dataDir);
    console.log(`  Users:          ${c.users} (${c.admins} admin${c.admins === 1 ? '' : 's'})`);
    console.log(`  Activities:     ${c.activities} (${c.merged} recorded by both Garmin and Apple, kept once)`);
    console.log(`  Garmin:         ${c.garmin} connected, last sync ${fmt(c.garmin_last)} UTC${c.garmin_err ? `, ${c.garmin_err} with errors` : ''}`);
    console.log(`  Last backup:    ${fmt(Number(c.last_backup))} UTC, ${b.length} kept in ${cfg.dataDir}/backups`);
    if (!c.admins) console.log('  !! No admin yet: the next person to sign in becomes admin (or run: ridgeline make-admin EMAIL)');
  },

  users() {
    const rows = db.prepare(`SELECT u.*, (SELECT COUNT(*) FROM activities a WHERE a.user_id = u.id) acts, g.status garmin
      FROM users u LEFT JOIN garmin_accounts g ON g.user_id = u.id ORDER BY u.id`).all();
    if (!rows.length) return console.log('No users yet. The first person to sign in becomes admin.');
    console.log('ID   EMAIL                               NAME                  ROLE    STATUS    LAST LOGIN (UTC)   ACTIVITIES  GARMIN');
    for (const u of rows) {
      const role = u.is_admin ? 'admin*' : u.admin_local ? 'admin' : 'user';
      console.log([String(u.id).padEnd(4), String(u.email || '-').padEnd(35), String(u.name || '-').slice(0, 20).padEnd(21), role.padEnd(7),
        (u.disabled ? 'disabled' : 'active').padEnd(9), fmt(u.last_login_at).padEnd(18), String(u.acts).padEnd(11), u.garmin || '-'].join(' '));
    }
    console.log('\nadmin* = admin through an Authentik group (OIDC_ADMIN_GROUPS)');
  },

  'make-admin'([ref]) {
    const u = findUser(ref);
    db.prepare('UPDATE users SET admin_local = 1 WHERE id = ?').run(u.id);
    logCli('admin.make_admin', u.id, u.email);
    console.log(`${u.email || u.name} is now an admin.`);
  },
  'remove-admin'([ref]) {
    const u = findUser(ref);
    db.prepare('UPDATE users SET admin_local = 0 WHERE id = ?').run(u.id);
    logCli('admin.remove_admin', u.id, u.email);
    console.log(u.is_admin ? `Removed the local admin flag, but ${u.email} is still admin through their Authentik group.` : `${u.email || u.name} is no longer an admin.`);
  },
  disable([ref]) {
    const u = findUser(ref);
    db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(u.id);
    const n = db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id).changes;
    logCli('admin.disable', u.id, u.email);
    console.log(`${u.email || u.name} is disabled and was signed out of ${n} session(s). Their data is kept.`);
  },
  enable([ref]) {
    const u = findUser(ref);
    db.prepare('UPDATE users SET disabled = 0 WHERE id = ?').run(u.id);
    logCli('admin.enable', u.id, u.email);
    console.log(`${u.email || u.name} can sign in again.`);
  },
  signout([ref]) {
    if (ref === '--all') {
      const n = db.prepare('DELETE FROM sessions').run().changes;
      logCli('admin.signout_all', null, `${n} sessions`);
      return console.log(`Signed everyone out (${n} sessions).`);
    }
    const u = findUser(ref);
    const n = db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id).changes;
    logCli('admin.signout', u.id, u.email);
    console.log(`Signed ${u.email || u.name} out of ${n} session(s).`);
  },

  async sync([ref]) {
    const garmin = createGarminClient(cfg, console);
    const quiet = { info() {}, warn() {}, error: console.error, debug() {} };
    const sync = createGarminSync({ cfg, db, store, garmin, sealer: makeSealer(cfg.secretKey), log: quiet, priorityFor: (id) => priorityOf(settingsOf(id)) });
    const ids = ref === '--all' || !ref
      ? db.prepare("SELECT user_id FROM garmin_accounts WHERE status != 'auth_error'").all().map((r) => r.user_id)
      : [findUser(ref).id];
    if (!ids.length) return console.log('Nobody has connected Garmin yet.');
    for (const id of ids) {
      const u = db.prepare('SELECT email FROM users WHERE id = ?').get(id);
      process.stdout.write(`${u.email}: syncing... `);
      const r = await sync.syncUser(id);
      console.log(r.ok ? r.summary : r.error || r.skipped);
    }
  },

  backup() {
    const r = backupNow(db, cfg.dataDir, { keep: cfg.backupKeep });
    db.prepare("INSERT INTO meta (k, v) VALUES ('last_backup_at', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(String(now()));
    logCli('admin.backup', null, r.file);
    console.log(`Backup saved: ${cfg.dataDir}/backups/${r.file} (${size(r.size)})`);
  },
  backups() {
    const b = listBackups(cfg.dataDir);
    if (!b.length) return console.log('No backups yet. Make one with: ridgeline backup');
    for (const x of b) console.log(`${x.file}   ${size(x.size).padStart(8)}   ${fmt(x.at)} UTC`);
    console.log(`\nKept: the newest ${cfg.backupKeep}. Restore one with: ridgeline restore <file>`);
  },

  check() {
    let bad = 0;
    const ok = (label, good, extra = '') => { console.log(`  ${good ? 'OK  ' : 'FAIL'}  ${label}${extra ? `: ${extra}` : ''}`); if (!good) bad++; };
    ok('Settings', true, `${cfg.appUrl}`);
    const ic = db.prepare('PRAGMA integrity_check').all().map((r) => r.integrity_check).join('; ');
    ok('Database integrity', ic === 'ok', ic === 'ok' ? '' : ic);
    const fk = db.prepare('PRAGMA foreign_key_check').all();
    ok('Database links', !fk.length, fk.length ? `${fk.length} broken references` : '');
    const sealer = makeSealer(cfg.secretKey);
    const keys = db.prepare('SELECT user_id, key_enc FROM garmin_accounts').all();
    let failed = 0;
    for (const k of keys) { try { sealer.open(k.key_enc, `garmin:${k.user_id}`); } catch { failed++; } }
    ok('Stored Garmin keys decrypt with SECRET_KEY', !failed, `${keys.length - failed}/${keys.length}`);
    const admins = db.prepare('SELECT COUNT(*) n FROM users WHERE (is_admin = 1 OR admin_local = 1) AND disabled = 0').get().n;
    ok('At least one admin', admins > 0 || !db.prepare('SELECT COUNT(*) n FROM users').get().n, `${admins}`);
    const b = listBackups(cfg.dataDir)[0];
    ok('Recent backup (under 2 days old)', !!b && now() - b.at < 2 * 86400, b ? fmt(b.at) : 'none');
    if (bad) process.exitCode = 1;
  },

  audit([n = '30']) {
    const rows = audit.list({ limit: Math.min(1000, Number(n) || 30) });
    for (const a of rows.reverse()) {
      console.log(`${fmt(a.at)}  ${a.action.padEnd(22)} ${(a.user_email || a.user_name || '').padEnd(30)} ${a.actor_name && a.actor_id !== a.user_id ? `by ${a.actor_name} ` : ''}${a.detail || ''} ${a.ip ? `[${a.ip}]` : ''}`);
    }
  },
};

const fn = commands[cmd];
if (!fn) die(`Unknown command "${cmd || ''}". See: ridgeline help`);
try {
  await fn(args);
} catch (e) {
  die(`Error: ${e.message}`);
} finally {
  db.close();
}
