// Timing, aim and the keeper's position use the same thresholds on the
// practice meter and at the server. Only the server awards the points.
export function assessAttempt(theme,drill,power,aim,keeper){
  const error=power-drill.power,miss=aim-drill.target
  const perfect=Math.abs(error)<=4
  const blocked=theme==='football'&&Math.abs(aim*.0165-keeper)<(perfect?.41:.63)
  const powered=Math.abs(error)<=drill.window
  const aligned=Math.abs(miss)<=drill.tolerance
  const scored=powered&&!blocked&&aligned
  const result=!powered?(error<0?'early':'late'):blocked?'saved':
    !aligned?(miss<0?'left':'right'):perfect?'perfect':'good'
  return {scored,result,blocked,aligned,powered}
}

export function practiceRecord(score,theme,points){
  const attempts=score?.attempts||0
  const hits=(score?.[theme]||0)/points
  return {attempts,hits,accuracy:attempts?Math.round(100*hits/attempts):null}
}

// Advise on the attempt just made. The next ball can have a different
// crosswind, target and power, so never carry these offsets forward.
export function practiceReview(ball,drill){
  const aim=Math.round(drill.target-ball.aim)
  const power=Math.round(drill.power-ball.power)
  if(ball.scored)return '力度 '+ball.power+' · 靶心偏差 '+Math.abs(aim)
  if(ball.result==='saved')return '等门将移开再出手'
  if(ball.result==='left'||ball.result==='right'){
    return '本球向'+(aim>0?'右':'左')+'调 '+Math.abs(aim)+' 可对准靶心'
  }
  return '本球力度 '+ball.power+' · 目标 '+drill.power+' · '+(power>0?'提高 ':'降低 ')+Math.abs(power)
}

export function practiceHint(theme,d,charge){
  const side=d.target>0?'右':'左'
  const target=theme==='football'?side+'侧靶 · 避开门将':
    '侧风 '+(d.target>0?'←':'→')+Math.abs(d.target)+' · 向'+side+'修正'
  return target+' · '+(charge?.latched?'绿区再点一次':charge?'绿区松手':'点场地瞄准')
}
