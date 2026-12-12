// Crypto helpers, cookies, request-body limits, rate limiting and security headers.
import { BlockList, isIP } from 'node:net';
import { randomBytes, createHash, createCipheriv, createDecipheriv, hkdfSync, timingSafeEqual } from 'node:crypto';

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

export function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

// AES-256-GCM with a key derived from SECRET_KEY. `context` is bound as AAD so a
// ciphertext copied to another user's row will not decrypt.
export function makeSealer(secretKey) {
  const key = Buffer.from(hkdfSync('sha256', secretKey, Buffer.alloc(0), 'voyageur/secrets/v1', 32));
  return {
    seal(plaintext, context) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, iv);
      c.setAAD(Buffer.from(String(context)));
      const ct = Buffer.concat([c.update(String(plaintext), 'utf8'), c.final()]);
      return ['v1', iv.toString('base64url'), ct.toString('base64url'), c.getAuthTag().toString('base64url')].join('.');
    },
    open(sealed, context) {
      const [v, iv, ct, tag] = String(sealed).split('.');
      if (v !== 'v1') throw new Error('unknown secret format');
      const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
      d.setAAD(Buffer.from(String(context)));
      d.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
    },
  };
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!(k in out)) {
      try { out[k] = decodeURIComponent(v); } catch { /* ignore malformed */ }
    }
  }
  return out;
}

export function cookie(name, value, { maxAge, secure, sameSite = 'Lax', path = '/' } = {}) {
  let s = `${name}=${encodeURIComponent(value)}; Path=${path}; HttpOnly; SameSite=${sameSite}`;
  if (secure) s += '; Secure';
  if (maxAge !== undefined) s += `; Max-Age=${Math.floor(maxAge)}`;
  return s;
}

export class HttpError extends Error {
  constructor(status, message, expose = true, extra = null) {
    super(message);
    this.status = status;
    this.expose = expose;
    this.extra = extra;
  }
}

