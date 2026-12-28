// Decode the final H.264. The delivered poster is a JPEG of sample zero,
// including the same subsampling and colour conversion as the movie.
#import <AVFoundation/AVFoundation.h>
#include "Drawing.hpp"

using Pic=std::vector<BGRA>;
double difference(const Pic& a,const Pic& b,int left,int top,int right,int bottom){
    uint64_t sum=0;
    for(int y=top;y<bottom;y++)for(int x=left;x<right;x++){
        int p=y*W+x;
        sum+=abs(a[p].r-b[p].r)+abs(a[p].g-b[p].g)+abs(a[p].b-b[p].b);
    }
    return double(sum)/(3.*(right-left)*(bottom-top));
}

int main(int argc,char** argv){
    if(argc!=3&&argc!=4){
        fprintf(stderr,"usage: poster VIDEO.mp4 POSTER.jpg [PROOF_DIRECTORY]\n");
        return 64;
    }
    @autoreleasepool{
        NSURL* url=[NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[1]]];
        NSString* path=[NSString stringWithUTF8String:argv[2]];
        NSString* proof=argc==4?[NSString stringWithUTF8String:argv[3]]:nil;
        AVURLAsset* asset=[AVURLAsset URLAssetWithURL:url options:nil];
        NSError* error=nil;
        AVAssetReader* reader=[AVAssetReader assetReaderWithAsset:asset error:&error];
        AVAssetTrack* track=[asset tracksWithMediaType:AVMediaTypeVideo].firstObject;
        if(!reader||!track||[asset tracksWithMediaType:AVMediaTypeAudio].count)return 1;
        auto settings=@{(__bridge NSString*)kCVPixelBufferPixelFormatTypeKey:@(kCVPixelFormatType_32BGRA)};
        auto output=[AVAssetReaderTrackOutput assetReaderTrackOutputWithTrack:track outputSettings:settings];
        [reader addOutput:output];
        if(![reader startReading])return 1;
        Canvas image;
        Pic first,last;
        std::vector<double> distances;
        int index=0;
        double title=0,water=0;
        while(CMSampleBufferRef sample=[output copyNextSampleBuffer])@autoreleasepool{
            CVPixelBufferRef src=CMSampleBufferGetImageBuffer(sample);
            if(!src||CVPixelBufferGetWidth(src)!=W||CVPixelBufferGetHeight(src)!=H)return 1;
            CVPixelBufferLockBaseAddress(src,kCVPixelBufferLock_ReadOnly);
            auto pixels=static_cast<const uint8_t*>(CVPixelBufferGetBaseAddress(src));
            size_t stride=CVPixelBufferGetBytesPerRow(src);
            for(int y=0;y<H;y++)memcpy(&image.data[y*W],pixels+stride*y,W*4);
            CVPixelBufferUnlockBaseAddress(src,kCVPixelBufferLock_ReadOnly);
            CFRelease(sample);
            if(!index){
                first=image.data;
                image.write(path,true);
            }else{
                distances.push_back(difference(image.data,last,0,0,W,H));
                title=std::max(title,difference(image.data,first,139,172,630,344));
                water=std::max(water,difference(image.data,first,12,bank,1268,H));
            }
            if(proof&&(index==0||index==frames-1||index%75==0)){
                auto name=[NSString stringWithFormat:@"decoded-%03d.png",index];
                image.write([proof stringByAppendingPathComponent:name]);
            }
            last=image.data;
            index++;
        }
        if(index!=frames||reader.status!=AVAssetReaderStatusCompleted){
            fprintf(stderr,"decode: %s\n",reader.error.localizedDescription.UTF8String);
            return 1;
        }
        double seam=difference(first,last,0,0,W,H);
        double average=std::accumulate(distances.begin(),distances.end(),0.)/distances.size();
        double peak=*std::max_element(distances.begin(),distances.end());
        printf("{\"frames\":%d,\"seamMAE\":%.3f,\"adjacentMeanMAE\":%.3f,\"adjacentMaxMAE\":%.3f,"
               "\"titleMaxMAE\":%.3f,\"riverMaxMAE\":%.3f}\n",index,seam,average,peak,title,water);
        if(seam>peak*1.15||water<2||title>6)return 1;
    }
    return 0;
}
