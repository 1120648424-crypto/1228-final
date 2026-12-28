"""Start all three direct links in a loopback room and in the offline build."""
import json
import os
import secrets
from pathlib import Path

from playwright.sync_api import sync_playwright,expect
from _court_browser import local_page,parser,report


def check_sound(page,selector):
    button=page.locator(selector)
    arena=page.locator('#mute')
    original=arena.get_attribute('aria-pressed')
    assert original in ('true','false')
    expect(button).to_have_attribute('aria-pressed',original)
    button.click()
    flipped='false' if original=='true' else 'true'
    for control in (button,arena):
        expect(control).to_have_attribute('aria-pressed',flipped)
    page.keyboard.press('m')
    for control in (button,arena):
        expect(control).to_have_attribute('aria-pressed',original)


def inspect(page,base):
    result={}
    for mode in ('basketball','football','cage'):
        page.goto(base+'#play='+mode,wait_until='domcontentloaded')
        if mode=='cage':
            expect(page.locator('#fightBoard')).to_be_visible(timeout=10000)
            check_sound(page,'#matchAudio')
            page.click('#gameReturn')
            expect(page.locator('#fightBoard')).not_to_be_visible()
        else:
            expect(page.locator('#liveCourt[open]')).to_have_attribute('data-sport',mode,timeout=10000)
            page.wait_for_function('() => courtPoster.complete && courtPoster.naturalWidth>0')
            page.click('[data-side="0"][data-role="field"]')
            page.wait_for_selector('#courtState:not(:empty)')
            expect(page.locator('.courtTop')).to_be_visible()
            check_sound(page,'#courtAudio')
            page.keyboard.press('v')
            expect(page.locator('#courtSummary')).to_contain_text('进行中')
            page.click('.courtTop')
            expect(page.locator('#courtSummary')).not_to_be_visible()
            page.keyboard.press('Escape')
            expect(page.locator('#liveCourt')).not_to_be_visible()
        page.wait_for_function("!location.hash&&!document.querySelector('#quickFight').disabled")
        expect(page.locator('#home')).to_be_visible()
        expect(page.locator('#home:not([data-entry]):not([data-travel]) #tunePlatform')).to_be_visible()
        result[mode]={'opened':True,'exitToHome':True,'muteAndRestore':True}
    for hash in ('#play=cage&mode=guest','#play=unexpected','#play=basketball3'):
        page.goto(base+hash,wait_until='domcontentloaded')
        page.wait_for_timeout(100)
        expect(page.locator('#liveCourt[open]')).to_have_count(0)
        expect(page.locator('#fightBoard')).not_to_be_visible()
    return result


def main():
    cli=parser(__doc__)
    cli.add_argument('--file',type=Path,default=Path(__file__).resolve().parents[2]/'看台.html')
    args=cli.parse_args()
    with sync_playwright() as api:
        with local_page(api,args.url,(1280,800),'links'+secrets.token_hex(4)) as page:
            live=inspect(page,args.url+'/')
        browser=api.chromium.launch(channel=os.getenv('PLAYWRIGHT_CHANNEL') or None,headless=True,
                                     args=['--mute-audio','--disable-background-networking','--enable-webgl'])
        try:
            page=browser.new_page(offline=True,viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
            page.set_default_timeout(10000)
            errors=[]
            page.on('pageerror',lambda exc:errors.append(str(exc)))
            page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(('file:','blob:','data:')) else r.abort())
            local=inspect(page,args.file.resolve().as_uri())
            assert not errors,errors
        finally:
            browser.close()
    report({'web':live,'standalone':local},args.output,'links.json')

if __name__=='__main__':
    main()
