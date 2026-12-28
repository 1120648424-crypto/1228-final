#pragma once
#include "Twilight.hpp"

const RGB lamp=color(0xffdf9c),amber=color(0xff953e),ice=color(0x8bc8fb);
struct Speck { double x,y,phase;RGB color; };
struct Night {
    Canvas& c;
    Rand r{33284};
    std::vector<Speck> sockets,beacons;
    void pin(double x,double y,RGB tint,double radius,double alpha=1){
        c.halo(x,y,radius*5,radius*5,tint,.29*alpha);
        c.oval(x,y,radius,radius,mix(tint,color(0xfff9dd),.42),alpha);
    }
    void beacon(double x,double y){
        beacons.push_back({x,y,r(0,tau),color(0xff4822)});
    }

    // Each floor carries a mixture of warm interior light and cool sky.
    // Stripes, mullions and several window bays per suite give every facade
    // a separate scale and proportion.
    void tower(double x,double y,double w,double depth,double story,int style=0){
        double height=bank-y,fog=.04+.75*depth;
        double sun=exp(-sq((x-663)/223));
        auto haze=mix(color(0x365583),color(0xfb986b),sun);
        auto glass=mix(color(0x0a1831),color(0x25467a),r(0,.94));
        auto face=mix(glass,haze,fog);
        auto turn=mix(color(0x091730),haze,fog*.9);
        double angle=r(.15,.48),corner=x+w*angle;
        double rise=(1-depth)*std::max(.7,.077*w);
        RGB reflection=mix(color(0x6183bc),color(0xff9e72),r(.14,.95));
        c.grad({{x,y+rise},{corner,y},{corner,bank},{x,bank}},
            {x,y},{x,bank},mix(face,reflection,.37*(1-depth)),mix(turn,haze,.15));
        c.grad({{corner,y},{x+w,y+rise*.58},{x+w,bank},{corner,bank}},
            {x,y},{x,bank},face,turn);
        if(style==1||r()<.3){
            c.rect(x+w*.19,y-3,w*.62,4,turn);
            for(int p=0;p<3;p++)c.rect(x+w*r(.26,.8),y-r(3,7),r(.8,3.4),5,turn);
        }
        if(r()>.84){
            double tip=y-r(6,18)*(1-.54*depth);
            c.line(corner,tip,corner,y,turn,.75);
            if(depth<.5)beacon(corner,tip);
        }
        double spacing=std::max(1.6,story*r(.43,.85));
        int bay=2+r.choose(6),levels=int(height/story);
        float tint=r(.25,.65),fill=r(.21,.57);
        bool stripes=(r()<.27);
        for(int j=0;j<levels;j++){
            double v=y+1.4+j*story;
            bool occupied=(r()<.53);
            RGB lit=r()<tint?mix(lamp,amber,r(.03,.7)):mix(ice,color(0xecffff),r());
            double power=r(.53,.99)*(1-.6*depth);
            double duty=occupied?fill*1.48:fill*.36;
            if(stripes&&(j%3)==1)c.line(x,v+story*.63,x+w,v+story*.63,ice,.53,.32*(1-depth));
            bool office=false;
            for(int i=0;i<int(w/spacing)-1;i++){
                double u=x+.82+i*spacing;
                double off=u<corner?(corner-u)/(corner-x):(u-corner)*.58/(x+w-corner);
                if(i%bay==0)office=r()<duty;
                bool on=office?r()>.16:r()<duty*.28;
                double b=power*(on?r(.36,1):r(.04,.13));
                auto cc=on?lit:ice;
                double yy=v+off*rise;
                c.rect(u,yy,spacing*(stripes?.91:.68),story*r(.24,.58),cc,b);
                if(on&&story>3&&b>.59&&r()<.043)sockets.push_back({u+.5,yy,r(0,tau),cc});
            }
        }
        if(w>14){
            for(double u=x+r(.8,2.3);u<x+w;u+=spacing*bay){
                c.line(u,y+rise,u,bank,color(0x091935),r(.35,1.7),.58*(1-depth));
            }
            c.line(corner,y,corner,bank,reflection,r(.55,1.15),.57*(1-depth));
        }
        if(w>18&&depth<.68){
            RGB edge=r()<.59?lamp:ice;
            if(r()>.45){
                c.line(x,y+rise,corner,y,edge,1.35,.78);
                c.line(corner,y,x+w,y+.58*rise,edge,1.35,.71);
            }else{
                c.rect(corner+1.5,y+1.6,w*r(.15,.37),r(1.2,2.6),edge,.85);
            }
            if(r()<.4)c.line(x+w-.4,y+1,x+w-.4,bank,edge,r(.8,2),.71);
        }
    }
    void district(double depth,double low,double high,double minw,double maxw){
        for(double x=-25;x<W;){
            double scale=.145+.915*exp(-sq((x-1007)/270.))+.3*exp(-sq((x-95)/191.));
            double w=r(minw,maxw),h=low+r(.18,1.)*(high-low)*scale;
            tower(x,bank-h,w,depth,std::min(w*.27,1.88+4.7*(1-depth)));
            x+=w*r(.72,1.13);
        }
    }

