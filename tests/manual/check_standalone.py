"""Start the single-file arena in offline Chrome and exercise the principal entry points."""
import argparse
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright, expect

from _court_browser import enter_stand, local_reel, open_break_menu


def verify(page,source):
    requests=[]
    errors=[]
    def guard(route):
        if urlsplit(route.request.url).scheme in ('file','data','blob'):return route.continue_()
        requests.append(urlsplit(route.request.url).hostname)
        route.abort()
    page.route('**/*',guard)
    local_reel(page)
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.add_init_script("""
      window.cspFailures=[];
      document.addEventListener('securitypolicyviolation',e=>cspFailures.push(e.effectiveDirective))
    """)
    page.goto(source.as_uri(),wait_until='domcontentloaded')
    page.locator('#soloLoad').wait_for(state='detached', timeout=20000)
    enter_stand(page)
    expect(page.locator('#home')).not_to_have_attribute('aria-busy', 'true')
    page.click('#home [data-capacity="6"]')
    page.click('#sitStart')
    expect(page.locator('#presence')).to_contain_text('1 / 6')
    for theme in ['esports','basketball','football']:
        page.select_option('#venueTheme',theme)
        expect(page.locator('#stage')).to_have_attribute('data-venue-theme',theme)
    page.select_option('#roomCapacity','16')
    expect(page.locator('#presence')).to_contain_text('1 / 16')
    page.click('#fanToggle')
    page.click('[data-tab-f=explore]')
    places=page.locator('#fDestinations button')
    expect(places).to_have_count(9)
    venue=page.locator('#fMap')
    for i in range(9):
        places.nth(i).click()
        expect(venue).to_have_attribute('data-position','0.00,2.31')
        name=venue.get_attribute('data-place')
        if i in (5,6):
            sport,key=('basketball','g') if i==5 else ('football','f')
            page.click('#fStation button:not([data-practice])')
            expect(page.locator('#courtLobby')).to_be_visible()
            page.click('#courtLobby button[data-side="0"][data-role="field"]')
            expect(page.locator('#courtPlay')).to_be_visible()
            page.keyboard.down('ArrowUp')
            page.wait_for_timeout(500)
            page.keyboard.up('ArrowUp')
            page.click('#courtExit')
            expect(venue).to_be_visible()
            page.click(f'#fStation [data-practice="{sport}"]')
            expect(page.locator('#playBall')).to_be_visible()
            page.keyboard.down(key)
            page.wait_for_timeout(390)
            page.keyboard.up(key)
            expect(page.locator('#playBall')).to_be_disabled()
            page.click('#gameReturn')
            expect(venue).to_be_visible()
            expect(venue).to_have_attribute('data-place',name)
        elif i==8:
            with page.expect_download() as result:
                page.click('#fStation button')
            assert result.value.path().read_bytes().startswith(b'\x89PNG')
        page.click('#fBack')
    page.keyboard.press('Escape')
    page.click('#exitArena')
    expect(page.locator('#home')).to_be_visible()
    open_break_menu(page)
    page.click('#quickFight')
    expect(page.locator('#matchKind')).to_contain_text('单人陪练')
    page.keyboard.press('j')
    expect(page.locator('#matchScore')).to_contain_text('88 HP')
    page.click('#gameReturn')
    expect(page.locator('#home')).to_be_visible()
    assert not requests,requests
    assert not errors,errors
    assert not page.evaluate('window.cspFailures')
    print('Standalone OK · 3 themes, 2 capacities, 9 rooms, 2 matches, 2 drills, exported PNG, sparring')
    print('No external requests, CSP violations, or unhandled page exceptions.')


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('file',type=Path,nargs='?',
        default=Path(__file__).resolve().parents[2]/'看台.html')
    args=cli.parse_args()
    with sync_playwright() as p:
        browser=p.chromium.launch(channel=os.getenv('PLAYWRIGHT_CHANNEL') or None,
            headless=True,args=['--enable-webgl','--mute-audio','--disable-background-networking'])
        try:
            page=browser.new_page(viewport={'width':1280,'height':840},
                reduced_motion='reduce',device_scale_factor=1,offline=True)
            page.set_default_timeout(8500)
            verify(page,args.file.resolve())
        finally:
            browser.close()


if __name__=='__main__':main()
