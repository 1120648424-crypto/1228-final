#!/usr/bin/env python3
"""Keyboard-only viewing checks with the local replay. No chat is sent.

Set STAND_SINGLE to an offline HTML build and STAND_ARTIFACTS to the report
directory. Run with python3 -B tests/watch-browser/keyboard.py (Playwright,
Chrome and Node). The website is served on a temporary loopback port.
"""
import json
import re

from playwright.sync_api import expect
from preview import SINGLE, TEMP, driver, service, tab, enter_stand


# A Tab between the end and start of a document may stop in browser chrome,
# represented as BODY. Native video controls share one shadow host. Do not
# mistake either case for an application control covered by an overlay.
FOCUS = """selector => {
  const a=document.activeElement,r=a.getBoundingClientRect()
  const describe=el=>el?.id || el?.dataset.seat || el?.dataset.hall ||
    el?.dataset.transport || el?.getAttribute('aria-label') || el?.tagName || 'none'
  const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
  const probe=!['BODY','VIDEO','CANVAS'].includes(a.tagName)
  const scope=a.closest('aside,dialog,[popover],#home,#watchBar,#screen')
  return {name:describe(a),scope:scope?.id||'',matches:a.matches(selector),
          covered:probe&&!a.contains(hit)?describe(hit):'',
          overlay:document.querySelector('dialog[open],aside:not([hidden]),:popover-open')?.id||'',
          focus:document.body.classList.contains('watch-focus'),
          dim:document.body.classList.contains('dim-hall')}
}"""


