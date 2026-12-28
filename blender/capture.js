// Invoked as an expression by capture.py in an isolated local page.
// Use the same scene factories and seat transforms as the game. CSS controls,
// streaming frames, DOM name tags and camera-specific transparent FX stay in-game.
async key => {
  const T = await import('/vendor/three.js');
  let scene = new T.Scene(), cam = new T.PerspectiveCamera(53,16/9,.08,250);
  let room, finish, title, kind, seats=[];
  const hall = /^(esports|football|basketball)(6|16)$/.exec(key);

  function titleCard(f){
    const sheet=document.createElement('canvas'), w=sheet.width=1920,h=sheet.height=1080;
    const ctx=sheet.getContext('2d'), css=v=>'#'+v.toString(16).padStart(6,'0');
    const a=css(f.leftAisle),b=css(f.rightAisle);
    ctx.fillStyle='#080f1b';ctx.fillRect(0,0,w,h);
    for(const [x,color] of [[-100,a],[2020,b]]){
      const g=ctx.createRadialGradient(x,520,0,x,520,1220);
      g.addColorStop(0,color+'63');g.addColorStop(1,color+'00');
      ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
      ctx.strokeStyle=color+'47';ctx.lineWidth=2;
      for(let i=0;i<9;i++){
        ctx.beginPath();ctx.arc(x,540,360+34*i,0,Math.PI*2);ctx.stroke();
      }
    }
    ctx.textAlign='center';ctx.textBaseline='middle';
    for(const s of [-1,1]){
      ctx.fillStyle=s<0?a:b;
      for(let i=0;i<3;i++){
        const x=960+s*(26+i*42);
        ctx.beginPath();ctx.moveTo(x,225+i*18);ctx.lineTo(x+s*28,207+i*18);
        ctx.lineTo(x+s*28,304-i*5);ctx.lineTo(x,326-i*5);ctx.fill();
      }
    }
    ctx.fillStyle='#f2f9ff';ctx.font='italic 900 164px Arial, sans-serif';ctx.fillText('GRANDSTAND',960,493);
    ctx.font='bold 64px "PingFang SC", sans-serif';ctx.fillText('看 台   /   直 播 竞 技 场',960,662);
    ctx.font='bold 34px Arial';ctx.fillStyle=a;ctx.fillText(f.wordmark.split('').join('  '),960,838);
    for(const s of [-1,1]){ctx.fillStyle=s<0?a:b;ctx.fillRect(960+s*431-76,836,152,4);}
    const map=new T.CanvasTexture(sheet);map.colorSpace=T.SRGBColorSpace;
    return new T.Mesh(new T.PlaneGeometry(room.screenWidth,room.screenWidth*9/16),
      new T.MeshBasicMaterial({map}));
  }

  if(hall){
    kind='hall';
    const [{buildInterior},{roomForCapacity,walkwayHeight},{VENUE_FINISHES,buildThemeDecor},{orangeCat}]=
      await Promise.all([import('/venue-interior.js'),import('/venue-layout.mjs'),
        import('/venue-theme-decor.js'),import('/orange-cat.js')]);
    const [,theme,cap]=hall;
    title=({esports:'电竞',basketball:'篮球',football:'足球'})[theme]+'观赛厅 · '+cap+' 席';
    room=roomForCapacity(+cap);finish=VENUE_FINISHES[theme];seats=room.seats;
    const interior=new T.Group();scene.add(interior);
    const paint=buildInterior(interior,room);
    paint(finish);
    if(theme!=='esports')buildThemeDecor(theme,room,scene);
    const screen=titleCard(finish);
    screen.name='主屏 · Grandstand';
    screen.position.set(0,room.screenHeight/2+1,room.screenZ+.055);
    scene.add(screen);
    const z=seats.at(-1).z+1.08,cat=orangeCat(true);
    cat.root.position.set(room.sideAisleEdge+.14,walkwayHeight(z,seats),z);
    cat.root.rotation.y=Math.atan2(-cat.root.position.x,room.screenZ-z);
    cat.root.scale.setScalar(1.23);cat.pose('',1);cat.root.name='阿橙';scene.add(cat.root);
    cam.position.set(0,walkwayHeight(room.entrance.z,seats)+1.8,room.entrance.z);
    cam.lookAt(screen.position);paint.update(cam);
  }else if(key.startsWith('court')){
    kind='court';
    const [{createCourtView},{createCourt}]=await Promise.all([import('/court-view.js'),import('/court-world.mjs')]);
    const sport=key.slice(5).toLowerCase(),g=createCourt(sport);
    title=sport==='basketball'?'篮球 · 2 对 2':'足球 · 3 对 3';
    g.players[0].id='ME';g.players[0].name='队长';
    class Collector {
      shadowMap={}; setSize(){} setPixelRatio(){} dispose(){}
      render(s,c){scene=s;cam=c;s.updateMatrixWorld(true);c.updateMatrixWorld(true);}
    }
    const view=createCourtView({clientWidth:1600,clientHeight:900},sport,Collector);
    for(let i=0;i<3;i++)view.render(g,'ME',1/60);
    for(const {section} of scene.userData.stands||[])section.visible=true;
    scene.traverse(o=>{
      if(o.isInstancedMesh&&o.name.startsWith('fan')){o.visible=true;o.count=o.instanceMatrix.count;}
    });
    for(const o of scene.userData.nearPosts||[]){
      if(o.material)o.material.opacity=o.isLineSegments?.59:1;
    }
  }else if(['cage','shoot','kick'].includes(key)){
    kind='practice'; title={cage:'八角笼 · 对战',shoot:'投篮练习',kick:'点球练习'}[key];
    const {createVenueGames}=await import('/venue-games.js');
    const {createMiniGame,gameSnapshot,applyMiniGame}=await import('/minigame-rules.mjs');
    const theme={cage:'esports',shoot:'basketball',kick:'football'}[key];
    const g=createMiniGame(),v=createVenueGames(scene),roster=[{id:'A',name:'红'},{id:'B',name:'蓝'}];
    v.setVenue(theme,6);const p=v.view();
    cam.position.copy(p.camera);cam.lookAt(p.lookAt);
    if(key==='cage')for(const f of roster)applyMiniGame(g,f,theme,'join',{},1000);
    v.sync(gameSnapshot(g,1050),roster,'A');
    v.animate(performance.now(),1/60,cam);
  }else{
    const {locations}=await import('/fan-plaza.js');
    if(key==='plaza'){
      title='球迷广场';kind='plaza';
      const {buildOverview}=await import('/plaza-overview.js');
      const spots=[[-4,-3],[0,-3],[4,-3],[-4,0],[4,0],[-4,3],[0,3],[4,3],[0,0]];
      const {frame}=buildOverview(scene,spots,locations);frame.visible=false;
      cam=new T.OrthographicCamera(-6.5,6.5,5.1,-5.1,.1,100);
      cam.position.set(0,16,11);cam.lookAt(0,0,0);
    }else{
      kind='room';const i=+key.slice(4);
      title=locations[i];
      const {interior}=await import('/plaza-rooms.js');
      const display=interior(i,title);
      scene.add(display.root);
      if(i===8){
        const {orangeCat}=await import('/orange-cat.js');
        const cat=orangeCat();
        cat.root.position.set(.86,0,.05);
        cat.root.rotation.y=-.28;cat.pose('high',.45);scene.add(cat.root);
      }
      cam=new T.PerspectiveCamera(43,936/734,.1,100);
      cam.position.set(0,4.68,8.65);cam.lookAt(0,.85,.60);
    }
  }
  await document.fonts.ready;
  await Promise.all([...document.images].map(im=>im.decode().catch(()=>{})));
  scene.updateMatrixWorld(true);cam.updateMatrixWorld(true);
  const data={key,title,kind,geometry:[],textures:[],objects:[],seats,finish,
    camera:{world:cam.matrixWorld.toArray(),fov:cam.fov,
      aspect:cam.aspect??(cam.right-cam.left)/(cam.top-cam.bottom),
      width:cam.isOrthographicCamera?(cam.right-cam.left)/cam.zoom:null}};
  const geometries=new Map(), art=new Map();
  function bytes(array){
    let binary='';const u=new Uint8Array(array.buffer,array.byteOffset,array.byteLength);
    for(let start=0;start<u.length;start+=16384)
      binary+=String.fromCharCode(...u.subarray(start,start+16384));
    return btoa(binary);
  }
  function attr(a,n){
    if(!a)return undefined;
    const f=new Float32Array(n*a.count);
    for(let i=0;i<a.count;i++){
      f[n*i]=a.getX(i);if(n>1)f[n*i+1]=a.getY(i);if(n>2)f[n*i+2]=a.getZ(i);
    }
    return bytes(f);
  }
  function texture(map){
    if(!map?.image?.width)return undefined;
    if(art.has(map.image))return art.get(map.image);
    const sheet=document.createElement('canvas');
    sheet.width=map.image.width;sheet.height=map.image.height;
    sheet.getContext('2d').drawImage(map.image,0,0);
    const id=data.textures.push(sheet.toDataURL('image/png').split(',')[1])-1;
    art.set(map.image,id);
    return id;
  }
  function geometry(o){
    const g=o.geometry,k=o.isSkinnedMesh?o:g;
    if(geometries.has(k))return geometries.get(k);
    const a=g.attributes;
    let pos=a.position,normal=a.normal;
    if(o.isSkinnedMesh){
      o.skeleton.update();
      const result=new Float32Array(pos.count*3),vec=new T.Vector3();
      for(let i=0;i<pos.count;i++)o.getVertexPosition(i,vec).toArray(result,i*3);
      pos=new T.BufferAttribute(result,3);normal=null;
    }
    const count=g.index?.count??pos.count;
    const start=g.drawRange.start,end=Math.min(count,start+g.drawRange.count);
    const ix=new Uint32Array(end-start);
    for(let j=start;j<end;j++)ix[j-start]=g.index?g.index.getX(j):j;
    const id=data.geometry.push({pos:attr(pos,3),normal:attr(normal,3),rgb:attr(a.color,3),
      uv:attr(a.uv,2),emit:attr(a.diffuser,1),ix:bytes(ix),lines:!!o.isLineSegments})-1;
    geometries.set(k,id);return id;
  }
  scene.traverseVisible(o=>{
    if(!(o.isMesh||o.isLineSegments)||!o.geometry?.attributes.position)return;
    if(kind==='hall'&&['wash','shadow','clubSeat','clubSeatLOD'].includes(o.name))return;
    if(o.isInstancedMesh&&!o.count)return;
    const mats=Array.isArray(o.material)?o.material:[o.material];
    if(!mats.some(m=>m.visible&&m.opacity>.015))return;
    const materials=mats.map(m=>({color:m.color?.toArray()??[1,1,1],map:texture(m.map),
      unlit:!!m.isMeshBasicMaterial,alpha:m.transparent||m.alphaTest>0,
      opacity:m.opacity,matte:m.roughness,metal:m.metalness,
      vertex:!!m.vertexColors,illuminance:m.emissive?.clone().multiplyScalar(m.emissiveIntensity).toArray()}));
    const placements=[];
    if(o.isInstancedMesh){
      const tmp=new T.Matrix4(),tint=new T.Color();
      for(let i=0;i<o.count;i++){
        o.getMatrixAt(i,tmp);if(o.instanceColor)o.getColorAt(i,tint);
        placements.push([new T.Matrix4().multiplyMatrices(o.matrixWorld,tmp).toArray(),tint.toArray()]);
      }
    }else placements.push([o.matrixWorld.toArray(),[1,1,1]]);
    const name=o.name||o.geometry.name||o.parent?.name||(
      materials[0].map!=null?'贴图与标识':o.isLineSegments?'网格线':o.isSkinnedMesh?'人物':o.isInstancedMesh?'重复构件':'场景构件');
    data.objects.push({name,geo:geometry(o),placements,materials,groups:mats.length>1?o.geometry.groups:[]});
  });
  window.snapshot=JSON.stringify(data);
  return {length:window.snapshot.length,batches:data.objects.length,art:data.textures.length,
    placed:data.objects.reduce((v,m)=>v+m.placements.length,0)+seats.length};
}
