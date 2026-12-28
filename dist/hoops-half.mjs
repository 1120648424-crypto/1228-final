// Court units are metres. The player centre is the reference for both
// clearing the ball and deciding whether a basket is worth three points.
export const RIM_Z=-8.3
export const THREE_RADIUS=6.25
export const CORNER_X=5.12
export const CORNER_Z=RIM_Z+Math.sqrt(THREE_RADIUS**2-CORNER_X**2)
export const HALF_LIMIT=-.18
export function outsideArc(p){
  return Math.abs(p.x)>=CORNER_X ||
    (p.z>=CORNER_Z && Math.hypot(p.x,p.z-RIM_Z)>=THREE_RADIUS)
}

// A pass in the air cannot clear the ball. Once the ball is secured outside,
// returning to the paint is allowed for the rest of that possession.
export function checkArc(g){
  const p=g.players[g.ball.owner]
  if(!p||g.clearTeam!==p.team||!outsideArc(p))return
  g.clearTeam=null
  g.clearedTeam=p.team
  g.clearedAt=g.time
}
export function receiveBall(g,p,previousTeam,touch=null){
  g.ball.owner=p.slot
  p.receivedAt=g.time
  if(g.sport!=='basketball')return
  p.touch=touch
  if(p.team!==previousTeam){
    g.clearTeam=p.team
    g.clearedTeam=null
    g.clock=24
    p.gather=false
  }
  checkArc(g)
}
export function needsClear(g,p){
  return g.sport==='basketball'&&g.clearTeam===p.team
}
export function linePoints(){
  const end=Math.asin(CORNER_X/THREE_RADIUS)
  const pts=[[-CORNER_X,-10]]
  for(let i=0;i<=96;i++){
    const a=(i/48-1)*end
    pts.push([THREE_RADIUS*Math.sin(a),RIM_Z+THREE_RADIUS*Math.cos(a)])
  }
  pts.push([CORNER_X,-10])
  return pts
}
