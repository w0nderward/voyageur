# Plum / teal / lime reskin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle Voyageur to the plum/teal/lime-on-cream look in light and dark, with bundled fonts and a plum hero card on Home.

**Architecture:** Keep the existing variable names in `public/styles.css` and remap their values, add new tokens, convert hard-coded colours to tokens, then restyle chrome, cards and Home hero. Fonts are committed woff2 files served by the existing static server. No markup or behaviour change beyond the hero class.

**Tech Stack:** Plain CSS, Node 22 built-in test runner, `pyftsubset` (fontTools) for one-off font subsetting, headless Chrome for screenshots. No npm dependencies.

**Spec:** `docs/superpowers/specs/2026-12-17-plum-teal-reskin-design.md`

## Global Constraints

- CSP stays exactly as is: `style-src 'self'`, `font-src 'self'` (`server/security.js`). Fonts come from `public/fonts/`.
- Zero npm dependencies. Node 22.13+.
- Fonts are SIL OFL 1.1: Newsreader (roman + italic variable), Schibsted Grotesk (variable), Space Mono Regular. Ship each OFL text next to the files.
- Light tokens: canvas `#F6F3EE`, card `#FFFFFF`, ink `#1D0E30`, ink-2 `#4A3D5C`, ink-3 `#675B78`, hairline `rgba(29,14,48,.10)`, plum `#26123D`, teal `#0E7C76`, teal-ink `#0A635F`, teal-tint `#E4F2F0`, lime `#D4F054`.
- Dark tokens: canvas `#120A1C`, card `#1C1229`, ink `#F3EEF8`, teal `#3CC2BA`.
- Every text/background pair is WCAG AA (4.5:1 body, 3:1 large text/UI) in both themes and for all 15 accents; adjust shades that fail.
- Existing variable names (`--bg`, `--surface`, `--surface-2`, `--text`, `--muted`, `--line`, `--accent`, `--accent-soft`, `--on-accent`) keep working.
- Branch `reskin-plum-teal` from `origin/main` (f4975cb); never stack on PR #78. Patch bump via `npm run release -- patch` only; entry under Unreleased in `CHANGELOG.md`. One PR against main, opened with `gh api` (REST; GraphQL is blocked).
- `npm test` stays green (331 tests at start).

## Review Focus

- Dark mode with each of the 15 accents: accent text on `--card` stays readable (task 2 test).
- `prefers-reduced-motion`: the live dot does not animate (task 4 check).
- Font files missing or blocked: page still renders with system fallbacks (task 1 test asserts the stack).
- Long headlines and large numbers at 320px width do not overflow the hero (task 5 screenshot).
- Existing app-icon theme (forest/gold/night/day) and manifest still apply after the palette change (task 6).

---

### Task 1: Fonts and static serving

**Files:**
- Create: `public/fonts/` (Newsreader-roman.woff2, Newsreader-italic.woff2, SchibstedGrotesk.woff2, SpaceMono-Regular.woff2, and an `OFL-<family>.txt` for each), `scripts/fonts.md` (the exact fetch/subset commands used, for reproducibility)
- Modify: `server/index.js` (MIME map near line 75), `public/styles.css` (top: `@font-face` and `--serif`, `--sans`, `--mono` tokens)
- Test: `test/fonts.test.js`

**Interfaces:**
- Produces: CSS tokens `--serif`, `--sans`, `--mono`; static path `/fonts/<file>.woff2` served as `font/woff2`.

