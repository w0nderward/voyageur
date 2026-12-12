// Loads and validates configuration from environment variables.
// The app refuses to start with an unsafe or incomplete config.
import { readFileSync, existsSync } from 'node:fs';
import { makeProxyTrust } from './security.js';

function loadEnvFile(path) {
  if (!path || !existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

export function loadConfig(env = process.env) {
  if (env === process.env) loadEnvFile(env.VOYAGEUR_ENV_FILE || '.env');
  const errors = [];
  const req = (k) => {
    const v = env[k];
    if (!v) errors.push(`${k} is required`);
    return v || '';
  };

  const appUrl = req('APP_URL').replace(/\/+$/, '');
  let appOrigin = '';
  let secure = true;
  try {
    const u = new URL(appUrl);
    appOrigin = u.origin;
    secure = u.protocol === 'https:';
  } catch {
    errors.push('APP_URL must be a full URL like https://voyageur.example.com');
  }
  const allowInsecure = env.ALLOW_INSECURE_HTTP === '1';
  if (!secure && !allowInsecure) {
    errors.push('APP_URL must use https (set ALLOW_INSECURE_HTTP=1 only for local testing)');
  }

  const keyB64 = req('SECRET_KEY');
  let secretKey = null;
  if (keyB64) {
    secretKey = Buffer.from(keyB64, 'base64');
    if (secretKey.length < 32) errors.push('SECRET_KEY must be at least 32 random bytes, base64 encoded (openssl rand -base64 32)');
  }

  const devAuth = env.DEV_LOGIN === '1';
  const oidc = {
    issuer: (env.OIDC_ISSUER || '').replace(/\/+$/, '') + '/',
    clientId: env.OIDC_CLIENT_ID || '',
    clientSecret: env.OIDC_CLIENT_SECRET || '',
    scopes: env.OIDC_SCOPES || 'openid profile email',
    allowedGroups: (env.OIDC_ALLOWED_GROUPS || '').split(',').map((s) => s.trim()).filter(Boolean),
    adminGroups: (env.OIDC_ADMIN_GROUPS || '').split(',').map((s) => s.trim()).filter(Boolean),
  };
  // Authentik/OIDC is optional: set all three of issuer, client ID and client secret, or none of them.
  const oidcGiven = [env.OIDC_ISSUER, env.OIDC_CLIENT_ID, env.OIDC_CLIENT_SECRET].filter(Boolean).length;
  oidc.enabled = oidcGiven === 3;
  const localLogin = env.LOCAL_LOGIN !== '0';
  if (!devAuth) {
    if (oidcGiven > 0 && oidcGiven < 3) {
      const missing = [['OIDC_ISSUER', env.OIDC_ISSUER], ['OIDC_CLIENT_ID', env.OIDC_CLIENT_ID], ['OIDC_CLIENT_SECRET', env.OIDC_CLIENT_SECRET]]
        .filter(([, v]) => !v).map(([k]) => k);
      errors.push(`Authentik login is only partly set up: ${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} missing. Set all three, or remove the others to use local accounts only.`);
    }
    if (!oidc.enabled && !localLogin) errors.push('No way to sign in: set the OIDC_* settings for Authentik, or leave LOCAL_LOGIN on.');
    if (oidc.enabled && !/^https?:\/\//.test(env.OIDC_ISSUER)) errors.push('OIDC_ISSUER must be a full URL like https://auth.example.com/application/o/voyageur/');
  } else if (secure || !allowInsecure) {
    errors.push('DEV_LOGIN=1 is only allowed together with ALLOW_INSECURE_HTTP=1 on an http:// APP_URL');
  }

  const num = (k, d, min, max) => {
    const raw = env[k];
    if (raw === undefined || raw === '') return d;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) {
      errors.push(`${k} must be a number between ${min} and ${max}`);
      return d;
    }
    return n;
  };

  const cfg = {
    appUrl,
    appOrigin,
    secure,
    host: env.HOST || '127.0.0.1',
    port: num('PORT', 3000, 1, 65535),
    dataDir: env.DATA_DIR || './data',
    secretKey,
    trustProxy: null,
    trustProxyLegacy: false,
    devAuth,
    localLogin,
    oidc,
    sessionHours: num('SESSION_HOURS', 24 * 7, 1, 24 * 90),
    sessionIdleHours: num('SESSION_IDLE_HOURS', 48, 1, 24 * 90),
    garminSyncHours: num('GARMIN_SYNC_HOURS', 6, 0, 168),
    garminHistoryDays: num('GARMIN_HISTORY_DAYS', 1095, 30, 7300),
    garminBase: env.GARMIN_BASE_URL || 'https://personal.connectapi.garmin.com',
    garminPauseMs: num('GARMIN_PAUSE_MS', 600, 0, 10000),
    garminRoutesPerSync: num('GARMIN_ROUTES_PER_SYNC', 300, 0, 5000),
    logLevel: env.LOG_LEVEL || 'info',
    backupHours: num('BACKUP_HOURS', 24, 0, 720),
    backupKeep: num('BACKUP_KEEP', 14, 1, 365),
  };
  // TRUSTED_PROXIES lists the reverse proxy addresses allowed to set X-Forwarded-For. The older
  // TRUST_PROXY=1 (trust any peer) now only trusts loopback and private-network peers, with a warning.
  try {
    if (env.TRUSTED_PROXIES) cfg.trustProxy = makeProxyTrust(env.TRUSTED_PROXIES);
    else if (env.TRUST_PROXY === '1') { cfg.trustProxy = makeProxyTrust('private'); cfg.trustProxyLegacy = true; }
  } catch (e) {
    errors.push(`TRUSTED_PROXIES: ${e.message}`);
  }
  if (errors.length) {
    const e = new Error('Invalid configuration:\n  - ' + errors.join('\n  - '));
    e.configErrors = errors;
    throw e;
  }
  return cfg;
}
