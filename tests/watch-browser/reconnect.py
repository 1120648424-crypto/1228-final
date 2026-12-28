"""Drop live SSE transports, then check seats and clocks against fresh server snapshots.

No fabricated room events. The harness physically closes the client streams and
triggers the same onerror callback that the browser uses after a network loss.
"""
from preview import ROOT,service,driver,tab,snap,enter_stand
from playwright.sync_api import expect

hook="""(() => {
  const Source=window.EventSource;
  window.EventSource=class extends Source {
    constructor(url, options) {
      super(url,options);
      if(!new URL(url,location.href).pathname.endsWith('/arena-room/events'))return;
      window.pipe=this;
      this.addEventListener('room',e=>{
        const data=JSON.parse(e.data);
        if(this===window.pipe)window.snapshot=data;
      });
    }
  };
  window.drop=()=>{
    const stream=window.pipe, original=snapshot.selfId;
    stream.close();
    stream.onerror(new Event('error'));
    return original;
  };
})()"""
film=ROOT/'dist/assets/arena.mp4'
play='#standTransport [data-transport="play"]'
def click(p,selector):p.locator(selector).click()
def step(s):print(s,flush=True)
def open_client(browser,url,size=(1280,800)):
    p=tab(browser,*size)
    p.add_init_script(hook)
    p.set_default_timeout(13000)
    p.goto(url,wait_until='domcontentloaded')
    p.wait_for_function('()=>document.querySelector("#screen video")?.videoWidth>0 || document.querySelector("#screen [data-copy-waiting]")')
    return p
def seat(p,desired=None,old=None):
    p.wait_for_function("""([id,label])=>{
      const s=window.snapshot,m=s?.players.find(p=>p.id===s.selfId);
      return !!(s && s.selfId!==id && m?.seated && m.seatId && (!label || m.seatId===label)
        && !document.querySelector('dialog#standProblem[open]'));
    }""",arg=[old,desired],timeout=16000)
    label=p.evaluate('snapshot.players.find(p=>p.id===snapshot.selfId).seatId')
    expect(p.locator('#seatStatus')).to_contain_text(label+' · 已入座')
    return label
def valid(p):
    assert not p.problems and not p.blocked,(p.problems,p.blocked)
    assert p.locator('#screen video').count()==1
    assert not p.locator('body.playing,#standProblem[open],#seatMap[open]').count()
def synced(pages,paused,moment=None):
    for _ in range(52):
        data=[p.evaluate("""()=>{const v=document.querySelector('#screen video');
         return v?.readyState>=2 ? [v.paused,v.currentTime,v.dataset.film] : []}""") for p in pages]
        if all(x and x[0]==paused and abs(x[1]-(moment if moment!=None else data[0][1]))<(.07 if paused else .55) and x[2]==data[0][2] for x in data):
            step(('sync',data))
            return
        pages[0].wait_for_timeout(130)
    raise AssertionError(data)
def observe(p,label,mine):
    expect(p.locator('#seatMap [data-seat='+label+']')).to_have_attribute('data-state','mine' if mine else 'occupied')