- [ ] **Step 1: Write failing tests in `test/fonts.test.js`:** `serves woff2 with font/woff2 type` (GET `/fonts/SchibstedGrotesk.woff2` → 200, `content-type` `font/woff2`), `CSP font-src is self only` (response header contains `font-src 'self'` and no `fonts.googleapis`), `font stacks have system fallbacks` (styles.css `--serif` contains `Georgia` or `serif`, `--sans` contains `system-ui`, `--mono` contains `ui-monospace`). Follow the server-start helper pattern in `test/security.test.js`.
- [ ] **Step 2: Run** `node --test test/fonts.test.js`. Expected: FAIL (404 / missing tokens).
- [ ] **Step 3: Fetch and subset fonts.** Source URLs: `https://raw.githubusercontent.com/google/fonts/main/ofl/{newsreader,schibstedgrotesk,spacemono}/…` (variable TTFs plus `OFL.txt`). `pip install --break-system-packages brotli`, then `pyftsubset … --flavor=woff2 --unicodes=U+0020-007E,U+00A0-00FF,U+2013,U+2014,U+2018-201D,U+2022,U+2026,U+2190-2193,U+00B0,U+00B7 --layout-features='*'` keeping the variable axes. Record commands in `scripts/fonts.md`. Target total under 250 KB.
- [ ] **Step 4: Add `.woff2` → `font/woff2` to the MIME map in `server/index.js`.** Add four `@font-face` blocks (`font-display: swap`, weight ranges 300–700 for Schibsted, 400–600 for Newsreader) and the three stack tokens with system fallbacks to `:root`.
- [ ] **Step 5: Run** `node --test test/fonts.test.js`. Expected: PASS. Run `npm test`; expected all pass.
- [ ] **Step 6: Commit** `git add public/fonts scripts/fonts.md server/index.js public/styles.css test/fonts.test.js && git commit -m "Bundle Newsreader, Schibsted Grotesk and Space Mono"`

### Task 2: Palette tokens and contrast checker

**Files:**
- Create: `scripts/contrast.js` (no deps; exports `ratio(fg, bg)`; CLI parses tokens out of `public/styles.css` and prints failing pairs, exit 1 if any)
- Modify: `public/styles.css` (`:root`, dark blocks, the `[data-accent=…]` blocks at ~lines 1247–1280)
- Test: `test/contrast.test.js`

**Interfaces:**
- Produces: `ratio(fgHex: string, bgHex: string): number`; `checkTheme(css: string): { pair: string, theme: 'light'|'dark', accent: string, ratio: number }[]` returning failures only.
- New tokens: `--plum`, `--plum-2`, `--lime`, `--lime-ink`, `--teal`, `--teal-ink`, `--teal-tint`, `--ink-2`, `--ink-3`, `--hair`, `--card-shadow`.

