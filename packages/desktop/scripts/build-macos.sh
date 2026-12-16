#!/bin/bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."
if [[ "$(uname -s)" != Darwin ]]; then
  echo '此构建需要在 macOS 上运行。' >&2
  exit 1
fi

# Prefer an explicit Developer ID or a previously provisioned local identity.
identity="${GRAVMATE_MAC_SIGN_IDENTITY:-}"
if [[ -z "$identity" ]]; then
  name="GravMate Local Code Signing"
  if security find-certificate -c "$name" >/dev/null 2>&1; then
    # Self-signed identities are omitted by find-identity -v.
    identity="$(security find-identity -p codesigning | awk -F'"' -v name="$name" '$2 == name {split($1, a, " "); print a[2]}' | sort -u)"
    if [[ ! "$identity" =~ ^[[:xdigit:]]{40}$ ]]; then
      echo "本机签名身份缺失或不唯一，请指定 GRAVMATE_MAC_SIGN_IDENTITY。" >&2
      exit 1
    fi
  else
    echo "未配置固定签名，使用临时签名。可运行 bash packages/desktop/scripts/setup-macos-signing.sh" >&2
    identity="-"
  fi
fi

target_arch="${1:-arm64}"
case "$target_arch" in
  arm64)
    swift_target="arm64-apple-macos13.0"
    node_release="node-v24.22.0-darwin-arm64"
    node_sha="6a9724d9b50a5f22b4816cded441b5a8d9ddae546191a5e5b7efa5a5e2ee26d5"
    ;;
  x64|x86_64)
    target_arch="x64"
    swift_target="x86_64-apple-macos13.0"
    node_release="node-v24.22.0-darwin-x64"
    node_sha="495e3f273c645f3c4677d438304cdfc701729ea5dec5728f5c8e76a2dece4b91"
    ;;
  *)
    echo "不支持的 macOS 架构: $target_arch（仅支持 arm64 或 x64）" >&2
    exit 1
    ;;
esac

version="$(node -p 'require("./package.json").version')"
output_dir="$PWD/.tmp/desktop-dist/GravMate-${version}"
node_archive="$PWD/.tmp/${node_release}.tar.gz"
mkdir -p "$PWD/.tmp"
staging="$(mktemp -d "$PWD/.tmp/desktop-build.XXXXXX")"
trap 'rm -rf "$staging"' EXIT

if [[ ! -f "$node_archive" ]]; then
  curl --fail --location --silent --show-error --retry 2 \
    "https://nodejs.org/dist/v24.22.0/${node_release}.tar.gz" -o "$staging/node.tar.gz"
  printf '%s  %s\n' "$node_sha" "$staging/node.tar.gz" | shasum -a 256 -c -
  mv "$staging/node.tar.gz" "$node_archive"
fi
printf '%s  %s\n' "$node_sha" "$node_archive" | shasum -a 256 -c -
tar -xzf "$node_archive" -C "$staging" "${node_release}/bin/node" "${node_release}/LICENSE"

bundle_path="$staging/image/GravMate.app"
contents="$bundle_path/Contents"
mkdir -p "$contents/MacOS" "$contents/Helpers" "$contents/Resources/Licenses" "$output_dir"
cp packages/desktop/Info.plist "$contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $version" "$contents/Info.plist"
if [[ "${GRAVMATE_DEBUG_BUILD:-0}" = "1" ]]; then
  /usr/libexec/PlistBuddy -c "Add :GravMateDebugBuild bool true" "$contents/Info.plist"
fi
plutil -lint "$contents/Info.plist"

desktop=packages/desktop
swiftc -O "$desktop/src/GravMateMark.swift" "$desktop/scripts/render-icons.swift" -o "$staging/render-icons"
"$staging/render-icons" "$staging"
for appearance in Light Dark; do
  sips -z 128 128 "$staging/AppIcon${appearance}.png" --out "$contents/Resources/AppIcon${appearance}.png" >/dev/null
done

