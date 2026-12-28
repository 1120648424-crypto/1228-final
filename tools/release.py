"""Assemble a release candidate and check all duplicated web assets byte for byte.

The staging directory is private to this build. No upload, installation, launch
or modification to system settings is performed. On macOS the optional app is
a locally signed arm64 build, with no screenshot or debug instrumentation.
"""
import argparse
import importlib.util
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
PRODUCT='看台-观赛成品'
SOURCE='看台-观赛工程'
VISUALS=('entry.jpg','mobile-entry.jpg','lobby.jpg','channels.jpg','mobile-lobby.jpg','football.jpg','club.jpg','lights.jpg','mobile-seat.jpg',
         'wave.jpg','gags.jpg','voices.jpg','gesture.jpg','ticket.jpg','ticket.png')

def module(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py'))
    value=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value

package=module('package-runtime')
single=module('build-offline')
def equal(a,b):
    if not a.is_file() or not b.is_file() or package.hash_file(a)!=package.hash_file(b):
        raise ValueError(f'文件内容不一致 {a} / {b}')

def verify(target,mac):
    """Used again against the extracted product."""
    for path in ('看台.html','观赛指南.md','看台互动按键卡.pdf','THIRD-PARTY-NOTICES.txt'):
        equal(target/path,ROOT/path)
    equal(target/'从这里开始.html',HERE/'showroom/start.html')
    equal(target/'看台实机.mp4',HERE/'showroom/media/看台实机.mp4')
    equal(target/'预览/看台放映厅.png',ROOT/'blender/看台放映厅/看台放映厅.png')
    equal(target/'预览/stand.svg',ROOT/'dist/stand.svg')
    for name in VISUALS:equal(target/'预览'/name,HERE/'showroom/media'/name)
    members=list(package.runtime_members())
    with ZipFile(target/(package.NAME+'.zip')) as archive:
        if archive.testzip() or len(archive.infolist())!=len(members):raise ValueError('联机包文件不完整')
        for path in members:
            rel=path.relative_to(ROOT)
            arc=package.NAME+'/'+rel.as_posix()
            item=archive.getinfo(arc)
            if archive.read(item)!=path.read_bytes():raise ValueError('联机包版本不一致 '+str(rel))
            if path.suffix=='.command' and not(item.external_attr>>16)&0o111:raise ValueError('启动脚本缺少执行权限')
            if mac and (rel.parts[0]=='dist' or path.suffix=='.mjs' and path.name!='start-arena.mjs'):
                equal(target/'看台.app/Contents/Resources/Service'/rel,path)
    if mac:
        equal(target/'看台.app/Contents/Resources/Hall.html',target/'看台.html')
        equal(target/'看台.app/Contents/Resources/Service/launcher/controller.mjs',HERE/'stand-mac/controller.mjs')
        equal(target/'看台.app/Contents/Resources/Service/THIRD-PARTY-NOTICES.txt',ROOT/'THIRD-PARTY-NOTICES.txt')
        subprocess.run([sys.executable,'-B',HERE/'stand-mac/signature.py',target/'看台.app'],check=True)
    for path in target.rglob('*'):
        if path.is_symlink() or path.name.endswith('.blend1'):raise ValueError(path)
    print('观赛成品复核通过',len(members),'份联机文件及成品页面、导览、宣传素材'+('和 Mac 程序' if mac else ''))

def copy_file(src,target):
    if src.is_symlink() or not src.is_file():raise FileNotFoundError(src)
    target.parent.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(src,target)
    target.chmod(0o644)
    equal(src,target)

def assemble(out,mac):
    dest=out/PRODUCT
    target=out/(PRODUCT+'.zip')
    if dest.exists() or target.exists():raise FileExistsError('请为此版本指定一个尚未使用的成品位置')
    with TemporaryDirectory(prefix='grandstand-release-',dir=out) as temp:
        base=Path(temp)
        build=base/PRODUCT
        build.mkdir()
        single.build(output=build/'看台.html')
        # Keep just one generated offline document in the source project.
        if not single.OUTPUT.exists() or package.hash_file(build/'看台.html')!=package.hash_file(single.OUTPUT):
            copy_file(build/'看台.html',single.OUTPUT)
        for name in ('观赛指南.md','看台互动按键卡.pdf','THIRD-PARTY-NOTICES.txt'):copy_file(ROOT/name,build/name)
        copy_file(HERE/'showroom/start.html',build/'从这里开始.html')
        copy_file(HERE/'showroom/media/看台实机.mp4',build/'看台实机.mp4')
        copy_file(ROOT/'dist/stand.svg',build/'预览/stand.svg')
        copy_file(ROOT/'blender/看台放映厅/看台放映厅.png',build/'预览/看台放映厅.png')
        for name in VISUALS:copy_file(HERE/'showroom/media'/name,build/'预览'/name)
        runtime=base/'runtime'
        package.package(build/(package.NAME+'.zip'),runtime)
        if mac:
            subprocess.run([sys.executable,'-B',HERE/'stand-mac/build.py',runtime,build/'看台.app'],check=True)
        verify(build,mac)
        package.archive(build,base/target.name,PRODUCT)
        build.rename(dest)
        (base/target.name).rename(target)
    print('成品文件夹',dest)

def source(out):
    required=[ROOT/p for p in ('README.md','验收记录.md','blender/看台素材库/看台模型库.blend',
                       'blender/看台放映厅/看台放映厅.blend','blender/看台竞技场.blend',
                       'blender/stand-interior.blend','看台.html','tools/showroom/media/看台实机.mp4')]
    if not all(p.is_file() for p in required):raise ValueError('缺少工程说明、模型或演示文件')
    package.archive(ROOT,out/(SOURCE+'.zip'),SOURCE)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path,help='new staging folder, outside of the project or below build/')
    parser.add_argument('--web-only',action='store_true',help='omit the Mac launcher')
    mode=parser.add_mutually_exclusive_group()
    mode.add_argument('--project-only',action='store_true')
    mode.add_argument('--product-only',action='store_true')
    mode.add_argument('--check',action='store_true',help='only check an extracted product under output')
    args=parser.parse_args()
    out=args.output.resolve()
    if out==ROOT or (ROOT in out.parents and out.relative_to(ROOT).parts[0]!='build'):
        parser.error('输出目录应为工程外的独立目录或 build 下的目录')
    if args.check:
        verify(out/PRODUCT,not args.web_only)
        return
    if not args.project_only and not args.web_only and sys.platform!='darwin':
        parser.error('Mac 启动器需要 macOS 构建机。生成通用版请指定 --web-only。')
    out.mkdir(parents=True,exist_ok=True)
    if not args.project_only:assemble(out,not args.web_only)
    if not args.product_only:source(out)
if __name__=='__main__':main()

