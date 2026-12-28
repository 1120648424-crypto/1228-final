"""Build and verify a self-contained, draggable Blender asset catalog.

From the project root, with Blender 5.3.1's Python module:
    python -B blender/library.py [new_directory] [--source base.blend] [--interior hall.blend]
The same arguments can follow -- in a background Blender invocation.
"""
import argparse
from collections import Counter
import json
from math import radians
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from uuid import uuid5, NAMESPACE_URL

import bpy
from mathutils import Matrix, Vector
import numpy as np

HERE = Path(__file__).resolve().parent
BASE = dict(hall=7, sports=8, characters=20, plaza=12)
SUITE = 'stand-interior'
CATALOGS = {'hall': '01 观赛厅', 'sports': '02 竞技场', 'characters': '03 人物与训练',
            'plaza': '04 球迷广场', SUITE: '05 放映厅配件'}
# The views of the two chairs show the upholstered front and the rear trim.
FITTINGS = {
    'standSeat': ('包厢座椅 · 近景', 154),
    'standSeatLOD': ('包厢座椅 · 远景', -24),
    'standCanopy': ('弧顶灯肋', -59),
    'standArray': ('线阵音箱', -30),
    'standCoffer': ('嵌槽灯带', -20),
}
PREFIX = '看台竞技场'
STEM = '看台模型库.blend'


def catalog_id(key):
    return str(uuid5(NAMESPACE_URL, 'urn:grandstand:assets:' + key))


def catalog_text():
    header = ['# Blender Asset Catalog Definition File', 'VERSION 1', '',
              f'{catalog_id("root")}:{PREFIX}:{PREFIX}']
    for key, name in CATALOGS.items():
        header.append(f'{catalog_id(key)}:{PREFIX}/{name}:{name}')
    return '\n'.join(header) + '\n'


def bounds(points):
    points = list(points)
    if not points:
        raise ValueError('集合没有可用的网格')
    return tuple(Vector([op(p[i] for p in points) for i in range(3)]) for op in (min, max))


def local_fittings(library, path):
    # Link first, then make local. Direct append leaves a persistent library
    # source path on every imported mesh and material, even in an offline file.
    bpy.context.window.scene = library
    folder = bpy.data.collections.new('05 · 放映厅配件')
    folder.color_tag = 'COLOR_02'
    library.collection.children.link(folder)
    with bpy.data.libraries.load(str(path), link=True) as (available, selected):
        if not set(FITTINGS) <= set(available.collections) or available.libraries:
            raise ValueError('请选择含有五组本地放映厅配件的工程')
        selected.collections = list(FITTINGS)
    for c in selected.collections:
        folder.children.link(c)
    bpy.context.view_layer.update()
    bpy.ops.object.make_local(type='ALL')
    if any(item.library for item in bpy.data.all_ids):
        raise ValueError('仍有外部关联的模型或材质')
    for lib in list(bpy.data.libraries):
        bpy.data.libraries.remove(lib)

    # A separate plinth fits the free strip between the original two boards.
    support = next(o for o in library.collection.objects if o.type == 'MESH')
    mesh = bpy.data.meshes.new('放映厅配件 · 展板')
    mesh.from_pydata([(-15,-3.85,-.045), (15,-3.85,-.045),
                      (15,-.15,-.045), (-15,-.15,-.045)], [], [(0,1,2,3)])
    mesh.materials.append(support.data.materials[0])
    board = bpy.data.objects.new(mesh.name, mesh)
    board.hide_select = True
    library.collection.objects.link(board)
    library['asset_order_'+SUITE] = json.dumps(list(FITTINGS))
    models = []
    for key, (label, angle) in FITTINGS.items():
        col = folder.children[key]
        anchors = [o for o in col.objects if o.get('stand_anchor')]
        if col.get('asset_name') != key or len(anchors) != 1:
            raise ValueError('请检查配件名及定位父级 '+key)
        origin = anchors[0]
        if any(o.parent != origin for o in col.objects if o.type == 'MESH'):
            raise ValueError('配件网格应放在定位父级下 '+key)
        origin.matrix_basis = Matrix.Identity(4)
        origin.name = '定位 · '+key
        origin['layout_origin'] = True
        origin.hide_select = True
        origin.empty_display_type = 'PLAIN_AXES'
        origin.empty_display_size = .1
        col.name, col['suite'] = f'{label} · {key}', SUITE
        col.asset_mark()
        info = col.asset_data
        info.description = f'看台 · 放映厅配件 / {label} · {key}'
        for tag in ('Grandstand','观赛厅','放映厅配件',label,key):
            info.tags.new(tag)
        models.append((col, origin, angle))
    bpy.context.view_layer.update()
    for i, (col, origin, angle) in enumerate(models):
        low, high = bounds(obj.matrix_world @ Vector(pt) for obj in col.objects
                           if obj.type == 'MESH' for pt in obj.bound_box)
        origin.location = ((i-2)*6, -2-(low.y+high.y)/2, -low.z)
        # Subtract the complete display transform when instancing. In
        # particular the exhibition rotation of standSeat is not baked in.
        col.instance_offset = origin.location
    bpy.context.view_layer.update()
    return models


