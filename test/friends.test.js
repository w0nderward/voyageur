// Friends, invitations and email: against a fake SMTP server, plain and with STARTTLS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as tcpServer } from 'node:net';
import { TLSSocket, createSecureContext } from 'node:tls';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/index.js';
import { loadConfig } from '../server/config.js';
import { sendMail, buildMessage } from '../server/mailer.js';
import { listen, Browser } from './fixtures.js';

const PW = 'correct horse battery staple';
const quiet = { debug() {}, info() {}, warn() {}, error: console.error };

async function fakeSmtp({ tls = null } = {}) {
  const mails = [];
  const auths = [];
  const srv = tcpServer((raw) => {
    let sock = raw;
    let buf = '';
    let data = null;
    let to = '';
    let secure = false;
    const say = (l) => sock.write(`${l}\r\n`);
    const onData = (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (data !== null) {
          if (line === '.') { mails.push({ to, raw: data, secure }); data = null; say('250 queued'); } else data += `${line}\n`;
        } else if (/^EHLO/.test(line)) { say('250-fake'); if (tls && !secure) say('250-STARTTLS'); say('250 AUTH PLAIN LOGIN'); }
        else if (line === 'STARTTLS') {
          say('220 go');
          sock.off('data', onData);
          sock = new TLSSocket(raw, { isServer: true, secureContext: createSecureContext(tls) });
          secure = true;
          sock.on('data', onData).on('error', () => {});
          return;
        } else if (/^AUTH PLAIN /.test(line)) { auths.push({ value: Buffer.from(line.slice(11), 'base64').toString(), secure }); say('235 ok'); }
        else if (/^MAIL/.test(line)) say('250 ok');
        else if (/^RCPT/.test(line)) { to = line.match(/<(.*)>/)[1]; say(to.startsWith('bounce') ? '550 no such user' : '250 ok'); }
        else if (line === 'DATA') { data = ''; say('354 go'); }
        else if (line === 'QUIT') { say('221 bye'); sock.end(); }
        else say('500 what');
      }
    };
    sock.on('data', onData).on('error', () => {});
    say('220 fake ready');
  });
  const port = await listen(srv);
  return { port, mails, auths, close: () => srv.close() };
}
const bodyOf = (mail) => Buffer.from(mail.raw.split('\n\n')[1], 'base64').toString();
const tokenIn = (s) => s.match(/\/invite#([A-Za-z0-9_-]+)/)[1];

async function start() {
  const dataDir = mkdtempSync(join(tmpdir(), 'voyageur-friends-'));
  const holder = createServer();
  const port = await listen(holder);
  holder.close();
  const cfg = loadConfig({ APP_URL: `http://127.0.0.1:${port}`, ALLOW_INSECURE_HTTP: '1', SECRET_KEY: randomBytes(32).toString('base64'), DATA_DIR: dataDir });
  const app = createApp(cfg, { log: quiet });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  async function call(b, method, path, json) {
    const res = await b.fetch(path, { method, json });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  }
  async function signIn(email) {
    const b = new Browser(cfg.appUrl);
    assert.equal((await call(b, 'POST', '/auth/local', { email, password: PW })).status, 200);
    b.csrf = (await call(b, 'GET', '/api/me')).body.csrf;
    return b;
  }
  async function person(email, name, admin = false) {
    await app.auth.createLocalUser({ email, name, password: PW, admin });
    return signIn(email);
  }
  const guest = () => new Browser(cfg.appUrl);
  return { cfg, app, call, person, guest, close: () => { app.close(); rmSync(dataDir, { recursive: true, force: true }); } };
}

test('invitations, sign-up rules, friend visibility and removal', async (t) => {
  const s = await start();
  t.after(s.close);
  const smtp = await fakeSmtp();
  t.after(smtp.close);
  const { call } = s;
  const ada = await s.person('ada@example.com', 'Ada', true);
  const bob = await s.person('bob@example.com', 'Bob');

  // Email: admin only, password kept secret, never reused for another server.
  const settings = { host: '127.0.0.1', port: smtp.port, security: 'none', username: 'mailer', password: 'smtp-secret', from: 'voyageur@example.com', fromName: 'Voyageur' };
  assert.equal((await call(bob, 'GET', '/api/admin/email')).status, 403);
  assert.equal((await call(bob, 'PUT', '/api/admin/email', settings)).status, 403);
  assert.equal((await call(bob, 'POST', '/api/invites', { email: 'x@example.com' })).status, 400, 'no email before setup');
  assert.equal((await call(ada, 'PUT', '/api/admin/email', settings)).status, 200);
  const shown = await call(ada, 'GET', '/api/admin/email');
  assert.equal(shown.body.smtp.hasPassword, true);
  assert.ok(!JSON.stringify(shown.body).includes('smtp-secret'));
  assert.ok(!s.app.db.prepare("SELECT v FROM meta WHERE k = 'smtp'").get().v.includes('smtp-secret'));
  assert.equal((await call(ada, 'PUT', '/api/admin/email', { ...settings, password: '' })).status, 200, 'kept for the same server');
  assert.equal((await call(ada, 'PUT', '/api/admin/email', { ...settings, host: 'localhost', password: '' })).status, 400);
  assert.equal((await call(ada, 'PUT', '/api/admin/email', { ...settings, host: 'mail.example.com' })).status, 400, 'no clear-text password');
  assert.equal((await call(ada, 'POST', '/api/admin/email/test', { to: 'ada@example.com' })).status, 200);
  assert.equal(smtp.auths.at(-1).value, '\0mailer\0smtp-secret');

  // A member's invitation cannot create accounts unless an admin allows it.
  const bobLink = tokenIn((await call(bob, 'POST', '/api/invites', {})).body.url);
  const join1 = { token: bobLink, name: 'Cat', username: 'cat-runs', email: 'cat@example.com', password: PW };
  assert.equal((await call(s.guest(), 'POST', '/api/invites/preview', { token: bobLink })).body.canSignUp, false);
  assert.equal((await call(s.guest(), 'POST', '/api/invites/signup', join1)).status, 403);
  assert.equal((await call(bob, 'PUT', '/api/admin/invites', { signup: true })).status, 403);
  assert.equal((await call(bob, 'POST', '/api/invites/accept', { token: bobLink })).status, 400, 'own invitation');
  assert.equal((await call(ada, 'POST', '/api/invites/accept', { token: bobLink })).status, 200);
  assert.equal((await call(ada, 'POST', '/api/invites/accept', { token: bobLink })).status, 404, 'works once');

  // Emailed invitation from an admin creates an account for that address only.
  assert.equal((await call(ada, 'POST', '/api/invites', { email: 'Dee@Example.com' })).status, 200);
  const mail = smtp.mails.at(-1);
  assert.equal(mail.to, 'dee@example.com');
  const emailed = tokenIn(bodyOf(mail));
  const dee = s.guest();
  const join2 = { token: emailed, name: 'Dee', username: 'dee-runs', email: 'someone-else@example.com', password: PW };
  assert.equal((await call(dee, 'POST', '/api/invites/signup', { ...join2, password: 'short' })).status, 400);
  const both = await Promise.all([call(dee, 'POST', '/api/invites/signup', join2), call(s.guest(), 'POST', '/api/invites/signup', join2)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 404], 'one invitation, one account');
  const users = s.app.db.prepare('SELECT email FROM users ORDER BY id').all().map((u) => u.email);
  assert.deepEqual(users, ['ada@example.com', 'bob@example.com', 'dee@example.com']);

  // A failed send leaves no open invitation behind.
  assert.equal((await call(ada, 'POST', '/api/invites', { email: 'bounce@example.com' })).status, 502);
  assert.equal((await call(ada, 'GET', '/api/friends')).body.invites.length, 0);

  // An invitation for an existing email is not used up by a failed sign-up.
  const again = tokenIn((await call(ada, 'POST', '/api/invites', {})).body.url);
  assert.equal((await call(s.guest(), 'POST', '/api/invites/signup', { ...join1, token: again, email: 'bob@example.com' })).status, 409);
  // A username is needed to sign up, has to be well formed and not reserved, and cannot be one someone already holds.
  for (const username of [undefined, 'a', 'admin', 'bad name', 'dou--ble']) assert.equal((await call(s.guest(), 'POST', '/api/invites/signup', { ...join1, token: again, email: 'eve@example.com', username })).status, 400, String(username));
  assert.equal((await call(s.guest(), 'POST', '/api/invites/signup', { ...join1, token: again, email: 'eve@example.com', username: 'DEE-runs' })).status, 409, 'names are not case sensitive');
  assert.equal((await call(s.guest(), 'POST', '/api/invites/preview', { token: again })).status, 200);

  // A copied link has no address on it, so the address typed gets a code first: nobody can take another
  // person's email just by holding the link.
  const guest = s.guest();
  const join3 = { ...join1, token: again, email: 'fay@example.com', username: 'fay-runs' };
  const first = await call(guest, 'POST', '/api/invites/signup', join3);
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, { needsCode: true, email: 'fay@example.com' });
  const codeMail = smtp.mails.at(-1);
  assert.equal(codeMail.to, 'fay@example.com');
  const code = /\b(\d{6})\b/.exec(bodyOf(codeMail))[1];
  const wrong = code === '000000' ? '111111' : '000000';
  assert.equal((await call(guest, 'POST', '/api/invites/signup', { ...join3, code: wrong })).status, 400);
  assert.equal((await call(guest, 'POST', '/api/invites/signup', { ...join3, email: 'gus@example.com', code })).body.needsCode, true, 'a code is for one address');
  const gusCode = /\b(\d{6})\b/.exec(bodyOf(smtp.mails.at(-1)))[1];
  assert.equal(s.app.db.prepare("SELECT COUNT(*) n FROM users WHERE email IN ('fay@example.com', 'gus@example.com')").get().n, 0);
  assert.equal((await call(guest, 'POST', '/api/invites/signup', { ...join3, email: 'gus@example.com', username: 'gus-runs', code: gusCode })).status, 200);
  assert.equal(s.app.db.prepare("SELECT COUNT(*) n FROM users WHERE email = 'gus@example.com'").get().n, 1);

  // Friends see summaries only.
  const bobId = s.app.db.prepare("SELECT id FROM users WHERE email = 'bob@example.com'").get().id;
  const today = new Date().toISOString().slice(0, 10);
  s.app.db.prepare("INSERT INTO activities (user_id, start_utc, end_utc, local_date, sport, name, duration_s, distance_m, avg_hr, kcal, sources, updated_at) VALUES (?,?,?,?,'run','Home Street loop',1800,5000,151,300,'garmin',0)")
    .run(bobId, Math.floor(Date.now() / 1000), Math.floor(Date.now() / 1000) + 1800, today);
  let list = (await call(ada, 'GET', '/api/friends')).body;
  const seen = list.friends.find((f) => f.id === bobId);
  assert.equal(seen.totals.sessions, 1);
  assert.deepEqual(Object.keys(seen.recent[0]).sort(), ['distance_m', 'duration_s', 'id', 'local_date', 'reactions', 'sport']);
  assert.ok(!/Home Street|bob@example|avg_hr|kcal/.test(JSON.stringify(list.friends)));
  assert.equal((await call(bob, 'PUT', '/api/settings', { share: { heartRate: true } })).status, 400);
  const shared = (await call(ada, 'GET', '/api/feed')).body.items;
  assert.deepEqual(shared.map((a) => [a.owner.name, a.name, a.mine]), [['Bob', 'Home Street loop', false]]);
  assert.ok(!/bob@example|avg_hr|kcal/.test(JSON.stringify(shared)));
  assert.equal((await call(bob, 'GET', '/api/activities/cards?year=' + today.slice(0, 4))).body.items[0].avg_hr, 151);
  assert.equal((await call(s.guest(), 'GET', '/api/feed')).status, 401);
  assert.equal((await s.guest().fetch('/friends/people')).status, 200);
  await call(bob, 'PUT', '/api/settings', { share: { distance: false } });
  let hidden = (await call(ada, 'GET', '/api/friends')).body.friends.find((f) => f.id === bobId);
  assert.equal(hidden.totals.distance_m, null);
  assert.equal(hidden.recent[0].distance_m, null);
  assert.equal(hidden.totals.sessions, 1);
  await call(bob, 'PUT', '/api/settings', { share: { week: false, streak: false, sessions: false, time: false } });
  hidden = (await call(ada, 'GET', '/api/friends')).body.friends.find((f) => f.id === bobId);
  assert.deepEqual([hidden.thisWeek, hidden.streak, hidden.totals.sessions, hidden.totals.duration_s, hidden.recent[0].duration_s, hidden.recent[0].distance_m], [null, null, null, null, null, null]);
  await call(bob, 'PUT', '/api/settings', { share: { recent: false } });
  list = (await call(ada, 'GET', '/api/friends')).body;
  assert.equal(list.friends.find((f) => f.id === bobId).recent, null);
  assert.equal((await call(ada, 'DELETE', `/api/friends/${bobId}`)).status, 200);
  assert.ok(!(await call(bob, 'GET', '/api/friends')).body.friends.some((f) => f.name === 'Ada'));

  // Personal link: only a request, approved by the owner; unknown addresses look the same.
  assert.equal((await call(bob, 'PUT', '/api/friends/handle', { handle: 'Bob-Runs' })).status, 200);
  assert.equal((await call(ada, 'PUT', '/api/friends/handle', { handle: 'bob-runs' })).status, 409);
  assert.equal((await call(ada, 'PUT', '/api/friends/handle', { handle: '../x' })).status, 400);
  assert.equal((await s.guest().fetch('/friend/bob-runs')).status, 200);
  // Add by exact username (with or without @) or exact email; the answer never says whether someone matched.
  const byEmail = await call(ada, 'POST', '/api/friends/requests', { query: 'Bob@Example.com' });
  const byAt = await call(ada, 'POST', '/api/friends/requests', { query: '@bob-runs' });
  assert.deepEqual(byEmail.body, byAt.body);
  const real = await call(ada, 'POST', '/api/friends/requests', { handle: 'bob-runs' });
  const fake = await call(ada, 'POST', '/api/friends/requests', { handle: 'nobody-here' });
  assert.deepEqual(real, fake);
  assert.ok(!(await call(ada, 'GET', '/api/friends')).body.friends.some((f) => f.id === bobId), 'not friends yet');
  const [request] = (await call(bob, 'GET', '/api/friends')).body.requests;
  assert.equal((await call(ada, 'POST', `/api/friends/requests/${request.id}`)).status, 404, 'cannot approve your own');
  assert.equal((await call(bob, 'POST', `/api/friends/requests/${request.id}`)).status, 200);
  assert.ok((await call(ada, 'GET', '/api/friends')).body.friends.some((f) => f.id === bobId));

  // Disabled inviters' links stop working.
  const stale = tokenIn((await call(bob, 'POST', '/api/invites', {})).body.url);
  await call(ada, 'POST', `/api/admin/users/${bobId}`, { action: 'disable' });
  assert.equal((await call(s.guest(), 'POST', '/api/invites/preview', { token: stale })).status, 404);

  // Cross-site calls to the public endpoints are refused.
  const evil = await s.guest().fetch('/api/invites/preview', { method: 'POST', json: { token: again }, headers: { origin: 'https://evil.example' } });
  assert.equal(evil.status, 403);
});

