#!/usr/bin/env bash
# Creates a small unprivileged Debian LXC container on a Proxmox VE host and installs Ridgeline in it.
# Run on the Proxmox host as root, from the Ridgeline source folder:
#
#   bash deploy/proxmox/create-lxc.sh
#
# Optional overrides (environment variables):
#   CTID=120  CT_HOSTNAME=ridgeline  STORAGE=local-lvm  TEMPLATE_STORAGE=local  BRIDGE=vmbr0
#   NET=dhcp | NET="192.168.1.50/24,gw=192.168.1.1"   VLAN=20   CORES=1  MEMORY=1024  DISK=4
#   SSH_KEY=/root/.ssh/id_ed25519.pub   (adds an SSH key for root in the container)
#
# To update an existing container later:   bash deploy/proxmox/update-lxc.sh <CTID>
set -euo pipefail

say() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run as root on the Proxmox host"
command -v pct >/dev/null || die "pct not found. Run this on a Proxmox VE host."
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
[[ -f "$SRC_DIR/server/index.js" ]] || die "cannot find the Ridgeline source next to this script"

CTID=${CTID:-$(pvesh get /cluster/nextid)}
CT_HOSTNAME=${CT_HOSTNAME:-ridgeline}
STORAGE=${STORAGE:-local-lvm}
TEMPLATE_STORAGE=${TEMPLATE_STORAGE:-local}
BRIDGE=${BRIDGE:-vmbr0}
NET=${NET:-dhcp}
CORES=${CORES:-1}
MEMORY=${MEMORY:-1024}
DISK=${DISK:-4}

pct status "$CTID" >/dev/null 2>&1 && die "container $CTID already exists (use update-lxc.sh to update it)"