def extend_index(index, models, work):
    """Add one row in the original orthographic grid. Keep all 47 old cards."""
    bpy.context.window.scene = index
    objects, labels = index.collection.children[:2]
    cam = index.camera
    axes = cam.matrix_world.to_3x3()
    center = cam.location.copy()
    # Use the existing card stock and unlit lettering so that both rows
    # and their thumbnails share the studio's colour management and lighting.
    card = next(o for o in labels.objects if o.type == 'MESH' and len(o.data.vertices) == 4)
    texts = {o.data.body:o for o in labels.objects if o.type == 'FONT'}
    white = texts['GRANDSTAND'].data.materials[0]
    orange = texts['12'].data.materials[0]
    badge = texts['BLENDER  /  47']
    badge.data.body = 'BLENDER  /  52'
    badge.name = badge.data.name = '标注 · '+badge.data.body
    y = 3.5*3.2
    captions = []

    def place(name, data, x, dy, z):
        obj = bpy.data.objects.new(name, data)
        labels.objects.link(obj)
        obj.location = axes @ Vector((x,y+dy,z))
        obj.rotation_euler = cam.rotation_euler
        obj.visible_shadow = False
        return obj

    def tile(x, width=3.13):
        obj = place('展卡', card.data, x, 0, -1.9)
        obj.scale.x = width/3.13

    def text(x, dy, caption, size, color, align='CENTER'):
        data = bpy.data.curves.new(caption,'FONT')
        data.body, data.align_x, data.align_y, data.size = caption, align, 'CENTER', size
        data.materials.append(color)
        captions.append(place('标注 · '+caption, data, x, dy, 1.65))

    bar = next(o for o in labels.objects if o.type == 'MESH' and o.data.materials[0] == orange)
    for j, (col, origin, angle) in enumerate(models):
        x, number, key = (j-3.5)*3.2, 48+j, col['asset_name']
        tile(x)
        place('识别条',bar.data,x-1.135,1.39,1.60)
        text(x-1.39,1.19,str(number),.224,orange,'LEFT')
        text(x,-1.252,key,.231,white)
        rot = Matrix.Rotation(radians(angle),3,'Z')
        project = axes.transposed() @ rot
        lo, hi = bounds(project @ (obj.matrix_world @ v.co - col.instance_offset)
                        for obj in col.objects if obj.type == 'MESH' for v in obj.data.vertices)
        scale = min(k/max(.001,d) for k,d in zip((2.24,2.02,2.60),hi-lo))
        inst = bpy.data.objects.new(f'{number:02d}  ·  {key}', None)
        objects.objects.link(inst)
        inst.instance_type, inst.instance_collection = 'COLLECTION', col
        inst.empty_display_size = min(.1,.1/scale)
        inst.location = axes @ (Vector((x,y+.09,0))-(hi+lo)*(.5*scale))
        inst.scale = (scale,)*3
        inst.rotation_euler = rot.to_euler()
    tile(8,9.53)
    text(8,.73,'G R A N D S T A N D    /    05',.255,orange)
    text(8,.02,'AUDITORIUM',.79,white)
    text(8,-.77,'48 - 52     /     SEATS     +     SOUND     +     LIGHT',.225,orange)

    # Render only the five new assets. The crop uses the very same 256 px
    # pitch as the studio index, and excludes the labels and tile borders.
    r = index.render
    r.resolution_x, r.resolution_y = 256*len(models), 256
    r.resolution_percentage = 100
    cam.data.ortho_scale = len(models)*3.2
    cam.location = center + axes @ Vector((-4.8,y,0))
    samples = index.cycles.samples
    index.cycles.samples = 12
    for item in captions:
        item.hide_render = True
    bpy.ops.render.render(scene=index.name)
    for item in captions:
        item.hide_render = False
    strip = str(work/'auditorium.png')
    bpy.data.images['Render Result'].save_render(filepath=strip,scene=index)
    raster = bpy.data.images.load(strip)
    pixels = np.empty(r.resolution_x*r.resolution_y*4,dtype='f4')
    raster.pixels.foreach_get(pixels)
    bpy.data.images.remove(raster)
    img = pixels.reshape((256,-1,4))
    rgb = img[:,:,:3]
    rgb[:] = np.where(rgb<=.0031308,12.92*rgb,1.055*np.maximum(0,rgb)**(1/2.4)-.055)
    for j,(col,_,_) in enumerate(models):
        thumb = col.preview_ensure()
        thumb.image_size = (192,192)
        thumb.image_pixels_float = img[39:231,j*256+32:j*256+224].copy().ravel()
    cam.location = center + axes @ Vector((0,1.6,0))
    cam.data.ortho_scale = 8*3.2
    r.resolution_x, r.resolution_y = 8*256, 7*256
    index.cycles.samples = samples
    bpy.context.view_layer.update()


