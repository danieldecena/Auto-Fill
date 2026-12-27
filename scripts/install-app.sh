#!/bin/zsh
# Builds, signs and installs the Auto Fill app (the Fill Anything extension), and makes the installed copy the only one Safari sees.
#
# xcodebuild registers the copy it just built. If that stays registered next to the installed
# one, Safari can load both, so every other copy is de-registered here.
#
# Quit and reopen Safari afterwards if it was running.
set -euo pipefail
cd "${0:A:h}/.."
APP="Auto Fill.app"
DEST="$HOME/Applications/$APP"
APPEX="Contents/PlugIns/Auto Fill Extension.appex"
# Kept off the Desktop: iCloud tags files there, and codesign refuses tagged files.
BUILD="$HOME/Library/Developer/Xcode/DerivedData-cli/Auto Fill"
LOG="$BUILD/build.log"
mkdir -p "$BUILD"

rc=0
xcodebuild -project "Auto Fill.xcodeproj" -scheme "Auto Fill" \
  -configuration Release -derivedDataPath "$BUILD" build > "$LOG" 2>&1 || rc=$?
if [ $rc -ne 0 ] || ! grep -q '\*\* BUILD SUCCEEDED \*\*' "$LOG"; then
  grep -E 'error:|BUILD FAILED' "$LOG" | sort -u | head -20
  echo "build failed (exit $rc), full log: $LOG" >&2
  exit 1
fi

# ditto merges into an existing bundle, which breaks the signature; replace it outright.
mkdir -p "$HOME/Applications"
rm -rf "$DEST"
ditto "$BUILD/Build/Products/Release/$APP" "$DEST"
codesign --verify --deep --strict "$DEST"

registered() {
  pluginkit -mAvvv -p com.apple.Safari.web-extension 2>/dev/null \
    | grep -A1 "decenad.Auto-Fill.Extension" | sed -n 's/^[[:space:]]*Path = //p'
}
registered | while IFS= read -r p; do
  [ "$p" = "$DEST/$APPEX" ] && continue
  pluginkit -r "$p" || true
done
pluginkit -a "$DEST/$APPEX"
sleep 1
echo "registered with Safari:"
registered | sed 's/^/  /'
