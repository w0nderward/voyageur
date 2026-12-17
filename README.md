# Voyageur

A self-hosted training dashboard for you and the people on your Authentik. It pulls workouts and
body metrics from **Garmin** (personal API key) and/or **Apple Health** (export file in the PWA, or
an iOS Shortcut) and keeps every session and day **once**, however many sources recorded it.

Inspired by [peakreel](https://github.com/peakreel/peakreel), which is a single-user, local-only tool.
Voyageur is written from scratch as a multi-user server app.

- **Dashboard:** "am I on track?" (this week vs your usual week), year totals vs the same point last
  year, sessions per week, distance by month, sports, records, streaks, and body trends (resting HR,
  HRV, sleep, steps, weight, VO₂ max).
- **Year in review** (during December, for that year): a Spotify-Wrapped-style story you tap through: days you showed up, hours,
  distance and climbing (with fun comparisons), top sport, biggest month, your weekly rhythm and
  time of day, longest streak, big days, body trends, vs last year, and a "training personality".
  It ends with a 1080×1920 image to share or save (training totals only, never heart rate, sleep
  or weight). Tap right/left, hold to pause.
- **Profile:** nickname, units, which source wins, privacy for the year in review, signed-in
  devices (sign out one or all others), connections, account activity, export, delete account.
- **Admin page:** overview (version, users, database and disk, last backup, Garmin health, config),
  people (sync, sign out, disable/enable, make/remove admin, delete), jobs (sync everyone, backup,
  clean up sessions, re-apply priorities, integrity check, compact), backups, and a filterable
  audit log of sign-ins, admin actions and account changes.
- **Friends:** invite people from your Profile by email or with a one-time link, or share a custom
  `/friend/your-name` address and approve who asks. You choose what friends see: sessions this week, streak, year session
  count, distance, time and their workouts. Heart rate, sleep, weight and steps are never shared.
- **Feed:** your own and friends' workouts from the last 90 days as cards, with the workout name, route map
  and photos. Each can be switched off on your Profile, and friends never see the area around where a route starts and ends (small, medium or large: roughly 300 m to 1.8 km, your choice under Friends).
- **Activity:** one continuous list of your workouts grouped by week, with search and filter chips. Every session has a badge showing where it came from (Garmin, Apple, or both).
  Open one to see its details, fix it, add notes and effort, or remove a bad recording. You can also
  add sessions by hand.
- **Calendar:** a month view and a heatmap of the year.
- **Map:** every route you recorded in a year on one street map. Tap a line to open that workout.
- **Routes and best efforts:** import GPX, TCX or FIT files, or a Strava export ZIP, for a route line,
  elevation, heart rate, splits and exact best efforts. The Apple Health export brings its workout routes
  too. Files are read on your device. Routes are shown on a street map; OpenStreetMap can see the area you view.
  The heatmap opens around your current location if you allow it (https only). Friends see routes only with the area around the start and end cut off, and only if you leave that sharing on.
- **Strength:** Garmin sync reads the sets recorded on your watch into a log you can correct or add
  to, with records for each lift.
- **Progress and records:** goals, training load and recovery trends, all-time bests and
  achievements.
- **Kudos, comments and challenges:** react to the workouts friends share and join monthly challenges.
- **Optional emails:** a warning when syncing stops, and weekly or monthly recaps with training totals.
- **Streaks and goals:** step, sleep and weekly workout streaks, set in Profile and shown on Home. Rest,
  illness and injury days protect them.
- **Insights:** a readiness score (once today's data has synced), fitness and fatigue, heart rate zones, a
  weight goal and "on this day". Rough guides, not medical advice. Only you see them.
- **Routes:** heatmap, repeats of a route, your own segments, side-by-side comparison, share images, and
  weather when you ask for it (sends the date and a start point rounded to about 1 km to Open-Meteo).
- **Training:** day-by-day race plans at a beginner, intermediate or advanced level, or picked from your
  recent runs, past times and goal. Add them to an iPhone or Android calendar. Also a strength log and activity photos.
- **On your phone:** evening streak reminders, a calendar feed and a Scriptable widget, set up in Profile.
  Notifications go through your browser maker's push service, encrypted. On iPhone, install the app first.
- **Step challenges:** friends don't see your steps unless you join a step challenge, which shows your month total
  to the others in it.
- **Off-server backups:** in Admin, Jobs & backups, add a WebDAV folder (https, or http on your own network).
  Copies are not encrypted separately. To restore, put a copy back in `/var/lib/voyageur/backups` and keep your
  `SECRET_KEY` somewhere safe (`voyageur show-key`).
- **Refresh:** a refresh button, and swipe down in the installed app.
- **PWA:** install it to your iPhone home screen; works in light and dark mode; km or miles.
- **Your data:** export everything as JSON, remove one source's data, or delete your account.

## Roadmap

Planned by **1.0.0**:

- **Send race training plans to Garmin.** Not possible with the Personal API key, which only reads. It needs
  Garmin's Training API (Connect Developer Program, Starter access or higher, applied for through Garmin).

## Install on Proxmox (about 5 minutes)

You need: a Proxmox VE host, Authentik, and a reverse proxy with TLS (Nginx Proxy Manager, Caddy,
Traefik...). PWAs and secure cookies require https.

1. **Authentik:** create the application and provider - see [docs/AUTHENTIK.md](docs/AUTHENTIK.md).
   Redirect URI: `https://voyageur.example.com/auth/callback`.
2. **Proxmox host shell** (as root; the node's **Shell** in the web UI works). One line:

   ```bash
   bash -c "$(curl -fsSL https://raw.githubusercontent.com/w0nderward/voyageur/main/deploy/proxmox/setup.sh)"
   ```

   A short menu asks for **Default** (1 core, 1 GB RAM, 4 GB disk, DHCP) or **Advanced** (container ID,
   resources, network, VLAN, storage, admin groups), then your Authentik details. It downloads Voyageur from
   GitHub, creates an unprivileged Debian LXC, installs Node.js 22 from the signed NodeSource repository,
   creates a locked-down systemd service, installs the `vy` command on the host, and prints the container's IP.

   - **Private repository?** The one-liner can't download from a private repo. Clone it instead
     (`git clone https://github.com/w0nderward/voyageur.git && cd voyageur`) and run
     `GITHUB_TOKEN=<read-only token> bash deploy/proxmox/setup.sh`. The token is stored root-only in the
     container so `vy update` works.
   - **Unattended:** set `VY_MODE=default` and the `VY_APP_URL`, `VY_OIDC_ISSUER`, `VY_OIDC_CLIENT_ID`,
     `VY_OIDC_CLIENT_SECRET` variables and it asks nothing. `VY_DRY_RUN=1` shows the plan without creating anything.
   - **From a local copy:** `bash deploy/proxmox/create-lxc.sh` does the same without downloading
     (override defaults with variables, e.g. `CTID=150 STORAGE=local-zfs NET="192.168.1.50/24,gw=192.168.1.1"`).

3. **Reverse proxy:** forward `voyageur.example.com` to `http://<container-ip>:3000` with TLS.
   Caddy example:

   ```
   voyageur.example.com {
       reverse_proxy 192.168.1.50:3000
   }
   ```

4. Open the URL, sign in, go to **Sync**.

**The `vy` shortcut.** `create-lxc.sh` installs a `vy` command on the Proxmox host that finds the
container for you (by its `voyageur` tag), so you never type `pct exec`:

```bash
vy update      # snapshot the container, then update from GitHub
vy status      # is it running? users, syncs, last backup
vy shell       # a shell inside the container
vy -c 120 users   # choose the container when you run more than one
```

Inside the container `vy` is the same as `voyageur`, so `vy status` works there too. Every command in the
table below works either way (`vy users`, `vy backup`, ...).

**Admin command** (`voyageur`, or `vy` for short):

| Command | What it does |
|---|---|
| `vy update [--check]` | get the newest version from GitHub: backs up first, rolls back by itself if it won't start |
| `vy disable-2fa EMAIL` | turn off two-step sign-in for someone who lost their phone |
| `vy rollback` | put the previous version of the app back |
| `vy set-token` | save a GitHub token so updates work from a private repository |
| `voyageur status` | running? users, Garmin syncs, last backup, disk |
| `voyageur logs [-f]` / `restart` | log lines / restart the app |
| `voyageur check` | settings, database integrity, encryption key, backups |
| `voyageur users` | everyone, with role and status |
| `voyageur make-admin EMAIL` / `remove-admin` | admin rights |
| `voyageur disable EMAIL` / `enable` | block sign-in, keep data |
| `voyageur signout EMAIL\|--all` | end sessions |
| `voyageur sync [EMAIL\|--all]` | Garmin sync now |
| `voyageur backup` / `backups` / `restore FILE` | backups (also automatic daily, newest 14 kept) |
| `voyageur audit [N]` | last N audit entries |
| `voyageur show-key` | print SECRET_KEY - keep a copy offline |
| `voyageur config` | edit settings, check, restart |

**Admins:** members of `OIDC_ADMIN_GROUPS` in Authentik are admins. If you leave that empty, the
first person to sign in becomes admin, and admins can promote others on the Admin page or with
`voyageur make-admin`.

**Update:** run `vy update` on the Proxmox host. It takes a container snapshot (keeping the newest three),
backs up the database, downloads the latest release from your GitHub repository, installs it and checks
that it starts. If it does not start, the previous version is put back automatically. Settings and data are
kept. `vy update --check` only tells you whether a newer version exists.

- **Signed updates:** run `vy set-signer` once inside the container and paste the SSH public key you sign
  release tags with. From then on `vy update` refuses any release whose tag is not signed with that key, so a
  stolen GitHub account or a bad commit can't push code to your server. Without it, updates still work but
  print a warning that the signature wasn't checked.
- The repository it pulls from is in `/etc/voyageur/update.conf` inside the container (`VY_UPDATE_REPO`;
  `VY_UPDATE_FROM=branch` with `VY_UPDATE_BRANCH` follows a branch instead of releases, unsigned). If your repo is **private**, run `vy set-token` once and paste a fine-grained GitHub
  token with read-only *Contents* access to that one repository. The token is stored root-only in the container.
- Testing changes that are not on GitHub yet? `bash deploy/proxmox/update-lxc.sh <CTID>` updates from a local copy.
- If an update changed the database and you want to go back further than `vy rollback`, restore the Proxmox
  snapshot printed by `vy update` (`pct rollback <CTID> <name>`) or use `vy restore`.

**Backup:** include the container in Proxmox backups. Everything lives in `/var/lib/voyageur`
(database) and `/etc/voyageur/voyageur.env` (settings + encryption key) inside it.
**Not on Proxmox?** `deploy/install.sh` works on any Debian 12/13 machine or VM.

## Email and invitations

**Admin → Email** takes your SMTP server (STARTTLS on 587, TLS on 465, or an unencrypted local relay
without a password) and sends a test message. The password is stored encrypted with `SECRET_KEY`.
Without email, people can still copy invite links. With email set up, someone who signs up from a copied
link gets a code at the address they type, so nobody can create an account with another person's email.

Admins' invitations can create new password accounts. Other members' invitations only connect people
who already have an account, unless an admin turns on **Let every member invite new people**. Accounts
made this way do not go through Authentik, so its group allow-list does not apply to them.
Invitations need `LOCAL_LOGIN` on (the default) to create accounts.

## Versions and releases

Voyageur uses [semantic versions](https://semver.org/); changes are listed in [CHANGELOG.md](CHANGELOG.md).

1. Describe your change under `## [Unreleased]` in `CHANGELOG.md`.
2. Run `npm run release -- patch` (fixes) or `minor` (features), then commit and open a pull request.
3. Once it is merged, GitHub runs the tests and publishes the release (tag `vX.Y.Z`) by itself, and `vy update`
   picks it up. These automatic tags are not signed.
   To sign releases yourself instead, set the repository variable `AUTO_RELEASE` to `false` (Settings, Secrets and
   variables, Actions, Variables), then tag the merged commit with a signed tag and push it:
   `git pull && git tag -s vX.Y.Z -m "Voyageur X.Y.Z" && git push origin vX.Y.Z`.
   Once `vy set-signer` is set, `vy update` refuses the automatic, unsigned releases.

A pull request that changes `server/`, `public/` or `deploy/` without a new version fails its check.
One-time setup for signed tags with an SSH key: `git config --global gpg.format ssh`,
`git config --global user.signingkey ~/.ssh/id_ed25519.pub`, then give the same public key to `vy set-signer`.

## Syncing

**Garmin:** create a personal API key in Garmin Connect, paste it in Connections (under More). Voyageur checks
it with Garmin, stores it encrypted, pulls about 3 years of history, then syncs every 6 hours.
It only makes read requests. For activities with a distance it also downloads the file your watch recorded,
to get the route, elevation, heart rate and exact best efforts. Up to 300 are fetched per sync, newest first
(`GARMIN_ROUTES_PER_SYNC`), so a long history may take a few syncs.

**Apple Health:** web apps can't read HealthKit, so use the export file (read on the phone, only
summaries are uploaded) and/or a daily iOS Shortcut. See [docs/APPLE_HEALTH.md](docs/APPLE_HEALTH.md).

**Strava, Google Health (Fitbit), Oura, Polar, WHOOP and Withings:** each person adds their own app's client ID and secret (kept private to them), then signs in. Google Health is the exception: an admin adds one app for everyone. See [docs/CONNECTIONS.md](docs/CONNECTIONS.md).

**Activity files:** in Connections (under More), choose GPX, TCX or FIT files (`.gz` too) or the ZIP from Strava's
account export. A file for a workout you already have is matched to it.

### How duplicates are avoided

Using both sources is the normal case (Garmin Connect also writes your workouts into Apple Health),
so this is built into the storage layer, not bolted on:

- Every incoming record is stored under its source and ID. Syncing the same thing again updates it.
- **Workouts:** a new record is attached to an existing session when they overlap by at least 60%
  of the shorter one (or start within 2 minutes) and the sports are compatible. One session, many
  source records. Two Garmin activities are never merged with each other.
- **Daily values** are stored per source and the dashboard picks one source per day and metric -
  they are never added up. Inside Apple Health, iPhone + Watch step counts are not added either.
- You choose which source's numbers win (**Settings → When both sources have data**, Garmin by default).
  Missing fields are filled from the other source.
- Garmin HRV (overnight RMSSD) and Apple HRV (SDNN) are different measurements, so they are shown
  separately rather than mixed.

## Security

- **No third-party runtime dependencies.** Only Node.js built-ins (`http`, `crypto`, `sqlite`), so
  there is no npm supply chain to trust.
- **Login:** OpenID Connect authorization code flow with PKCE (S256), single-use `state` bound to the
  browser, `nonce`; ID-token signature checked against Authentik's JWKS plus issuer, audience, expiry.
  `alg: none` is refused. Optional group allow-list that fails closed.
- **Two-step sign-in:** password accounts can require an authenticator code (TOTP), with one-time
  recovery codes. The secret is stored encrypted. Authentik sign-ins use Authentik's own second factor.
  Lost phone and codes: `vy disable-2fa EMAIL` on the server.
- **Sessions:** random 256-bit IDs, stored only as SHA-256 hashes; `__Host-` cookies that are
  `HttpOnly`, `Secure`, `SameSite=Lax`; fixed lifetime (7 days by default).
- **CSRF:** every state-changing request needs a per-session token header, and cross-origin
  requests are refused (`Origin` / `Sec-Fetch-Site`).
- **Secrets at rest:** Garmin keys encrypted with AES-256-GCM (key derived from `SECRET_KEY`, bound
  to the user ID). Garmin access tokens live only in memory. Shortcut tokens stored as hashes and
  shown once.
- **Isolation:** every query is scoped to the signed-in user; tested.
- **Input handling:** strict validation and size limits on all input; Apple export parsed without any
  DTD/entity processing (no XXE or entity bombs); static files served from a fixed in-memory list
  (no path traversal); no `innerHTML` with data.
- **Headers:** strict Content-Security-Policy (`'self'` only, no inline script or style), HSTS,
  `X-Frame-Options: DENY`, `no-referrer`, COOP/CORP, rate limits per IP and per user.
- **Host:** dedicated unprivileged LXC; non-root service user; systemd sandbox (read-only system,
  no capabilities, syscall filter, private /tmp and devices); data dir `0700`, settings `0600`;
  automatic Debian security updates. Config is validated at start and refuses http or weak keys.

Set `TRUSTED_PROXIES` in `/etc/voyageur/voyageur.env` (`vy config`) to your reverse proxy's IP address.
Only connections from that address may pass on a visitor's address (`X-Forwarded-For`); anyone else is
counted by their own address for the sign-in limits. Also keep the container reachable only from your
reverse proxy (Proxmox firewall on the container, allow TCP 3000 from the proxy's IP).

## Local development

```bash
cp .env.example .env                    # or use the variables below
npm test                                # includes a full Authentik + Garmin + Apple flow, and friends + email
DATA_DIR=./data npm run demo            # made-up data for the dev user
APP_URL=http://127.0.0.1:3000 ALLOW_INSECURE_HTTP=1 DEV_LOGIN=1 \
  SECRET_KEY=$(openssl rand -base64 32) DATA_DIR=./data npm start
```

`DEV_LOGIN` skips Authentik and only works together with plain-http local mode.
Requires Node.js 22.13 or newer.

## Layout

```
server/       index.js (HTTP + API), auth.js (OIDC), store.js (dedup engine), garmin.js,
              apple.js (input validation), stats.js (dashboard), wrapped.js (year in review),
              social.js, progress.js, notify.js, totp.js, files.js, audit.js, backup.js, cli.js (the `voyageur` command), security.js, db.js, config.js
public/       PWA: app.js, wrapped.js (story player + share image), apple-health.js (on-device export parser),
              tracks.js (on-device GPX/TCX/FIT parser), route.js, activities.js, progress.js, social.js, sw.js
deploy/       install.sh, voyageur (admin command, also `vy`), voyageur.service,
              proxmox/setup.sh (one-line setup), proxmox/create-lxc.sh, proxmox/update-lxc.sh, proxmox/vy-host (the `vy` command for the Proxmox host)
docs/         AUTHENTIK.md, APPLE_HEALTH.md
test/         node:test suites
```

## Notes

- The Garmin Personal API endpoints are the same ones peakreel uses. Voyageur was tested against a
  mock of that API; field names are read defensively, but if Garmin changes a response shape, check
  `server/garmin.js` (`mapActivity`, `mapDaily`).
- Not affiliated with Garmin or Apple. For information only, not medical advice.
- License: AGPL-3.0-or-later (same as peakreel). Change it in `package.json` if you prefer another.
