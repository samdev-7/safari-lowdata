#!/bin/zsh
set -euo pipefail
cd "${0:A:h}/.."

xcodegen generate >/dev/null
xcodebuild -project LowData.xcodeproj -scheme LowDataMac -configuration Release \
  -destination 'platform=macOS' -derivedDataPath build.noindex build | grep -E "error|BUILD"

built="build.noindex/Build/Products/Release/Low Data.app"
installed="$HOME/Applications/Low Data.app"
lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

osascript -e 'tell application id "dev.samliu.apps.lowdata" to quit' 2>/dev/null || true
mkdir -p "$HOME/Applications"
rm -rf "$installed"
ditto "$built" "$installed"

pluginkit -r "$built/Contents/PlugIns/LowDataMacExtension.appex" 2>/dev/null || true
"$lsregister" -u "$built" 2>/dev/null || true
rm -rf "$built" "$built.dSYM" "build.noindex/Build/Products/Release/LowDataMacExtension.appex"*

open "$installed"
echo "Installed to $installed"
