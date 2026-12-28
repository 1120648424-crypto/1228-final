"""Verify a studio file with Blender, optionally render each scene with its saved camera.
python blender/check_studio.py Arena.blend [--render /tmp/contact --width 640 --samples 6]
Or: Blender -b --factory-startup -noaudio --python-exit-code 1 -P blender/check_studio.py -- Arena.blend
"""
import argparse
import sys
from pathlib import Path
import json
import math

import bpy


def verify():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('path',type=Path)
    cli.add_argument('--render',type=Path)
    cli.add_argument('--width',type=int,default=720)
    cli.add_argument('--samples',type=int,default=8)
    cli.add_argument('--only',nargs='+')
    args=cli.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else None)
    bpy.ops.wm.open_mainfile(filepath=str(args.path.resolve()),load_ui=False,use_scripts=False)
    files=[im for im in bpy.data.images if im.source=='FILE']
    assert all(im.packed_file and im.packed_file.size>0 and im.size[0]>0 for im in files)
    assert not bpy.data.libraries
    assert len(bpy.data.scenes)==23
    lib=next(s for s in bpy.data.scenes if s.get('library_scene'))
    groups=[c for c in lib.collection.children_recursive if c.get('asset_name')]
    expected={key for kind in ('hall','sports','characters','plaza') for key in json.loads(lib['asset_order_'+kind])}
    assert len(groups)==len(expected)==47
    assert {c['asset_name'] for c in groups}==expected
    assert all(c.preview and tuple(c.preview.image_size)==(192,192) for c in groups)
    assert all(c.asset_data and any(o.type=='MESH' for o in c.objects) for c in groups)
    for mesh in bpy.data.meshes:
        assert len(mesh.vertices)>0 and len(mesh.polygons)>0, mesh.name
    print('Checked',len(bpy.data.scenes),'scenes,',len(groups),'assets,',len(bpy.data.meshes),'meshes,',
          len(files),'packed textures, no linked libraries.',flush=True)
    if args.render:args.render.mkdir(parents=True,exist_ok=True)
    for scene in sorted(bpy.data.scenes,key=lambda s:s.name):
        key=scene.get('arena_scene','library')
        assert scene.camera and len(scene.objects)>1
        assert all(math.isfinite(x) for o in scene.objects for v in o.matrix_world for x in v)
        if key.endswith('16') or key.endswith('6') and not key.startswith('room'):
            expected_seats=16 if key.endswith('16') else 6
            assert sum(obj.instance_type=='COLLECTION' for obj in scene.objects)==expected_seats
        if not args.render or args.only and key not in args.only:continue
        scene.render.resolution_y=round(args.width*scene.render.resolution_y/scene.render.resolution_x)
        scene.render.resolution_x=args.width
        scene.cycles.samples=args.samples
        scene.render.filepath=str(args.render.resolve()/(key+'.png'))
        bpy.context.window.scene=scene
        bpy.ops.render.render(write_still=True,scene=scene.name)
        assert Path(scene.render.filepath).stat().st_size>500
        print('Rendered',key,flush=True)


if __name__=='__main__':verify()