def load_library(source, interior, work):
    # Start with the two editable studio scenes. Only the in-memory copy
    # changes. Never execute embedded scripts or load another project's UI.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.open_mainfile(filepath=str(source),load_ui=False,use_scripts=False)
    index = next(s for s in bpy.data.scenes if s.get('arena_scene') == 'index')
    library = next(s for s in bpy.data.scenes if s.get('library_scene'))
    bpy.context.window.scene = index
    for scene in list(bpy.data.scenes):
        if scene not in (library,index):
            bpy.data.scenes.remove(scene)
    for text in list(bpy.data.texts):
        bpy.data.texts.remove(text)
    bpy.data.orphans_purge(do_recursive=True)
    groups = [c for c in library.collection.children_recursive if c.get('asset_name')]
    if Counter(c.get('suite') for c in groups) != Counter(BASE):
        raise ValueError('请检查原工程的四个分类和 47 组资产')
    models = local_fittings(library, interior)
    extend_index(index, models, work)
    groups.extend(c for c,_,_ in models)
    for c in groups:
        if not c.asset_data or not c.preview or tuple(c.preview.image_size) != (192,192):
            raise ValueError('缺少资产标记或缩略图 '+c.name)
        c.asset_data.catalog_id = catalog_id(c['suite'])
    for screen in bpy.data.screens:
        for area in screen.areas:
            for pane in area.spaces:
                if pane.type == 'FILE_BROWSER' and pane.browse_mode == 'FILES' and pane.params:
                    # Blender serializes the full directory buffer, including
                    # trailing bytes after a shorter replacement string.
                    pane.params.directory = b'/' * len(pane.params.directory)
                    pane.params.directory = b'//'
            if area.type != 'VIEW_3D':
                continue
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.region_3d.view_perspective = 'CAMERA'
            space.region_3d.view_camera_zoom = 4
            space.shading.type = 'MATERIAL'
            space.shading.color_type = 'MATERIAL'
            space.shading.use_scene_world = True
            space.shading.use_scene_lights = True
            space.clip_start, space.clip_end = .035, 400
    return {c.name:c.asset_data.catalog_id for c in groups}


