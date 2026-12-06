#!/bin/bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ "$(uname -s)" != Darwin ]]; then
  echo '此脚本仅支持在 macOS 上构建 .app。' >&2
  exit 1
fi

repo_root="$PWD"
arch="$(uname -m)"
version="$(node -p 'require("./package.json").version')"
output_dir="$PWD/.tmp/desktop-dist"
app_name="GravMate Release.app"
app_path="$output_dir/$app_name"
staging="$(mktemp -d "$PWD/.tmp/release-app-build.XXXXXX")"
trap 'rm -rf "$staging"' EXIT

mkdir -p "$output_dir"
bundle="$staging/$app_name"
contents="$bundle/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources"

cat > "$contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
  <key>CFBundleExecutable</key><string>GravMateRelease</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundleIdentifier</key><string>dev.gravmate.release-tool</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>GravMate Release</string>
  <key>CFBundleDisplayName</key><string>GravMate 发布助手</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>GravMateRepoPath</key><string>${repo_root}</string>
</dict>
</plist>
EOF
plutil -lint "$contents/Info.plist" >/dev/null

# Reuse GravMate's native icon generator
desktop="packages/desktop"
swiftc -O "$desktop/src/GravMateMark.swift" "$desktop/scripts/render-icons.swift" -o "$staging/render-icons"
"$staging/render-icons" "$staging"
iconset="$staging/AppIcon.iconset"
mkdir -p "$iconset"
for size in 16 32 128 256 512; do
  retina_size=$((size * 2))
  sips -z "$size" "$size" "$staging/AppIconLight.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  sips -z "$retina_size" "$retina_size" "$staging/AppIconLight.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$contents/Resources/AppIcon.icns"

swiftc -O -parse-as-library -target "${arch}-apple-macos13.0" \
  scripts/release-app/main.swift \
  -o "$contents/MacOS/GravMateRelease"

codesign --force --sign - "$bundle"
codesign --verify --deep --strict "$bundle"

rm -rf "$app_path"
mv "$bundle" "$app_path"
printf '已构建 macOS 应用: %s\n' "$app_path"
