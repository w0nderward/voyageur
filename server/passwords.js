// Local account passwords: scrypt (memory-hard, built into Node), a random salt per password,
// parameters stored with the hash so they can be raised later, constant-time comparison.
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpError } from './security.js';

const N = 2 ** 16; // 64 MiB of memory per hash; ~100-200 ms
const R = 8;
const P = 1;
const KEYLEN = 32;
const MAXMEM = 192 * 1024 * 1024;

// Each check takes 64 MiB while it runs, so only a few run at once and a short queue waits; beyond that
// the server answers "busy" instead of running out of memory under a flood of sign-in attempts.
export const AT_ONCE = 4;
export const QUEUE = 16;
let running = 0;
const waiting = [];
function slot() {
  if (running < AT_ONCE) { running++; return Promise.resolve(); }
  if (waiting.length >= QUEUE) return Promise.reject(new HttpError(503, 'The server is busy. Try again in a moment.'));
  return new Promise((resolve) => waiting.push(resolve));
}
function release() {
  const next = waiting.shift();
  if (next) next(); else running--;
}

const kdf = async (password, salt, n, r, p) => {
  await slot();
  try {
    return await new Promise((resolve, reject) => {
      scrypt(password.normalize('NFKC'), salt, KEYLEN, { N: n, r, p, maxmem: MAXMEM }, (err, key) => (err ? reject(err) : resolve(key)));
    });
  } finally {
    release();
  }
};

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await kdf(password, salt, N, R, P);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, salt, hash] = parts;
  const nn = Number(n), rr = Number(r), pp = Number(p);
  if (!Number.isInteger(nn) || nn < 2 ** 14 || nn > 2 ** 17 || !Number.isInteger(rr) || rr < 1 || rr > 16 || !Number.isInteger(pp) || pp < 1 || pp > 4) return false;
  const expected = Buffer.from(hash, 'base64url');
  const key = await kdf(password, Buffer.from(salt, 'base64url'), nn, rr, pp);
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// A real-looking hash to check against when the account does not exist, so a wrong email and a wrong
// password take the same time and cannot be told apart.
let dummy = null;
export async function burnTime(password) {
  dummy ??= await hashPassword(randomBytes(12).toString('hex'));
  await verifyPassword(password, dummy);
}

const COMMON = new Set(['passwordpassword', 'password1234', '123456789012', 'qwertyuiopas', 'letmeinplease', 'iloveyou1234', 'administrator', 'changemechangeme', 'voyageurvoyageur']);

// Returns an error message, or null when the password is acceptable.
export function passwordProblem(password, { email = '', name = '' } = {}) {
  if (typeof password !== 'string') return 'Enter a password.';
  if ([...password].length < 12) return 'Use at least 12 characters. A few random words in a row works well.';
  if (password.length > 200) return 'That password is too long (200 characters at most).';
  if (/[\u0000-\u001f]/.test(password)) return 'The password contains characters that are not allowed.';
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return 'That password is too common. Pick something less guessable.';
  if (new Set(lower).size < 5) return 'That password has too few different characters.';
  const local = String(email).split('@')[0].toLowerCase();
  if (local.length >= 4 && lower.includes(local)) return 'The password should not contain your email name.';
  const first = String(name).trim().split(/\s+/)[0]?.toLowerCase();
  if (first && first.length >= 4 && lower === first) return 'The password should not be your name.';
  return null;
}

export const normalizeEmail = (e) => String(e || '').trim().toLowerCase();
export const validEmail = (e) => typeof e === 'string' && e.length <= 254 && /^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`]+$/.test(e);
