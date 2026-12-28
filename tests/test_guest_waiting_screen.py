from playwright.sync_api import expect
from test_host_screen import player, visit


def test_guest_arrives_before_host_and_only_drags_the_vacant_notice(visit):
    guest = visit('mode=guest&room=WAIT012')
    screen = guest.locator('#screen')
    expect(screen).to_contain_text('等待房主加入')
    expect(guest.locator('#castNow')).to_be_hidden()
    expect(guest.locator('#sourceSwitch')).to_be_disabled()
    assert screen.evaluate("""s => {
        const b = s.getBoundingClientRect(), hit = document.elementFromPoint(
            b.left + b.width * .08, b.top + b.height * .15)
        return hit === s && s.firstElementChild.inert &&
            !s.querySelector('button, a, input, iframe, video')
    }""")
    # Record each mount, including an iframe replaced before its first request.
    guest.evaluate("""() => {
        window.playerMounts = 0
        new MutationObserver(records => {
            for (const change of records) for (const node of change.addedNodes) {
                if (node.tagName === 'IFRAME') window.playerMounts++
            }
        }).observe(document.querySelector('#screen'), {childList:true})
    }""")
    host = visit('mode=host&room=WAIT012&platform=huya&roomId=111')
    player(guest, '111')
    assert screen.evaluate('s => s.inert')
    assert guest.evaluate('window.playerMounts') == 1
    assert guest.locator('#screen iframe').evaluate("f => getComputedStyle(f).pointerEvents") == 'none'
    host_url = host.url
    host.click('#exitArena')
    expect(screen).to_contain_text('房主已离开')
    expect(screen.locator('iframe')).to_have_count(0)
    assert screen.evaluate('s => s.inert')
    # The same source must re-open after an actual departure.
    host.goto(host_url, wait_until='domcontentloaded')
    player(guest, '111')
    assert guest.evaluate('window.playerMounts') == 2
    assert screen.evaluate('s => s.inert')
