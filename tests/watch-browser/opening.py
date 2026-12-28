"""Exercise the real first screen, decoder and camera, without remote players."""
from pathlib import Path
import json
from playwright.sync_api import expect
from preview import TEMP, SINGLE, service, driver, tab, enter_stand

HALL = '#home:not([data-entry]):not([data-travel]) #tunePlatform'
TICKET = '#home[data-entry] #enterStand:enabled'
FILM = '#screen video[data-lobby]'
NO_GL = """{
 const old = HTMLCanvasElement.prototype.getContext
 HTMLCanvasElement.prototype.getContext=function(name, ...args) {
   return name==='webgl2' ? null : old.call(this,name,...args)
 }
}"""
FRAME = """()=>{
 const v=document.querySelector('#screen video[data-lobby]')
 return v && v.readyState>=2 && v.videoWidth===1920 && v.videoHeight===1080 &&
    v.duration===24 && v.loop && v.muted && !v.controls && v.tabIndex===-1 &&
    v.dataset.reelPhase==='opening' && document.querySelector('#standOpening[data-moving]')
}"""
def snapshot(p,key):
    p.screenshot(path=TEMP/(key+'.jpg'),type='jpeg',quality=90,timeout=20000)

def good(p):
    assert not p.problems and not p.blocked,(p.problems,p.blocked)
    assert not p.evaluate('window.cspProblems.length'),p.evaluate('window.cspProblems')

def create(browser,w,h,flat=False,reduced=False,fresh=False):
    p=tab(browser,w,h,w<720,reopen=fresh)
    p.add_init_script("""window.cspProblems=[];addEventListener('securitypolicyviolation',e=>cspProblems.push(e.effectiveDirective))""")
    if flat:p.add_init_script(NO_GL)
    if reduced:p.emulate_media(reduced_motion='reduce')
    p.set_default_timeout(18000)
    return p

def verify_frame(p,flat=False):
    w,h=p.viewport_size['width'],p.viewport_size['height']
    assert bool(p.locator('body.stand-flat').count())==flat
    assert not p.locator('#home .landing').is_visible()
    assert not p.locator('#home .foyer').is_visible()
    assert p.locator('#home [inert] #tuneId').count()==1
    assert not p.locator('dialog[open],:popover-open,#screen iframe').count()
    assert p.locator('#screen video').count()==1
    layout=p.evaluate("""()=>{
      const rect=b=>{const {x,y,width:w,height:h}=b.getBoundingClientRect();return {x,y,w,h}}
      const controls=['enterStand','entryAudio','entryPlay'].map(id=>{
        const b=document.getElementById(id),r=rect(b)
        const hit=document.elementFromPoint(r.x+r.w/2,r.y+r.h/2)
        return !b.disabled&&r.w>=42&&r.h>=42&&r.x>=0&&r.x+r.w<=innerWidth+1&&r.y>=0&&
          r.y+r.h<=innerHeight+1&&b.contains(hit)
      })
      const crest=rect(document.querySelector('.entry-sign')),right=rect(document.querySelector('.entry-controls'))
      const title=rect(document.querySelector('.entry-title'))
      return {controls,spacing:right.x-crest.x-crest.w,vertical:title.y-crest.y-crest.h,
              scroll:document.documentElement.scrollWidth<=innerWidth,screen:rect(document.getElementById('screen'))}
    }""")
    assert all(layout['controls']) and layout['spacing']>0 and layout['vertical']>0 and layout['scroll'],layout
    r=layout['screen']
    assert r['x']<=1 and r['x']+r['w']>=w-1 and r['y']<=1,layout
    # On phones the image fills the top two thirds of the ticket composition.
    assert r['h']>=h*(.657 if w/h<=.8 else .995),layout
    return r

def press(p,id):
    b=p.locator('#'+id)
    if p.evaluate('navigator.maxTouchPoints'):b.tap()
    else:b.click()

def seek(v,t):
    v.evaluate("""(v,t)=>new Promise(done=>{
      v.addEventListener('seeked',()=>done(),{once:true});v.currentTime=t
    })""",t)

def open_page(p,url):
    p.goto(url,wait_until='domcontentloaded')
    p.locator(TICKET).wait_for()
    p.wait_for_function(FRAME)
    return p.locator(FILM)

