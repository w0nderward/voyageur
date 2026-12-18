// Try Voyageur on your own computer with made-up data. Never touches real data.
// Usage: npm run preview   (then open the address it prints)
import { spawnSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const port = process.env.PORT || '3919';
const dir = process.env.PREVIEW_DIR || './.preview-data';
const flags = ['--disable-warning=ExperimentalWarning'];
// The server restarts by itself whenever its code changes, so there is no stopping and starting while you try changes.
const watch = ['--watch', '--watch-path=./server', '--watch-path=./package.json', '--watch-preserve-output'];
const env = { ...process.env, DATA_DIR: dir, PORT: port, DEV_LOGIN: '1', ALLOW_INSECURE_HTTP: '1', APP_URL: `http://127.0.0.1:${port}`, SECRET_KEY: '' };
if (!existsSync(`${dir}/voyageur.db`) && !existsSync(`${dir}`)) {
  console.log('Making demo data…');
  spawnSync(process.execPath, [...flags, 'scripts/demo-data.js'], { env, stdio: 'inherit' });
}
// Older demo data may have no goals yet, so the goal chips would be empty. This only fills in what is missing.
else spawnSync(process.execPath, [...flags, 'scripts/demo-data.js', '--goals'], { env, stdio: 'ignore' });
// Fills any gaps (today's numbers, a route, journal, labs, friends) so every screen shows something. Safe to repeat.
spawnSync(process.execPath, [...flags, 'scripts/demo-fill.js'], { env, stdio: 'inherit' });
// The demo person can also sign in at the login page as "demo" with the password "demo" (preview only).
spawnSync(process.execPath, [...flags, 'scripts/demo-password.js'], { env, stdio: 'inherit' });
// The key is kept with the demo data so a restart does not sign you out.
mkdirSync(dir, { recursive: true });
const keyFile = `${dir}/.preview-key`;
if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32).toString('base64'));
env.SECRET_KEY = readFileSync(keyFile, 'utf8').trim();
console.log(`\nOpen http://127.0.0.1:${port}/auth/login  (Ctrl+C to stop). It restarts when the code changes.\n`);
const child = spawn(process.execPath, [...flags, ...watch, 'server/index.js'], { env, stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
process.on('SIGINT', () => child.kill('SIGINT'));
