#!/bin/sh
# Run once, right after `npx cap add ios` (npm run add:ios does both). Needs macOS (PlistBuddy).
# - Allows plain http to addresses on your home network (a Voyageur on a Proxmox box at 192.168.x.x or name.local).
# - Gives iOS the sentence it shows when asking for local network access.
# - Says the app uses only standard HTTPS encryption, so TestFlight does not ask about export paperwork each upload.
#   That is the usual answer for a web wrapper; read Apple's export compliance page if your case differs.
set -e
PLIST="ios/App/App/Info.plist"
[ -f "$PLIST" ] || { echo "Cannot find $PLIST. Run this from the app folder after adding the iOS platform." >&2; exit 1; }
PB=/usr/libexec/PlistBuddy
[ -x "$PB" ] || { echo "PlistBuddy not found. This script is for macOS." >&2; exit 1; }
set_key() { "$PB" -c "Delete :$1" "$PLIST" 2>/dev/null || true; "$PB" -c "Add :$1 $2 $3" "$PLIST"; }
set_key NSAppTransportSecurity dict
"$PB" -c "Add :NSAppTransportSecurity:NSAllowsLocalNetworking bool true" "$PLIST"
set_key NSLocalNetworkUsageDescription string "Voyageur connects to your own server, which may be on your home network."
set_key ITSAppUsesNonExemptEncryption bool false
echo "Patched $PLIST"
