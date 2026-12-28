"""Reopen a previously customised audience profile in the same origin.

Use an isolated browser context and synthetic PCM only. No user data is read.
STAND_ROOT and STAND_SINGLE select the deployed server and local HTML.
"""
import argparse
import base64
from contextlib import nullcontext
from io import BytesIO
import json
import os
from pathlib import Path
import runpy
import wave

from playwright.sync_api import expect

lib = runpy.run_path(str(Path(__file__).with_name('stand-reactions.py')))
hit = lib['hit']
patterns = {
    'desktop': ('arena.reactions.order', ['throw', 'betel', 'raise', 'dance', 'upset', 'smoke']),
    'touch': ('stand.reactions.order', ['throw', 'betel', 'dance', 'clap']),
}


def old_clips():
    wav = lib['test_note']()['buffer']
    output = {}
    for name, length in lib['SLOTS'].items():
        encoded = BytesIO()
        with wave.open(BytesIO(wav)) as src, wave.open(encoded, 'wb') as dest:
            dest.setparams(src.getparams())
            src.setpos(7 * 24000 if name == '我 Chovy' else 0)
            dest.writeframes(src.readframes(length * 24000))
        output['arena.clip.'+name] = 'data:audio/wav;base64,'+base64.b64encode(encoded.getvalue()).decode()
    return output


def front(p):
    return p.locator('.actions [data-type]').evaluate_all(
        'items=>items.filter(b=>!b.closest("#reactionMenu") && b.offsetWidth>0).map(b=>b.dataset.type)')


def shortcuts(p):
    return p.locator('#voiceShortcuts button').evaluate_all('bs=>bs.map(b=>b.dataset.phrase)')


