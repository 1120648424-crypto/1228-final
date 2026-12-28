#!/usr/bin/env python3
"""Check private SRT/VTT tracks in isolated Chrome against the local sample film.

python3 -B tools/build-offline.py --output /tmp/stand.html
python3 -B tests/watch-browser/captions.py --offline /tmp/stand.html --output /tmp/stand-captions

Uses the same blocked-device / network policy and temporary loopback-only Node
server as stand-flat-browser.py. No user media, subtitle files or profiles.
"""
import argparse
from contextlib import ExitStack
import json
from pathlib import Path
import runpy
import traceback

from playwright.sync_api import sync_playwright

flat_check = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'stand-flat-browser.py'))
shared = flat_check['shared']
SAMPLE, PLAY = flat_check['SAMPLE'], flat_check['PLAY']
SRT = '''1
00:00:01,000 --> 00:00:02,400
CAPTION_ONLY_397

2
00:00:04,750 --> 00:00:20,500
看台亮起，朋友已入座。
小队 A & B 一起加油！'''
VTT = '''WEBVTT

NOTE Local test

小队
00:04.000 --> 00:21.000
新字幕能跟上进度。'''
FILENAME = 'private-caption-397'
LEAKS = (FILENAME.encode(), b'CAPTION_ONLY_397')
STATUS = """() => {
  const v=document.querySelector('#screen video');
  const t=v.textTracks[0], active=t?.activeCues;
  return {tracks:v.textTracks.length,cues:t?.cues?.length,mode:t?.mode,active:active?.length,
    start:active?.[0]?.startTime, text:active?.[0]?.getCueAsHTML().textContent,
    time:v.currentTime,paused:v.paused,speed:v.playbackRate};
}"""


