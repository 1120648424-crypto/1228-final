import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group} from '../dist/vendor/three.js'
import {plazaPeers} from '../dist/plaza-peers.js'

function remote(t){
 const saved={document:globalThis.document,Image:globalThis.Image}
 t.after(()=>Object.assign(globalThis,saved))
 const ctx=new Proxy({}, {get(_,key){
  if(key==='measureText')return ()=>({width:120})
  if(key==='createLinearGradient'||key==='createRadialGradient')return ()=>({addColorStop(){}})
  return ()=>{}
 }})
 globalThis.document={createElement:()=>({getContext:()=>ctx}),getElementById:()=>({})}
 globalThis.Image=class {}
 const peers=plazaPeers(new Group(),{dataset:{}},()=>{})
 const players=[{id:'friend',name:'visitor'}]
 function push(changes){
  const data={x:0,y:0,z:0,yaw:0,zone:3,pose:'stand',seated:false,...changes}
  peers.sync(3,players,new Map([['friend',data]]))
 }
 let clock=performance.now()+3000
 return {push,model:()=>peers.model('friend'),frame:(dt=.01)=>peers.animate(clock+=dt*1000,dt)}
}

test('plaza faces the arriving peer correctly and finishes a turn without translation',t=>{
 const r=remote(t)
 r.push({yaw:Math.PI-.08})
 const model=r.model()
 assert.ok(Math.abs(model.rotation.y-Math.PI+.08)<.001)
 assert.equal(r.frame(),false)
 r.push({yaw:-Math.PI+.08})
 assert.equal(r.frame(),true)
 assert.ok(model.rotation.y>Math.PI-.08,'turn via the short arc')
 let n=0
 while(r.frame()&&++n<80){}
 assert.ok(n<80)
 assert.ok(Math.abs(Math.sin(model.rotation.y+Math.PI-.08))<.002)
 assert.equal(model.userData.gait.weight,0)
})

test('plaza peer moves at a steady pace between network samples and stops on the target',t=>{
 const r=remote(t)
 r.push()
 const model=r.model()
 r.push({x:.4})
 const lengths=[]
 for(let i=0;i<10;i++){
  const x=model.position.x
  if(i===4)r.push({x:.4})
  r.frame()
  lengths.push(model.position.x-x)
 }
 assert.ok(Math.max(...lengths)-Math.min(...lengths)<.005)
 assert.ok(Math.abs(model.position.x-.4)<1e-6)
 for(let i=0;i<80;i++)r.frame()
 assert.equal(r.frame(),false)
 assert.equal(model.position.x,.4)
})

test('seated and vertical plaza motion does not advance the walking cycle',t=>{
 const r=remote(t)
 r.push()
 r.push({y:.25})
 r.frame()
 assert.equal(r.model().userData.gait.weight,0)
 r.push({x:.33,seated:true,pose:'sit'})
 r.frame()
 assert.equal(r.model().userData.gait.weight,0)
 r.push({zone:2})
 assert.equal(r.model(),undefined)
 assert.equal(r.frame(),false)
})
