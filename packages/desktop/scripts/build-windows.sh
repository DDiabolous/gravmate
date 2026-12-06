#!/bin/bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."

if ! command -v x86_64-w64-mingw32-g++ >/dev/null 2>&1 || ! command -v x86_64-w64-mingw32-windres >/dev/null 2>&1; then
  echo "缺少 mingw-w64 交叉编译工具链，请先运行：brew install mingw-w64" >&2
  exit 1
fi
if ! command -v makensis >/dev/null 2>&1; then
  echo "缺少 makensis（NSIS 打包工具），请先运行：brew install makensis" >&2
  exit 1
fi

version="$(node -p 'require("./package.json").version')"
output_dir="$PWD/.tmp/desktop-dist"
node_release="node-v24.22.0-win-x64"
node_sha="f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3"
node_archive="$PWD/.tmp/${node_release}.zip"

mkdir -p "$PWD/.tmp" "$output_dir"
staging="$(mktemp -d "$PWD/.tmp/win-build.XXXXXX")"
trap 'rm -rf "$staging"' EXIT

if [[ ! -f "$node_archive" ]]; then
  curl --fail --location --silent --show-error --retry 2 \
    "https://nodejs.org/dist/v24.22.0/${node_release}.zip" -o "$staging/node.zip"
  printf '%s  %s\n' "$node_sha" "$staging/node.zip" | shasum -a 256 -c -
  mv "$staging/node.zip" "$node_archive"
fi
printf '%s  %s\n' "$node_sha" "$node_archive" | shasum -a 256 -c -

# 1. Generate multi-resolution Windows .ico from GravMate icon
icon_dir="$staging/icon"
mkdir -p "$icon_dir"
base_icon="$PWD/docs/images/logo-light.png"
if [[ ! -f "$base_icon" ]]; then
  swiftc -parse-as-library packages/desktop/src/GravMateMark.swift packages/desktop/scripts/render-icons.swift -o "$icon_dir/render-icons"
  "$icon_dir/render-icons" "$icon_dir"
  base_icon="$icon_dir/AppIconLight.png"
fi
for sz in 16 32 48 256; do
  sips -z "$sz" "$sz" "$base_icon" --out "$icon_dir/icon-${sz}.png" >/dev/null
done
python3 packages/desktop/scripts/win/make-ico.py \
  "$icon_dir/gravmate.ico" \
  "$icon_dir/icon-16.png" \
  "$icon_dir/icon-32.png" \
  "$icon_dir/icon-48.png" \
  "$icon_dir/icon-256.png"

# 2. Cross-compile native Win32 GUI GravMate.exe with embedded icon & HiDPI manifest
cp packages/desktop/src/win/gravmate.rc "$icon_dir/gravmate.rc"
cp packages/desktop/src/win/gravmate.manifest "$icon_dir/gravmate.manifest"
x86_64-w64-mingw32-windres -I "$icon_dir" "$icon_dir/gravmate.rc" -O coff -o "$icon_dir/gravmate.res"

pkg_root="$staging/GravMate-Windows-x64"
mkdir -p "$pkg_root/runtime" "$pkg_root/resources/licenses"

x86_64-w64-mingw32-g++ -std=c++17 -O2 -Wall \
  "-DGRAVMATE_VERSION=L\"$version\"" \
  packages/desktop/src/win/gravmate.cpp "$icon_dir/gravmate.res" \
  -mwindows -municode -static -static-libgcc -static-libstdc++ \
  -lcomctl32 -lshell32 -lole32 -luuid \
  -o "$pkg_root/GravMate.exe"
x86_64-w64-mingw32-strip "$pkg_root/GravMate.exe"

# 3. Bundle Node.js runtime, runtime.js, patch-helper & CLI
unzip -q -j "$node_archive" "${node_release}/node.exe" -d "$pkg_root/runtime"
unzip -q -j "$node_archive" "${node_release}/LICENSE" -d "$pkg_root/resources/licenses"
mv "$pkg_root/resources/licenses/LICENSE" "$pkg_root/resources/licenses/Node.js.txt"
cp LICENSE "$pkg_root/resources/licenses/GravMate-LICENSE.txt"
cp NOTICE "$pkg_root/resources/licenses/GravMate-NOTICE.txt"

npm run build:runtime
cp packages/runtime/dist/runtime.js "$pkg_root/resources/runtime.js"

./node_modules/.bin/esbuild packages/desktop/src/patch-helper.ts \
  --bundle --platform=node --target=node22 --format=cjs --external:original-fs \
  --outfile="$pkg_root/resources/patch-helper.cjs"

./node_modules/.bin/esbuild packages/cli/src/index.ts \
  --bundle --platform=node --target=node22 --format=esm --external:original-fs \
  --banner:js="import { createRequire as __haCreateRequire } from 'node:module'; const require = __haCreateRequire(import.meta.url);" \
  --outfile="$pkg_root/resources/cli.mjs"

cp packages/desktop/scripts/win/GravMate-CLI.bat "$pkg_root/GravMate-CLI.bat"

cat > "$pkg_root/README.txt" <<EOF
GravMate v${version} - Antigravity 伴侣 Windows 版（免安装 Node.js）

使用方法：
1. 完全退出 Antigravity。
2. 双击「GravMate.exe」打开原生图形界面管理器，点击「应用插件」即可。
   - 如 Antigravity 安装在 Program Files 下遇到权限不足，请右键 GravMate.exe 选择「以管理员身份运行」。
   - 如需命令行操作，也可使用 GravMate-CLI.bat（例如：GravMate-CLI.bat apply）。
3. 点击窗口右上角的 × 后，GravMate 会在系统托盘继续运行。左键点击托盘图标可打开面板，右键菜单提供常用操作和「退出管理器」。
   - 更新或卸载 GravMate 前，请先通过托盘菜单选择「退出管理器」。
EOF

# 4. Pack single-file NSIS Setup.exe installer
setup_name="GravMate-${version}-Windows-x64-Setup.exe"
rm -f "$output_dir/$setup_name"
makensis -V2 \
  -DAPP_VERSION="$version" \
  -DSTAGE_DIR="$pkg_root" \
  -DOUT_FILE="$output_dir/$setup_name" \
  -DICON_FILE="$icon_dir/gravmate.ico" \
  packages/desktop/scripts/win/installer.nsi
printf 'Windows 安装包 %s\n' "$output_dir/$setup_name"
