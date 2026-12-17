// Checks that the colour tokens in public/styles.css meet WCAG AA contrast, in both themes and for every accent.
// Usage: node scripts/contrast.js   (exit code 1 when any pair fails)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const hexToRgb = (h) => {
  const s = h.replace('#', '');
  const f = s.length === 3 ? s.replace(/./g, '$&$&') : s;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16));
};
const lum = ([r, g, b]) => [r, g, b].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);

/** WCAG contrast ratio of two #hex colours. */
export function ratio(fg, bg) {
  const [a, b] = [lum(hexToRgb(fg)), lum(hexToRgb(bg))];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// Splits a stylesheet into rules, remembering which @media block each sits in.
function rules(css) {
  const out = [];
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const walk = (s, media) => {
    let i = 0;
    while (i < s.length) {
      const open = s.indexOf('{', i);
      if (open < 0) break;
      let depth = 1, j = open + 1;
      while (j < s.length && depth) { if (s[j] === '{') depth++; else if (s[j] === '}') depth--; j++; }
      const head = s.slice(i, open).trim(), body = s.slice(open + 1, j - 1);
      if (head.startsWith('@media')) walk(body, head);
      else if (!head.startsWith('@')) for (const sel of head.split(',')) out.push({ media, selector: sel.trim(), body });
      i = j;
    }
  };
  walk(src, null);
  return out;
}
const decls = (body) => Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);?/g)].map((m) => [m[1], m[2].trim()]));

function resolve(value, vars, depth = 0) {
  if (depth > 8) return null;
  const v = value.trim();
  if (/^#[0-9a-f]{3,6}$/i.test(v)) return v.length === 4 ? `#${v.slice(1).replace(/./g, '$&$&')}` : v.toLowerCase();
  const ref = v.match(/^var\((--[\w-]+)\)$/);
  if (ref) return vars[ref[1]] ? resolve(vars[ref[1]], vars, depth + 1) : null;
  const mix = v.match(/^color-mix\(in srgb,\s*(.+?)\s+(\d+)%\s*,\s*(.+)\)$/);
  if (mix) {
    const a = resolve(mix[1], vars, depth + 1), b = resolve(mix[3], vars, depth + 1);
    if (!a || !b) return null;
    const p = Number(mix[2]) / 100, [x, y] = [hexToRgb(a), hexToRgb(b)];
    return `#${x.map((c, i) => Math.round(c * p + y[i] * (1 - p)).toString(16).padStart(2, '0')).join('')}`;
  }
  return null; // rgb()/alpha values are not checked
}

// The tokens in force for one theme and one accent (null = the default accent).
function theme(rs, mode, accent) {
  const sel = mode === 'light'
    ? [':root', ':root[data-theme="light"]']
    : mode === 'hero' ? [':root', ':root[data-theme="dark"]', '.hero-stage'] : mode.startsWith('dk-') ? [':root', ':root[data-theme="dark"]', '.dk', `.${mode}`] : [':root', ':root[data-theme="dark"]'];
  const accSel = accent && mode !== 'hero' && !mode.startsWith('dk-') ? (mode === 'light' ? `:root[data-accent="${accent}"]` : `:root[data-theme="dark"][data-accent="${accent}"]`) : null;
  const vars = {};
  for (const s of accSel ? [...sel, accSel] : sel) for (const r of rs) if (r.selector === s && !r.media) Object.assign(vars, decls(r.body));
  return vars;
}

const TEXT = ['--text', '--muted', '--ink-2'];
const FIELDS = ['--lake', '--sun', '--warn', '--danger', '--garmin', '--apple', '--both', '--accent', '--teal-ink'];

/** Every failing pair, as { theme, accent, pair, ratio, need }. */
export function checkTheme(css) {
  const rs = rules(css);
  const accents = [null, ...new Set([...css.matchAll(/data-accent="([\w-]+)"/g)].map((m) => m[1]))];
  const fails = [];
  const check = (mode, accent, label, fg, bg, need, vars) => {
    const f = resolve(`var(${fg})`, vars), b = resolve(`var(${bg})`, vars);
    if (!f || !b) return;
    const r = ratio(f, b);
    if (r < need) fails.push({ theme: mode, accent: accent || 'default', pair: label, ratio: Math.round(r * 100) / 100, need });
  };
  for (const mode of ['light', 'dark', 'hero', 'dk-plum', 'dk-teal', 'dk-moss']) {
    for (const accent of mode === 'hero' || mode.startsWith('dk-') ? [null] : accents) {
      const v = theme(rs, mode, accent);
      for (const bg of ['--bg', '--surface', '--surface-2']) for (const t of TEXT) check(mode, accent, `${t} on ${bg}`, t, bg, 4.5, v);
      const dk = mode.startsWith('dk-'); // on a gradient card only text, links and buttons are used
      for (const bg of dk ? ['--bg'] : ['--bg', '--surface']) for (const t of dk ? ['--accent'] : FIELDS) check(mode, accent, `${t} on ${bg}`, t, bg, 4.5, v);
      if (!dk) check(mode, accent, '--accent on --accent-soft', '--accent', '--accent-soft', 4.5, v);
      check(mode, accent, '--on-accent on --accent', '--on-accent', '--accent', 4.5, v);
      for (const pn of ['--pastel-1', '--pastel-2', '--pastel-3', '--pastel-4']) for (const t of ['--text', '--muted']) check(mode, accent, `${t} on ${pn}`, t, pn, 4.5, v);
      check(mode, accent, '--pill-text on --pill', '--pill-text', '--pill', 4.5, v);
      check(mode, accent, '--lime-ink on --lime', '--lime-ink', '--lime', 4.5, v);
    }
  }
  return fails;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const fails = checkTheme(readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8'));
  for (const f of fails) console.log(`${f.theme.padEnd(5)} ${f.accent.padEnd(10)} ${f.pair}: ${f.ratio} (needs ${f.need})`);
  console.log(fails.length ? `${fails.length} failing pairs` : 'All colour pairs pass AA.');
  process.exit(fails.length ? 1 : 0);
}
