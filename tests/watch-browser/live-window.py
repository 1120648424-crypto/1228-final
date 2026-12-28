"""A real sliding fMP4 window for the watch desk. No external media or network.

  python3 -B tests/watch-browser/live-window.py --output build/live-window

Uses preview.py's clean Chrome profile, loopback STAND_LOCAL=1 service, STAND_ROOT
and STAND_SINGLE. The in-memory provider recycles ten seconds of the project's
own H.264 picture samples. Fragment numbers, decode times and live playlists
advance on a monotonic clock. No mocking of Hls.js, playback speed or media time.
"""
from argparse import ArgumentParser
from contextlib import nullcontext
import json
import os
from pathlib import Path
import re
import runpy
from struct import pack_into, unpack_from
import time
import traceback
from urllib.parse import urlsplit

from playwright.sync_api import expect
from desk_hls import fixtures

desk = runpy.run_path(str(Path(__file__).with_name('live-desk.py')))
Desk, hit, respond = desk['Desk'], desk['hit'], desk['respond']
CDN, HLS, MP4 = desk['CDN'], desk['HLS'], desk['MP4']
DURATION, LENGTH, START = 2, 6, 73


def field(data, tag):
    """Position of the first uint32 after an ISO BMFF FullBox header."""
    which = data.index(tag)
    assert data[which+4:which+8] == bytes(4), (tag, 'expected version 0')
    return which+8


def fragment(media, sequence, ticks):
    source = media[f'/part{(sequence-START)%5}.m4s'][1]
    raw = bytearray(source)
    pack_into('>I', raw, field(raw, b'mfhd'), sequence+1)
    pack_into('>I', raw, field(raw, b'tfdt'), sequence*ticks)
    return bytes(raw)


