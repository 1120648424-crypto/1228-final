"""Verify the offline welcome guide, including the actual media and room link."""
import argparse
from pathlib import Path
from urllib.parse import unquote,urlsplit
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'tests'/'watch-browser'))
from preview import driver,tab,enter_stand
from playwright.sync_api import expect

def fit(p):
    return p.evaluate("""()=>{
        const over=[...document.querySelectorAll('main a, main button, header a, header button, footer a, details>summary, dialog button')].filter(b=>{
          if(!b.checkVisibility())return false;
          const r=b.getBoundingClientRect();
          return r.width>0&&(r.left<-1||r.right>innerWidth+1||r.width<=4);
        });
        return [innerWidth,document.documentElement.scrollWidth,over.map(e=>e.id||e.innerText)]
    }""")
def check_link(root,path):
    if path.startswith('#'):return
    parts=urlsplit(path)
    assert parts.scheme in ('','file'),path
    target=(root/unquote(parts.path)).resolve()
    assert target.is_file() and root in target.parents,path
def run(browser,root,out,size):
    w,h=size
    page=tab(browser,w,h,w<680)
    page.set_default_timeout(10000)
    page.emulate_media(reduced_motion='reduce')
    errors=[]
    page.on('console',lambda msg:errors.append(msg.text[:260]) if msg.type=='error' else None)
    page.goto((root/'从这里开始.html').as_uri(),wait_until='domcontentloaded')
    page.evaluate('''async ()=>{
      for(const image of document.images){image.loading='eager';await image.decode()}
      await document.fonts.ready
    }''')
    def photo(tag):
        page.screenshot(path=out/(str(w)+'-'+tag+'.jpg'),quality=92,type='jpeg',timeout=13000)
    def check():
        x,y,z=fit(page)
        assert x==y and not z,(size,x,y,z)
        assert not page.problems and not page.blocked and not errors,(page.problems,page.blocked,errors)
    for path in page.evaluate("[...document.querySelectorAll('a[href],img[src],video[src]')].map(el=>el.getAttribute('href')||el.getAttribute('src'))"):
        check_link(root,path)
    check()
    photo('welcome')
    page.locator('#playClip').click()
    page.wait_for_function("()=>{const v=document.getElementById('tour');return v.videoWidth===1920 && v.videoHeight===1080 && !v.paused && v.currentTime>.12}")
    assert abs(page.locator('#tour').evaluate('v=>v.duration')-36)<.05
    assert page.locator('#tour').evaluate('v=>!v.muted && v.volume>0')
    page.wait_for_function('()=>document.getElementById("tour").webkitAudioDecodedByteCount>0')
    assert page.locator('[data-time]').count()==8
    check();photo('clip')
    if page.locator('[data-time]').first.is_visible():
        for entry in page.locator('[data-time]').all():
            t=float(entry.get_attribute('data-time'))
            entry.click()
            page.wait_for_function("t=>{const v=document.getElementById('tour');return !v.seeking && v.readyState>=2 && Math.abs(v.currentTime-t)<1.2}",arg=t)
    page.keyboard.press('Escape')
    expect(page.locator('#cinema')).not_to_be_visible()
    page.wait_for_function("()=>document.getElementById('tour').paused")
    page.locator('nav a[href="#hall"]').click()
    for selector in ['[data-scene=entry]','[data-scene=lobby]','[data-scene=channels]','[data-scene=club]','[data-scene=football]','[data-step="1"]','[data-scene=gags]','[data-scene=gesture]','[data-scene=voices]','[data-step="2"]','[data-step="3"]','[data-step="0"]']:
        b=page.locator(selector)
        b.click()
        expect(b).to_have_attribute('aria-pressed','true')
        page.locator('#shot').evaluate('(image)=>image.decode()')
        check()
    photo('hall')
    page.evaluate("document.getElementById('together').scrollIntoView()")
    photo('together')
    for row in page.locator('details > summary').all():row.click();check()
    page.locator('footer .primary').click()
    # Reduced motion keeps the reel still until the visitor asks to play it.
    lobby=page.locator('#screen video[data-lobby=true]')
    expect(lobby).to_have_attribute('data-reel-state','paused',timeout=27000)
    expect(lobby).to_have_attribute('data-reel-phase','opening')
    expect(page.locator('#tunePlatform')).not_to_be_visible()
    expect(page.locator('#enterStand')).to_be_visible()
    enter_stand(page)
    expect(lobby).to_have_attribute('data-reel-phase','local')
    assert lobby.evaluate('v=>v.paused && v.muted')
    toggle=page.locator('#heroToggle')
    expect(toggle).to_have_attribute('aria-label','播放')
    toggle.click()
    expect(lobby).to_have_attribute('data-reel-state','playing')
    page.wait_for_function("""()=>{
        const v=document.querySelector('#screen video')
        return v && !v.paused && v.currentTime>.08 && v.videoWidth===1920 && v.videoHeight===1080
    }""",timeout=27000)
    for target in ('tunePlatform','tuneId','tuneWatch','tuneCast','liveStart','sitStart','reelOpen'):
        expect(page.locator('#'+target)).to_be_visible()
    assert not page.blocked and not page.problems and not errors,(page.blocked,page.problems,errors)
    print('PASS',w,h,'layout, clips, links, gallery, entry',flush=True)
    page.context.close()
if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('root',type=Path)
    cli.add_argument('out',type=Path)
    args=cli.parse_args()
    # Importing the shared preview creates STAND_ARTIFACTS before this point.
    args.out.mkdir(parents=True,exist_ok=True)
    if any(args.out.iterdir()):
        raise FileExistsError('Please select an empty folder for guide photos.')
    with driver() as browser:
        for s in [(1440,910),(390,844),(320,680),(834,1024),(568,320),(1920,1080)]:
            run(browser,args.root.resolve(),args.out,s)

