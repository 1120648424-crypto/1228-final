
import AppKit
import AVFoundation
import CoreImage
import CoreMedia
import CoreVideo
import Foundation


struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ text: String) { description = text }
}
let W = 1920, H = 1080
let box = CGRect(x:0, y:0, width:W, height:H)
let space = CGColorSpace(name: CGColorSpace.itur_709)!
let gfx = CIContext(options:[.cacheIntermediates:false, .workingColorSpace:space, .outputColorSpace:space])
struct Track {
    let reader:AVAssetReader, output:AVAssetReaderTrackOutput
    let rate:Double, first:CMTime
    var frame:CMSampleBuffer?
    var cursor = -1
    init(_ root:URL,_ id:Int,_ start:Int)throws {
        let asset=AVURLAsset(url:root.appendingPathComponent("\(id).mp4"))
        guard let v=asset.tracks(withMediaType:.video).first,asset.tracks(withMediaType:.audio).isEmpty,
            v.naturalSize.width==3840,v.naturalSize.height==2160 else {throw Failure("Need 4K silent \(id)")}
        reader=try AVAssetReader(asset:asset)
        rate=Double(v.nominalFrameRate)
        first=v.timeRange.start
        let offset=CMTime(seconds:Double(max(0,start-3))/rate,preferredTimescale:60000)
        reader.timeRange=CMTimeRange(start:CMTimeAdd(first,offset),end:v.timeRange.end)
        output=AVAssetReaderTrackOutput(track:v,outputSettings:[kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
        output.alwaysCopiesSampleData=false
        reader.add(output)
        guard reader.startReading() else {throw reader.error ?? Failure("Decoder \(id)")}
    }
    mutating func get(_ n:Int)throws->CVPixelBuffer {
        while cursor<n {
            guard let s=output.copyNextSampleBuffer() else {throw Failure("Unexpected end of input")}
            cursor=Int((CMTimeGetSeconds(CMTimeSubtract(CMSampleBufferGetPresentationTimeStamp(s),first))*rate).rounded())
            frame=s
        }
        guard let f=frame,cursor==n,let px=CMSampleBufferGetImageBuffer(f) else {throw Failure("Missed frame \(n)")}
        return px
    }
}
extension CIImage {
    func scale(_ s:CGFloat)->CIImage { self.transformed(by:CGAffineTransform(scaleX:s,y:s)) }
    func place(_ x:CGFloat,_ y:CGFloat)->CIImage { self.transformed(by:CGAffineTransform(translationX:x,y:y)) }
    func jpeg(_ name:String,_ ratio:CGFloat=0.5)throws {
        let v=scale(ratio)
        let cg=gfx.createCGImage(v,from:v.extent)!
        try NSBitmapImageRep(cgImage:cg).representation(using:.jpeg,properties:[.compressionFactor:0.94])!.write(to:URL(fileURLWithPath:name+".jpg"))
    }
}

let background = CIColorKernel(source:"""
kernel vec4 background(__sample plate){
    vec2 uv=destCoord()/vec2(1920.,1080.);
    vec3 c=plate.rgb;
    vec3 w=vec3(.88,.99,1.11);
    c=clamp((c-vec3(.374,.34,.312))*1.16+.342,0.,1.);
    c=mix(c*w, c*vec3(1.16,1.059,.86),clamp(.9*c.g,0.,1.));
    c=mix(vec3(.011,.041,.082),vec3(.996,.97,.91),smoothstep(vec3(.03),vec3(.968),c));
    c*=vec3(.94,.963,.97);
    vec2 d=(uv-vec2(.5,.58))*vec2(1.33,.94);
    c*=1.04-dot(d,d)*.58;
    return vec4(c,1.);
}
""")!
let composite = CIColorKernel(source:"""
kernel vec4 addPerson(__sample plate,__sample raw,__sample mask,__sample edge,__sample bloom){
    vec3 base=plate.rgb;
    vec2 uv=destCoord()/vec2(1920.,1080.);
    float a=mask.r;
    float sharp=a-edge.r;
    vec3 near=raw.rgb;
    vec3 pale=vec3(.128,.310,.114);
    float l=dot(near,pale);
    vec3 cool=vec3(.004,.019,.040);
    vec3 warm=vec3(1.,.666,.364);
    vec3 tinted=cool+mix(vec3(.45,.64,.83),warm*2.16,smoothstep(.036,.22,l))*min(.228,l);
    vec3 spill=bloom.rgb*.84+warm*.17;
    tinted+=spill*max(0.,sharp)*.59;
    vec3 c=mix(base,tinted,clamp(a,0.,1.));
    return vec4(c,1.);
}
""")!
extension CIImage {
   func soft(_ size:Double)->CIImage {
       self.clampedToExtent().applyingFilter("CIGaussianBlur",parameters:[kCIInputRadiusKey:size]).cropped(to:self.extent)
   }
}

struct Coords {
    let xy:[Double]
    var n:Int {xy.count/2}
    func point(_ index:Int)->CGPoint {
        let i=(index+n)%n*2
        return CGPoint(x:xy[i],y:540-xy[i+1])
    }
    func ctrl(_ pivot:Int,_ factor:Double)->CGPoint {
        let a=point(pivot-1),b=point(pivot),c=point(pivot+1)
        return CGPoint(x:b.x+factor*(c.x-a.x)/6,y:b.y+factor*(c.y-a.y)/6)
    }
    func mask()->CIImage {
        let path=CGMutablePath()
        path.move(to:point(0))
        for i in 0..<n {
            path.addCurve(to:point(i+1),control1:ctrl(i,0.91),control2:ctrl(i+1,-0.91))
        }
        path.closeSubpath()
        let ctx=CGContext(data:nil,width:1920,height:1080,bitsPerComponent:8,bytesPerRow:1920,space:CGColorSpaceCreateDeviceGray(),bitmapInfo:CGImageAlphaInfo.none.rawValue)!
        ctx.scaleBy(x:2,y:2)
        ctx.setFillColor(gray:0,alpha:1)
        ctx.fill(CGRect(x:0,y:0,width:960,height:540))
        ctx.setFillColor(gray:1,alpha:1)
        ctx.addPath(path)
        ctx.fillPath()
        return CIImage(cgImage:ctx.makeImage()!,options:[.colorSpace:NSNull()])
    }
}

let componentOrder=["outerLeft","leftHand","innerLeft","head","innerRight","rightHand","outerRight"]
typealias Tracks = [String:[Int:[Double]]]
struct Exposure:Codable {
    let output:Int
    let subjectFrame,stadiumFrame:Int
    let personScale,personX,fieldScale,fieldBlur,handBlur:Double
}
struct Chart:Codable {
    let subject,stadium:Int
    let frames:[Exposure]
    let silhouette:Tracks
}
func sample(_ track:[Int:[Double]], _ n:Int)->[Double] {
    if let points=track[n] { return points }
    let keys=track.keys.sorted()
    let b=keys.firstIndex(where:{$0>n})!,a=b-1
    let low=keys[max(0,a-1)],high=keys[min(keys.count-1,b+1)]
    let from=keys[a],to=keys[b]
    let width=Double(to-from),t=Double(n-from)/width
    let p0=track[low]!,p1=track[from]!,p2=track[to]!,p3=track[high]!
    let f0=width/Double(to-low),f1=width/Double(high-from)
    return p1.indices.map { j in
        let v0=(p2[j]-p0[j])*f0,v1=(p3[j]-p1[j])*f1
        let a=p1[j]+t*t*(3-2*t)*(p2[j]-p1[j])
        return a+t*(1-t)*((1-t)*v0-t*v1)
    }
}
let mixBlur=CIColorKernel(source:"""
kernel vec4 blendMotion(__sample mask,__sample soft){
   float t=smoothstep(235.,885.,destCoord().y);
   return mix(mask,soft,t);
}
""")!
func run()throws {
    let args=CommandLine.arguments
    guard args.count>=4 else { throw Failure("Use Crowd <silent 4K sources> <Crowd.json> <fresh PNG output directory> [proof directory]") }
    let src=URL(fileURLWithPath:args[1]),recipe=URL(fileURLWithPath:args[2]),dest=URL(fileURLWithPath:args[3])
    let proof=args.count>4 ? URL(fileURLWithPath:args[4]):nil
    let chart=try JSONDecoder().decode(Chart.self,from:Data(contentsOf:recipe))
    guard chart.frames.map({$0.output})==Array(1...45),
          componentOrder.allSatisfy({ part in
              guard let track=chart.silhouette[part],let first=track[256],track[300] != nil else {return false}
              return first.count>2 && first.count%2==0 && track.values.allSatisfy({$0.count==first.count})
          }) else { throw Failure("Check supplied contour chart") }
    let fm=FileManager.default
    guard !fm.fileExists(atPath:dest.path) else {throw Failure("Use a fresh directory")}
    try fm.createDirectory(at:dest,withIntermediateDirectories:true)
    if let proof {try fm.createDirectory(at:proof,withIntermediateDirectories:true)}
    var fore=try Track(src,chart.subject,chart.frames[0].subjectFrame)
    var stadium=try Track(src,chart.stadium,chart.frames[0].stadiumFrame)
    for f in chart.frames {
        try autoreleasepool {
            let full=CIImage(cvPixelBuffer:try stadium.get(f.stadiumFrame))
            let source=CIImage(cvPixelBuffer:try fore.get(f.subjectFrame))
            let z=f.fieldScale
            let cropped=full.scale(z*0.5).place((1-z)*960,(1-z)*540).cropped(to:box)
            let field=background.apply(extent:box,arguments:[cropped.soft(f.fieldBlur)])!
            let coords=Coords(xy:componentOrder.flatMap {sample(chart.silhouette[$0]!,f.subjectFrame)})
            let mask0=coords.mask().soft(1.85)
            var matte=mask0
            if f.handBlur>0.25 {
                let soft=mask0.applyingFilter("CIMotionBlur",parameters:[kCIInputRadiusKey:f.handBlur,kCIInputAngleKey:Double.pi/2])
                matte=mixBlur.apply(extent:box,arguments:[mask0,soft])!
            }
            let s=f.personScale,x=f.personX
            let front=source.scale(s*0.5).place(x,0)
            let mask=matte.scale(s).place(x,0)
            let result=composite.apply(extent:box,arguments:[field,front,mask,mask.soft(11),field.soft(21)])!
            let label=String(format:"%04d",f.output)
            let file=dest.appendingPathComponent(label+".png")
            try gfx.writePNGRepresentation(of:result,to:file,format:.RGBA8,colorSpace:space,options:[:])
            guard let layer=CIImage(contentsOf:file),layer.extent==box else {throw Failure("Readback \(label)")}
            if let proof {try layer.jpeg(proof.appendingPathComponent(label).path)}
            print(label,"←",f.subjectFrame,f.stadiumFrame)
        }
    }
}
do {try run()} catch {
    FileHandle.standardError.write(Data("Crew: \(error)\n".utf8))
    exit(1)
}
