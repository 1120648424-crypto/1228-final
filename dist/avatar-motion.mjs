// Distances are in scene units. One cycle runs from one heel strike to the
// next strike by that same foot. The planted foot travels at -ground speed.
const tau=2*Math.PI;
export function strideLength(weight){return .81+.63*weight}

export function travel(gait,distance,dt){
 const step=Math.max(0,Math.min(distance,dt*5.6));
 const speed=dt>0?step/dt:0;
 const target=Math.min(1,Math.max(0,(speed-.035)/3.05))**.55;
 gait.weight+=(target-gait.weight)*(1-Math.exp(-dt*(target>gait.weight?21:15)));
 if(gait.weight<.004&&target===0)gait.weight=0;
 gait.phase=(gait.phase+tau*step/strideLength(gait.weight))%tau;
 // Short-legged mascot rigs use the same timing with a smaller lift.
 gait.rise=-.044*(gait.weight*Math.sin(gait.phase))**2;
 return gait;
}

const thigh=.283, shin=.288, drop=.028, sole=.091;
const total=thigh+shin;
// Find each ankle before solving the knees, so both legs share one pelvis.
export function legsPose(legs,body,phase,weight,stand,squat){
 const length=strideLength(weight);
 const contact=.52-.17*weight;
 const stride=length*Math.min(1,weight*2.5);
 const seated=1-stand;
 const base=drop+sole-.08*seated; // seat anchor sits .08 above its landing
 let height=.69-.204*seated-squat-.017*weight;
 for(const leg of legs){
  const t=(phase/tau+(leg.side<0?.5:0)+contact*.5)%1;
  let z,lift=0,roll=0;
  if(t<contact){
   z=stride*(contact*.5-t);
  }else{
   // Hermite interpolation matches the planted foot velocity at both ends.
   const s=(t-contact)/(1-contact),arc=Math.sin(s*Math.PI)**2;
   z=stride*(s*s*(3-2*s)-(1-contact)*s-contact*.5);
   lift=arc*(.065+.124*weight)*Math.min(1,weight*2.5);
   roll=lift*(1.85-2.6*s);
  }
  leg.forward=z*stand+.315*seated;
  leg.lift=lift*stand;
  leg.roll=roll*stand;
  // Preserve a small knee bend through heel strike and toe-off.
  height=Math.min(height,base+leg.lift+Math.sqrt(total*total-leg.forward**2)-.004*weight);
 }
 body.position.y=height;
 for(const leg of legs){
  const {hip,knee,ankle,forward,lift,roll}=leg;
  const y=height-base-lift;
  const cos=(y*y+forward*forward-thigh*thigh-shin*shin)/(2*thigh*shin);
  const bend=cos>1-1e-10?0:Math.acos(Math.max(-1,cos));
  hip.rotation.x=-Math.atan2(forward,y)-Math.atan2(shin*Math.sin(bend),thigh+shin*cos);
  knee.rotation.x=bend;
  ankle.rotation.x=roll-hip.rotation.x-bend;
 }
}
