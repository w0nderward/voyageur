#!/usr/bin/env bash
# Voyageur - one-line setup for a Proxmox VE host.
#
#   bash -c "$(curl -fsSL https://raw.githubusercontent.com/w0nderward/voyageur/main/deploy/proxmox/setup.sh)"
#
# Safer: download it first, read it, then run it:   curl -fsSLO <that URL> && less setup.sh && bash setup.sh
# It installs the latest GitHub release (VY_UPDATE_BRANCH=<branch> installs a branch instead).
#
# Shows a short menu (Default or Advanced), asks for your Authentik details, downloads Voyageur from
# GitHub, creates an unprivileged Debian LXC and installs everything in it. Run it as root on the Proxmox
# host (the "Shell" of the node in the web UI works).
#
# Private repository? Run it with a read-only GitHub token:   GITHUB_TOKEN=github_pat_... bash setup.sh
# (the same token is stored in the container so "vy update" works there too).
#
# Unattended: set the VY_* variables (see deploy/install.sh) plus VY_MODE=default and it asks nothing.
# VY_DRY_RUN=1 shows the plan and stops before creating anything.
# DEBIAN_VERSION=12 uses Debian 12 instead of the newest template (try it if the container will not start).
set -euo pipefail

REPO=${VY_UPDATE_REPO:-w0nderward/voyageur}
BRANCH=${VY_UPDATE_BRANCH:-}   # empty = the latest release
TITLE="Voyageur setup"

