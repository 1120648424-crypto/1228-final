"""Build a self-contained Mac launcher from an already assembled web runtime."""
import argparse
import os
from pathlib import Path
import plistlib
import re
import shutil
import stat
import sys
import subprocess
from tempfile import TemporaryDirectory

from signature import verify
import node_runtime

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def stage(runtime, service):
    if runtime.is_symlink() or not runtime.is_dir():
        raise ValueError('请指定完整的运行目录')
    runtime = runtime.resolve(strict=True)
    assets = runtime/'dist'
    required = ['server.mjs', 'arena-build.mjs', 'dist/index.html',
                'dist/stand.svg', 'dist/assets/arena.mp4']
    if assets.is_symlink() or any(not (runtime/name).is_file() for name in required):
        raise ValueError('运行目录中缺少服务、页面、图标或内置节目')
    paths = [p for p in runtime.glob('*.mjs') if p.name != 'start-arena.mjs']
    paths += [p for p in assets.rglob('*') if not any(
        part.startswith('.') or part in ('__pycache__', 'node_modules', 'Thumbs.db')
        for part in p.relative_to(runtime).parts)]
    paths += [p for p in runtime.iterdir() if p.name in ('THIRD-PARTY-NOTICES.txt','LICENSE','LICENSE.txt')]
    for path in sorted(paths):
        mode = path.lstat().st_mode
        if stat.S_ISDIR(mode):
            continue
        if not stat.S_ISREG(mode):
            raise ValueError('运行文件必须是普通文件，不接受符号链接')
        target = service/path.relative_to(runtime)
        target.parent.mkdir(exist_ok=True,parents=True)
        shutil.copyfile(path,target)
    if 'STAND_MANAGED' not in (service/'server.mjs').read_text(encoding='utf-8'):
        raise ValueError('请用当前观赛工程生成运行目录，旧版服务缺少启动器所需的监听控制。')
    bridge = service/'launcher'
    bridge.mkdir()
    if (service/'stand-lan.mjs').read_bytes()!=(ROOT/'stand-lan.mjs').read_bytes():
        raise ValueError('同网分享模块与启动器不匹配')
    shutil.copyfile(HERE/'controller.mjs',bridge/'controller.mjs')


def build(runtime, destination, preview):
    target = destination.absolute()
    if target.suffix != '.app' or target.exists() or target.is_symlink():
        raise ValueError('请指定一个尚不存在的 .app 输出路径')
    if (runtime/'dist').resolve() in target.resolve().parents:
        raise ValueError('请在页面资源目录外生成应用')
    ident = os.environ.get('STAND_BUNDLE_ID','games.grandstand.stand')
    version = os.environ.get('STAND_VERSION','1.0.0')
    number = os.environ.get('STAND_BUILD','1')
    if not (re.fullmatch(r'[a-zA-Z][a-zA-Z0-9-]*(\.[a-zA-Z0-9-]+)+',ident)
            and re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+',version)
            and re.fullmatch(r'[1-9][0-9]*',number)):
        raise ValueError('请检查 STAND_BUNDLE_ID、STAND_VERSION 或 STAND_BUILD')
    if preview:
        ident += '.preview'
    target.parent.mkdir(parents=True,exist_ok=True)
    with TemporaryDirectory(prefix='stand-build-') as temporary:
        work = Path(temporary)
        app = work/'Stand.app'
        contents = app/'Contents'
        resources = contents/'Resources'
        tools = contents/'MacOS'
        tools.mkdir(parents=True)
        service = resources/'Service'
        stage(runtime,service)
        node_runtime.install(contents)
        # The same app can open an embedded local theatre without Node.
        # Build it from our source only if the staged web files match exactly.
        embedded=resources/'Hall.html'
        for file in (service/'dist').rglob('*'):
            if file.is_file() and (ROOT/file.relative_to(service)).read_bytes()!=file.read_bytes():
                raise ValueError('网站与单文件版来源不一致，请重新打包运行目录。')
        for module in ('fan-room.mjs','court-session.mjs','room-play.mjs'):
            if (service/module).read_bytes()!=(ROOT/module).read_bytes():
                raise ValueError('房间脚本版本不一致，请重新打包运行目录。')
        subprocess.run([sys.executable,'-B',ROOT/'tools/build-offline.py','--output',embedded],check=True)
        info = dict(CFBundleName='看台', CFBundleDisplayName='看台',
                    CFBundleIdentifier=ident, CFBundlePackageType='APPL', CFBundleExecutable='Stand',
                    CFBundleShortVersionString=version, CFBundleVersion=number,
                    CFBundleIconFile='Stand.icns', CFBundleDevelopmentRegion='zh_CN',
                    LSMinimumSystemVersion='14.0', LSApplicationCategoryType='public.app-category.entertainment',
                    NSHighResolutionCapable=True, NSPrincipalClass='NSApplication',
                    NSLocalNetworkUsageDescription='仅当你选择开启同网分享时，允许同一 Wi-Fi 下的朋友打开看台。')
        (contents/'Info.plist').write_bytes(plistlib.dumps(info))
        subprocess.run(['/usr/bin/plutil','-lint',contents/'Info.plist'],check=True)
        cache = Path(os.environ.get('STAND_SWIFT_CACHE',work/'cache'))
        cache.mkdir(parents=True,exist_ok=True)
        compiler = ['/usr/bin/xcrun','--sdk','macosx','swiftc','-swift-version','5',
                    '-target','arm64-apple-macosx14.0','-module-cache-path',cache]
        sources = [HERE/name for name in ('App.swift','Service.swift','Panel.swift')]
        if preview:
            sources += ['-D','STAND_PREVIEW',ROOT/'tests/stand-mac-preview.swift']
        subprocess.run([*compiler,'-parse-as-library','-O','-whole-module-optimization',
                        *sources,'-framework','AppKit','-framework','SwiftUI',
                        '-framework','SystemConfiguration','-framework','CoreImage',
                        '-o',tools/'Stand'],check=True)
        icons = work/'Stand.iconset'
        icons.mkdir()
        subprocess.run([*compiler,HERE/'Icon.swift','-framework','AppKit','-o',work/'Icon'],check=True)
        subprocess.run([work/'Icon',service/'dist/stand.svg',icons],check=True)
        subprocess.run(['/usr/bin/iconutil','--convert','icns',icons,'--output',resources/'Stand.icns'],check=True)
        subprocess.run(['/usr/bin/codesign','--force','--sign','-','--timestamp=none',app],check=True)
        subprocess.run(['/usr/bin/codesign','--verify','--deep','--strict',app],check=True)
        if target.exists() or target.is_symlink():
            raise FileExistsError(target)
        shutil.move(str(app),target)
    print('签名检查', verify(target), 'Node.js',node_runtime.check(target/'Contents',sign=True))
    print(target)


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('runtime', type=Path)
    cli.add_argument('destination', type=Path)
    cli.add_argument('--preview',action='store_true',help='Include offscreen test-only screenshot support')
    args = cli.parse_args()
    build(args.runtime,args.destination,args.preview)
