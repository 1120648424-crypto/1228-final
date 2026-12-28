"""Verify the local classics catalogue and focused viewing in isolated Chrome.

STAND_ROOT=/unpacked/app STAND_SINGLE=/unpacked/stand.html STAND_ARTIFACTS=/tmp/stand \
    python3 -B tests/watch-browser/stand-classics.py
Also accepts --output DIR, --variant web|single, --case public|host|focus and
--size desktop|mobile. No account, remote player, microphone or audio device.
"""
from argparse import ArgumentParser
from contextlib import nullcontext
import json
import os
from pathlib import Path
import re
import runpy
import time
import traceback

from playwright.sync_api import expect

# Reuse the live-desk request gate and native audio observations from the
# audience test. No response comes from a third-party server.
suite=runpy.run_path(str(Path(__file__).with_name('stand-reactions.py')))
Reactions,hit,OBSERVE,VOICES=(suite[k] for k in ('Reactions','hit','OBSERVE','VOICES'))

# Pinned independently of the generated HTML and runtime module. No covers or
# other remote metadata are needed to check the original four programme lists.
CLASSICS={
    'NBA': 'BV11rM762E7V BV1SEVM6uEJC BV1K5Ev6xE99 BV1oVfKYeEbd BV18ZieBMEn6 BV1urKwzREbo'.split(),
    '世界杯': 'BV1TG4y1f7Z3 BV1YzNXzNE4P BV1VGjJ69EAh BV1io4y1Z7Av BV1t64y1q7bM BV1N54y1X7Tm'.split(),
    '电竞': 'BV18F411Y7it BV1VYz1YxEHs BV19b411w7jU'.split(),
    '综合': 'BV1fsdtYREdM BV1eF411m7wW BV1pt41157Hj'.split(),
}

def player(bvid):
    assert any(bvid in group for group in CLASSICS.values())
    return 'https://player.bilibili.com/player.html?bvid='+bvid+'&autoplay=1'

def focus_visible(p):
    expect(p.locator('body.watch-focus')).to_have_count(1)
    assert p.evaluate("previousScreen===document.querySelector('#screen iframe,#screen video')")

def first_number(p,selector):
    return int(re.search(r'[0-9]+',p.locator(selector).text_content())[0])


