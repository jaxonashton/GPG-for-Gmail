#!/bin/bash
# Build a styled installer DMG for the Safari or Chrome version (dark background, arrow, instructions, custom disk icon).
#   sh scripts/build-safari-clt.sh --dmg        build the app, then run this
#   bash scripts/make-dmg.sh [app] [output.dmg] package an app that is already built
#   bash scripts/make-dmg.sh --chromium        build the Chrome version and package it
# The Chrome one holds a folder to load by hand (Developer mode, Load unpacked). It never updates itself.
# Defaults: build/GPGmail.app -> build/GPGmail-<version>.dmg
# Layout is applied through Finder (AppleScript), so run it from a logged-in Mac session; it opens and closes a Finder window briefly.
set -euo pipefail
cd "$(dirname "$0")/.."
# Unfinished features must never be packaged for release.
if [ "${GPGMAIL_PREVIEW:-}" = "1" ] || [ "${GPGMAIL_MIME:-}" = "1" ]; then
  echo "Test builds can't be packaged for release. Unset GPGMAIL_PREVIEW and GPGMAIL_MIME." >&2
  exit 1
fi
if [ "${1:-}" = "--chromium" ]; then
  node scripts/build.mjs --chromium
  SRC=build/chromium
  V=$(node -p "require('./$SRC/manifest.json').version")
  ITEM="GPG for Gmail Chrome"
  OUT="${2:-build/GPG-for-Gmail-chromium-$V.dmg}"
  VOL="GPG for Gmail"
  WORDS=("Read encrypted email in Chrome." "Drag the folder into Applications, then load it."
    "Chrome › Extensions › Developer mode › Load unpacked."
    "This copy never updates itself. The Chrome Web Store version does.")
else
  SRC="${1:-build/GPGmail.app}"
  V=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$SRC/Contents/Info.plist")
  ITEM="GPGmail.app"
  OUT="${2:-build/GPGmail-$V.dmg}"
  VOL="GPGmail"
  WORDS=()
fi
WORK=$(mktemp -d)
trap 'hdiutil detach "/Volumes/$VOL" -force >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT

[ -d "/Volumes/$VOL" ] && { echo "A volume named $VOL is already mounted; eject it first."; exit 1; }
swiftc -O -swift-version 5 scripts/dmg-art.swift -o "$WORK/dmg-art"
"$WORK/dmg-art" "$WORK/art" extension/icons/icon-512.png ${WORDS[@]+"${WORDS[@]}"} >/dev/null
iconutil -c icns "$WORK/art/VolumeIcon.iconset" -o "$WORK/VolumeIcon.icns"

# Writable image, big enough for the app plus headroom
SIZE=$(( $(du -sm "$SRC" | cut -f1) + 40 ))
hdiutil create -size ${SIZE}m -fs HFS+ -volname "$VOL" -ov "$WORK/rw.dmg" >/dev/null
hdiutil attach "$WORK/rw.dmg" -mountpoint "/Volumes/$VOL" -nobrowse -noverify >/dev/null
ditto "$SRC" "/Volumes/$VOL/$ITEM"
ln -s /Applications "/Volumes/$VOL/Applications"
mkdir "/Volumes/$VOL/.background"
cp "$WORK/art/background.png" "/Volumes/$VOL/.background/background.png"

# Window layout: 660 x 420 content, icons 128 px at (170,200) and (490,200)
osascript <<OSA
tell application "Finder"
  tell disk "$VOL"
    open
    set current view of container window to icon view
    set toolbar visible of container window to false
    set statusbar visible of container window to false
    set the bounds of container window to {200, 140, 860, 588}
    set opts to the icon view options of container window
    set arrangement of opts to not arranged
    set icon size of opts to 128
    set text size of opts to 13
    set background picture of opts to file ".background:background.png"
    set position of item "$ITEM" of container window to {170, 200}
    set position of item "Applications" of container window to {490, 200}
    update without registering applications
    delay 1
    close
  end tell
end tell
OSA
# Finder drops the custom disk icon while it lays the window out, so add it last
cp "$WORK/VolumeIcon.icns" "/Volumes/$VOL/.VolumeIcon.icns"
SetFile -a C "/Volumes/$VOL"          # tell Finder this volume has a custom icon
sync; sleep 2
hdiutil detach "/Volumes/$VOL" >/dev/null
rm -f "$OUT"
hdiutil convert "$WORK/rw.dmg" -format UDZO -imagekey zlib-level=9 -o "$OUT" >/dev/null
hdiutil verify "$OUT" | tail -1
echo "✓ $OUT ($(du -h "$OUT" | cut -f1))"