# Ask for the app settings here, on the host, so the container install can run unattended.
ask() {
  local var=$1 q=$2 def=${3:-} val=${!1:-}
  if [[ -z "$val" ]]; then read -r -p "$q${def:+ [$def]}: " val; val=${val:-$def}; fi
  [[ "$val" != *'"'* && "$val" != *'\'* ]] || die "$var must not contain quotes or backslashes"
  printf -v "$var" '%s' "$val"
}
echo "Ridgeline settings (see docs/AUTHENTIK.md to create the Authentik provider first)"
ask RL_APP_URL "Public URL of Ridgeline (https://...)"
[[ "$RL_APP_URL" == https://* ]] || die "the public URL must start with https://"
ask RL_OIDC_ISSUER "Authentik OpenID issuer URL (…/application/o/<slug>/)"
ask RL_OIDC_CLIENT_ID "Authentik client ID"
read -r -s -p "Authentik client secret: " RL_OIDC_CLIENT_SECRET; echo
[[ -n "$RL_OIDC_CLIENT_SECRET" && "$RL_OIDC_CLIENT_SECRET" != *'"'* ]] || die "invalid client secret"
ask RL_OIDC_ALLOWED_GROUPS "Only allow these Authentik groups (comma separated, empty = no extra check)" ""
ask RL_OIDC_ADMIN_GROUPS "Authentik group(s) for Ridgeline admins (empty = first person to sign in becomes admin)" ""
ask RL_PORT "Port inside the container" "3000"

say "Finding a Debian container template"
pveam update >/dev/null || true
TEMPLATE=""
for v in 13 12; do
  TEMPLATE=$(pveam available --section system | awk -v v="debian-$v-standard" '$2 ~ v {print $2}' | sort -V | tail -1)
  [[ -n "$TEMPLATE" ]] && break
done
[[ -n "$TEMPLATE" ]] || die "no Debian 12/13 template available from pveam"
if ! pveam list "$TEMPLATE_STORAGE" | grep -q "$TEMPLATE"; then
  say "Downloading $TEMPLATE"
  pveam download "$TEMPLATE_STORAGE" "$TEMPLATE"
fi

NET0="name=eth0,bridge=$BRIDGE,ip=$NET,firewall=1"
[[ "$NET" == dhcp ]] && NET0="$NET0,ip6=auto" || true
[[ -n "${VLAN:-}" ]] && NET0="$NET0,tag=$VLAN"
EXTRA=()
[[ -n "${SSH_KEY:-}" ]] && EXTRA+=(--ssh-public-keys "$SSH_KEY")

say "Creating container $CTID ($CT_HOSTNAME)"
pct create "$CTID" "$TEMPLATE_STORAGE:vztmpl/$TEMPLATE" \
  --hostname "$CT_HOSTNAME" --cores "$CORES" --memory "$MEMORY" --swap 512 \
  --rootfs "$STORAGE:$DISK" --net0 "$NET0" \
  --unprivileged 1 --features nesting=1 --onboot 1 --ostype debian \
  --tags ridgeline --description "Ridgeline training dashboard" "${EXTRA[@]}"
pct start "$CTID"

say "Waiting for the container network"
for _ in $(seq 1 60); do
  pct exec "$CTID" -- getent hosts deb.debian.org >/dev/null 2>&1 && break
  sleep 2
done
pct exec "$CTID" -- getent hosts deb.debian.org >/dev/null 2>&1 || die "container has no network/DNS"

say "Copying Ridgeline into the container"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
tar -C "$SRC_DIR" --exclude .git --exclude data --exclude node_modules --exclude .env -czf "$TMP/ridgeline.tgz" .
umask 077
cat > "$TMP/settings.env" <<EOF
RL_APP_URL="$RL_APP_URL"
RL_OIDC_ISSUER="$RL_OIDC_ISSUER"
RL_OIDC_CLIENT_ID="$RL_OIDC_CLIENT_ID"
RL_OIDC_CLIENT_SECRET="$RL_OIDC_CLIENT_SECRET"
RL_OIDC_ALLOWED_GROUPS="$RL_OIDC_ALLOWED_GROUPS"
RL_OIDC_ADMIN_GROUPS="$RL_OIDC_ADMIN_GROUPS"
RL_PORT="$RL_PORT"
EOF
pct push "$CTID" "$TMP/ridgeline.tgz" /root/ridgeline.tgz
pct push "$CTID" "$TMP/settings.env" /root/ridgeline-settings.env --perms 0600
pct exec "$CTID" -- bash -c 'rm -rf /root/ridgeline-src && mkdir -p /root/ridgeline-src && tar -xzf /root/ridgeline.tgz -C /root/ridgeline-src && rm /root/ridgeline.tgz'

say "Installing inside the container"
pct exec "$CTID" -- env RL_CONFIG_FILE=/root/ridgeline-settings.env bash /root/ridgeline-src/deploy/install.sh
pct exec "$CTID" -- rm -f /root/ridgeline-settings.env

IP=$(pct exec "$CTID" -- hostname -I | awk '{print $1}')
pct exec "$CTID" -- /usr/local/bin/ridgeline version >/dev/null || die "the ridgeline command is not working in the container"
cat <<EOF

  ------------------------------------------------------------------
  Container $CTID is running Ridgeline at http://${IP}:${RL_PORT}
  Proxy ${RL_APP_URL} to it with TLS; Authentik redirect URI: ${RL_APP_URL}/auth/callback

  Useful commands on this Proxmox host:
    pct exec $CTID -- /usr/local/bin/ridgeline status      is it running? last backup?
    pct exec $CTID -- /usr/local/bin/ridgeline show-key    the encryption key - save a copy offline now!
    pct exec $CTID -- /usr/local/bin/ridgeline users       who has an account
    pct exec $CTID -- /usr/local/bin/ridgeline help        everything else
    pct enter $CTID                                         a shell inside the container
    bash deploy/proxmox/update-lxc.sh $CTID                 install a newer version (snapshots first)

  Also add the container to a Proxmox backup job (Datacenter > Backup).
EOF
