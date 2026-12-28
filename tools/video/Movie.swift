import Foundation
import CoreMedia
import CoreVideo
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

let fps = 30
let rate = 48_000
let samplesPerFrame = rate / fps
let bgra = kCVPixelFormatType_32BGRA
let colorspace = CGColorSpace(name: CGColorSpace.sRGB)!
typealias Report = [String: Any]

struct Problem: LocalizedError {
    let errorDescription: String?
    init(_ text: String) { errorDescription = text }
}

struct Size: Equatable, CustomStringConvertible {
    let w: Int
    let h: Int
    static let hd = Size(w: 1280, h: 720)
    static let full = Size(w: 1920, h: 1080)
    var description: String { "\(w)x\(h)" }
    var supported: Bool { self == .full || self == .hd }
}

func readList(_ path: URL) throws -> [URL] {
    let text = try String(contentsOf: path, encoding: .utf8)
    let base = path.deletingLastPathComponent()
    let lines = text.split(whereSeparator: \.isNewline)
    let frames: [URL] = lines.enumerated().compactMap { i, entry in
        var name = String(entry)
        if i == 0 && name.hasPrefix("\u{FEFF}") { name.removeFirst() }
        guard !name.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
        return URL(fileURLWithPath: name, relativeTo: base).standardizedFileURL
    }
    guard !frames.isEmpty else { throw Problem("帧清单为空") }
    return frames
}

// Decode into a top-to-bottom BGRA buffer. Preserve the entire image, permitting
// 1080p to 720p downsampling but never stretching, cropping or upscaling.
func paint(_ path: URL, _ size: Size, _ dst: UnsafeMutableRawPointer, _ stride: Int) throws {
    guard let source = CGImageSourceCreateWithURL(path as CFURL, nil),
          let type = CGImageSourceGetType(source) as String?,
          type == UTType.jpeg.identifier || type == UTType.png.identifier,
          let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let width = props[kCGImagePropertyPixelWidth] as? Int,
          let height = props[kCGImagePropertyPixelHeight] as? Int else {
        throw Problem("无法读取 PNG 或 JPEG · \(path.path)")
    }
    let input = Size(w: width, h: height)
    guard input == size || (input == .full && size == .hd),
          (props[kCGImagePropertyOrientation] as? Int ?? 1) == 1 else {
        throw Problem("帧尺寸或方向不匹配 · \(input) → \(size) · \(path.path)")
    }
    let flags = CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
    guard let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
          let context = CGContext(data: dst, width: size.w, height: size.h, bitsPerComponent: 8,
              bytesPerRow: stride, space: colorspace, bitmapInfo: flags) else {
        throw Problem("帧解码失败 · \(path.path)")
    }
    let rect = CGRect(x: 0, y: 0, width: size.w, height: size.h)
    context.setFillColor(gray: 0, alpha: 1)
    context.fill(rect)
    context.interpolationQuality = .high
    context.draw(image, in: rect)
    guard CGImageSourceGetStatusAtIndex(source, 0) == .statusComplete else {
        throw Problem("图片数据不完整 · \(path.path)")
    }
}

struct Options {
    static let help = """
    arena-movie encode 帧清单.txt 输出.mp4 [--size 1920x1080|1280x720] [--bitrate 1000000…32000000] [--audio 音效.wav]
    arena-movie verify 输出.mp4 [--frames N] [--size 1920x1080|1280x720] [--require-audio] [--allow-silence] [--list 帧清单.txt]
    arena-movie verify 开场片.mp4 --opening   (1080p，24 帧/秒，24 秒，双声道 AAC)
    """
    let encode: Bool
    let file: URL
    var list: URL?
    var audio: URL?
    var size: Size?
    var bitrate: Int?
    var frames: Int?
    var requireAudio = false
    var allowSilence = false
    var opening = false

    init(_ args: [String]) throws {
        guard args.count >= 3, ["encode","verify"].contains(args[1]) else { throw Problem(Self.help) }
        var index = 2
        func next() throws -> String {
            guard index < args.count, !args[index].hasPrefix("--") else { throw Problem(Self.help) }
            defer { index += 1 }
            return args[index]
        }
        encode = args[1] == "encode"
        if encode { list = URL(fileURLWithPath: try next()) }
        file = URL(fileURLWithPath: try next())
        guard file.pathExtension.lowercased() == "mp4" else { throw Problem("请指定 .mp4 文件") }
        while index < args.count {
            let key = args[index]
            index += 1
            switch key {
            case "--size":
                switch try next() {
                case "1920x1080": size = .full
                case "1280x720": size = .hd
                default: throw Problem(Self.help)
                }
            case "--audio" where encode: audio = URL(fileURLWithPath: try next())
            case "--bitrate" where encode:
                guard let bits = Int(try next()), (1_000_000...32_000_000).contains(bits) else {
                    throw Problem("--bitrate 需填写 1000000 到 32000000 之间的整数，单位为 bit/s")
                }
                bitrate = bits
            case "--frames" where !encode:
                guard let n = Int(try next()), n > 0 else { throw Problem(Self.help) }
                frames = n
            case "--list" where !encode: list = URL(fileURLWithPath: try next())
            case "--opening" where !encode: opening = true
            case "--require-audio" where !encode: requireAudio = true
            case "--allow-silence" where !encode: allowSilence = true
            default: throw Problem("无效参数 \(key)\n\(Self.help)")
            }
        }
        if opening {
            guard !allowSilence, size == nil || size == .full, frames == nil || frames == 576 else {
                throw Problem("开场片需要 1920x1080、576 帧和有声的双声道音轨")
            }
            size = .full
            frames = 576
            requireAudio = true
        }
    }
}

@main
struct Movie {
    static func main() async {
        let args = CommandLine.arguments
        if args.count == 2 && ["--help","-h"].contains(args[1]) { print(Options.help); return }
        do {
            let options = try Options(args)
            let result: Report
            if options.encode { result = try encode(options) }
            else { result = try await verify(options) }
            let data = try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted,.sortedKeys,.withoutEscapingSlashes])
            print(String(decoding: data, as: UTF8.self))
        } catch {
            FileHandle.standardError.write(Data(("arena-movie · " + error.localizedDescription + "\n").utf8))
            exit(1)
        }
    }
}
