#!/usr/bin/env python3
"""Check the mobile 3D stand, native controls, taps and simulated display insets.

python3 -B tools/build-offline.py --output /tmp/stand.html
python3 -B tests/stand-mobile-browser.py --offline /tmp/stand.html --output /tmp/mobile

Uses Playwright, Chrome with WebGL2 and Node. Only the built-in film and a
short-lived STAND_LOCAL loopback server are allowed. No personal profile.
"""
import argparse
import json
import os
from pathlib import Path
import runpy

from playwright.sync_api import sync_playwright


shared = runpy.run_path(str(Path(__file__).with_name('stand-intermission.py')))
PLAY = shared['PLAY']
# Width, height and reserved edges, in CSS pixels.
VIEWS = [
    (320, 568, {}), (568, 320, {}), (390, 844, {}), (844, 390, {}),
    (390, 844, dict(top=47, bottom=34)),
    (844, 390, dict(left=47, right=47, bottom=21)),
]
ROOTS = {'home': '#home', 'map': '#seatMap', 'focus': '#watchBar',
         'welcome-seat': '.arena-header,.arena-footer,#walking',
         'seated': '.arena-header,.arena-footer,#walking,#standTransport',
         'aisle': '#walking,#standTransport'}
MEASURE = """([root,safe]) => {
  const inside = rect => rect.x >= (safe.left||0)-.5 && rect.y >= (safe.top||0)-.5 &&
    rect.right <= innerWidth-(safe.right||0)+.5 && rect.bottom <= innerHeight-(safe.bottom||0)+.5
  const issue=[], select={}, sizes={}
  const controls = document.querySelectorAll(':is('+root+') :is(button,select,input,#walkStick)')
  let count=0, minimum=Infinity
  for(const el of controls) {
    const rect=el.getBoundingClientRect(), css=getComputedStyle(el)
    if(!el.checkVisibility()||!rect.width||!rect.height||css.pointerEvents==='none'||el.disabled) continue
    const name=el.id||el.dataset.seat||el.dataset.capacity||el.dataset.transport||el.getAttribute('aria-label')||el.innerText
    const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)
    const short=Math.min(rect.width,rect.height)
    if(!el.contains(hit)) issue.push(name+' occluded')
    if(!inside(rect)) issue.push(name+' crosses reserved edge')
    if(short<29.9) issue.push(name+' target '+short)
    if(el.matches('#seekFilm,#watchBack,[data-capacity],#roomMenu') && short<31.9)
      issue.push(name+' small primary control')
    if(el.matches('#seekFilm,#roomMenu,#watchBack,[data-capacity]'))
      sizes[name]=[rect.width,rect.height].map(Math.round)
    if(el.matches('.hall-controls select') && innerWidth<=650) {
      const ctx=document.createElement('canvas').getContext('2d')
      ctx.font=css.font
      const longest=Math.max(...Array.from(el.options,o=>ctx.measureText(o.textContent).width))
      const available=el.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)
      if(available<longest||css.appearance!=='none'||css.backgroundImage==='none')
        issue.push(name+' lacks label or arrow space')
      select[name]={text:Math.ceil(longest),space:available}
    }
    count++
    minimum=Math.min(short,minimum)
  }
  const map=document.querySelector('#seatMap[open]')
  if(map && map.scrollHeight>map.clientHeight+1) issue.push('seat map scroll')
  const video=document.querySelector('#screen video[data-film=stand]')
  const stage=document.querySelector('#stage>canvas')
  if(!stage?.width||document.body.classList.contains('stand-flat')||!video?.videoWidth)
    issue.push('3D room or replay unavailable')
  if(visualViewport.width<innerWidth-.5) issue.push('page wider than viewport')
  return {count,minimum,sizes,select,issue}
}"""


