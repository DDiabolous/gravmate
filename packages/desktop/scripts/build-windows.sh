#!/bin/bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../../.."

arch="${1:-x64}"
if ! command -v makensis >/dev/null 2>&1; then
  echo "缺少 makensis（NSIS 打包工具），请先运行：brew install makensis" >&2
  exit 1
fi

version="$(node -p 'require("./package.json").version')"
output_dir="$PWD/.tmp/desktop-dist/GravMate-${version}"
mkdir -p "$PWD/.tmp" "$output_dir"

case "$arch" in
  x64)
    if ! command -v x86_64-w64-mingw32-g++ >/dev/null 2>&1 || ! command -v x86_64-w64-mingw32-windres >/dev/null 2>&1; then
      echo "缺少 mingw-w64 交叉编译工具链，请先运行：brew install mingw-w64" >&2
      exit 1
    fi
    win_cxx="x86_64-w64-mingw32-g++"
    win_windres="x86_64-w64-mingw32-windres"
    win_strip="x86_64-w64-mingw32-strip"
    win_static_flags=(-static -static-libgcc -static-libstdc++)
    node_release="node-v24.22.0-win-x64"
    node_sha="f9683a19877e12a9b167305c8db71040d812876359de21f0d2e97c3f321f80c3"
    ;;
  arm64)
    llvm_mingw_tag="20261202"
    llvm_mingw_name="llvm-mingw-${llvm_mingw_tag}-ucrt-macos-universal"
    llvm_mingw_sha="cbf33e0d169989c45f250c01e22f6db85471def1c53474a9b408419de2f2e4fa"
    llvm_mingw_dir="$PWD/.tmp/${llvm_mingw_name}"
    if command -v aarch64-w64-mingw32-clang++ >/dev/null 2>&1 && command -v aarch64-w64-mingw32-windres >/dev/null 2>&1; then
      win_cxx="$(command -v aarch64-w64-mingw32-clang++)"
      win_windres="$(command -v aarch64-w64-mingw32-windres)"
      win_strip="$(command -v aarch64-w64-mingw32-strip)"
    else
      if [[ ! -x "$llvm_mingw_dir/bin/aarch64-w64-mingw32-clang++" ]]; then
        if [[ "$(uname -s)" != Darwin ]]; then
          echo "缺少 aarch64-w64-mingw32-clang++（llvm-mingw 工具链）" >&2
          exit 1
        fi
        llvm_archive="$PWD/.tmp/${llvm_mingw_name}.tar.xz"
        if [[ ! -f "$llvm_archive" ]]; then
          echo "正在下载 llvm-mingw ARM64 交叉编译工具链 (${llvm_mingw_name})..."
          curl --fail --location --silent --show-error --retry 2 \
            "https://github.com/mstorsjo/llvm-mingw/releases/download/${llvm_mingw_tag}/${llvm_mingw_name}.tar.xz" \
            -o "${llvm_archive}.part"
          printf '%s  %s\n' "$llvm_mingw_sha" "${llvm_archive}.part" | shasum -a 256 -c -
          mv "${llvm_archive}.part" "$llvm_archive"
        else
          printf '%s  %s\n' "$llvm_mingw_sha" "$llvm_archive" | shasum -a 256 -c -
        fi
        rm -rf "$llvm_mingw_dir"
        tar -xJf "$llvm_archive" -C "$PWD/.tmp"
      fi
      win_cxx="$llvm_mingw_dir/bin/aarch64-w64-mingw32-clang++"
      win_windres="$llvm_mingw_dir/bin/aarch64-w64-mingw32-windres"
      win_strip="$llvm_mingw_dir/bin/aarch64-w64-mingw32-strip"
    fi
    win_static_flags=(-static)
    node_release="node-v24.22.0-win-arm64"
    node_sha="3a5c209a5bc59e65b3bc0fa13ed5e166a26bd3d55332847f498b76b037408d61"
    ;;
  *)
    echo "不支持的 Windows 架构: $arch（仅支持 x64 / arm64）" >&2
    exit 1
    ;;
esac

node_archive="$PWD/.tmp/${node_release}.zip"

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
"$win_windres" -I "$icon_dir" "$icon_dir/gravmate.rc" -O coff -o "$icon_dir/gravmate.res"

pkg_root="$staging/GravMate-Windows-${arch}"
mkdir -p "$pkg_root/runtime" "$pkg_root/resources/licenses"

win_display_version="$version"
if [[ "${GRAVMATE_DEBUG_BUILD:-0}" = "1" ]]; then
  win_display_version="${version} debug"
fi

"$win_cxx" -std=c++17 -O2 -Wall \
  "-DGRAVMATE_VERSION=L\"$win_display_version\"" \
  packages/desktop/src/win/gravmate.cpp "$icon_dir/gravmate.res" \
  -mwindows -municode "${win_static_flags[@]}" \
  -lcomctl32 -lshell32 -lole32 -luuid -lgdiplus -ldwmapi \
  -o "$pkg_root/GravMate.exe"
"$win_strip" "$pkg_root/GravMate.exe"

# 3. Bundle Node.js runtime, runtime.js, patch-helper & CLI
unzip -q -j "$node_archive" "${node_release}/node.exe" -d "$pkg_root/runtime"
unzip -q -j "$node_archive" "${node_release}/LICENSE" -d "$pkg_root/resources/licenses"
mv "$pkg_root/resources/licenses/LICENSE" "$pkg_root/resources/licenses/Node.js.txt"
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

cp packages/desktop/scripts/win/GravMate-CLI.bat "$pkg_root/GravMate-CLI.bat"

cat > "$pkg_root/README.txt" <<EOF
GravMate v${version} - Antigravity 伴侣 Windows 版（免安装 Node.js）

使用方法：
1. 请先保存 Antigravity 中的工作。安装或卸载补丁前会检查写入权限，准备好文件后再退出运行中的 Antigravity。
2. 双击「GravMate.exe」打开原生图形界面管理器，点击「安装补丁」即可。
   - 如 Antigravity 安装在 Program Files 下遇到权限不足，可选择「以管理员身份重新启动」，确认 Windows 提示后重试。
   - 如需命令行操作，也可使用 GravMate-CLI.bat（例如：GravMate-CLI.bat apply）。
3. 点击窗口右上角的 × 后，GravMate 会在系统托盘继续运行。点击托盘图标可打开快捷菜单，选择「打开主界面」或「退出 GravMate」。
   - 更新或卸载 GravMate 前，请先通过托盘菜单选择「退出管理器」。
EOF

# 4. Pack single-file NSIS Setup.exe installer
debug_suffix=""
if [[ "${GRAVMATE_DEBUG_BUILD:-0}" = "1" ]]; then
  debug_suffix="-debug"
fi
setup_name="GravMate-${version}-Windows-${arch}-Setup${debug_suffix}.exe"
rm -f "$output_dir/$setup_name"
makensis -V2 \
  -DAPP_VERSION="$version" \
  -DSTAGE_DIR="$pkg_root" \
  -DOUT_FILE="$output_dir/$setup_name" \
  -DICON_FILE="$icon_dir/gravmate.ico" \
  packages/desktop/scripts/win/installer.nsi
printf 'Windows (%s) 安装包 %s\n' "$arch" "$output_dir/$setup_name"
