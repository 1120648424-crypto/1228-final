"""Assemble a 22-second replay at 30 fps. Audio comes only from the recorded game effects."""
import argparse,array,base64,json,math,sys,wave
from pathlib import Path

# Three plays. Each starts with the main angle followed by a second view.
CUTS=[('dunk',0,100),('dunk-alt',20,100),('fb',0,120),('fb-alt',30,120),
      ('bb',0,150),('bb-alt',30,150)]
HZ=48000
STEP=HZ//30

def last_goal(name,steps):
    scored={'bb':[3,0],'dunk':[2,0],'fb':[1,0]}
    return any(row['state'].get('score')==scored[name.removesuffix('-alt')] for row in steps)

def effects(directory,name,first,stop,track,offset):
    def get(file):
        return json.loads((directory/file).read_text(encoding='utf-8'))
    match=get('log.json')
    if match['frames']<stop or not last_goal(name,[s for s in match['steps'] if first<=s['frame']<stop]):
        raise ValueError('Capture does not contain the intended finish in '+name)
    sounds=get('sounds.json')
    samples=[]
    for sample in sounds['library']:
        floats=array.array('f')
        floats.frombytes(base64.b64decode(sample['data'],validate=True))
        if sys.byteorder!='little':floats.byteswap()
        if not all(map(math.isfinite,floats)):raise ValueError('Nonfinite sound')
        samples.append((sample['rate'],floats))
    events=0
    end=STEP*(stop-first)
    for event in sounds['events']:
        freq,sample=samples[event['id']]
        scale=event['rate']*freq/HZ
        start=round(event['ms']*HZ/1000)-first*STEP
        if scale<=0:raise ValueError('Invalid playback rate')
        gain=event['gain']
        for i in range(max(start,0),min(end,start+math.floor((len(sample)-1)/scale))):
            pos=(i-start)*scale
            n=int(pos)
            value=sample[n]+(sample[n+1]-sample[n])*(pos-n)
            ramp=min(1.,i/144,(end-1-i)/240)
            track[offset+i]+=gain*ramp*value
        events+=0<=start<end
    if not events:raise ValueError('Missing gameplay sounds for '+name)
    return events

def edit(base):
    count=sum(end-begin for key,begin,end in CUTS)
    assert count==660
    audio=[0.]*(count*STEP)
    segments=[]
    listing=[]
    for key,begin,end in CUTS:
        directory=base/key
        start=len(listing)
        events=effects(directory,key,begin,end,audio,start*STEP)
        for i in range(begin,end):
            file=directory/f'{i:04d}.jpg'
            if not file.is_file() or file.stat().st_size<4096:raise ValueError(file)
            listing.append(str(file.relative_to(base)))
        segments.append({'name':key,'firstFrame':start,'frames':end-begin,'effects':events})
    peak=max(map(abs,audio))
    if not peak:raise ValueError('Unexpected silence')
    factor=.86/peak
    samples=array.array('h',(round(x*factor*32767) for x in audio))
    if sys.byteorder!='little':samples.byteswap()
    with wave.open(str(base/'effects.wav'),'wb') as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(HZ)
        out.writeframes(samples.tobytes())
    (base/'frames.txt').write_text('\n'.join(listing)+'\n',encoding='utf8')
    rms=factor*math.sqrt(sum(x*x for x in audio)/len(audio))
    print(json.dumps({'frames':len(listing),'seconds':len(listing)/30,'rms':rms,
                      'gain':factor,'peak':.86,'segments':segments},indent=2))

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture',type=Path)
    edit(parser.parse_args().capture)
