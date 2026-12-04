#!/usr/bin/env bash
# Updates Voyageur in an existing container from a LOCAL copy of the source (settings and data are kept).
# Most of the time you want the simpler  vy update  (pulls from GitHub). Use this script when you are
# testing changes that are not on GitHub yet.
# Run on the Proxmox host from the (newer) Voyageur source folder:   bash deploy/proxmox/update-lxc.sh <CTID>
set -euo pipefail
CTID=${1:?usage: update-lxc.sh <CTID>}
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
command -v pct >/dev/null || { echo "Run this on the Proxmox host." >&2; exit 1; }
[[ "$(pct status "$CTID")" == *running* ]] || { echo "Container $CTID is not running." >&2; exit 1; }

echo "==> Taking a snapshot first (pre-voyageur-update)"
pct snapshot "$CTID" "pre-voyageur-update-$(date +%Y%m%d%H%M)" >/dev/null 2>&1 || echo "   (snapshot not supported on this storage, continuing)"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
tar -C "$SRC_DIR" --exclude .git --exclude data --exclude node_modules --exclude .env -czf "$TMP/voyageur.tgz" .
pct push "$CTID" "$TMP/voyageur.tgz" /root/voyageur.tgz
echo "==> Database backup inside the container"
pct exec "$CTID" -- /usr/local/bin/voyageur backup 2>/dev/null || echo "   (no voyageur command yet, skipping)"
pct exec "$CTID" -- bash -c 'rm -rf /root/voyageur-src && mkdir -p /root/voyageur-src && tar -xzf /root/voyageur.tgz -C /root/voyageur-src && rm /root/voyageur.tgz && bash /root/voyageur-src/deploy/install.sh'
pct exec "$CTID" -- /usr/local/bin/voyageur status
install -m 0755 "$SRC_DIR/deploy/proxmox/vy-host" /usr/local/bin/vy
echo "Installed the host-side shortcut: vy update | vy status | vy help"
