import Foundation
import AVFoundation
import CoreVideo

// Read only box headers, including the 64-bit length variant used by large mp4 files.
private func checkContainer(_ url: URL) throws -> UInt64 {
    let reader = try FileHandle(forReadingFrom: url)
    defer { try? reader.close() }
    let total = try reader.seekToEnd()
    var pos: UInt64 = 0
    var metadata = false, media = false
    func number(_ data: Data.SubSequence) -> UInt64 {
        data.reduce(0) { $0 << 8 | UInt64($1) }
    }
    while pos < total {
        try reader.seek(toOffset: pos)
        guard let bytes = try reader.read(upToCount: 16), bytes.count >= 8 else { throw Problem("MP4 文件头不完整") }
        let type = String(decoding: bytes[4..<8], as: UTF8.self)
        var length = number(bytes[0..<4]), minimum: UInt64 = 8
        if length == 1 {
            guard bytes.count >= 16 else { throw Problem("64 位 MP4 容器头不完整") }
            minimum = 16
            length = number(bytes[8..<16])
        } else if length == 0 { length = total - pos }
        guard length >= minimum && length <= total-pos, pos > 0 || type == "ftyp" else {
            throw Problem("MP4 容器损坏或被截断")
        }
        if type == "moov" { metadata = true }
        if type == "mdat" {
            guard metadata else { throw Problem("moov 位于 mdat 之后，不能快速起播") }
            media = true
        }
        pos += length
    }
    guard metadata && media else { throw Problem("MP4 缺少 moov 或 mdat") }
    return total
}

private func decode(_ asset: AVAsset, _ track: AVAssetTrack, _ settings: [String: Any],
                    consume: (CMSampleBuffer) throws -> Void) throws {
    let reader = try AVAssetReader(asset: asset)
    let out = AVAssetReaderTrackOutput(track: track, outputSettings: settings)
    out.alwaysCopiesSampleData = false
    guard reader.canAdd(out) else { throw Problem("无法创建解码器") }
    reader.add(out)
    guard reader.startReading() else { throw reader.error ?? Problem("无法启动解码器") }
    defer { if reader.status == .reading { reader.cancelReading() } }
    while try autoreleasepool(invoking: { () throws -> Bool in
        guard let sample = out.copyNextSampleBuffer() else { return false }
        try consume(sample)
        return true
    }) {}
    guard reader.status == .completed else { throw reader.error ?? Problem("解码中断") }
}

