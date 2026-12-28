"""Loopback-only check of VIP room creation, pairing and invitation privacy."""
from preview import ROOT, driver, service, tab, enter_stand
from playwright.sync_api import expect


def open_club(page, section):
    if page.locator('#fanToggle').is_visible():
        page.click('#fanToggle')
    else:
        page.click('#roomMenu')
        page.click('#clubMenu')
    page.click(f'[data-tab-f="{section}"]')


def check_links(page, origin, fragment):
    # Only a response header contains the sample address. No LAN interface
    # or real clipboard is used, and no generated invitation is opened.
    state = {}

    def pairing(route):
        if route.request.headers.get('x-stand-pairing') != '1':
            return route.fallback()
        route.fulfill(status=200, body='shared', headers=state)

    page.route(origin+'arena-mode', pairing)
    page.evaluate("""() => Object.defineProperty(navigator,'clipboard',{
      configurable:true, value:{writeText:async text=>{window.lastInvitation=text}}
    })""")
    open_club(page, 'social')
    for mode, address in [('mac', 'http://192.168.27.11:4289/'),
                          ('terminal', 'http://10.0.0.3:45555/'), ('terminal', '')]:
        state.clear()
        state['X-Stand-Invite'] = mode
        if address:
            state['X-Stand-Share-URL'] = address
        page.click('#fLink')
        page.wait_for_function('url=>window.lastInvitation===url', arg=(address or origin)+fragment)
    if fragment.startswith('#mode=public'):
        state['X-Stand-Share-URL'] = 'http://10.0.0.3:45555/'
        page.evaluate("()=>{navigator.clipboard.writeText=async()=>{throw Error('clipboard unavailable')}}")
        page.click('#fLink')
        expect(page.locator('#fShareFallback')).to_have_value(state['X-Stand-Share-URL']+fragment)
    page.click('#fanPanel .dismiss')
    page.unroute(origin+'arena-mode', pairing)


def new_box(page):
    open_club(page, 'explore')
    page.locator('#fDestinations').get_by_text('VIP 包厢').click()
    button = page.locator('#fStation button')
    button.click()
    expect(page.locator('#fStation p')).to_contain_text('不带入本地影片')
    expect(button).to_have_text('确认新建包厢')
    expect(page.locator('#screen [data-film=file]')).to_be_visible()
    button.click()
    expect(page.locator('#standCode')).to_be_visible()
    code = page.inner_text('#standCode')
    entry = page.evaluate('window.ARENA_ENTRY')
    assert entry['room'] == code and entry['mode'] == 'host' and entry['capacity'] == 6
    assert entry['platform'] == 'stand' and entry['roomId'] == 'lobby'
    assert 'local-' not in str(entry) and 'local-' not in page.url
    expect(page.locator('#screen [data-film=file]')).to_have_count(0)
    expect(page.locator('#screen video[data-film=stand]')).to_be_attached()
    return code


with service() as url, driver() as browser:
    host, guest = tab(browser), tab(browser, 390, 844, True)
    try:
        host.goto(url, wait_until='domcontentloaded')
        enter_stand(host)
        host.click('[data-hall=football]')
        host.click('[data-capacity="16"]')
        host.click('#sitStart')
        expect(host.locator('#seatStatus')).to_contain_text('已入座', timeout=14000)
        check_links(host, url, '#mode=public&theme=football&capacity=16&platform=stand&roomId=arena&sit=1')
        host.click('#exitArena')
        host.click('#friendsStart')
        host.click('#createFriends')
        expect(host.locator('#standCode')).to_be_visible()
        code = host.inner_text('#standCode')
        fragment = '#join='+code
        host.click('#readyWatch')
        guest.goto(url+fragment, wait_until='domcontentloaded')
        for p in (host, guest):
            expect(p.locator('#seatStatus')).to_contain_text('已入座', timeout=14000)
            check_links(p, url, fragment)
        movie = ROOT/'dist/assets/arena.mp4'
        host.click('#sourceSwitch')
        host.click('#startCopy')
        host.set_input_files('#copyInput', movie)
        guest.click('#chooseCopy')
        guest.set_input_files('#copyInput', movie)
        for p in (host, guest):
            expect(p.locator('#copyReady')).to_have_text('2/2 就绪')
        assert len({code, new_box(guest), new_box(host)}) == 3
        for p in (host, guest):
            assert not p.problems and not p.blocked, (p.problems, p.blocked)
        print('OK: 2 participants, 9 invitation copies, manual copy, 2 separate six-seat lobbies.')
    finally:
        host.context.close()
        guest.context.close()
