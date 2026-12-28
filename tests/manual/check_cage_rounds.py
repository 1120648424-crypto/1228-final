"""Check timed defence, rematches and multiplayer using only a local room.

PLAYWRIGHT_CHANNEL=chrome python tests/manual/check_cage_rounds.py --url http://127.0.0.1:4173 --output /tmp/cage
"""
from contextlib import ExitStack
import os
from secrets import token_hex
from urllib.parse import parse_qsl, urlencode, urlsplit

from playwright.sync_api import expect, sync_playwright

from _court_browser import enter_stand, local_reel, open_break_menu, parser, report
from check_mobile_controls import check_bounds, routes


def run(browser, origin, output):
    code = 'CAGE' + token_hex(5).upper()
    errors = []
    results = {}
    if output:
        output.mkdir(parents=True, exist_ok=True)

    def capture(page, key):
        if output:
            page.screenshot(path=str(output / (key + '.png')), scale='css')

    def player(stack, size, touch=False, quick=False):
        ctx = browser.new_context(viewport=dict(zip(('width', 'height'), size)),
                                  has_touch=touch, is_mobile=touch, service_workers='block')
        stack.callback(ctx.close)
        local_only = routes(origin)

        def isolate(route):
            req = route.request
            url = urlsplit(req.url)
            if req.url.startswith(origin+'/') and url.path in ('/arena-room/events', '/arena-room/action'):
                args = dict(parse_qsl(url.query, keep_blank_values=True))
                if args.get('scope') == 'quick:esports':
                    args['scope'] += ':' + code
                    return route.continue_(url=url._replace(query=urlencode(args)).geturl())
            return local_only(route)

        ctx.route('**/*', isolate)
        local_reel(ctx)
        if hasattr(ctx, 'route_web_socket'):
            ctx.route_web_socket('**/*', lambda ws: ws.close())
        page = ctx.new_page()
        page.on('pageerror', lambda exc: errors.append(str(exc)))
        page.goto(origin + ('/' if quick else '/#mode=guest&theme=esports&room='+code))
        activate = page.tap if touch else page.click
        if quick:
            enter_stand(page)
            open_break_menu(page)
            activate('#quickFight')
        else:
            activate('#roomMenu')
            activate('#breakRoom')
            activate('#gameFight [data-game-command=join]')
        expect(page.locator('#fightBoard')).to_be_visible()
        return page

    def parry(page, key):
        page.wait_for_function("!!document.querySelector('#matchCue[data-parry]')", timeout=4800)
        if key:
            page.keyboard.press(key)
        else:
            page.tap('#hudFight [data-game-command=guard]')
        expect(page.locator('#matchCue')).to_contain_text('精准格挡', timeout=1300)

    with ExitStack() as stack:
        page = player(stack, (1440, 900), quick=True)
        expect(page.locator('#matchKind')).to_contain_text('单人陪练')
        expect(page.locator('#matchCue')).to_contain_text('重击来袭', timeout=4500)
        page.wait_for_timeout(255)
        capture(page, 'solo-attack')
        parry(page, 'Space')
        capture(page, 'solo-parry')
        page.keyboard.press('j')
        expect(page.locator('#matchScore')).to_contain_text('78 HP')
        capture(page, 'solo-counter')
        results['counter'] = page.locator('#matchScore').text_content()
        print('Practice parry and counter:', results['counter'], flush=True)
        # Send real jabs and wait through recovery. No simulation state is edited.
        for _ in range(36):
            if page.locator('#gameHud').get_attribute('data-combat') != 'live':
                break
            page.keyboard.press('j')
            page.wait_for_timeout(360)
        expect(page.locator('#gameHud')).to_have_attribute('data-combat', 'won')
        expect(page.locator('.cage-recap')).to_contain_text('命中')
        results['recap'] = page.locator('.cage-recap').text_content()
        expect(page.locator('#gameFeedback')).to_contain_text('最佳连击')
        page.wait_for_timeout(790)
        capture(page, 'solo-ko')
        expect(page.locator('#fightBoard strong')).to_have_text('R2')
        expect(page.locator('#fightBoard b')).to_have_text(['100 HP', '100 HP'])
        expect(page.locator('#gameFeedback')).to_contain_text('Lv.2')
        capture(page, 'next-round')
        expect(page.locator('#gameHud')).to_have_attribute('data-combat', 'down', timeout=22000)
        capture(page, 'down')
        expect(page.locator('#hudFight [data-game-command=join]')).to_be_enabled(timeout=6000)
        page.keyboard.press('r')
        expect(page.locator('#fightBoard strong')).to_have_text('R3')
        expect(page.locator('#fightBoard b')).to_have_text(['100 HP', '100 HP'])
        results['replay'] = page.locator('#gameFeedback').text_content()
        page.click('#gameReturn')
        expect(page.locator('#home')).to_be_visible()
        print('KO, automatic round and manual replay passed', flush=True)

    with ExitStack() as stack:
        left = player(stack, (1280, 800))
        right = player(stack, (785, 750))
        expect(left.locator('#fightBoard strong')).to_have_text('VS')
        left.keyboard.press('k')
        parry(right, 'i')
        right.keyboard.press('j')
        for client in (left, right):
            expect(client.locator('#fightBoard b')).to_have_text(['78 HP', '100 HP'])
        capture(right, 'pvp-counter')
        third = player(stack, (320, 640), touch=True)
        expect(third.locator('#cycleTarget')).to_be_visible()
        old = third.locator('#matchScore').text_content().split('·')[0]
        third.tap('#cycleTarget')
        expect(third.locator('#matchScore')).not_to_contain_text(old)
        results['threePlayers'] = check_bounds(third, True)
        third.tap('#hudFight [data-game-command=heavy]')
        expect(third.locator('#matchCue')).to_contain_text('重击')
        assert third.locator('#matchCue').bounding_box()['height'] < 70
        capture(third, 'three-players')
        for client in (third, right, left):
            client.click('#gameReturn')
            expect(client.locator('#matchOverlay')).to_be_hidden()
            client.click('#exitArena')
        print('Player vs player and target selection passed', flush=True)

    for w, h in [(390, 844), (844, 390), (320, 640)]:
        with ExitStack() as stack:
            page = player(stack, (w, h), touch=True)
            count = 0
            toggle = page.locator('#matchOverlay .coach-toggle')
            for _ in range(2):
                count += check_bounds(page, True)
                toggle.tap()
            expect(page.locator('#matchCue')).to_contain_text('重击来袭')
            page.wait_for_timeout(195)
            capture(page, f'touch-{w}')
            parry(page, None)
            page.tap('#hudFight [data-game-command=punch]')
            expect(page.locator('#matchScore')).to_contain_text('78 HP')
            capture(page, f'counter-{w}')
            results[f'touch{w}'] = count
            page.tap('#gameReturn')
            expect(page.locator('#matchOverlay')).to_be_hidden()
            page.tap('#exitArena')
            print('Touch passed', w, flush=True)
    assert not errors, errors
    return results


def main():
    args = parser(__doc__).parse_args()
    with sync_playwright() as api:
        browser = api.chromium.launch(channel=os.getenv('PLAYWRIGHT_CHANNEL') or None, headless=True,
            args=['--mute-audio', '--enable-webgl', '--disable-background-networking', '--no-proxy-server',
                  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE [::1]'])
        try:
            results = run(browser, args.url, args.output)
        finally:
            browser.close()
    report(results, args.output, 'cage-rounds.json')


if __name__ == '__main__':
    main()
