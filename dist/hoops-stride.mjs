// One cycle is two footfalls. Stride is the distance between successive
// footfalls, also used by the leg solver to place the next shoe.
export function advanceStride(r,speed,distance,dt){
  const side=Math.min(1,Math.abs(r.side||0))
  const back=Math.max(0,-(r.forward||0))
  const surge=r.surge||0
  const cadence=4.32+.24*side+.12*surge
  const length=.40+.156*Math.min(speed,5.3)+.05*surge
  const compact=1-.15*side-.085*back-.06*(r.brace||0)-.07*(r.brake||0)
  const stepLength=Math.max(.31,speed/cadence,length*compact)
  // At the braking snapshot speed can fall by 80% in a single frame.
  // Finish the current foot reach progressively while the hips settle.
  r.stride=r.stride==null || r.run<.04 ? stepLength :
    stepLength+(r.stride-stepLength)*Math.exp(-Math.max(0,dt)*16)

  // Follow displayed travel through a cut. A snapshot correction, a push
  // against the boundary or the last few millimetres of easing isn't a step.
  if(distance>0 && dt>0 && speed>.11){
    const travel=Math.min(.78*distance+.22*speed*dt,1.32*speed*dt)
    const steps=Math.min(travel/stepLength,cadence*dt)
    r.phase=(r.phase+.5*steps)%1
  }
  return Math.sin(2*Math.PI*r.phase)
}
