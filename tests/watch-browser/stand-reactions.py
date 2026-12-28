"""Offline browser checks for audience gestures, reaction messages and short notes.
Run python3 -B tests/watch-browser/stand-reactions.py --output build/stand-reactions
with PLAYWRIGHT_CHANNEL=chrome. STAND_ROOT and STAND_SINGLE follow preview.py.
Only loopback and an in-memory official-player fixture are allowed.
"""
from argparse import ArgumentParser
from base64 import b64decode, b64encode
from contextlib import nullcontext
import io
import json
import os
from pathlib import Path
import runpy
import random
import struct
import wave
import time
import traceback

from playwright.sync_api import expect

desk=runpy.run_path(str(Path(__file__).with_name('live-desk.py')))
Desk, hit, EMBEDS, ROOMS=desk['Desk'],desk['hit'],desk['EMBEDS'],desk['ROOMS']

ACTIONS=('upset','smoke','cheer','oooh','clap','nooo','flare','betel','sit','stand')
VOICES={'z':('康神开播啦','kskbl.mp3'),'x':('真的假的','zdjd.mp3'),
        'c':('黑子说话！','robot-29.mp3'),'n':('我是冠军他是什么','winner.mp3')}
SLOTS={'我 Chovy':2,'Niceee！':3}
ORIGINALS=tuple(name+'.mp3' for name in (
    'challenger chaotianmen kangkang-lets-go kskbl mountains niko-champion no-cheat peers '
    'robot-12 robot-15 robot-26 robot-29 robot-34 robot-38 robot-47 robot-51 robot-6 robot-7 '
    'shanghai-major we-are-falcons winner zdjd').split())

# Observe actual media events. Keep the native player, play() return, queue,
# volume and gesture policy intact. Record only names, metrics and checksums.
OBSERVE="""() => {
  const known=new Map(Object.entries(window.arenaFiles||{})
    .filter(([k])=>k.endsWith('.mp3')).map(([k,v])=>[v,k.split('/').pop()]));
  const watched=new WeakSet(), native=HTMLMediaElement.prototype.play;
  const trace=window.reactionTest={heard:[],effects:[],bullets:[],keys:[]};
  const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
      b=>b.toString(16).padStart(2,'0')).join('');
  const bytesOf=url=>Uint8Array.from(atob(url.split(',')[1]),c=>c.charCodeAt(0)).buffer;
  trace.signature=async name=>digest(bytesOf(localStorage.getItem('arena.clip.'+name)));
  trace.inventory=async files=>{
    const ctx=new OfflineAudioContext(1,1,24000), output={};
    for(const file of files){
      const path='./assets/voices/'+file;
      const content=window.arenaFiles?bytesOf(window.arenaFiles[path]):
        await (await fetch(path,{mode:'same-origin',redirect:'error'})).arrayBuffer();
      const signature=await digest(content);
      const decoded=await ctx.decodeAudioData(content);
      output[file]={signature,duration:+decoded.duration.toFixed(3),
        nonSilent:decoded.getChannelData(0).some(x=>Math.abs(x)>.001)};
    }
    return output;
  };
  HTMLMediaElement.prototype.play=function(...args){
    if(this instanceof HTMLAudioElement && !this.id && !watched.has(this)){
      watched.add(this);
      let item;
      this.addEventListener('playing',()=>{
        const src=this.currentSrc||this.src, custom=src.startsWith('data:audio/wav;');
        const file=custom?'clip.wav':known.get(src)||(src.startsWith('http://127.0.0.1:')?
          new URL(src).pathname.split('/').pop():'unknown');
        item={file,duration:+this.duration.toFixed(3),progress:0,muted:this.muted,volume:this.volume};
        trace.heard.push(item);
        if(custom){const row=item;digest(bytesOf(src)).then(sum=>{row.signature=sum});}
      });
      this.addEventListener('timeupdate',()=>{
        if(item)item.progress=Math.max(item.progress,+this.currentTime.toFixed(3));
      });
      this.addEventListener('ended',()=>{if(item)item.ended=true;});
    }
    return Reflect.apply(native,this,args);
  };
  const observer=new MutationObserver(changes=>{
    for(const change of changes)for(const n of change.addedNodes){
      if(n.dataset?.reactionEffect)trace.effects.push(n.dataset.reactionEffect);
      if(n.classList?.contains('danmu'))trace.bullets.push(n.textContent);
    }
  });
  for(const id of ['effects','danmuLayer'])observer.observe(document.getElementById(id),{childList:true});
  document.addEventListener('click',e=>{
    const b=e.target.closest('button[data-type]');
    if(b)trace.keys.push(b.dataset.type);
  },true);
}"""