def path(browser,url,name,size,*,keys=False,flat=False,reduced=False):
    p=create(browser,*size,flat=flat,reduced=reduced)
    v=open_page(p,url)
    measure=p.evaluate("Math.round(performance.now())")
    assert v.evaluate('v=>v.paused')==reduced
    before=verify_frame(p,flat)
    if keys:
        for target in ['enterStand','entryAudio','entryPlay']:
            p.keyboard.press('Tab')
            actual=p.evaluate('document.activeElement.id')
            assert actual==target,(target,actual)
        p.keyboard.press('Enter')
    elif not reduced:press(p,'entryPlay')
    expect(p.locator('#entryPlay')).to_have_attribute('aria-label','播放开场片')
    assert v.evaluate('v=>v.paused')
    seek(v,.04)
    p.wait_for_timeout(120)
    assert abs(v.evaluate('v=>v.currentTime')-.04)<.04
    snapshot(p,name+'-ticket')
    if keys:
        p.keyboard.press('Enter')
        p.wait_for_function("()=>!document.querySelector('#screen video').paused")
        assert p.is_visible(TICKET)
        p.keyboard.press('Enter')
        expect(p.locator('#entryPlay')).to_have_attribute('aria-label','播放开场片')
        p.evaluate('document.activeElement.blur()')
    if size[0]/size[1]<=.8:
        seek(v,21.25)
        p.locator('#home[data-keeper]').wait_for()
        p.wait_for_timeout(100)
        verify_frame(p,flat)
        snapshot(p,name+'-keeper')
    seek(v,8.36)
    press(p,'entryAudio')
    p.wait_for_function("""()=>{const v=document.querySelector('#screen video')
      return !v.paused&&!v.muted&&v.volume>0&&v.currentTime>8.4}""")
    expect(p.locator('#entryAudio')).to_have_attribute('aria-pressed','true')
    press(p,'entryAudio')
    assert v.evaluate('v=>v.muted && !v.paused')
    press(p,'entryAudio')
    # Record the real CSS3D projection and the identity of the playing node.
    p.evaluate("""()=>{
      window.firstVideo=document.querySelector('#screen video')
      window.startFilm=firstVideo.currentTime;window.startVol=firstVideo.volume
      window.travelSamples=[];window.drawn=0
      const home=document.getElementById('home')
      function sample(){
        if(home.hasAttribute('data-travel')){
          const r=document.getElementById('screen').getBoundingClientRect()
          travelSamples.push([r.width,firstVideo.volume,firstVideo.currentTime])
        }
        if(home.hasAttribute('data-entry')&&++drawn<1200)requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    }""")
    if keys:p.evaluate('document.activeElement.blur()')
    enter_stand(p,keyboard=keys)
    p.wait_for_timeout(450)
    after=p.evaluate("""()=>{
       const v=document.querySelector('#screen video')
       return {same:v===firstVideo,volumes:[startVol,v.volume],muted:v.muted,time:[startFilm,v.currentTime],
         shots:travelSamples.length,width:document.getElementById('screen').getBoundingClientRect().width,
         inBetween:new Set(travelSamples.map(([w])=>Math.round(w))).size,
         fading:travelSamples.some(([,level])=>level>0 && level<startVol-.001),
         phase:v.dataset.reelPhase,focus:document.activeElement.id,ready:!document.getElementById('stage').inert}
    }""")
    assert after['same'] and after['muted'] and after['ready'] and after['phase']=='local',after
    assert after['volumes'][0]==after['volumes'][1],after
    assert 0 < after['time'][1]-after['time'][0]<6,after
    assert not p.locator('#standOpening').is_visible()
    if keys:assert after['focus']=='tunePlatform',after
    if reduced or flat:assert after['shots']==0,after
    else:assert after['inBetween']>=3 and after['fading'] and after['width']<before['w']*.95,after
    snapshot(p,name+'-hall')
    # Return to the film with a live channel still in the form.
    p.locator('#tuneId').fill('2591552')
    press(p,'homeMore');press(p,'showOpening')
    p.wait_for_function(FRAME)
    assert p.evaluate("firstVideo===document.querySelector('#screen video') && firstVideo.currentTime<2")
    if keys:
        # Observe a real loop, including the previous end and the new opener.
        seek(v,23.81)
        p.wait_for_function("()=>firstVideo.currentTime<1.5 && firstVideo.currentTime>.015")
        assert p.evaluate('firstVideo.readyState>=2 && !firstVideo.paused && !firstVideo.error')
        press(p,'entryAudio')
        p.evaluate("""()=>{
           const start=performance.now()
           document.getElementById('enterStand').click()
           document.getElementById('enterStand').click()
           function interrupt(){
             if(performance.now()-start<270)return requestAnimationFrame(interrupt)
             document.dispatchEvent(new Event('visibilitychange'))
           }
           requestAnimationFrame(interrupt)
        }""")
        p.locator(HALL).wait_for()
        assert p.evaluate("firstVideo.muted && firstVideo.volume===startVol && !document.querySelector('#home[data-travel]')")
    else:enter_stand(p)
    assert p.locator('#tuneId').input_value()=='2591552'
    good(p)
    p.context.close()
    print('PASS',name,measure,after,flush=True)
    return dict(size=list(size),readyMs=measure,flat=flat,reduced=reduced,keys=keys,**after)

