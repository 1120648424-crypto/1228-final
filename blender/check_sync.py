"""Round-trip both library formats in an isolated project. Requires Python with bpy.
From the project root use python -B blender/check_sync.py, or pass this file to
Blender's --background --factory-startup --disable-autoexec --python option.
The checks run in a private directory without rendering or network access.
"""
import base64
import gzip
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

import bpy

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = '统一库 副本.blend'
EDITED = '我的看台.blend'
FITTINGS = '独立配件.blend'
PAGE = Path('看台.html')
PARTS = Path('dist/blender')


def fixture(root):
    # Copy only the local files used by the exporter and standalone builder.
    shutil.copytree(ROOT/'dist', root/'dist')
    for folder, names in [
        ('blender', ['sync.py', 'forge.py', 'stand-interior.py', '看台竞技场.blend',
                     'stand-interior.blend', '导出到游戏.command']),
        ('tools', ['build-offline.py', 'offline-loader.js', 'offline-room.js',
                   'offline-pause.js', 'offline-style.css']),
        ('', ['fan-room.mjs', 'court-session.mjs', 'room-play.mjs'])
    ]:
        (root/folder).mkdir(exist_ok=True)
        for name in names:
            shutil.copy(ROOT/folder/name, root/folder/name)
    shutil.copyfile(ROOT/'blender/看台素材库/看台模型库.blend', root/LIBRARY)


def save(path):
    bpy.ops.wm.save_as_mainfile(filepath=str(path),copy=True,compress=True,relative_remap=False)


def make_edits(root):
    bpy.ops.wm.open_mainfile(filepath=str(root/LIBRARY),load_ui=False,use_scripts=False)
    groups={c['asset_name']:c for c in bpy.data.collections if c.asset_data}
    assert len(groups)==52
    def mesh(name):
        return next(o.data for o in groups[name].objects if o.type=='MESH')
    for name in ('orangeJacket','standSeat'):
        data=mesh(name)
        data.vertices[0].co.x+=.026
        paint=data.materials[0].copy()
        paint['slot']=''
        bsdf=next(n for n in paint.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
        bsdf.inputs['Base Color'].default_value=(1.,0.,1.,1.)
        data.materials[0]=paint
        data.update()
    mesh('standArray').materials.clear()
    save(root/EDITED)
    scene=next(s for s in bpy.data.scenes if s.get('library_scene'))
    del scene['asset_order_stand-interior']
    save(root/'缺配件清单.blend')

    bpy.ops.wm.read_factory_settings(use_empty=True)
    save(root/'空白.blend')
    with bpy.data.libraries.load(str(root/LIBRARY),assets_only=True,link=False) as (src,dst):
        dst.collections=[next(n for n in src.collections if n.endswith('standSeat'))]
    item=bpy.data.objects.new('拖入的座椅',None)
    item.instance_type='COLLECTION'
    item.instance_collection=dst.collections[0]
    bpy.context.scene.collection.objects.link(item)
    save(root/'仅拖入座椅.blend')


def snapshot(root):
    return {p.relative_to(root):p.read_bytes() for p in [*(root/PARTS).glob('*.mjs'),root/PAGE]}


def payload(blob):
    return json.loads(blob.split(b'export default ',1)[1].strip().removesuffix(b';'))


def positions(asset):
    count,step,_,encoded=asset
    raw=base64.b64decode(encoded)
    # Six coordinate bytes per ten-byte vertex. Ignore normals and paint IDs.
    return step,{raw[i:i+6] for i in range(0,count*10,10)}


def validate_page(files):
    marker=b"const bytes=decodeBase64('"
    assert files[PAGE].count(marker)==1, "请确认离线页使用本版模块加载器"
    packed=files[PAGE].split(marker,1)[1].split(b"')",1)[0]
    code=json.loads(gzip.decompress(base64.b64decode(packed)))
    modules={k:v.encode() for k,v in code.items() if k.startswith('dist/blender/')}
    assert len(modules)==5
    assert modules=={k.as_posix():data for k,data in files.items() if k!=PAGE}


def check(root):
    backup=root/'blender/回写备份'
    def run(*args, error=None):
        # A desktop Blender process can run the same test without a second
        # Python installation. Its bundled standalone interpreter lacks bpy.
        if bpy.app.binary_path:
            command=[bpy.app.binary_path,'--background','--factory-startup','--offline-mode',
                     '--disable-autoexec','--python-exit-code','1','--python','blender/sync.py','--']
        else:
            command=[sys.executable,'-B','blender/sync.py']
        job=subprocess.run([*command,*args],cwd=root,
                           env={**os.environ,'PYTHONIOENCODING':'utf-8'},
                           stdout=subprocess.PIPE,stderr=subprocess.STDOUT,encoding='utf-8',timeout=120)
        if error:
            assert job.returncode and error in job.stdout, job.stdout
        else:
            assert job.returncode==0,job.stdout

    shipped={p.name:p.read_bytes() for p in (root/PARTS).glob('*.mjs')}
    run()
    before=snapshot(root)
    validate_page(before)
    assert shipped=={k.name:v for k,v in before.items() if k!=PAGE}
    run('--check')
    (root/'blender/stand-interior.blend').rename(root/FITTINGS)
    run(LIBRARY,'--check')  # A complete catalog needs no separate fittings.
    run(EDITED,'--check',error='需要更新')
    assert before==snapshot(root)
    previous=set(backup.iterdir())
    run(EDITED)
    after=snapshot(root)
    validate_page(after)
    changes={k:v for k,v in before.items() if v!=after[k]}
    assert set(changes)=={PAGE,PARTS/'characters.mjs',PARTS/'stand-interior.mjs'}
    archive,=set(backup.iterdir())-previous
    assert {p.relative_to(archive):p.read_bytes() for p in archive.rglob('*') if p.is_file()}==changes
    for file,key in [('characters','orangeJacket'),('stand-interior','standSeat')]:
        path=PARTS/(file+'.mjs')
        old,new=payload(before[path])[key],payload(after[path])[key]
        assert positions(old)!=positions(new) and ['',0xff00ff] in new[2]
    assert ['',0xffffff] in payload(after[PARTS/'stand-interior.mjs'])['standArray'][2]
    run(EDITED,'--check')
    run(EDITED,'--interior',FITTINGS)
    override=snapshot(root)
    validate_page(override)
    assert override[PARTS/'stand-interior.mjs']==before[PARTS/'stand-interior.mjs']
    assert override[PARTS/'characters.mjs']==after[PARTS/'characters.mjs']
    prior=set(backup.iterdir())
    for name in ('空白.blend','仅拖入座椅.blend'):
        run(name,error='未找到场景 90')
    run('缺配件清单.blend',error='asset_order_stand-interior')
    run('缺配件清单.blend','--interior',FITTINGS,'--check')
    assert snapshot(root)==override and set(backup.iterdir())==prior
    assert not list(root.glob('.arena-export-*'))
    print('通过 47+5、统一库 52、网格和配色、无材质、独立配件优先、单文件同步、备份与空工程检查。')


if __name__=='__main__':
    with TemporaryDirectory(prefix='stand-sync-') as folder:
        project=Path(folder).resolve()
        fixture(project)
        make_edits(project)
        check(project)