class Mobile(shared['Check']):
    def run(self):
        self.start()
        p=self.page
        self.developer=self.ctx.new_cdp_session(p)
        self.notes['views']={}
        self.notes['failures']=[]
        self.scan('home')
        self.resize(VIEWS[0])
        self.click('[data-capacity="6"]')
        self.click('[data-capacity="16"]')
        self.click('#pickStart')
        p.wait_for_selector('#seatMap[open] [data-seat=B03]')
        self.scan('map')
        self.resize(VIEWS[1])
        self.click('#seatMap [data-seat=B03]')
        assert self.seat()[0]=='B03'
        self.welcome()
        self.scan('welcome-seat')
        self.resize(VIEWS[1])
        assert self.choose_replay()[0]=='B03'
        self.scan('seated')
        for view in VIEWS[:4]:
            self.resize(view)
            self.click(PLAY)
            p.wait_for_function("() => document.querySelector('#screen video').paused")
            # Hit the top of the expanded track, outside the old 18–22 px box.
            box=p.locator('#seekFilm').bounding_box()
            fraction=.29 if self.video()['time']>10 else .71
            p.touchscreen.tap(box['x']+fraction*box['width'],box['y']+3)
            reached="""fraction=>{
              const v=document.querySelector('#screen video')
              return v.paused && Math.abs(v.currentTime/v.duration-fraction)<.065
            }"""
            p.wait_for_function(reached,arg=fraction)
            # Continue from the current thumb to the other side as one
            # touch gesture. The page must not pan or leave the paused state.
            for i in range(5):
                point=dict(x=box['x']+box['width']*(fraction+(1-2*fraction)*i/4),
                           y=box['y']+box['height']/2)
                self.developer.send('Input.dispatchTouchEvent',
                                    dict(type='touchMove' if i else 'touchStart',touchPoints=[point]))
            self.developer.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[]))
            p.wait_for_function(reached,arg=1-fraction)
            self.click(PLAY)
            self.active_video()
        before=self.seat()
        self.click('#viewToggle')
        p.wait_for_function("s=>document.querySelector('#viewToggle').getAttribute('aria-pressed')!==s",arg=before[2])
        self.click('#watchNow')
        p.wait_for_selector('#watchBar:visible')
        self.scan('focus')
        self.resize(VIEWS[0])
        self.reveal()
        self.click('#watchBack')
        p.wait_for_selector('body.watch-focus',state='detached')
        assert self.seat()[0]==before[0]
        self.click('#openSeatMap')
        self.click('#seatMap [data-seat=E04]')
        assert self.seat()[0]=='E04'
        self.click('#walkToggle')
        p.wait_for_selector('#walkTools')
        self.scan('aisle')
        self.click('#exitArena')
        p.wait_for_selector('#home:visible')
        self.welcome()
        assert not self.notes['failures'],self.notes['failures']
        assert not self.notes['errors'] and not self.notes['blocked']

    def resize(self,view):
        w,h,safe=view
        self.page.set_viewport_size(dict(width=w,height=h))
        self.developer.send('Emulation.setSafeAreaInsetsOverride',{'insets':safe})
        self.page.wait_for_timeout(150)

    def reveal(self):
        if self.page.locator('#watchBar[data-away]').count():
            self.click('#watchReveal')
            self.page.wait_for_timeout(230)

    def scan(self,phase):
        for view in VIEWS:
            self.resize(view)
            if phase=='focus':
                self.reveal()
            w,h,safe=view
            name=phase+'-'+str(w)+('s' if safe else '')
            row=self.page.evaluate(MEASURE,[ROOTS[phase],safe])
            self.notes['views'][name]=row
            if not row['count'] or row['issue']:
                self.notes['failures'].append([name,row['issue'] or ['No targets']])
            self.photo(name)


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--output',type=Path,required=True)
    cli.add_argument('--offline',type=Path)
    cli.add_argument('--file-only',action='store_true')
    args=cli.parse_args()
    if args.file_only and not args.offline:
        cli.error('--file-only requires --offline')
    if args.offline and (not args.offline.is_file() or args.offline.suffix.lower()!='.html'):
        cli.error('--offline requires a local HTML file')
    out=args.output.resolve()
    out.mkdir(parents=True,exist_ok=True)
    result={}

    def run(url,edition):
        check=Mobile(browser,url,out/edition,'touch')
        result[edition]=check.notes
        try:
            check.run()
            print(edition,len(check.notes['views']),'views OK',flush=True)
        except Exception as exc:
            check.notes['failure']=(str(exc).splitlines() or [type(exc).__name__])[0][:300]
            print(edition,check.notes['failure'],flush=True)
        finally:
            check.ctx.close()
            (out/'mobile.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')

    with sync_playwright() as api:
        browser=api.chromium.launch(channel=os.getenv('PLAYWRIGHT_CHANNEL','chrome'),headless=True,
            args=['--mute-audio','--no-proxy-server','--disable-background-networking',
                  '--disable-component-update','--disable-sync',
                  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
        try:
            if not args.file_only:
                with shared['loopback']() as site:
                    run(site,'web')
            if args.offline:
                run(args.offline.resolve().as_uri(),'file')
        finally:
            browser.close()
    if any('failure' in r for r in result.values()):
        raise SystemExit(1)


if __name__=='__main__':
    main()
