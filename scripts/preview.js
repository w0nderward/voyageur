// Try Voyageur on your own computer with made-up data. Never touches real data.
// Usage: npm run preview   (then open the address it prints)
import { spawnSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';

const port = process.env.PORT || '3919';
const dir = process.env.PREVIEW_DIR || './.preview-data';
const flags = ['--disable-warning=ExperimentalWarning'];
const env = { ...process.env, DATA_DIR: dir, PORT: port, DEV_LOGIN: '1', ALLOW_INSECURE_HTTP: '1', APP_URL: `http://127.0.0.1:${port}`, SECRET_KEY: randomBytes(32).toString('base64') };
if (!existsSync(`${dir}/voyageur.db`) && !existsSync(`${dir}`)) {
  console.log('Making demo data…');
  spawnSync(process.execPath, [...flags, 'scripts/demo-data.js'], { env, stdio: 'inherit' });
}
console.log(`\nOpen http://127.0.0.1:${port}/auth/login  (Ctrl+C to stop)\n`);
const child = spawn(process.execPath, [...flags, 'server/index.js'], { env, stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
process.on('SIGINT', () => child.kill('SIGINT'));