class Audit:
    def __init__(self, browser, edition):
        self.page = tab(browser, 1280, 800)
        self.edition = edition
        self.data = dict(findings=[], steps={}, routes={}, names={}, blocked=self.page.blocked, errors=self.page.problems)
        self.where = 'open'
        self.shots = set()

    def capture(self, name):
        if name not in self.shots:
            self.shots.add(name)
            self.page.screenshot(path=TEMP / (self.edition+'-'+name+'.png'))

    def issue(self, label, state):
        if not any(row['label'] == label for row in self.data['findings']):
            self.data['findings'].append(dict(label=label, state=state))
            self.capture(label)

    def observe(self, label, expected=None):
        state = self.page.evaluate(FOCUS, expected or '*')
        self.data['steps'][label] = state
        if expected and not state['matches']:
            self.issue(label, state)
        return state

    def key(self, key, settle=70):
        self.page.keyboard.press(key)
        if settle:
            self.page.wait_for_timeout(settle)

    def reach(self, target):
        self.where = target
        for _ in range(85):
            if self.page.evaluate('sel=>document.activeElement.matches(sel)', target):
                return
            self.key('Tab', 0)
        raise AssertionError('Cannot reach '+target+' by Tab')

    def activate(self, target, key='Enter'):
        self.reach(target)
        self.key(key)

    def names(self, name, selector):
        # Resolve names through the browser automation accessibility model,
        # including implicit labels, title fallbacks and text from children.
        controls = self.page.locator(selector)
        self.data['names'][name] = {}
        for role in ('button','slider','textbox','combobox','switch'):
            group = controls.and_(self.page.get_by_role(role))
            count = group.count()
            if not count:
                continue
            self.data['names'][name][role] = count
            empty = controls.and_(self.page.get_by_role(role,name=re.compile(r'^\s*$')))
            if empty.count():
                labels = empty.evaluate_all("els=>els.map(el=>el.id||el.getAttribute('data-icon')||el.tagName)")
                self.issue(name+'-unnamed-'+role,labels)

    def route(self, name, allowed, count):
        self.where = name
        self.names(name,allowed)
        trace = self.data['routes'][name] = []
        for index in range(count):
            self.key('Shift+Tab' if index in (0,count-1) else 'Tab', 0)
            state = self.page.evaluate(FOCUS, allowed+',body')
            trace.append([state['scope'],state['name'],state['covered']])
            if not state['matches']:
                self.issue(name+'-outside',state)
            if state['covered']:
                self.issue(name+'-obscured',state)

    def sheet(self, trigger, panel, first, name, count, key='Enter'):
        self.activate(trigger,key)
        p = self.page
        expect(p.locator(panel)).to_be_visible()
        self.observe(name+'-opened',first)
        allowed = panel+' *'
        if panel == '#standGuide':
            # Once the complete gesture and voice guide overflows, Chrome
            # includes the scrolling dialog itself in sequential navigation.
            # Verify that target can scroll, and keep rejecting background UI.
            overflow = p.locator(panel).evaluate('e=>e.scrollHeight>e.clientHeight')
            if overflow:
                self.key('Shift+Tab')
                if p.evaluate("()=>document.activeElement.matches('#standGuide[open]:modal')"):
                    self.key('PageDown')
                    p.wait_for_function("()=>document.getElementById('standGuide').scrollTop>0")
                    self.observe('guide-scroll','#standGuide[open]:modal')
                    self.key('Home')
                    p.wait_for_function("()=>document.getElementById('standGuide').scrollTop===0")
                    allowed += ',#standGuide[open]:modal'
                self.reach(first)
        self.route(name,allowed,count)
        self.reach(first)
        self.key('Escape')
        expect(p.locator(panel)).to_be_hidden()
        self.observe(name+'-returned',trigger)

    def chat(self, focused):
        trigger = '#watchChat' if focused else '#chatToggle'
        name = 'focus-chat' if focused else 'chat'
        self.activate(trigger,'Space')
        self.observe(name+'-input','#msg')
        self.reach('#msg')
        p = self.page
        p.keyboard.type('vkl')
        expect(p.locator('#msg')).to_have_value('vkl')
        for _ in range(3):
            self.key('Backspace',0)
        assert p.locator('body.watch-focus').count() == int(focused)
        assert not p.locator('body.dim-hall,dialog[open]').count()
        self.route(name,'#chatPanel *',9)
        self.reach('#msg')
        if focused:
            # Leave the text cursor idle through the toolbar's hide delay.
            p.wait_for_timeout(2920)
        self.key('Escape')
        expect(p.locator('#chatPanel')).to_be_hidden()
        state = self.observe(name+'-returned',trigger)
        if state['focus'] != focused:
            self.issue(name+'-escape-layer',state)

    def run(self, url):
        p = self.page
        p.goto(url,wait_until='domcontentloaded',timeout=30000)
        expect(p.locator('#screen video[data-film=stand][data-lobby=true]')).to_be_visible(timeout=20000)
        expect(p.locator('#enterStand')).to_be_enabled(timeout=14000)
        self.route('opening','#standOpening *',6)
        self.reach('#enterStand')
        enter_stand(p, keyboard=True)
        expect(p.locator('#tuneId')).to_have_value('')
        expect(p.locator('#landingOptions #heroToggle')).to_be_visible()
        expect(p.locator('#heroAudio')).to_be_hidden()
        expect(p.locator('#stage>canvas')).to_be_attached()
        expect(p.locator('body.stand-flat')).to_have_count(0)
        self.route('home','#home *',34)
        self.activate('button[data-hall=football]','Space')
        expect(p.locator('button[data-hall=football]')).to_have_attribute('aria-pressed','true')
        self.activate('#heroToggle','Space')
        assert p.locator('#screen video').evaluate('v=>v.paused')
        self.key('Enter')
        expect(p.locator('#heroToggle')).to_have_attribute('aria-label','暂停')
        expect(p.locator('#screen video')).to_have_js_property('paused',False)
        self.activate('#liveStart','Space')
        expect(p.locator('#startLive')).to_be_visible()
        self.observe('live-input','#publicRoomId')
        self.key('Escape')
        expect(p.locator('#startLive')).to_be_hidden()
        self.sheet('#quickGuide','#standGuide','#standGuide button','guide',6)
        self.sheet('#homeRoleBtn','#teamPanel','#teamPanel button','role',14)
        self.activate('#pickStart','Space')
        expect(p.locator('#seatMap[open]')).to_be_visible()
        self.route('seat-map','#seatMap *',22)
        self.key('Escape')
        expect(p.locator('#seatMap')).to_be_hidden()
        self.activate('#openSeatMap')
        self.activate('#seatMap [data-seat=B03]','Space')
        status = p.locator('#seatStatus')
        expect(status).to_have_text(re.compile('B03.*已入座'),timeout=20000)
        expect(p.locator('#screen video')).to_have_attribute('data-lobby','true')
        expect(p.locator('#standTransport')).to_be_hidden()
        self.activate('#sourceSwitch','Space')
        self.activate('#roomReplay')
        expect(p.locator('#screen video[data-film=stand]:not([data-lobby=true])')).to_be_visible()
        expect(p.locator('#standTransport')).to_be_visible()
        expect(status).to_have_text(re.compile('B03.*已入座'))
        self.capture('seated')
        self.names('room','.arena-header *,.arena-footer *,#walking *,#standTransport *')
        self.sheet('#openSeatMap','#seatMap','#closeSeatMap','seat-return',7)
        self.sheet('#sourceSwitch','#panel','#close','source',14,'Space')
        self.chat(False)
        self.activate('#roomMenu')
        expect(p.locator('#roomTools')).to_be_visible()
        self.key('Escape')
        self.observe('menu-returned','#roomMenu')
        self.activate('#roomMenu')
        if p.is_visible('#settings'):
            self.activate('#settings')
            expect(p.locator('#panel')).to_be_visible()
            self.observe('menu-source-opened','#panel *')
            self.key('Escape')
            self.observe('menu-source-returned','#roomMenu')
        else:
            self.key('Escape')
        self.activate('#dimStand')
        expect(p.locator('#dimStand')).to_have_attribute('aria-pressed','true')
        self.activate('#sourceSwitch')
        self.key('Escape')
        state=self.observe('dim-source-dismissed')
        if not state['dim'] or state['overlay']:
            self.issue('dim-source-escape-layer',state)
        if state['dim']:
            self.key('Escape')
        expect(p.locator('#dimStand')).to_have_attribute('aria-pressed','false')
        self.activate('#watchNow')
        expect(p.locator('#watchBar')).to_be_visible()
        self.observe('focus-entered','#watchBack')
        self.route('focus','#watchBar *,#watchReveal,#screen video',20)
        self.sheet('#watchSource','#panel','#close','focus-source',15)
        self.chat(True)
        self.reach('#watchBack')
        self.key('Escape')
        self.observe('focus-returned','#watchNow')
        expect(status).to_have_text(re.compile('B03.*已入座'))
        self.activate('#exitArena','Space')
        expect(p.locator('#home')).to_be_visible()
        expect(p.locator('#screen video')).to_have_attribute('data-lobby','true')
        self.observe('home-returned','#sitStart')
        self.route('returned-home','#home *',34)
        self.activate('#sitStart')
        expect(status).to_have_text(re.compile('.*已入座'),timeout=20000)
        expect(p.locator('#standTransport')).to_be_visible()
        self.activate('#exitArena')
        self.observe('auto-returned','#sitStart')
        self.data['complete'] = True


def main():
    report = {}
    with service() as url, driver() as browser:
        for edition, source in [('web',url),('file',SINGLE.as_uri())]:
            audit = Audit(browser,edition)
            report[edition] = audit.data
            try:
                audit.run(source)
            except Exception as exc:
                audit.data['failure'] = [audit.where,(str(exc).splitlines() or [type(exc).__name__])[0][:180]]
                audit.capture('interrupted')
            finally:
                audit.page.context.close()
                (TEMP/'keyboard.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
                print(edition,[x['label'] for x in audit.data['findings']],audit.data.get('failure'),flush=True)
    if any(not r.get('complete') or r['findings'] or r['errors'] or r['blocked'] for r in report.values()):
        raise SystemExit(1)


if __name__=='__main__':
    main()
