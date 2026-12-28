// One EDL for the full-screen ticket, the lobby and the dynamic preview plates.
// swiftc -O -suppress-warnings tools/reel/Cut.swift -o build/cut
// build/cut <silent camera originals> <new output directory> [tools/reel] [foil-frames] [crowd-frames]
import AppKit
import AVFoundation
import AudioToolbox
import CoreImage
import CoreMedia
import CoreVideo
import Foundation

struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ text: String) { description = text }
}
let fps: Int32 = 24, W = 1920, H = 1080, chapter = 192
let box = CGRect(x:0, y:0, width:W, height:H)
let space = CGColorSpace(name: CGColorSpace.itur_709)!
let gfx = CIContext(options:[.cacheIntermediates:false, .workingColorSpace:space, .outputColorSpace:space])
let pictureFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
func timestamp(_ n:Int)->CMTime { CMTime(value:Int64(n), timescale:fps) }
func mix(_ x:Double, _ y:Double, _ t:Double)->Double { x + (y-x)*t }
func bounded(_ x:Double, _ a:Double, _ b:Double)->Double { min(b,max(a,x)) }

// Source ranges are inclusive frame numbers, regardless of the original rate.
// Each camera key is [scale above a cover fit, horizontal centre, vertical
// centre] in top-left normalized image coordinates. Centres follow the action
// through the narrow vertical crop without changing the aspect ratio.
struct Cut: Decodable {
    let id, frames: Int
    let source: [Int]
    let start, end: [Double]
    let ramp: Double
    let look: String
    let lift, sat: Double
    let accent, foil: Int?
    func valid() -> Bool {
        for key in [start, end] {
            guard key.count==3, (1.0...2.7).contains(key[0]) else { return false }
            for n in key.dropFirst() where n<0 || n>1 { return false }
        }
        guard source.count==2,source[0]>=0,source[1]>=source[0] else { return false }
        if let ix=foil {
            return look=="composite" && (1...45).contains(ix) && ix+frames<=46 &&
              id==37639711 && source==[255+ix,254+ix+frames] && ramp==0
        }
        return abs(ramp)<=1 && frames>=2 && looks[look] != nil
    }
}
struct Section: Decodable {
    let sport:String
    let shots:[Cut]
}
struct Look {
    let bias: [Double], white: [Double], contrast: Double
    init(_ shadows:[Double], _ highlights:[Double], _ punch:Double) {
        bias=shadows; white=highlights; contrast=punch
    }
}
let looks = [
    "night":Look([-0.019, 0.012, 0.052],[0.995,0.976,0.934],1.12),
    "court":Look([-0.015,0.017,0.041],[1.053,0.972,0.904],1.19),
    "sun":Look([0.018,0.016,0.038],[1.016,0.982,0.947],1.06),
    "blue":Look([-0.009,0.010,0.048],[1.014,0.985,1.001],1.09),
    "field":Look([-0.014,0.013,0.041],[1.073,0.992,0.903],1.13),
    "bowl":Look([-0.049,0.011,0.050],[1.067,0.984,0.880],1.27),
    "phone":Look([-0.018,0.015,0.038],[1.013,0.977,0.899],2.21)
]
func compose(_ px: CVPixelBuffer, _ cut:Cut, _ k:Int) -> CIImage {
    let source = CIImage(cvPixelBuffer:px)
    let t=Double(k)/Double(cut.frames-1)
    let smooth=t*t*(3-2*t)
    let a=cut.start, b=cut.end
    let strike = cut.accent.map { exp(-abs(Double(k-$0))*0.56) } ?? 0
    let zoom = mix(a[0],b[0],mix(t,smooth,0.38))*(1+0.04*strike)
    let scale = zoom*max(box.width/source.extent.width,box.height/source.extent.height)
    let width=source.extent.width*scale, height=source.extent.height*scale
    let x = bounded(box.midX-width*mix(a[1],b[1],t),box.width-width,0)
    let y = bounded(box.midY-height*(1-mix(a[2],b[2],t)),box.height-height,0)
    let lens=CGAffineTransform(a:scale,b:0,c:0,d:scale,tx:x,ty:y)
    let film=source.clampedToExtent().transformed(by:lens).cropped(to:box)
    let l=looks[cut.look]!
    // Split-tone the toe and shoulder. Keep whites neutral enough for the net
    // and jerseys, and leave headroom for daylight cuts against the dark room.
    let gain=zip(l.bias,l.white).map { $1-$0 }
    let print=film.applyingFilter("CIExposureAdjust",parameters:["inputEV":cut.lift+0.07*strike])
      .applyingFilter("CIColorControls",parameters:[kCIInputContrastKey:l.contrast,
        kCIInputBrightnessKey:cut.look=="phone" ? 0.19:0.018, kCIInputSaturationKey:cut.sat])
      .applyingFilter("CIColorMatrix",parameters:[
        "inputRVector":CIVector(x:gain[0],y:0,z:0,w:0),
        "inputGVector":CIVector(x:0,y:gain[1],z:0,w:0),
        "inputBVector":CIVector(x:0,y:0,z:gain[2],w:0),
        "inputBiasVector":CIVector(x:l.bias[0],y:l.bias[1],z:l.bias[2],w:0)])
      .applyingFilter("CIToneCurve",parameters:[
        "inputPoint0":CIVector(x:0,y:0.019),"inputPoint1":CIVector(x:0.24,y:0.191),
        "inputPoint2":CIVector(x:0.5,y:0.512),"inputPoint3":CIVector(x:0.76,y:0.817),
        "inputPoint4":CIVector(x:1,y:0.976)])
    return print.applyingFilter("CIVignette",parameters:[kCIInputIntensityKey:0.56,kCIInputRadiusKey:1.32]).cropped(to:box)
}

