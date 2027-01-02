#!/bin/bash
# Run from mobile/ in a clean build directory, with pods installed.
set -euo pipefail
out="${1:?Pass an absolute build directory}"
[[ "$out" == /* && ! -e "$out/Payload" && ! -e "$out/Lookout.ipa" ]]
mkdir -p "$out/Payload"
xcodebuild -workspace ios/Lookout.xcworkspace -scheme Lookout -sdk iphoneos \
  -configuration Release -destination 'generic/platform=iOS' -jobs 4 \
  -derivedDataPath "$out/DerivedData" CODE_SIGNING_ALLOWED=NO \
  COMPILER_INDEX_STORE_ENABLE=NO DEBUG_INFORMATION_FORMAT=dwarf build
app="$out/DerivedData/Build/Products/Release-iphoneos/Lookout.app"
test -s "$app/main.jsbundle"
test -s "$app/Expo.plist"
/usr/libexec/PlistBuddy -c 'Print :EXUpdatesCodeSigningCertificate' "$app/Expo.plist" >/dev/null
ditto "$app" "$out/Payload/Lookout.app"
(cd "$out" && /usr/bin/zip -q -yr Lookout.ipa Payload && unzip -tq Lookout.ipa)