// A regular grid avoids treating H.264's chroma subsampling as an exact-pixel
// test. Visibly unrelated shots have much higher error than adjacent frames.
private func compare(_ pixel: CVPixelBuffer, _ src: URL, _ size: Size, _ memory: UnsafeMutableRawPointer) throws -> Double {
    let width = size.w * 4
    try paint(src, size, memory, width)
    guard CVPixelBufferLockBaseAddress(pixel, .readOnly) == kCVReturnSuccess else { throw Problem("画面不可读") }
    defer { CVPixelBufferUnlockBaseAddress(pixel, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(pixel) else { throw Problem("视频帧无数据") }
    let video = base.assumingMemoryBound(to: UInt8.self)
    let still = memory.assumingMemoryBound(to: UInt8.self)
    let stride = CVPixelBufferGetBytesPerRow(pixel)
    var error = 0
    for row in 0..<54 {
        let y = (2*row+1) * size.h / 108
        for col in 0..<96 {
            let x = ((2*col+1) * size.w / 192) * 4
            for c in 0..<3 { error += abs(Int(video[y*stride+x+c])-Int(still[y*width+x+c])) }
        }
    }
    return Double(error)/Double(54*96*3)
}

private func inspectSound(_ asset: AVAsset, _ audio: AVAssetTrack, _ duration: Double, _ silenceOK: Bool, channels: Int) async throws -> Report {
    let descriptions = try await audio.load(.formatDescriptions)
    let time = try await audio.load(.timeRange)
    guard let d = descriptions.first, CMFormatDescriptionGetMediaSubType(d) == kAudioFormatMPEG4AAC,
          let sound = CMAudioFormatDescriptionGetStreamBasicDescription(d)?.pointee,
          Int(sound.mChannelsPerFrame) == channels, sound.mSampleRate == Double(rate) else {
        throw Problem("音轨应为 \(channels) 声道 48000 Hz AAC")
    }
    let tolerance = 1024.0/Double(rate)
    guard abs(time.start.seconds) <= tolerance, abs(time.duration.seconds-duration) <= tolerance else {
        throw Problem("音画时长不一致 · 音频 \(time.duration.seconds) 秒 · 视频 \(duration) 秒")
    }
    var peak = 0, samples = 0, audible = 0, squares = 0.0
    var voiced = Array(repeating: 0, count: channels)
    let settings: [String: Any] = [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 16,
        AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsFloatKey: false, AVLinearPCMIsNonInterleaved: false]
    try decode(asset, audio, settings) { packet in
        let count = CMSampleBufferGetNumSamples(packet)
        let values = count * channels
        guard count > 0, let buffer = CMSampleBufferGetDataBuffer(packet),
              CMBlockBufferGetDataLength(buffer) == values * 2 else { throw Problem("无效的音频缓冲区") }
        var pcm = [Int16](repeating: 0, count: values)
        let status = pcm.withUnsafeMutableBytes { out in
            CMBlockBufferCopyDataBytes(buffer, atOffset: 0, dataLength: values * 2, destination: out.baseAddress!)
        }
        guard status == noErr else { throw Problem("音频采样读取失败") }
        for (index, x) in pcm.enumerated() {
            let value = abs(Int(x))
            peak = max(peak, value)
            if value > 0 { audible += 1; voiced[index % channels] += 1 }
            squares += Double(value*value)
        }
        samples += count
    }
    // The opening loops at one exact 24 s edit. A stereo track shortened by
    // implicit AAC priming can otherwise pass a packet-size tolerance.
    let toleranceSamples = channels == 2 ? 0.0 : 1025.0
    guard samples > 0, abs(Double(samples)-duration*Double(rate)) <= toleranceSamples else {
        throw Problem("音频采样长度异常 · \(samples) 个采样")
    }
    guard voiced.allSatisfy({ $0 > 0 }) || silenceOK else { throw Problem("检测到无声的 AAC 声道") }
    return ["codec":"AAC-LC", "channels":channels, "rate":rate, "duration":time.duration.seconds, "samples":samples,
            "peak":Double(peak)/32768, "rms":sqrt(squares/Double(samples * channels))/32768, "nonzeroSamples":audible,
            "nonzeroByChannel":voiced]
}

func verify(_ options: Options) async throws -> Report {
    let bytes = try checkContainer(options.file)
    let asset = AVURLAsset(url: options.file, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
    let tracks = try await asset.load(.tracks)
    let tracksV = tracks.filter { $0.mediaType == .video }, tracksA = tracks.filter { $0.mediaType == .audio }
    guard tracksV.count == 1, tracksA.count <= 1, tracks.count == 1 + tracksA.count else {
        throw Problem("只允许 1 条视频轨和最多 1 条音轨")
    }
    guard !options.requireAudio || !tracksA.isEmpty else { throw Problem("缺少 AAC 音轨") }
    let video = tracksV[0]
    let descriptions = try await video.load(.formatDescriptions)
    guard let format = descriptions.first, CMFormatDescriptionGetMediaSubType(format) == kCMVideoCodecType_H264 else {
        throw Problem("视频轨不是 H.264")
    }
    let tags = [kCMFormatDescriptionExtension_ColorPrimaries,
                kCMFormatDescriptionExtension_TransferFunction,
                kCMFormatDescriptionExtension_YCbCrMatrix].map {
        CMFormatDescriptionGetExtension(format, extensionKey: $0) as? String ?? ""
    }
    guard tags.allSatisfy({ $0 == "ITU_R_709_2" }) else {
        throw Problem("视频色彩标记与 BT.709 不符 · \(tags)")
    }
    let dimensions = CMVideoFormatDescriptionGetDimensions(format)
    let size = Size(w: Int(dimensions.width), h: Int(dimensions.height))
    let natural = try await video.load(.naturalSize)
    let orientation = try await video.load(.preferredTransform)
    let nominal = try await video.load(.nominalFrameRate)
    let timeline = try await video.load(.timeRange)
    let duration = try await asset.load(.duration).seconds
    guard size.supported, options.size == nil || options.size == size,
          natural == CGSize(width: size.w, height: size.h), orientation.isIdentity else {
        throw Problem("视频尺寸或方向不正确 · \(size)")
    }
    let frameRate = options.opening ? 24 : fps
    guard abs(nominal - Float(frameRate)) < 0.01, abs(timeline.start.seconds) < 0.001 else { throw Problem("帧率或起始时间不正确") }
    let sources = try options.list.map(readList)
    let memory = sources == nil ? nil : UnsafeMutableRawPointer.allocate(byteCount: size.w*size.h*4, alignment: 64)
    defer { memory?.deallocate() }
    var frames = 0, worst = 0.0, average = 0.0, worstAt = 0
    try decode(asset, video, [kCVPixelBufferPixelFormatTypeKey as String: bgra]) { frame in
        let time = CMSampleBufferGetPresentationTimeStamp(frame).seconds
        guard abs(time-Double(frames)/Double(frameRate)) < 0.001,
              let pixel = CMSampleBufferGetImageBuffer(frame), CVPixelBufferGetWidth(pixel) == size.w,
              CVPixelBufferGetHeight(pixel) == size.h else { throw Problem("第 \(frames+1) 帧时间戳或图像异常") }
        if let sources, let memory {
            guard frames < sources.count else { throw Problem("视频比清单长") }
            let error = try compare(pixel, sources[frames], size, memory)
            if error > worst || frames == 0 { worst = error; worstAt = frames+1 }
            average += error
        }
        frames += 1
    }
    guard frames > 0, options.frames == nil || options.frames == frames,
          sources == nil || sources?.count == frames else { throw Problem("实际帧数为 \(frames)，与预期不符") }
    let seconds = Double(frames)/Double(frameRate)
    guard abs(seconds-timeline.duration.seconds) < 0.001, abs(seconds-duration) < 0.001 else {
        throw Problem("视频时长与帧数不符 · 总计 \(duration) 秒 · 视频轨 \(timeline.duration.seconds) 秒 · 预期 \(seconds) 秒")
    }
    var report: Report = ["file":options.file.path, "bytes":bytes, "fastStart":true, "video":"H.264", "color":"BT.709",
        "size":size.description, "fps":frameRate, "frames":frames, "duration":duration, "audioTracks":tracksA.count]
    if sources != nil {
        guard worst <= 12 else { throw Problem("第 \(worstAt) 帧与清单原图的平均色差过大 · \(worst) / 255") }
        report["sourceCheck"] = ["rgbMAE":average/Double(frames), "worstMAE":worst, "worstFrame":worstAt]
    }
    if let audio = tracksA.first { report["audio"] = try await inspectSound(asset, audio, seconds, options.allowSilence, channels: options.opening ? 2 : 1) }
    return report
}