// Keep the original AAC packets. A zero edit introduces a delay on the web.
// With a nonzero edit but no roll groups, QuickTime assumes an *additional*
// implicit priming interval. Declare the delay once, with both structures.
// https://developer.apple.com/documentation/quicktime-file-format/using_track_structures_to_represent_encode_delay_explictly
func alignAAC(_ audio:URL,_ output:URL)throws {
    var file:AudioFileID?
    guard AudioFileOpenURL(audio as CFURL,.readPermission,0,&file)==noErr,let id=file
        else { throw Failure("Open AAC master") }
    defer { AudioFileClose(id) }
    var info=AudioFilePacketTableInfo()
    var infoSize=UInt32(MemoryLayout.size(ofValue:info))
    guard AudioFileGetProperty(id,kAudioFilePropertyPacketTableInfo,&infoSize,&info)==noErr,
          info.mNumberValidFrames==24*48000,info.mPrimingFrames>=0,info.mRemainderFrames>=0 else { throw Failure("AAC duration") }
    let delay=UInt64(info.mPrimingFrames)
    var data=try Data(contentsOf:output)
    typealias Span=Range<Int>
    func uint(_ p:Int,_ n:Int=4)throws->UInt64 {
        guard p>=0,p+n<=data.count else { throw Failure("Short MP4 field") }
        return data[p..<(p+n)].reduce(UInt64(0)) { ($0<<8)|UInt64($1) }
    }
    func children(_ part:Span,_ name:String)throws->[Span] {
        var result=[Span](),i=part.lowerBound
        while i<part.upperBound {
            let size=try uint(i)
            let header=size==1 ? 16:8
            let n=try size==1 ? uint(i+8,8):size
            guard n>=header,n<=part.upperBound-i else { throw Failure("Invalid atom before \(name)") }
            let end=i+Int(n)
            if data[(i+4)..<(i+8)].elementsEqual(name.utf8) { result.append((i+header)..<end) }
            i=end
        }
        return result
    }
    func only(_ part:Span,_ name:String)throws->Span {
        let found=try children(part,name)
        guard found.count==1 else { throw Failure("Expected one \(name) atom") }
        return found[0]
    }
    let moov=try only(0..<data.count,"moov")
    let tracks=try children(moov,"trak").filter { t in
        let handler=try only(only(t,"mdia"),"hdlr").lowerBound
        return try uint(handler+8)==0x736f756e // soun
    }
    guard tracks.count==1 else { throw Failure("Expected one AAC track") }
    let track=tracks[0],tm=try only(only(track,"mdia"),"mdhd").lowerBound
    let tick=try uint(tm,1)==1 ? 20:12
    guard try uint(tm+tick)==48000,
          try uint(tm+tick+4,tick==20 ? 8:4)>=delay+UInt64(info.mNumberValidFrames)
          else { throw Failure("Unexpected AAC timebase or truncated packets") }
    let edit=try only(only(track,"edts"),"elst"),p=edit.lowerBound
    let width=try uint(p,1)==1 ? 8:4
    guard edit.count==12+2*width,try uint(p+4)==1,
          try uint(p+8+2*width)==65536 else { throw Failure("Unexpected AAC edit structure") }
    let field=p+8+width,start=try uint(field,width)
    guard start==0 || start==delay else { throw Failure("Unexpected AAC trim") }
    func bytes(_ value:UInt64,_ n:Int=4)throws->Data {
        guard (1...8).contains(n),n==8 || value < (UInt64(1) << (8*n))
            else { throw Failure("AAC field overflow") }
        return withUnsafeBytes(of:value.bigEndian) { Data($0.suffix(n)) }
    }
    func put(_ target:Int,_ value:UInt64,_ n:Int=4)throws {
        guard target>=0,target+n<=data.count else { throw Failure("Invalid MP4 update") }
        data.replaceSubrange(target..<(target+n),with:try bytes(value,n))
    }
    try put(field,delay,width)
    let mdia=try only(track,"mdia"),minf=try only(mdia,"minf"),table=try only(minf,"stbl")
    let sizes=try only(table,"stsz")
    guard sizes.count>=12 else { throw Failure("Missing AAC sample count") }
    let packets=try uint(sizes.lowerBound+8)
    guard packets*1024==delay+UInt64(info.mNumberValidFrames)+UInt64(info.mRemainderFrames)
        else { throw Failure("Expected an intact AAC-LC stream") }
    // A single entry covers all packets, each requiring the preceding AAC packet.
    let description=try bytes(26)+Data("sgpd".utf8)+bytes(1<<24)+Data("roll".utf8)
                       + bytes(2)+bytes(1)+bytes(0xffff,2)
    let mapping=try bytes(28)+Data("sbgp".utf8)+bytes(0)+Data("roll".utf8)
                       + bytes(1)+bytes(packets)+bytes(1)
    func roll(_ type:String)throws->[Span] {
        try children(table,type).filter { $0.count>=8 && data[($0.lowerBound+4)..<($0.lowerBound+8)].elementsEqual("roll".utf8) }
    }
    let descriptions=try roll("sgpd"),mappings=try roll("sbgp")
    if descriptions.isEmpty && mappings.isEmpty {
        let extra=description+mapping
        let offset=table.upperBound
        let payload=try only(0..<data.count,"mdat")
        guard moov.upperBound<=payload.lowerBound-8,
              try children(0..<data.count,"moof").isEmpty else { throw Failure("Expected a fast-start flat MP4") }
        // Grow the five 32-bit boxes that contain the new records. Media bytes
        // shift together, so all tracks' chunk tables must move by the same size.
        for t in try children(moov,"trak") {
            let sampleTable=try only(only(only(t,"mdia"),"minf"),"stbl")
            let chunks=try children(sampleTable,"stco").map { ($0,4) } + children(sampleTable,"co64").map { ($0,8) }
            guard chunks.count==1 else { throw Failure("Expected one chunk offset table") }
            let (span,stride)=chunks[0]
            guard span.count>=8 else { throw Failure("Short chunk table") }
            let count=Int(try uint(span.lowerBound+4))
            guard span.count==8+count*stride else { throw Failure("Chunk count mismatch") }
            for index in 0..<count {
                let pos=span.lowerBound+8+stride*index
                let old=try uint(pos,stride)
                guard old>=UInt64(payload.lowerBound),old<UInt64(payload.upperBound)
                    else { throw Failure("Invalid chunk address") }
                try put(pos,old+UInt64(extra.count),stride)
            }
        }
        for box in [table,minf,mdia,track,moov] {
            let head=box.lowerBound-8
            guard try uint(head)==UInt64(box.count+8) else { throw Failure("Unsupported extended box") }
            try put(head,UInt64(box.count+8+extra.count))
        }
        data.insert(contentsOf:extra,at:offset)
    } else {
        guard descriptions.count==1,mappings.count==1,
              data[descriptions[0]].elementsEqual(description.dropFirst(8)),
              data[mappings[0]].elementsEqual(mapping.dropFirst(8))
              else { throw Failure("Unexpected AAC roll dependencies") }
        if start==delay { return }
    }
    try data.write(to:output,options:.atomic)
}

