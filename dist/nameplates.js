import * as T from './vendor/three.js';

function make(text,mine,color){
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 const font='bold 36px "Microsoft YaHei", sans-serif';
 ctx.font=font;
 canvas.width=Math.min(494,Math.ceil(ctx.measureText?.(text)?.width||text.length*36)+58);
 canvas.height=62;
 ctx.font=font;ctx.fillStyle='#091524ee';ctx.beginPath();
 ctx.roundRect(1,1,canvas.width-2,60,24);ctx.fill();
 ctx.fillStyle=color;ctx.beginPath();ctx.arc(19,31,8,0,2*Math.PI);ctx.fill();
 ctx.fillStyle=mine?'#85ffe2':'#ffffff';ctx.textBaseline='middle';
 ctx.fillText(text,36,32,canvas.width-50);
 const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
 const sprite=new T.Sprite(new T.SpriteMaterial({map,transparent:true,depthTest:false,depthWrite:false,toneMapped:false}));
 sprite.renderOrder=80;sprite.raycast=()=>{};
 return sprite;
}
// Work in centred CSS pixels, just like the sprite layout. Clip the four
// edges at the near plane before projecting, including sharp side views.
function standNames(){
 const corners=Array.from({length:4},()=>new T.Vector3())
 const edge=new T.Vector3(),bounds=new T.Box2()
 function blockScreen(camera,screen,w,h){
   bounds.makeEmpty()
   if(!screen.visible)return
   screen.updateWorldMatrix(true,false)
   for(let i=0;i<4;i++){
     corners[i].set(i===0||i===3?-.5:.5,i<2?-.5:.5,0)
       .applyMatrix4(screen.matrixWorld).applyMatrix4(camera.matrixWorldInverse)
   }
   function include(){
     edge.applyMatrix4(camera.projectionMatrix)
     edge.x*=w*.5;edge.y*=h*.5
     bounds.expandByPoint(edge)
   }
   const near=-camera.near
   for(let i=0;i<4;i++){
     const a=corners[i],b=corners[(i+1)%4]
     if(a.z<=near){edge.copy(a);include()}
     if((a.z<=near)!==(b.z<=near)){
       edge.lerpVectors(a,b,(near-a.z)/(b.z-a.z))
       include()
     }
   }
 }
 return (camera,screen,rows,size,h)=>{
   if(!rows.length)return
   const p=camera.projectionMatrix.elements,w=h*p[5]/p[0]
   blockScreen(camera,screen,w,h)
   const limit=w<540?2:w<960?3:5,labels=[]
   rows.sort((a,b)=>Number(!!b.mine)-Number(!!a.mine)||b.z-a.z)
   for(const t of rows){
     const {sprite,x,y,scale}=t
     sprite.visible=false
     if(labels.length>=limit)continue
     // Never stack labels up over a distant screen. Keep the nearest
     // complete name in a cluster and fade at the video and viewport edges.
     const edgeSpace=Math.min(w/2-Math.abs(x)-t.width/2,h/2-Math.abs(y)-size/2)
     const gap=Math.max(bounds.min.x-x-t.width/2,x-t.width/2-bounds.max.x,
                        bounds.min.y-y-size/2,y-size/2-bounds.max.y)
     const opacity=T.MathUtils.smoothstep(Math.min(edgeSpace,gap),4,18)
     if(opacity<.04)continue
     if(labels.some(other=>Math.abs(x-other.x)<(t.width+other.width)/2+8&&Math.abs(y-other.y)<size+6))continue
     labels.push(t)
     sprite.visible=true
     sprite.material.opacity=opacity
     sprite.position.set(x*scale,y*scale,t.z).applyMatrix4(camera.matrixWorld)
     sprite.scale.set(t.width*scale,size*scale,1)
   }
 }
}

export function overheadNames(scene){
 const drawStand=standNames()
 const tags=new Map(),point=new T.Vector3();
 function drop(model,entry){
   entry.sprite.removeFromParent();
   entry.sprite.material.map.dispose();entry.sprite.material.dispose();tags.delete(model);
 }
 function add(model,name,mine,color=mine?'#67f2cb':'#ffbf71'){
   if(!model?.visible||!name)return;
   const text=String(name).trim();
   if(!text)return;
   let tag=tags.get(model);
   if(tag&&(tag.text!==text||tag.mine!==mine||tag.color!==color)){drop(model,tag);tag=null;}
   if(!tag){
     tag={sprite:make(text,mine,color),text,mine,color};
     tags.set(model,tag);scene.add(tag.sprite);
   }
   tag.used=true;
 }
 function draw(camera,h,protect,screen){
   if(!tags.size)return;
   camera.updateMatrixWorld(true);
   h=Math.max(1,h||720);
   const size=Math.max(19,Math.min(25,h*.031)),rows=[];
   // Project on the same CSS-pixel plane as the labels, without moving
   // the athletes. A tag fades out before it covers the live ball or rim.
   if(protect)for(const area of protect){
     point.copy(area.at).applyMatrix4(camera.matrixWorldInverse)
     const scale=2*(camera.isPerspectiveCamera?-point.z:1)/(camera.projectionMatrix.elements[5]*h)
     area.r=scale>0?area.radius/scale+2:0
     area.x=point.x/scale
     area.y=point.y/scale
   }
   for(const [model,t] of tags){
     if(!t.used){drop(model,t);continue;}
     t.used=false;
     if(screen&&model.userData.onFloor===false){t.sprite.visible=false;continue;}
     const head=model.userData.sportRig?.head;
     if(head)head.getWorldPosition(point);
     else if(model.userData.headPoint)model.userData.headPoint(point);
     else {model.getWorldPosition(point);point.y+=1.6*model.scale.y;}
     point.applyMatrix4(camera.matrixWorldInverse);
     const depth=-point.z;
     t.sprite.visible=depth>camera.near&&depth<camera.far;
     if(!t.sprite.visible)continue;
     const scale=2*(camera.isPerspectiveCamera?depth:1)/(camera.projectionMatrix.elements[5]*h);
     t.width=size*t.sprite.material.map.image.width/62;
     t.x=point.x/scale;t.y=(point.y+(head ? .21 : .30)*model.scale.y)/scale+size/2+3;
     t.scale=scale;t.z=point.z;
     rows.push(t);
   }
   if(screen)return drawStand(camera,screen,rows,size,h)
   rows.sort((a,b)=>a.y-b.y);
   for(let i=0;i<rows.length;i++){
     const t=rows[i],s=t.scale;
     for(let j=0;j<i;j++){
       const u=rows[j];
       if(Math.abs(t.x-u.x)<(t.width+u.width)/2+2&&Math.abs(t.y-u.y)<size+2)t.y=u.y+size+2;
     }
     if(protect){
       let opacity=1
       for(const area of protect){
         if(area.r<=0)continue
         const x=Math.max(0,Math.abs(t.x-area.x)-t.width*.5)
         const y=Math.max(0,Math.abs(t.y-area.y)-size*.5)
         opacity=Math.min(opacity,Math.max(0,(Math.hypot(x,y)-area.r)/12))
       }
       t.sprite.material.opacity=opacity
       t.sprite.visible=opacity>.01
     }
     t.sprite.position.set(t.x*s,t.y*s,t.z).applyMatrix4(camera.matrixWorld);
     t.sprite.scale.set(t.width*s,size*s,1);
   }
 }
 return {add,draw,clear(){for(const [model,t] of tags)drop(model,t);}};
}
