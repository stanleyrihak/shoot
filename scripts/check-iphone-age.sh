#!/usr/bin/env bash
# Warns when an app installed by scripts/iphone.sh is about to stop opening.
# A free Apple account's apps stop opening 7 days after they were built.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NOW=$(date +%s)

for APP in customer seller; do
  MARKER="$ROOT/apps/$APP/ios/build/installed-on-iphone"
  [ -f "$MARKER" ] || continue
  MODE=$(cat "$MARKER")
  DAYS=$(( (NOW - $(stat -f %m "$MARKER")) / 86400 ))
  if [ "$MODE" = demo ]; then COMMAND="npm run iphone:$APP:demo"; else COMMAND="npm run iphone:$APP"; fi
  if [ "$DAYS" -ge 7 ]; then
    echo "⚠ $APP on the iPhone no longer opens (built $DAYS days ago). Run: $COMMAND"
  elif [ "$DAYS" -ge 6 ]; then
    echo "⚠ $APP on the iPhone stops opening tomorrow. Run: $COMMAND"
  fi
done
exit 0