def verify(path, expected):
    # Reopen the file before appending anything. Blender's own later append
    # operation records local provenance on the newly created instances.
    bpy.ops.wm.open_mainfile(filepath=str(path),load_ui=True,use_scripts=False)
    if (bpy.data.libraries or bpy.utils.blend_paths(absolute=False, packed=True)
            or any(item.library_weak_reference for item in bpy.data.all_ids)):
        raise ValueError('素材库含有外部文件路径')
    index = next(s for s in bpy.data.scenes if s.get('arena_scene') == 'index')
    placed = {o.instance_collection.name for o in index.objects if o.instance_collection}
    if len(bpy.data.scenes) != 2 or len(expected) != 52 or placed != set(expected):
        raise ValueError('图鉴应当包含全部 52 组模型')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    with bpy.data.libraries.load(str(path), link=False, assets_only=True) as (available, selected):
        if set(available.collections) != set(expected) or available.libraries:
            raise ValueError('导出的模型清单与工程不一致')
        selected.collections = list(available.collections)
    for i,c in enumerate(selected.collections):
        if not c or not c.asset_data or c.asset_data.catalog_id != expected[c.name]:
            raise ValueError('模型缺少目录索引')
        if not c.preview or tuple(c.preview.image_size) != (192,192):
            raise ValueError('模型缺少预览 '+c.name)
        rgb = np.asarray(c.preview.image_pixels_float[:],dtype='f4').reshape(-1,4)[:,:3]
        if not np.isfinite(rgb).all() or np.max(rgb.std(axis=0)) < .008:
            raise ValueError('模型缩略图空白 '+c.name)
        anchors = [o for o in c.objects if o.get('layout_origin')]
        if len(anchors) != 1 or (anchors[0].location-c.instance_offset).length > .0001:
            raise ValueError('模型定位偏移 '+c.name)
        obj = bpy.data.objects.new(c.name,None)
        obj.instance_type = 'COLLECTION'
        obj.instance_collection = c
        obj.location = ((i%8)*12,(i//8)*12,0)
        bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.update()
    visible = set()
    for instance in bpy.context.evaluated_depsgraph_get().object_instances:
        if instance.is_instance and instance.object.type == 'MESH' and instance.parent:
            visible.add(instance.parent.original.name)
    if visible != set(expected):
        raise ValueError('部分模型未能实例化 '+str(set(expected)-visible))
    print(f'独立文件无外部路径，已在空白工程验证 {len(visible)} 组模型与 192 × 192 预览。')


def build(source, target, interior=HERE/'stand-interior.blend'):
    if target.exists():
        raise FileExistsError('请选择新目录，保留已有素材库 '+str(target))
    target.parent.mkdir(parents=True,exist_ok=True)
    with TemporaryDirectory(dir=target.parent) as work:
        stage = Path(work)/target.name
        stage.mkdir()
        expected = load_library(source, interior, Path(work))
        path = stage/STEM
        bpy.ops.wm.save_as_mainfile(filepath=str(path),compress=True,relative_remap=False,copy=True)
        (stage/'blender_assets.cats.txt').write_text(catalog_text(),encoding='utf-8')
        verify(path, expected)
        stage.rename(target)
    print('已保存',target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination', nargs='?', type=Path, default=HERE.parent/'build'/'看台素材库')
    parser.add_argument('--source', type=Path, default=HERE/'看台竞技场.blend')
    parser.add_argument('--interior', type=Path, default=HERE/'stand-interior.blend')
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else None)
    build(args.source.resolve(),args.destination.resolve(),args.interior.resolve())
