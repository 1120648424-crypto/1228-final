from preview import *
from playwright.sync_api import expect
import re
folder=sys.argv[1] if len(sys.argv)>1 else 'chairs'
with service() as url,driver() as b:
  for w,h in [(1440,900),(1120,730),(980,664),(820,425),(390,844),(320,568)]:
    d=str(w)+'x'+str(h)
    p=tab(b,w,h,w<480)
    p.goto(url,wait_until='domcontentloaded')
    enter_stand(p)
    p.wait_for_function("document.querySelector('#screen video[data-lobby=true]')?.currentTime>.2")
    expect(p.locator('#tuneId')).to_have_value('')
    def shot(name,delay=160):snap(p,folder+'/'+d+'-'+name,delay)
    def getseat(seat):
        expect(p.locator('#seatStatus')).to_have_text(re.compile(seat+' · 已入座'),timeout=13000)
    try:
        shot('hall')
        # Find a real seat from DOM hover feedback only.
        point=p.evaluate('''()=>{const a=document.querySelector('#standPickView'),hint=document.querySelector('#chairHint');
        let points={};
        const step=innerWidth<600||innerHeight<480?5:8;
        for(let y=Math.round(innerHeight*.38);y<innerHeight;y+=step)for(let x=10;x<innerWidth-10;x+=step){
          if(document.elementFromPoint(x,y)!==a)continue;
          a.dispatchEvent(new PointerEvent('pointermove',{clientX:x,clientY:y,pointerType:'mouse'}));
          if(!hint.hidden){const id=hint.textContent.slice(0,3);(points[id]??=[]).push([x,y]);}
        }
        const names=Object.keys(points).filter(id=>/^[BCDE]0[3-6]$/.test(id));
        const id=names.includes('E04')?'E04':names.sort((x,y)=>points[y].length-points[x].length)[0];
        return [id,id&&points[id][Math.floor(points[id].length/2)],names];
        }''')
        print(d,point,flush=True)
        id,pt,names=point
        assert len([k for k in names if re.match(r'^[BCDE]0[3-6]$',k)])==16,point
        if id:
            p.mouse.move(*pt);shot('hint')
            p.mouse.click(*pt);getseat(id);shot('seat',380)
            expect(p.locator('#screen video')).to_have_attribute('data-lobby','true')
            expect(p.locator('#standTransport')).to_be_hidden()
            p.locator('#openSeatMap').click();shot('map')
            p.locator('[data-seat=B05]').click()
            getseat('B05');shot('second',350)
            p.locator('#exitArena').click()
        p.locator('#pickStart').click()
        expect(p.locator('#seatMap')).to_be_visible()
        p.locator('[data-seat=E05]').click()
        getseat('E05')
        expect(p.locator('#screen video')).to_have_attribute('data-lobby','true')
        expect(p.locator('#standTransport')).to_be_hidden()
        if p.locator('#sourceSwitch').is_visible():
            p.locator('#sourceSwitch').click()
        else:
            p.locator('#roomMenu').click()
            p.locator('#settings').click()
        p.locator('#roomReplay').click()
        expect(p.locator('#standTransport')).to_be_visible()
        p.wait_for_function("document.querySelector('#screen video[data-film=stand]:not([data-lobby=true])')?.currentTime>0")
        getseat('E05')
        p.locator('#viewToggle').click()
        shot('firstperson')
        p.locator('#walkToggle').click()
        shot('walk',630)
        p.locator('#exitArena').click()
        expect(p.locator('#screen video')).to_have_attribute('data-lobby','true')
        p.locator('#liveStart').click()
        shot('live')
        p.keyboard.press('Escape')
        p.locator('#homeMore').click()
        shot('more')
        assert not p.problems and not p.blocked,(p.problems,p.blocked)
    except Exception as e:
        print('FAIL',d,str(e)[:210],flush=True)
        shot('error')
        raise
    p.context.close()
