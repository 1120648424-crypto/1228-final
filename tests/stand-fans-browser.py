"""Offline visual check using the real venue module, no HTTP server required.

PLAYWRIGHT_CHANNEL=chrome python tests/stand-fans-browser.py --output <folder>
The chosen Playwright browser must provide WebGL 2. No profile is reused.
"""
import argparse
import contextlib
import json
import os
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright


@contextlib.contextmanager
def driver():
    flags = [
        '--mute-audio', '--no-proxy-server', '--disable-component-update',
        '--disable-sync', '--disable-background-networking',
        '--host-resolver-rules=MAP * ~NOTFOUND',
    ]
    with sync_playwright() as pw:
        b = pw.chromium.launch(
            headless=True, channel=os.environ.get('PLAYWRIGHT_CHANNEL'), args=flags,
        )
        try:
            yield b
        finally:
            b.close()


def route(request):
    # The loopback origin only supplies an ES module base URL. Every
    # request is intercepted and fulfilled locally or explicitly refused.
    url = urlsplit(request.request.url)
    if url.scheme != 'http' or url.netloc != '127.0.0.1:42474':
        blocked.append(url.hostname)
        return request.abort()
    if url.path == '/view':
        return request.fulfill(content_type='text/html', body=(
            '<!doctype html><meta charset=utf-8>'
            '<meta name=viewport content="width=device-width,initial-scale=1">'
            '<style>body{margin:0;background:#000}</style>'
        ))
    path = (dist / unquote(url.path[1:])).resolve()
    if not path.is_relative_to(dist) or not path.is_file():
        return request.abort()
    if path.suffix in ['.mjs', '.js']:
        return request.fulfill(path=str(path), content_type='text/javascript')
    return request.fulfill(path=str(path))


dist = Path(os.environ.get('STAND_ROOT',Path(__file__).resolve().parents[1])).resolve() / 'dist'
blocked = []
problems = []
setup="""async()=>{
document.body.innerHTML='<main id="box"><button id="playBall" hidden></button><div id="shotTarget" hidden></div><div id="aimSpot" hidden></div><div id="walkTools" hidden></div><div id="board"></div></main>'
document.head.insertAdjacentHTML('beforeend','<style>body{background:#081722}main{position:absolute;inset:0}#board{background:url("/assets/poster.jpg") center center/cover no-repeat #148498;} canvas{z-index:2;outline:none;}</style>')
const {initScene}=await import('/scene.js')
const {roomForCapacity}=await import('/venue-layout.mjs')
window.draws=0
for(const key of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){
 const original=WebGL2RenderingContext.prototype[key]
 WebGL2RenderingContext.prototype[key]=function(...args){window.draws++;return original.apply(this,args)}
}
window.scene=initScene(box,board)
window.roomForCapacity=roomForCapacity
window.info=()=>({count:scene.supporterCount(),draws,visible:box.dataset.visiblePlayers,state:scene.state(),theme:box.dataset.venueTheme})
scene.enableFans(true)
scene.setVenue('esports',16)
scene.setLobby(true)
scene.setVisible(true)
}"""

