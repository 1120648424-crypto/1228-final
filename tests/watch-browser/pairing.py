"""The QR code follows the local launcher's share state. No private interface is bound."""
from preview import *
from playwright.sync_api import expect
from base64 import b64decode
import shutil
# The only real server uses an ephemeral loopback port. The fixture emits
# synthetic launcher events over stdin without any external API or HTTP switch.
script=r"""
import {createInterface} from 'node:readline';
import {server} from './server.mjs';
server.listen({host:'127.0.0.1',port:0},()=>console.log(server.address().port));
const input=createInterface({input:process.stdin});
input.on('line',s=>{
  if(s==='mac'||s==='terminal')server.emit('stand-share-mode',s);
  else server.emit('stand-sharing',s==='stop'?null:s);
  console.log('ack');
});
input.once('close',()=>{server.closeAllConnections();server.close();});
"""
env={'PATH':os.environ['PATH'],'HOST':'127.0.0.1','STAND_LOCAL':'1','STAND_MANAGED':'1','STAND_ENABLE_AI':'0'}
node=local_server_args(env)
assert node.pop()=='server.mjs'
report={'cases':[],'realLAN':False}
images={}
with subprocess.Popen([*node,'--input-type=module','-e',script],cwd=ROOT,env=env,text=True,
                      stdout=subprocess.PIPE,stdin=subprocess.PIPE) as proc:
    def emit(msg):
        proc.stdin.write(msg+'\n');proc.stdin.flush()
        assert proc.stdout.readline().strip()=='ack'
    try:
        url='http://127.0.0.1:'+str(int(proc.stdout.readline().strip()))+'/'
        with driver() as browser:
            for mode,width,height,ip in [('mac',1440,900,'192.168.128.244:4289'),
                                         ('terminal',390,844,'10.14.158.177:49260')]:
                emit(mode)
                page=tab(browser,width,height,width<600)
                requests=[]
                page.on('request',lambda r:requests.append(r.url) if 'x-stand-pairing' in r.headers else None)
                page.goto(url,wait_until='domcontentloaded')
                enter_stand(page)
                page.click('#friendsStart');page.click('#createFriends')
                code=page.locator('#standCode');expect(code).to_be_visible()
                fragment='#join='+code.inner_text()
                initial=url+fragment
                link=page.locator('#inviteLink')
                hint=page.locator('#shareHint')
                qr=page.locator('#inviteQr canvas')
                expect(hint).to_contain_text('同网分享' if mode=='mac' else 'share')
                expect(link).to_have_value(initial)
                expect(qr).to_have_count(0)
                snap(page,mode+'-local',60)
                def active(origin,tag):
                    emit(origin)
                    expected=origin+fragment
                    expect(link).to_have_value(expected,timeout=6000)
                    expect(qr).to_be_visible()
                    expect(page.locator('#copyInvite')).to_have_text('复制同网邀请链接')
                    assert page.locator('#standFriends').evaluate('d=>d.scrollWidth<=d.clientWidth+1')
                    image=TEMP/(mode+'-'+tag+'-qr.png')
                    image.write_bytes(b64decode(qr.evaluate('c=>c.toDataURL("image/png").split(",")[1]')))
                    images[image]=expected
                    shown=TEMP/(mode+'-'+tag+'-screen.png')
                    qr.screenshot(path=shown)
                    images[shown]=expected
                    snap(page,mode+'-'+tag,60)
                active('http://'+ip+'/','share')
                emit('stop')
                expect(link).to_have_value(initial,timeout=6000)
                expect(qr).to_have_count(0)
                expect(page.locator('#copyInvite')).to_have_text('复制本机邀请链接')
                active('http://172.24.145.235:61280/','new-link')
                page.click('#readyWatch')
                expect(page.locator('#standFriends')).to_be_hidden()
                captured=len(requests)
                emit('stop')
                page.wait_for_timeout(1800)
                assert len(requests)==captured
                page.click('#standInvite')
                expect(link).to_have_value(initial)
                expect(qr).to_have_count(0)
                assert not page.problems and not page.blocked,(page.problems,page.blocked)
                report['cases'].append(dict(launcher=mode,viewport=[width,height],updates=captured,
                                            closedStopsRequests=True,errors=0,external=0))
                page.context.close()
    finally:
        proc.terminate()
        try:proc.wait(4)
        except subprocess.TimeoutExpired:proc.kill()
if sys.platform=='darwin' and shutil.which('xcrun'):
    decoder=Path(__file__).with_name('DecodeInvite.swift')
    decoded=subprocess.check_output(['/usr/bin/xcrun','swift','-module-cache-path',str(TEMP/'swift-cache'),
                                     str(decoder),*images],text=True,timeout=130)
    assert decoded.splitlines()==list(images.values())
    report['decodedFromPixels']=len(images)
(TEMP/'pairing.json').write_text(json.dumps(report,indent=2))
print(report)