func addScore(_ video: URL,_ audio: URL,_ film: URL) throws {
    let timeline=AVMutableComposition()
    let duration=timestamp(3*chapter)
    for (file,kind) in [(video,AVMediaType.video),(audio,.audio)] {
        let src=AVURLAsset(url:file)
        guard let original=src.tracks(withMediaType:kind).first,
              abs(CMTimeGetSeconds(original.timeRange.duration)-24)<0.002,
              let stream=timeline.addMutableTrack(withMediaType:kind,preferredTrackID:kCMPersistentTrackID_Invalid)
        else { throw Failure("Need a 24s \(kind.rawValue) track from \(file.lastPathComponent)") }
        try stream.insertTimeRange(CMTimeRange(start:original.timeRange.start,duration:duration),of:original,at:.zero)
        if kind == .video { stream.naturalTimeScale=original.naturalTimeScale }
    }
    guard let job=AVAssetExportSession(asset:timeline,presetName:AVAssetExportPresetPassthrough)
    else { throw Failure("Missing MP4 muxer") }
    job.outputURL=film
    job.outputFileType = .mp4
    job.shouldOptimizeForNetworkUse=true
    job.timeRange=CMTimeRange(start:.zero,duration:duration)
    let done=DispatchSemaphore(value:0)
    job.exportAsynchronously { done.signal() }
    guard done.wait(timeout:.now()+40) == .success,job.status == .completed
    else { throw job.error ?? Failure("Soundtrack mux") }
    try alignAAC(audio,film)
}

