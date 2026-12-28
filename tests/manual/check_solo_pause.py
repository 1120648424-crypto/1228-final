"""Hold a shot, a pass and a punch in the offline build. Only time is virtual."""
from pathlib import Path
import argparse
import os
from playwright.sync_api import sync_playwright
from _court_browser import report


# Observe only state already sent to the renderer. Leave the object untouched.
SNAPSHOTS = """(() => {
    const copy = window.structuredClone.bind(window)
    window.frameCount = 0
    window.structuredClone = (object,...args) => {
      const data=copy(object,...args)
      if(data?.court){
        const g=data.court
        window.sample=[g.time,g.ball.flight?.kind,g.ball.owner,g.players[0].pose]
        window.frameCount++
      }
      if(data?.fighters?.length){
        window.sample=[data.serverTime,data.fighters[0].hp,data.bot?.hp,data.bot?.attack?.type]
        window.frameCount++
      }
      return data
    }
    window.fakeVisibility = value=>{
      Object.defineProperty(document,'hidden',{value,configurable:true})
      document.dispatchEvent(new Event('visibilitychange'))
    }
})()"""


def check(browser, file, mode, output):
    phone=mode!='basketball'
    size=(390,844) if mode=='cage' else (844,390) if phone else (1280,800)
    page=browser.new_page(offline=True, has_touch=phone, is_mobile=phone,
                          viewport=dict(zip(('width','height'),size)), device_scale_factor=1)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(('file:','blob:','data:')) else r.abort())
    page.clock.install(time='2026-01-01T08:00:00Z')
    page.clock.pause_at('2026-01-01T08:00:03Z')
    page.add_init_script(SNAPSHOTS)
    tick=page.clock.run_for
    def touch(name):
        x,y=page.evaluate("""id=>{
            const el=document.getElementById(id), b=el.getBoundingClientRect()
            const x=b.x+b.width/2,y=b.y+b.height/2
            if(!b.width||!b.height||!el.contains(document.elementFromPoint(x,y)))throw Error('covered: '+id)
            return [x,y]
        }""",name)
        if phone:page.touchscreen.tap(x,y)
        else:page.mouse.click(x,y)
        tick(32)
    def frozen():
        assert page.evaluate('soloBreak.open')
        before=page.evaluate('[sample,frameCount]')
        page.keyboard.press('j' if mode=='cage' else 'e')
        page.clock.fast_forward(120000)
        tick(80)
        assert page.evaluate('[sample,frameCount]')==before
        assert page.evaluate('soloBreak.scrollHeight<=soloBreak.clientHeight+1')
        assert not errors,errors
        if output:
            output.mkdir(parents=True,exist_ok=True)
            page.screenshot(path=output/(mode+'-paused.png'))
    try:
        page.goto(file.as_uri()+'#play='+mode,wait_until='domcontentloaded')
        for _ in range(100):
            if page.evaluate("document.querySelector('#fightBoard:not([hidden])')!==null" if mode=='cage' else
                             "document.querySelector('#liveCourt[open]')!==null"):break
            tick(32)
            page.wait_for_timeout(60)
        assert not errors,errors
        if mode=='cage':
            for _ in range(40):
                tick(70)
                if page.evaluate("window.sample?.[3]==='heavy'"):break
            assert page.evaluate("sample[3]==='heavy'")
            touch('soloMatchPause')
            frozen()
            page.keyboard.press('Escape')
            tick(100)
            assert page.evaluate("!soloBreak.open && sample[1]===100 && sample[3]==='heavy'")
            for _ in range(60):
                tick(20)
                if page.evaluate('matchCue.dataset.parry'):break
            assert page.evaluate('matchCue.dataset.parry')
            page.keyboard.press('i')
            tick(300)
            assert page.evaluate("sample[1]===100 && matchCue.textContent.includes('精准格挡')")
            action='heavy'
        else:
            page.evaluate("""document.querySelector('#liveCourt [data-side="0"][data-role=field]').click()""")
            tick(150)
            key='d' if mode=='basketball' else 'Space'
            page.keyboard.down(key)
            tick(240)
            assert page.evaluate('!courtGauge.hidden')
            page.keyboard.press('p')
            page.keyboard.up(key)
            tick(60)
            assert page.evaluate('courtGauge.hidden')
            frozen()
            touch('soloResume')
            tick(180)
            assert page.evaluate('!soloBreak.open && sample[2]===0 && !sample[1]')
            if mode=='basketball':
                page.keyboard.down('d')
                tick(1010)
                page.keyboard.up('d')
                action='shot'
            else:
                page.keyboard.press('e')
                tick(125)
                action='pass'
            assert page.evaluate('sample[1]')==action,page.evaluate('sample')
            page.evaluate('fakeVisibility(true)')
            page.evaluate('fakeVisibility(false)')
            frozen()
            touch('soloResume')
            assert page.evaluate('sample[1]')==action
            tick(1250)
            assert page.evaluate('!soloBreak.open && sample[1]!=='+repr(action)),page.evaluate('sample')
        touch('soloMatchPause' if mode=='cage' else 'soloCourtPause')
        touch('soloLeave')
        tick(150)
        assert page.evaluate("!soloBreak.open && !home.hidden && !quickFight.disabled")
        assert page.is_visible('#home:not([data-entry]):not([data-travel]) #tunePlatform')
        assert not errors,errors
        return {'frozen_event':action,'held_ms':120000,'resumed':True,'exited':True,
                'viewport':list(size),'touch':phone}
    finally:
        page.close()


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--file',type=Path,default=Path(__file__).resolve().parents[2]/'看台.html')
    cli.add_argument('--output',type=Path)
    args=cli.parse_args()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel=os.getenv('PLAYWRIGHT_CHANNEL') or None,headless=True,
                    args=['--mute-audio','--enable-webgl','--disable-background-networking'])
        try:
            results={mode:check(browser,args.file.resolve(),mode,args.output)
                     for mode in ('basketball','football','cage')}
        finally:
            browser.close()
    report(results,args.output,'solo-pause.json')
