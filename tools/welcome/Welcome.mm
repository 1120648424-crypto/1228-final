#include "River.hpp"

int main(int argc,char** argv){
    @autoreleasepool{
        if(argc!=3){
            fprintf(stderr,"usage: welcome preview|frames DIRECTORY\n");
            return 64;
        }
        try{
            NSString* dir=[NSString stringWithUTF8String:argv[2]];
            std::string mode=argv[1];
            Animation animation;
            if(mode=="preview"){
                animation.render(0);
                animation.frame.write([dir stringByAppendingPathComponent:@"preview.png"]);
                animation.render(75);
                animation.frame.write([dir stringByAppendingPathComponent:@"quarter.png"]);
                return 0;
            }
            if(mode!="frames")return 64;
            NSMutableString *list=[NSMutableString string];
            std::vector<BGRA> first;
            for(int i=0;i<frames;i++)@autoreleasepool{
                animation.render(i);
                if(i==0)first=animation.frame.data;
                NSString* name=[NSString stringWithFormat:@"shot-%04d.png",i];
                animation.frame.write([dir stringByAppendingPathComponent:name]);
                [list appendFormat:@"%@\n",name];
                if(i%60==0)fprintf(stderr,"%d/%d\n",i,frames);
            }
            animation.render(frames);
            double err=0;
            for(int i=0;i<W*H;i++)err+=maximum(__builtin_elementwise_abs(
                first[i].rgb()-animation.frame.data[i].rgb()));
            fprintf(stderr,"Analytic seam error = %.8f per pixel\n",err/(W*H));
            if(err>W*H*.002)throw std::runtime_error("period check failed");
            if(![list writeToFile:[dir stringByAppendingPathComponent:@"frames.txt"]
                atomically:YES encoding:NSUTF8StringEncoding error:nullptr])return 1;
        }catch(const std::exception& error){
            fprintf(stderr,"welcome: %s\n",error.what());
            return 1;
        }
    }
    return 0;
}