test('a profile picture is seen only by its owner and their friends, and loses its camera details', async (t) => {
  const s = await start();
  t.after(s.close);
  const { call } = s;
  const ada = await s.person('ada@example.com', 'Ada', true);
  const bob = await s.person('bob@example.com', 'Bob');
  const eve = await s.person('eve@example.com', 'Eve');
  const segment = (marker, body) => Buffer.concat([Buffer.from([0xff, marker, 0, body.length + 2]), body]);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe0, Buffer.from('JFIF')), segment(0xe1, Buffer.from('Exif GPS-SECRET')), Buffer.from([0xff, 0xda]), Buffer.alloc(120, 1), Buffer.from([0xff, 0xd9])]);
  assert.equal((await call(ada, 'PUT', '/api/avatar', { jpeg: 'not a picture' })).status, 400);
  assert.equal((await call(ada, 'PUT', '/api/avatar', { jpeg: jpeg.toString('base64') })).status, 200);
  assert.ok(!Buffer.from(s.app.db.prepare('SELECT data FROM avatars').get().data).includes('GPS-SECRET'));
  const id = s.app.db.prepare("SELECT id FROM users WHERE email = 'ada@example.com'").get().id;
  assert.equal((await call(ada, 'GET', `/api/avatar/${id}`)).status, 200);
  assert.equal((await call(bob, 'GET', `/api/avatar/${id}`)).status, 204, 'strangers see nothing, same as having no picture');
  const link = tokenIn((await call(ada, 'POST', '/api/invites', {})).body.url);
  assert.equal((await call(bob, 'POST', '/api/invites/accept', { token: link })).status, 200);
  assert.equal((await call(bob, 'GET', `/api/avatar/${id}`)).status, 200, 'friends see it');
  assert.equal((await call(eve, 'GET', `/api/avatar/${id}`)).status, 204);
  assert.equal((await call(ada, 'DELETE', '/api/avatar')).status, 200);
  assert.equal((await call(bob, 'GET', `/api/avatar/${id}`)).status, 204, 'no picture, no error');
});

