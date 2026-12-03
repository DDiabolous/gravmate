import CoreGraphics

enum GravMateMark {
    static func silhouette(in bounds: CGRect) -> CGPath {
        func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: bounds.minX + x * bounds.width, y: bounds.minY + y * bounds.height)
        }

        let p = CGMutablePath()
        // Start at center of forehead crown
        p.move(to: pt(0.50, 0.76))
        // Crown to left ear inner slope
        p.addCurve(to: pt(0.35, 0.78), control1: pt(0.44, 0.76), control2: pt(0.39, 0.77))
        // Left ear outer apex (softly rounded cat ear)
        p.addCurve(to: pt(0.15, 0.95), control1: pt(0.28, 0.88), control2: pt(0.21, 0.96))
        p.addCurve(to: pt(0.08, 0.62), control1: pt(0.09, 0.94), control2: pt(0.07, 0.78))
        // Left cheek down to rounded chin
        p.addCurve(to: pt(0.50, 0.06), control1: pt(0.06, 0.30), control2: pt(0.22, 0.06))
        // Chin up right cheek
        p.addCurve(to: pt(0.92, 0.62), control1: pt(0.78, 0.06), control2: pt(0.94, 0.30))
        // Right ear outer apex (mirror)
        p.addCurve(to: pt(0.85, 0.95), control1: pt(0.93, 0.78), control2: pt(0.91, 0.94))
        p.addCurve(to: pt(0.65, 0.78), control1: pt(0.79, 0.96), control2: pt(0.72, 0.88))
        // Back to forehead crown
        p.addCurve(to: pt(0.50, 0.76), control1: pt(0.61, 0.77), control2: pt(0.56, 0.76))
        p.closeSubpath()
        return p
    }

    static func innerEars(in bounds: CGRect) -> [CGPath] {
        func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: bounds.minX + x * bounds.width, y: bounds.minY + y * bounds.height)
        }

        let left = CGMutablePath()
        left.move(to: pt(0.18, 0.85))
        left.addCurve(to: pt(0.14, 0.66), control1: pt(0.14, 0.80), control2: pt(0.13, 0.72))
        left.addCurve(to: pt(0.29, 0.73), control1: pt(0.18, 0.68), control2: pt(0.24, 0.70))
        left.addCurve(to: pt(0.18, 0.85), control1: pt(0.26, 0.79), control2: pt(0.22, 0.84))
        left.closeSubpath()

        let right = CGMutablePath()
        right.move(to: pt(0.82, 0.85))
        right.addCurve(to: pt(0.86, 0.66), control1: pt(0.86, 0.80), control2: pt(0.87, 0.72))
        right.addCurve(to: pt(0.71, 0.73), control1: pt(0.82, 0.68), control2: pt(0.76, 0.70))
        right.addCurve(to: pt(0.82, 0.85), control1: pt(0.74, 0.79), control2: pt(0.78, 0.84))
        right.closeSubpath()

        return [left, right]
    }

    static func fourPointStar(center: CGPoint, rx: CGFloat, ry: CGFloat, waist: CGFloat = 0.22) -> CGPath {
        let p = CGMutablePath()
        let top = CGPoint(x: center.x, y: center.y + ry)
        let right = CGPoint(x: center.x + rx, y: center.y)
        let bottom = CGPoint(x: center.x, y: center.y - ry)
        let left = CGPoint(x: center.x - rx, y: center.y)

        p.move(to: top)
        p.addQuadCurve(to: right, control: CGPoint(x: center.x + rx * waist, y: center.y + ry * waist))
        p.addQuadCurve(to: bottom, control: CGPoint(x: center.x + rx * waist, y: center.y - ry * waist))
        p.addQuadCurve(to: left, control: CGPoint(x: center.x - rx * waist, y: center.y - ry * waist))
        p.addQuadCurve(to: top, control: CGPoint(x: center.x - rx * waist, y: center.y + ry * waist))
        p.closeSubpath()
        return p
    }

    static func centerStar(in bounds: CGRect) -> CGPath {
        let center = CGPoint(
            x: bounds.minX + bounds.width * 0.50,
            y: bounds.minY + bounds.height * 0.42
        )
        return fourPointStar(center: center, rx: bounds.width * 0.22, ry: bounds.height * 0.24, waist: 0.20)
    }

    static func companionStar(in bounds: CGRect) -> CGPath {
        let center = CGPoint(
            x: bounds.minX + bounds.width * 0.74,
            y: bounds.minY + bounds.height * 0.55
        )
        return fourPointStar(center: center, rx: bounds.width * 0.058, ry: bounds.height * 0.064, waist: 0.24)
    }

    /// Combined path for monochrome template icons (cat silhouette with punched-out center 4-point star)
    static func templatePath(in bounds: CGRect) -> CGPath {
        let combined = CGMutablePath()
        combined.addPath(silhouette(in: bounds))
        combined.addPath(centerStar(in: bounds))
        return combined
    }
}