class Window(Desk):
    def __init__(self, browser, base, folder, media, interrupt):
        super().__init__(browser, base, folder, media)
        second = media['/part1.m4s'][1]
        self.ticks = unpack_from('>I', second, field(second, b'tfdt'))[0]
        assert self.ticks > 0
        self.started = None
        self.announced = set()
        self.interrupt_at = None
        self.missed = None
        self.report.update(playlists=[], fragments=[], playback={}, segmentTicks=self.ticks,
                           segmentSeconds=DURATION, windowSize=LENGTH, interrupt=interrupt)

    def live_playlist(self):
        if self.started is None:
            self.started = time.monotonic()
        elapsed = time.monotonic()-self.started
        seq = START + int(elapsed//DURATION)
        self.report['playlists'].append({'first':seq, 'last':seq+LENGTH-1,
                                         'elapsed':round(elapsed, 3)})
        lines = ['#EXTM3U', '#EXT-X-VERSION:7', f'#EXT-X-TARGETDURATION:{DURATION}',
                 f'#EXT-X-MEDIA-SEQUENCE:{seq}', '#EXT-X-MAP:URI="init.mp4"']
        for n in range(seq,seq+LENGTH):
            self.announced.add(n)
            lines.extend([f'#EXTINF:{DURATION}.0,', f'chunk-{n}.m4s'])
        # This is a moving live window, deliberately without EXT-X-ENDLIST.
        return ('\n'.join(lines)+'\n').encode()

    def route(self, route):
        req=route.request
        url=urlsplit(req.url)
        if not req.url.startswith(CDN+'/'):
            if (url.scheme in ('blob','data','about') or
                (self.solo and req.url.split('#')[0]==self.base) or
                (not self.solo and req.url.startswith(self.base))):
                self.report['localRequests'] += 1
                return route.continue_()
            self.report['blocked'].append(url.hostname or url.scheme)
            return route.abort()
        self.report['fixtures'].append(url.path)
        if url.path in ('/stream.m3u8','/init.mp4','/sample.mp4'):
            return respond(route,*self.media[url.path])
        if url.path in ('/q0.m3u8','/q1.m3u8'):
            return respond(route,self.media[url.path][0],self.live_playlist())
        match = re.fullmatch(r'/chunk-(\d+)\.m4s',url.path)
        if not match or int(match[1]) not in self.announced:
            self.report['errors'].append('Unexpected fragment '+url.path)
            return route.abort()
        seq = int(match[1])
        if req.method=='GET' and self.interrupt_at is not None and seq>=self.interrupt_at:
            self.interrupt_at=None
            self.missed=seq
            self.report['fragments'].append({'sequence':seq,'status':503,
                                             'elapsed':round(time.monotonic()-self.started,3)})
            return route.fulfill(status=503, headers={'access-control-allow-origin':'*',
                                                       'cache-control':'no-store'}, body=b'')
        raw=fragment(self.media,seq,self.ticks)
        if req.method=='GET':
            self.report['fragments'].append({
                'sequence':seq,'status':200,'elapsed':round(time.monotonic()-self.started,3),
                'tfdt':unpack_from('>I',raw,field(raw,b'tfdt'))[0],
                'mfhd':unpack_from('>I',raw,field(raw,b'mfhd'))[0]})
        return respond(route,'video/mp4',raw)

    def reading(self, p, name):
        sample=p.evaluate("""()=>{
          const v=document.querySelector('#screen video')
          const tail=r=>r.length?r.end(r.length-1):null
          return {time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,
                  width:v.videoWidth,height:v.videoHeight,paused:v.paused,ended:v.ended,
                  error:v.error?.code||null,edge:tail(v.seekable),buffer:tail(v.buffered),
                  backToLive:!document.querySelector('#jumpLive').hidden,
                  state:document.querySelector('#watchStatus').textContent,
                  same:v===window.windowTestVideo}
        }""")
        sample['wallSeconds']=round(time.monotonic()-self.started,3)
        self.report['playback'][name]=sample
        assert [sample['width'],sample['height']]==[1280,720] and not sample['error'],sample
        assert not sample['ended'] and sample['same'],sample
        return sample

    def play(self,p):
        self.enter(p,'video',HLS)
        self.decoded(p,'sliding')
        assert p.evaluate('window.Hls?.isSupported()===true')
        p.evaluate("""()=>{
            const v=window.windowTestVideo=document.querySelector('#screen video')
            const url=v.currentSrc, revoke=URL.revokeObjectURL
            if(!url.startsWith('blob:'))throw Error('Expected a MediaSource URL')
            let revoked=false
            URL.revokeObjectURL=function(value){
                const result=Reflect.apply(revoke,this,[value])
                if(value===url)revoked=true
                return result
            }
            window.checkRelease=()=>{
                URL.revokeObjectURL=revoke
                return {revoked,hasLastURL:v.currentSrc===url}
            }
        }""")
        hit(p,'#watchNow')
        self.wake(p)
        expect(p.locator('#watchQuality option')).to_have_count(3)
        start=self.reading(p,'start')
        assert not start['paused'] and not start['backToLive'],start
        # Pause using the native video control, keeping the playlist moving.
        p.locator('#screen video').press('Space')
        p.wait_for_function("""()=>windowTestVideo.paused&&
            document.querySelector('#watchStatus').textContent==='已暂停'""",timeout=3000)
        paused=self.reading(p,'pause')
        p.wait_for_function("()=>!document.querySelector('#jumpLive').hidden",timeout=15000)
        self.wake(p)
        expect(p.locator('#jumpLive')).to_be_visible()
        lag=self.reading(p,'behind')
        assert lag['paused'] and abs(lag['time']-paused['time'])<.25,lag
        assert lag['edge']>paused['edge'],lag
        self.shot(p,'02-behind')
        hit(p,'#jumpLive')
        p.wait_for_function("""from=>!windowTestVideo.paused&&!windowTestVideo.seeking&&
            windowTestVideo.currentTime>from+3.75&&document.querySelector('#jumpLive').hidden""",
            arg=lag['time'],timeout=9000)
        jumped=self.reading(p,'caughtUp')
        assert not jumped['backToLive'] and 0<=jumped['edge']-jumped['time']<9,jumped
        self.shot(p,'03-caught-up')
        # Arm only after normal playback resumes. A retry while paused is
        # weaker evidence than decoding through the recovered fragment.
        if self.report['interrupt']:
            self.interrupt_at=max(self.announced)+1
        # Wait for every segment of the original playlist to rotate out. Verify
        # sustained decoding beyond that initial window, including after retry.
        until=time.monotonic()+23
        while (self.report['playlists'][-1]['first']<START+LENGTH or
               self.interrupt_at is not None) and time.monotonic()<until:
            p.wait_for_timeout(180)
        minimum=max(jumped['time']+2.5,LENGTH*DURATION+1)
        if self.report['interrupt']:
            assert self.missed is not None,'No new fragment was requested'
            minimum=max(minimum,(self.missed-START+1)*DURATION+.25)
        p.wait_for_function("""minimum=>!windowTestVideo.paused&&!windowTestVideo.seeking&&
            windowTestVideo.currentTime>minimum""",arg=minimum,timeout=15000)
        end=self.reading(p,'advanced')
        assert end['frames']>=jumped['frames']+30 and end['edge']>=start['edge']+6,end
        assert not end['backToLive'],end
        history=[x['first'] for x in self.report['playlists']]
        assert history==sorted(history) and history[0]==START and history[-1]>=START+LENGTH,history
        chunks=[f for f in self.report['fragments'] if f['status']==200]
        for chunk in chunks:
            assert chunk['tfdt']==chunk['sequence']*self.ticks,chunk
            assert chunk['mfhd']==chunk['sequence']+1,chunk
        numbers={chunk['sequence'] for chunk in chunks}
        assert len(numbers)>=LENGTH and max(numbers)>=START+LENGTH+1,numbers
        if self.report['interrupt']:
            assert self.missed in numbers and max(numbers)>self.missed,self.report['fragments']
            fault,retry=[s for s in self.report['fragments'] if s['sequence']==self.missed][:2]
            assert fault['status']==503 and retry['status']==200 and fault['elapsed']>jumped['wallSeconds']
            self.report['recovered']={'sequence':self.missed,'retrySeconds':round(retry['elapsed']-fault['elapsed'],3),
                                      'segmentEnd':(self.missed-START+1)*DURATION,'playedThrough':end['time']}
        self.shot(p,'04-sliding')
        self.wake(p)
        hit(p,'#watchSource')
        p.fill('#streamId',MP4)
        expect(p.locator('#streamPlatform')).to_have_value('video')
        hit(p,'#connectSource')
        p.wait_for_function("""source=>{
            const v=document.querySelector('#screen video')
            return v&&v!==windowTestVideo&&v.currentSrc===source&&!v.paused&&v.currentTime>.1
        }""",arg=MP4,timeout=12000)
        p.wait_for_function("""()=>{
            const v=windowTestVideo
            return !v.isConnected&&v.paused&&!v.srcObject&&!v.getAttribute('src')&&v.readyState===0
        }""")
        for control in ['jumpLive','watchQuality','sourceQuality']:
            assert p.locator('#'+control).evaluate('node=>node.hidden'),control
        count=len(self.report['fixtures'])
        # Allow two complete reload intervals. Only byte ranges of the new
        # on-demand file may be requested after handover.
        quiet=2*DURATION+.35
        p.wait_for_timeout(quiet*1000)
        later=self.report['fixtures'][count:]
        # currentSrc can retain the last chosen URL after HTMLMediaElement
        # unloads it. Verify the actual URL revocation and media buffers.
        release=p.evaluate("""()=>{
            const v=document.querySelector('#screen video')
            const old=windowTestVideo
            const released=window.checkRelease()
            delete window.checkRelease
            delete window.windowTestVideo
            return {...released,networkState:old.networkState,bufferRanges:old.buffered.length,
                    unloaded:!old.isConnected&&old.paused&&!old.srcObject&&
                      !old.getAttribute('src')&&old.readyState===0&&old.buffered.length===0,
                    replacementTime:v.currentTime,playing:!v.paused&&!v.error}
        }""")
        release.update(quietSeconds=quiet,hlsRequests=sum(path!='/sample.mp4' for path in later))
        self.report['release']=release
        assert release['unloaded'] and release['revoked'],release
        assert release['playing'] and release['replacementTime']>2,release
        assert not release['hlsRequests'],later
        self.shot(p,'05-replaced')
        self.leave(p)


def main():
    cli=ArgumentParser(description=__doc__)
    cli.add_argument('--output',type=Path,help='Evidence path, default STAND_ARTIFACTS/live-window')
    cli.add_argument('--variant',choices=['web','single','both'],default='both')
    cli.add_argument('--steady',action='store_true',help='Omit the single recoverable segment failure')
    args=cli.parse_args()
    if args.output:
        os.environ['STAND_ARTIFACTS']=str(args.output.resolve())
    from preview import ROOT,SINGLE,TEMP,driver,service
    folder=TEMP if args.output else TEMP/'live-window'
    folder.mkdir(parents=True,exist_ok=True)
    media=fixtures(ROOT/'dist/assets/arena.mp4')
    modes=['web','single'] if args.variant=='both' else [args.variant]
    results={}
    with driver() as browser:
        for mode in modes:
            with service(ROOT) if mode=='web' else nullcontext(SINGLE.as_uri()) as base:
                suite=Window(browser,base,folder/mode,media,not args.steady)
                started=time.monotonic()
                try:
                    with suite.session('window') as page:
                        suite.play(page)
                    suite.report['ok']=True
                except Exception:
                    suite.report.update(ok=False,failure=traceback.format_exc())
                    traceback.print_exc()
                suite.report['seconds']=round(time.monotonic()-started,3)
                results[mode]=suite.report
                (folder/mode/'report.json').write_text(json.dumps(suite.report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    out=folder/'live-window.json'
    out.write_text(json.dumps(results,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    if not all(result['ok'] for result in results.values()):
        raise SystemExit(1)
    print('PASS',*modes,out)


if __name__=='__main__':
    main()
