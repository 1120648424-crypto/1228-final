// Core Graphics in a top-left, 1280×720 coordinate system. The static city is
// rendered at twice that resolution for narrow edges, cables and window bars.
#pragma once
#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <CoreText/CoreText.h>
#import <ImageIO/ImageIO.h>
#include <cmath>
#include <vector>
#include <algorithm>
#include <cstdint>
#include <array>
#include <numeric>
#include <stdexcept>

constexpr int W=1280,H=720,bank=531,frames=300;
constexpr double tau=6.283185307179586;
using RGB=float __attribute__((ext_vector_type(3)));
using P=CGPoint;
using Pixels=std::vector<RGB>;
double sq(double x){return x*x;}
double sat(double x){return std::clamp(x,0.,1.);}
double smooth(double a,double b,double x){
    double f=sat((x-a)/(b-a));return f*f*(3-2*f);
}
RGB color(unsigned v){
    return RGB{float((v>>16)&255),float((v>>8)&255),float(v&255)};
}
RGB mix(RGB a,RGB b,double t){return a+(b-a)*float(sat(t));}
double maximum(RGB c){return std::max(double(c.x),std::max(double(c.y),double(c.z)));}
struct Rand {
    uint32_t state=23935;
    uint32_t next(){
        state^=state<<13;state^=state>>17;state^=state<<5;return state;
    }
    double operator()(double a=0,double b=1){return a+(b-a)*double(next())/4294967296.;}
    int choose(int n){return int(next()%uint32_t(n));}
};
struct BGRA {
    uint8_t b,g,r,a=255;
    RGB rgb()const{return RGB{float(r),float(g),float(b)};}
    static uint8_t pack(float v){return uint8_t(std::clamp(v+.5f,0.f,255.f));}
    static BGRA from(RGB c){return {pack(c.z),pack(c.y),pack(c.x),255};}
};
struct Canvas {
    int w,h;
    std::vector<BGRA> data;
    CGContextRef ctx;
    CGColorSpaceRef space=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    Canvas(int scale=1):w(W*scale),h(H*scale),data(w*h){
        ctx=CGBitmapContextCreate(data.data(),w,h,8,w*4,space,
            kCGBitmapByteOrder32Little|uint32_t(kCGImageAlphaPremultipliedFirst));
        if(!ctx)throw std::runtime_error("bitmap allocation failed");
        CGContextTranslateCTM(ctx,0,h);
        CGContextScaleCTM(ctx,scale,-scale);
        CGContextSetLineCap(ctx,kCGLineCapRound);
        CGContextSetLineJoin(ctx,kCGLineJoinRound);
    }
    Canvas(const Canvas&)=delete;
    ~Canvas(){CGContextRelease(ctx);CGColorSpaceRelease(space);}
    void fill(RGB c,double alpha){
        CGContextSetRGBFillColor(ctx,c.x/255.,c.y/255.,c.z/255.,sat(alpha));
    }
    void rect(double x,double y,double width,double height,RGB c,double a=1){
        fill(c,a);CGContextFillRect(ctx,{x,y,width,height});
    }
    void oval(double x,double y,double rx,double ry,RGB c,double a=1){
        fill(c,a);CGContextFillEllipseInRect(ctx,{x-rx,y-ry,2*rx,2*ry});
    }
    void line(double x,double y,double xx,double yy,RGB c,double width=1,double a=1){
        CGContextSetRGBStrokeColor(ctx,c.x/255.,c.y/255.,c.z/255.,sat(a));
        CGContextSetLineWidth(ctx,width);
        CGContextBeginPath(ctx);CGContextMoveToPoint(ctx,x,y);
        CGContextAddLineToPoint(ctx,xx,yy);CGContextStrokePath(ctx);
    }
    void path(std::initializer_list<P> p){
        CGContextBeginPath(ctx);CGContextAddLines(ctx,p.begin(),p.size());CGContextClosePath(ctx);
    }
    void polygon(std::initializer_list<P> p,RGB c,double a=1){
        fill(c,a);path(p);CGContextFillPath(ctx);
    }
    void gradient(P start,P end,RGB first,RGB last,double opacity=1){
        CGFloat v[8]={first.x/255.,first.y/255.,first.z/255.,opacity,
                       last.x/255.,last.y/255.,last.z/255.,opacity};
        CGGradientRef grad=CGGradientCreateWithColorComponents(space,v,nullptr,2);
        CGContextDrawLinearGradient(ctx,grad,start,end,
            kCGGradientDrawsBeforeStartLocation|kCGGradientDrawsAfterEndLocation);
        CGGradientRelease(grad);
    }
    void grad(std::initializer_list<P> p,P a,P b,RGB top,RGB bottom,double opacity=1){
        CGContextSaveGState(ctx);path(p);CGContextClip(ctx);
        gradient(a,b,top,bottom,opacity);CGContextRestoreGState(ctx);
    }
    void halo(double x,double y,double w,double h,RGB c,double a=1){
        CGContextSaveGState(ctx);
        CGContextTranslateCTM(ctx,x,y);CGContextScaleCTM(ctx,w,h);
        CGFloat v[16];CGFloat k[4]={0,.18,.53,1},alpha[4]={a,a*.79,a*.22,0};
        for(int i=0;i<4;i++){
            v[4*i]=c.x/255.;v[4*i+1]=c.y/255.;v[4*i+2]=c.z/255.;v[4*i+3]=alpha[i];
        }
        CGGradientRef grad=CGGradientCreateWithColorComponents(space,v,k,4);
        CGContextDrawRadialGradient(ctx,grad,{0,0},0,{0,0},1,0);
        CGGradientRelease(grad);CGContextRestoreGState(ctx);
    }
    void type(NSString *s,NSString *font,double size,double tracking,double x,double baseline,
              RGB top,RGB bottom,double weight=0){
        CTFontRef face=CTFontCreateWithName((__bridge CFStringRef)font,size,nullptr);
        NSDictionary* attrs=@{(__bridge NSString*)kCTFontAttributeName:(__bridge id)face,
                              (__bridge NSString*)kCTForegroundColorFromContextAttributeName:@YES,
                              (__bridge NSString*)kCTKernAttributeName:@(tracking)};
        NSAttributedString *str=[[NSAttributedString alloc] initWithString:s attributes:attrs];
        CTLineRef text=CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)str);
        if(weight>0){
            CGContextSaveGState(ctx);
            CGContextTranslateCTM(ctx,x,baseline);CGContextScaleCTM(ctx,1,-1);
            CGContextSetTextPosition(ctx,0,0);
            CGContextSetTextDrawingMode(ctx,kCGTextStroke);
            CGContextSetLineWidth(ctx,weight);
            CGContextSetRGBStrokeColor(ctx,bottom.x/255.,bottom.y/255.,bottom.z/255.,.85);
            CTLineDraw(text,ctx);
            CGContextRestoreGState(ctx);
        }
        CGContextSaveGState(ctx);
        CGContextTranslateCTM(ctx,x,baseline);CGContextScaleCTM(ctx,1,-1);
        CGContextSetTextMatrix(ctx,CGAffineTransformIdentity);CGContextSetTextPosition(ctx,0,0);
        CGContextSetTextDrawingMode(ctx,kCGTextClip);
        CTLineDraw(text,ctx);
        gradient({0,size*.85},{0,0},top,bottom);
        CGContextRestoreGState(ctx);
        CFRelease(text);CFRelease(face);
    }
    void write(NSString *path,bool jpeg=false){
        CGContextFlush(ctx);CGImageRef img=CGBitmapContextCreateImage(ctx);
        NSURL* url=[NSURL fileURLWithPath:path];
        auto dst=CGImageDestinationCreateWithURL((__bridge CFURLRef)url,
            jpeg?CFSTR("public.jpeg"):CFSTR("public.png"),1,nullptr);
        NSDictionary *attrs=jpeg?@{(__bridge NSString*)kCGImageDestinationLossyCompressionQuality:@.97}:@{};
        if(!dst||!img)throw std::runtime_error("could not open image file");
        CGImageDestinationAddImage(dst,img,(__bridge CFDictionaryRef)attrs);
        if(!CGImageDestinationFinalize(dst))throw std::runtime_error("writing image failed");
        CFRelease(dst);CGImageRelease(img);
    }
    Pixels reduce(){
        CGContextFlush(ctx);
        Pixels out(W*H);
        for(int y=0;y<H;y++)for(int x=0;x<W;x++){
            int k=(2*y)*w+x*2;
            out[y*W+x]=(data[k].rgb()+data[k+1].rgb()+data[k+w].rgb()+data[k+w+1].rgb())*.25f;
        }
        return out;
    }
};
Pixels blur(Pixels input,int radius,int repeats){
    Pixels scratch(W*H);
    float s=1.f/(2*radius+1);
    for(int pass=0;pass<repeats;pass++){
        for(int y=0;y<H;y++){
            int k=W*y;RGB sum=0.f;
            for(int i=-radius;i<=radius;i++)sum+=input[k+std::max(0,i)];
            for(int x=0;x<W;x++){
                scratch[k+x]=sum*s;
                sum+=input[k+std::min(W-1,x+radius+1)]-input[k+std::max(0,x-radius)];
            }
        }
        for(int x=0;x<W;x++){
            RGB sum=0.f;
            for(int i=-radius;i<=radius;i++)sum+=scratch[x+W*std::max(0,i)];
            for(int y=0;y<H;y++){
                input[x+y*W]=sum*s;
                sum+=scratch[x+W*std::min(H-1,y+radius+1)]-scratch[x+W*std::max(0,y-radius)];
            }
        }
    }
    return input;
}
Pixels bloom(Pixels base){
    Pixels bright=base;
    for(auto& c:bright)c*=float(smooth(111,236,maximum(c)));
    auto small=blur(bright,2,2),wide=blur(bright,10,3),air=blur(bright,30,2);
    for(int k=0;k<W*H;k++){
        auto b=small[k]*.30f+wide[k]*.34f+air[k]*.26f;
        base[k]+=b*(1.f-base[k]*(.92f/255.f));
    }
    return base;
}