def safety(browser,url):
    # A fresh automatic playlist must not preconnect to providers at the gate.
    p=create(browser,1280,800,fresh=True)
    visits=[]
    p.route('**/arena-reel',lambda r:(visits.append('calendar'),r.fulfill(json={'games':[],'unavailable':[]}))[1])
    open_page(p,url)
    p.wait_for_timeout(7200)
    assert not visits and p.locator('#screen iframe').count()==0,visits
    good(p)
    p.context.close()
    # A real decoder error must leave the poster and the ticket actionable.
    p=create(browser,390,844)
    p.route('**/assets/welcome.mp4',lambda r:r.abort())
    p.goto(url,wait_until='domcontentloaded')
    p.locator(TICKET).wait_for()
    p.locator('#entryRetry').wait_for()
    expect(p.locator(FILM)).to_have_attribute('data-reel-state','failed')
    assert p.locator(FILM).evaluate('v=>!!v.error && !!v.poster')
    expect(p.locator('#entryPlay')).to_be_disabled()
    expect(p.locator('#entryAudio')).to_be_disabled()
    assert p.locator('.entry-poster').evaluate("e=>getComputedStyle(e).opacity==='1'")
    snapshot(p,'error-poster')
    assert p.is_visible('#entryRetry') and not p.is_visible('#standMessage')
    p.unroute('**/assets/welcome.mp4')
    press(p,'entryRetry');p.wait_for_function(FRAME)
    assert not p.is_visible('#entryRetry')
    press(p,'entryAudio')
    p.wait_for_function("()=>!document.querySelector('#screen video').paused")
    # A mobile system interruption can pause the decoder behind our back.
    p.locator(FILM).evaluate('v=>v.pause()')
    expect(p.locator('#entryPlay')).to_have_attribute('aria-label','播放开场片')
    press(p,'entryPlay')
    p.wait_for_function("""()=>{const v=document.querySelector('#screen video')
      return !v.paused && !v.muted && v.currentTime>.1}""")
    enter_stand(p)
    good(p);p.context.close()
    # The ticket must also work before retrying. A broken welcome film
    # must never prevent the independent river film or a new selection.
    p=create(browser,1180,740)
    p.route('**/assets/welcome.mp4',lambda r:r.abort())
    p.goto(url,wait_until='domcontentloaded')
    p.locator('#entryRetry').wait_for()
    enter_stand(p)
    expect(p.locator('#heroToggle')).to_have_attribute('aria-label','重试轮播')
    expect(p.locator('#tunePlatform')).to_be_enabled()
    snapshot(p,'lobby-error')
    press(p,'reelOpen')
    p.locator('button[data-reel-mode="river"]').click()
    p.wait_for_function("""()=>{const v=document.querySelector('#screen video')
      return v.dataset.reelPhase==='river' && v.videoWidth===1280 && !v.paused}""")
    p.locator('button[data-reel-mode="local"]').click()
    p.keyboard.press('Escape')
    expect(p.locator('#heroToggle')).to_have_attribute('aria-label','重试轮播')
    p.unroute('**/assets/welcome.mp4')
    press(p,'heroToggle')
    p.wait_for_function("""()=>{const v=document.querySelector('#screen video')
      return v.dataset.reelPhase==='local' && v.videoWidth===1920 && !v.paused && v.muted}""")
    press(p,'homeMore');press(p,'showOpening');p.wait_for_function(FRAME)
    press(p,'entryAudio')
    p.wait_for_function("()=>!document.querySelector('#screen video').muted")
    enter_stand(p);good(p);p.context.close()
    p=create(browser,1180,740)
    p.goto(url+'#mode=public&theme=football&capacity=6&platform=stand&roomId=arena',wait_until='domcontentloaded')
    p.locator('#exitArena').wait_for()
    assert not p.locator('#home[data-entry]').count() and not p.is_visible('#standOpening')
    p.locator('#exitArena').click()
    p.locator(HALL).wait_for()
    assert not p.is_visible('#standOpening')
    p.reload(wait_until='domcontentloaded')
    p.locator(TICKET).wait_for()
    good(p);p.context.close()
    print('PASS fresh privacy, decoder fallback, direct link, return, reload',flush=True)

if __name__=='__main__':
    results={}
    with service() as url,driver() as b:
        for prefix,target in [('web',url),('file',SINGLE.as_uri())]:
            for label,size,kw in [('desk',(1380,820),dict(keys=True)),('phone',(393,852),{}),
                                  ('small',(320,568),dict(flat=True)),('landscape',(667,354),dict(reduced=True))]:
                name=prefix+'-'+label
                results[name]=path(b,target,name,size,**kw)
                (TEMP/'entry.json').write_text(json.dumps(results,indent=2,ensure_ascii=False))
        safety(b,url)
        results['safety']={'localBeforeEntry':True,'decoderFallback':True,'retry':True,'directRoom':True,'reload':True}
        (TEMP/'entry.json').write_text(json.dumps(results,indent=2,ensure_ascii=False))