- [ ] **Step 1: Write failing tests:** `ratio('#000','#fff') ≈ 21`, `ratio('#1D0E30','#F6F3EE') >= 4.5`, `checkTheme(readFileSync('public/styles.css')) returns []` (initially fails because tokens aren't there), and `default accent teal passes on card in light and dark`.
- [ ] **Step 2: Run** `node --test test/contrast.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement `scripts/contrast.js`.** Resolve each theme (light, dark) by merging `:root` with that theme's overrides, then each accent's `--accent` over `--surface`, `--accent` as text on `--surface`/`--bg`, `--text`, `--muted`, `--ink-2/3` on `--bg`/`--surface`, `--on-accent` on `--accent`, lime-ink on lime.
- [ ] **Step 4: Remap `:root` and both dark blocks to the Global Constraints values.** Default accent (`data-accent` absent) is brand teal `#0E7C76` light / `#3CC2BA` dark; relabel the default swatch in `ACCENT_LIST` (`public/app.js:23`) from "Green" to "Voyageur" with colour `#3cc2ba`, keep stored value `''`. Existing `teal` accent stays. Adjust any accent shade that fails `checkTheme`.
- [ ] **Step 5: Run** `node scripts/contrast.js` (expected: no failures) and `npm test`.
- [ ] **Step 6: Commit** `git commit -m "New palette tokens and contrast checker"` (add the files by path).

### Task 3: Convert hard-coded colours

**Files:**
- Modify: `public/styles.css`, and inline colours in `public/*.js` where they are theme colours (provider/chart palettes stay)
- Test: `test/palette.test.js`

**Interfaces:**
- Consumes: tokens from Task 2.
- Produces: allow-list constant in the test (provider brand colours, chart series palettes, hero gradient stops, accent definition lines).

- [ ] **Step 1: Write failing test `no stray hex colours in styles.css`:** strip comments, the accent-definition lines and allow-listed declarations (`--garmin`, `--apple`, `--both`, `--lake`, `--sun`, hero gradient, zone colours), and assert no `#xxxxxx` remains outside `:root`/theme blocks.
- [ ] **Step 2: Run it.** Expected: FAIL listing roughly 240 hits.
- [ ] **Step 3: Convert** each hit to the matching token (surface/line/text/muted/accent) or add a named token when it is a distinct role; use `color-mix()` for tints as the file already does. Work top to bottom of the file.
- [ ] **Step 4: Run** the test, then `node scripts/contrast.js`, then `npm test`. All pass.
- [ ] **Step 5: Commit** `git commit -m "Move hard-coded colours onto tokens"`.

### Task 4: Chrome and components

**Files:**
- Modify: `public/styles.css` (header.top, nav.tabs, nav.subtabs, .card, buttons, .switch, .goal-chip, form fields, callouts, `.live-dot`)
- Test: `test/palette.test.js` (extend)

- [ ] **Step 1: Extend tests:** `cards have hairline border and radius 20px`, `reduced motion disables live-dot animation` (assert a `@media (prefers-reduced-motion: reduce)` block contains `.live-dot` with `animation: none`).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Headings (`h1,h2,.card-head h2`) use `--serif` weight 500, letter-spacing `-.02em`; subtitle italic. Labels/tab text/units use `--mono` uppercase small. `.card`: white, `1px solid var(--hair)`, radius 20px, `--card-shadow: 0 20px 50px -28px rgba(29,14,48,.14)`. Top bar sticky with `backdrop-filter: blur(14px)` over translucent canvas. Primary buttons: pill, lime background, `--lime-ink` text; secondary: pill outline. `.switch` becomes segmented pill. Add `.callout` (teal 3px left border, teal-tint background) and `.live-dot` (lime, 2s pulse).
- [ ] **Step 4: Run** tests and `node scripts/contrast.js`.
- [ ] **Step 5: Commit** `git commit -m "Restyle top bar, tabs, cards and controls"`.

### Task 5: Home hero

**Files:**
- Create: `public/hero-grain.png` (small tileable noise, under 20 KB, generated once with a script noted in `scripts/fonts.md` or a comment in CSS)
- Modify: `public/home.js` (add class `hero-stage` to the card that currently leads Home; read the render function to find it), `public/styles.css`
- Test: `test/home-hero.test.js`

**Interfaces:**
- Produces: CSS class `.hero-stage` (plum gradient `linear-gradient(155deg,#160A24,#26123D 55%,#1A0C2B)`, radius 28px, teal and lime radial glows, grain overlay via `url(/hero-grain.png)`, light text via local token overrides so children using `--text` render light).

- [ ] **Step 1: Write failing test `home leads with a hero-stage card`:** import the Home render with a stub `h`, as other tests do (see `test/client-today.test.js`), assert the first card has class `hero-stage`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Add the class; in CSS override `--text`, `--muted`, `--surface-2`, `--accent` inside `.hero-stage` for light-on-plum; big number weight 300 with `font-variant-numeric: tabular-nums`; headline in `--serif`; `min-width: 0` and `overflow-wrap: anywhere` on the headline for narrow widths. Add `hero-stage` text pairs to `contrast.js` (light ink `#F3EEF8` on `#26123D`, teal `#3CC2BA` on plum).
- [ ] **Step 4: Run** the new test, `node scripts/contrast.js`, `npm test`.
- [ ] **Step 5: Commit** `git commit -m "Plum hero card on Home"`.

### Task 6: Visual pass, release, PR

**Files:**
- Modify: `CHANGELOG.md`, `package.json` (via release script), screens as defects are found

- [ ] **Step 1: Run** `npm run preview` (demo data, port 3919) and screenshot with headless Chrome (login, Home, Activities, Connections, Friends, Settings) in light and dark at 390px and 1280px, plus Home at 320px. Fix leaks (old greens/grays, inline-style colours, chart axes) as separate small commits. Confirm the icon theme setting still switches `manifest-*.webmanifest` and the browser console shows no CSP violations.
- [ ] **Step 2: Run** `npm test` and `node scripts/contrast.js`. Expected: all pass, no failures.
- [ ] **Step 3: Add an Unreleased entry in `CHANGELOG.md`** (new look: cream/plum/teal/lime, bundled fonts, default accent renamed Voyageur, how to pick the older colours), then `npm run release -- patch`.
- [ ] **Step 4: Push and open the PR** against `main` with `git push -u origin reskin-plum-teal` and `gh api repos/w0nderward/voyageur/pulls -f title=… -f head=reskin-plum-teal -f base=main -f body=…`. Body: what changed, the screenshots checked, that it conflicts trivially with #78 on version/CHANGELOG. Report the PR link.
