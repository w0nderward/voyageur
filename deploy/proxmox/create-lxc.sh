#!/usr/bin/env bash
# Creates a small unprivileged Debian LXC container on a Proxmox VE host and installs Voyageur in it.
# Run on the Proxmox host as root, from the Voyageur source folder:
#
#   bash deploy/proxmox/create-lxc.sh
#
# Optional overrides (environment variables):
#   CTID=120  CT_HOSTNAME=voyageur  STORAGE=local-lvm  TEMPLATE_STORAGE=local  BRIDGE=vmbr0
#   NET=dhcp | NET="192.168.1.50/24,gw=192.168.1.1"   VLAN=20   CORES=1  MEMORY=1024  DISK=4
#   DEBIAN_VERSION=12   (default: newest of 13, 12; use 12 if a Debian 13 container will not start)
#   SSH_KEY=/root/.ssh/id_ed25519.pub   (adds an SSH key for root in the container)
#
# To update later, on the Proxmox host:   vy update      (installed by this script)
set -euo pipefail

say() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run as root on the Proxmox host"
command -v pct >/dev/null || die "pct not found. Run this on a Proxmox VE host."
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
[[ -f "$SRC_DIR/server/index.js" ]] || die "cannot find the Voyageur source next to this script"

CTID=${CTID:-$(pvesh get /cluster/nextid)}
CT_HOSTNAME=${CT_HOSTNAME:-voyageur}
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
  # Only ask when the variable is not set at all; set-but-empty means "the answer is empty".
  if [[ -z "${!var+x}" ]]; then read -r -p "$q${def:+ [$def]}: " val; val=${val:-$def}; elif [[ -z "$val" ]]; then val=$def; fi
  [[ "$val" != *'"'* && "$val" != *'\'* ]] || die "$var must not contain quotes or backslashes"
  printf -v "$var" '%s' "$val"
}
echo "Voyageur settings (see docs/AUTHENTIK.md to create the Authentik provider first)"
ask VY_APP_URL "Public URL of Voyageur (https://...)"
[[ "$VY_APP_URL" == https://* ]] || die "the public URL must start with https://"
ask VY_OIDC_ISSUER "Authentik OpenID issuer URL (…/application/o/<slug>/)"
ask VY_OIDC_CLIENT_ID "Authentik client ID"
if [[ -z "${VY_OIDC_CLIENT_SECRET:-}" ]]; then read -r -s -p "Authentik client secret: " VY_OIDC_CLIENT_SECRET; echo; fi
[[ -n "$VY_OIDC_CLIENT_SECRET" && "$VY_OIDC_CLIENT_SECRET" != *'"'* ]] || die "invalid client secret"
ask VY_OIDC_ALLOWED_GROUPS "Only allow these Authentik groups (comma separated, empty = no extra check)" ""
ask VY_OIDC_ADMIN_GROUPS "Authentik group(s) for Voyageur admins (empty = first person to sign in becomes admin)" ""
ask VY_PORT "Port inside the container" "3000"
[[ "${VY_UPDATE_TOKEN:-}" =~ ^[A-Za-z0-9_]*$ ]] || die "invalid GitHub token"
[[ "${VY_UPDATE_REPO:-w0nderward/voyageur}" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || die "invalid VY_UPDATE_REPO"
[[ "${VY_UPDATE_BRANCH:-main}" =~ ^[A-Za-z0-9_./-]+$ ]] || die "invalid VY_UPDATE_BRANCH"
[[ -z "${VY_REVISION:-}" || "$VY_REVISION" =~ ^[0-9a-f]{40}$ ]] || die "invalid VY_REVISION"

say "Finding a Debian container template"
# The template must match this host's CPU (amd64 or arm64); pveam also lists the other architecture.
case "$(dpkg --print-architecture 2>/dev/null || uname -m)" in
  amd64|x86_64) ARCH=amd64 ;;
  arm64|aarch64) ARCH=arm64 ;;
  *) die "unsupported CPU architecture: $(uname -m)" ;;
esac
pveam update >/dev/null || true
TEMPLATE=""
for v in ${DEBIAN_VERSION:-13 12}; do
  TEMPLATE=$(pveam available --section system | awk -v v="debian-$v-standard" -v a="_${ARCH}.tar" '$2 ~ v && index($2, a) {print $2}' | sort -V | tail -1)
  [[ -n "$TEMPLATE" ]] && break
done
[[ -n "$TEMPLATE" ]] || die "no Debian 12/13 template for $ARCH available from pveam"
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
  --tags voyageur --description "Voyageur training dashboard" "${EXTRA[@]}"
if ! pct start "$CTID"; then
  cat >&2 <<EOM

Container $CTID was created but would not start. Nothing is installed in it yet. To see why:
    pct start $CTID --debug 2>&1 | tail -40
    lxc-start -n $CTID -F -l DEBUG -o /tmp/lxc-$CTID.log; tail -40 /tmp/lxc-$CTID.log
Then remove it and try again (a different Debian version often helps):
    pct destroy $CTID --purge
    DEBIAN_VERSION=12 bash deploy/proxmox/create-lxc.sh
EOM
  exit 1
fi

say "Waiting for the container network"
for _ in $(seq 1 60); do
  pct exec "$CTID" -- getent hosts deb.debian.org >/dev/null 2>&1 && break
  sleep 2
done
pct exec "$CTID" -- getent hosts deb.debian.org >/dev/null 2>&1 || die "container has no network/DNS"

say "Copying Voyageur into the container"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
tar -C "$SRC_DIR" --exclude .git --exclude data --exclude node_modules --exclude .env -czf "$TMP/voyageur.tgz" .
umask 077
cat > "$TMP/settings.env" <<EOF
VY_APP_URL="$VY_APP_URL"
VY_OIDC_ISSUER="$VY_OIDC_ISSUER"
VY_OIDC_CLIENT_ID="$VY_OIDC_CLIENT_ID"
VY_OIDC_CLIENT_SECRET="$VY_OIDC_CLIENT_SECRET"
VY_OIDC_ALLOWED_GROUPS="$VY_OIDC_ALLOWED_GROUPS"
VY_OIDC_ADMIN_GROUPS="$VY_OIDC_ADMIN_GROUPS"
VY_PORT="$VY_PORT"
VY_TRUSTED_PROXIES="${VY_TRUSTED_PROXIES:-}"
VY_UPDATE_REPO="${VY_UPDATE_REPO:-w0nderward/voyageur}"
VY_UPDATE_BRANCH="${VY_UPDATE_BRANCH:-main}"
VY_UPDATE_FROM="${VY_UPDATE_FROM:-releases}"
VY_UPDATE_TOKEN="${VY_UPDATE_TOKEN:-}"
EOF
pct push "$CTID" "$TMP/voyageur.tgz" /root/voyageur.tgz
pct push "$CTID" "$TMP/settings.env" /root/voyageur-settings.env --perms 0600
pct exec "$CTID" -- bash -c 'rm -rf /root/voyageur-src && mkdir -p /root/voyageur-src && tar -xzf /root/voyageur.tgz -C /root/voyageur-src && rm /root/voyageur.tgz'

say "Installing inside the container"
pct exec "$CTID" -- env VY_CONFIG_FILE=/root/voyageur-settings.env bash /root/voyageur-src/deploy/install.sh
pct exec "$CTID" -- rm -f /root/voyageur-settings.env
# Remember which GitHub version this is, so "vy update" knows when it is already current.
[[ -n "${VY_REVISION:-}" ]] && pct exec "$CTID" -- bash -c "echo $VY_REVISION > /etc/voyageur/revision"

IP=""
for _ in $(seq 1 15); do
  IP=$(pct exec "$CTID" -- hostname -I 2>/dev/null | awk '{print $1}')
  [[ -n "$IP" ]] && break
  sleep 2
done
IP=${IP:-<container-ip>}
install -m 0755 "$SRC_DIR/deploy/proxmox/vy-host" /usr/local/bin/vy
pct exec "$CTID" -- /usr/local/bin/voyageur version >/dev/null || die "the voyageur command is not working in the container"
cat <<EOF

  ==================================================================
   Voyageur is running
  ==================================================================
   Container:         $CTID  ($CT_HOSTNAME)
   Local address:     http://${IP}:${VY_PORT}      <- point your reverse proxy here
   Public URL:        ${VY_APP_URL}
   Authentik redirect URI:  ${VY_APP_URL}/auth/callback
  ==================================================================
   Next:  1. reverse proxy ${VY_APP_URL} -> http://${IP}:${VY_PORT} (with TLS)
          2. set that redirect URI in the Authentik provider
          3. open ${VY_APP_URL} and sign in
          (forgot these later?  run:  vy url)

  Useful commands on this Proxmox host (the new "vy" command):
    vy url             this address and the Authentik redirect URI again
    vy update          snapshot, then update Voyageur from GitHub
    vy status          is it running? last backup?
    vy show-key        the encryption key - save a copy offline now!
    vy users           who has an account
    vy help            everything else
    vy shell           a shell inside the container
  Inside the container the same short command works:  pct enter $CTID, then  vy status

  Also add the container to a Proxmox backup job (Datacenter > Backup).
EOF