def restore(suite, profile, touch):
    order_key, order = patterns[profile]
    with suite.session('return-'+profile, touch=touch) as p:
        values = old_clips()
        values[order_key] = json.dumps(order)
        remembered=['我 Chovy','zdjd','Niceee！','黑子说话！','kskbl']
        values['arena.recentPhrases'] = json.dumps(remembered+['unknown','kskbl'],ensure_ascii=False)
        p.evaluate('entries=>Object.entries(entries).forEach(([k,v])=>localStorage.setItem(k,v))',values)
        assert p.evaluate('entries=>Object.entries(entries).every(([k,v])=>localStorage.getItem(k)===v)',values)
        def reopen():
            p.goto(suite.base,wait_until='domcontentloaded')
            suite.ready(p)
            p.evaluate(lib['OBSERVE'])
            suite.enter(p,'huya')
        reopen()
        assert shortcuts(p)==['我 Chovy','Niceee！','kskbl','zdjd'],shortcuts(p)
        assert p.evaluate('entries=>Object.entries(entries).every(([k,v])=>localStorage.getItem(k)===v)',
                          {k:v for k,v in values.items() if k.startswith('arena.clip.')})
        before = front(p)
        assert before==(['smoke','upset'] if touch else order[:4]),before
        hit(p,'#browsePhrases')
        hit(p,'#phraseFilters [data-filter=recent]')
        recent=p.locator('#phraseResults [data-phrase]').evaluate_all('bs=>bs.map(b=>b.dataset.phrase)')
        assert recent==remembered,recent
        p.keyboard.press('Escape')
        expect(p.locator('#phrasePicker')).to_be_hidden()
        if not touch:
            lib['first_person'](p,True)
            p.keyboard.press('o')
            expect(p.locator('#mute')).to_have_attribute('aria-pressed','true')
            suite.shot_action(p,'1','smoke',profile)
            suite.shot_action(p,'0','upset',profile)
            p.keyboard.press('o')
        suite.sound(p,[p],'z',profile,'我 Chovy',tap='#voiceShortcuts button:first-child' if touch else None)
        suite.sound(p,[p],'x',profile,'Niceee！',tap='#voiceShortcuts button:nth-child(2)' if touch else None)
        hit(p,'#extraReactions')
        hit(p,'#sortActions')
        expect(p.locator('#orderPanel')).to_be_visible()
        if touch:
            # Bring the two longest labels from the menu into the compact row.
            for name in ('吐槟榔','扔东西'):
                up=p.locator('#orderList button[aria-label^="上移'+name+'"]')
                for n in range(16):
                    if up.is_disabled(): break
                    up.tap()
        else:
            p.locator('#orderList button[aria-label^="下移"]').first.click()
        saved=p.evaluate("JSON.parse(localStorage.getItem('stand.reactions.order'))")
        assert len(saved)==len(set(saved))==16
        assert saved[:2]==(['throw','betel'] if touch else before[:2][::-1]),saved
        hit(p,'#orderDone')
        if p.locator('#reactionMenu').is_visible():p.keyboard.press('Escape')
        suite.leave(p)
        reopen()
        assert front(p)==saved[:len(before)]
        assert shortcuts(p)[:2]==['我 Chovy','Niceee！']
        measured=[]
        for w in ([390,320,360,390] if touch else [1366,944,960,1100,1366]):
            p.set_viewport_size({'width':w,'height':844 if touch else 850})
            p.wait_for_timeout(140)
            for action,word in [('throw','扔东西'),('betel','吐槟榔')]:
                control=p.locator('.actions [data-type='+action+']')
                expect(control).to_be_visible()
                expect(control).to_have_text(word)
                dimensions=control.evaluate("""b=>{
                  const r=b.getBoundingClientRect(),range=document.createRange()
                  range.selectNodeContents(b)
                  const t=range.getBoundingClientRect()
                  return [r.x>=0,r.right<=innerWidth,t.left>=r.left,t.right<=r.right,
                    b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))]
                }""")
                assert all(dimensions),(w,action,dimensions)
            measured.append(w)
            if w in (320,1366): suite.shot(p,profile+'-labels-'+str(w))
        hit(p,'#browsePhrases')
        hit(p,'#customClips')
        for name in ('我 Chovy','Niceee！'):
            p.select_option('#clipSlot',label=name)
            hit(p,'#removeClip')
            assert p.evaluate("n=>localStorage.getItem('arena.clip.'+n)",name) is None
        p.keyboard.press('Escape')
        expect(p.locator('#voicePanel')).to_be_hidden()
        history=p.evaluate("JSON.parse(localStorage.getItem('arena.recentPhrases'))")
        assert all(name not in history for name in lib['SLOTS']),history
        fallback=['kskbl','zdjd','黑子说话！','我是冠军他是什么']
        assert shortcuts(p)==fallback
        suite.audio_pack(p)
        suite.sound(p,[p],'z',profile+'-default',tap='#voiceShortcuts button:first-child' if touch else None)
        hit(p,'#extraReactions')
        hit(p,'#sortActions')
        hit(p,'#orderReset')
        hit(p,'#orderDone')
        if p.locator('#reactionMenu').is_visible():p.keyboard.press('Escape')
        assert front(p)[:2]==['smoke','upset']
        suite.leave(p)
        result=dict(before=before,reordered=saved[:len(before)],recent=recent,
                    custom=['我 Chovy','Niceee！'],fallback=fallback,widths=sorted(set(measured)))
        result['restored']=p.evaluate("JSON.parse(localStorage.getItem('stand.reactions.order')).slice(0,2)")
        assert result['restored']==['smoke','upset']
        # Removing a slot is final. A cached copy from the preceding load
        # must not put it back when this page is opened again.
        p.reload(wait_until='domcontentloaded')
        suite.ready(p)
        assert shortcuts(p)==fallback,shortcuts(p)
        assert p.evaluate("""()=>!sessionStorage.getItem('stand.reactionReload.v1')&&
            ![...document.querySelector('#clipSlot').options].some(o=>localStorage.getItem('arena.clip.'+o.value))""")
        result['removedAfterReload']=True
        return result


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--output',type=Path,required=True)
    out=cli.parse_args().output.resolve()
    os.environ['STAND_ARTIFACTS']=str(out)
    from preview import ROOT,SINGLE,driver,service
    records={}
    with driver() as browser:
        for name in ('web','single'):
            with service(ROOT) if name=='web' else nullcontext(SINGLE.as_uri()) as base:
                suite=lib['Reactions'](browser,base,out/name,{})
                suite.discover=False
                results=records[name]={}
                for profile in patterns:
                    results[profile]=restore(suite,profile,profile=='touch')
                    print('PASS',name,profile,flush=True)
                assert not suite.report['errors'] and not suite.report['blocked']
                results['heard']={k:events[0]['button'] for k,events in suite.report['playback'].items()}
                (out/'legacy-preferences.json').write_text(json.dumps(records,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')


if __name__=='__main__':
    main()
