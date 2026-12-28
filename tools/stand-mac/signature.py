"""Strict verification of a local Mac application, including file-provider locations.

The provider can stamp the outer folder of an .app with Finder's package bit.
Never edit metadata on the user's app. For that specific stamp, verify the
installed signature and strictly check a byte-identical temporary bundle.
"""
import filecmp
import node_runtime
from pathlib import Path
import shutil
import stat
import subprocess
from tempfile import TemporaryDirectory

CODESIGN='/usr/bin/codesign'
XATTR='/usr/bin/xattr'
BUNDLE_BIT=bytes(8)+b'\x20'+bytes(23)

def attributes(path):
    return set(subprocess.check_output([XATTR,str(path)],text=True).splitlines())

def package_marker(app):
    tags=attributes(app)
    if not {'com.apple.fileprovider.fpfs#P','com.apple.FinderInfo'}<=tags:return False
    if 'com.apple.ResourceFork' in tags:return False
    value=subprocess.check_output([XATTR,'-px','com.apple.FinderInfo',str(app)],text=True)
    return bytes.fromhex(value)==BUNDLE_BIT

def verify(app):
    app=Path(app).absolute()
    if app.is_symlink() or not app.is_dir():raise ValueError('Expected an application directory')
    node_runtime.check(app/'Contents',sign=True)
    def strict(path):
        return [CODESIGN,'--verify','--strict','--deep',str(path)]
    test=subprocess.run(strict(app),stderr=subprocess.PIPE,text=True)
    if test.returncode==0:return 'strict'
    if not package_marker(app):
        raise ValueError('Mac application verification failed: '+test.stderr.strip())
    subprocess.run([CODESIGN,'--verify',str(app)],check=True)
    # The export contains exactly the directories, ordinary files and modes
    # below the app root. Disallow links, forks and nested Finder metadata.
    with TemporaryDirectory(prefix='grandstand-signature-') as temp:
        clean=Path(temp)/app.name
        clean.mkdir()
        for source in sorted(app.rglob('*')):
            mode=source.lstat().st_mode
            if not (stat.S_ISREG(mode) or stat.S_ISDIR(mode)):
                raise ValueError('Unexpected item in Mac app: '+str(source))
            if {'com.apple.ResourceFork','com.apple.FinderInfo'} & attributes(source):
                raise ValueError('Unexpected attached data inside Mac app: '+str(source))
            dest=clean/source.relative_to(app)
            if stat.S_ISDIR(mode):
                dest.mkdir()
            else:
                shutil.copyfile(source,dest)
                if not filecmp.cmp(source,dest,shallow=False):raise ValueError('Mac file changed during verification')
            dest.chmod(stat.S_IMODE(mode))
        subprocess.run(strict(clean),check=True)
    return 'file-provider package marker, verified original and strict byte copy'

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('app',type=Path)
    print(verify(parser.parse_args().app))

