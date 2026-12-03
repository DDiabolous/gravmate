import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

private let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!
private let canvas = CGRect(x: 0, y: 0, width: 1024, height: 1024)
private let tile = canvas.insetBy(dx: 100, dy: 100)
private let markBounds = canvas.insetBy(dx: 204, dy: 244)

private struct Palette {
    let name: String
    let top: UInt32
    let bottom: UInt32
    let rim: UInt32
    let catColors: [UInt32]
    let innerEar: UInt32
    let innerEarAlpha: CGFloat
    let starTop: UInt32
    let starBottom: UInt32
    let starGlow: UInt32

    static let light = Palette(
        name: "Light",
        top: 0xFDFBFF,
        bottom: 0xEFE7FF,
        rim: 0xDDD1FA,
        catColors: [0x6D7BFF, 0xA86BFF, 0xEC6AC8],
        innerEar: 0xFFE4F4,
        innerEarAlpha: 0.78,
        starTop: 0xFFF9DC,
        starBottom: 0xF5B951,
        starGlow: 0xF5B951
    )
    static let dark = Palette(
        name: "Dark",
        top: 0x241F52,
        bottom: 0x110E2B,
        rim: 0x493E8A,
        catColors: [0x8FA2FF, 0xCE8EFF, 0xF886DC],
        innerEar: 0x2A1F5D,
        innerEarAlpha: 0.45,
        starTop: 0xFFFFFF,
        starBottom: 0xFCD34D,
        starGlow: 0xFCD34D
    )
}

private func color(_ hex: UInt32, alpha: CGFloat = 1) -> CGColor {
    CGColor(
        colorSpace: colorSpace,
        components: [
            CGFloat((hex >> 16) & 255) / 255,
            CGFloat((hex >> 8) & 255) / 255,
            CGFloat(hex & 255) / 255,
            alpha
        ]
    )!
}

private func gradient(
    _ context: CGContext, in path: CGPath, colors: [UInt32], locations: [CGFloat],
    from start: CGPoint, to end: CGPoint
) {
    context.saveGState()
    context.addPath(path)
    context.clip()
    let fill = CGGradient(colorsSpace: colorSpace, colors: colors.map { color($0) } as CFArray, locations: locations)!
    context.drawLinearGradient(fill, start: start, end: end, options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    context.restoreGState()
}

private func render(_ palette: Palette, withTile: Bool, to destination: URL) throws {
    let context = CGContext(
        data: nil, width: Int(canvas.width), height: Int(canvas.height), bitsPerComponent: 8,
        bytesPerRow: 0, space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!

    if withTile {
        let tilePath = CGPath(roundedRect: tile, cornerWidth: 188, cornerHeight: 188, transform: nil)
        gradient(
            context, in: tilePath, colors: [palette.top, palette.bottom], locations: [0, 1],
            from: CGPoint(x: tile.midX, y: tile.maxY), to: CGPoint(x: tile.midX, y: tile.minY)
        )
        let rim = tile.insetBy(dx: 1.5, dy: 1.5)
        context.addPath(CGPath(roundedRect: rim, cornerWidth: 187, cornerHeight: 187, transform: nil))
        context.setStrokeColor(color(palette.rim))
        context.setLineWidth(3)
        context.strokePath()
    }

    // Main geometric cat-ear silhouette with Starlight gradient
    let catPath = GravMateMark.silhouette(in: markBounds)
    context.saveGState()
    context.setShadow(offset: CGSize(width: 0, height: -10), blur: 28, color: color(0x6D4AFF, alpha: 0.24))
    context.addPath(catPath)
    context.setFillColor(color(palette.catColors[1]))
    context.fillPath()
    context.restoreGState()

    gradient(
        context, in: catPath, colors: palette.catColors, locations: [0, 0.52, 1],
        from: CGPoint(x: markBounds.minX, y: markBounds.maxY),
        to: CGPoint(x: markBounds.maxX, y: markBounds.minY)
    )

    // Delicate inner-ear accents
    context.saveGState()
    context.setFillColor(color(palette.innerEar, alpha: palette.innerEarAlpha))
    for ear in GravMateMark.innerEars(in: markBounds) {
        context.addPath(ear)
        context.fillPath()
    }
    context.restoreGState()

    // Radiant center 4-point star + companion micro-star
    let starPath = GravMateMark.centerStar(in: markBounds)
    context.saveGState()
    context.setShadow(offset: .zero, blur: 22, color: color(palette.starGlow, alpha: 0.65))
    context.addPath(starPath)
    context.setFillColor(color(palette.starTop))
    context.fillPath()
    context.restoreGState()

    gradient(
        context, in: starPath, colors: [palette.starTop, palette.starBottom], locations: [0, 1],
        from: CGPoint(x: markBounds.midX, y: markBounds.midY + markBounds.height * 0.20),
        to: CGPoint(x: markBounds.midX, y: markBounds.midY - markBounds.height * 0.24)
    )

    let miniStar = GravMateMark.companionStar(in: markBounds)
    context.saveGState()
    context.setFillColor(color(palette.starTop, alpha: 0.92))
    context.addPath(miniStar)
    context.fillPath()
    context.restoreGState()

    let image = context.makeImage()!
    guard let output = CGImageDestinationCreateWithURL(destination as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        throw CocoaError(.fileWriteUnknown)
    }
    CGImageDestinationAddImage(output, image, nil)
    guard CGImageDestinationFinalize(output) else { throw CocoaError(.fileWriteUnknown) }
}

@main
private struct RenderIcons {
    static func main() throws {
        let directory = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        for palette in [Palette.light, .dark] {
            try render(palette, withTile: true, to: directory.appendingPathComponent("AppIcon\(palette.name).png"))
            try render(palette, withTile: false, to: directory.appendingPathComponent("Mark\(palette.name).png"))
        }
    }
}
