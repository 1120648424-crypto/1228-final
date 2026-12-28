#pragma once
#include "Bridge.hpp"

// Sample the reflected skyline along moving, anisotropic surface normals.
// Water uses travelling waves whose frequencies are integer multiples of
// 1/10 Hz. Every layer has analytical positions at phase 0 and phase 1.
struct Waves {
    struct Component {float s,c;};
    using Wave=std::array<Component,5>;
    std::vector<Wave> field;
    std::array<RGB,W> piers;
    static constexpr int frequencies[]={1,2,3,4,6};
    Waves():field((H-bank)*W){
        // Glare stretches vertically from bright windows and bank lights.
        Rand r{76215};
        std::fill(piers.begin(),piers.end(),RGB{0,0,0});
        for(double x=0;x<W;x+=r(12,49)){
            double width=r(1.7,10);
            double power=r(.17,.95);
            RGB tint=r()>.5?ice:lamp;
            for(int k=0;k<W;k++)piers[k]+=tint*float(power*exp(-sq((k-x)/width)));
        }
        for(int k=0;k<W;k++){
            piers[k]+=lamp*float(1.4*exp(-sq((k-643)/62))+.89*exp(-sq((k-639)/20)));
            piers[k]+=ice*float(.91*exp(-sq((k-861)/28))+.9*exp(-sq((k-989)/47)));
            piers[k]+=amber*float(.57*exp(-sq((k-938)/11))+.65*exp(-sq((k-1155)/23)));
        }
        for(int y=0;y<H-bank;y++){
            double depth=1./(y+123);
            for(int x=0;x<W;x++){
                float side=(x-640)*depth;
                float u=side*2,v=depth*3000;
                float warp=noise.fractal(u,v*3,4);
                double px=(x-640)*depth*165;
                double pz=-depth*35765;
                double phase[]={
                    pz*.36+px*.022+2.1*warp,
                    pz*.72-px*.056+noise.fractal(u*4,v*.3)*3.1,
                    pz*1.41+px*.14+1.72*warp,
                    pz*2.4+px*.23+noise.fractal(u*8,v*4,3)*2.,
                    pz*4.7-px*.51+3.3*warp
                };
                auto& row=field[y*W+x];
                for(int i=0;i<5;i++)row[i]={float(sin(phase[i])),float(cos(phase[i]))};
            }
        }
    }
    void draw(const Pixels& city,const Pixels& soft,Pixels& out,double time)const{
        Wave angle;
        for(int i=0;i<5;i++){
            double a=tau*time*frequencies[i];
            angle[i]={float(sin(a)),float(cos(a))};
        }
        auto sample=[](const Pixels& img,float x,float y){
            x=std::clamp(x,0.f,float(W-2));
            y=std::clamp(y,0.f,float(bank-2));
            int l=int(x),t=int(y),i=l+W*t;
            float u=x-l,v=y-t;
            return (img[i]*(1-u)+img[i+1]*u)*(1-v)+(img[i+W]*(1-u)+img[i+W+1]*u)*v;
        };
        for(int y=0;y<H-bank;y++){
            float progress=float(y)/(H-bank),size=std::pow(progress,.74f);
            float sweep=1.8f+size*114;
            for(int x=0;x<W;x++){
                auto& w=field[y*W+x];
                float n[5];
                for(int j=0;j<5;j++)n[j]=w[j].s*angle[j].c+w[j].c*angle[j].s;
                float z=.53f*n[0]+.42f*n[1]+.36f*n[2]+.26f*n[3]+.16f*n[4];
                float side=.41f*n[1]-.34f*n[2]+.15f*n[3]+.36f*n[4];
                float u=x+(3+size*20)*side;
                float v=bank-2-std::abs(y*.90f+z*sweep);
                RGB back=sample(soft,u,v);
                RGB light=sample(city,u,v);
                RGB streak=sample(soft,x+12*side,bank-5-std::abs(12+z*(size*55+12)));
                RGB shade=color(0x091e3d);
                double edge=sq((x-648)/645.);
                float fresnel=.76f-.45f*size+.21f*sat(-z);
                RGB water=mix(shade,mix(back,light,.31),fresnel);
                float flash=smooth(.33,1.33,z+side*.28);
                float pearl=smooth(.28,.89,z+.16*n[1]+.17*n[4])*smooth(1.1,.69,z);
                auto distance=waterline(x)-deck(x)+waterline(x)-bank;
                float glint=exp(-sq((y+z*sweep*.69-distance)/(16+size*29)));
                water+=streak*((.025f+.32f*flash)*(1-progress*.36f));
                RGB tint=piers[std::clamp(int(u),0,W-1)];
                water+=tint*((.053f+.18f*pearl+.13f*flash)*(1-progress*.41f));
                water+=amber*(float(smooth(784,622,x))*glint*(.07f+.35f*pearl));
                for(double tower:{54.,498.,608.}){
                    double s=scaleAt(tower);
                    double half=std::max(0.,1.-std::abs(u-tower)/(48*s));
                    double m=smooth(0,.24,half)*smooth(0,10,bank+y-waterline(tower));
                    water=mix(water,color(0x071123),.69*m);
                    water+=amber*float(m*flash*.55*(1.-half));
                }
                water+=RGB{63.f,114.f,197.f}*(.07f*flash);
                water*=float(1-.21*edge-.22*progress);
                out[W*(y+bank)+x]=water;
            }
        }
    }
};
struct Animation {
    Canvas skyline{2},frame;
    Night city{skyline};
    Waves waves;
    Pixels still,base,soft,out;
    std::vector<Speck> stars;
    Animation(){
        city.draw();
        CGContextFlush(skyline.ctx);
        std::fill(skyline.data.begin()+bank*4*W,skyline.data.end(),BGRA{0,0,0,0});
        suspension(city);
        still=skyline.reduce();
        base=bloom(still);
        soft=blur(base,3,2);
        out=base;
        Rand r{918030};
        for(int i=0;i<180;i++){
            double x=r(0,W),y=r(0,310);
            if(x>115&&x<647&&y>93)continue;
            if(y>260&&x>746)continue;
            if(x>775&&x<1220&&y>111)continue;
            if(x>955&&x<991&&y>56)continue;
            stars.push_back({x,y,r(0,tau),mix(ice,lamp,r(0,.54))});
        }
    }
    void spot(double x,double y,RGB rgb,float radius,double power,double spread=1){
        double size=radius*4;
        int left=std::max(0,int(x-size*spread)),right=std::min(W,int(x+size*spread+1));
        int top=std::max(0,int(y-size)),bottom=std::min(H,int(y+size+1));
        for(int j=top;j<bottom;j++)for(int i=left;i<right;i++){
            double d=(sq((i+.5-x)/spread)+sq(j+.5-y))/sq(radius);
            float k=float(power*(.84*exp(-d*1.12)+.16*exp(-d*.13)));
            out[j*W+i]+=rgb*k;
        }
    }
    void animateLights(double t){
        double a=tau*t;
        int j=0;
        for(auto star:stars){
            bool large=(j%21)==3;
            double level=.18+.13*sin(star.phase+a*(1+j%2));
            double x=star.x+.68*cos(a+star.phase),y=star.y+.33*sin(a+star.phase);
            spot(x,y,star.color,large?1.28:.4+star.phase*.06,level+(large?.19:0));
            if(large)spot(x,y,star.color,.31,level*.72,4.8);
            j++;
        }
        for(auto s:city.sockets){
            double x=s.x,y=s.y;
            // Respect the visible silhouette where foreground buildings
            // conceal windows of the more distant districts.
            if(x<1||x>=W-1||y>=bank||maximum(still[int(y)*W+int(x)])<79)continue;
            spot(x,y,s.color,.93,(sin(a+s.phase)+1)*.092,1.66);
        }
        for(auto s:city.beacons){
            if(s.x<1||s.x>=W-1||s.y>390)continue;
            double k=.09+.95*pow(.5+.5*cos(a*4+s.phase),4);
            spot(s.x,s.y,s.color,3,.43*k);
            spot(s.x,s.y,color(0xff643c),1.2,1.29*k);
        }
        // A two-way current of headlamps, with vanishing-point foreshortening.
        for(int direction:{-1,1}){
            Rand rng{direction>0?8102u:939u};
            std::array<double,6> separation,width;
            for(int i=0;i<6;i++){separation[i]=rng();width[i]=rng(1.7,5.1);}
            for(int i=0;i<42;i++){
                double d=std::fmod(i+separation[i%6]+direction*t*6+42.,42.);
                double q=d/42.,x=790-828/(1+q*7.3);
                double m=scaleAt(x),v=deck(x)-(direction>0?3.1:1.2)*m;
                double strength=smooth(.99,.89,q)*smooth(0,.009,q);
                RGB tint=direction>0?color(0xff5017):color(0xe8ebff);
                spot(x,v,tint,m*.88+.35,strength*1.1,width[i%6]);
                spot(x,v,tint,m*3.1+.24,strength*.22,1.9);
            }
        }
    }
    void lettering(double t){
        typography(frame);
        const double x=163,y=129;
        RGB orange=color(0xffb260);
        frame.oval(x,y,4.7,4.7,orange);
        for(int i=0;i<2;i++)for(double side:{-1.,1.}){
            double radius=i==0?11.5:19.5;
            double phase=tau*2*t-i*1.38;
            double f=.75+.25*cos(phase),angle=side<0?M_PI:0;
            CGContextSetLineWidth(frame.ctx,3.6);
            CGContextSetRGBStrokeColor(frame.ctx,orange.x/255.,orange.y/255.,orange.z/255.,f);
            CGContextBeginPath(frame.ctx);
            CGContextAddArc(frame.ctx,x,y,radius,angle-.78,angle+.78,0);
            CGContextStrokePath(frame.ctx);
        }
    }
    void render(int frameID){
        double t=double(frameID)/frames;
        out=base;
        animateLights(t);
        waves.draw(out,soft,out,t);
        for(int y=bank;y<607;y++)for(int x=0;x<756;x++){
            int k=y*W+x;
            if(maximum(still[k])>.1){
                int p=4*y*W+2*x;
                const auto* px=&skyline.data[p];
                float a=(px[0].a+px[1].a+px[W*2].a+px[W*2+1].a)/(255.f*4);
                out[k]=out[k]*(1.f-a)+base[k];
            }
        }
        // Pixel-filter the subpixel wave crests before 4:2:0 conversion.
        for(int i=0;i<W*H;i++){
            auto rgb=out[i];
            if(i>=(bank+1)*W&&i<(H-1)*W)
                rgb=rgb*.64f+(out[i-W]+out[i+W])*.18f;
            frame.data[i]=BGRA::from(rgb);
        }
        lettering(t);
    }
};
