"""Fragment only the project reel's video track for offline HLS testing.

The two media playlists expose different bandwidth hints for the quality menu.
Both use the same 720p media and are served from memory by Playwright. The
fixture requires the bundled constant-rate H.264 MP4 with a sync frame every
second. It contains no external media or independent playback implementation.
"""
from pathlib import Path
from struct import pack, unpack_from

def boxes(data,tag):
    i=0
    while i<len(data):
        n,t=unpack_from('>I4s',data,i)
        if t==tag:
            return data[i:i+n]
        if n<8: break
        i+=n
    raise ValueError(tag)

def box(tag,*parts):
    data=b''.join(parts)
    return pack('>I4s',8+len(data),tag)+data

def words(*ints): return pack('>'+str(len(ints))+'I',*ints)

def fixtures(source):
    raw=Path(source).read_bytes()
    moov=boxes(raw,b'moov')[8:]
    mvhd=boxes(moov,b'mvhd')
    trak=boxes(moov,b'trak')[8:]
    tkhd=boxes(trak,b'tkhd')
    mdia=boxes(trak,b'mdia')[8:]
    mdhd=boxes(mdia,b'mdhd')
    hdlr=boxes(mdia,b'hdlr')
    assert hdlr[16:20]==b'vide'
    minf=boxes(mdia,b'minf')[8:]
    stbl=boxes(minf,b'stbl')[8:]
    stsd=boxes(stbl,b'stsd')
    codec='avc1.'+stsd[stsd.index(b'avcC')+5:stsd.index(b'avcC')+8].hex()
    track=unpack_from('>I',tkhd,20)[0]
    span=unpack_from('>I',boxes(stbl,b'stts'),20)[0]
    clock=unpack_from('>I',mdhd,20)[0]
    assert clock % span == 0 and len(boxes(stbl,b'stts'))==24
    fps=clock//span
    stsz=boxes(stbl,b'stsz')
    count=unpack_from('>I',stsz,16)[0]
    sizes=unpack_from('>'+str(count)+'I',stsz,20)
    stsc=boxes(stbl,b'stsc')
    chunks={unpack_from('>I',stsc,i)[0]:unpack_from('>I',stsc,i+4)[0] for i in range(16,len(stsc),12)}
    stco=boxes(stbl,b'stco')
    offsets=unpack_from('>'+str((len(stco)-16)//4)+'I',stco,16)
    stss=boxes(stbl,b'stss')
    keys=set(unpack_from('>'+str((len(stss)-16)//4)+'I',stss,16))
    samples=[]
    num=0
    for chunk,offset in enumerate(offsets,1):
        num=chunks.get(chunk,num)
        for index in range(num):
            size=sizes[len(samples)]
            samples.append(raw[offset:offset+size])
            offset+=size
    assert len(samples)==count and count>=10*fps
    init=box(b'ftyp',b'iso6',words(1),b'iso6mp41')+box(b'moov',mvhd,
        box(b'trak',tkhd,box(b'mdia',mdhd,hdlr,
            box(b'minf',boxes(minf,b'vmhd'),boxes(minf,b'dinf'),
                box(b'stbl',stsd,box(b'stts',words(0,0)),box(b'stsc',words(0,0)),
                    box(b'stsz',words(0,0,0)),box(b'stco',words(0,0)))))),
        box(b'mvex',box(b'trex',words(0,track,1,0,0,0))))
    def segment(index):
        start=index*fps*2
        assert start+1 in keys
        data=samples[start:start+fps*2]
        def moof(offset):
            entries=[words(span,len(frame),0x02000000 if n+1 in keys else 0x01010000) for n,frame in enumerate(data,start)]
            return box(b'moof',box(b'mfhd',words(0,index+1)),
                box(b'traf',box(b'tfhd',words(0x20000,track)),
                    box(b'tfdt',words(0,start*span)),box(b'trun',words(0x701,len(data),offset),*entries)))
        return moof(len(moof(0))+8)+box(b'mdat',*data)
    hls='application/vnd.apple.mpegurl'
    playlist='#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-TARGETDURATION:2\n#EXT-X-MAP:URI="init.mp4"\n'
    out={'/init.mp4':('video/mp4',init),'/sample.mp4':('video/mp4',raw)}
    for index in range(5):
        name='part'+str(index)+'.m4s'
        out['/'+name]=('video/mp4',segment(index))
        playlist+='#EXTINF:2.0,\n'+name+'\n'
    # A fixed short live window, intentionally without EXT-X-ENDLIST.
    # The visit ends before the player reaches the end of the window.
    master='#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n'
    for i,(bw,res) in enumerate(((2100000,'1280x720'),(3800000,'1280x720'))):
        name='q'+str(i)+'.m3u8'
        out['/'+name]=(hls,playlist.encode())
        master+=f'#EXT-X-STREAM-INF:BANDWIDTH={bw},RESOLUTION={res},CODECS="{codec}"\n{name}\n'
    out['/stream.m3u8']=(hls,master.encode())
    return out
