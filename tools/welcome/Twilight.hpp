#pragma once
#include "Drawing.hpp"

// A layered sky, backlit cloud edges and three receding mountain ridges.
struct Field {
    std::array<float,256*256> table;
    Field(){Rand r{882};for(float& n:table)n=float(r(-1,1));}
    float sample(float x,float y)const{
        int ix=int(floorf(x)),iy=int(floorf(y));
        float u=x-ix,v=y-iy;
        u*=u*(3-2*u);v*=v*(3-2*v);
        int x0=ix&255,x1=(ix+1)&255,y0=(iy&255)<<8,y1=((iy+1)&255)<<8;
        return (table[x0+y0]*(1-u)+table[x1+y0]*u)*(1-v)+
               (table[x0+y1]*(1-u)+table[x1+y1]*u)*v;
    }
    float fractal(float x,float y,int oct=6)const{
        float sum=0,k=.56;
        for(int i=0;i<oct;i++){
            sum+=k*sample(x,y);
            float xx=x*1.81f+y*.87f+120;
            y=y*1.81f-x*.87f-21;x=xx;
            k*=.54f;
        }
        return sum;
    }
};
const Field noise;
void twilight(Canvas& img){
    Rand r{3028};
    for(int iy=0;iy<img.h;iy++){
        double y=iy*.5,progress=y/bank;
        if(y>bank+3)break;
        RGB base=mix(color(0x040f26),color(0x102650),progress*1.7);
        base=mix(base,color(0x33508b),smooth(.22,.88,progress));
        base=mix(base,color(0xd38b9b),smooth(.71,1.02,progress));
        for(int ix=0;ix<img.w;ix++){
            double x=ix*.5,d=(x-672)/632;
            double warmth=exp(-sq(d*1.9))*smooth(.17,.99,progress);
            double grain=noise.fractal(x/266.,y/123.,4);
            RGB sky=mix(base,color(0x805481),warmth*.86);
            sky=mix(sky,color(0xff9061),warmth*smooth(.65,.98,progress)*1.39);
            sky=mix(sky,color(0xffda95),exp(-sq(d*4)-sq((y-507)/88))*.94);
            sky+=color(0x244d93)*float(exp(-sq((x-960)/290)-sq((y-140)/165))*.27);
            sky+=color(0x16325b)*float(exp(-sq((x-1040)/442)-sq((y-286)/142))*.30);
            // Long, thin high clouds with a softer, warm lower rim.
            double u=(x+grain*19)/244,v=(y+.115*x+32*grain)/72;
            double f=noise.fractal(u+4.3,v+6.3);
            double l=noise.fractal(u*1.27-2,v*2.1,5);
            double m=noise.fractal(u*.82+3.11,(y-x*.043+9*grain)/13.,4);
            double t=f+.32*l+.23*m;
            double alpha=smooth(-.08,.48,t)*smooth(40,330,y);
            auto cloud=mix(color(0x253867),color(0x723e62),warmth);
            cloud=mix(cloud,color(0xf68e61),.42*warmth*sq(1-alpha));
            sky=mix(sky,cloud,alpha*(.14+.40*warmth));
            double line=smooth(.05,.28,t)*(1-smooth(.16,.34,t))*
                smooth(.10,.42,m-l*.45)*smooth(.50,.85,progress);
            sky+=color(0xe48260)*float(line*(.19+.37*warmth));
            double haze=(.60+.54*warmth)*smooth(.10,.85,progress);
            sky+=color(0x4b5075)*float((grain*.33+l*.17+m*.11)*haze);
            double band=noise.fractal(x/214+9,(y+x*.076+grain*15)/18,6);
            double cirrus=smooth(.18,.56,band+.3*l)*smooth(208,383,y)*exp(-sq((x-660)/369));
            sky=mix(sky,color(0xff9a72),cirrus*(.06+.45*warmth));
            sky+=color(0xe4816a)*float(cirrus*line*.35);
            // A protected dark field gives the type contrast on a small screen.
            double shade=exp(-pow((x-292)/373,4)-pow((y-201)/203,4));
            sky=mix(sky,color(0x06142e),shade*.72);
            sky*=float(1-.25*pow(std::abs(d),2)-.12*sq((y-310)/300));
            sky+=float(r(-1.3,1.3));
            img.data[ix+iy*img.w]=BGRA::from(sky);
        }
    }
    img.halo(677,494,300,91,color(0xff9c60),.41);
    img.halo(659,501,156,56,color(0xffefaa),.57);
    for(int layer=0;layer<3;layer++){
        for(int ix=0;ix<img.w;ix++){
            double x=ix*.5;
            double n=noise.fractal(x/165.,23+layer*6,7)*.7+.3;
            double valley=.4+.7*sq((x-655)/590.);
            double y=477+layer*14-(n+.1)*95*valley;
            double ambient=exp(-sq((x-666)/248.));
            RGB c=mix(color(0x565180),color(0xe79778),ambient);
            c=mix(c,color(0x192d53),layer*.24);
            img.rect(x,y,.5,bank-y+1,c,.51);
        }
    }
}
