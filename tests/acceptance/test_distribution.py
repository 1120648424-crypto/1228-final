"""Local release invariants. No server, browser, Apple developer tools or network."""
import base64
from collections import Counter
import gzip
import hashlib
from html.parser import HTMLParser
from itertools import zip_longest
import json
import os
from pathlib import Path, PurePosixPath
import re
import runpy
import stat
import struct
import zipfile

import pytest

ROOT=Path(__file__).resolve().parents[2]
TOOLS=ROOT/'tools'
OFFLINE=runpy.run_path(str(TOOLS/'build-offline.py'))
PKG=runpy.run_path(str(TOOLS/'package-runtime.py'))
OFFICIAL=runpy.run_path(str(TOOLS/'stand-mac/node_runtime.py'))
READ='utf-8'

class Page(HTMLParser):
    def __init__(self,filename):
        super().__init__()
        self.items=[]
        self.feed((ROOT/filename).read_text(encoding=READ))
        self.close()
    def handle_starttag(self,name,attrs):
        self.items.append((name,dict(attrs)))
    @property
    def ids(self):
        return [a['id'] for _,a in self.items if a.get('id')]
    def by_id(self,name):
        return next(a for _,a in self.items if a.get('id')==name)

@pytest.mark.parametrize('filename',['dist/index.html','看台.html','tools/showroom/start.html'])
def test_dom_ids_and_controls(filename):
    page=Page(filename)
    ids=Counter(page.ids)
    assert ids and all(n==1 for n in ids.values())
    for tag,attrs in page.items:
        for key in ('aria-controls','aria-labelledby','aria-describedby','for'):
            for ref in attrs.get(key,'').split():assert ref in ids,(tag,ref)
        if tag=='a' and attrs.get('href','').startswith('#'):
            assert attrs['href'][1:] in ids

@pytest.mark.parametrize('filename',['dist/index.html','看台.html'])
def test_stand_is_the_primary_entrance(filename):
    page=Page(filename)
    assert {a['data-hall'] for _,a in page.items if 'data-hall' in a}=={'esports','basketball','football'}
    assert {a['data-capacity'] for _,a in page.items if 'data-capacity' in a}=={'6','16'}
    assert 'stand-primary' in page.by_id('tuneWatch')['class']
    assert 'stand-primary' not in page.by_id('sitStart').get('class','')
    assert page.ids.index('tuneId')<page.ids.index('tuneWatch')<page.ids.index('sitStart')
    assert page.ids.index('createLive')<page.ids.index('createFriends')
    assert all(name in page.ids for name in ('tuneForm','tuneCast','tunePlatform','tuneShortcuts','liveDirectory','roomLive'))
    assert {a['data-tune'] for _,a in page.items if 'data-tune' in a}=={'huya','bili','douyin','douyu','cctv'}
    for name in ('huya','bili','douyin','douyu','cctv','youtube','bvideo','twitch','video','website'):
        assert sum(tag=='option' and a.get('value')==name for tag,a in page.items)>=3
    assert 'data-network' in page.by_id('friendsStart')
    pause=page.ids.index('standPause')
    assert all(page.ids.index(i)<pause for i in ('home','pickStart','sitStart','friendsStart'))
    assert all(name in page.ids for name in ('standTransport','standFriends','standGuide','filmTools','dimStand','openMoments'))
    # Caption controls are installed adjacent to the native transport during
    # module initialization and exercised with SRT/VTT by the browser suite.
    assert "'captionOpen','dimStand'" in (ROOT/'dist/stand-captions.js').read_text(encoding=READ)
    assert page.by_id('standFriends')['aria-labelledby']=='friendsTitle'

@pytest.fixture(scope='module')
def single():
    return (ROOT/'看台.html').read_text(encoding=READ)

def graph_of(source):
    data=re.search(r"const bytes=decodeBase64\('([a-zA-Z0-9+/=]+)'\);",source)
    assert data
    blob=base64.b64decode(data[1],validate=True)
    return json.loads(gzip.decompress(blob)),source[:data.start(1)]+source[data.end(1):]

