// "What's new": the released sections of CHANGELOG.md, trimmed to plain one-line items for the app to show once.
import { readFileSync } from 'node:fs';

const plain = (s) => s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*`_]{1,3}/g, '').replace(/\s+/g, ' ').trim();
export const cmp = (a, b) => { const x = a.split('.').map(Number); const y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };

// [{ version, date, items: [string] }], newest first. Only top-level bullets; the first sentence of each.
export function parseChangelog(text) {
  const out = [];
  let cur = null;
  for (const line of String(text).split('\n')) {
    const h = /^## \[(\d+\.\d+\.\d+)\](?: - (\d{4}-\d{2}-\d{2}))?/.exec(line);
    if (h) { cur = { version: h[1], date: h[2] || null, items: [] }; out.push(cur); continue; }
    if (/^## /.test(line)) { cur = null; continue; }
    const b = cur && /^- (.+)/.exec(line);
    if (b) {
      const t = plain(b[1]);
      // "Title. First sentence of the description." A long first sentence stands alone.
      const sentences = t.match(/[^.!?]+[.!?]+(?=\s|$)/g) || [t];
      const short = sentences[0].length < 40 && sentences[1];
      const text = short ? `${sentences[0].trim()} ${sentences[1].trim()}` : sentences[0].trim();
      cur.items.push(text.length <= 150 ? text : `${text.slice(0, 150).replace(/\s+\S*$/, '')}…`);
    }
  }
  return out.sort((a, b) => cmp(b.version, a.version));
}

export function loadChangelog(path) {
  try { return parseChangelog(readFileSync(path, 'utf8')); } catch { return []; }
}

// What a person has not seen yet: versions after `seen`, at most `limit`, each with at most 4 items.
export function unseen(entries, seen, limit = 2) {
  return entries.filter((e) => cmp(e.version, seen) > 0).slice(0, limit).map((e) => ({ ...e, items: e.items.slice(0, 4) }));
}
