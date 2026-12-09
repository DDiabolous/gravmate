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
app_name="GravMate Dev.app"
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
  <key>CFBundleName</key><string>GravMate Dev</string>
  <key>CFBundleDisplayName</key><string>GravMate 开发助手</string>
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

# Reuse GravMate's native icon generator and overlay a crisp DEV badge
desktop="packages/desktop"
swiftc -O "$desktop/src/GravMateMark.swift" "$desktop/scripts/render-icons.swift" -o "$staging/render-icons"
"$staging/render-icons" "$staging"

cat > "$staging/add-dev-badge.swift" <<'SWIFT'
import AppKit
import CoreGraphics
import Foundation

guard CommandLine.arguments.count == 3 else {
    fputs("Usage: add-dev-badge <input.png> <output.png>\n", stderr)
    exit(1)
}
let inputURL = URL(fileURLWithPath: CommandLine.arguments[1])
let outputURL = URL(fileURLWithPath: CommandLine.arguments[2])

guard let srcImage = NSImage(contentsOf: inputURL),
      let cgImage = srcImage.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    fputs("Failed to load input image\n", stderr)
    exit(1)
}

let width = cgImage.width
let height = cgImage.height
let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: width,
    pixelsHigh: height,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
)!
rep.size = NSSize(width: width, height: height)

NSGraphicsContext.saveGraphicsState()
let nsCtx = NSGraphicsContext(bitmapImageRep: rep)!
NSGraphicsContext.current = nsCtx
let ctx = nsCtx.cgContext

// Draw base icon
ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))

// Draw DEV pill badge at bottom-right corner of the 1024x1024 macOS icon tile (100..924)
let badgeRect = CGRect(x: 472, y: 122, width: 428, height: 204)
let badgeRadius = badgeRect.height / 2
let badgePath = CGPath(roundedRect: badgeRect, cornerWidth: badgeRadius, cornerHeight: badgeRadius, transform: nil)

// Soft drop shadow
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 24, color: NSColor(calibratedRed: 0.08, green: 0.06, blue: 0.24, alpha: 0.38).cgColor)
ctx.addPath(badgePath)
ctx.setFillColor(NSColor(calibratedRed: 0.14, green: 0.13, blue: 0.38, alpha: 1).cgColor)
ctx.fillPath()
ctx.restoreGState()

// Deep indigo-violet gradient fill
ctx.saveGState()
ctx.addPath(badgePath)
ctx.clip()
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
let gradColors = [
    CGColor(colorSpace: cs, components: [0.27, 0.24, 0.78, 1])!,
    CGColor(colorSpace: cs, components: [0.13, 0.11, 0.36, 1])!,
] as CFArray
let grad = CGGradient(colorsSpace: cs, colors: gradColors, locations: [0, 1])!
ctx.drawLinearGradient(
    grad,
    start: CGPoint(x: badgeRect.midX, y: badgeRect.maxY),
    end: CGPoint(x: badgeRect.midX, y: badgeRect.minY),
    options: []
)
ctx.restoreGState()

// Crisp white border to separate from the icon body
ctx.saveGState()
ctx.addPath(badgePath)
ctx.setStrokeColor(NSColor.white.withAlphaComponent(0.95).cgColor)
ctx.setLineWidth(14)
ctx.strokePath()
ctx.restoreGState()

// Centered bold "DEV" label
let font = NSFont.systemFont(ofSize: 128, weight: .black)
let attrs: [NSAttributedString.Key: Any] = [
    .font: font,
    .foregroundColor: NSColor.white,
    .kern: 6.0,
]
let text = NSAttributedString(string: "DEV", attributes: attrs)
let textSize = text.size()
let textOrigin = CGPoint(
    x: badgeRect.midX - textSize.width / 2 + 2,
    y: badgeRect.midY - textSize.height / 2 - 2
)
text.draw(at: textOrigin)

NSGraphicsContext.restoreGraphicsState()

guard let pngData = rep.representation(using: .png, properties: [:]) else {
    fputs("Failed to encode PNG\n", stderr)
    exit(1)
}
try pngData.write(to: outputURL)
SWIFT

swiftc -O "$staging/add-dev-badge.swift" -o "$staging/add-dev-badge"
"$staging/add-dev-badge" "$staging/AppIconLight.png" "$staging/AppIconDev.png"

iconset="$staging/AppIcon.iconset"
mkdir -p "$iconset"
for size in 16 32 128 256 512; do
  retina_size=$((size * 2))
  sips -z "$size" "$size" "$staging/AppIconDev.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  sips -z "$retina_size" "$retina_size" "$staging/AppIconDev.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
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