if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--output', required=True, type=Path)
    folder = cli.parse_args().output
    folder.mkdir(parents=True, exist_ok=True)
    with driver() as b:
        ctx = b.new_context(
            viewport={'width': 1440, 'height': 860},
            service_workers='block', accept_downloads=False,
        )
        ctx.route('**/*', route)
        ctx.route_web_socket('**/*', lambda socket: socket.close())
        p = ctx.new_page()
        p.set_default_timeout(12000)
        p.on('pageerror', lambda error: problems.append(str(error)))
        p.on('crash', lambda _: problems.append('crash'))
        p.goto('http://127.0.0.1:42474/view')
        p.evaluate(setup)
        result={'views':{}}
        def shot(filename,delay=250):
            p.wait_for_timeout(delay)
            info=p.evaluate('info()')
            result['views'][filename]=info
            print(filename,info['count'],info['draws'],info['visible'])
            p.screenshot(path=str(folder/(filename+'.png')),timeout=15000)
            return info
        for cap,theme in [(16,'esports'),(6,'football'),(16,'basketball')]:
            p.evaluate('([theme,cap])=>{scene.setVenue(theme,cap);scene.setLobby(true)}',[theme,cap])
            a=shot('scene-'+theme+'-lobby',520)
            assert a['count']==cap,a
            p.evaluate('scene.setLobby(false)')
            a=shot('scene-'+theme+'-hall')
            assert a['count']==cap,a
        p.wait_for_timeout(420)
        assert a['draws']==p.evaluate('draws'),a
        p.evaluate('scene.enableFans(false)')
        b0=shot('scene-16-off')
        assert b0['count']==0 and b0['visible']=='0',b0
        p.evaluate('scene.enableFans(true)')
        p.wait_for_timeout(250)
        b1=p.evaluate('info()')
        result['batchDraws']=(b1['draws']-b0['draws'])-(b0['draws']-a['draws'])
        assert result['batchDraws']==1,result['batchDraws']
        p.evaluate("scene.react('cheer','self',true)")
        a=shot('scene-16-wave',770)
        assert a['count']==16
        p.wait_for_timeout(1800)
        idle=p.evaluate('draws')
        p.wait_for_timeout(400)
        result['idleDelta']=p.evaluate('draws')-idle
        assert result['idleDelta']==0,result['idleDelta']
        p.evaluate("""()=>{
            window.real=[{id:'self',name:'甲',position:{x:0,z:16.3,yaw:0}},{id:'peer',seated:true,name:'乙',seatId:'E04',appearance:{jerseyColor:'#edce77'}}]
            scene.syncPlayers(real,'self',16)
        }""")
        a=shot('scene-16-peer',350)
        assert a['count']==15 and a['visible']=='1', a
        p.evaluate("""()=>{
            const seat=roomForCapacity(16).seats.at(-1)
            scene.syncPlayers([real[0],{...real[1],seatId:null,seated:false,position:{x:seat.x,z:seat.approachZ,yaw:0}}],'self',16)
        }""")
        a=shot('scene-16-approach')
        assert a['count']==15 and a['visible']=='1',a
        p.evaluate("scene.syncPlayers([],'self',16)")
        p.emulate_media(reduced_motion='reduce')
        a=shot('scene-16-empty')
        p.evaluate("scene.react('cheer','self',true)")
        p.wait_for_timeout(200)
        baseline=p.evaluate('draws')
        p.wait_for_timeout(360)
        result['reducedDelta']=p.evaluate('draws')-baseline
        assert result['reducedDelta']==0
        for cap,theme in [(16,'esports'),(6,'football')]:
            assert p.evaluate('([theme,cap])=>{scene.setVenue(theme,cap);return scene.goToSeat(roomForCapacity(cap).seats.at(cap===6?-2:-3).index)}',[theme,cap])
            a=shot('scene-'+str(cap)+'-seated',200)
            assert a['state']['seatedSeat'],a
            p.evaluate('scene.setThirdPerson(true)')
            shot('scene-'+str(cap)+'-third',280)
            p.evaluate('scene.setThirdPerson(false);scene.reset()')
        p.set_viewport_size({'width':390,'height':844})
        for cap,theme in [(16,'esports'),(6,'football')]:
            p.evaluate('([theme,cap])=>{scene.setVenue(theme,cap);scene.setLobby(true)}',[theme,cap])
            a=shot('mobile-'+str(cap)+'-lobby')
            p.evaluate('scene.setLobby(false)')
            a=shot('mobile-'+str(cap)+'-hall')
            assert p.evaluate('(cap)=>scene.goToSeat(roomForCapacity(cap).seats.at(cap===6?-2:-3).index)',cap)
            a=shot('mobile-'+str(cap)+'-seated')
            p.evaluate('scene.reset()')
        # A current roster is supplied directly, without signing in or
        # creating a shared room. This catches labels covering the video.
        for cap,theme in [(16,'esports'),(6,'football')]:
            seat=p.evaluate("""([theme,cap])=>{
                scene.setVenue(theme,cap)
                const seats=roomForCapacity(cap).seats
                const mine=seats.at(cap===6?-2:-3)
                window.peers=seats.filter(s=>s!==mine).map((s,i)=>({
                    id:'peer'+i,seated:true,seatId:s.label,name:'球迷朋友'+(i+1),
                    appearance:{jerseyColor:i%2?'#edce77':'#28599e'}
                }))
                scene.syncPlayers([{id:'self',name:'我'},...peers],'self',cap)
                return mine.index
            }""",[theme,cap])
            a=shot('full-'+str(cap)+'-mobile')
            assert a['visible']==str(cap-1) and a['count']==1,a
            assert p.evaluate('index=>scene.goToSeat(index)',seat)
            a=shot('full-'+str(cap)+'-mobile-seated')
            assert a['visible']==str(cap-1) and a['count']==0,a
            p.evaluate('scene.setThirdPerson(true)')
            shot('full-'+str(cap)+'-mobile-third')
            p.evaluate('scene.setThirdPerson(false)')
            p.set_viewport_size({'width':1440,'height':860})
            p.emulate_media(reduced_motion='no-preference')
            p.evaluate("peers.forEach(peer=>scene.react('cheer',peer.id,false))")
            shot('full-'+str(cap)+'-wave',720)
            p.emulate_media(reduced_motion='reduce')
            p.evaluate("cap=>{scene.syncPlayers([],'self',cap);scene.reset()}",cap)
            p.set_viewport_size({'width':390,'height':844})
        p.evaluate('scene.dispose()')
        result['blocked']=blocked
        result['errors']=problems
        print('post',result['idleDelta'],result['reducedDelta'],blocked,problems)
        (folder/'stand-fans-browser.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
        assert not blocked and not problems
        ctx.close()