# Compare screenshots in the guest's visible strip of seats below the
# (static) fixture, above the toolbar. No dependency on an image library.
PIXELS="""async pair=>{
  const images=await Promise.all(pair.map(s=>createImageBitmap(new Blob(
    [Uint8Array.from(atob(s),c=>c.charCodeAt(0))],{type:'image/png'}))));
  const c=document.createElement('canvas');
  c.width=images[0].width;c.height=images[0].height;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  const [a,b]=images.map(img=>{
    ctx.drawImage(img,0,0);img.close();
    return ctx.getImageData(0,0,c.width,c.height).data;
  });
  let changed=0;
  for(let i=0;i<a.length;i+=4){
    if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>18)changed++;
  }
  return changed;
}"""

def seat_pixels(p):
    return b64encode(p.screenshot(clip={'x':760,'y':588,'width':555,'height':182})).decode('ascii')

def expect_effect(p,action):
    p.wait_for_function("a=>reactionTest.effects.includes(a)",arg=action,timeout=5000)

def first_person(p,enabled):
    view=p.locator('#viewToggle')
    target='false' if enabled else 'true'
    if view.get_attribute('aria-pressed')!=target:
        hit(p,'#viewToggle')
        expect(view).to_have_attribute('aria-pressed',target)

def test_note():
    """Dry non-musical noise impulses. No voice, melody or recording."""
    rng=random.Random(2026)
    buf=io.BytesIO()
    with wave.open(buf,'wb') as stream:
        stream.setparams((1,2,24000,0,'NONE','PCM'))
        samples=bytearray()
        for n in range(10*24000):
            age=(n+11700)%12000
            gain=max(0,1-age/2000)**2
            samples.extend(struct.pack('<h',int(10000*gain*rng.uniform(-1,1))))
        stream.writeframes(samples)
    return {'name':'看台自制掌声.wav','mimeType':'audio/wav','buffer':buf.getvalue()}

def check_excerpt(p,name,source):
    """Match the locally saved PCM to the intended section of our test input."""
    offset=7 if name=='我 Chovy' else 0
    length=SLOTS[name]
    data=p.evaluate("name=>localStorage.getItem('arena.clip.'+name)",name)
    assert data.startswith('data:audio/wav;base64,')
    with wave.open(io.BytesIO(b64decode(data.split(',',1)[1]))) as wav:
        assert (wav.getnchannels(),wav.getsampwidth(),wav.getframerate())==(1,2,24000)
        assert wav.getnframes()==length*24000
        saved=wav.readframes(wav.getnframes())
    with wave.open(io.BytesIO(source)) as wav:
        wav.setpos(offset*24000)
        original=wav.readframes(length*24000)
    # Skip the deliberate fades and allow one count of PCM re-quantisation.
    observed=struct.iter_unpack('<h',saved[240:-240])
    reference=struct.iter_unpack('<h',original[240:-240])
    assert max(abs(a-b) for (a,),(b,) in zip(observed,reference))<=1,name
    return {'start':offset,'end':offset+length,'samples':length*24000}

