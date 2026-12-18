# Plum / teal / lime reskin — design

Status: draft for approval (2026-12-17)

## Intent and why

The owner wants Voyageur to have the look and feel of a reference page ("Build your AI coach dashboard"): a warm cream canvas, a deep-plum hero card, teal for actions, lime for "live" and primary pills, serif headlines over a clean sans, hairline-bordered white cards with soft shadows. The aim is for Voyageur to feel like a personal coaching dashboard rather than a generic fitness app. This replaces the unbuilt 2026-12-04 pine-green theme plan (`voyageur-next-theme.md`); the photo login from that plan is a separate, later job.

## Goals

- Plum/teal/lime on cream becomes the default look, in light and dark.
- Headlines in a serif, body in a clean sans, small labels in a mono face.
- Home gets a deep-plum hero "stage" card with a serif headline.
- Top bar, tabs, sub-tabs, cards, buttons, segmented controls and form fields all restyled to match.
- The 15-colour accent picker keeps working (see Decisions).
- Every text/background pair meets WCAG AA contrast in both themes.
- One PR against main, patch release, CHANGELOG entry under Unreleased.

## Non-goals

- No markup or behaviour changes beyond what the hero card needs.
- No dot-matrix numerals, GPS route cards, AI-team panel, icon rail or "Horizon Glass" frosted layout from the reference. Possible follow-ups.
- No photo login, no scene.svg replacement.
- No new npm dependencies.

## Anti-goals

- Leaking old green/gray into some screens (a half-converted app).
- Loosening the Content-Security-Policy to get fonts.
- Text or chart colours that fail contrast in dark mode.

## Constraints

- Strict CSP: `style-src 'self'`, `font-src 'self'`. Fonts must be served from `public/`.
- Zero-npm-dependency policy. Font files are committed assets, not packages.
- Styling is one file, `public/styles.css` (~1,950 lines), driven by CSS variables on `:root`, with dark values under `prefers-color-scheme` and `[data-theme]`. ~524 `var(--)` uses versus ~240 hard-coded hex colours.
- Project rules: branch from fresh `origin/main` (PR #78 is open and is not a base), patch bump only (0.12.7 is taken by PR #78 so expect a trivial `package.json`/CHANGELOG merge conflict, resolved by whichever merges second), secrets never printed.
- Fonts (all SIL OFL 1.1, from google/fonts): Newsreader (variable, roman and italic), Schibsted Grotesk (variable), Space Mono Regular. OFL texts ship alongside the files.

## Approaches considered

1. **Retune what's there (chosen).** Remap the shared variables, convert hard-coded colours to variables, restyle key components. Lowest risk; markup and JS unchanged.
2. Theme layer (`theme.css` overriding the old sheet). Smallest diff, but old colours leak and two systems to maintain.
3. Rebuild the stylesheet. Cleanest result, but touches the many `public/*.js` files that emit markup; high regression risk.

The owner chose 1.

## Design

**Tokens.** Light: canvas `#F6F3EE`, card `#FFFFFF`, ink `#1D0E30` (secondary `#4A3D5C`, tertiary `#675B78`), hairline `rgba(29,14,48,.10)`, plum `#26123D`, teal `#0E7C76` (ink `#0A635F`, tint `#E4F2F0`), lime `#D4F054` with ink `#1D0E30`. Dark: canvas `#120A1C`, card `#1C1229`, ink `#F3EEF8`, teal `#3CC2BA`. The existing variable names (`--bg`, `--surface`, `--text`, `--accent` …) stay, remapped, so unconverted rules still work; new ones are added (`--plum`, `--lime`, `--serif`, `--mono`). Source values are from the reference and are re-checked for contrast; adjust where they fail.

**Type.** Headlines (`h1/h2`, card titles, hero) in Newsreader 500, tight tracking, italic for the one-line subtitle. Body in Schibsted Grotesk. Small uppercase labels and units in Space Mono. Big hero numbers in Schibsted at weight 300 with tabular numerals. Variable fonts as woff2 (subset to Latin plus Latin-1 punctuation), `font-display: swap`, with system serif/sans fallbacks so a missing file never breaks the page.

**Surfaces.** Cards: white, 20px radius, 1px hairline, soft diffused shadow (replacing `--shadow:none` / `border:0`). Page background gets a faint top radial highlight. Pill buttons; primary is lime on plum ink. Segmented pills for the `.switch` controls. Teal left-border callouts for explanatory text. A lime pulsing dot for "live/syncing", disabled under `prefers-reduced-motion`.

**Chrome.** Sticky translucent top bar with blurred backdrop. Tabs and sub-tabs in the mono face, with an underline/teal active state.

**Home hero.** The headline card on Home becomes a plum gradient "stage" (28px radius, subtle radial teal and lime glows, grain overlay served as a small committed file from `public/`, since inline data URIs may not pass the CSP). Serif headline, big light-weight number, lime live dot.

**Dark mode.** Plum-tinted canvas and cards per the tokens above; hero stays plum. Same selectors as today, so the manual light/dark/auto setting keeps working.

**Accent picker (decision, owner can override).** The user's chosen accent tints interactive elements (links, active tab, toggles, focus rings, charts) as today. The default accent becomes the new teal (replacing Green as the default entry). Lime pills and the plum hero are fixed brand colours and do not follow the picker. All 15 accents are contrast-checked on the new cream and plum-dark surfaces; any that fail get an adjusted shade.

**App icons.** The forest/gold/night/day icon variants and manifests are left as they are in this PR (they are images). Their names stay; a refreshed plum icon is a follow-up.

**Chart and data colours.** Provider colours (Garmin, Apple, both), lake/sun series colours and heart-rate zones stay recognisable but are retuned where they clash or fail contrast. Charts use the new tokens for axes, grid and labels.

## Verification

- `npm test` passes (currently 331 tests).
- A script that computes contrast for every text/background token pair in both themes, and for all 15 accents, run as part of the PR (checked in under `scripts/`, no dependencies).
- Grep shows no remaining hard-coded colours outside an allow-list (provider brand colours, chart palettes, the hero's gradient stops).
- Screens checked in a headless browser in light and dark at phone and desktop widths: login, Home, Activities, Connections, Friends, Settings.
- CSP response header unchanged; fonts load with no console violations.

## Left to the builder

Exact woff2 subsetting ranges; precise shadow, blur and spacing values; which individual hard-coded colours map to which token; the hero grain asset; specific adjusted shades for any failing accent; the order in which screens are converted.

## Risks

- ~240 colour conversions across a large stylesheet; some screens built in JS with inline styles may need a second pass.
- Payload grows by roughly 150–250 KB of fonts after subsetting; they are cached and swapped in.
- PR #78 conflict in `package.json` and `CHANGELOG.md` (mechanical).
