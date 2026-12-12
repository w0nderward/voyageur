#!/usr/bin/env bash
# Installs or updates Voyageur on Debian 12/13 (an LXC container, a VM or bare metal).
# Run as root from the unpacked source folder:   bash deploy/install.sh
# Re-running it updates the app and keeps your settings and data.
#
# Settings can come from a file (VY_CONFIG_FILE=/path) or environment variables, otherwise you are asked:
#   VY_APP_URL            public https URL, e.g. https://voyageur.example.com
#   VY_OIDC_ISSUER        e.g. https://auth.example.com/application/o/voyageur/
#   VY_OIDC_CLIENT_ID     from the Authentik provider
#   VY_OIDC_CLIENT_SECRET from the Authentik provider
#   VY_OIDC_ALLOWED_GROUPS  optional, comma separated Authentik group names
#   VY_OIDC_ADMIN_GROUPS    optional, Authentik group(s) whose members are Voyageur admins
#   VY_PORT               default 3000
#   VY_TRUSTED_PROXIES    the reverse proxy's IP address(es), comma separated; "local" when the proxy runs
#                         on this same machine (then the app only listens on 127.0.0.1)
set -euo pipefail

APP_DIR=/opt/voyageur
DATA_DIR=/var/lib/voyageur
ENV_DIR=/etc/voyageur
ENV_FILE=$ENV_DIR/voyageur.env
NODE_MAJOR=${NODE_MAJOR:-22}
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

say() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run as root"
# Normal file permissions no matter how this was started (a strict umask would make the apt key unreadable
# for apt's sandbox user). Secret files below set their own 0600 modes explicitly.
umask 022
# Quiet "Setting locale failed" warnings in fresh containers.
export LC_ALL=C LANG=C
[[ -f "$SRC_DIR/server/index.js" ]] || die "run this from the Voyageur source folder"
. /etc/os-release
[[ "${ID:-}" == "debian" ]] || die "this script supports Debian 12 or 13 (found ${PRETTY_NAME:-unknown})"

if [[ -n "${VY_CONFIG_FILE:-}" && -f "$VY_CONFIG_FILE" ]]; then
  set -a; . "$VY_CONFIG_FILE"; set +a
fi

say "Installing system packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg openssh-client openssl rsync sqlite3 unattended-upgrades >/dev/null

node_major() { command -v node >/dev/null && node -p 'process.versions.node.split(".")[0]' || echo 0; }
if (( $(node_major) < 22 )); then
  say "Installing Node.js $NODE_MAJOR from NodeSource (signed apt repository)"
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  chmod 0644 /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${NODE_MAJOR}.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -qq
  apt-get install -y -qq nodejs >/dev/null
fi
(( $(node_major) >= 22 )) || die "Node.js 22 or newer is required"
say "Node.js $(node -v)"

say "Enabling automatic security updates"
echo 'APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";' > /etc/apt/apt.conf.d/20auto-upgrades

if ! id voyageur >/dev/null 2>&1; then
  say "Creating the voyageur system user"
  useradd --system --home-dir "$DATA_DIR" --no-create-home --shell /usr/sbin/nologin voyageur
fi

say "Copying the app to $APP_DIR"
install -d -m 0755 -o root -g root "$APP_DIR"
rsync -a --delete --exclude '.git' --exclude 'data' --exclude 'node_modules' --exclude '.env' "$SRC_DIR/" "$APP_DIR/"
chown -R root:root "$APP_DIR"
chmod -R u=rwX,go=rX "$APP_DIR"
install -d -m 0700 -o voyageur -g voyageur "$DATA_DIR"

