"""Check the coach, exit and action buttons in an isolated local room.

PLAYWRIGHT_CHANNEL=chrome python tests/manual/check_mobile_controls.py --url http://127.0.0.1:4173
"""
import os
from secrets import token_hex
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from _court_browser import parser, report


def routes(origin):
    def local_only(route):
        url = route.request.url
        if not url.startswith(origin + '/'):
            return route.abort('blockedbyclient')
        path = urlsplit(url).path
        if path == '/arena-companion':
            return route.fulfill(json={'available': False, 'cloud': False, 'local': False})
        if path in ('/arena-broadcasts', '/arena-live', '/arena-esports', '/arena-schedule'):
            return route.fulfill(json={'games': [], 'events': [], 'matches': []})
        return route.continue_()
    return local_only


def check_bounds(page, cage):
    # Sample both sides of the toggle. The exit and toggle centres used to
    # work even when the right third of the toggle exited the match.
    result = page.evaluate("""cage => {
      const prefix = cage ? '#matchOverlay ' : '#courtPlay '
      const coach = prefix + '.arena-coach'
      const obstacles = cage ? ['#gameHud', '#gameReturn', '#matchAudio', '#fightBoard']
          : ['#courtExit', '#courtAudio', '.courtTop', '.courtActions', '#courtStick']
      const buttons = cage ? '#gameReturn, #matchAudio, #hudFight button'
          : '#courtExit, #courtAudio, .courtTop, .courtActions button, #courtStick'
      const area = document.querySelector(coach).getBoundingClientRect()
      const misses = []
      for (const selector of obstacles) {
        const b = document.querySelector(selector).getBoundingClientRect()
        if (area.right > b.left && area.left < b.right &&
            area.bottom > b.top && area.top < b.bottom) misses.push(selector)
      }
      let checked = 0
      for (const e of document.querySelectorAll(buttons + ', ' + coach + ' button')) {
        const b = e.getBoundingClientRect()
        if (!b.width || !b.height || e.disabled) continue
        checked++
        for (const u of [.17, .5, .83]) {
          const node = document.elementFromPoint(b.x + u * b.width, b.y + b.height / 2)
          if (!e.contains(node)) misses.push(e.id || e.textContent)
        }
      }
      return {checked, misses}
    }""", cage)
    assert result['checked'] >= (6 if cage else 9), result
    assert not result['misses'], result
    return result['checked']


def inspect(browser, origin, width, height, output):
    size = dict(width=width, height=height)
    context = browser.new_context(viewport=size, screen=size, is_mobile=True, has_touch=True,
                                  device_scale_factor=2, service_workers='block', locale='zh-CN')
    context.route('**/*', routes(origin))
    if hasattr(context, 'route_web_socket'):
        context.route_web_socket('**/*', lambda ws: ws.close())
    page = context.new_page()
    errors, totals = [], {}
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.set_default_timeout(8000)
    try:
        page.goto(origin + '/#mode=guest&room=PAD' + token_hex(5).upper(), wait_until='domcontentloaded')
        expect(page.locator('#presence')).to_contain_text(' / 6 人')
        page.tap('#plazaShortcut')
        for index, sport in [(5, 'basketball'), (6, 'football'), (7, 'cage')]:
            page.locator('#fDestinations button').nth(index).tap()
            page.locator('#fStation button').first.tap()
            cage = sport == 'cage'
            if not cage:
                page.tap('#liveCourt [data-role="field"][data-side="0"]')
                # The score button appears with the first authoritative snapshot.
                expect(page.locator('.courtTop')).to_be_visible()
                expect(page.locator('#courtState')).not_to_be_empty()
            root = '#matchOverlay' if cage else '#courtPlay'
            toggle = page.locator(root + ' .coach-toggle')
            expect(toggle).to_be_visible()
            expect(page.locator('#hudFight' if cage else '.courtActions')).to_be_visible()
            expect(page.locator('#matchAudio' if cage else '#courtAudio')).to_be_visible()
            checked = 0
            for _ in range(2):
                state = toggle.get_attribute('aria-expanded')
                checked += check_bounds(page, cage)
                if output:
                    output.mkdir(parents=True, exist_ok=True)
                    filename = f'{width}x{height}-{sport}-{state}.png'
                    page.screenshot(path=str(output / filename), scale='css')
                b = toggle.bounding_box()
                page.touchscreen.tap(b['x'] + .83 * b['width'], b['y'] + .5 * b['height'])
                expect(toggle).to_have_attribute('aria-expanded', 'false' if state == 'true' else 'true')
            page.tap('#hudFight [data-game-command=punch]' if cage else '#courtPlay [data-move=pass]')
            page.tap('#gameReturn' if cage else '#courtExit')
            page.tap('#fBack')
            expect(page.locator('#fDestinations button').first).to_be_visible()
            totals[sport] = checked
        assert not errors, errors
        return totals
    finally:
        context.close()


def main():
    args = parser(__doc__).parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            channel=os.getenv('PLAYWRIGHT_CHANNEL') or None, headless=True,
            args=['--mute-audio', '--enable-webgl', '--disable-background-networking'])
        try:
            counts = {f'{w}x{h}': inspect(browser, args.url, w, h, args.output)
                      for w, h in [(390, 844), (844, 390), (320, 640)]}
        finally:
            browser.close()
    report(counts, args.output, 'mobile-controls.json')


if __name__ == '__main__':
    main()
