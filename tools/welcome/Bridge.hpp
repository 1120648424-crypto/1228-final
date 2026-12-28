#pragma once
#include "City.hpp"

double scaleAt(double x){return std::max(.083,(788-x)/734);}
double deck(double x){return 519-77*scaleAt(x);}
double strand(double x){return 519-223*scaleAt(x);}
double waterline(double x){return 531+67*scaleAt(x);}
constexpr double towers[]={-391,54,498,608,659,689,708,726};

void suspension(Night& city){
    Canvas& c=city.c;
    RGB black=color(0x081225),slate=color(0x233451),copper=color(0xbf6339);
    // Two independently projected planes of suspender cables.
    for(int side:{-1,1})for(int j=0;j<7;j++){
        double x0=towers[j],x1=towers[j+1];
        double a=x0+side*23*scaleAt(x0),b=x1+side*23*scaleAt(x1);
        double oldx=a,oldy=strand(a);
        for(int i=1;i<=160;i++){
            double u=i/160.;
            double x=a+(b-a)*u,m=scaleAt(x);
            double y=deck(x)-23*m-123*sq((1-u)*sqrt(scaleAt(a))-u*sqrt(scaleAt(b)));
            if(i%5==0&&i<159){
                c.line(x,y,x,deck(x),black,1.3*m,.93);
                c.line(x+.6,y,x+.6,deck(x),copper,.71*m,.78);
                if(side==1)city.pin(x,y,lamp,1.96*m);
            }
            c.line(oldx,oldy,x,y,black,4*m);
            c.line(oldx,oldy-1.45*m,x,y-1.45*m,lamp,1.73*m);
            oldx=x;oldy=y;
        }
    }
    // Waterline piers are stored with the foreground and restored over water.
    for(int i=6;i>0;i--){
        double x=towers[i],m=scaleAt(x),foot=waterline(x);
        c.polygon({{x-46*m,foot},{x-36*m,foot-23*m},{x+34*m,foot-19*m},{x+43*m,foot}},black);
        c.line(x-36*m,foot-20*m,x+34*m,foot-17*m,slate,3*m);
        c.line(x+34*m,foot-17*m,x+41*m,foot-2*m,copper,1.2*m);
        for(int side:{-1,1}){
            double cx=x+side*23*m,base=foot-17*m,y=strand(cx);
            double l=cx-5*m,r=cx+5*m;
            c.grad({{l,y-6*m},{r,y-5*m},{r+4*m,base},{l-4*m,base}},
                {l-3*m,y},{r,y},slate,black);
            c.line(r,y-4*m,r+4*m,base,copper,3.15*m);
            c.line(l,y-3*m,l-4*m,base,ice,.88*m,.6);
            c.rect(l-1.5*m,y-8*m,13*m,6*m,copper);
            c.line(l-1.5*m,y-8*m,r+1.5*m,y-8*m,lamp,1.54*m);
            if(i<=3)city.beacon(cx,y-10*m);
            if(i>2)continue;
            for(int k=0;k<10;k++){
                double v=y+4*m+k*15*m;
                c.rect(cx-1.8*m,v,2.95*m,11.4*m,color(0x04101f));
            }
        }
        for(double v:{4.,33.,85.,136.,183.}){
            double l=x-19*m,r=x+19*m,y=strand(l)+v*m;
            c.polygon({{l,y},{r,y+4*m},{r,y+11*m},{l,y+7*m}},black);
            c.line(l,y,r,y+4*m,copper,1.47*m);
        }
    }
    // Deck, truss, running lights and rail.
    for(int i=-20;i<787;i++){
        double x=i,m=scaleAt(x),z=deck(x);
        c.rect(x,z-2*m,1.15,23*m,black);
        for(double lane:{1.,4.,18.})c.line(x,z+lane*m,x+1,z+.106+lane*m,lane==4?amber:lamp,
                                           (lane==4?2.2:1.2)*m,.91);
    }
    for(double x=0;x<782;){
        double m=scaleAt(x),z=deck(x),w=14*m;
        c.line(x,z+6*m,x+w,z+18*m,slate,1.85*m);
        c.line(x+w,z+18*m,x+w*2,z+8.1*m,slate,1.85*m);
        c.line(x,z-12*m,x,z,black,1.25*m);
        c.line(x,z-12*m,x+5*m,z-12*m,black,1.25*m);
        city.pin(x+5*m,z-11.4*m,lamp,1.74*m,.99);
        c.halo(x+5*m,z-11.4*m,24*m,22*m,amber,.38);
        x+=w*2;
    }
}

void typography(Canvas& c){
    // Lettering stays still and fully opaque throughout the loop.
    auto paper=color(0xfffdf7);
    c.type(@"GRANDSTAND",@"AvenirNext-DemiBold",23,6.05,205,138,
           color(0xffc98b),color(0xffad62));
    c.type(@"直播大厅",@"PingFangSC-Semibold",119,6.2,135,273,
           paper,color(0xfff1dd),2.4);
    c.type(@"选择平台，输入房间号或粘贴链接",@"PingFangSC-Medium",31,1.1,140,338,
           color(0xf1f5ff),color(0xe9f1ff),.2);
}
