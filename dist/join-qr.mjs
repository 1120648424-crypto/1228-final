// QR Model 2, version 3-L. One block, 55 data bytes, 15 check bytes and
// seven zero remainder bits. The renderer supplies the four-module quiet zone.
const size=29
const capacity=55
const checks=15

// Polynomial arithmetic in the QR byte field.
function multiply(a,b){
  let value=0
  while(b){
    if(b&1)value^=a
    b>>=1
    a=(a<<1)^((a&128)?0x11d:0)
  }
  return value
}
function generator(){
  let poly=[1],root=1
  for(let i=0;i<checks;i++){
    const next=[...poly,0]
    for(let j=0;j<poly.length;j++)next[j+1]^=multiply(poly[j],root)
    poly=next
    root=multiply(root,2)
  }
  return poly
}
const divisor=generator()

function encode(text){
  // Four mode bits (0100), eight length bits, the ASCII bytes and a zero nibble.
  const data=[0x40|(text.length>>4)]
  let prev=text.length
  for(let i=0;i<text.length;i++){
    const byte=text.charCodeAt(i)
    data.push(((prev&15)<<4)|(byte>>4))
    prev=byte
  }
  data.push((prev&15)<<4)
  for(let pad=0xec;data.length<capacity;pad^=0xec^0x11)data.push(pad)
  const remainder=data.concat(Array(checks).fill(0))
  for(let i=0;i<capacity;i++){
    const lead=remainder[i]
    for(let j=1;j<=checks;j++)remainder[i+j]^=multiply(lead,divisor[j])
  }
  return data.concat(remainder.slice(capacity))
}

// Null cells alone carry the masked data. All positions use [row][column].
function layout(){
  const rows=Array.from({length:size},()=>Array(size).fill(null))
  for(let k=8;k<size-8;k++)rows[k][6]=rows[6][k]=k%2===0
  function square(x,y,r){
    for(let j=-r;j<=r;j++){
      for(let i=-r;i<=r;i++){
        if(x+i<0||x+i>=size||y+j<0||y+j>=size)continue
        const d=Math.max(Math.abs(i),Math.abs(j))
        rows[y+j][x+i]=r===4?d===3||d<2:d!==1
      }
    }
  }
  square(3,3,4)
  square(size-4,3,4)
  square(3,size-4,4)
  square(size-7,size-7,2)
  rows[size-8][8]=true
  return rows
}

function format(rows,mask){
  // L = 01. Both copies skip the timing lines and the fixed dark module.
  const prefix=(8|mask)<<10
  let rem=prefix
  for(let i=14;i>=10;i--)if(rem&(1<<i))rem^=0x537<<(i-10)
  const info=(prefix|rem)^0x5412
  const edge=[0,1,2,3,4,5,7,8]
  for(let i=0;i<15;i++){
    const dark=!!(info&(1<<i))
    if(i<8)rows[edge[i]][8]=rows[8][size-1-i]=dark
    else rows[8][edge[14-i]]=rows[size-15+i][8]=dark
  }
}

const masks=[
  (x,y)=>(x+y)%2===0,
  (x,y)=>y%2===0,
  x=>x%3===0,
  (x,y)=>(x+y)%3===0,
  (x,y)=>(Math.floor(x/3)+Math.floor(y/2))%2===0,
  (x,y)=>x*y%2+x*y%3===0,
  (x,y)=>(x*y%2+x*y%3)%2===0,
  (x,y)=>((x+y)%2+x*y%3)%2===0
]
function fill(rows,bytes,mask){
  let bit=0,up=true
  for(let right=size-1;right>0;right-=2){
    if(right===6)right--
    for(let k=0;k<size;k++){
      const y=up?size-1-k:k
      for(let x=right;x>=right-1;x--){
        if(rows[y][x]!==null)continue
        const byte=bytes[bit>>3]??0
        const dark=!!(byte&(128>>(bit&7)))
        rows[y][x]=dark!==mask(x,y)
        bit++
      }
    }
    up=!up
  }
}

// Penalize long runs and false finder patterns. The exterior is white.
function lineCost(line){
  const runs=[0]
  let dark=false,cost=0
  for(const pixel of line){
    if(pixel!==dark){
      runs.push(0)
      dark=pixel
    }
    const count=++runs[runs.length-1]
    if(count>=5)cost+=count===5?3:1
  }
  if(dark)runs.push(0)
  runs[0]+=size
  runs[runs.length-1]+=size
  for(let i=1;i+5<runs.length;i+=2){
    const w=runs[i]
    if(runs[i+1]!==w||runs[i+2]!==3*w||runs[i+3]!==w||runs[i+4]!==w)continue
    const left=runs[i-1],right=runs[i+5]
    if(left>=4*w&&right>=w)cost+=40
    if(right>=4*w&&left>=w)cost+=40
  }
  return cost
}
function score(rows){
  let cost=0,dark=0
  for(let y=0;y<size;y++){
    const row=rows[y],prev=rows[y-1]
    cost+=lineCost(row)+lineCost(rows.map(r=>r[y]))
    for(let x=0;x<size;x++){
      if(row[x])dark++
      if(x&&y&&row[x]===row[x-1]&&row[x]===prev[x]&&row[x]===prev[x-1])cost+=3
    }
  }
  return cost+10*Math.floor(Math.abs(20*dark/(size*size)-10))
}

export function joinMatrix(url){
  if(typeof url!=='string')throw new TypeError('Expected an ASCII address')
  if(!url.length||url.length>capacity-2||/[^\x00-\x7f]/.test(url))
    throw new RangeError('Expected 1 to 53 ASCII bytes')
  const bytes=encode(url),base=layout()
  let best,lowest=Infinity
  for(let i=0;i<masks.length;i++){
    const rows=base.map(row=>row.slice())
    format(rows,i)
    fill(rows,bytes,masks[i])
    const cost=score(rows)
    if(cost<lowest){
      best=rows
      lowest=cost
    }
  }
  return best
}
