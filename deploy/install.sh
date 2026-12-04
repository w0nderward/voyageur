#!/usr/bin/env bash
# Installs or updates Ridgeline on Debian 12/13 (an LXC container, a VM or bare metal).
# Run as root from the unpacked source folder:   bash deploy/install.sh
# Re-running it updates the app and keeps your settings and data.
#
# Settings can come from a file (RL_CONFIG_FILE=/path) or environment variables, otherwise you are asked:
#   RL_APP_URL            public https URL, e.g. https://ridgeline.example.com
#   RL_OIDC_ISSUER        e.g. https://auth.example.com/application/o/ridgeline/
#   RL_OIDC_CLIENT_ID     from the Authentik provider
#   RL_OIDC_CLIENT_SECRET from the Authentik provider
#   RL_OIDC_ALLOWED_GROUPS  optional, comma separated Authentik group names
#   RL_OIDC_ADMIN_GROUPS    optional, Authentik group(s) whose members are Ridgeline admins
#   RL_PORT               default 3000
set -euo pipefail

APP_DIR=/opt/ridgeline
DATA_DIR=/var/lib/ridgeline
ENV_DIR=/etc/ridgeline
ENV_FILE=$ENV_DIR/ridgeline.env
NODE_MAJOR=${NODE_MAJOR:-22}
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

say() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run as root"
[[ -f "$SRC_DIR/server/index.js" ]] || die "run this from the Ridgeline source folder"
. /etc/os-release
[[ "${ID:-}" == "debian" ]] || die "this script supports Debian 12 or 13 (found ${PRETTY_NAME:-unknown})"

if [[ -n "${RL_CONFIG_FILE:-}" && -f "$RL_CONFIG_FILE" ]]; then
  set -a; . "$RL_CONFIG_FILE"; set +a
fi

say "Installing system packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg openssl rsync sqlite3 unattended-upgrades >/dev/null

node_major() { command -v node >/dev/null && node -p 'process.versions.node.split(".")[0]' || echo 0; }
if (( $(node_major) < 22 )); then
  say "Installing Node.js $NODE_MAJOR from NodeSource (signed apt repository)"
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${NODE_MAJOR}.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -qq
  apt-get install -y -qq nodejs >/dev/null
fi
(( $(node_major) >= 22 )) || die "Node.js 22 or newer is required"
say "Node.js $(node -v)"

say "Enabling automatic security updates"
echo 'APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";' > /etc/apt/apt.conf.d/20auto-upgrades

if ! id ridgeline >/dev/null 2>&1; then
  say "Creating the ridgeline system user"
  useradd --system --home-dir "$DATA_DIR" --no-create-home --shell /usr/sbin/nologin ridgeline
fi

say "Copying the app to $APP_DIR"
install -d -m 0755 -o root -g root "$APP_DIR"
rsync -a --delete --exclude '.git' --exclude 'data' --exclude 'node_modules' --exclude '.env' "$SRC_DIR/" "$APP_DIR/"
chown -R root:root "$APP_DIR"
chmod -R u=rwX,go=rX "$APP_DIR"
install -d -m 0700 -o ridgeline -g ridgeline "$DATA_DIR"

