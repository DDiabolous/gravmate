#!/bin/bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."

version="$(node -p 'require("./package.json").version')"
arch="${1:-x64}"
output_dir="$PWD/.tmp/desktop-dist/GravMate-${version}"
case "$arch" in
  x64)
    node_release="node-v24.22.0-linux-x64"
    node_sha="cc2f601cee82d9a5a233302fe307abc600727035fd7d2c3a3571755989e95008"
    ;;
  arm64)
    node_release="node-v24.22.0-linux-arm64"
    node_sha="fef00bb4d36e1c50104a9775a10359beee98f162b4104dd12472c75065c6a143"
    ;;
  *)
    echo "不支持的 Linux 架构: $arch（仅支持 x64 / arm64）" >&2
    exit 1
    ;;
esac
node_archive="$PWD/.tmp/${node_release}.tar.xz"

mkdir -p "$PWD/.tmp" "$output_dir"
staging="$(mktemp -d "$PWD/.tmp/linux-build.XXXXXX")"
trap 'rm -rf "$staging"' EXIT

if [[ ! -f "$node_archive" ]]; then
  curl --fail --location --silent --show-error --retry 2 \
    "https://nodejs.org/dist/v24.22.0/${node_release}.tar.xz" -o "$staging/node.tar.xz"
  printf '%s  %s\n' "$node_sha" "$staging/node.tar.xz" | shasum -a 256 -c -
  mv "$staging/node.tar.xz" "$node_archive"
fi
printf '%s  %s\n' "$node_sha" "$node_archive" | shasum -a 256 -c -

pkg_root="$staging/GravMate-Linux-${arch}"
mkdir -p "$pkg_root/runtime" "$pkg_root/resources/licenses"

tar -xJf "$node_archive" -C "$staging" "${node_release}/bin/node" "${node_release}/LICENSE"
cp "$staging/${node_release}/bin/node" "$pkg_root/runtime/node"
chmod +x "$pkg_root/runtime/node"
cp "$staging/${node_release}/LICENSE" "$pkg_root/resources/licenses/Node.js.txt"
cp LICENSE "$pkg_root/resources/licenses/GravMate-LICENSE.txt"
cp NOTICE "$pkg_root/resources/licenses/GravMate-NOTICE.txt"

npm run build:runtime
# Signed baseline payload (runtime + locales); the cloud updater layers newer payloads on top of it.
npm run build:locales
payload_args=(--baseline --out-baseline-in-place --out "$pkg_root/resources/baseline")
if [ "${GRAVMATE_RELEASE_BUILD:-0}" = "1" ]; then payload_args+=(--require-signature); fi
node scripts/build-payload.mjs "${payload_args[@]}"

./node_modules/.bin/esbuild packages/desktop/src/patch-helper.ts \
  --bundle --platform=node --target=node22 --format=cjs --external:original-fs \
  --outfile="$pkg_root/resources/patch-helper.cjs"

./node_modules/.bin/esbuild packages/cli/src/index.ts \
  --bundle --platform=node --target=node22 --format=esm --external:original-fs \
  --banner:js="import { createRequire as __haCreateRequire } from 'node:module'; const require = __haCreateRequire(import.meta.url);" \
  --outfile="$pkg_root/resources/cli.mjs"

cp packages/desktop/scripts/linux/gravmate-gui.sh "$pkg_root/gravmate.sh"
chmod +x "$pkg_root/gravmate.sh"

cat > "$pkg_root/GravMate.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=GravMate
Comment=Multilingual localization, themes, pet companion & usage analytics for Antigravity 2.0
Exec=sh -c '"$(dirname "$1")/gravmate.sh"' _ %k
Terminal=false
Categories=Utility;Development;
EOF
chmod +x "$pkg_root/GravMate.desktop"

cat > "$pkg_root/README.txt" <<EOF
GravMate v${version} - Antigravity 伴侣 Linux 便携版（免安装 Node.js）

使用方法：
1. 解压本压缩包到任意目录（例如 ~/Applications/GravMate-Linux-${arch}）。
2. 完全退出 Antigravity。
3. 运行 ./gravmate.sh（桌面环境安装了 zenity 时自动弹出图形窗口，否则进入交互终端菜单）。
4. 也可以直接当 CLI 使用：./gravmate.sh apply / ./gravmate.sh status / ./gravmate.sh restore
EOF

debug_suffix=""
if [[ "${GRAVMATE_DEBUG_BUILD:-0}" = "1" ]]; then
  debug_suffix="-debug"
  touch "$pkg_root/resources/debug-build"
fi
tar_name="GravMate-${version}-Linux-${arch}${debug_suffix}.tar.xz"
tar -cJf "$output_dir/$tar_name" -C "$staging" "GravMate-Linux-${arch}"
tar -tJf "$output_dir/$tar_name" >/dev/null
printf 'Linux (%s) 安装包 %s\n' "$arch" "$output_dir/$tar_name"
