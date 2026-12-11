// Consistent online backups of the SQLite database (VACUUM INTO), with rotation.
import { readdirSync, statSync, mkdirSync, unlinkSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

const NAME = /^voyageur-(\d{8}-\d{6})(-\d+)?\.db$/;

export function backupDir(dataDir) {
  return join(dataDir, 'backups');
}

export function listBackups(dataDir) {
  const dir = backupDir(dataDir);
  try {
    return readdirSync(dir).filter((f) => NAME.test(f)).map((f) => {
      const st = statSync(join(dir, f));
      return { file: f, path: join(dir, f), size: st.size, at: Math.floor(st.mtimeMs / 1000) };
    }).sort((a, b) => b.at - a.at || (a.file < b.file ? 1 : -1));
  } catch {
    return [];
  }
}

// spare: the name of a backup that rotation must leave alone (the one about to be restored).
export function backupNow(db, dataDir, { keep = 14, spare = null } = {}) {
  if (dataDir === ':memory:') throw new Error('No data directory (in-memory database)');
  const dir = backupDir(dataDir);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  let file = join(dir, `voyageur-${stamp}.db`);
  for (let i = 1; listBackups(dataDir).some((b) => b.path === file); i++) file = join(dir, `voyageur-${stamp}.db`.replace('.db', `-${i}.db`));
  db.prepare('VACUUM INTO ?').run(file);
  try { chmodSync(file, 0o600); } catch { /* best effort */ }
  const all = listBackups(dataDir);
  for (const old of all.slice(keep)) if (old.file !== spare) unlinkSync(old.path);
  return { file: file.split('/').pop(), size: statSync(file).size };
}