class Captions(flat_check['Probe']):
    def route(self, route):
        req = route.request
        if req.url.startswith('http'):
            payload = req.url.encode() + (req.post_data_buffer or b'')
            if any(mark in payload for mark in LEAKS):
                self.notes['invalid'].append('Subtitle sent to a server')
                return route.abort()
        return super().route(route)

    def state(self):
        return self.page.evaluate(STATUS)

    def wait(self, **values):
        self.page.wait_for_function("want=>{const s=(" + STATUS + ")();"
            "return Object.entries(want).every(([k,v])=>s[k]===v)}", arg=values)

    def sit(self, flat):
        self.page.wait_for_selector('#home',state='hidden')
        if flat:
            self.focus_back()
        else:
            self.notes['seats']['auto'] = self.seat()[0]

    def seek(self, position=5):
        self.page.locator('#seekFilm').evaluate("""(el,time)=>{
          if(el.disabled)throw Error('No host scrubbing');
          el.value=time; el.dispatchEvent(new Event('input'));
        }""",position)
        self.at(position)

    def at(self, position):
        self.page.wait_for_function("""t=>{
          const v=document.querySelector('#screen video');
          return v.paused && !v.seeking && Math.abs(v.currentTime-t)<.1
        }""",arg=position)

    def open_cc(self, focused=False):
        p = self.page
        if focused and p.locator('#watchBar[data-away]').count():
            self.click('#watchReveal')
        self.click('#watchCaptions' if focused else '#captionOpen')
        p.wait_for_selector('#standCaptions:visible')
        assert p.locator('#personalSources + #standCaptions + #sources').count()
        assert p.locator('#standCaptions').evaluate("el=>el.scrollWidth <= el.clientWidth+1")

    def load(self, text=SRT, ext='srt', skip=False):
        p = self.page
        with p.expect_file_chooser() as picked:
            self.click('#captionImport')
        picked.value.set_files({'name':FILENAME+'.'+ext,'mimeType':'text/plain','buffer':text.encode('utf-8')})
        if not skip:
            p.wait_for_function("()=>!document.querySelector('#captionImport').disabled")
        assert p.input_value('#captionFile')==''
        assert FILENAME not in p.locator('#standCaptions').text_content()

    def controls(self):
        p = self.page
        self.open_cc()
        self.load()
        self.wait(tracks=1, mode='showing', active=1, cues=2, start=4.75)
        assert self.state()['text']==SRT.split('20,500\n')[1]
        self.photo('caption-panel')
        self.click('#captionLater')
        self.wait(active=0)
        self.click('#captionEarlier')
        self.wait(start=4.75)
        self.click('#captionEarlier')
        self.wait(start=4.25)
        self.click('#captionToggle')
        self.wait(mode='disabled')
        self.click('#captionEarlier')
        self.wait(mode='disabled')
        self.click('#captionToggle')
        self.wait(mode='showing',start=3.75)
        self.click('#captionReset')
        self.wait(tracks=1,active=1,cues=2,start=4.75)
        self.at(5)
        self.load(VTT+'\n<style>body{display:none}</style>','vtt')
        p.wait_for_selector('#captionStatus:visible')
        assert '纯文字' in p.inner_text('#captionStatus')
        self.wait(tracks=1,cues=2,start=4.75)
        self.click('#close')
        p.wait_for_timeout(250)
        if p.locator('body.stand-flat').count():
            assert p.evaluate("""()=>{
              const screen=document.querySelector('#screen video').getBoundingClientRect()
              const controls=document.querySelector('#standTransport').getBoundingClientRect()
              return screen.width>120&&screen.height>66&&screen.bottom<=controls.top
            }"""),'Subtitle area overlaps the transport'
        self.photo('caption-seated')
        self.notes['checks'].append('timing, toggle, invalid replacement, reset and privacy')

    def focus_cc(self):
        p=self.page
        self.click('#watchNow')
        p.wait_for_selector('body.watch-focus',state='attached')
        self.wait(active=1)
        self.photo('caption-focus')
        self.open_cc(True)
        self.load(VTT,'vtt')
        self.wait(tracks=1,active=1,text='新字幕能跟上进度。')
        self.click('#captionRemove')
        self.wait(tracks=0)
        assert not p.is_visible('#captionControls')
        self.load(VTT,'vtt')
        self.wait(tracks=1,active=1)
        self.click('#close')
        if p.locator('#watchBar[data-away]').count():
            self.click('#watchReveal')
        self.click('#watchBack')
        self.wait(tracks=1,cues=1,active=1)
        self.notes['checks'].append('focused import, remove and reimport')

    def cleared(self):
        self.wait(tracks=0)
        assert self.page.locator('#standCaptions,#captionOpen,#watchCaptions').evaluate_all(
            'nodes=>nodes.length===3 && nodes.every(e=>e.hidden)')
        self.notes['checks'].append('source cleared')

    def speed_seek(self,position,speed):
        p=self.page
        self.click('#elapsedFilm')
        p.wait_for_selector('#filmTools[open]')
        assert not p.is_visible('#standCaptions')
        self.click(f'#filmTools [data-rate="{speed}"]')
        p.fill('#seekTarget',str(position))
        self.click('#jumpTarget')
        p.wait_for_selector('#filmTools',state='hidden')
        self.at(position)
        self.wait(tracks=1,speed=speed)
        self.notes['checks'].append(f'subtitles at {position}s / {speed}x')

    def reselect(self):
        # The file chooser supplies a fresh File even when selecting the same
        # path. Separate the old player's last cue from the new player's seek,
        # resume and subsequent playback. Don't record file paths or text.
        p=self.page
        p.evaluate("""()=>{
          const old=document.querySelector('#screen video'), events=[];
          const abort=new AbortController();
          for(const name of ['play','loadedmetadata','seeking','seeked','playing','pause','waiting','error']){
            document.addEventListener(name,e=>{
              const v=e.target;
              if(v.tagName==='VIDEO' && v!==old && events.length<32)
                events.push([name, +v.currentTime.toFixed(3), v.readyState, v.paused]);
            }, {capture:true,signal:abort.signal});
          }
          window.finishReselect=()=>{
            abort.abort();
            delete window.finishReselect;
            const v=document.querySelector('#screen video');
            return {events, replaced:!!v && v!==old, detached:!old.isConnected,
              oldTracks:old.textTracks.length, tracks:v?.textTracks.length, error:v?.error?.code,
              at:v?.currentTime, paused:v?.paused, seeking:v?.seeking, ready:v?.readyState};
          };
        }""")
        try:
            self.source('file')
            self.wait(tracks=0,paused=False)
        finally:
            result=self.notes['reselect']=p.evaluate('()=>window.finishReselect()')
        assert result['replaced'] and result['detached'] and result['oldTracks']==0,result
        assert result['at']>=4.9 and not result.get('error'),result
        self.notes['checks'].append('previous track detached and the same film resumed')

    def local(self,flat):
        self.start(flat)
        p=self.page
        self.cleared()
        self.choose('#localStart')
        self.sit(flat)
        self.file_active('file')
        self.click(PLAY)
        self.seek()
        self.controls()
        self.focus_cc()
        self.speed_seek(2,1.5)
        self.wait(active=0)
        self.speed_seek(5,1)
        self.wait(active=1,tracks=1,cues=1,mode='showing',text='新字幕能跟上进度。')
        self.notes['checks'].append('cue visible again at 5s')
        self.reselect()
        self.open_cc()
        assert p.is_hidden('#captionControls')
        # Deterministic File reading race, scoped to this page in this test only.
        p.evaluate("""()=>{
          const read=File.prototype.arrayBuffer;
          File.prototype.arrayBuffer=function(){
            File.prototype.arrayBuffer=read;
            return new Promise(resolve=>window.__finish=()=>resolve(read.call(this)))
          }
        }""")
        self.load(skip=True)
        p.wait_for_function("()=>!!window.__finish")
        self.click('#roomReplay')
        self.file_active('stand')
        p.evaluate('()=>window.__finish()')
        p.wait_for_timeout(150)
        self.cleared()
        self.notes['checks'].append('file to file and pending read discarded')
        self.exit_to_foyer()
        self.check_devices()

    def room(self,guest,flat):
        self.start(flat)
        guest.start(flat)
        p,g=self.page,guest.page
        self.click('#friendsStart')
        self.click('#createFriends')
        p.wait_for_selector('#standCode:visible')
        code=p.inner_text('#standCode')
        self.click('#readyWatch')
        self.sit(flat)
        guest.click('#friendsStart')
        g.fill('#codeValue',code)
        guest.click('#codeEntry button')
        guest.sit(flat)
        self.source('copy')
        p.set_input_files('#copyInput',SAMPLE)
        p.wait_for_selector('#copyPanel',state='hidden')
        guest.click('#chooseCopy')
        g.set_input_files('#copyInput',SAMPLE)
        for page in (p,g):
            page.wait_for_function("""()=>{
              const v=document.querySelector('#screen video[data-film=file]')
              return v?.videoWidth>0 && v.paused && !document.querySelector('#captionOpen').hidden;
            }""")
        self.seek()
        guest.at(5)
        guest.controls()
        guest.focus_cc()
        guest.at(5)
        self.wait(tracks=0)
        assert all(g.is_disabled(key) for key in ('#seekFilm',PLAY,'#sourceSwitch','#elapsedFilm'))
        self.open_cc()
        self.load()
        self.wait(cues=2,start=4.75)
        self.click('#close')
        guest.wait(cues=1,text='新字幕能跟上进度。')
        for time,speed in ((2,1.5),(7,1)):
            self.speed_seek(time,speed)
            guest.at(time)
            guest.wait(active=int(time==7),speed=speed)
        self.click(PLAY)
        guest.active_video()
        self.click(PLAY)
        guest.wait(paused=True)
        delta=abs(self.video()['time']-guest.video()['time'])
        self.notes['pauseDeltaSeconds']=round(delta,3)
        assert delta<.16
        guest.photo('synced-guest')
        self.source('stand')
        guest.file_active('stand')
        for probe in (self,guest):
            probe.cleared()
            probe.check_devices()
            probe.notes['checks'].append('same file, independent subtitles and host-only sync')


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--offline',type=Path,required=True)
    cli.add_argument('--output',type=Path,required=True)
    cli.add_argument('--channel',default='chrome')
    cli.add_argument('--layouts',choices=shared['SIZES'],nargs='+',default=['desktop','touch'])
    args=cli.parse_args()
    if not args.offline.is_file() or args.offline.suffix.lower()!='.html':
        cli.error('Supply a local single-file build from tools/build-offline.py')
    args.output.mkdir(parents=True,exist_ok=True)
    report,failed={},[]
    with sync_playwright() as pw,shared['loopback']() as url:
        for flat in (True,False):
            flags=['--mute-audio','--disable-background-networking','--disable-sync','--disable-component-update',
                   '--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
            flags+=['--disable-webgl'] if flat else ['--enable-unsafe-swiftshader','--use-angle=swiftshader']
            browser=pw.chromium.launch(channel=args.channel,headless=True,args=flags)
            try:
                singles=[('single',args.offline.resolve().as_uri()),('web',url)]
                cases=[(edition,base,size) for edition,base in singles for size in args.layouts]
                for edition,base,size in cases+[('room',url,'desktop')]:
                    name='-'.join((edition,'flat' if flat else '3d',size))
                    path=args.output/name
                    with ExitStack() as stack:
                        client=Captions(browser,base,path,size,flat)
                        stack.callback(client.ctx.close)
                        others=[client]
                        report[name]=client.notes
                        if edition=='room':
                            guest=Captions(browser,url,path/'guest','touch',True)
                            stack.callback(guest.ctx.close)
                            others.append(guest)
                            client.notes['guest']=guest.notes
                        try:
                            if edition=='room':
                                client.room(guest,flat)
                            else:
                                client.local(flat)
                        except Exception as error:
                            client.notes['errors'].append(type(error).__name__+': '+str(error)[:300])
                            client.notes['traceback']=traceback.format_exc()
                            for probe in others:
                                if getattr(probe,'page',None) and not probe.page.is_closed():
                                    probe.photo('failed')
                    if any(probe.notes[key] for probe in others for key in
                           ('invalid','blocked','errors','devices','console')):
                        failed.append(name)
                    print(name,'OK' if name not in failed else client.notes['errors'],flush=True)
                    (args.output/'result.json').write_text(json.dumps(dict(cases=report,failed=failed),
                        indent=2,ensure_ascii=False),encoding='utf-8')
            finally:
                browser.close()
    if failed:
        raise SystemExit('Review result.json for '+', '.join(failed))


if __name__=='__main__':
    main()