ask() { # ask VAR "question" [default]
  local var=$1 q=$2 def=${3:-} val=${!1:-}
  if [[ -z "$val" ]]; then
    [[ -t 0 || -e /dev/tty ]] || die "$var is not set and there is no terminal to ask"
    read -r -p "$q${def:+ [$def]}: " val </dev/tty || true
    val=${val:-$def}
  fi
  [[ "$val" != *'"'* && "$val" != *'\'* && "$val" != *$'\n'* ]] || die "$var must not contain quotes, backslashes or newlines"
  printf -v "$var" '%s' "$val"
}

if [[ -f "$ENV_FILE" ]]; then
  say "Keeping existing settings in $ENV_FILE"
else
  say "Configuring (see docs/AUTHENTIK.md for the Authentik side)"
  ask RL_APP_URL "Public URL of Ridgeline (https://...)"
  ask RL_OIDC_ISSUER "Authentik OpenID issuer URL (…/application/o/<slug>/)"
  ask RL_OIDC_CLIENT_ID "Authentik client ID"
  ask RL_OIDC_CLIENT_SECRET "Authentik client secret"
  ask RL_OIDC_ALLOWED_GROUPS "Only allow these Authentik groups (comma separated, empty = anyone the Authentik app allows)" ""
  ask RL_OIDC_ADMIN_GROUPS "Authentik group(s) for Ridgeline admins (empty = the first person to sign in becomes admin)" ""
  ask RL_PORT "Port to listen on" "3000"
  [[ "$RL_APP_URL" == https://* ]] || die "the public URL must start with https:// (PWAs and secure cookies need it)"
  install -d -m 0700 -o root -g root "$ENV_DIR"
  umask 077
  cat > "$ENV_FILE" <<EOF
# Ridgeline settings. Keep this file private: it holds the encryption key for stored Garmin keys.
APP_URL="${RL_APP_URL%/}"
HOST="0.0.0.0"
PORT="$RL_PORT"
TRUST_PROXY="1"
DATA_DIR="$DATA_DIR"
SECRET_KEY="$(openssl rand -base64 32)"
OIDC_ISSUER="$RL_OIDC_ISSUER"
OIDC_CLIENT_ID="$RL_OIDC_CLIENT_ID"
OIDC_CLIENT_SECRET="$RL_OIDC_CLIENT_SECRET"
OIDC_ALLOWED_GROUPS="$RL_OIDC_ALLOWED_GROUPS"
OIDC_ADMIN_GROUPS="${RL_OIDC_ADMIN_GROUPS:-}"
BACKUP_HOURS="24"
BACKUP_KEEP="14"
GARMIN_SYNC_HOURS="6"
EOF
  chmod 0600 "$ENV_FILE"
  NEW_KEY=1
fi

say "Installing the ridgeline admin command"
install -m 0755 -o root -g root "$APP_DIR/deploy/ridgeline" /usr/local/bin/ridgeline
ln -sf /usr/local/bin/ridgeline /usr/sbin/ridgeline   # found even with a minimal PATH (pct exec)
/usr/local/bin/ridgeline version >/dev/null || die "the ridgeline command does not run"

say "Checking configuration"
( set -a; . "$ENV_FILE"; set +a; cd "$APP_DIR"; RIDGELINE_ENV_FILE=/nonexistent node --disable-warning=ExperimentalWarning --input-type=module \
  -e "import('$APP_DIR/server/config.js').then(m => m.loadConfig()).catch(e => { console.error(e.message); process.exit(1); })" ) \
  || die "fix $ENV_FILE and run this script again"

say "Installing the systemd service"
install -m 0644 "$APP_DIR/deploy/ridgeline.service" /etc/systemd/system/ridgeline.service
systemctl daemon-reload
systemctl enable ridgeline >/dev/null 2>&1
systemctl restart ridgeline
sleep 2
if ! systemctl is-active --quiet ridgeline; then
  journalctl -u ridgeline -n 30 --no-pager
  die "the service did not start (log above)"
fi

. "$ENV_FILE"
IP=$(hostname -I | awk '{print $1}')
curl -fsS "http://127.0.0.1:${PORT}/healthz" >/dev/null && say "Health check passed"
cat <<EOF

Ridgeline $(/usr/local/bin/ridgeline version) is running on http://${IP}:${PORT}
EOF
if [[ -n "${NEW_KEY:-}" ]]; then
  cat <<EOF

!! A new SECRET_KEY was created. Save a copy OFFLINE (password manager):
       ridgeline show-key
   You need it to restore backups on a new install.
EOF
fi
cat <<EOF

Next steps:
  1. Point your reverse proxy (Nginx Proxy Manager, Caddy, Traefik...) for ${APP_URL}
     at http://${IP}:${PORT} with a valid TLS certificate.
  2. In Authentik, the provider's redirect URI must be exactly:
       ${APP_URL}/auth/callback
  3. Open ${APP_URL} and sign in.

Useful commands (inside the container; 'ridgeline help' lists them all):
  ridgeline status        is it running? users, syncs, last backup
  ridgeline users         who has an account
  ridgeline make-admin EMAIL
  ridgeline backup        backup now (automatic daily, newest 14 kept)
  ridgeline logs -f       follow the log
  ridgeline show-key      the encryption key - keep a copy offline

Data: ${DATA_DIR}  (also covered by Proxmox backups of this container)
EOF
