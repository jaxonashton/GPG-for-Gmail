// Draws the DMG window background and the disk (volume) icon.
//   swiftc scripts/dmg-art.swift -o dmg_art && ./dmg_art <out-dir> <app-icon.png> [tagline instruction tip footer]
// Output: <out-dir>/background.png (660x420 pt at 2x) and <out-dir>/VolumeIcon.iconset
import AppKit

let args = CommandLine.arguments
guard args.count >= 3 else { print("usage: dmg_art <out-dir> <app-icon.png>"); exit(1) }
// The words under the icons; the defaults are for the Safari app.
func word(_ i: Int, _ fallback: String) -> String { args.count > i ? args[i] : fallback }
let out = URL(fileURLWithPath: args[1])
let appIcon = NSImage(contentsOfFile: args[2])!
try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)

func png(_ rep: NSBitmapImageRep, _ url: URL) {
    try! rep.representation(using: .png, properties: [:])!.write(to: url)
}
func rep(_ w: Int, _ h: Int, points: NSSize? = nil, _ draw: () -> Void) -> NSBitmapImageRep {
    let r = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4,
                             hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    if let p = points { r.size = p }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: r)
    draw()
    NSGraphicsContext.restoreGraphicsState()
    return r
}
func color(_ hex: UInt32, _ a: CGFloat = 1) -> NSColor {
    NSColor(srgbRed: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: a)
}
func text(_ s: String, size: CGFloat, weight: NSFont.Weight, _ c: NSColor, centerX: CGFloat? = nil, x: CGFloat = 0, topY: CGFloat, rightX: CGFloat? = nil, H: CGFloat, kern: CGFloat = 0) {
    let f = NSFont.systemFont(ofSize: size, weight: weight)
    let a: [NSAttributedString.Key: Any] = [.font: f, .foregroundColor: c, .kern: kern]
    let str = NSAttributedString(string: s, attributes: a)
    let sz = str.size()
    var px = x
    if let cx = centerX { px = cx - sz.width / 2 }
    if let rx = rightX { px = rx - sz.width }
    str.draw(at: NSPoint(x: px, y: H - topY - sz.height))
}

// ---------- Background: 660 x 420 points, drawn at 2x ----------
let W: CGFloat = 660, H: CGFloat = 420, S: CGFloat = 2
let bg = rep(Int(W * S), Int(H * S), points: NSSize(width: W, height: H)) {
    // the rep's point size already maps points to its 2x pixels, so no extra scaling here
    color(0x0C0B11).setFill(); NSRect(x: 0, y: 0, width: W, height: H).fill()
    // soft glows in the website's colors: violet top right and behind the app, magenta and cyan low
    func glow(_ cx: CGFloat, _ cy: CGFloat, _ r: CGFloat, _ c: NSColor) {
        let g = NSGradient(colors: [c, c.withAlphaComponent(0)])!
        g.draw(fromCenter: NSPoint(x: cx, y: H - cy), radius: 0, toCenter: NSPoint(x: cx, y: H - cy), radius: r, options: [])
    }
    glow(560, 40, 330, color(0x8A7BFF, 0.34))
    glow(170, 205, 230, color(0x3A3BC4, 0.42))
    glow(40, 400, 260, color(0x19D9FF, 0.10))
    glow(640, 410, 250, color(0xE43FD8, 0.12))
    // header: app icon + wordmark, tagline right
    let logo = NSRect(x: 34, y: H - 34 - 44, width: 44, height: 44)
    appIcon.draw(in: logo)
    text("GPG for Gmail", size: 30, weight: .heavy, color(0xF2F1EE), x: 90, topY: 34, H: H, kern: -0.6)
    text(word(3, "Read encrypted email in Safari."), size: 14, weight: .semibold, color(0xFFFFFF, 0.62), topY: 44, rightX: W - 34, H: H)
    // chevrons between the icons, cyan to magenta
    let cols: [NSColor] = [color(0x19D9FF, 0.6), color(0x8A7BFF, 0.85), color(0xE43FD8, 1.0)]
    for (i, c) in cols.enumerated() {
        let x = 292 + CGFloat(i) * 26, cy = H - 200
        let p = NSBezierPath()
        p.move(to: NSPoint(x: x, y: cy + 22)); p.line(to: NSPoint(x: x + 17, y: cy)); p.line(to: NSPoint(x: x, y: cy - 22))
        p.lineWidth = 7; p.lineCapStyle = .round; p.lineJoinStyle = .round
        c.setStroke(); p.stroke()
    }
    // label pills under each icon (Finder draws the names on top of them)
    for cx in [170.0, 490.0] {
        let r = NSRect(x: cx - 78, y: H - 283 - 13, width: 156, height: 26)
        color(0xFFFFFF, 0.52).setFill()
        NSBezierPath(roundedRect: r, xRadius: 13, yRadius: 13).fill()
    }
    // instructions and disclaimer
    text(word(4, "Drag GPGmail into Applications to install."), size: 20, weight: .bold, .white, centerX: W / 2, topY: 322, H: H, kern: -0.2)
    text(word(5, "First open on a new Mac: System Settings \u{203A} Privacy & Security \u{203A} Open Anyway."), size: 12.5, weight: .medium, color(0xFFFFFF, 0.62), centerX: W / 2, topY: 353, H: H)
    text(word(6, "Free and open source. Not affiliated with Google or Apple."), size: 11.5, weight: .regular, color(0xFFFFFF, 0.40), centerX: W / 2, topY: 383, H: H)
}
png(bg, out.appendingPathComponent("background.png"))

// ---------- Volume icon: a small drive with the app tile on top ----------
func driveIcon(_ px: Int) -> NSBitmapImageRep {
    rep(px, px) {
        let s = CGFloat(px) / 1024
        let ctx = NSGraphicsContext.current!.cgContext
        ctx.scaleBy(x: s, y: s)
        // base slab
        let slab = NSRect(x: 112, y: 150, width: 800, height: 150)
        ctx.saveGState()
        ctx.setShadow(offset: CGSize(width: 0, height: -14), blur: 30, color: NSColor.black.withAlphaComponent(0.35).cgColor)
        let sg = NSGradient(colors: [color(0xF2F2F6), color(0xB9B9C4)])!
        let sp = NSBezierPath(roundedRect: slab, xRadius: 75, yRadius: 75)
        sg.draw(in: sp, angle: -90)
        ctx.restoreGState()
        color(0xE43FD8).setFill()
        NSBezierPath(ovalIn: NSRect(x: 790, y: 205, width: 40, height: 40)).fill()
        // tile (the app icon) standing on the slab
        let tile = NSRect(x: 172, y: 262, width: 680, height: 680)
        ctx.saveGState()
        ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 24, color: NSColor.black.withAlphaComponent(0.4).cgColor)
        appIcon.draw(in: tile)
        ctx.restoreGState()
    }
}
let iconset = out.appendingPathComponent("VolumeIcon.iconset")
try? FileManager.default.createDirectory(at: iconset, withIntermediateDirectories: true)
for (name, px) in [("icon_16x16", 16), ("icon_16x16@2x", 32), ("icon_32x32", 32), ("icon_32x32@2x", 64), ("icon_128x128", 128),
                   ("icon_128x128@2x", 256), ("icon_256x256", 256), ("icon_256x256@2x", 512), ("icon_512x512", 512), ("icon_512x512@2x", 1024)] {
    png(driveIcon(px), iconset.appendingPathComponent("\(name).png"))
}
print("ok")
