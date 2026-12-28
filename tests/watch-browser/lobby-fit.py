"""Measure unobstructed seat targets and landing controls across room sizes."""
from preview import TEMP, driver, service, tab, enter_stand
import json

SIZES=[(1440,900),(1280,800),(1200,680),(1090,740),(960,644),(820,425),
       (844,390),(667,375),(568,320),(700,550),(540,720),(390,844),
       (360,740),(320,568),(280,653),(412,620),(430,932),(768,1024)]
SCAN=r"""()=>{
  const layer=document.querySelector('#standPickView'),hint=document.querySelector('#chairHint');
  const rect=s=>document.querySelector(s).getBoundingClientRect();
  const controls=rect('.landing-control'),tv=rect('#screen'),header=rect('.foyer');
  const hit={},bad=[];
  // Mark a seat only when the renderer resolves an ID *and* an actual pointer
  // can reach the lobby at the same point without striking the playlist UI.
  for(let y=Math.round(innerHeight*.38);y<innerHeight;y+=5){
    for(let x=10;x<innerWidth-10;x+=5){
      if(document.elementFromPoint(x,y)!==layer)continue;
      layer.dispatchEvent(new PointerEvent('pointermove',{clientX:x,clientY:y,pointerType:'mouse'}));
      if(hint.hidden)continue;
      const id=hint.textContent.slice(0,3);
      if(/^[A-F]\d\d$/.test(id))hit[id]=(hit[id]||0)+1;
    }
  }
  layer.dispatchEvent(new PointerEvent('pointerleave'));
  for(const el of document.querySelectorAll('#home :is(button,input,select)')){
    if(!el.getClientRects().length)continue;
    const r=el.getBoundingClientRect();
    if(!el.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2))||
       r.right>innerWidth+1||r.left< -1)bad.push(el.id||el.textContent);
  }
  return {width:document.documentElement.scrollWidth,topGap:tv.top-header.bottom,
    bottomGap:controls.top-tv.bottom,seats:Object.keys(hit).sort(),counts:hit,bad};
}""".replace('\r','')
def expected(capacity):
    return [f'{row}0{index}' for row in ('BCD' if capacity==6 else 'BCDE')
            for index in ([4,5] if capacity==6 else [3,4,5,6])]
def main():
    rows=[]
    with service() as url,driver() as browser:
        p=tab(browser)
        p.goto(url,wait_until='domcontentloaded')
        enter_stand(p)
        p.wait_for_function("document.querySelector('#screen video')?.currentTime>.15")
        for capacity in (16,6):
            p.locator(f'button[data-capacity="{capacity}"]').click()
            for w,h in SIZES:
                name=f'{capacity}-{w}x{h}'
                p.set_viewport_size(dict(width=w,height=h))
                p.wait_for_timeout(320)
                info=p.evaluate(SCAN)
                valid=(info['width']==w and info['seats']==expected(capacity)
                       and not info['bad'] and min(info['topGap'],info['bottomGap'])>=-1)
                print('PASS' if valid else 'FAIL',name,info if not valid else min(info['counts'].values()),flush=True)
                if not valid or w in [390,568,1440]:
                    p.screenshot(path=TEMP/(name+'.jpg'),quality=86,type='jpeg')
                rows.append(dict(name=name,valid=valid,**info))
                assert not p.blocked and not p.problems,(p.blocked,p.problems)
        p.context.close()
    (TEMP/'lobby-fit.json').write_text(json.dumps(rows,indent=2,ensure_ascii=False),encoding='utf-8')
    assert all(r['valid'] for r in rows)
if __name__=='__main__':main()

