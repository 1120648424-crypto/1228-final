"""Reproduce the signed arm64 runtime from the two original wheel files.

Only the binary and its complete notices are redistributed. Rebuilding the
app normally uses the checked-in archive and requires no Python packages.
"""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import stat
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

HERE=Path(__file__).resolve().parent
VERSION='26.15.1'
ARCHIVE=HERE/'vendor'/('node-v'+VERSION+'-darwin-arm64.zip')
# Original macOS arm64 files, Playwright 1.66.1 wheel, driver/{node,LICENSE}.
# Recheck the vendor signing identity and both wheel RECORD entries when updating.
PINS={
    'node':'7bc30ef77e903a8c55b5a37593066215598f18069d0f054d4b90db5011749470',
    'LICENSE':'1566d3e45ef9276ddbf693d9eb7e4fa60d25261c13f9feebb800158294d88cc8',
}
DEST={'node':'Helpers/node','LICENSE':'Resources/Node-LICENSE.txt'}

def pinned(path,name):
    path=Path(path)
    if path.is_symlink() or not path.is_file():raise ValueError(str(path))
    checksum=hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):checksum.update(chunk)
    if checksum.hexdigest()!=PINS[name]:
        raise ValueError('Node.js 源文件与记录摘要不一致 '+name)

def verify_vendor(binary):
    subprocess.run(['/usr/bin/codesign','--verify','--strict','-R=identifier "node" and anchor apple generic and certificate leaf[subject.OU] = "HX7739G8FX"',binary],check=True)

def check(contents,sign=False):
    for name,path in DEST.items():pinned(contents/path,name)
    binary=contents/DEST['node']
    if not os.access(binary,os.X_OK):raise ValueError('内置运行组件缺少执行权限')
    if sign:verify_vendor(binary)
    return VERSION

def install(contents):
    with ZipFile(ARCHIVE) as zipfile:
        if sorted(zipfile.namelist())!=sorted(PINS):raise ValueError('内置运行组件清单错误')
        for name,path in DEST.items():
            entry=zipfile.getinfo(name)
            if entry.file_size>200*1024**2:raise ValueError('文件超出预期大小')
            dest=contents/path
            dest.parent.mkdir(parents=True,exist_ok=True)
            with zipfile.open(entry) as original,dest.open('xb') as f:
                shutil.copyfileobj(original,f,1024*1024)
            dest.chmod(0o755 if name=='node' else 0o644)
    check(contents,sign=True)

def pack(driver,destination):
    if destination.exists():raise FileExistsError(destination)
    destination.parent.mkdir(parents=True,exist_ok=True)
    for name in PINS:pinned(driver/name,name)
    verify_vendor(driver/'node')
    with TemporaryDirectory(dir=destination.parent) as where:
        payload=Path(where)/'original.zip'
        with ZipFile(payload,'w',compression=ZIP_DEFLATED,compresslevel=7) as z:
            for name in PINS:
                info=ZipInfo(name,(2026,12,17,0,0,0))
                info.create_system=3
                info.external_attr=(stat.S_IFREG|(0o755 if name=='node' else 0o644))<<16
                info.compress_type=ZIP_DEFLATED
                with (driver/name).open('rb') as src,z.open(info,'w') as entry:
                    shutil.copyfileobj(src,entry,1024*1024)
        with ZipFile(payload) as z:
            for name in PINS:
                if hashlib.sha256(z.read(name)).hexdigest()!=PINS[name]:raise ValueError(name)
        payload.rename(destination)
    print('原版 Node.js',VERSION,destination.name,'%.2f MiB'%(destination.stat().st_size/1024**2))

if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('driver',type=Path,help='Original Playwright 1.66.1 arm64 driver directory')
    cli.add_argument('--output',type=Path,default=ARCHIVE)
    args=cli.parse_args()
    pack(args.driver,args.output)
