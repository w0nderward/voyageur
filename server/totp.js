// Two-step sign-in for password accounts: time-based codes (RFC 6238) plus one-time recovery codes.
// Authentik sign-ins are not asked: Authentik applies its own second factor.
import { createHmac, randomBytes } from 'node:crypto';
import { now } from './db.js';
import { makeSealer, sha256, safeEqual } from './security.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP = 30;

export function base32(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  return bits ? out + ALPHABET[(value << (5 - bits)) & 31] : out;
}

export function fromBase32(text) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of text) {
    value = ((value << 5) | ALPHABET.indexOf(ch)) & 0xffff;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export function totp(secret, step, digits = 6) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const at = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}

// The time step a code belongs to, allowing 30 seconds of clock drift. A step is only accepted once.
export function matchStep(secret, code, time, after = 0) {
  const current = Math.floor(time / STEP);
  for (const step of [current - 1, current, current + 1]) if (step > after && safeEqual(totp(secret, step), code)) return step;
  return null;
}

const tidy = (code) => String(code ?? '').replace(/[\s-]/g, '').toUpperCase().slice(0, 40);

export function createMfa(cfg, db) {
  const sealer = makeSealer(cfg.secretKey);
  const q = {
    row: db.prepare('SELECT email, totp_secret, totp_pending, totp_step, recovery FROM users WHERE id = ?'),
    pending: db.prepare('UPDATE users SET totp_pending = ? WHERE id = ?'),
    enable: db.prepare('UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_step = ?, recovery = ? WHERE id = ?'),
    used: db.prepare('UPDATE users SET totp_step = ? WHERE id = ?'),
    recovery: db.prepare('UPDATE users SET recovery = ? WHERE id = ?'),
    off: db.prepare('UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_step = 0, recovery = NULL WHERE id = ?'),
  };
  const open = (sealed, userId) => fromBase32(sealer.open(sealed, `totp:${userId}`));

  return {
    enabled: (userId) => !!q.row.get(userId)?.totp_secret,
    begin(userId) {
      const secret = base32(randomBytes(20));
      q.pending.run(sealer.seal(secret, `totp:${userId}`), userId);
      const label = encodeURIComponent(q.row.get(userId).email || 'account');
      return { secret, uri: `otpauth://totp/Voyageur:${label}?secret=${secret}&issuer=Voyageur` };
    },
    // Returns the recovery codes (shown once) or null when the code is wrong.
    confirm(userId, code) {
      const r = q.row.get(userId);
      const step = r?.totp_pending ? matchStep(open(r.totp_pending, userId), tidy(code), now()) : null;
      if (step === null) return null;
      const codes = Array.from({ length: 8 }, () => base32(randomBytes(10)).match(/.{4}/g).join('-'));
      q.enable.run(step, JSON.stringify(codes.map((c) => sha256(tidy(c)))), userId);
      return codes;
    },
    // Accepts an app code or an unused recovery code, and uses it up.
    check(userId, code) {
      const r = q.row.get(userId);
      if (!r?.totp_secret) return false;
      const c = tidy(code);
      if (/^\d{6}$/.test(c)) {
        const step = matchStep(open(r.totp_secret, userId), c, now(), r.totp_step);
        if (step === null) return false;
        q.used.run(step, userId);
        return true;
      }
      const left = JSON.parse(r.recovery || '[]');
      const i = left.indexOf(sha256(c));
      if (i < 0) return false;
      left.splice(i, 1);
      q.recovery.run(JSON.stringify(left), userId);
      return true;
    },
    disable: (userId) => q.off.run(userId),
  };
}
