// Web push without dependencies: VAPID (RFC 8292) and aes128gcm message encryption (RFC 8291).
import { createECDH, createCipheriv, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';

const b64 = (b) => Buffer.from(b).toString('base64url');
const from = (s) => Buffer.from(String(s), 'base64url');

export function encrypt(payload, p256dh, auth, { privateKey, salt = randomBytes(16) } = {}) {
  const server = createECDH('prime256v1');
  if (privateKey) server.setPrivateKey(privateKey); else server.generateKeys();
  const client = from(p256dh);
  const shared = server.computeSecret(client);
  const pub = server.getPublicKey();
  const ikm = Buffer.from(hkdfSync('sha256', shared, from(auth), Buffer.concat([Buffer.from('WebPush: info\0'), client, pub]), 32));
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12));
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header);
  header.writeUInt32BE(4096, 16);
  header[20] = pub.length;
  return Buffer.concat([header, pub, body]);
}

export function newVapidKeys() {
  const e = createECDH('prime256v1');
  e.generateKeys();
  return { publicKey: b64(e.getPublicKey()), privateKey: b64(e.getPrivateKey()) };
}

export function vapidHeader(endpoint, keys, subject, at) {
  const pub = from(keys.publicKey);
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)), d: keys.privateKey } });
  const part = (o) => b64(JSON.stringify(o));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: at + 12 * 3600, sub: subject })}`;
  return `vapid t=${unsigned}.${b64(sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' }))}, k=${keys.publicKey}`;
}

// Messages only ever go to the push services of the major browsers, never to an address of someone's choosing.
const SERVICES = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];

export function allowedEndpoint(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && !u.username && SERVICES.some((r) => r.test(u.hostname)) && String(endpoint).length <= 1000;
  } catch { return false; }
}
