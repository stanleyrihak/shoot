#!/usr/bin/env bash
# Builds one app and installs it on the iPhone connected by cable.
#
#   bash scripts/iphone.sh customer        development build: loads its code from `npm run dev`
#   bash scripts/iphone.sh seller demo     demo build: standalone, talks to the server through ngrok
#
# `npx expo run:ios` fails with a free Apple account (no provisioning profile), so this calls
# xcodebuild with -allowProvisioningUpdates, which lets Xcode create the profile, and passes the
# team, which `expo prebuild` drops from the Xcode project.
set -euo pipefail

TEAM=TPWSA58WXB
DEMO_API_URL=https://chance-clean-petted.ngrok-free.dev
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

APP="${1:-}"
MODE="${2:-dev}"
case "$APP" in
  customer) NAME=Shoot ;;
  seller) NAME=ShootSeller ;;
  *) echo "Usage: bash scripts/iphone.sh customer|seller [demo]"; exit 1 ;;
esac
case "$MODE" in
  dev) CONFIGURATION=Debug; unset EXPO_PUBLIC_API_URL ;;
  demo) CONFIGURATION=Release; export EXPO_PUBLIC_API_URL="$DEMO_API_URL" ;;
  *) echo "Usage: bash scripts/iphone.sh customer|seller [demo]"; exit 1 ;;
esac

# The iPhone on the cable. Its UDID is 8-16 hex digits; a simulator's has a different shape.
DEVICE="$(xcrun devicectl list devices 2>/dev/null | grep 'available (paired)' | grep -Eo '[0-9A-F]{8}-[0-9A-F]{16}' | head -1 || true)"
if [ -z "$DEVICE" ]; then
  echo "No iPhone found. Plug it in by cable, unlock it, and try again."
  exit 1
fi

APP_DIR="$ROOT/apps/$APP"
LOG="$APP_DIR/ios/build/xcodebuild.log"

echo "→ $APP ($MODE) for the iPhone $DEVICE"
echo "→ Updating the iOS project (expo prebuild)"
(cd "$APP_DIR" && npx expo prebuild --platform ios >/dev/null)

echo "→ Building with Xcode. The first build takes several minutes. Log: $LOG"
mkdir -p "$(dirname "$LOG")"
cd "$APP_DIR/ios"
if ! xcodebuild -workspace "$NAME.xcworkspace" -scheme "$NAME" \
  -configuration "$CONFIGURATION" -destination "id=$DEVICE" \
  -allowProvisioningUpdates DEVELOPMENT_TEAM="$TEAM" \
  -derivedDataPath build build >"$LOG" 2>&1; then
  echo "✗ The build failed. The errors:"
  grep -E "error:" "$LOG" | sort -u | head -20
  exit 1
fi

echo "→ Installing on the iPhone"
xcrun devicectl device install app --device "$DEVICE" \
  "build/Build/Products/$CONFIGURATION-iphoneos/$NAME.app" >/dev/null

# For scripts/check-iphone-age.sh: when and what was installed.
echo "$MODE" > build/installed-on-iphone

echo "✓ Installed. It stops opening in 7 days: run this again before then."
if [ "$MODE" = dev ]; then
  echo "  Start \`npm run dev\`, then open the app and tap the server it lists."
fi
