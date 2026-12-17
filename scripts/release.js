// Prepare a new version:  npm run release -- patch|minor|major|X.Y.Z
// Updates package.json, the service worker cache name and CHANGELOG.md. It does not commit or push:
// once the change reaches main, GitHub tests it and publishes the release (or push a signed tag: git tag -s vX.Y.Z).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const read = (p) => readFileSync(path(p), 'utf8');
const die = (m) => { console.error(m); process.exit(1); };

const arg = process.argv[2] || '';
const current = JSON.parse(read('package.json')).version;
const [major, minor, patch] = current.split('.').map(Number);
const next = { major: `${major + 1}.0.0`, minor: `${major}.${minor + 1}.0`, patch: `${major}.${minor}.${patch + 1}` }[arg] || arg;
if (!/^\d+\.\d+\.\d+$/.test(next)) die('Usage: npm run release -- patch|minor|major|X.Y.Z');
if (next === current) die(`Already at ${current}`);

const log = read('CHANGELOG.md');
const unreleased = log.match(/## \[Unreleased\]\n([\s\S]*?)(?=\n## \[|$)/);
if (!unreleased?.[1].trim()) die('Describe the changes under "## [Unreleased]" in CHANGELOG.md first.');
const date = new Date().toISOString().slice(0, 10);
writeFileSync(path('CHANGELOG.md'), log.replace('## [Unreleased]\n', `## [Unreleased]\n\n## [${next}] - ${date}\n`));
writeFileSync(path('package.json'), read('package.json').replace(`"version": "${current}"`, `"version": "${next}"`));
writeFileSync(path('public/sw.js'), read('public/sw.js').replace(/const VERSION = '[^']*';/, `const VERSION = 'voyageur-${next}';`));
console.log(`${current} -> ${next}. Check the diff, then commit.`);