ask() { # ask VAR "question" [default]
  local var=$1 q=$2 def=${3:-} val=${!1:-}
  if [[ -z "${!var+x}" ]]; then   # not provided at all: ask (a provided empty value is an answer)
    [[ -t 0 || -e /dev/tty ]] || die "$var is not set and there is no terminal to ask"
    read -r -p "$q${def:+ [$def]}: " val </dev/tty || true
    val=${val:-$def}
  elif [[ -z "$val" ]]; then
    val=$def
  fi
  [[ "$val" != *'"'* && "$val" != *'\'* && "$val" != *$'\n'* ]] || die "$var must not contain quotes, backslashes or newlines"
  printf -v "$var" '%s' "$val"
}

if [[ -f "$ENV_FILE" ]]; then
  say "Keeping existing settings in $ENV_FILE"
else
  say "Configuring (see docs/AUTHENTIK.md for the Authentik side)"
  ask VY_APP_URL "Public URL of Voyageur (https://...)"
  ask VY_OIDC_ISSUER "Authentik OpenID issuer URL (…/application/o/<slug>/)"
  ask VY_OIDC_CLIENT_ID "Authentik client ID"
  ask VY_OIDC_CLIENT_SECRET "Authentik client secret"
  ask VY_OIDC_ALLOWED_GROUPS "Only allow these Authentik groups (comma separated, empty = anyone the Authentik app allows)" ""
  ask VY_OIDC_ADMIN_GROUPS "Authentik group(s) for Voyageur admins (empty = the first person to sign in becomes admin)" ""
  ask VY_PORT "Port to listen on" "3000"
  if [[ -z "${VY_TRUSTED_PROXIES+x}" && ! ( -t 0 || -e /dev/tty ) ]]; then VY_TRUSTED_PROXIES=""; fi
  ask VY_TRUSTED_PROXIES "IP address of your reverse proxy (local if it runs on this machine, empty to set it later)" ""
  [[ "$VY_APP_URL" == https://* ]] || die "the public URL must start with https:// (PWAs and secure cookies need it)"
  # Only the reverse proxy may say who the client is (X-Forwarded-For); see TRUSTED_PROXIES in .env.example.
  if [[ "$VY_TRUSTED_PROXIES" == local ]]; then
    LISTEN_LINES=$'HOST="127.0.0.1"\nTRUSTED_PROXIES="127.0.0.1,::1"'
  elif [[ -n "$VY_TRUSTED_PROXIES" ]]; then
    [[ "$VY_TRUSTED_PROXIES" =~ ^[0-9A-Fa-f:.,/\ ]+$ ]] || die "VY_TRUSTED_PROXIES must be IP addresses or ranges, like 192.168.1.10"
    LISTEN_LINES="HOST=\"0.0.0.0\""$'\n'"TRUSTED_PROXIES=\"${VY_TRUSTED_PROXIES// /}\""
  else
    LISTEN_LINES=$'HOST="0.0.0.0"\n# Set TRUSTED_PROXIES to your reverse proxy\'s IP address, then remove TRUST_PROXY.\nTRUST_PROXY="1"'
  fi
  install -d -m 0700 -o root -g root "$ENV_DIR"
  umask 077
  cat > "$ENV_FILE" <<EOF
# Voyageur settings. Keep this file private: it holds the encryption key for stored Garmin keys.
APP_URL="${VY_APP_URL%/}"
$LISTEN_LINES
PORT="$VY_PORT"
DATA_DIR="$DATA_DIR"
SECRET_KEY="$(openssl rand -base64 32)"
OIDC_ISSUER="$VY_OIDC_ISSUER"
OIDC_CLIENT_ID="$VY_OIDC_CLIENT_ID"
OIDC_CLIENT_SECRET="$VY_OIDC_CLIENT_SECRET"
OIDC_ALLOWED_GROUPS="$VY_OIDC_ALLOWED_GROUPS"
OIDC_ADMIN_GROUPS="${VY_OIDC_ADMIN_GROUPS:-}"
BACKUP_HOURS="24"
BACKUP_KEEP="14"
GARMIN_SYNC_HOURS="6"
EOF
  chmod 0600 "$ENV_FILE"
  NEW_KEY=1
fi

if grep -q '^TRUST_PROXY=' "$ENV_FILE" && ! grep -q '^TRUSTED_PROXIES=' "$ENV_FILE"; then
  NO_PROXY_SET=1
fi

if [[ -n "${VY_UPDATE_TOKEN:-}" ]]; then
  [[ "$VY_UPDATE_TOKEN" =~ ^[A-Za-z0-9_]+$ ]] || die "VY_UPDATE_TOKEN does not look like a GitHub token"
  install -m 0600 -o root -g root /dev/null "$ENV_DIR/github-token"
  printf '%s\n' "$VY_UPDATE_TOKEN" > "$ENV_DIR/github-token"
fi

say "Installing the voyageur admin command"
install -m 0755 -o root -g root "$APP_DIR/deploy/voyageur" /usr/local/bin/voyageur
ln -sf /usr/local/bin/voyageur /usr/sbin/voyageur   # found even with a minimal PATH (pct exec)
ln -sf /usr/local/bin/voyageur /usr/local/bin/vy    # the short name
ln -sf /usr/local/bin/voyageur /usr/sbin/vy
if [[ ! -f "$ENV_DIR/update.conf" ]]; then
  cat > "$ENV_DIR/update.conf" <<EOF
# Where "vy update" gets new versions. Change these if you keep the code in another repository.
# VY_UPDATE_FROM=releases installs the latest GitHub release (checked against your signing key, see
# vy set-signer); VY_UPDATE_FROM=branch follows VY_UPDATE_BRANCH and can't be signature-checked.
VY_UPDATE_REPO="${VY_UPDATE_REPO:-w0nderward/voyageur}"
VY_UPDATE_FROM="${VY_UPDATE_FROM:-releases}"
VY_UPDATE_BRANCH="${VY_UPDATE_BRANCH:-main}"
EOF
  chmod 0644 "$ENV_DIR/update.conf"
fi
/usr/local/bin/voyageur version >/dev/null || die "the voyageur command does not run"
/usr/local/bin/vy version >/dev/null || die "the vy shortcut does not run"

say "Checking configuration"
( set -a; . "$ENV_FILE"; set +a; cd "$APP_DIR"; VOYAGEUR_ENV_FILE=/nonexistent node --disable-warning=ExperimentalWarning --input-type=module \
  -e "import('$APP_DIR/server/config.js').then(m => m.loadConfig()).catch(e => { console.error(e.message); process.exit(1); })" ) \
  || die "fix $ENV_FILE and run this script again"

say "Installing the systemd service"
install -m 0644 "$APP_DIR/deploy/voyageur.service" /etc/systemd/system/voyageur.service
systemctl daemon-reload
systemctl enable voyageur >/dev/null 2>&1
systemctl restart voyageur
sleep 2
if ! systemctl is-active --quiet voyageur; then
  journalctl -u voyageur -n 30 --no-pager
  die "the service did not start (log above)"
fi

. "$ENV_FILE"
IP=$(hostname -I | awk '{print $1}')
curl -fsS "http://127.0.0.1:${PORT}/healthz" >/dev/null && say "Health check passed"
cat <<EOF

Voyageur $(/usr/local/bin/voyageur version) is running on http://${IP}:${PORT}
EOF
if [[ -n "${NEW_KEY:-}" ]]; then
  cat <<EOF

!! A new SECRET_KEY was created. Save a copy OFFLINE (password manager):
       voyageur show-key
   You need it to restore backups on a new install.
EOF
fi
if [[ -n "${NO_PROXY_SET:-}" ]]; then
  cat <<EOF

!! Tell Voyageur which address your reverse proxy connects from, so nobody can fake their address
   to get around the sign-in limits. In $ENV_FILE (or: vy config) add
       TRUSTED_PROXIES="<your proxy's IP address>"
   and remove TRUST_PROXY. Also firewall port ${PORT} so only the proxy can reach it.
EOF
fi
if [[ -z "${NEW_KEY:-}" ]]; then
  echo "Updated. Settings and data were kept."
  exit 0
fi
cat <<EOF

Next steps:
  1. Point your reverse proxy (Nginx Proxy Manager, Caddy, Traefik...) for ${APP_URL}
     at http://${IP}:${PORT} with a valid TLS certificate.
  2. In Authentik, the provider's redirect URI must be exactly:
       ${APP_URL}/auth/callback
  3. Open ${APP_URL} and sign in.

Useful commands (inside the container; 'vy help' lists them all):
  vy update              get the newest version (backs up first)
  vy status              is it running? users, syncs, last backup
  vy users               who has an account
  vy make-admin EMAIL
  vy backup              backup now (automatic daily, newest 14 kept)
  vy logs -f             follow the log
  vy show-key            the encryption key - keep a copy offline

Data: ${DATA_DIR}  (also covered by Proxmox backups of this container)
EOF
