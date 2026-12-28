// A single, slow-moving shot benefits from one GOP and a constant quality.
// The shared tools/video utilities provide PNG decoding and full verification.
import Foundation
import AVFoundation
import CoreVideo

func encode(_ options: Options) throws -> Report {
    guard options.size == .hd, options.audio == nil, options.bitrate == nil,
          let list=options.list else { throw Problem("请指定 1280x720 无声待机帧序列。") }
    let paths=try readList(list)
    guard paths.count==300 else { throw Problem("待机片需要 300 帧。") }
    let size=Size.hd
    let writer=try AVAssetWriter(outputURL:options.file,fileType:.mp4)
    writer.shouldOptimizeForNetworkUse=true
    writer.movieTimeScale=CMTimeScale(rate)
    let settings:[String:Any]=[
        AVVideoCodecKey:AVVideoCodecType.h264, AVVideoWidthKey:size.w, AVVideoHeightKey:size.h,
        AVVideoColorPropertiesKey:[
            AVVideoColorPrimariesKey:AVVideoColorPrimaries_ITU_R_709_2,
            AVVideoTransferFunctionKey:AVVideoTransferFunction_ITU_R_709_2,
            AVVideoYCbCrMatrixKey:AVVideoYCbCrMatrix_ITU_R_709_2
        ],
        AVVideoCompressionPropertiesKey:[
            AVVideoQualityKey:0.60, AVVideoExpectedSourceFrameRateKey:fps,
            AVVideoMaxKeyFrameIntervalKey:paths.count, AVVideoAllowFrameReorderingKey:true,
            AVVideoProfileLevelKey:AVVideoProfileLevelH264High41
        ]
    ]
    let video=AVAssetWriterInput(mediaType:.video,outputSettings:settings)
    video.mediaTimeScale=CMTimeScale(rate)
    video.expectsMediaDataInRealTime=false
    let feed=AVAssetWriterInputPixelBufferAdaptor(assetWriterInput:video,sourcePixelBufferAttributes:[
        kCVPixelBufferPixelFormatTypeKey as String:bgra,
        kCVPixelBufferWidthKey as String:size.w,kCVPixelBufferHeightKey as String:size.h,
        kCVPixelBufferCGImageCompatibilityKey as String:true,
        kCVPixelBufferCGBitmapContextCompatibilityKey as String:true
    ])
    guard writer.canAdd(video) else { throw Problem("本机无法生成 H.264。") }
    writer.add(video)
    guard writer.startWriting() else { throw writer.error ?? Problem("无法开始编码。") }
    defer { if writer.status == .writing { writer.cancelWriting() } }
    writer.startSession(atSourceTime:.zero)
    for (i,path) in paths.enumerated() {
        let start=ProcessInfo.processInfo.systemUptime
        while !video.isReadyForMoreMediaData {
            guard writer.status == .writing, ProcessInfo.processInfo.systemUptime-start < 45 else {
                throw writer.error ?? Problem("等待编码器超时。")
            }
            Thread.sleep(forTimeInterval:0.002)
        }
        try autoreleasepool {
            var pixel:CVPixelBuffer?
            guard let pool=feed.pixelBufferPool,
                  CVPixelBufferPoolCreatePixelBuffer(nil,pool,&pixel)==kCVReturnSuccess,
                  let buffer=pixel,
                  CVPixelBufferLockBaseAddress(buffer,[])==kCVReturnSuccess else {
                throw Problem("无法分配像素缓冲。")
            }
            do {
                defer { CVPixelBufferUnlockBaseAddress(buffer,[]) }
                guard let dst=CVPixelBufferGetBaseAddress(buffer) else { throw Problem("无法读取缓冲。") }
                try paint(path,size,dst,CVPixelBufferGetBytesPerRow(buffer))
            }
            CVBufferSetAttachment(buffer,kCVImageBufferColorPrimariesKey,kCVImageBufferColorPrimaries_ITU_R_709_2,.shouldPropagate)
            CVBufferSetAttachment(buffer,kCVImageBufferTransferFunctionKey,kCVImageBufferTransferFunction_ITU_R_709_2,.shouldPropagate)
            CVBufferSetAttachment(buffer,kCVImageBufferYCbCrMatrixKey,kCVImageBufferYCbCrMatrix_ITU_R_709_2,.shouldPropagate)
            guard feed.append(buffer,withPresentationTime:CMTime(value:Int64(i),timescale:Int32(fps))) else {
                throw writer.error ?? Problem("写入第 \(i+1) 帧失败。")
            }
        }
    }
    video.markAsFinished()
    writer.endSession(atSourceTime:CMTime(value:Int64(paths.count),timescale:Int32(fps)))
    let done=DispatchSemaphore(value:0)
    writer.finishWriting {done.signal()}
    guard done.wait(timeout:.now()+120) == .success, writer.status == .completed else {
        throw writer.error ?? Problem("写出待机视频失败。")
    }
    return ["frames":paths.count,"quality":0.60,"fps":fps,"audio":false,"file":options.file.path]
}