class Reactions(Desk):
    def import_note(self,p,name,stage):
        hit(p,'#browsePhrases')
        hit(p,'#customClips')
        expect(p.locator('#clipFile')).to_be_visible()
        p.select_option('#clipSlot',label=name)
        fixture=test_note()
        p.set_input_files('#clipFile',fixture)
        expect(p.locator('#submitNote')).to_be_visible()
        self.shot(p,stage+'-'+str(SLOTS[name])+'-preview')
        hit(p,'#submitNote')
        expect(p.locator('#voicePanel')).to_be_hidden()
        expect(p.locator('#voiceShortcuts button').filter(has_text=name)).to_have_count(1)
        self.report.setdefault('excerpts',{}).setdefault(stage,{})[name]=check_excerpt(p,name,fixture['buffer'])

    def join(self,host,guest):
        hit(host,'#friendsStart')
        hit(host,'#createLive')
        host.fill('#hostRoomId',ROOMS['huya'])
        hit(host,'#hostCreate')
        expect(host.locator('#standCode')).to_be_visible()
        code=host.locator('#standCode').inner_text()
        hit(host,'#readyWatch')
        hit(guest,'#friendsStart')
        guest.fill('#codeValue',code)
        hit(guest,'#codeEntry button')
        for p in (host,guest):
            expect(p.locator('#screen iframe')).to_have_attribute('src',EMBEDS['huya'])
            expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=14000)
        seats=[p.locator('#seatStatus').inner_text() for p in (host,guest)]
        assert seats[0]!=seats[1]
        self.report['seats']=seats

    def nav(self,p,label):
        self.shot(p,label+'-bar')
        p.keyboard.press('h')
        expect(p.locator('#reactionMenu')).to_be_visible()
        self.shot(p,label+'-more')
        info=p.evaluate("""()=>{
          const info=btn=>({visible:!!btn.getClientRects().length,hidden:btn.hidden,key:btn.getAttribute("aria-keyshortcuts"),
           label:btn.getAttribute('aria-label')||btn.innerText,section:btn.parentNode.id||btn.parentNode.className})
          return {actions:Object.fromEntries([...document.querySelectorAll('[data-type]')].map(b=>[b.dataset.type,info(b)])),
            shortcuts:[...document.querySelectorAll('#voiceShortcuts button')].map(info)}
        }""")
        self.report.setdefault('menu',{})[label]=info
        print(label,'hidden actions',[k for k,v in info['actions'].items() if v['hidden']],
              'shortcuts',[s['label'] for s in info['shortcuts'] if s['visible']],flush=True)
        p.keyboard.press('Escape')
        expect(p.locator('#reactionMenu')).to_be_hidden()
        if not self.discover:
            assert all(s['visible'] and not s['hidden'] for s in info['actions'].values()),info
            for n,action in enumerate(ACTIONS):
                assert info['actions'][action]['key']==str(n),(action,info)
            assert len(info['shortcuts'])==len(VOICES)
            for item,(key,(label,_)) in zip(info['shortcuts'],VOICES.items()):
                assert item['visible'] and label in item['label'] and item['key']==key.upper(),item
        return info

    def inspect(self,p):
        self.enter(p,'huya')
        expect(p.locator('#screen iframe')).to_have_attribute('src',EMBEDS['huya'])
        self.nav(p,'live')
        hit(p,'#browsePhrases')
        self.shot(p,'live-phrases')
        p.keyboard.press('Escape')
        self.leave(p)
        hit(p,'#sitStart')
        expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=15000)
        self.nav(p,'replay')
        self.leave(p)

    def audio_pack(self,p):
        pack=p.evaluate('files=>reactionTest.inventory(files)',ORIGINALS)
        self.report['audioPack']=pack
        assert set(pack)==set(ORIGINALS)
        assert all(meta['duration']>0 and meta['nonSilent'] for meta in pack.values())
        assert len({meta['signature'] for meta in pack.values()})==len(pack)
        print('Decoded',len(pack),'local clips',flush=True)

    def picker(self,p):
        p.keyboard.press('g')
        expect(p.locator('#phrasePicker')).to_be_visible()
        groups={}
        for kind in ('voice','robot','text'):
            hit(p,'#phraseFilters [data-filter='+kind+']')
            buttons=p.locator('#phraseResults [data-phrase]')
            groups[kind]=buttons.count()
            if kind=='voice':
                expect(buttons.filter(has_text='康神开播啦')).to_have_count(1)
                expect(buttons.filter(has_text='真的假的')).to_have_count(1)
                self.shot(p,'live-phrases')
            elif kind=='robot':
                expect(buttons.filter(has_text='黑子说话！')).to_have_count(1)
        robots=sum(name.startswith('robot-') for name in ORIGINALS)
        assert groups['robot']==robots and groups['voice']==len(ORIGINALS)-robots and groups['text']>0,groups
        self.report['groups']=groups
        # Typing in the picker cannot fire global letter or number shortcuts.
        sent=p.evaluate('reactionTest.keys.length')
        p.locator('#phraseQuery').press_sequentially('zxcn0189')
        assert p.evaluate('reactionTest.keys.length')==sent
        p.fill('#phraseQuery','天胡开局')
        p.locator('#phraseQuery').press('Enter')
        expect(p.locator('#phrasePicker')).to_be_hidden()
        expect(p.locator('#messages li').last).to_contain_text('天胡开局')
        assert p.evaluate("reactionTest.bullets.includes('天胡开局') && !reactionTest.heard.length")

    def sound(self,sender,peers,key,stage,clip=None,tap=None):
        # Each page must receive the right message, resolve its own local clip
        # and reach a positive playback time. A play() attempt alone is not a pass.
        if clip:
            label,file=clip,'clip.wav'
            signature=sender.evaluate('name=>reactionTest.signature(name)',clip)
        else:
            label,file=VOICES[key]
        before=[p.evaluate('''()=>({sound:reactionTest.heard.length,bullet:reactionTest.bullets.length,
            buttons:document.querySelectorAll('#messages button.note-play').length})''') for p in peers]
        if tap:
            sender.locator(tap).tap()
        else:
            sender.keyboard.press(key)
        for p,counts in zip(peers,before):
            button=p.locator('#messages button.note-play')
            expect(button).to_have_count(counts['buttons']+1)
            pos=counts['sound']
            p.wait_for_function('i=>reactionTest.heard[i]?.progress>.035',arg=pos,timeout=15000)
            row=p.evaluate('i=>reactionTest.heard[i]',pos)
            row['button']=button.last.inner_text()
            row['bullet']=p.evaluate('i=>reactionTest.bullets[i]',counts['bullet'])
            row['sentLocally']=p is sender
            self.report.setdefault('playback',{}).setdefault(stage+'-'+key,[]).append(row)
            assert row['file']==file and row['volume']>0 and not row['muted'],row
            assert row['button']==row['bullet'] and row['button'] in (label,file.removesuffix('.mp3')),row
            if clip:
                assert row['signature']==signature and abs(row['duration']-SLOTS[clip])<.02,row
            else:
                expected=self.report['audioPack'][file]['duration']
                assert abs(row['duration']-expected)<.15,(expected,row)
        if (stage=='friends' and key=='z') or clip:
            other=next((p for p in peers if p is not sender),sender)
            hit(other,'#chatToggle')
            self.shot(other,stage+'-'+key+'-heard')
            hit(other,'#chatClose')
        if clip:
            # Let each imported note finish. The shared room intentionally
            # rate-limits consecutive note uploads to one per 1.2 seconds.
            for index,(p,counts) in enumerate(zip(peers,before)):
                p.wait_for_function('i=>reactionTest.heard[i].ended',arg=counts['sound'],timeout=6000)
                self.report['playback'][stage+'-'+key][index]['ended']=True
        print(stage,key,file,[r['button'] for r in self.report['playback'][stage+'-'+key]],flush=True)

    def imports(self,p,peers,stage):
        for key,name in zip('zx',SLOTS):
            self.import_note(p,name,stage)
            self.sound(p,peers,key,stage,name)
        for other in peers:
            if other is not p:
                expect(other.locator('#voiceShortcuts button').first).to_contain_text(VOICES['z'][0])

    def shot_action(self,p,key,action,label):
        p.wait_for_timeout(420)
        p.evaluate('reactionTest.effects.length=0')
        count=p.evaluate('reactionTest.keys.length')
        p.keyboard.press(key)
        assert p.evaluate('i=>reactionTest.keys[i]',count)==action,(label,action)
        if action=='upset':
            expect(p.locator('#handView[data-gesture="以下犯上"]')).to_be_visible()
            self.shot(p,label+'-gesture')
        elif action=='smoke':
            expect(p.locator('#smokeView')).to_be_visible()
            expect(p.locator('#smokeAction')).to_have_attribute('aria-busy','true')
            p.wait_for_timeout(560)
            self.shot(p,label+'-smoke')
            p.keyboard.press(key)
            expect(p.locator('#smokeView')).to_be_hidden(timeout=5000)
            expect(p.locator('#smokeAction')).not_to_have_attribute('aria-busy','true')
        if action not in ('upset','sit','stand'):
            expect_effect(p,action)
        self.report.setdefault('triggered',{}).setdefault(label,[]).append(action)

    def motions(self,host,guest):
        # Two independent profiles. Static player, no score overlay or camera
        # changes. Only the host acts, only the guest's seat strip is compared.
        guest.wait_for_timeout(750)
        capture=lambda:seat_pixels(guest)
        old=capture()
        guest.wait_for_timeout(370)
        still=capture()
        motion={'idle':guest.evaluate(PIXELS,[old,still])}
        self.report['remoteChangedPixels']=motion
        self.shot(guest,'guest-before')
        for action,key in [('stand','9'),('sit','8'),('dance','h'),('smoke','1')]:
            guest.evaluate('reactionTest.effects.length=0')
            host.keyboard.press(key)
            if key=='h':
                hit(host,'#reactionMenu [data-type=dance]')
                if host.locator('#reactionMenu').is_visible():
                    host.keyboard.press('Escape')
            if action in ('dance','smoke'):
                expect_effect(guest,action)
                expect_effect(host,action)
            # The smoke plume starts at 1.32 s. The arm can be hidden behind
            # the head from this seat before the breath actually appears.
            guest.wait_for_timeout(1800 if action=='smoke' else 440)
            after=capture()
            motion[action]=guest.evaluate(PIXELS,[still,after])
            self.shot(guest,'guest-'+action)
            still=after
            if action=='dance':
                guest.wait_for_timeout(2400)
                still=capture()
        print('Guest seat differences',motion,flush=True)
        for key in ('stand','sit','dance'):
            assert motion[key]>1000+motion['idle'],motion
        assert motion['smoke']>100+motion['idle'],motion

    def phone(self,p):
        """Tap a direct action and a popover action with no keyboard."""
        p.evaluate(OBSERVE)
        self.enter(p,'huya')
        self.shot(p,'phone-bar')
        p.locator('#smokeAction').tap()
        expect_effect(p,'smoke')
        p.wait_for_timeout(450)
        p.locator('#extraReactions').tap()
        self.shot(p,'phone-more')
        p.locator('#reactionMenu [data-type=dance]').tap()
        expect_effect(p,'dance')
        if p.locator('#reactionMenu').is_visible():
            p.locator('#extraReactions').tap()
        self.sound(p,[p],'z','phone',tap='#voiceShortcuts button:first-child')
        p.locator('#browsePhrases').tap()
        p.locator('#phraseFilters [data-filter=robot]').tap()
        self.shot(p,'phone-robot')
        self.sound(p,[p],'c','phone',tap='#phraseResults [data-phrase="黑子说话！"]')
        assert p.evaluate("reactionTest.keys.join(',')")== 'smoke,dance'
        self.leave(p)

    def solo_views(self,p):
        p.evaluate(OBSERVE)
        if self.solo:
            self.audio_pack(p)
        self.enter(p,'huya')
        expect(p.locator('#screen iframe')).to_have_attribute('src',EMBEDS['huya'])
        self.nav(p,'live')
        self.picker(p)
        first_person(p,True)
        # Exercise gesture animation without enlisting the OS speech engine.
        p.keyboard.press('o')
        expect(p.locator('#mute')).to_have_attribute('aria-pressed','true')
        for number,action in enumerate(ACTIONS[:8]):
            self.shot_action(p,str(number),action,'live')
        p.keyboard.press('o')
        first_person(p,False)
        for number in (9,8):
            self.shot_action(p,str(number),ACTIONS[number],'live')
        p.wait_for_timeout(420)
        p.keyboard.press('h')
        hit(p,'#reactionMenu [data-type=gas]')
        expect_effect(p,'gas')
        if p.locator('#reactionMenu').is_visible():
            p.keyboard.press('Escape')
        for key in VOICES:
            self.sound(p,[p],key,'live')
        self.leave(p)
        p.fill('#tuneId','')
        hit(p,'#pickStart')
        hit(p,'#seatMap[open] [data-seat=D05]')
        expect(p.locator('#seatStatus')).to_have_text('D05 · 已入座',timeout=14000)
        p.wait_for_function("""()=>{const v=document.querySelector('#screen video');
            return v?.dataset.lobby==='true'&&v.currentTime>.05}""")
        self.nav(p,'standby')
        first_person(p,True)
        self.shot_action(p,'1','smoke','standby')
        self.sound(p,[p],'z','standby')
        self.leave(p)
        hit(p,'#sitStart')
        expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=15000)
        p.wait_for_function("""()=>{const v=document.querySelector('#screen video');
            return v?.dataset.film==='stand'&&v.dataset.lobby!=='true'&&v.currentTime>.05}""")
        self.nav(p,'replay')
        first_person(p,True)
        self.shot_action(p,'1','smoke','replay')
        self.sound(p,[p],'x','replay')
        self.imports(p,[p],'solo-import')
        self.leave(p)

    def run(self,inspect):
        self.discover=inspect
        if not self.solo and not inspect:
            with self.session('host') as host,self.session('guest') as guest:
                self.join(host,guest)
                peers=[host,guest]
                for p in peers:
                    p.evaluate(OBSERVE)
                self.audio_pack(host)
                self.motions(host,guest)
                for i,key in enumerate(VOICES):
                    self.sound(peers[i%2],peers,key,'friends')
                self.imports(host,peers,'friends-import')
                self.leave(guest)
                self.leave(host)
        with self.session('reactions') as p:
            if inspect:
                self.inspect(p)
                return
            self.solo_views(p)
        with self.session('phone',touch=True) as p:
            self.phone(p)
        assert all(not d['requests'] for d in self.report['devices'].values())


