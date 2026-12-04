// Prints the CHANGELOG.md section for the current version (used for the GitHub release text).
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const { version } = JSON.parse(read('package.json'));
const section = read('CHANGELOG.md').split(/^## /m).find((s) => s.startsWith(`[${version}]`));
if (!section) { console.error(`CHANGELOG.md has no section for ${version}`); process.exit(1); }
console.log(section.slice(section.indexOf('\n') + 1).trim());
