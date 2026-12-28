import Foundation
import AVFoundation
import CoreVideo
import CoreGraphics
import ImageIO

private final class Voice {
    let file: AVAudioFile
    let buffer: AVAudioPCMBuffer
    let input: AVAssetWriterInput

    init(_ path: URL) throws {
        let header = try FileHandle(forReadingFrom: path)
        defer { try? header.close() }
        let tag = try header.read(upToCount: 12) ?? Data()
        guard tag.prefix(4) == Data("RIFF".utf8), tag.suffix(4) == Data("WAVE".utf8) else {
            throw Problem("音频文件需为 RIFF WAVE")
        }
        file = try AVAudioFile(forReading: path, commonFormat: .pcmFormatInt16, interleaved: true)
        let d = file.fileFormat.streamDescription.pointee
        guard file.length > 0, d.mFormatID == kAudioFormatLinearPCM, d.mSampleRate == Double(rate),
              d.mChannelsPerFrame == 1, d.mBitsPerChannel == 16, d.mBytesPerFrame == 2,
              d.mFormatFlags & kAudioFormatFlagIsSignedInteger != 0,
              d.mFormatFlags & (kAudioFormatFlagIsBigEndian | kAudioFormatFlagIsFloat) == 0 else {
            throw Problem("请提供有数据的 48000 Hz 单声道 16 位有符号小端 PCM WAV")
        }
        guard let pcm = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(samplesPerFrame)) else {
            throw Problem("无法建立音频缓冲区")
        }
        buffer = pcm
        input = AVAssetWriterInput(mediaType: .audio, outputSettings: [
            AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: rate, AVNumberOfChannelsKey: 1,
            AVEncoderBitRateKey: 128_000
        ], sourceFormatHint: file.processingFormat.formatDescription)
        input.expectsMediaDataInRealTime = false
    }

    func append(frame: Int) throws {
        let length = samplesPerFrame * 2
        guard let data = buffer.int16ChannelData?[0] else { throw Problem("PCM 格式无效") }
        memset(data, 0, length)
        let remain = Int(file.length - file.framePosition)
        if remain > 0 {
            let count = AVAudioFrameCount(min(remain, samplesPerFrame))
            try file.read(into: buffer, frameCount: count)
            guard buffer.frameLength == count else { throw Problem("WAV 数据提前结束") }
        }
        // The encoder retains packets asynchronously. Each packet owns its PCM.
        var block: CMBlockBuffer?
        guard CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: length,
            blockAllocator: kCFAllocatorDefault, customBlockSource: nil, offsetToData: 0, dataLength: length,
            flags: 0, blockBufferOut: &block) == noErr, let block,
          CMBlockBufferReplaceDataBytes(with: data, blockBuffer: block, offsetIntoDestination: 0,
            dataLength: length) == noErr else { throw Problem("音频分包失败") }
        var timing = CMSampleTimingInfo(duration: CMTime(value: 1, timescale: Int32(rate)),
            presentationTimeStamp: CMTime(value: Int64(frame * samplesPerFrame), timescale: Int32(rate)),
            decodeTimeStamp: .invalid)
        var bytesPerSample = 2
        var sample: CMSampleBuffer?
        let result = CMSampleBufferCreateReady(allocator: nil, dataBuffer: block,
            formatDescription: file.processingFormat.formatDescription, sampleCount: samplesPerFrame,
            sampleTimingEntryCount: 1, sampleTimingArray: &timing, sampleSizeEntryCount: 1,
            sampleSizeArray: &bytesPerSample, sampleBufferOut: &sample)
        guard result == noErr, let sample, input.append(sample) else { throw Problem("无法写入第 \(frame+1) 段音频 · \(result)") }
    }
}

private func picture(_ path: URL, _ size: Size, _ adapter: AVAssetWriterInputPixelBufferAdaptor, _ index: Int) throws {
    var ref: CVPixelBuffer?
    guard let pool = adapter.pixelBufferPool, CVPixelBufferPoolCreatePixelBuffer(nil, pool, &ref) == kCVReturnSuccess,
          let pixel = ref, CVPixelBufferLockBaseAddress(pixel, []) == kCVReturnSuccess else {
        throw Problem("无法建立视频缓冲区")
    }
    do {
        defer { CVPixelBufferUnlockBaseAddress(pixel, []) }
        guard let target = CVPixelBufferGetBaseAddress(pixel) else { throw Problem("视频缓冲区不可用") }
        try paint(path, size, target, CVPixelBufferGetBytesPerRow(pixel))
    }
    CVBufferSetAttachment(pixel, kCVImageBufferColorPrimariesKey, kCVImageBufferColorPrimaries_ITU_R_709_2, .shouldPropagate)
    CVBufferSetAttachment(pixel, kCVImageBufferTransferFunctionKey, kCVImageBufferTransferFunction_ITU_R_709_2, .shouldPropagate)
    CVBufferSetAttachment(pixel, kCVImageBufferYCbCrMatrixKey, kCVImageBufferYCbCrMatrix_ITU_R_709_2, .shouldPropagate)
    // An explicit duration keeps the last sample at 1/30 second even for a
    // one-frame title card, where no preceding frame can establish a cadence.
    var format: CMVideoFormatDescription?
    var sample: CMSampleBuffer?
    var timing = CMSampleTimingInfo(duration: CMTime(value: 1, timescale: Int32(fps)),
        presentationTimeStamp: CMTime(value: Int64(index), timescale: Int32(fps)), decodeTimeStamp: .invalid)
    guard CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: pixel,
              formatDescriptionOut: &format) == noErr, let format,
          CMSampleBufferCreateReadyWithImageBuffer(allocator: nil, imageBuffer: pixel,
              formatDescription: format, sampleTiming: &timing, sampleBufferOut: &sample) == noErr,
          let sample, adapter.assetWriterInput.append(sample) else {
        throw Problem("无法写入第 \(index+1) 帧 · \(path.path)")
    }
}

