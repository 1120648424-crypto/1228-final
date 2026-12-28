"""Cut a 36s demo score from the 24s original opening mix. No network."""
from pathlib import Path
from tempfile import TemporaryDirectory
from array import array
import argparse
import subprocess
import sys
import wave

RATE=48000
SOURCE=Path(__file__).resolve().parents[1]/'reel'/'Stands.m4a'

def arrange(stereo):
    if sys.byteorder!='little':stereo.byteswap()
    assert len(stereo)==RATE*24*2
    mono=array('h',((a+b)//2 for a,b in zip(stereo[::2],stereo[1::2])))
    # Introduce the opening hit, repeat the eight-bar crowd build, then
    # reserve the brass finale for the ticket. Do not capture private chat.
    edit=array('h')
    for start,end in [(0,16),(4,24)]:
        part=mono[start*RATE:end*RATE]
        for i in range(240):
            part[i]=round(part[i]*i/240)
            part[-1-i]=round(part[-1-i]*i/240)
        edit.extend(part)
    points=[(0,.92),(2.25,.92),(3.05,.76),(9.5,.76),(10,.88),(14.75,.88),(15.9,.72),
            (19.5,.76),(20.25,.89),(24.2,.94),(25.8,.8),(27.75,.76),(28.25,.91),(34.65,.9),(36,0)]
    for ((ta,a),(tb,b)) in zip(points,points[1:]):
        lo=round(ta*RATE);hi=round(tb*RATE)
        for i in range(lo,hi):
            edit[i]=round(edit[i]*(a+(b-a)*(i-lo)/(hi-lo)))
    if sys.byteorder!='little':edit.byteswap()
    return edit.tobytes()

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('output',type=Path)
    target=cli.parse_args().output
    if target.exists() or target.suffix.lower()!='.wav':cli.error('请选择新的 WAV 输出路径')
    with TemporaryDirectory() as folder:
        decoded=Path(folder)/'mix.wav'
        subprocess.run(['/usr/bin/afconvert','-f','WAVE','-d','LEI16',SOURCE,decoded],check=True)
        with wave.open(str(decoded),'rb') as f:
            assert (f.getframerate(),f.getsampwidth(),f.getnchannels(),f.getnframes())==(RATE,2,2,24*RATE)
            pcm=arrange(array('h',f.readframes(24*RATE)))
        assert len(pcm)==36*RATE*2
        with wave.open(str(target),'wb') as f:
            f.setparams((1,2,RATE,0,'NONE','not compressed'))
            f.writeframes(pcm)

if __name__=='__main__':main()
