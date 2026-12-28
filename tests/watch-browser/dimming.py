"""Two independent clients check venue presence, seat conflicts and dim-room viewing."""
from preview import service,driver,tab,snap,SINGLE,enter_stand
from playwright.sync_api import expect
import re
def sit(p,seat=None):
    expect(p.locator('#screen video')).to_have_attribute('data-lobby','true')
    expect(p.locator('#tuneId')).to_have_value('')
    if seat:
        p.locator('#pickStart').click()
        p.locator('#seatMap [data-seat='+seat+']').click()
    else:p.locator('#sitStart').click()
    expect(p.locator('#seatStatus')).to_have_text(re.compile((seat or '')+'.*已入座'),timeout=14000)
    if seat:
        expect(p.locator('#screen video')).to_have_attribute('data-lobby','true')
        expect(p.locator('#standTransport')).to_be_hidden()
        p.locator('#sourceSwitch').click()
        p.locator('#roomReplay').click()
        expect(p.locator('#seatStatus')).to_have_text(seat+' · 已入座')
    expect(p.locator('#standTransport')).to_be_visible()
    expect(p.locator('#screen video[data-film=stand]:not([data-lobby=true])')).to_be_visible()
    return p.locator('#seatStatus').text_content()[:3]
def dim(p,tag,touch=False):
    seat=p.locator('#seatStatus').text_content()
    p.locator('#dimStand').click()
    expect(p.locator('#dimStand')).to_have_attribute('aria-pressed','true')
    expect(p.locator('#wakeStand')).to_be_visible(timeout=7500)
    snap(p,tag+'-film')
    v=p.locator('#screen video')
    assert v.evaluate('v=>!v.paused&&v.videoWidth===1280&&v.videoHeight===720')
    assert p.locator('#standTransport').evaluate('e=>getComputedStyle(e).opacity')=='0'
    if touch:p.touchscreen.tap(107,230)
    else:p.mouse.move(330,240)
    expect(p.locator('#wakeStand')).to_be_hidden()
    expect(p.locator('#standTransport')).to_have_css('opacity','1')
    p.locator('#watchNow').click()
    expect(p.locator('#watchBar')).to_be_visible()
    p.locator('#watchBack').click()
    expect(p.locator('#seatStatus')).to_have_text(seat)
    p.keyboard.press('Escape')
    expect(p.locator('#dimStand')).to_have_attribute('aria-pressed','false')
    expect(p.locator('#home')).to_be_hidden()
    snap(p,tag+'-normal',400)
    print('PASS',tag,seat,'lighting, video, wake, focus, return',flush=True)
with service() as url,driver() as b:
    a=tab(b)
    a.goto(url,wait_until='domcontentloaded')
    enter_stand(a)
    sit(a,'B05')
    # A local source switch keeps the viewer in the lobby room. For the
    # two-person seat conflict both clients must join the public replay room.
    a.wait_for_function("localStorage.getItem('stand.seat.16')==='B05'")
    a.locator('#exitArena').click()
    expect(a.locator('#home')).to_be_visible()
    assert sit(a)=='B05','remembered seat was not restored'
    phone=tab(b,390,844,True)
    phone.goto(url,wait_until='domcontentloaded')
    enter_stand(phone)
    expect(phone.locator('#heroAudience')).to_have_text('1 人在看')
    expect(phone.locator('#heroAudience')).to_be_visible()
    snap(phone,'foyer')
    phone.locator('button[data-hall=football]').click()
    expect(phone.locator('#heroAudience')).to_be_hidden()
    phone.locator('button[data-hall=esports]').click()
    expect(phone.locator('#heroAudience')).to_be_visible()
    phone.evaluate("localStorage.setItem('stand.seat.16','B05')")
    assert sit(phone)!='B05','occupied B05 was picked'
    expect(a.locator('#presence')).to_have_text('2 / 16 人')
    dim(a,'desktop')
    dim(phone,'phone',True)
    for p in [phone,a]:
        assert not (p.problems or p.blocked),(p.problems,p.blocked)
        p.context.close()
    p=tab(b,1024,768)
    p.goto(SINGLE.as_uri(),wait_until='domcontentloaded')
    enter_stand(p)
    sit(p)
    dim(p,'single')
    assert not (p.problems or p.blocked),(p.problems,p.blocked)
    p.context.close()
