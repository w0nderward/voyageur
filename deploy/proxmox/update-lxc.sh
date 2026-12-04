#!/usr/bin/env bash
# Updates Ridgeline in an existing container. Settings and data are kept.
# Run on the Proxmox host from the (newer) Ridgeline source folder:   bash deploy/proxmox/update-lxc.sh <CTID>
set -euo pipefail
CTID=${1:?usage: update-lxc.sh <CTID>}
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
command -v pct >/dev/null || { echo "Run this on the Proxmox host." >&2; exit 1; }
[[ "$(pct status "$CTID")" == *running* ]] || { echo "Container $CTID is not running." >&2; exit 1; }

echo "==> Taking a snapshot first (pre-ridgeline-update)"
pct snapshot "$CTID" "pre-ridgeline-update-$(date +%Y%m%d%H%M)" >/dev/null 2>&1 || echo "   (snapshot not supported on this storage, continuing)"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
tar -C "$SRC_DIR" --exclude .git --exclude data --exclude node_modules --exclude .env -czf "$TMP/ridgeline.tgz" .
pct push "$CTID" "$TMP/ridgeline.tgz" /root/ridgeline.tgz
echo "==> Database backup inside the container"
pct exec "$CTID" -- /usr/local/bin/ridgeline backup 2>/dev/null || echo "   (no ridgeline command yet, skipping)"
pct exec "$CTID" -- bash -c 'rm -rf /root/ridgeline-src && mkdir -p /root/ridgeline-src && tar -xzf /root/ridgeline.tgz -C /root/ridgeline-src && rm /root/ridgeline.tgz && bash /root/ridgeline-src/deploy/install.sh'
pct exec "$CTID" -- /usr/local/bin/ridgeline status