def main():
    cli=ArgumentParser(description=__doc__)
    cli.add_argument('--output',type=Path)
    cli.add_argument('--variant',choices=['web','single','both'],default='both')
    cli.add_argument('--inspect',action='store_true',help='Only collect controls and screenshots')
    args=cli.parse_args()
    if args.output:
        os.environ['STAND_ARTIFACTS']=str(args.output.resolve())
    from preview import ROOT,SINGLE,TEMP,driver,service
    out=TEMP if args.output else TEMP/'stand-reactions'
    out.mkdir(exist_ok=True,parents=True)
    results={}
    with driver() as browser:
        for name in ['web','single'] if args.variant=='both' else [args.variant]:
            with service(ROOT) if name=='web' else nullcontext(SINGLE.as_uri()) as base:
                suite=Reactions(browser,base,out/name,{})
                clock=time.monotonic()
                try:
                    suite.run(args.inspect)
                    suite.report['ok']=True
                except Exception:
                    suite.report.update(ok=False,failure=traceback.format_exc())
                    traceback.print_exc()
                suite.report['seconds']=round(time.monotonic()-clock,3)
                results[name]=suite.report
                (out/name/'report.json').write_text(json.dumps(suite.report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    if len(results)==2 and all(r['ok'] for r in results.values()) and not args.inspect:
        assert results['web']['audioPack']==results['single']['audioPack'],'Different builds of the original clips'
    summary=out/'stand-reactions.json'
    summary.write_text(json.dumps(results,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    if not all(r['ok'] for r in results.values()):
        raise SystemExit(1)
    print('PASS',*results,summary)


if __name__=='__main__':
    main()