func assemble(_ sources:URL,_ out:URL,_ recipe:URL,_ foil:URL,_ crowd:URL)throws {
    let programme=try JSONDecoder().decode([Section].self,from:Data(contentsOf:recipe.appendingPathComponent("shots.json")))
    guard programme.map({$0.sport}) == ["esports","basketball","football"] else { throw Failure("Section order") }
    var assets=[Int:AVURLAsset]()
    for block in programme {
        guard block.shots.reduce(0,{$0+$1.frames})==chapter else {throw Failure("Length: "+block.sport)}
        for cut in block.shots {
            let asset=AVURLAsset(url:sources.appendingPathComponent("\(cut.id).mp4"))
            guard cut.valid(),asset.tracks(withMediaType:.video).count==1,
                asset.tracks(withMediaType:.audio).isEmpty,let track=asset.tracks(withMediaType:.video).first,
                track.naturalSize.width>=1920,track.naturalSize.height>=1080,
                track.preferredTransform.isIdentity, track.nominalFrameRate>=23,
                CMTimeGetSeconds(track.timeRange.duration)*Double(track.nominalFrameRate)>=Double(cut.source[1])+0.5
            else { throw Failure("Check silent source, dimensions and edit range for \(cut.id)") }
            assets[cut.id]=asset
        }
    }
    guard !FileManager.default.fileExists(atPath:out.path) else { throw Failure("Use a fresh output directory.") }
    try FileManager.default.createDirectory(at:out,withIntermediateDirectories:true)
    let picture=out.appendingPathComponent("picture.mp4"),film=out.appendingPathComponent("welcome.mp4")
    let keyart=out.appendingPathComponent("welcome.jpg")
    let writer=try AVAssetWriter(outputURL:picture,fileType:.mp4)
    writer.shouldOptimizeForNetworkUse=true
    let settings:[String:Any]=[
        AVVideoCodecKey:AVVideoCodecType.h264,AVVideoWidthKey:W,AVVideoHeightKey:H,
        AVVideoColorPropertiesKey:[AVVideoColorPrimariesKey:AVVideoColorPrimaries_ITU_R_709_2,
        AVVideoTransferFunctionKey:AVVideoTransferFunction_ITU_R_709_2,
        AVVideoYCbCrMatrixKey:AVVideoYCbCrMatrix_ITU_R_709_2],
        AVVideoCompressionPropertiesKey:[AVVideoAverageBitRateKey:7_320_000,
          AVVideoProfileLevelKey:AVVideoProfileLevelH264HighAutoLevel,AVVideoAllowFrameReorderingKey:false,
          AVVideoMaxKeyFrameIntervalKey:24,AVVideoExpectedSourceFrameRateKey:24]]
    let surface:[String:Any]=[kCVPixelBufferWidthKey as String:W,kCVPixelBufferHeightKey as String:H,
        kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA,kCVPixelBufferIOSurfacePropertiesKey as String:[:]]
    let input=AVAssetWriterInput(mediaType:.video,outputSettings:settings)
    input.expectsMediaDataInRealTime=false
    let adapter=AVAssetWriterInputPixelBufferAdaptor(assetWriterInput:input,sourcePixelBufferAttributes:surface)
    writer.add(input)
    guard writer.startWriting() else {throw writer.error ?? Failure("Writer startup")}
    writer.startSession(atSourceTime:.zero)
    var written=0
    for block in programme {
        for edit in block.shots {
            let asset=assets[edit.id]!, reader=try AVAssetReader(asset:asset)
            let track=asset.tracks(withMediaType:.video)[0]
            let rate=Double(track.nominalFrameRate)
            let origin=track.timeRange.start
            let pos=CMTime(seconds:Double(max(0,edit.source[0]-4))/rate,preferredTimescale:60000)
            reader.timeRange=CMTimeRange(start:CMTimeAdd(origin,pos),end:track.timeRange.end)
            let video=AVAssetReaderTrackOutput(track:track,outputSettings:[kCVPixelBufferPixelFormatTypeKey as String:pictureFormat])
            video.alwaysCopiesSampleData=false
            reader.add(video)
            guard reader.startReading() else { throw reader.error ?? Failure("Source decoder") }
            var decoded = -1, frame:CMSampleBuffer?
            for k in 0..<edit.frames {
                try autoreleasepool {
                    let t=Double(k)/Double(edit.frames-1)
                    let u=t+edit.ramp*t*(1-t)
                    let target=Int(mix(Double(edit.source[0]),Double(edit.source[1]),u).rounded())
                    while decoded<target {
                        guard let next=video.copyNextSampleBuffer() else {throw Failure("Short read \(edit.id): \(target)")}
                        frame=next
                        let pts=CMTimeSubtract(CMSampleBufferGetPresentationTimeStamp(next),origin)
                        decoded=Int((CMTimeGetSeconds(pts)*rate).rounded())
                    }
                    guard abs(decoded-target)<=1,let buffer=frame,let pixel=CMSampleBufferGetImageBuffer(buffer)
                    else { throw Failure("Frame \(target) in \(edit.id)") }
                    let deadline=Date().addingTimeInterval(12)
                    while !input.isReadyForMoreMediaData {
                        guard writer.status == .writing,Date()<deadline else { throw writer.error ?? Failure("Encoder timeout") }
                        Thread.sleep(forTimeInterval:0.002)
                    }
                    var dest:CVPixelBuffer?
                    guard let pool=adapter.pixelBufferPool,CVPixelBufferPoolCreatePixelBuffer(nil,pool,&dest)==kCVReturnSuccess, let image=dest else{throw Failure("Pixel buffer")}
                    let graded:CIImage
                    // Resolve a Blender RGBA sequence by output frame. The
                    // parabolic paths continue across the last-to-first cut.
                    if let offset=edit.foil {
                        let png=foil.appendingPathComponent(String(format:"%04d.png",offset+k))
                        guard let paper=CIImage(contentsOf:png),paper.extent==box else {
                            throw Failure("Expected a 1920 x 1080 transparency layer at \(png.path)")
                        }
                        let layer=crowd.appendingPathComponent(png.lastPathComponent)
                        guard let stands=CIImage(contentsOf:layer),stands.extent==box else {
                            throw Failure("Run Crowd.swift to build \(layer.path)")
                        }
                        graded=paper.composited(over:stands)
                    }else{
                        graded=compose(pixel,edit,k)
                    }
                    gfx.render(graded,to:image,bounds:box,colorSpace:space)
                    guard adapter.append(image,withPresentationTime:CMTime(value:Int64(written),timescale:fps)) else { throw writer.error ?? Failure("Frame append") }
                    written+=1
                }
            }
            reader.cancelReading()
        }
        print("\(block.sport) → \(written) frames")
    }
    writer.endSession(atSourceTime:CMTime(value:Int64(written),timescale:fps))
    input.markAsFinished()
    let done=DispatchSemaphore(value:0)
    writer.finishWriting { done.signal() }
    guard done.wait(timeout:.now()+40) == .success, writer.status == .completed else { throw writer.error ?? Failure("Export failed") }
    try addScore(picture,recipe.appendingPathComponent("Stands.m4a"),film)
    let output=AVURLAsset(url:film)
    guard output.tracks.count==2,output.tracks(withMediaType:.audio).count==1,let track=output.tracks(withMediaType:.video).first,
          track.naturalSize==box.size, abs(CMTimeGetSeconds(output.duration)-24)<0.002 else { throw Failure("Output check") }
    let readback=try AVAssetReader(asset:output)
    let decoder=AVAssetReaderTrackOutput(track:track,outputSettings:[kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA])
    decoder.alwaysCopiesSampleData=false;readback.add(decoder)
    guard readback.startReading() else {throw Failure("Readback")}
    var checked=0
    while try autoreleasepool(invoking:{ () throws -> Bool in
        guard let f=decoder.copyNextSampleBuffer() else { return false }
        guard abs(CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(f))-Double(checked)/24)<0.001,
              let px=CMSampleBufferGetImageBuffer(f) else {throw Failure("Bad PTS")}
        if checked==0 {
            let first=CIImage(cvPixelBuffer:px)
            let output=gfx.createCGImage(first,from:box)!
            try NSBitmapImageRep(cgImage:output).representation(using:.jpeg,properties:[.compressionFactor:0.90])!.write(to:keyart)
        }
        checked+=1;return true
    }) {}
    guard checked==written,readback.status == .completed else {throw Failure("Frame verification \(checked)/\(written)")}
    print("Verified \(checked) frames at 24 fps, 1080p, one AAC mix")
}
do {
    let args=CommandLine.arguments
    guard (3...6).contains(args.count) else {throw Failure("cut <source-folder> <output-folder> [recipe-folder] [foil-frames] [crowd-frames]")}
    try assemble(URL(fileURLWithPath:args[1]),URL(fileURLWithPath:args[2]),
      URL(fileURLWithPath:args.count>=4 ? args[3] : "tools/reel"),
      URL(fileURLWithPath:args.count>=5 ? args[4] : "build/foil/frames"),
      URL(fileURLWithPath:args.count>=6 ? args[5] : "build/crowd"))
} catch {
    FileHandle.standardError.write(Data("Cut: \(error)\n".utf8));exit(1)
}