def test_single_matches_the_entire_source_graph(single,tmp_path):
    graph,outer=graph_of(single)
    assert set(graph)==set(OFFLINE['modules']())
    assert all(name in graph for name in ['dist/app.js','dist/stand.js','dist/stand-film.js','dist/stand-captions.js'])
    for code in graph.values():
        for target in re.findall(r"""["']@solo/([^"']+)["']""",code):assert target in graph,target
    target=tmp_path/'重建.html'
    OFFLINE['build'](output=target)
    rebuilt,scaffold=graph_of(target.read_text(encoding=READ))
    # gzip headers can differ by OS or zlib. Compare decoded modules and
    # every other byte independently, including posters, styles and the MP4.
    assert hashlib.sha256(scaffold.encode()).digest()==hashlib.sha256(outer.encode()).digest()
    assert graph==rebuilt

def test_single_embeds_every_launch_resource_and_allows_explicit_live_playback(single):
    assert 'data-edition="local"' in single and "default-src 'none'" in single
    assert OFFLINE['CSP'] in single and 'connect-src https:;' in single
    assert "media-src data: blob: https:;" in single and 'frame-src https://liveshare.huya.com' in single
    assert 'frame-src https:;' not in single and 'script-src https:' not in single
    for _,a in Page('看台.html').items:
        for attr in ('src','href','poster'):
            if a.get(attr):assert a[attr].startswith(('data:','#')),a[attr][:90]
    def movie_bytes(name):
        prefix='<script type="application/octet-stream" data-stand-media="'+name+'">'
        pieces=single.split(prefix)[1:]
        assert pieces and f"localMovie('{name}')" in single
        encoded=[segment[:segment.index('</script>')] for segment in pieces]
        assert all(len(part)==1048576 for part in encoded[:-1])
        assert 0<len(encoded[-1])<=1048576
        return b''.join(base64.b64decode(part,validate=True) for part in encoded)
    assert set(re.findall('data-stand-media="([a-z]+)"',single))=={'arena','welcome','river'}
    reel=movie_bytes('arena')
    assert hashlib.sha256(reel).hexdigest()==PKG['hash_file'](ROOT/'dist/assets/arena.mp4')
    assert reel[4:8]==b'ftyp' and reel.find(b'moov')<reel.find(b'mdat')
    welcome=movie_bytes('welcome')
    assert welcome==(ROOT/'dist/assets/welcome.mp4').read_bytes() and welcome!=reel
    assert welcome[4:8]==b'ftyp' and 0<welcome.find(b'moov')<welcome.find(b'mdat')
    assets=OFFLINE['bundled_files']()
    assert assets['welcomePoster'] in single and assets['riverPoster'] in single
    river=movie_bytes('river')
    assert river==(ROOT/'dist/assets/river.mp4').read_bytes() and river not in (welcome,reel)
    assert '看台.app 或解压联机版' in single

def test_blender_exports_are_the_packaged_models(single):
    graph,_=graph_of(single)
    counts={}
    for file in (ROOT/'dist/blender').glob('*.mjs'):
        source=file.read_text(encoding=READ)
        assert graph['dist/blender/'+file.name]==source
        counts[file.stem]=len(json.loads(source.split('export default ',1)[1].rstrip().removesuffix(';')))
    assert counts=={'hall':7,'sports':8,'characters':20,'plaza':12,'stand-interior':5}

def test_runtime_can_be_rebuilt_twice_and_extracted(tmp_path):
    a,b=tmp_path/'首份.zip',tmp_path/'第二份.zip'
    dest=tmp_path/'演示 测试'
    PKG['package'](a,dest)
    PKG['package'](b)
    assert PKG['hash_file'](a)==PKG['hash_file'](b)
    members=list(PKG['runtime_members']())
    assert all((dest/p.relative_to(ROOT)).read_bytes()==p.read_bytes() for p in members)
    with zipfile.ZipFile(a) as archive:
        assert not archive.testzip()
        assert len(archive.infolist())==len(members)
        for item in archive.infolist():
            arc=PurePosixPath(item.filename)
            assert not arc.is_absolute() and '..' not in arc.parts
            assert arc.parts[0]=='看台-联机版' and not stat.S_ISLNK(item.external_attr>>16)
            if item.filename.endswith('.command'):assert (item.external_attr>>16)&0o111
            if item.filename.endswith('.cmd'):
                lines=archive.read(item)
                assert b'\r\n' in lines and b'\n' not in lines.replace(b'\r\n',b'')
    for name in ('start-arena.mjs','stand-lan.mjs','server.mjs','观赛指南.md','THIRD-PARTY-NOTICES.txt'):
        assert (dest/name).is_file()

