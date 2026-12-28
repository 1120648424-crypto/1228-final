"""Stage and verify the browser / local-room distribution. No npm or Blender needed."""
import argparse
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED, ZIP_STORED
import hashlib
import json
import re
import os
import shutil
import stat

ROOT=Path(__file__).resolve().parents[1]
NAME='看台-联机版'
HOST_FILES=(
    'arena-build.mjs','broadcasts.mjs','companion-keychain.mjs','companion-local.mjs',
    'companion-server.mjs','companion-windows.mjs','court-session.mjs','deepseek.mjs',
    'fan-room.mjs','live.mjs','room-play.mjs','server.mjs','static-media.mjs','reel-service.mjs','reel-editor.mjs',
    'venue-rooms.mjs','stand-lan.mjs','stand-guide.mjs','start-arena.mjs','打开看台.command','打开看台.cmd',
    'THIRD-PARTY-NOTICES.txt','观赛指南.md'
)
STATIC={
    'index.html','package.json','stand.svg','assets/arena.mp4','assets/poster.jpg','assets/welcome.mp4','assets/welcome.jpg',
    'assets/river.mp4','assets/river.jpg',
    'assets/basketball.jpg','assets/football.jpg','assets/venue-credits.txt',
    'assets/voices/challenger.mp3','assets/voices/chaotianmen.mp3','assets/voices/kangkang-lets-go.mp3',
    'assets/voices/kskbl.mp3','assets/voices/mountains.mp3','assets/voices/niko-champion.mp3',
    'assets/voices/no-cheat.mp3','assets/voices/peers.mp3','assets/voices/robot-12.mp3',
    'assets/voices/robot-15.mp3','assets/voices/robot-26.mp3','assets/voices/robot-29.mp3',
    'assets/voices/robot-34.mp3','assets/voices/robot-38.mp3','assets/voices/robot-47.mp3',
    'assets/voices/robot-51.mp3','assets/voices/robot-6.mp3','assets/voices/robot-7.mp3',
    'assets/voices/shanghai-major.mp3','assets/voices/we-are-falcons.mp3','assets/voices/winner.mp3',
    'assets/voices/zdjd.mp3','assets/voices/sources.txt',
    'vendor/three-LICENSE','vendor/hls-LICENSE','vendor/three.js','vendor/utils.js',
    'vendor/css3d.js','vendor/hls.min.js'
}

def crest_paths():
    source=(ROOT/'dist/kit-logo-files.mjs').read_text(encoding='utf-8')
    names=set(json.loads(source.split('=',1)[-1].strip().rstrip(';')).values())
    if len(names)!=105 or any(not re.fullmatch(r'[a-zA-Z0-9_.-]+\.png',n) for n in names):
        raise ValueError('Invalid crest list')
    return {'assets/crests/'+n for n in names | {'kit-sources.json','sources.json'}}

STATIC.update(crest_paths())

def runtime_members():
    for name in HOST_FILES:yield ROOT/name
    static=set()
    for path in sorted((ROOT/'dist').rglob('*')):
        rel=path.relative_to(ROOT/'dist')
        if any(part.startswith('.') for part in rel.parts): continue
        if path.is_symlink():raise ValueError('Symlink: '+str(path))
        if path.is_dir():continue
        if rel.as_posix() in STATIC:
            static.add(rel.as_posix())
        elif (len(rel.parts)==1 and rel.suffix in ('.js','.css','.mjs')) or (rel.parent==Path('blender') and rel.suffix=='.mjs'):
            pass
        else:
            raise ValueError('Unrecognised runtime asset: '+rel.as_posix())
        yield path
    if static!=STATIC:raise FileNotFoundError(sorted(STATIC-static))