class Classics(Reactions):
    def __init__(self,browser,base,folder):
        super().__init__(browser,base,folder,{})
        self.embeds.update(player(item) for group in CLASSICS.values() for item in group)
        self.report.update(catalogues={},scope={},drinks={},cases={})

    def scope(self,p,key,visible):
        hint=p.locator('#switchScope')
        expect(hint).to_have_count(1)
        if visible:
            expect(hint).to_be_visible()
            expect(hint).to_contain_text('只切换你眼前的画面')
        else:
            expect(hint).to_be_hidden()
        self.report['scope'][key]=hint.is_visible()

    def open_catalogue(self,p):
        expect(p.locator('#startLive')).to_be_visible()
        expect(p.locator('#classicPicker summary')).to_contain_text('经典回看')
        hit(p,'#classicPicker summary')
        expect(p.locator('#classicList')).to_be_visible()
        expect(p.locator('#classicTypes button')).to_have_text(list(CLASSICS))

    def category(self,p,kind):
        hit(p,'#classicTypes button:text-is("'+kind+'")')
        expect(p.locator('#classicTypes [aria-pressed=true]')).to_have_text(kind)
        rows=p.locator('#classicList [data-classic]').evaluate_all("""buttons=>buttons.map(b=>({
           id:b.dataset.classic,title:b.querySelector('strong').innerText,
           detail:b.querySelector('small').innerText,credit:b.title,
           fits:b.scrollWidth<=b.clientWidth+1 && b.offsetWidth>0
        }))""")
        assert [r['id'] for r in rows]==CLASSICS[kind],rows
        assert all(r['title'] and r['detail'] and r['id'] in r['credit'] and r['fits'] for r in rows),rows
        expect(p.locator('#classicList button').first).to_be_in_viewport(ratio=.97)
        assert p.evaluate('''()=>{
            const dialog=document.querySelector('#startLive');
            return dialog.scrollWidth<=dialog.clientWidth+1 && dialog.getBoundingClientRect().width<=innerWidth+1;
        }'''),'Selection dialog overflows horizontally'
        return rows

    def check_player(self,p,bvid,seat=None):
        expect(p.locator('#startLive')).to_be_hidden()
        expect(p.locator('#screen iframe')).to_have_attribute('src',player(bvid),timeout=12000)
        expect(p.frame_locator('#screen iframe').locator('#signal')).to_be_visible()
        expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=14000)
        if seat:
            expect(p.locator('#seatStatus')).to_have_text(seat)
        return p.locator('#seatStatus').inner_text()

    def switch(self,p,key,public):
        if p.locator('#sourceSwitch').is_visible():
            hit(p,'#sourceSwitch')
        else:
            hit(p,'#roomMenu')
            hit(p,'#settings')
        hit(p,'#roomLive')
        expect(p.locator('#startLive')).to_be_visible()
        first=key not in self.report['scope']
        self.scope(p,key,public and not self.solo)
        if first:
            self.shot(p,key+'-scope')
        self.open_catalogue(p)

    def public(self,p,label):
        start=len(self.report['fixtures'])
        hit(p,'#liveStart')
        self.scope(p,label+'-start',False)
        self.open_catalogue(p)
        expect(p.locator('#classicList button').first).to_be_in_viewport(ratio=.97)
        self.shot(p,label+'-opened')
        self.report.setdefault('firstView',{})[label]=p.evaluate("""()=>{
            const d=document.querySelector('#startLive').getBoundingClientRect();
            const b=document.querySelector('#classicList button').getBoundingClientRect();
            return {dialogBottom:d.bottom,firstTop:b.top,firstBottom:b.bottom,
                    visible:Math.max(0,Math.min(b.bottom,d.bottom)-Math.max(d.top,b.top))};
        }""")
        seen=self.report['catalogues'][label]={}
        for kind in CLASSICS:
            seen[kind]=self.category(p,kind)
        self.shot(p,label+'-catalogue')
        expect(p.locator('#screen iframe')).to_have_count(0)
        assert len(self.report['fixtures'])==start,'Browsing loaded a remote resource'
        first=CLASSICS['综合'][-1]
        hit(p,'#classicList [data-classic='+first+']')
        seat=self.check_player(p,first)
        self.shot(p,label+'-selected')
        expected=[player(first)]
        for kind,ids in CLASSICS.items():
            for bvid in ids:
                if bvid==first:
                    continue
                self.switch(p,label+'-'+kind,True)
                self.category(p,kind)
                assert [e['url'] for e in self.report['fixtures'][start:]]==expected
                hit(p,'#classicList [data-classic='+bvid+']')
                self.check_player(p,bvid,seat)
                expected.append(player(bvid))
        assert [e['url'] for e in self.report['fixtures'][start:]]==expected
        self.report.setdefault('opened',{})[label]=len(expected)
        self.leave(p)

    def prefill(self,p,kind,bvid):
        self.category(p,kind)
        hit(p,'#classicList [data-classic='+bvid+']')
        expect(p.locator('#hostPlatform')).to_have_value('bvideo')
        expect(p.locator('#hostRoomId')).to_have_value(bvid)
        expect(p.locator('#startLive')).to_be_visible()
        expect(p.locator('#classicPicker[open]')).to_have_count(0)

    def host(self,p,label):
        start=len(self.report['fixtures'])
        hit(p,'#friendsStart')
        hit(p,'#createLive')
        self.scope(p,label+'-start',False)
        checked=[]
        for kind,items in CLASSICS.items():
            for bvid in items:
                self.open_catalogue(p)
                self.prefill(p,kind,bvid)
                checked.append(bvid)
                expect(p.locator('#standCode')).to_be_hidden()
                expect(p.locator('#screen iframe')).to_have_count(0)
        self.shot(p,label+'-prefill')
        self.report.setdefault('prefilled',{})[label]=checked
        assert len(self.report['fixtures'])==start,'Selecting as a host must only prefill'
        hit(p,'#hostCreate')
        expect(p.locator('#standCode')).to_be_visible()
        code=p.locator('#standCode').inner_text()
        hit(p,'#readyWatch')
        seat=self.check_player(p,checked[-1])
        with self.session(label+'-guest') as guest:
            hit(guest,'#friendsStart')
            guest.fill('#codeValue',code)
            hit(guest,'#codeEntry button')
            other=self.check_player(guest,checked[-1])
            assert seat!=other
            self.switch(p,label+'-host',False)
            new=CLASSICS['电竞'][-1]
            self.prefill(p,'电竞',new)
            for page in (p,guest):
                expect(page.locator('#screen iframe')).to_have_attribute('src',player(checked[-1]))
            assert len(self.report['fixtures'])==start+2
            hit(p,'#hostCreate')
            for page,place in ((p,seat),(guest,other)):
                self.check_player(page,new,place)
                assert page.evaluate('ARENA_ENTRY.room')==code
            self.shot(guest,label+'-guest')
            self.leave(guest)
        self.leave(p)

    def drink(self,p,label,selector):
        # The 2.15 second per-cup cooldown intentionally spans room changes.
        # Keep separate interactions far enough apart even on a fast machine.
        if label.endswith('-replay'):
            p.wait_for_timeout(2250)
            self.wake(p)
        before=first_number(p,'#drinkBalance')
        cups=first_number(p,'#drinkProgress')
        hit(p,selector)
        expect(p.locator('#sipFeedback')).to_contain_text(f'已喝 {cups+1}/10')
        expect(p.locator('#sipFeedback')).to_be_visible()
        expect(p.locator('#handView[data-gesture="喝酒"]')).to_be_visible()
        after=first_number(p,'#drinkBalance')
        current=first_number(p,'#drinkProgress')
        assert after==before-1 and current==cups+1,(selector,before,cups,after,current)
        self.report['drinks'][label]={'control':selector,'before':before,'after':after,'cups':current}
        p.wait_for_timeout(460)
        self.shot(p,label+'-drink')

    def focused(self,p,label):
        phone=p.evaluate('navigator.maxTouchPoints>0')
        seat=p.locator('#seatStatus').inner_text()
        p.evaluate("window.previousScreen=document.querySelector('#screen iframe,#screen video')")
        hit(p,'#watchNow')
        expect(p.locator('#watchBack')).to_be_visible()
        focus_visible(p)
        if not phone:
            self.drink(p,label,'#watchDrink')
            for key in VOICES:
                self.sound(p,[p],key,label)
                focus_visible(p)
            p.keyboard.press('g')
            expect(p.locator('#phrasePicker')).to_be_visible()
            self.shot(p,label+'-g')
            p.keyboard.press('Escape')
            expect(p.locator('#phrasePicker')).to_be_hidden()
            focus_visible(p)
        self.wake(p)
        hit(p,'#watchChat')
        expect(p.locator('#chatPhrases')).to_have_text('热梗与快捷语音')
        if phone:
            self.drink(p,label,'#chatDrink')
        hit(p,'#chatPhrases')
        expect(p.locator('#phrasePicker')).to_be_visible()
        hit(p,'#phraseFilters [data-filter=robot]')
        self.shot(p,label+'-phrases')
        self.select_voice(p,label)
        expect(p.locator('#phrasePicker')).to_be_hidden()
        expect(p.locator('#chatPanel')).to_be_visible()
        hit(p,'#chatClose')
        focus_visible(p)
        self.wake(p)
        hit(p,'#watchBack')
        expect(p.locator('body.watch-focus')).to_have_count(0)
        expect(p.locator('#seatStatus')).to_have_text(seat)
        self.leave(p)

    def select_voice(self,p,label):
        pos=p.evaluate('reactionTest.heard.length')
        hit(p,'#phraseResults [data-phrase="黑子说话！"]')
        p.wait_for_function('i=>reactionTest.heard[i]?.progress>.035',arg=pos,timeout=15000)
        row=p.evaluate('i=>reactionTest.heard[i]',pos)
        assert row['file']==VOICES['c'][1] and not row['muted'] and row['volume']>0,row
        expect(p.locator('#messages button.note-play').last).to_have_text(VOICES['c'][0])
        self.report.setdefault('playback',{})[label+'-picker-c']=[row]

    def focus(self,p,label):
        p.evaluate(OBSERVE)
        if 'audioPack' not in self.report:
            self.audio_pack(p)
        self.enter(p,'huya')
        expect(p.frame_locator('#screen iframe').locator('#signal')).to_be_visible()
        self.focused(p,label+'-live')
        hit(p,'#sitStart')
        expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=14000)
        p.wait_for_function("""()=>{
            const v=document.querySelector('#screen video[data-film=stand]');
            return v&&v.dataset.lobby!=='true'&&v.currentTime>.08&&!v.paused
        }""")
        self.focused(p,label+'-replay')

    def run(self,size,case):
        cases=('public','focus','host') if case=='all' else (case,)
        for name in cases:
            if self.solo and name=='host':
                continue
            for device in ('desktop','mobile') if size=='both' else (size,):
                label=device+'-'+name
                began=time.monotonic()
                try:
                    with self.session(label,touch=device=='mobile') as p:
                        if device=='mobile':
                            p.set_viewport_size({'width':320,'height':568})
                            assert p.evaluate('innerWidth===320&&navigator.maxTouchPoints>0')
                        getattr(self,name)(p,label)
                    row={'ok':True}
                except Exception:
                    row={'ok':False,'failure':traceback.format_exc()}
                    traceback.print_exc()
                row['seconds']=round(time.monotonic()-began,3)
                self.report['cases'][label]=row
                print(self.folder.name,label,'PASS' if row['ok'] else 'FAIL',row['seconds'],flush=True)
                self.save()
        self.report['ok']=bool(self.report['cases']) and all(r['ok'] for r in self.report['cases'].values())
        assert all(not d['requests'] for d in self.report['devices'].values())
        self.save()

    def save(self):
        (self.folder/'report.json').write_text(json.dumps(self.report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')


def main():
    cli=ArgumentParser(description=__doc__)
    cli.add_argument('--output',type=Path)
    cli.add_argument('--variant',choices=('web','single','both'),default='both')
    cli.add_argument('--case',choices=('all','public','host','focus'),default='all')
    cli.add_argument('--size',choices=('desktop','mobile','both'),default='both')
    args=cli.parse_args()
    if args.case=='host' and args.variant=='single':
        cli.error('Host rooms are only available on the shared server')
    if args.output:
        os.environ['STAND_ARTIFACTS']=str(args.output.resolve())
    from preview import ROOT,SINGLE,TEMP,driver,service
    out=TEMP if os.environ.get('STAND_ARTIFACTS') else TEMP/'stand-classics'
    out.mkdir(parents=True,exist_ok=True)
    results={}
    variants=('web','single') if args.variant=='both' else (args.variant,)
    with driver() as browser:
        for name in variants:
            if name=='single' and args.case=='host':
                continue
            with service(ROOT) if name=='web' else nullcontext(SINGLE.as_uri()) as base:
                app=Classics(browser,base,out/name)
                app.run(args.size,args.case)
                results[name]=app.report
    report=out/'stand-classics.json'
    report.write_text(json.dumps(results,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(report,flush=True)
    if not all(r['ok'] for r in results.values()):
        raise SystemExit(1)


if __name__=='__main__':
    main()
