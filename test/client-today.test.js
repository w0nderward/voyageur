// The pages tell the server what day it is where the person is. Without ?today= the server falls back
// to the UTC date, which in the evening west of Greenwich is already tomorrow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PUBLIC = join(import.meta.dirname, '..', 'public');
// Reads that work out "today" on the server.
const DATED = /^\/api\/(game|load-cards|goals|calendar|progress|side|dashboard|range|nutrition|monitor|journal|bp|cycle|timeline|rings\/month|strength\/muscles|wrapped|recap|predict|trends|sync-health|zones-weekly|baselines|scores\/history|body-age\/history|activities\/\$\{[^}]+\})(\?|$)/;

test('every read that depends on the date sends the local day', () => {
  const missing = [];
  for (const name of readdirSync(PUBLIC).filter((n) => n.endsWith('.js'))) {
    const src = readFileSync(join(PUBLIC, name), 'utf8');
    for (const m of src.matchAll(/api\((['`])(\/api\/[^'`]*)\1(\s*\)|,\s*\{[^}]*\})/g)) {
      const [, , path, rest] = m;
      if (/method:/.test(rest) || !DATED.test(path)) continue;
      const viaQuery = path.includes('${query}') && /const query = `[^`]*today=/.test(src);
      if (!/[?&]today=/.test(path) && !viaQuery) missing.push(`${name}: ${path}`);
    }
  }
  assert.deepEqual(missing, []);
});
