// Copies backups to a WebDAV folder (Nextcloud, a NAS and the like) chosen by an admin.
// The password is stored encrypted and is never sent back to the browser.
import { openAsBlob } from 'node:fs';
import { join } from 'node:path';
import { HttpError } from './security.js';
import { now } from './db.js';
import { backupDir, listBackups } from './backup.js';

const PRIVATE = /^(localhost|\[::1\]|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[a-z0-9-]+\.(local|lan|home\.arpa))$/i;

export function folderUrl(value) {
  let u;
  try { u = new URL(String(value || '').trim()); } catch { throw new HttpError(400, 'Enter the full address of a WebDAV folder'); }
  if (u.username || u.password || u.search || u.hash) throw new HttpError(400, 'Put the user name and password in their own fields, not in the address');
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && PRIVATE.test(u.hostname)))) throw new HttpError(400, 'Use an https address. Plain http is only allowed on your own network.');
  return u.href.endsWith('/') ? u.href : `${u.href}/`;
}

export function createOffsite({ db, sealer, dataDir, log, fetchImpl = fetch }) {
  const get = db.prepare('SELECT v FROM meta WHERE k = ?');
  const set = db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v');
  const del = db.prepare('DELETE FROM meta WHERE k = ?');
  const read = (k) => { try { return JSON.parse(get.get(k)?.v || 'null'); } catch { return null; } };
  let running = null;

  async function upload() {
    const cfg = read('offsite');
    if (!cfg) throw new Error('Off-server backups are not set up');
    const newest = listBackups(dataDir)[0];
    if (!newest) throw new Error('There is no backup to send yet');
    const auth = cfg.passwordEnc ? { Authorization: `Basic ${Buffer.from(`${cfg.username}:${sealer.open(cfg.passwordEnc, 'offsite')}`).toString('base64')}` } : {};
    const call = async (method, name, extra = {}) => {
      // Redirects are not followed, so the password only ever reaches the address the admin typed.
      try { return await fetchImpl(`${cfg.url}${encodeURIComponent(name)}`, { method, redirect: 'manual', signal: AbortSignal.timeout(600_000), ...extra, headers: { ...auth, ...extra.headers } }); }
      catch { throw new Error('Could not reach the backup server'); }
    };
    const body = await openAsBlob(join(backupDir(dataDir), newest.file));
    const res = await call('PUT', newest.file, { body, headers: { 'Content-Type': 'application/octet-stream' } });
    if (!res.ok) throw new Error(`The backup server answered ${res.status}`);
    // Only files this app uploaded are ever removed.
    const sent = [newest.file, ...(read('offsite_files') || []).filter((f) => f !== newest.file)];
    while (sent.length > cfg.keep) {
      const gone = await call('DELETE', sent.at(-1));
      if (!gone.ok && gone.status !== 404) break;
      sent.pop();
    }
    set.run('offsite_files', JSON.stringify(sent));
    return newest.file;
  }

  function send() {
    running ||= upload().then((file) => {
      set.run('offsite_status', JSON.stringify({ at: now(), file, error: null }));
      return file;
    }, (e) => {
      set.run('offsite_status', JSON.stringify({ ...read('offsite_status'), failedAt: now(), error: e.message }));
      throw e;
    }).finally(() => { running = null; });
    return running;
  }

  return {
    send,
    configured: () => !!read('offsite'),
    afterBackup() {
      if (read('offsite')) send().then((f) => log.info(`backup copied off the server: ${f}`), (e) => log.error('off-server backup failed', e.message));
    },
    publicSettings() {
      const c = read('offsite');
      if (!c) return { configured: false };
      const { passwordEnc, ...rest } = c;
      return { configured: true, ...rest, hasPassword: !!passwordEnc, status: read('offsite_status') };
    },
    save(b) {
      const url = folderUrl(b?.url);
      const username = String(b.username || '').trim();
      const password = typeof b.password === 'string' ? b.password : '';
      const keep = Number(b.keep ?? 7);
      if (username.length > 200 || /[:\u0000-\u001f]/.test(username) || password.length > 512) throw new HttpError(400, 'That user name or password cannot be used');
      if (!Number.isInteger(keep) || keep < 1 || keep > 90) throw new HttpError(400, 'Keep between 1 and 90 copies');
      const old = read('offsite');
      let passwordEnc = null;
      if (password) passwordEnc = sealer.seal(password, 'offsite');
      else if (username) {
        // A saved password is only reused for the same folder and user, so it cannot be redirected elsewhere.
        if (!(old?.passwordEnc && old.url === url && old.username === username)) throw new HttpError(400, 'Enter the password');
        passwordEnc = old.passwordEnc;
      }
      if (old?.url !== url) { del.run('offsite_files'); del.run('offsite_status'); }
      set.run('offsite', JSON.stringify({ url, username, keep, passwordEnc }));
      return url;
    },
    clear() { for (const k of ['offsite', 'offsite_files', 'offsite_status']) del.run(k); },
  };
}
