// A small SMTP client (Node built-ins only) and the admin's email settings.
// The SMTP password is stored encrypted and is never sent back to the browser.
import { connect as netConnect, isIP } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import { randomBytes } from 'node:crypto';
import { HttpError } from './security.js';
import { validEmail } from './passwords.js';

export const SECURITY_MODES = ['starttls', 'tls', 'none'];
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);
const clean = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

// RFC 2047 encoding for header text that is not plain ASCII, split so no header line gets too long.
function headerText(s) {
  const t = clean(s);
  if (/^[\x20-\x7e]*$/.test(t) && !t.includes('=?')) return t;
  const chunks = [];
  let cur = '';
  for (const ch of t) {
    if (Buffer.byteLength(cur + ch) > 42) { chunks.push(cur); cur = ''; }
    cur += ch;
  }
  if (cur) chunks.push(cur);
  return chunks.map((c) => `=?UTF-8?B?${Buffer.from(c).toString('base64')}?=`).join('\r\n ');
}

export function buildMessage({ from, fromName, to, subject, text }) {
  const name = clean(fromName);
  const display = !name ? '' : /^[A-Za-z0-9 _-]+$/.test(name) ? `${name} ` : /^[\x20-\x7e]+$/.test(name) ? `"${name.replace(/["\\]/g, '')}" ` : `${headerText(name)} `;
  const body = Buffer.from(String(text).replace(/\r?\n/g, '\r\n')).toString('base64').replace(/.{76}/g, '$&\r\n');
  return [
    `From: ${display}<${from}>`,
    `To: <${to}>`,
    `Subject: ${headerText(subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomBytes(16).toString('hex')}@${from.split('@')[1]}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    'Auto-Submitted: auto-generated',
    '',
    body,
  ].join('\r\n');
}

// Reads SMTP replies (possibly multi-line) off a socket, one at a time.
function replyReader(socket) {
  let buf = '';
  let lines = [];
  const ready = [];
  let waiting = null;
  let failure = null;
  const pump = () => {
    if (!waiting) return;
    if (ready.length) { const w = waiting; waiting = null; w.resolve(ready.shift()); }
    else if (failure) { const w = waiting; waiting = null; w.reject(failure); }
  };
  const onData = (d) => {
    buf += d.toString('utf8');
    if (buf.length > 65536) { socket.destroy(new Error('The mail server sent too much data')); return; }
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      lines.push(line);
      if (!/^\d{3}-/.test(line)) {
        ready.push({ code: Number(line.slice(0, 3)), lines: lines.map((l) => l.slice(4)), text: line.slice(0, 200) });
        lines = [];
      }
    }
    pump();
  };
  const onError = (e) => { failure = e; pump(); };
  const onClose = () => { failure ||= new Error('The mail server closed the connection'); pump(); };
  socket.on('data', onData).on('error', onError).on('close', onClose);
  return {
    next: () => new Promise((resolve, reject) => { waiting = { resolve, reject }; pump(); }),
    idle: () => !buf && !lines.length && !ready.length,
    detach: () => { socket.off('data', onData).off('close', onClose); },
  };
}

export async function sendMail(smtp, message, { timeoutMs = 20_000, tlsOptions = {} } = {}) {
  const { host, port, security, username, password, from, fromName } = smtp;
  const { to } = message;
  if (!validEmail(from) || !validEmail(to)) throw new Error('Invalid email address');
  if (security === 'none' && username && !LOOPBACK.has(host)) throw new Error('Refusing to send the SMTP password without encryption. Use STARTTLS or TLS.');
  const tlsFor = (extra) => ({ ...tlsOptions, ...extra, host, servername: isIP(host) ? undefined : host });
  let socket = security === 'tls' ? tlsConnect(tlsFor({ port })) : netConnect({ host, port });
  let reader = replyReader(socket);
  const timer = setTimeout(() => socket.destroy(new Error('Timed out talking to the mail server')), timeoutMs);
  const expect = async (what, ...codes) => {
    const r = await reader.next();
    if (!codes.includes(r.code)) throw new Error(`${what} was refused: ${r.text}`);
    return r;
  };
  const command = (line, what, ...codes) => { socket.write(`${line}\r\n`); return expect(what, ...codes); };
  const hello = () => command('EHLO voyageur.local', 'EHLO', 250);
  try {
    await expect('The connection', 220);
    let ehlo = await hello();
    if (security === 'starttls') {
      if (!ehlo.lines.some((l) => /^STARTTLS\b/i.test(l))) throw new Error('The mail server does not offer STARTTLS on this port');
      await command('STARTTLS', 'STARTTLS', 220);
      if (!reader.idle()) throw new Error('Unexpected data before encryption started');
      reader.detach();
      socket = tlsConnect(tlsFor({ socket }));
      reader = replyReader(socket);
      await new Promise((resolve, reject) => { socket.once('secureConnect', resolve); socket.once('error', reject); socket.once('close', () => reject(new Error('Encryption setup failed'))); });
      ehlo = await hello();
    }
    if (username) {
      const offered = ehlo.lines.find((l) => /^AUTH[ =]/i.test(l)) || '';
      const b64 = (s) => Buffer.from(s).toString('base64');
      if (/\bPLAIN\b/i.test(offered)) {
        await command(`AUTH PLAIN ${b64(`\0${username}\0${password}`)}`, 'Sign-in', 235);
      } else if (/\bLOGIN\b/i.test(offered)) {
        await command('AUTH LOGIN', 'Sign-in', 334);
        await command(b64(username), 'Sign-in', 334);
        await command(b64(password), 'Sign-in', 235);
      } else throw new Error('The mail server offers no supported sign-in method (PLAIN or LOGIN)');
    }
    await command(`MAIL FROM:<${from}>`, 'The sender address', 250);
    await command(`RCPT TO:<${to}>`, 'The recipient address', 250, 251);
    await command('DATA', 'DATA', 354);
    const data = buildMessage({ from, fromName, ...message }).replace(/^\./gm, '..');
    await command(`${data}\r\n.`, 'The message', 250);
    socket.write('QUIT\r\n');
  } finally {
    clearTimeout(timer);
    socket.end();
    setTimeout(() => socket.destroy(), 1000).unref();
  }
}

export function createMailer(db, sealer, { tlsOptions } = {}) {
  const get = db.prepare("SELECT v FROM meta WHERE k = 'smtp'");
  const set = db.prepare("INSERT INTO meta (k, v) VALUES ('smtp', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v");
  const del = db.prepare("DELETE FROM meta WHERE k = 'smtp'");
  const stored = () => {
    try { return JSON.parse(get.get()?.v || 'null'); } catch { return null; }
  };
  return {
    configured: () => !!stored(),
    // Safe to send to the admin page: says whether a password is saved, never what it is.
    publicSettings() {
      const s = stored();
      if (!s) return { configured: false, host: '', port: 587, security: 'starttls', username: '', from: '', fromName: 'Voyageur', hasPassword: false };
      const { passwordEnc, ...rest } = s;
      return { configured: true, ...rest, hasPassword: !!passwordEnc };
    },
    save(b) {
      const old = stored();
      const host = clean(b.host).toLowerCase();
      const port = Number(b.port);
      const username = clean(b.username);
      const from = clean(b.from).toLowerCase();
      const fromName = clean(b.fromName).replace(/[<>]/g, '').slice(0, 60);
      if (!host || host.length > 253 || !/^[a-z0-9.:_-]+$/.test(host)) throw new HttpError(400, 'Enter the mail server name, like smtp.example.com');
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new HttpError(400, 'The port must be a number from 1 to 65535');
      if (!SECURITY_MODES.includes(b.security)) throw new HttpError(400, 'Choose STARTTLS, TLS or none');
      if (!validEmail(from)) throw new HttpError(400, 'Enter a valid "from" email address');
      if (username.length > 254) throw new HttpError(400, 'That username is too long');
      const given = typeof b.password === 'string' ? b.password : '';
      if (given.length > 512 || /[\u0000\r\n]/.test(given)) throw new HttpError(400, 'That password cannot be used');
      let passwordEnc = null;
      if (username) {
        if (b.security === 'none' && !LOOPBACK.has(host)) throw new HttpError(400, 'A username and password need STARTTLS or TLS, so they are not sent in the clear');
        if (given) passwordEnc = sealer.seal(given, 'smtp');
        // A saved password is only reused for the same server and user, so it cannot be redirected elsewhere.
        else if (old?.passwordEnc && old.host === host && old.port === port && old.security === b.security && old.username === username) passwordEnc = old.passwordEnc;
        else throw new HttpError(400, 'Enter the SMTP password');
      }
      set.run(JSON.stringify({ host, port, security: b.security, username, from, fromName, passwordEnc }));
    },
    clear: () => { del.run(); },
    async send(message) {
      const s = stored();
      if (!s) throw new Error('Email is not set up');
      const password = s.passwordEnc ? sealer.open(s.passwordEnc, 'smtp') : '';
      await sendMail({ ...s, password }, message, { tlsOptions });
    },
  };
}
