// Build on macOS with swiftc -O LongFixture.swift -o /tmp/LongFixture
// Run: /tmp/LongFixture /tmp/clock.mp4. Refuses to replace an existing file.
// No capture, external assets or sound. A 13-bit row records each frame's
// presentation time in seconds for verification by long-film.py.
import AVFoundation
import CoreVideo
import Foundation

private let width = 320, height = 180, seconds = 5_400, step = 2
private let glyphs = [0x3f,0x06,0x5b,0x4f,0x66,0x6d,0x7d,0x07,0x7f,0x6f]

private func draw(_ buffer: CVPixelBuffer, at second: Int) {
    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    let base = CVPixelBufferGetBaseAddress(buffer)!.assumingMemoryBound(to: UInt32.self)
    let stride = CVPixelBufferGetBytesPerRow(buffer) / MemoryLayout<UInt32>.stride
    func fill(_ x: Int, _ y: Int, _ w: Int, _ h: Int, _ color: UInt32) {
        for row in y..<(y+h) {
            base.advanced(by: row*stride+x).update(repeating: 0xff000000 | color, count: w)
        }
    }
    let colors: [UInt32] = [0x69dbc4,0xf4ae67,0x72bafa,0xeb93b3,0xb0d284,0xc7a5ff]
    let accent = colors[(second/900) % colors.count]
    fill(0,0,width,height,0x0c1728)
    fill(17,15,286,150,0x16263c)
    for n in 0..<6 {
        fill(30+n*44,25,40,6,(n*900<=second) ? accent : 0x35475e)
    }
    let digits = [second/36000, second/3600%10, second/600%6, second/60%10, second/10%6, second%10]
    for (x,d) in zip([42,78,125,161,208,244],digits) {
        let bits = glyphs[d]
        for (i,rect) in [(3,0,24,5),(24,3,5,25),(24,31,5,24),(3,53,24,5),
                         (0,31,5,24),(0,3,5,25),(3,26,24,5)].enumerated() {
            let (dx,dy,w,h) = rect
            fill(x+dx,47+dy,w,h,bits & (1<<i) == 0 ? 0x20354d : 0xeff6ff)
        }
    }
    for x in [113,196] {
        fill(x,63,5,5,accent)
        fill(x,85,5,5,accent)
    }
    for bit in 0..<13 {
        fill(35+bit*20,122,10,10,(second & (1<<bit)) == 0 ? 0x101a25 : 0xf1f7fc)
    }
    fill(30,146,260,7,0x35475e)
    fill(30,146,260*second/seconds,7,accent)
}

private enum FixtureError: Error { case usage, fileExists, writerUnavailable, pixelBuffer, encoding }

private func makeMovie(_ url: URL) throws {
    guard !FileManager.default.fileExists(atPath:url.path) else { throw FixtureError.fileExists }
    let writer = try AVAssetWriter(outputURL:url,fileType:.mp4)
    writer.shouldOptimizeForNetworkUse = true
    let settings: [String:Any] = [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: width, AVVideoHeightKey: height,
        AVVideoCompressionPropertiesKey: [
            AVVideoAverageBitRateKey: 14_000,
            AVVideoMaxKeyFrameIntervalKey: 3,
            AVVideoAllowFrameReorderingKey: false
        ]
    ]
    let input = AVAssetWriterInput(mediaType:.video, outputSettings:settings)
    input.expectsMediaDataInRealTime = false
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput:input,sourcePixelBufferAttributes:[
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: width,
        kCVPixelBufferHeightKey as String: height,
        kCVPixelBufferIOSurfacePropertiesKey as String: [:]
    ])
    guard writer.canAdd(input) else { throw FixtureError.writerUnavailable }
    writer.add(input)
    guard writer.startWriting() else { throw writer.error ?? FixtureError.encoding }
    writer.startSession(atSourceTime:.zero)
    guard let pool = adaptor.pixelBufferPool else { throw FixtureError.pixelBuffer }
    for t in stride(from:0,to:seconds,by:step) {
        while !input.isReadyForMoreMediaData {
            guard writer.status == .writing else { throw writer.error ?? FixtureError.encoding }
            Thread.sleep(forTimeInterval:0.002)
        }
        try autoreleasepool {
            var raw: CVPixelBuffer?
            guard CVPixelBufferPoolCreatePixelBuffer(nil,pool,&raw) == kCVReturnSuccess,
                  let buffer = raw else { throw FixtureError.pixelBuffer }
            draw(buffer,at:t)
            let pts = CMTime(seconds:Double(t),preferredTimescale:600)
            guard adaptor.append(buffer,withPresentationTime:pts) else { throw writer.error ?? FixtureError.encoding }
        }
    }
    writer.endSession(atSourceTime:CMTime(seconds:Double(seconds),preferredTimescale:600))
    input.markAsFinished()
    let done = DispatchSemaphore(value:0)
    writer.finishWriting { done.signal() }
    done.wait()
    guard writer.status == .completed else { throw writer.error ?? FixtureError.encoding }
    print("H.264 320x180, 90 min, 2,700 timestamp frames, silent")
}

do {
    guard CommandLine.arguments.count == 2 else { throw FixtureError.usage }
    try makeMovie(URL(fileURLWithPath:CommandLine.arguments[1]))
} catch {
    FileHandle.standardError.write(Data("Cannot generate fixture: \(error)\n".utf8))
    exit(1)
}