// Reads a request body. A body that is too large is answered with 413 (the caller sends it, with the
// connection closed afterwards) rather than cut off without a word. With `filter`, each piece passes
// through it as it arrives and only what it keeps counts toward limitBytes; `rawLimit` still caps
// everything that is sent.
export function readBody(req, limitBytes, { filter = null, rawLimit = limitBytes } = {}) {
  return new Promise((resolve, reject) => {
    const tooLarge = () => new HttpError(413, 'Request body too large');
    const len = Number(req.headers['content-length'] || 0);
    if (len > rawLimit) {
      req.resume();
      return reject(tooLarge());
    }
    const chunks = [];
    let size = 0;
    let raw = 0;
    let failed = false;
    req.on('data', (c) => {
      if (failed) return;
      raw += c.length;
      const kept = filter ? filter(c) : c;
      size += kept.length;
      if (size > limitBytes || raw > rawLimit) {
        // Keep reading and dropping what still comes, so the 413 reaches the sender before the connection closes.
        failed = true;
        chunks.length = 0;
        return reject(tooLarge());
      }
      chunks.push(kept);
    });
    req.on('end', () => { if (!failed) resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}

// A filter for readBody that drops the values of some top-level keys of a JSON object as the body
// arrives, so a large part the reader has no use for is neither kept in memory nor counted. Each
// dropped value becomes null. Anything that is not well-formed JSON simply fails to parse later.
export function dropJsonKeys(keys) {
  const wanted = new Set(keys);
  let depth = 0;
  let inStr = false;
  let esc = false;
  let wantKey = false;
  let keyBytes = null;
  let key = '';
  let skipping = false;
  const NULL = Buffer.from('null');
  return (c) => {
    const out = [];
    let from = 0;
    for (let i = 0; i < c.length; i++) {
      const ch = c[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === 0x5c) esc = true;
        else if (ch === 0x22) {
          inStr = false;
          if (keyBytes) { key = Buffer.from(keyBytes).toString(); keyBytes = null; wantKey = false; }
          continue;
        }
        if (keyBytes && keyBytes.length < 64) keyBytes.push(ch);
        continue;
      }
      if (ch === 0x22) { inStr = true; if (depth === 1 && wantKey && !skipping) keyBytes = []; } else if (ch === 0x7b || ch === 0x5b) {
        depth += 1;
        if (depth === 1 && ch === 0x7b) wantKey = true;
      } else if (ch === 0x7d || ch === 0x5d) {
        if (skipping && depth === 1) { skipping = false; from = i; }
        depth -= 1;
      } else if (ch === 0x2c && depth === 1) {
        if (skipping) { skipping = false; from = i; }
        wantKey = true;
      } else if (ch === 0x3a && depth === 1 && !skipping && wanted.has(key)) {
        out.push(c.subarray(from, i + 1), NULL);
        skipping = true;
        key = '';
      }
    }
    if (!skipping) out.push(c.subarray(from));
    return out.length === 1 ? out[0] : Buffer.concat(out);
  };
}

export async function readJson(req, limitBytes, options) {
  const ct = String(req.headers['content-type'] || '');
  if (!ct.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'Content-Type must be application/json');
  const buf = await readBody(req, limitBytes, options);
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

// Fixed-window limiter kept in memory (single process).
export class RateLimiter {
  constructor(limit, windowMs) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.hits = new Map();
    this.timer = setInterval(() => this.sweep(), windowMs).unref();
  }
  take(key) {
    const t = Date.now();
    let e = this.hits.get(key);
    if (!e || t - e.start >= this.windowMs) {
      e = { start: t, n: 0 };
      this.hits.set(key, e);
    }
    e.n += 1;
    return e.n <= this.limit;
  }
  // True when this key has used up its allowance (without counting a new hit).
  blocked(key) {
    const e = this.hits.get(key);
    return !!e && Date.now() - e.start < this.windowMs && e.n >= this.limit;
  }
  reset(key) { this.hits.delete(key); }
  sweep() {
    const t = Date.now();
    for (const [k, e] of this.hits) if (t - e.start >= this.windowMs) this.hits.delete(k);
  }
}

// Which peers may tell us the client address in X-Forwarded-For.
// spec: a comma separated list of addresses and CIDR ranges (TRUSTED_PROXIES), or 'private' for the
// old TRUST_PROXY=1 behaviour, narrowed to loopback and private-network peers. Returns null (trust no one)
// or a function address -> boolean.
const PRIVATE_RANGES = ['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16', '100.64.0.0/10', '::1/128', 'fc00::/7', 'fe80::/10'];
export function makeProxyTrust(spec) {
  const items = spec === 'private' ? PRIVATE_RANGES : String(spec || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!items.length) return null;
  const list = new BlockList();
  for (const item of items) {
    const [addr, bits, extra] = item.split('/');
    const type = isIP(addr) === 6 ? 'ipv6' : isIP(addr) === 4 ? 'ipv4' : null;
    const max = type === 'ipv6' ? 128 : 32;
    if (!type || extra !== undefined || (bits !== undefined && !(/^\d+$/.test(bits) && Number(bits) <= max))) {
      throw new Error(`"${item}" is not an IP address or range like 10.0.0.5 or 10.0.0.0/24`);
    }
    if (bits === undefined) list.addAddress(addr, type);
    else list.addSubnet(addr, Number(bits), type);
  }
  return (address) => {
    const a = normalizeIp(address);
    const type = isIP(a) === 6 ? 'ipv6' : isIP(a) === 4 ? 'ipv4' : null;
    return !!type && list.check(a, type);
  };
}

// "::ffff:10.0.0.5" (IPv4 seen on an IPv6 socket) -> "10.0.0.5".
const normalizeIp = (a) => String(a || '').replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, '$1');

// The client's address. X-Forwarded-For is only read when the connection itself comes from a trusted
// proxy; then it is walked from the right, skipping further trusted proxies, so a value the client
// made up (always on the left) is never used while a real hop exists.
export function clientIp(req, trustProxy) {
  const peer = normalizeIp(req.socket.remoteAddress) || 'unknown';
  if (typeof trustProxy !== 'function' || !trustProxy(peer)) return peer;
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => normalizeIp(s.trim())).filter(Boolean);
  for (let i = xff.length - 1; i >= 0; i--) {
    if (!isIP(xff[i])) return peer; // garbage in the header: fall back to the proxy's own address
    if (!trustProxy(xff[i]) || i === 0) return xff[i];
  }
  return peer;
}

export function securityHeaders(cfg) {
  const h = {
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data: blob: https://tile.openstreetmap.org", // street map under routes
      "font-src 'self'",
      "connect-src 'self'",
      "worker-src 'self'",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(self), payment=(), usb=(), interest-cohort=()',
  };
  if (cfg.secure) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  return h;
}