test('pages load scripts from per-build addresses that caches cannot confuse', async (t) => {
  const s = await start();
  t.after(s.close);
  const page = await s.guest().fetch('/friends');
  const html = await page.text();
  const app = html.match(/src="(\/v\/[0-9a-f]{12}\/app\.js)"/)[1];
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  assert.match((await s.guest().fetch(app)).headers.get('cache-control'), /immutable/);
  assert.equal((await s.guest().fetch(app.replace(/[0-9a-f]{12}/, '000000000000'))).headers.get('cache-control'), 'no-store');
  assert.equal((await s.guest().fetch('/app.js')).headers.get('cache-control'), 'no-cache');
  const sw = await (await s.guest().fetch('/sw.js')).text();
  assert.ok(sw.includes(`const BASE = '${app.replace('/app.js', '')}';`));
  assert.equal((await s.guest().fetch('/v/000000000000/../server/config.js')).status, 404);
});

test('SMTP: STARTTLS encrypts before the password, and headers cannot be injected', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'voyageur-tls-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem')], { stdio: 'ignore' });
  const cert = readFileSync(join(dir, 'c.pem'));
  const smtp = await fakeSmtp({ tls: { key: readFileSync(join(dir, 'k.pem')), cert } });
  t.after(smtp.close);
  const cfg = { host: '127.0.0.1', port: smtp.port, security: 'starttls', username: 'u', password: 'p', from: 'a@example.com', fromName: 'Voyageur' };
  const message = { to: 'b@example.com', subject: 'Héllo', text: '.leading dot\n' };
  await assert.rejects(sendMail(cfg, message), /self.signed|certificate/i, 'untrusted certificates are refused');
  assert.equal(smtp.auths.length, 0);
  await sendMail(cfg, message, { tlsOptions: { ca: cert } });
  assert.equal(smtp.auths[0].secure, true);
  assert.equal(smtp.mails[0].secure, true);
  assert.equal(bodyOf(smtp.mails[0]), '.leading dot\r\n');

  const plain = await fakeSmtp();
  t.after(plain.close);
  await assert.rejects(sendMail({ ...cfg, port: plain.port }, message), /does not offer STARTTLS/);
  assert.equal(plain.auths.length, 0);
  const built = buildMessage({ from: 'a@example.com', fromName: 'X\r\nBcc: z@example.com', to: 'b@example.com', subject: 'Hi\r\nBcc: z@example.com', text: 'x' });
  assert.ok(!/^Bcc:/m.test(built));
  await assert.rejects(sendMail(cfg, { ...message, to: 'b@example.com>\r\nRCPT TO:<z@example.com' }), /Invalid email/);
});