def test_runtime_does_not_overwrite_an_existing_directory(tmp_path):
    marker=tmp_path/'持有者.txt'
    marker.write_text('preserve')
    with pytest.raises(ValueError):PKG['stage'](tmp_path)
    assert list(tmp_path.iterdir())==[marker] and marker.read_text()=='preserve'

def test_project_excludes_unreleased_data(tmp_path):
    names=['README.md','tools/example.py','blender/示例.blend','.gitattributes',
           'build/report.json','.env','blender/回写备份/example.js','__pycache__/example.pyc',
           'blender/示例.blend1','.venv/local.py','run.log','.git/config','node_modules/lib/main.js']
    for name in names:
        path=tmp_path/name
        path.parent.mkdir(parents=True,exist_ok=True)
        path.touch()
    assert {p.relative_to(tmp_path).as_posix() for p in PKG['ship_files'](tmp_path)}==set(names[:4])
    if os.name=='posix':
        (tmp_path/'linked').symlink_to(tmp_path/'README.md')
        with pytest.raises(ValueError):list(PKG['ship_files'](tmp_path))

def test_vendor_binary_and_license_are_paired():
    with zipfile.ZipFile(OFFICIAL['ARCHIVE']) as archive:
        assert sorted(archive.namelist())==['LICENSE','node']
        for file,expected in OFFICIAL['PINS'].items():
            with archive.open(file) as stream:
                h=hashlib.sha256()
                for buf in iter(lambda:stream.read(1048576),b''):h.update(buf)
                assert h.hexdigest()==expected
        assert b'Copyright Node.js contributors' in archive.read('LICENSE')

@pytest.mark.parametrize('filename',['dist/assets/arena.mp4','dist/assets/welcome.mp4',
                                      'dist/assets/river.mp4','tools/showroom/media/看台实机.mp4'])
def test_movie_is_ready_for_progressive_playback(filename):
    with (ROOT/filename).open('rb') as f:
        boxes=[]
        end=f.seek(0,2)
        f.seek(0)
        while f.tell()<end:
            start=f.tell()
            size=int.from_bytes(f.read(4),'big')
            kind=f.read(4)
            if size==1:size=int.from_bytes(f.read(8),'big')
            assert size>=8 and start+size<=end
            boxes.append(kind)
            f.seek(start+size)
        assert boxes[0]==b'ftyp'
        assert boxes.index(b'moov')<boxes.index(b'mdat')
        assert f.tell()==end


def mp4_children(data,name):
    # Only direct children. A codec name or track ID can also occur inside
    # the compressed picture, the audio data or an unrelated metadata box.
    boxes=[]
    i=0
    while i<len(data):
        size,kind=struct.unpack_from('>I4s',data,i)
        header=8
        if size==1:
            size,=struct.unpack_from('>Q',data,i+8)
            header=16
        assert header<=size<=len(data)-i
        if kind==name:boxes.append(data[i+header:i+size])
        i+=size
    return boxes


def mp4_child(data,name):
    boxes=mp4_children(data,name)
    assert len(boxes)==1,(name,len(boxes))
    return boxes[0]


def mp4_time(header):
    assert header[0] in (0,1)
    scale,duration=struct.unpack_from('>IQ' if header[0] else '>II',header,20 if header[0] else 12)
    assert scale>0 and duration>0
    return scale,duration


def track_start(track,duration):
    # The edit duration is in movie ticks. Its starting point is in media
    # ticks and may account for either AAC priming or reordered video.
    header=mp4_child(track,b'tkhd')
    assert header[0] in (0,1) and header[3]&1
    assert struct.unpack_from('>Q' if header[0] else '>I',header,28 if header[0] else 20)[0]==duration
    if not mp4_children(track,b'edts'):return 0
    edit=mp4_child(mp4_child(track,b'edts'),b'elst')
    assert edit[0] in (0,1)
    count,length,start,rate=struct.unpack_from('>IQqI' if edit[0] else '>IIiI',edit,4)
    assert (count,length,rate)==(1,duration,1<<16) and start>=0
    return start


