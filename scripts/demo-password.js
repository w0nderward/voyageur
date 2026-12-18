// Preview only: gives the demo person the password "demo", so the login page works with demo / demo.
// Never run this against real data. The sign-in name "demo" is only understood when DEV_LOGIN is on.
import { openDb } from '../server/db.js';
import { hashPassword } from '../server/passwords.js';

const db = openDb(process.env.DATA_DIR || './.preview-data');
const hash = await hashPassword('demo');
db.prepare("UPDATE users SET password_hash = ?, password_changed_at = ?, must_change_password = 0 WHERE iss = 'dev' AND email = 'dev@localhost'").run(hash, Math.floor(Date.now() / 1000));