    // The slender central landmark has four offset setbacks. Angular fins
    // converge on its diamond crown and on a single illuminated mast.
    void landmark(double x,double y){
        const RGB shadow=color(0x081731),slate=color(0x204573),rim=color(0x6096c2);
        c.line(x,y-93,x,y+31,shadow,2.5);
        c.line(x,y-50,x,y+13,ice,1.3,.93);
        c.line(x,y-92,x,y-62,amber,.7);
        c.line(x,y-60,x,y+1,lamp,2.2);
        beacon(x,y-93);pin(x,y-45,lamp,1.25);
        c.polygon({{x-12,y+2},{x,y-54},{x+10,y+4}},shadow);
        for(int i=-4;i<=4;i++){
            c.line(x+i*2.58,y+6,x+i*.31,y-40+std::abs(i)*3,lamp,1.0,.80);
        }
        for(int j=0;j<5;j++){
            double w=17+8.1*j,v=y+j*(29+9*j),l=x-w,rr=x+w;
            RGB face=mix(slate,color(0x152c51),.15*j);
            double split=x-w*.24;
            c.grad({{l,v+12},{split,v-11},{split,bank},{l,bank}},
               {l,v},{l,bank},mix(rim,color(0xba7156),.32),shadow);
            c.grad({{split,v-11},{rr,v+9},{rr,bank},{split,bank}},
               {split,v},{rr,v},face,shadow);
            for(double h=v+9;h<bank-3;h+=5.28){
                bool penthouse=std::fmod(h-v,46)<7;
                auto light=r()<.68?ice:lamp;
                double level=r(.28,.87);
                for(double u=l+1.1;u<rr-1.8;u+=3.14){
                    double k=std::abs(u-split)/(u<split?split-l:rr-split);
                    double yy=h+9*k*(bank-h)/(bank-v);
                    bool occupied=penthouse||r()<.33;
                    c.rect(u,yy,1.93,2.25,light,occupied?r(.38,.97)*level:.1);
                    if(occupied&&level>.5&&r()<.06)sockets.push_back({u+.6,yy,r(0,tau),light});
                }
                c.line(split,h-2,rr,h+9*(bank-h)/(bank-v)-2,shadow,.65,.86);
            }
            for(double u=l+1.2;u<rr-1;u+=4.67){
                double k=std::abs(u-split)/(u<split?split-l:rr-split);
                c.line(u,v-9+22*k,u,bank,u<split?lamp:rim,.81,u<split?.40:.22);
            }
            for(auto [u,z]:{P{l,v+12},P{split,v-11},P{rr,v+9}}){
                c.line(u,z,u,bank,shadow,3.8);
                c.line(u,z,u,bank,u==rr?ice:lamp,1.29,.93);
            }
            c.line(l,v+12,split,v-11,lamp,2.2);
            c.line(split,v-11,rr,v+9,ice,1.65);
            pin(split,v-11,lamp,1.47);
        }
    }
    void prism(double x,double y,double w){
        double m=x+.63*w,h=bank-y;
        const RGB glass=color(0x163665),shadow=color(0x071733);
        c.grad({{x,y+38},{m,y},{m,bank},{x,bank}},{x,y},{m,y},color(0x684d66),glass);
        c.grad({{m,y},{x+w,y+6},{x+w,bank},{m,bank}},{m,y},{x+w,bank},shadow,glass);
        for(double v=y+8;v<bank;v+=4.7){
            auto base=r(.18,1);
            for(double u=x+1;u<x+w-2;u+=3.2){
                double drop=std::max(0.,(m-u)*38/(m-x));
                double off=v+drop*(1-(v-y)/h);
                c.rect(u,off,2.3,2.1,r()<.36?lamp:ice,base*(r()<.44?.7:.16));
            }
        }
        for(double v=y;v<bank-28;v+=66){
            c.polygon({{m,v},{m,v+65},{x,v+44}},ice,.105);
            c.line(x,v+44,m,v+65,ice,.8,.65);
            c.line(m,v,x,v+44,ice,1.2,.87);
            c.line(m,v,x+w,v+52,ice,1,.54);
        }
        for(double u=x;u<x+w;u+=7){
            double drop=std::max(0.,(m-u)*38/(m-x));
            c.line(u,y+drop+6,u,bank,shadow,.95,.72);
        }
        c.line(x,y+38,x,bank,lamp,2,.96);
        c.line(x,y+38,m,y,lamp,1.85);
        c.line(m,y,x+w,y+6,ice,1.65);
        c.line(m,y,m,bank,ice,1.65,.8);
        c.line(x+w,y+6,x+w,bank,color(0x437ff6),2.2,.9);
        beacon(m,y-.43);
    }
    void rotunda(double x,double y,double w){
        auto shadow=color(0x0b1a33);
        c.rect(x-18,y-22,36,28,shadow);
        c.line(x-18,y-22,x+18,y-22,lamp,1.5);
        c.line(x+9,y-40,x+9,y-22,color(0x1f314f),1.5);
        beacon(x+9,y-40);
        double arc=w*.19;
        c.oval(x,y,w,arc,shadow);
        c.rect(x-w,y,2*w,bank-y,shadow);
        for(double u=-w;u<w;u+=1){
            double s=u/w;
            double v=y+arc*sqrt(std::max(0.,1-s*s));
            RGB face=mix(shadow,color(0x30578d),exp(-sq((s+.02)/.34)));
            face=mix(face,color(0xaa7261),.84*exp(-sq((s+.77)/.21)));
            c.rect(x+u,v,1,bank-v,face);
        }
        for(int f=0;f<40;f++){
            double v=y+f*6.13;
            if(v>bank-5)break;
            double u=x-w,drop=0;
            auto lit=r()<.65?lamp:ice;
            double brightness=r(.56,.91);
            for(int j=1;j<34;j++){
                double a=M_PI*j/33,xx=x-w*cos(a);
                double yy=arc*sin(a)*(bank-v)/(bank-y);
                bool rim=f<2||f%11==0;
                c.line(u,v+drop,xx,v+yy,rim?lamp:ice,rim?1.70:.66,rim?.92:.41);
                c.line(u,v+drop+2.6,xx-.42,v+yy+2.6,lit,2.24,r()<.40?brightness:.067);
                c.line(u,v+drop+1,u,v+drop+5.5,shadow,.88,.65);
                u=xx;drop=yy;
            }
        }
        pin(x-w,y,lamp,1.24);
    }
    void shore(){
        // Riverfront terraces and the rhythm of bollard lights.
        c.rect(0,bank-9,W,12,color(0x101d34));
        for(double x=-6;x<W;){
            double w=r(12,70),h=r(6,28);
            c.rect(x,bank-h,w,h-2,color(0x0b172a));
            c.line(x,bank-h,x+w,bank-h,ice,1.2,r(.27,.78));
            for(double u=x+2;u<x+w-3;u+=4){
                c.rect(u,bank-h+2,2.4,h*.33,lamp,r(.14,.97));
            }
            x+=w+r(5,17);
        }
        for(int i=0;i<863;i++){
            double x=r(0,W),h=r(2,14);
            c.oval(x,bank-6,r(2,9),h,color(0x071526),r(.69,1));
        }
        for(double x=-2;x<W;x+=r(10,23)){
            double h=r(7,13);
            c.line(x,bank-1,x,bank-h,color(0x0b1422),1.3);
            auto tint=r()<.86?lamp:ice;
            pin(x,bank-h,tint,r(.78,1.75),.96);
            c.line(x-6,bank-3,x+r(6,17),bank-3,tint,1.4,r(.32,.86));
        }
        c.rect(0,bank-1,W,2,color(0x081224));
    }
    void draw(){
        twilight(c);
        district(.85,52,198,10,32);
        district(.66,44,259,12,39);
        c.halo(629,490,335,119,color(0xff9e57),.46);
        district(.42,35,270,16,49);
        tower(704,372,29,.32,3.7);
        tower(765,329,41,.31,4.3);
        tower(905,306,59,.28,5.1);
        prism(813,213,71);
        tower(880,355,37,.31,4);
        tower(1178,224,81,.28,4.9);
        tower(1219,296,56,.3,5);
        landmark(969,157);
        tower(1024,255,59,.14,5.7);
        tower(1082,328,62,.29,4.3);
        rotunda(1148,274,39);
        tower(1194,353,89,.12,6.1);
        district(.17,22,138,19,45);
        c.halo(663,476,274,91,color(0xff9c52),.53);
        c.halo(648,468,153,44,color(0xffbd71),.70);
        c.halo(647,472,75,19,color(0xffde9d),.63);
        c.halo(903,483,232,128,color(0x4268b0),.27);
        c.halo(1138,435,207,78,color(0x406196),.18);
        district(.04,17,86,17,53);
        shore();
    }
};
