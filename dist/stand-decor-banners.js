// Vector originals for the left and right felt pennants. The compositor
// rasterises these only on a change of finish, directly into the seat atlas.
export function pennant(c,finish,side){
  const hex=n=>'#'+n.toString(16).padStart(6,'0')
  const tint=hex(side<0?finish.leftWallLight:finish.rightWallLight)
  const theme=finish.theme,navy='#09121f',ivory='#fff4dd'
  const tau=Math.PI*2
  const rect=(color,x,y,w,h)=>{c.fillStyle=color;c.fillRect(x,y,w,h)}
  function line(color,width,...pts){
    c.strokeStyle=color;c.lineWidth=width
    c.beginPath();c.moveTo(pts[0],pts[1])
    for(let i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1])
    c.stroke()
  }
  function circle(color,x,y,r){
    c.beginPath();c.arc(x,y,r,0,tau);c.fillStyle=color;c.fill()
  }
  function pentagon(x,y,r,angle){
    c.beginPath()
    for(let i=0;i<5;i++){
      const a=angle+i*tau/5
      c.lineTo(x+r*Math.cos(a),y+r*Math.sin(a))
    }
    c.closePath();c.fillStyle=navy;c.fill()
  }
  function football(){
    for(let i=0;i<5;i++)rect(i%2?navy+'64':tint+'22',i*51,-8,51,504)
    for(let i=0;i<3;i++)line(tint+'97',3,56+i*72,278,56+i*72,392-i%2*14)
    c.save();c.translate(128,239);c.rotate(-.19)
    circle(navy,0,0,98);circle(ivory,0,0,88)
    c.save();c.clip()
    pentagon(0,0,35,-tau/4)
    for(let i=0;i<5;i++){
      c.rotate(tau/5)
      line(navy,5,0,-32,0,-71)
      pentagon(0,-90,28,tau/4)
      line(navy,4,-25,-80,-46,-63,-65,-61)
    }
    c.restore();c.restore()
  }
  function basketball(){
    for(let i=-1;i<4;i++)line(tint+'42',18,-18,481-69*i,265,273-69*i)
    c.save();c.translate(128,239);c.rotate(-.39)
    for(let i=-1;i<=1;i++){
      rect(navy,42*i-9,50,18,141)
      rect(tint,42*i-5,51,10,112-26*i)
    }
    circle(navy,0,0,99);circle(tint,0,0,89)
    line(navy,9,-90,0,90,0);line(navy,9,0,-90,0,90)
    for(const s of [-1,1]){
      c.beginPath();c.moveTo(54*s,-73)
      c.bezierCurveTo(22*s,-34,22*s,34,54*s,73);c.stroke()
    }
    c.beginPath();c.arc(0,0,82,Math.PI*1.07,Math.PI*1.29)
    c.strokeStyle=ivory;c.lineWidth=4;c.stroke();c.restore()
  }
  function esports(){
    for(let i=-2;i<6;i++){
      const y=i*62
      line(tint+'4a',15,0,46+y,128,120+y,256,46+y)
    }
    for(let i=0;i<2;i++){
      const y=281+i*42
      line(tint,13,46,y,128,63+y,210,y)
    }
    c.save();c.translate(128,224)
    c.beginPath();c.moveTo(28,-50);c.lineTo(45,-58)
    c.bezierCurveTo(83,-69,101,-21,104,36)
    c.bezierCurveTo(106,91,72,85,38,41)
    c.lineTo(-38,41)
    c.bezierCurveTo(-72,85,-106,91,-104,36)
    c.bezierCurveTo(-101,-21,-83,-69,-45,-58)
    c.lineTo(-28,-50);c.closePath()
    c.fillStyle=navy;c.fill();c.strokeStyle=tint;c.lineWidth=9;c.stroke()
    line(ivory,12,-73,-7,-29,-7);line(ivory,12,-51,-29,-51,15)
    circle(tint,36,4,9);circle(ivory,61,-17,9)
    c.restore()
  }

  c.save()
  // Author at 256 units wide. Each side occupies a 192×512 atlas tile.
  c.scale(.75,1)
  const coat=c.createLinearGradient(0,0,0,512)
  for(const [p,col] of [[0,navy],[.42,hex(finish.shell)],[1,navy]])coat.addColorStop(p,col)
  rect(coat,0,0,256,512)
  if(theme==='football')football()
  else if(theme==='basketball')basketball()
  else esports()
  rect(navy+'d6',0,0,256,114)
  rect(tint,0,0,256,14)
  // Three descending ribbons. Keep type away from the folds at the borders.
  for(let i=-1;i<=1;i++)rect(tint,121+i*20,22+4*Math.abs(i),14,34-8*Math.abs(i))
  c.font='italic 900 29px Arial,sans-serif';c.textAlign='center';c.textBaseline='middle'
  c.fillStyle=ivory;c.fillText(finish.wordmark,128,86,220)
  for(const s of [7,244])rect(tint,s,12,5,439)
  for(const [y,w,col] of [[396,56,navy],[407,8,ivory],[429,22,tint],[450,5,ivory]])
    line(col,w,-10,y,128,y+62,266,y)
  for(let i=0;i<256;i++){
    const darkness=.11+.065*Math.sin(i*.18)+.04*Math.sin(i*.37)
    rect('rgba(0,6,19,'+darkness+')',i,0,1,512)
  }
  for(let j=0;j<512;j+=4)rect('#f9f1f611',0,j,256,1)
  c.restore()
}