def hash_file(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for data in iter(lambda:f.read(1024*1024),b''):h.update(data)
    return h.hexdigest()

def stage(target):
    members=list(runtime_members())
    target.mkdir(parents=True,exist_ok=True)
    if any(target.iterdir()):raise ValueError('请选择空的运行目录')
    for path in members:
        if path.is_symlink() or not path.is_file() or ROOT not in path.resolve().parents:
            raise ValueError(path)
        rel=path.relative_to(ROOT)
        dest=target/rel
        dest.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(path,dest)
        dest.chmod(0o755 if path.suffix=='.command' else 0o644)
        if hash_file(path)!=hash_file(dest):raise ValueError(rel)
    files={p.relative_to(target) for p in target.rglob('*') if p.is_file()}
    if len(files)!=len(members):raise ValueError('File count changed.')
    for rel in files:
        if rel.suffix not in ('.mjs','.js','.html'):continue
        if rel.parent.as_posix()=='dist/vendor':continue
        for name in re.findall(r'''(?:from\s*|import\s*\(\s*|import\s*)['"](\.{1,2}/[-\w./]+\.(?:js|mjs))['"]''',(target/rel).read_text(encoding='utf-8')):
            other=(target/rel.parent/name).resolve()
            if not other.is_file() or target.resolve() not in other.parents:raise ValueError(f'{rel} → {name}')
    print('运行目录',target,'文件',len(members))
    return len(members)

def ship_files(root):
    for file in sorted(root.rglob('*')):
        rel=file.relative_to(root)
        if any(p.startswith('.') and p not in ('.gitattributes','.gitignore') or
               p in ('build','Thumbs.db','__pycache__','node_modules','回写备份') for p in rel.parts):continue
        if file.is_symlink():raise ValueError('禁止打包外部链接 '+str(rel))
        if file.is_file() and not re.search(r'\.(?:log|tmp|pyc|blend[0-9]+)$',rel.name):yield file

def archive(root,target,name,*,files=None):
    root=root.resolve()
    target=target.absolute()
    if target.suffix.lower()!='.zip' or root in target.resolve().parents and 'build' not in target.relative_to(root).parts:raise ValueError('压缩包应放在源目录以外或 build 目录内')
    if Path(name).name!=name or name.startswith('.'):raise ValueError(name)
    target.parent.mkdir(parents=True,exist_ok=True)
    members=list(ship_files(root) if files is None else files)
    paths={}
    with TemporaryDirectory(dir=target.parent) as temp:
        output=Path(temp)/'archive.zip'
        with ZipFile(output,'w',ZIP_DEFLATED,compresslevel=7) as z:
            for path in members:
                if path.is_symlink() or not path.is_file():raise ValueError(path)
                rel=path.resolve().relative_to(root)
                entry=name+'/'+rel.as_posix()
                if entry in paths:raise ValueError('duplicate '+entry)
                info=ZipInfo(entry,(2026,12,27,0,0,0))
                info.create_system=3
                mode=0o755 if path.stat().st_mode&0o111 else 0o644
                info.external_attr=(stat.S_IFREG|mode)<<16
                info.compress_type=ZIP_STORED if path.suffix in ('.mp4','.zip','.png','.jpg') else ZIP_DEFLATED
                z.writestr(info,path.read_bytes())
                paths[entry]=path
        with ZipFile(output) as z:
            if len(paths)!=len(z.infolist()) or z.testzip():raise ValueError('Invalid ZIP.')
            for arc,path in paths.items():
                if hashlib.sha256(z.read(arc)).hexdigest()!=hash_file(path):raise ValueError(arc+' changed')
                if bool((z.getinfo(arc).external_attr>>16)&0o111)!=bool(path.stat().st_mode&0o111):raise ValueError(arc+' permissions')
        os.replace(output,target)
    print(target.name,len(paths),'files',round(target.stat().st_size/1024**2,2),'MiB',hash_file(target))
    return target

def package(target,folder=None):
    target=target.resolve()
    if ROOT/'dist' in target.parents or target.suffix.lower()!='.zip':raise ValueError('请选择 dist 以外的 ZIP 路径')
    target.parent.mkdir(parents=True,exist_ok=True)
    with TemporaryDirectory(dir=target.parent) as tmp:
        staged=folder.resolve() if folder else Path(tmp)/'runtime'
        stage(staged)
        return archive(staged,target,NAME)

if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('target',nargs='?',type=Path,default=ROOT/'build'/f'{NAME}.zip')
    cli.add_argument('--folder',type=Path,help='also keep an uncompressed runtime in this empty directory')
    args=cli.parse_args()
    package(args.target,args.folder)