say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run as root on the Proxmox host"
command -v pct >/dev/null || die "pct not found. This script is for a Proxmox VE host."
for c in curl tar; do command -v "$c" >/dev/null || die "$c is required"; done
[[ "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || die "bad repository name: $REPO"
[[ -z "$BRANCH" || "$BRANCH" =~ ^[A-Za-z0-9_./-]+$ ]] || die "bad branch name: $BRANCH"
if [[ -n "${GITHUB_TOKEN:-}" ]]; then [[ "$GITHUB_TOKEN" =~ ^[A-Za-z0-9_]+$ ]] || die "GITHUB_TOKEN is set but does not look like a GitHub token (only letters, digits and underscores)"; fi

# ---------- tiny UI layer: whiptail if there is a terminal, plain prompts otherwise ----------
USE_WT=0
if command -v whiptail >/dev/null && [[ -t 0 && -t 1 ]]; then USE_WT=1; fi
INTERACTIVE=1; [[ -t 0 ]] || INTERACTIVE=0

ui_msg() { if ((USE_WT)); then whiptail --title "$TITLE" --msgbox "$1" 14 70; else echo "$1"; fi; }
ui_yesno() { # ui_yesno "question"  -> 0 yes / 1 no
  if ((USE_WT)); then whiptail --title "$TITLE" --yesno "$1" 12 70; return; fi
  local a; read -r -p "$1 [y/N] " a; [[ "$a" == [yY]* ]]
}
ui_input() { # ui_input VAR "question" default
  local var=$1 q=$2 def=${3:-} val
  if ((USE_WT)); then val=$(whiptail --title "$TITLE" --inputbox "$q" 11 72 "$def" 3>&1 1>&2 2>&3) || die "cancelled"
  else read -r -p "$q${def:+ [$def]}: " val; val=${val:-$def}; fi
  printf -v "$var" '%s' "$val"
}
ui_secret() { # ui_secret VAR "question"
  local val
  if ((USE_WT)); then val=$(whiptail --title "$TITLE" --passwordbox "$1" 10 72 3>&1 1>&2 2>&3) || die "cancelled"
  else read -r -s -p "$1: " val; echo; fi
  printf -v "$2" '%s' "$val"
}
ui_menu() { # ui_menu VAR "question" tag1 "desc1" tag2 "desc2" ...
  local var=$1 q=$2; shift 2
  if ((USE_WT)); then
    local n=$(( $# / 2 ))
    local val; val=$(whiptail --title "$TITLE" --menu "$q" $((n + 9)) 72 "$n" "$@" 3>&1 1>&2 2>&3) || die "cancelled"
    printf -v "$var" '%s' "$val"; return
  fi
  echo "$q"; local i=1 tags=()
  while (($#)); do printf '  %d) %s  %s\n' "$i" "$1" "$2"; tags+=("$1"); shift 2; i=$((i + 1)); done
  local pick; read -r -p "Choose 1-${#tags[@]} [1]: " pick; pick=${pick:-1}
  [[ "$pick" =~ ^[0-9]+$ ]] && ((pick >= 1 && pick <= ${#tags[@]})) || die "invalid choice"
  printf -v "$var" '%s' "${tags[pick-1]}"
}
valid() { [[ "$1" != *'"'* && "$1" != *'\'* && "$1" != *'$'* && "$1" != *'`'* && "$1" != *$'\n'* ]]; }

# ---------- storages ----------
list_storages() { pvesm status -content "$1" 2>/dev/null | awk 'NR>1 && $3=="active" {print $1}'; }
pick_storage() { # pick_storage VAR content "question"
  local var=$1 content=$2 q=$3 items=() s
  while read -r s; do [[ -n "$s" ]] && items+=("$s" "$(pvesm status -storage "$s" 2>/dev/null | awk 'NR>1 {printf "%s, %.0f GB free", $2, $6/1048576}')"); done < <(list_storages "$content")
  ((${#items[@]})) || die "no storage with content type '$content' found"
  if ((${#items[@]} == 2)); then printf -v "$var" '%s' "${items[0]}"; return; fi
  ui_menu "$var" "$q" "${items[@]}"
}

# ---------- defaults ----------
MODE=${VY_MODE:-}
CTID=${CTID:-$(pvesh get /cluster/nextid 2>/dev/null || echo 100)}
CT_HOSTNAME=${CT_HOSTNAME:-voyageur}
CORES=${CORES:-1}; MEMORY=${MEMORY:-1024}; DISK=${DISK:-4}
BRIDGE=${BRIDGE:-vmbr0}; NET=${NET:-dhcp}; VLAN=${VLAN:-}
STORAGE=${STORAGE:-}; TEMPLATE_STORAGE=${TEMPLATE_STORAGE:-}
VY_PORT=${VY_PORT:-3000}
VY_OIDC_ALLOWED_GROUPS=${VY_OIDC_ALLOWED_GROUPS:-}; VY_OIDC_ADMIN_GROUPS=${VY_OIDC_ADMIN_GROUPS:-}
VY_TRUSTED_PROXIES=${VY_TRUSTED_PROXIES:-}

if ((USE_WT)); then
  whiptail --title "$TITLE" --msgbox "Voyageur: your training dashboard on your own server.\n\nThis creates a small Debian container on this Proxmox host and installs Voyageur in it. You need your Authentik details ready (docs/AUTHENTIK.md in the repository explains how to create the provider).\n\nSource: github.com/$REPO (${BRANCH:-latest release})" 14 72
else
  echo; echo "== Voyageur setup =="; echo "Source: github.com/$REPO (${BRANCH:-latest release})"; echo
fi

if [[ -z "$MODE" ]]; then
  ui_menu MODE "How do you want to set it up?" \
    default  "Recommended: 1 core, 1 GB RAM, 4 GB disk, DHCP" \
    advanced "Choose container ID, resources, network and storage"
fi
[[ "$MODE" == default || "$MODE" == advanced ]] || die "VY_MODE must be default or advanced"

[[ -n "$STORAGE" ]] || { if [[ "$MODE" == advanced ]]; then pick_storage STORAGE rootdir "Where should the container disk live?"; else
  STORAGE=$(list_storages rootdir | grep -x 'local-lvm' || list_storages rootdir | head -1); [[ -n "$STORAGE" ]] || die "no container storage found"; fi; }
[[ -n "$TEMPLATE_STORAGE" ]] || { if [[ "$MODE" == advanced ]]; then pick_storage TEMPLATE_STORAGE vztmpl "Where are container templates stored?"; else
  TEMPLATE_STORAGE=$(list_storages vztmpl | grep -x 'local' || list_storages vztmpl | head -1); [[ -n "$TEMPLATE_STORAGE" ]] || die "no template storage found"; fi; }

if [[ "$MODE" == advanced && $INTERACTIVE -eq 1 ]]; then
  ui_input CTID "Container ID" "$CTID"
  ui_input CT_HOSTNAME "Hostname" "$CT_HOSTNAME"
  ui_input CORES "CPU cores" "$CORES"
  ui_input MEMORY "Memory (MB)" "$MEMORY"
  ui_input DISK "Disk size (GB)" "$DISK"
  ui_input BRIDGE "Network bridge" "$BRIDGE"
  ui_input VLAN "VLAN tag (empty for none)" "$VLAN"
  ui_input NET "IP: dhcp, or address like 192.168.1.50/24,gw=192.168.1.1" "$NET"
  ui_input VY_PORT "Port the app listens on inside the container" "$VY_PORT"
fi
[[ "$CTID" =~ ^[0-9]+$ ]] || die "container ID must be a number"
pct status "$CTID" >/dev/null 2>&1 && die "container $CTID already exists"
[[ "$CT_HOSTNAME" =~ ^[a-zA-Z0-9][a-zA-Z0-9-]*$ ]] || die "invalid hostname"
for n in CORES MEMORY DISK VY_PORT; do [[ "${!n}" =~ ^[0-9]+$ ]] || die "$n must be a number"; done
[[ -z "$VLAN" || "$VLAN" =~ ^[0-9]+$ ]] || die "VLAN must be a number"
[[ "$NET" =~ ^[A-Za-z0-9.,/=:_-]+$ ]] || die "invalid network setting"
[[ "$BRIDGE" =~ ^[A-Za-z0-9_.-]+$ ]] || die "invalid bridge"

# ---------- app settings ----------
if [[ -z "${VY_APP_URL:-}" ]]; then
  ((INTERACTIVE)) || die "VY_APP_URL is not set and there is no terminal to ask"
  ui_input VY_APP_URL "Public URL people will use (https://...)" "https://voyageur.example.com"
fi
[[ "$VY_APP_URL" == https://* ]] || die "the public URL must start with https:// (the PWA and secure cookies need it)"
if [[ -z "${VY_OIDC_ISSUER:-}" ]]; then
  ui_input VY_OIDC_ISSUER "Authentik OpenID issuer URL (shown on the provider page, ends in /application/o/<slug>/)" "https://auth.example.com/application/o/voyageur/"
fi
[[ -n "${VY_OIDC_CLIENT_ID:-}" ]] || ui_input VY_OIDC_CLIENT_ID "Authentik client ID" ""
[[ -n "${VY_OIDC_CLIENT_SECRET:-}" ]] || ui_secret "Authentik client secret (hidden)" VY_OIDC_CLIENT_SECRET
if [[ "$MODE" == advanced && $INTERACTIVE -eq 1 ]]; then
  ui_input VY_OIDC_ALLOWED_GROUPS "Only allow these Authentik groups (comma separated, empty = anyone who can use the app)" "$VY_OIDC_ALLOWED_GROUPS"
  ui_input VY_OIDC_ADMIN_GROUPS "Authentik group(s) for admins (empty = the first person to sign in is admin)" "$VY_OIDC_ADMIN_GROUPS"
fi
if [[ -z "$VY_TRUSTED_PROXIES" && $INTERACTIVE -eq 1 ]]; then
  ui_input VY_TRUSTED_PROXIES "IP address of your reverse proxy (Nginx Proxy Manager, Caddy...). Only it may pass on visitors' addresses. Empty = set it later" ""
fi
[[ -z "$VY_TRUSTED_PROXIES" || "$VY_TRUSTED_PROXIES" =~ ^[0-9A-Fa-f:.,/\ ]+$ ]] || die "the reverse proxy address must be an IP address, like 192.168.1.10"
for n in VY_APP_URL VY_OIDC_ISSUER VY_OIDC_CLIENT_ID VY_OIDC_CLIENT_SECRET VY_OIDC_ALLOWED_GROUPS VY_OIDC_ADMIN_GROUPS; do
  valid "${!n}" || die "$n must not contain quotes, backslashes, \$ or backticks"
done
[[ -n "$VY_OIDC_ISSUER" && -n "$VY_OIDC_CLIENT_ID" && -n "$VY_OIDC_CLIENT_SECRET" ]] || die "the Authentik issuer, client ID and client secret are all required"

# ---------- confirm ----------
SUMMARY="Container:   $CTID ($CT_HOSTNAME), ${CORES} core(s), ${MEMORY} MB RAM, ${DISK} GB on $STORAGE
Network:     bridge $BRIDGE${VLAN:+, VLAN $VLAN}, $NET
Public URL:  $VY_APP_URL
Authentik:   $VY_OIDC_ISSUER
Admins:      ${VY_OIDC_ADMIN_GROUPS:-first person to sign in}
Proxy:       ${VY_TRUSTED_PROXIES:-not set yet}
Source:      github.com/$REPO (${BRANCH:-latest release})"
if [[ "${VY_DRY_RUN:-}" == 1 ]]; then echo "$SUMMARY"; echo "(dry run: nothing was created)"; exit 0; fi
if ((INTERACTIVE)) && [[ -z "${VY_YES:-}" ]]; then
  if ((USE_WT)); then whiptail --title "$TITLE" --yesno "Create it now?\n\n$SUMMARY" 18 76 || die "cancelled"
  else echo; echo "$SUMMARY"; echo; ui_yesno "Create it now?" || die "cancelled"; fi
fi

# ---------- download ----------
TMP=$(mktemp -d /var/tmp/voyageur-setup.XXXXXX)
trap 'rm -rf "$TMP"' EXIT
gh() { # gh ACCEPT URL [curl args]  (token via stdin, never on the command line)
  local accept=$1 url=$2; shift 2
  { printf 'header = "Accept: %s"\n' "$accept"; echo 'header = "User-Agent: voyageur-setup"'
    [[ -n "${GITHUB_TOKEN:-}" ]] && printf 'header = "Authorization: Bearer %s"\n' "$GITHUB_TOKEN"; true
  } | curl -fsSL --config - --proto '=https' --max-time 180 "$@" "$url"
}
say "Downloading Voyageur from github.com/$REPO"
SRC_REF=$BRANCH
if [[ -z "$SRC_REF" ]]; then
  SRC_REF=$(gh application/vnd.github+json "https://api.github.com/repos/$REPO/releases/latest" | grep -o '"tag_name": *"v[0-9.]*"' | grep -o 'v[0-9.]*' || true)
  [[ "$SRC_REF" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "could not find the latest release of $REPO. Is the repository private? Re-run with GITHUB_TOKEN=<read-only token> set."
fi
say "Version: $SRC_REF"
VY_REVISION=$(gh application/vnd.github.sha "https://api.github.com/repos/$REPO/commits/$SRC_REF" 2>/dev/null || true)
[[ "$VY_REVISION" =~ ^[0-9a-f]{40}$ ]] || { VY_REVISION=""; warn "could not read the commit id (continuing)"; }
gh application/vnd.github+json "https://api.github.com/repos/$REPO/tarball/${VY_REVISION:-$SRC_REF}" -o "$TMP/src.tgz" \
  || die "download failed. Is the repository private? Re-run with GITHUB_TOKEN=<read-only token> set."
mkdir "$TMP/src"
tar -xzf "$TMP/src.tgz" -C "$TMP/src" --strip-components=1 --no-same-owner
[[ -f "$TMP/src/deploy/proxmox/create-lxc.sh" && -f "$TMP/src/server/index.js" ]] || die "the download does not look like Voyageur"

# ---------- hand over to the container creator ----------
export CTID CT_HOSTNAME STORAGE TEMPLATE_STORAGE BRIDGE NET VLAN CORES MEMORY DISK
export VY_APP_URL VY_OIDC_ISSUER VY_OIDC_CLIENT_ID VY_OIDC_CLIENT_SECRET VY_OIDC_ALLOWED_GROUPS VY_OIDC_ADMIN_GROUPS VY_PORT VY_REVISION VY_TRUSTED_PROXIES
export DEBIAN_VERSION=${DEBIAN_VERSION:-13 12}
export VY_UPDATE_REPO=$REPO VY_UPDATE_BRANCH=${BRANCH:-main} VY_UPDATE_FROM=$([[ -n "$BRANCH" ]] && echo branch || echo releases) VY_UPDATE_TOKEN=${GITHUB_TOKEN:-}
bash "$TMP/src/deploy/proxmox/create-lxc.sh"