macos_sdk_version="$(xcrun --sdk macosx --show-sdk-version)"
if [[ "${macos_sdk_version%%.*}" -ge 26 ]] && xcrun --find actool >/dev/null 2>&1; then
  composer="$staging/AppIcon.icon"
  mkdir -p "$composer/Assets"
  cp "$desktop/assets/icon.json" "$composer/"
  cp "$staging/MarkLight.png" "$staging/MarkDark.png" "$composer/Assets/"
  xcrun actool "$composer" --compile "$contents/Resources" --platform macosx \
    --minimum-deployment-target 13.0 --app-icon AppIcon --target-device mac \
    --output-partial-info-plist "$staging/IconInfo.plist" --output-format human-readable-text
  /usr/libexec/PlistBuddy -c 'Add :CFBundleIconName string AppIcon' "$contents/Info.plist"
fi

icon_source="$staging/AppIconLight.png"
iconset="$staging/AppIcon.iconset"
mkdir -p "$iconset"
for size in 16 32 128 256 512; do
  retina_size=$((size * 2))
  sips -z "$size" "$size" "$icon_source" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  sips -z "$retina_size" "$retina_size" "$icon_source" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$contents/Resources/AppIcon.icns"

cp "$staging/$node_release/bin/node" "$contents/Helpers/node"
cp "$staging/$node_release/LICENSE" "$contents/Resources/Licenses/Node.js.txt"
cp LICENSE "$contents/Resources/Licenses/GravMate-LICENSE.txt"
cp NOTICE "$contents/Resources/Licenses/GravMate-NOTICE.txt"

npm run build:runtime
# Signed baseline payload (runtime + locales); the cloud updater layers newer payloads on top of it.
npm run build:locales
payload_args=(--baseline --out-baseline-in-place --out "$contents/Resources/baseline")
if [ "${GRAVMATE_RELEASE_BUILD:-0}" = "1" ]; then payload_args+=(--require-signature); fi
node scripts/build-payload.mjs "${payload_args[@]}"
./node_modules/.bin/esbuild packages/desktop/src/patch-helper.ts \
  --bundle --platform=node --target=node22 --format=cjs --external:original-fs \
  --metafile="$staging/patch-helper.json" --outfile="$contents/Resources/patch-helper.cjs"
node --input-type=commonjs - "$staging/patch-helper.json" "$contents/Resources/Licenses" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const [, , metafile, licensesDir] = process.argv;
const inputs = Object.keys(JSON.parse(fs.readFileSync(metafile)).inputs);
const packageDirs = new Set();
for (const input of inputs.filter((file) => file.split('/').includes('node_modules'))) {
  let directory = path.dirname(input);
  while (!fs.existsSync(path.join(directory, 'package.json'))) {
    directory = path.dirname(directory);
  }
  packageDirs.add(directory);
}
for (const directory of packageDirs) {
  const { name, version } = JSON.parse(fs.readFileSync(path.join(directory, 'package.json')));
  for (const license of fs.readdirSync(directory).filter((file) => /^(licen[sc]e|notice|copying)(\.|$)/i.test(file))) {
    const filename = `${name.replace(/[\/@]/g, '_')}-${version}-${license}`;
    fs.copyFileSync(path.join(directory, license), path.join(licensesDir, filename));
  }
}
NODE

swiftc -O -parse-as-library -target "$swift_target" "$desktop/src/main.swift" "$desktop/src/GravMateMark.swift" -o "$contents/MacOS/GravMate"
codesign --force --sign "$identity" --identifier com.gravmate.desktop.node "$contents/Helpers/node"
codesign --force --sign "$identity" "$bundle_path"
codesign --verify --deep --strict "$bundle_path"

ln -s /Applications "$staging/image/Applications"
debug_suffix=""
if [[ "${GRAVMATE_DEBUG_BUILD:-0}" = "1" ]]; then
  debug_suffix="-debug"
fi
dmg="GravMate-${version}-macOS-${target_arch}${debug_suffix}.dmg"
hdiutil create -volname "GravMate" -srcfolder "$staging/image" -format ULMO "$staging/$dmg"
hdiutil verify "$staging/$dmg"
mv -f "$staging/$dmg" "$output_dir/$dmg"
printf '安装包 %s\n' "$output_dir/$dmg"