def sample_times(box,samples):
    entries,=struct.unpack_from('>I',box,4)
    assert len(box)==8+entries*8
    times=[]
    for count,value in struct.iter_unpack('>Ii' if box[0]==1 else '>II',box[8:]):
        assert 0<count<=samples-len(times)
        times.extend([value]*count)
    assert len(times)==samples
    return times


def audio_descriptor(data,tag):
    # Lengths in MPEG-4 descriptors are variable-length, including in
    # Apple exports where a two-byte payload may use four length bytes.
    assert data[0]==tag
    size=0
    for i in range(1,5):
        size=(size<<7)|(data[i]&127)
        if not data[i]&128:
            assert 0<size<=len(data)-i-1
            return data[i+1:i+1+size]
    raise AssertionError('Invalid MPEG-4 descriptor size')


def check_aac(description):
    audio=mp4_child(description,b'mp4a')
    assert struct.unpack_from('>H6xI',audio,16)==(2,48000<<16)
    # mp4a alone does not identify AAC. Verify the decoder configuration
    # and the AudioSpecificConfig used by the playback engine as well.
    es=audio_descriptor(mp4_child(audio[28:],b'esds')[4:],3)
    pos=3+(2 if es[2]&128 else 0)
    if es[2]&64:pos+=1+es[pos]
    if es[2]&32:pos+=2
    decoder=audio_descriptor(es[pos:],4)
    assert decoder[0]==0x40 and decoder[1]>>2==5
    config=audio_descriptor(decoder[13:],5)
    bits,=struct.unpack_from('>H',config)
    assert bits>>11 in (1,2,3,4,17,23)  # AAC audio object types
    assert (bits>>7&15,bits>>3&15)==(3,2)  # 48 kHz, stereo


def audio_packets(data,table):
    # Follow the sample table so muxer-specific interleaving, offsets and
    # padding have no effect on the comparison with the original mix.
    sizes=mp4_child(table,b'stsz')
    fixed,count=struct.unpack_from('>II',sizes,4)
    assert len(sizes)==12+(0 if fixed else 4*count)
    wide=bool(mp4_children(table,b'co64'))
    chunks=mp4_child(table,b'co64' if wide else b'stco')
    offsets=list(struct.iter_unpack('>Q' if wide else '>I',chunks[8:]))
    assert struct.unpack_from('>I',chunks,4)==(len(offsets),)
    mapping=mp4_child(table,b'stsc')
    runs=list(struct.iter_unpack('>III',mapping[8:]))
    assert struct.unpack_from('>I',mapping,4)==(len(runs),) and runs[0][0]==1
    runs.append((len(offsets)+1,0,0))
    i=0
    for (first,n,index),(end,_,_) in zip(runs,runs[1:]):
        assert first<end and n>0 and index==1
        for (pos,) in offsets[first-1:end-1]:
            for _ in range(n):
                size=fixed or struct.unpack_from('>I',sizes,12+i*4)[0]
                assert i<count and 0<size<=len(data)-pos
                yield data[pos:pos+size]
                pos+=size
                i+=1
    assert i==count


def check_aac_roll(table,packets):
    # The edit selects PCM samples. The roll group separately tells the
    # decoder to prime one AAC packet before the first audible packet.
    def roll(name):
        groups=[b for b in mp4_children(table,name) if b[4:8]==b'roll']
        assert len(groups)==1,(name,'roll',len(groups))
        return groups[0]

    description=roll(b'sgpd')
    assert len(description)==18 and description[:4]==b'\x01\0\0\0'
    size,entries,distance=struct.unpack_from('>IIh',description,8)
    assert (size,entries,distance)==(2,1,-1)
    mapping=roll(b'sbgp')
    assert len(mapping)==20 and mapping[:4]==b'\0'*4
    runs,covered,index=struct.unpack_from('>III',mapping,8)
    assert (runs,covered,index)==(1,packets,1)