test('forgot password by email, the About page and the new-person checklist', async (t) => {
  const s = await start();
  t.after(s.close);
  const smtp = await fakeSmtp();
  t.after(smtp.close);
  const { call } = s;
  const ada = await s.person('ada@example.com', 'Ada', true);
  const bob = await s.person('bob@example.com', 'Bob');

  // Without email nothing is sent, and the answer is the same for everyone.
  const quiet1 = await call(s.guest(), 'POST', '/api/auth/forgot', { email: 'bob@example.com' });
  const quiet2 = await call(s.guest(), 'POST', '/api/auth/forgot', { email: 'nobody@example.com' });
  assert.equal(quiet1.status, 200); assert.deepEqual(quiet1.body, quiet2.body);
  assert.equal(smtp.mails.length, 0);
  const settings = { host: '127.0.0.1', port: smtp.port, security: 'none', username: 'mailer', password: 'smtp-secret', from: 'voyageur@example.com', fromName: 'Voyageur' };
  assert.equal((await call(ada, 'PUT', '/api/admin/email', settings)).status, 200);

  const g = s.guest();
  assert.equal((await call(g, 'POST', '/api/auth/forgot', { email: 'Bob@Example.com' })).status, 200);
  // The email goes out after the answer, so the answer cannot tell whether the account exists.
  for (let i = 0; i < 50 && !smtp.mails.length; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(smtp.mails.length, 1);
  const token = /reset#([A-Za-z0-9_-]+)/.exec(bodyOf(smtp.mails[0]))[1];
  assert.equal((await call(g, 'POST', '/api/auth/reset', { token, password: 'short' })).status, 400);
  assert.equal((await call(g, 'POST', '/api/auth/reset', { token, password: 'a brand new long password' })).status, 200);
  assert.equal((await call(g, 'POST', '/api/auth/reset', { token, password: 'a brand new long password' })).status, 400, 'works once');
  assert.equal((await call(s.guest(), 'POST', '/auth/local', { email: 'bob@example.com', password: PW })).status, 401, 'the old password is gone');
  assert.equal((await call(s.guest(), 'POST', '/auth/local', { email: 'bob@example.com', password: 'a brand new long password' })).status, 200);
  assert.equal((await call(bob, 'GET', '/api/me')).status, 401, 'other devices were signed out');

  // About page: anyone signed in reads it, only an admin edits it.
  const about = await call(ada, 'GET', '/api/about');
  assert.equal(about.body.canEdit, true);
  assert.equal((await call(ada, 'PUT', '/api/admin/about', { contact: ' me@example.com ', note: 'Be kind' })).status, 200);
  assert.deepEqual([(await call(ada, 'GET', '/api/about')).body.contact, (await call(ada, 'GET', '/api/about')).body.note], ['me@example.com', 'Be kind']);
  assert.equal((await call(s.guest(), 'GET', '/api/about')).status, 401);
  // An admin's name is listed only once that admin chooses to show it.
  assert.deepEqual(about.body.admins, []);
  assert.equal(about.body.showName, false);
  assert.equal((await call(ada, 'PUT', '/api/settings', { aboutShowName: 'yes' })).status, 400);
  assert.equal((await call(ada, 'PUT', '/api/settings', { aboutShowName: true })).status, 200);
  const shown = (await call(ada, 'GET', '/api/about')).body;
  assert.equal(shown.admins.length, 1);
  assert.equal(shown.showName, true);

  // The checklist ticks off by itself and can be hidden.
  const gs = (await call(ada, 'GET', '/api/getting-started')).body;
  assert.deepEqual(gs.steps.map((x) => [x.id, x.done]), [['username', false], ['source', false], ['heart', false], ['friend', false]]);
  assert.equal(gs.steps.find((x) => x.id === 'source').href, '/connections');
  assert.equal((await call(ada, 'PUT', '/api/friends/handle', { handle: 'ada-runs' })).status, 200);
  assert.equal((await call(ada, 'PUT', '/api/settings', { startedDismissed: true, seenVersion: '0.10.1' })).status, 200);
  const gs2 = (await call(ada, 'GET', '/api/getting-started')).body;
  assert.equal(gs2.dismissed, true); assert.equal(gs2.steps[0].done, true);
  assert.equal((await call(ada, 'PUT', '/api/settings', { seenVersion: 'latest' })).status, 400);
});
