# Ridgeline

A self-hosted training dashboard for you and the people on your Authentik. It pulls workouts and
body metrics from **Garmin** (personal API key) and/or **Apple Health** (export file in the PWA, or
an iOS Shortcut) and keeps every session and day **once**, however many sources recorded it.

Inspired by [peakreel](https://github.com/peakreel/peakreel), which is a single-user, local-only tool.
Ridgeline is written from scratch as a multi-user server app.

- **Dashboard:** "am I on track?" (this week vs your usual week), year totals vs the same point last
  year, sessions per week, distance by month, sports, records, streaks, and body trends (resting HR,
  HRV, sleep, steps, weight, VO₂ max).
- **Year in review:** a Spotify-Wrapped-style story you tap through: days you showed up, hours,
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
- **Activities:** every session with a badge showing where it came from (Garmin, Apple, or both).
- **PWA:** install it to your iPhone home screen; works in light and dark mode; km or miles.
- **Your data:** export everything as JSON, remove one source's data, or delete your account.

## Install on Proxmox (about 5 minutes)

You need: a Proxmox VE host, Authentik, and a reverse proxy with TLS (Nginx Proxy Manager, Caddy,
Traefik...). PWAs and secure cookies require https.

1. **Authentik:** create the application and provider - see [docs/AUTHENTIK.md](docs/AUTHENTIK.md).
   Redirect URI: `https://ridgeline.example.com/auth/callback`.
2. **Proxmox host shell** (as root):

   ```bash
   # copy this folder to the host first (scp, git clone of your own repo, ...)
   cd ridgeline
   bash deploy/proxmox/create-lxc.sh
   ```

   It asks for the public URL and the Authentik details, then creates an unprivileged Debian LXC
   (1 core, 1 GB RAM, 4 GB disk, DHCP), installs Node.js 22 from the signed NodeSource repository,
   creates a locked-down systemd service, and prints the container's IP.
   Override defaults with variables, e.g. `CTID=150 STORAGE=local-zfs NET="192.168.1.50/24,gw=192.168.1.1" bash deploy/proxmox/create-lxc.sh`.
3. **Reverse proxy:** forward `ridgeline.example.com` to `http://<container-ip>:3000` with TLS.
   Caddy example:

   ```
   ridgeline.example.com {
       reverse_proxy 192.168.1.50:3000
   }
   ```

4. Open the URL, sign in, go to **Sync**.

**Admin command** (inside the container, or `pct exec <CTID> -- /usr/local/bin/ridgeline …` from the host):

| Command | What it does |
|---|---|
| `ridgeline status` | running? users, Garmin syncs, last backup, disk |
| `ridgeline logs [-f]` / `restart` | log lines / restart the app |
| `ridgeline check` | settings, database integrity, encryption key, backups |
| `ridgeline users` | everyone, with role and status |
| `ridgeline make-admin EMAIL` / `remove-admin` | admin rights |
| `ridgeline disable EMAIL` / `enable` | block sign-in, keep data |
| `ridgeline signout EMAIL\|--all` | end sessions |
| `ridgeline sync [EMAIL\|--all]` | Garmin sync now |
| `ridgeline backup` / `backups` / `restore FILE` | backups (also automatic daily, newest 14 kept) |
| `ridgeline audit [N]` | last N audit entries |
| `ridgeline show-key` | print SECRET_KEY - keep a copy offline |
| `ridgeline config` | edit settings, check, restart |

**Admins:** members of `OIDC_ADMIN_GROUPS` in Authentik are admins. If you leave that empty, the
first person to sign in becomes admin, and admins can promote others on the Admin page or with
`ridgeline make-admin`.

**Update:** copy the newer folder to the host and run `bash deploy/proxmox/update-lxc.sh <CTID>`
(it snapshots the container first; settings and data are kept).
**Backup:** include the container in Proxmox backups. Everything lives in `/var/lib/ridgeline`
(database) and `/etc/ridgeline/ridgeline.env` (settings + encryption key) inside it.
**Not on Proxmox?** `deploy/install.sh` works on any Debian 12/13 machine or VM.

## Syncing

**Garmin:** create a personal API key in Garmin Connect, paste it on the Sync page. Ridgeline checks
it with Garmin, stores it encrypted, pulls about 3 years of history, then syncs every 6 hours.
It only makes read requests.

**Apple Health:** web apps can't read HealthKit, so use the export file (read on the phone, only
summaries are uploaded) and/or a daily iOS Shortcut. See [docs/APPLE_HEALTH.md](docs/APPLE_HEALTH.md).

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

Recommended: keep the container reachable only from your reverse proxy (Proxmox firewall on the
container, allow TCP 3000 from the proxy's IP).

## Local development

```bash
cp .env.example .env                    # or use the variables below
npm test                                # 19 suites incl. admin rules incl. a full Authentik + Garmin + Apple flow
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
              audit.js, backup.js, cli.js (the `ridgeline` command), security.js, db.js, config.js
public/       PWA: app.js, wrapped.js (story player + share image), apple-health.js (on-device export parser), sw.js
deploy/       install.sh, ridgeline (admin command), ridgeline.service, proxmox/create-lxc.sh, proxmox/update-lxc.sh
docs/         AUTHENTIK.md, APPLE_HEALTH.md
test/         node:test suites
```

## Notes

- The Garmin Personal API endpoints are the same ones peakreel uses. Ridgeline was tested against a
  mock of that API; field names are read defensively, but if Garmin changes a response shape, check
  `server/garmin.js` (`mapActivity`, `mapDaily`).
- Not affiliated with Garmin or Apple. For information only, not medical advice.
- License: AGPL-3.0-or-later (same as peakreel). Change it in `package.json` if you prefer another.