def check_score(data,table,steps):
    score=memoryview((TOOLS/'reel/Stands.m4a').read_bytes())
    movie=mp4_child(score,b'moov')
    media=mp4_child(mp4_child(movie,b'trak'),b'mdia')
    assert mp4_child(media,b'hdlr')[8:12]==b'soun'
    master=mp4_child(mp4_child(media,b'minf'),b'stbl')
    check_aac(mp4_child(master,b'stsd')[8:])
    assert sample_times(mp4_child(master,b'stts'),len(steps))==steps
    for n,(a,b) in enumerate(zip_longest(audio_packets(data,table),audio_packets(score,master))):
        assert a==b,('Stands.m4a',n)
    # afconvert records the encoder delay, trailing padding and original
    # sample count in iTunSMPB. Passthrough preserves those padded packets,
    # so the film must use an edit that plays exactly the middle interval.
    meta=mp4_child(mp4_child(movie,b'udta'),b'meta')
    tags=mp4_children(mp4_child(meta[4:],b'ilst'),b'----')
    gapless,=[t for t in tags if mp4_child(t,b'name')[4:]==b'iTunSMPB']
    fields=bytes(mp4_child(gapless,b'data')[8:]).split()
    delay,padding,valid=(int(v,16) for v in fields[1:4])
    assert mp4_time(mp4_child(media,b'mdhd'))==(48000,delay+valid+padding)
    return delay,valid,padding


@pytest.mark.parametrize('name,dimensions,frames,fps',[
    ('welcome',(1920,1080),576,24),('river',(1280,720),300,30)])
def test_lobby_movies_have_exact_tracks_and_full_timing(name,dimensions,frames,fps):
    data=memoryview((ROOT/f'dist/assets/{name}.mp4').read_bytes())
    movie=mp4_child(data,b'moov')
    timescale,length=mp4_time(mp4_child(movie,b'mvhd'))
    assert length*fps==timescale*frames
    kinds=[]
    for track in mp4_children(movie,b'trak'):
        start=track_start(track,length)
        media=mp4_child(track,b'mdia')
        kind=bytes(mp4_child(media,b'hdlr')[8:12])
        kinds.append(kind)
        scale,duration=mp4_time(mp4_child(media,b'mdhd'))
        table=mp4_child(mp4_child(media,b'minf'),b'stbl')
        desc=mp4_child(table,b'stsd')
        assert struct.unpack_from('>I',desc,4)==(1,)
        count,=struct.unpack_from('>I',mp4_child(table,b'stsz'),8)
        assert 0<count<=min(duration,len(data))
        steps=sample_times(mp4_child(table,b'stts'),count)
        assert min(steps)>0 and sum(steps)==duration
        if kind==b'soun':
            check_aac(desc[8:])
            assert scale==48000
            check_aac_roll(table,count)
            delay,valid,padding=check_score(data,table,steps)
            assert start==delay and duration==start+valid+padding
            assert valid*timescale==length*scale
            continue
        assert kind==b'vide' and count==frames
        picture=mp4_child(desc[8:],b'avc1')
        assert struct.unpack_from('>HH',picture,24)==dimensions
        assert mp4_child(picture[78:],b'avcC')[0]==1
        assert all(step*fps==scale for step in steps)
        offsets=sample_times(mp4_child(table,b'ctts'),frames) if mp4_children(table,b'ctts') else [0]*frames
        pts=sorted(i*steps[0]+offset-start for i,offset in enumerate(offsets))
        assert pts==list(range(0,duration,steps[0]))
    expected=[b'vide',b'soun'] if name=='welcome' else [b'vide']
    assert Counter(kinds)==Counter(expected)


