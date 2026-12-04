// Shared by the end-to-end tests: a fake Authentik and a cookie-keeping test browser.
import { createServer } from 'node:http';
import { generateKeyPairSync, createSign, createHash, randomBytes } from 'node:crypto';

export const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
export const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

export function signJwt(payload, key, kid, alg = 'RS256') {
  const head = b64({ alg, kid, typ: 'JWT' });
  const body = b64(payload);
  const sig = createSign('sha256').update(`${head}.${body}`).sign(alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key);
  return `${head}.${body}.${sig.toString('base64url')}`;
}

export const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const jwk = { ...rsa.publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' };

export async function fakeAuthentik() {
  const codes = new Map();
  let port;
  const srv = createServer((req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${port}`);
    const iss = `http://127.0.0.1:${port}/application/o/voyageur/`;
    const json = (o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/application/o/voyageur/.well-known/openid-configuration') {
      return json({
        issuer: iss,
        authorization_endpoint: `http://127.0.0.1:${port}/application/o/authorize/`,
        token_endpoint: `http://127.0.0.1:${port}/application/o/token/`,
        userinfo_endpoint: `http://127.0.0.1:${port}/application/o/userinfo/`,
        jwks_uri: `http://127.0.0.1:${port}/application/o/voyageur/jwks/`,
        end_session_endpoint: `http://127.0.0.1:${port}/application/o/voyageur/end-session/`,
      });
    }
    if (u.pathname === '/application/o/voyageur/jwks/') return json({ keys: [jwk] });
    if (u.pathname === '/application/o/token/') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const p = new URLSearchParams(body);
        const auth = Buffer.from(String(req.headers.authorization).slice(6), 'base64').toString();
        const c = codes.get(p.get('code'));
        codes.delete(p.get('code'));
        if (auth !== 'voyageur:s3cret' || !c) return json({ error: 'invalid_grant' }, 400);
        if (createHash('sha256').update(p.get('code_verifier')).digest('base64url') !== c.challenge) return json({ error: 'invalid_grant', d: 'pkce' }, 400);
        const t = Math.floor(Date.now() / 1000);
        const id_token = signJwt({ iss, aud: 'voyageur', sub: c.sub, exp: t + 300, iat: t, nonce: c.nonce, email: `${c.sub}@example.com`, name: c.sub, groups: c.groups }, rsa.privateKey, 'k1');
        json({ access_token: `at-${c.sub}`, id_token, token_type: 'Bearer' });
      });
      return;
    }
    if (u.pathname === '/application/o/userinfo/') {
      const sub = String(req.headers.authorization).replace('Bearer at-', '');
      return json({ sub, email: `${sub}@example.com` });
    }
    res.writeHead(404).end();
  });
  port = await listen(srv);
  return {
    port, srv,
    // What Authentik does after the user signs in: remember the request, hand back a code.
    approve(authorizeUrl, sub, groups) {
      const a = new URL(authorizeUrl);
      const code = randomBytes(8).toString('hex');
      codes.set(code, { sub, groups, nonce: a.searchParams.get('nonce'), challenge: a.searchParams.get('code_challenge') });
      return code;
    },
  };
}

export class Browser {
  constructor(base) { this.base = base; this.jar = {}; this.csrf = ''; }
  async fetch(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    const c = Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; ');
    if (c) headers.cookie = c;
    if (opts.json !== undefined) { headers['content-type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
    if (opts.csrf !== false && opts.method && opts.method !== 'GET') headers['x-csrf-token'] = this.csrf;
    const res = await fetch(this.base + path, { method: opts.method || 'GET', headers, body: opts.body, redirect: 'manual' });
    for (const sc of res.headers.getSetCookie()) {
      const [kv] = sc.split(';');
      const [k, v] = kv.split('=');
      if (/Max-Age=0/.test(sc)) delete this.jar[k]; else this.jar[k] = v;
    }
    return res;
  }
}