func encode(_ options: Options) throws -> Report {
    let manager = FileManager.default
    let output = options.file
    guard !manager.fileExists(atPath: output.path) else { throw Problem("输出文件已存在，请指定新文件名") }
    guard let list = options.list else { throw Problem(Options.help) }
    let frames = try readList(list)
    let size = options.size ?? .full
    let voice = try options.audio.map(Voice.init)
    let parent = output.deletingLastPathComponent()
    let temp = parent.appendingPathComponent(".arena-\(UUID().uuidString).mp4")
    try manager.createDirectory(at: parent, withIntermediateDirectories: true)
    defer { try? manager.removeItem(at: temp) }
    let writer = try AVAssetWriter(outputURL: temp, fileType: .mp4)
    writer.shouldOptimizeForNetworkUse = true
    writer.movieTimeScale = CMTimeScale(rate)
    let settings: [String: Any] = [
        AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: size.w, AVVideoHeightKey: size.h,
        AVVideoColorPropertiesKey: [
            AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
            AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
            AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2
        ],
        AVVideoCompressionPropertiesKey: [
            AVVideoAverageBitRateKey: options.bitrate ?? (size == .full ? 16_000_000 : 9_000_000),
            AVVideoExpectedSourceFrameRateKey: fps, AVVideoMaxKeyFrameIntervalKey: fps,
            AVVideoProfileLevelKey: AVVideoProfileLevelH264High41,
            AVVideoAllowFrameReorderingKey: false
        ]
    ]
    let video = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
    video.mediaTimeScale = CMTimeScale(rate)
    video.expectsMediaDataInRealTime = false
    let adapter = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: video, sourcePixelBufferAttributes: [
        kCVPixelBufferPixelFormatTypeKey as String: bgra,
        kCVPixelBufferWidthKey as String: size.w, kCVPixelBufferHeightKey as String: size.h,
        kCVPixelBufferCGImageCompatibilityKey as String: true, kCVPixelBufferCGBitmapContextCompatibilityKey as String: true
    ])
    guard writer.canAdd(video) else { throw Problem("系统不支持指定的 H.264 设置") }
    writer.add(video)
    if let voice {
        guard writer.canAdd(voice.input) else { throw Problem("系统不支持指定的 AAC 设置") }
        writer.add(voice.input)
    }
    guard writer.startWriting() else { throw writer.error ?? Problem("无法启动编码器") }
    writer.startSession(atSourceTime: .zero)
    let end = CMTime(value: Int64(frames.count), timescale: Int32(fps))
    var vi = 0, ai = voice == nil ? frames.count : 0
    var lastProgress = ProcessInfo.processInfo.systemUptime
    do {
        // Either encoder may apply backpressure. Never wait on one track while
        // the other still has space for the next packet.
        while vi < frames.count || ai < frames.count {
            guard writer.status == .writing else { throw writer.error ?? Problem("编码中断") }
            var progress = false
            if vi < frames.count && video.isReadyForMoreMediaData {
                try autoreleasepool { try picture(frames[vi], size, adapter, vi) }
                vi += 1
                progress = true
                if vi == frames.count { video.markAsFinished() }
            }
            if let voice, ai < frames.count && voice.input.isReadyForMoreMediaData {
                try autoreleasepool { try voice.append(frame: ai) }
                ai += 1
                progress = true
                if ai == frames.count { voice.input.markAsFinished() }
            }
            if progress { lastProgress = ProcessInfo.processInfo.systemUptime }
            else {
                guard ProcessInfo.processInfo.systemUptime - lastProgress < 45 else { throw Problem("编码器超过 45 秒没有响应") }
                Thread.sleep(forTimeInterval: 0.002)
            }
        }
        writer.endSession(atSourceTime: end)
        let complete = DispatchSemaphore(value: 0)
        writer.finishWriting { complete.signal() }
        guard complete.wait(timeout: .now() + 120) == .success, writer.status == .completed else {
            throw writer.error ?? Problem("MP4 封装失败")
        }
    } catch {
        let failure = writer.error
        if writer.status == .writing { writer.cancelWriting() }
        throw failure ?? error
    }
    try manager.moveItem(at: temp, to: output)
    var result: Report = ["file": output.path, "codec": "H.264", "size": size.description, "fps": fps,
        "frames": vi, "duration": end.seconds, "audio": voice != nil]
    if let bitrate = options.bitrate { result["targetVideoBitrate"] = bitrate }
    if let voice {
        let samples = Int(voice.file.length)
        let target = frames.count * samplesPerFrame
        result["aac"] = ["inputSamples": samples, "targetSamples": target,
                          "trimmed": max(0, samples-target), "padded": max(0, target-samples)]
    }
    return result
}