def test_lobby_footage_has_attribution_without_shipping_the_camera_files():
    manifest=json.loads((TOOLS/'reel/footage.json').read_text(encoding=READ))
    notice=(ROOT/'THIRD-PARTY-NOTICES.txt').read_text(encoding=READ)
    for key,url in [('mixkit_license','https://mixkit.co/license/modal/videoFree/'),
                    ('terms','https://mixkit.co/terms/'),('pexels_license','https://www.pexels.com/license/')]:
        assert manifest[key]==url and url in notice
    clips=manifest['clips']
    sources={c['id']:c for c in clips}
    programme=json.loads((TOOLS/'reel/shots.json').read_text(encoding=READ))
    shots=[s for block in programme for s in block['shots']]
    assert [b['sport'] for b in programme]==['esports','basketball','football']
    assert all(sum(s['frames'] for s in b['shots'])==192 for b in programme)
    assert len(clips)==len(sources) and set(sources)=={str(s['id']) for s in shots}
    for shot in shots:
        first,last=shot['source']
        assert type(first) is type(last) is int
        assert 0<=first<=last<sources[str(shot['id'])]['frames']
        assert type(shot['frames']) is int and shot['frames']>=2
    # The Blender sequence runs across the loop boundary.
    foil=[s['foil']+i if 'foil' in s else None for s in shots for i in range(s['frames'])]
    start=foil.index(1)
    assert foil[0] and foil[-1]
    assert foil[start:]+foil[:start]==list(range(1,46))+[None]*(len(foil)-45)
    assert {c['group'] for c in clips}=={'basketball','football','esports','stands'}
    movies=sorted(p.name for p in PKG['runtime_members']() if p.suffix.lower() in ('.mp4','.m4a'))
    assert movies==['arena.mp4','river.mp4','welcome.mp4']
    providers={'Pexels':'https://www.pexels.com/video/','Mixkit':'https://mixkit.co/free-stock-video/'}
    assert len({c['sha256'] for c in clips})==len(clips)
    credits=notice.splitlines()
    for c in clips:
        assert c['width']>=1920 and c['height']>=1080 and c['audio']==0
        assert c['fps']>=23 and abs(c['frames']-c['fps']*c['seconds'])<1
        assert re.fullmatch('[0-9]+',c['id'])
        assert c['url'].startswith(providers[c['provider']]) and c['url'].endswith('-'+c['id']+'/')
        assert c['author'].strip() and any(c['url'] in line and c['author'] in line.replace(c['url'],'') for line in credits)
        assert re.fullmatch('[a-f0-9]{64}',c['sha256'])


@pytest.mark.parametrize('filename',['dist/index.html','看台.html'])
def test_original_social_controls_stay_reachable(filename):
    page=Page(filename)
    expected=set('smoke upset cheer oooh clap nooo flare betel sit stand walk raise throw gas dance drink'.split())
    preview=set('smoke upset walk clap raise sit dance carrot gas'.split())
    def exposed(name):
        return {a[name] for tag,a in page.items if tag=='button' and name in a and
                'hidden' not in a and 'disabled' not in a}
    assert expected<=exposed('data-type')
    assert preview<=exposed('data-preview-action')
    assert {'all','recent','voice','robot','text'}<=exposed('data-filter')
    for name in ('smokeAction','extraReactions','browsePhrases','voiceShortcuts','recordVoice',
                 'customClips','chatPhrases','watchDrink','chatDrink','sortActions','classicPicker'):
        assert 'hidden' not in page.by_id(name),name

def test_single_carries_local_voices_and_shirt_art(single):
    files=OFFLINE['bundled_files']()
    for folder,ext,mime,count in [('voices','mp3','audio/mpeg',22),('crests','png','image/png',105)]:
        assets=list((ROOT/'dist/assets'/folder).glob('*.'+ext))
        assert len(assets)==count
        assert len([key for key in files if key.startswith('./assets/'+folder+'/')])==count
        for path in assets:
            rel=path.relative_to(ROOT/'dist').as_posix()
            assert rel in PKG['STATIC']
            encoded=files['./'+rel]
            prefix,raw=encoded.split(',',1)
            assert prefix=='data:'+mime+';base64'
            assert base64.b64decode(raw,validate=True)==path.read_bytes()
            assert encoded in single
    labels=(ROOT/'dist/app.js').read_text(encoding=READ)
    names=set(re.findall(r"\bfile:'([\w.-]+\.mp3)'",labels))
    assert names=={p.name for p in (ROOT/'dist/assets/voices').glob('*.mp3')}
    assert len(re.findall(r'"bvid":"BV[A-Za-z\d]{10}"',
                           (ROOT/'dist/venue-highlights.js').read_text(encoding=READ)))==18

