import AppKit

// Rasterize the supplied vector mark independently at each Retina scale.
let source = URL(fileURLWithPath: CommandLine.arguments[1])
let output = URL(fileURLWithPath: CommandLine.arguments[2])
guard let image = NSImage(contentsOf: source), image.isValid else {
    throw CocoaError(.fileReadCorruptFile)
}
for points in [16,32,128,256,512] {
    for scale in [1,2] {
        let width = points * scale
        guard let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: width,
              bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
              colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
              let context = NSGraphicsContext(bitmapImageRep: bitmap) else {
            throw CocoaError(.fileWriteUnknown)
        }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = context
        context.imageInterpolation = .high
        let margin = CGFloat(width) * 0.081
        image.draw(in: NSRect(x: 0, y: 0, width: width, height: width).insetBy(dx:margin,dy:margin),
                   from: .zero, operation: .copy, fraction: 1)
        NSGraphicsContext.restoreGraphicsState()
        guard let data = bitmap.representation(using: .png, properties: [:]),
              let center = bitmap.colorAt(x: width / 2, y: width / 2), center.alphaComponent > 0.9 else {
            throw CocoaError(.fileWriteUnknown)
        }
        let name = "icon_\(points)x\(points)" + (scale == 1 ? "" : "@2x") + ".png"
        try data.write(to: output.appendingPathComponent(name))
    }
}
