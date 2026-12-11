import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { openDb } from '../server/db.js';
import { backupNow } from '../server/backup.js';
import { createOffsite, folderUrl } from '../server/offsite.js';
import { makeSealer } from '../server/security.js';
import { listen } from './fixtures.js';

test('backups are copied to a WebDAV folder, old copies removed, and the password protected', async (t) => {
  const files = new Map();
  const seen = [];
  const dav = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push(req.headers.authorization);
      if (req.method === 'PUT') files.set(req.url, Buffer.concat(chunks));
      if (req.method === 'DELETE') files.delete(req.url);
      res.writeHead(req.method === 'PUT' ? 201 : 204).end();
    });
  });
  const port = await listen(dav);
  t.after(() => dav.close());
  const dir = mkdtempSync(join(tmpdir(), 'vyoff-'));
  const db = openDb(':memory:');
  const offsite = createOffsite({ db, sealer: makeSealer(randomBytes(32).toString('base64')), dataDir: dir, log: { info() {}, error() {} } });
  const url = `http://127.0.0.1:${port}/b`;
  offsite.save({ url, username: 'me', password: 'pass-word', keep: 1 });
  assert.ok(!JSON.stringify(offsite.publicSettings()).includes('pass-word'));
  const first = backupNow(db, dir).file;
  await offsite.send();
  assert.equal(files.get(`/b/${first}`).subarray(0, 15).toString(), 'SQLite format 3');
  await new Promise((r) => setTimeout(r, 1100));
  const second = backupNow(db, dir).file;
  await offsite.send();
  assert.deepEqual([...files.keys()], [`/b/${second}`]);
  assert.equal(seen[0], `Basic ${Buffer.from('me:pass-word').toString('base64')}`);
  assert.throws(() => offsite.save({ url: 'https://elsewhere.test/', username: 'me' }), /Enter the password/);
  assert.throws(() => folderUrl('http://example.com/dav'), /https/);
  assert.throws(() => folderUrl('https://a:b@example.com/'), /own fields/);
});

test('rotation keeps the backup that is about to be restored, even when it is the oldest', async (t) => {
  const { mkdtempSync, rmSync, existsSync, utimesSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { listBackups } = await import('../server/backup.js');
  const dir = mkdtempSync(join(tmpdir(), 'voyageur-rotate-'));
  const db = openDb(':memory:');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const made = [];
  for (let i = 0; i < 3; i++) {
    const f = backupNow(db, dir, { keep: 3 }).file;
    utimesSync(join(dir, 'backups', f), 1000 + i, 1000 + i); // oldest first
    made.push(f);
  }
  const oldest = made[0];
  backupNow(db, dir, { keep: 3, spare: oldest });
  assert.ok(existsSync(join(dir, 'backups', oldest)), 'the chosen backup is still there');
  assert.equal(listBackups(dir).length, 4, 'one more is kept for now');
  backupNow(db, dir, { keep: 3 });
  assert.ok(!existsSync(join(dir, 'backups', oldest)), 'without spare, rotation works as before');
  assert.equal(listBackups(dir).length, 3);
});

test('automatic backups come every BACKUP_HOURS, not an hour later each time', async (t) => {
  const { mkdtempSync: mk, rmSync, readdirSync } = await import('node:fs');
  const { randomBytes } = await import('node:crypto');
  const { createApp } = await import('../server/index.js');
  const { loadConfig } = await import('../server/config.js');
  const dir = mk(join(tmpdir(), 'voyageur-auto-'));
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.parse('2026-06-01T00:00:00Z') });
  const cfg = loadConfig({ APP_URL: 'http://127.0.0.1:3999', ALLOW_INSECURE_HTTP: '1', SECRET_KEY: randomBytes(32).toString('base64'), DATA_DIR: dir, BACKUP_HOURS: '24' });
  const app = createApp(cfg, { log: { debug() {}, info() {}, warn() {}, error() {} } });
  t.after(() => { t.mock.timers.reset(); app.close(); rmSync(dir, { recursive: true, force: true }); });
  const count = () => readdirSync(join(dir, 'backups')).length;
  app.startBackups();
  t.mock.timers.tick(60_000);
  assert.equal(count(), 1, 'the first one a minute after start');
  // As if that backup had taken half a minute and been saved as done then.
  app.db.prepare("UPDATE meta SET v = ? WHERE k = 'last_backup_at'").run(String(Math.floor(Date.now() / 1000) + 30));
  // The hourly checks fall at 1:01, 2:01 ... so the one after 24 hours is at 24:01 at the latest, not 25:01.
  t.mock.timers.tick(24 * 3600_000);
  assert.equal(count(), 2);
});