def run(browser,url):
    a=open_client(browser,url)
    enter_stand(a)
    expect(a.locator('#screen video')).to_have_attribute('data-lobby','true')
    expect(a.locator('#tuneId')).to_have_value('')
    click(a,'#friendsStart');click(a,'#createFriends')
    expect(a.locator('#standCode')).to_be_visible()
    link=a.locator('#inviteLink').input_value()
    click(a,'#readyWatch')
    first=seat(a)
    b=open_client(browser,link,(1024,720))
    couple=[a,b]
    second=seat(b)
    assert first!=second
    observe(a,second,False);observe(b,first,False)
    synced(couple,False)
    click(b,'#watchNow')
    old=b.evaluate('drop()')
    assert seat(b,second,old)==second
    expect(b.locator('body.watch-focus')).to_have_count(1)
    observe(a,second,False);synced(couple,False)
    b.keyboard.press('Escape')
    step('PASS focused guest reconnect')
    click(a,'#sourceSwitch');click(a,'#startCopy')
    a.locator('#copyInput').set_input_files(film)
    click(b,'#chooseCopy');b.locator('#copyInput').set_input_files(film)
    for p in couple:expect(p.locator('#copyReady')).to_have_text('2/2 就绪')
    a.locator('#seekFilm').evaluate("el=>{el.value=8.6;el.dispatchEvent(new Event('input'))}")
    synced(couple,True,8.6)
    click(a,'#dimStand')
    old=a.evaluate('drop()')
    seat(a,first,old)
    observe(b,first,False)
    expect(a.locator('body.dim-hall')).to_have_count(1)
    for p in couple:
        expect(p.locator('#copyReady')).to_have_text('2/2 就绪')
        assert p.locator('#screen [data-film=file]').count()==1
    synced(couple,True,8.6)
    a.keyboard.press('Escape')
    click(a,play);synced(couple,False)
    step('PASS dimmed host reconnected, file retained')
    # Keep a third connection ready. Take the disconnected user's chair
    # before its 500ms recovery. The original client should get a new one.
    c=open_client(browser,link,(1040,720))
    third=seat(c)
    click(c,'#chooseCopy');c.locator('#copyInput').set_input_files(film)
    for p in [a,b,c]:expect(p.locator('#copyReady')).to_have_text('3/3 就绪')
    click(a,play);synced([a,b,c],True)
    click(c,'#openSeatMap')
    c.evaluate("""label=>{
      const target=document.querySelector('#seatMap [data-seat="'+label+'"]');
      window.take=new MutationObserver(()=>{
        if(target.dataset.state!=='available')return;
        take.disconnect();target.click();
      });
      take.observe(target,{attributes:true,attributeFilter:['data-state']});
    }""",second)
    click(b,'#watchNow')
    old=b.evaluate('drop()')
    seat(c,second)
    alternate=seat(b,old=old)
    assert alternate!=second and alternate!=first,(first,second,third,alternate)
    expect(b.locator('body.watch-focus')).to_have_count(1)
    b.keyboard.press('Escape')
    observe(a,alternate,False);observe(a,second,False)
    for p in [a,b,c]:
        expect(p.locator('#copyReady')).to_have_text('3/3 就绪')
        assert p.evaluate('new Set(snapshot.players.filter(p=>p.seated).map(p=>p.seatId)).size')==3
        valid(p)
    step(('PASS contested reconnect',first,second,third,alternate))
    click(a,play)
    synced([a,b,c],False)
    click(b,'#chatToggle')
    b.fill('#msg','回来了，继续看！');b.locator('#msg').press('Enter')
    expect(a.locator('#messages')).to_contain_text('回来了，继续看！')
    click(a,'#openSeatMap');snap(a,'restored')
    click(a,'#closeSeatMap');click(a,'#exitArena')
    for p in [b,c]:expect(p.locator('#failureTitle')).to_have_text('这场同看已结束')
    step('PASS restored host retains authority')
    for p in [b,c]:p.context.close()
    click(a,'#pickStart');click(a,'#seatMap [data-seat=B05]')
    seat(a,'B05')
    expect(a.locator('#screen video')).to_have_attribute('data-lobby','true')
    expect(a.locator('#standTransport')).to_be_hidden()
    old=a.evaluate('drop()')
    seat(a,'B05',old)
    valid(a)
    expect(a.locator('#screen video')).to_have_attribute('data-lobby','true')
    expect(a.locator('#standTransport')).to_be_hidden()
    click(a,'#sourceSwitch');click(a,'#roomReplay')
    expect(a.locator('#standTransport')).to_be_visible()
    a.wait_for_function("document.querySelector('#screen video[data-film=stand]:not([data-lobby=true])')?.currentTime>0")
    assert seat(a,'B05')=='B05'
    click(a,play)
    a.locator('#seekFilm').evaluate("el=>{el.value=8.6;el.dispatchEvent(new Event('input'))}")
    synced([a],True,8.6)
    old=a.evaluate('drop()')
    seat(a,'B05',old)
    valid(a)
    expect(a.locator('#standTransport')).to_be_visible()
    synced([a],True,8.6)
    step('PASS public room reconnect, waiting screen and explicit replay retained')
    click(a,'#exitArena')
    a.context.close()
if __name__=='__main__':
    with service() as url, driver() as browser:
        try:run(browser,url)
        except Exception:
            for i,c in enumerate(browser.contexts):
                for j,p in enumerate(c.pages):
                    if p.is_closed():continue
                    print('failure',i,j,p.problems,p.blocked,p.evaluate("document.body.innerText.slice(0,360)"),flush=True)
                    snap(p,'failure-%s-%s'%(i,j))
            raise

