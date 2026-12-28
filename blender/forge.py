"""Blender mesh library for Grandstand. Input in metres, +Y up, +Z toward the viewer.
Run with Blender's Python module: python blender/forge.py hall [sports characters plaza]
Each asset becomes one editable Blender collection and one indexed web mesh.
"""
from __future__ import annotations
import base64
import importlib
import json
import math
from pathlib import Path
import struct
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector

if __name__ == '__main__':
    sys.modules['forge'] = sys.modules[__name__]
HERE = Path(__file__).resolve().parent
OUT = HERE.parent / 'dist' / 'blender'
SUITES = ('hall', 'sports', 'characters', 'plaza')
INTERIOR = 'stand-interior'
AXES = Matrix.Rotation(math.pi/2, 3, 'X')
INV = AXES.transposed()
assets = {}
materials = {}


def linear(k):
    t = k/255
    return t/12.92 if t <= .04045 else ((t+.055)/1.055)**2.4


def material(spec):
    if not isinstance(spec, (tuple, list)):
        spec = ('', spec)
    key, value = spec
    if isinstance(value, str):
        value = int(value.lstrip('#'), 16)
    if (key, value) not in materials:
        rgb = [linear((value >> i) & 255) for i in (16, 8, 0)]
        mat = bpy.data.materials.new(f'{key or "Base"} · {value:06X}')
        mat.diffuse_color = (*rgb, 1.)
        mat['slot'], mat['rgb'] = key, value
        p = mat.node_tree.nodes.get('Principled BSDF')
        p.inputs['Base Color'].default_value = (*rgb, 1.)
        p.inputs['Roughness'].default_value = .50
        if key.startswith('glow'):
            p.inputs['Emission Color'].default_value = (*rgb, 1.)
            p.inputs['Emission Strength'].default_value = 2.
        materials[key, value] = mat
    return materials[key, value]


def transform(obj, pos=(0,0,0), rot=(0,0,0)):
    m = Matrix.Identity(3)
    for angle, axis in zip(rot, 'XYZ'):
        if angle:
            m = m @ Matrix.Rotation(angle, 3, axis)
    obj.rotation_euler = (AXES @ m @ INV).to_euler()
    obj.location = AXES @ Vector(pos)
    return obj


class Asset:
    def __init__(self, name):
        if name in assets:
            raise ValueError('Asset already registered: '+name)
        self.name = name
        self.collection = bpy.data.collections.new(name)
        self.collection['asset_name'] = name
        bpy.context.scene.collection.children.link(self.collection)
        assets[name] = self

    def mesh(self,c,verts,faces,smooth=False):
        geo = bpy.data.meshes.new(self.name)
        geo.from_pydata([(x,-z,y) for x,y,z in verts], [], [tuple(f) for f in faces])
        geo.validate()
        if not geo.polygons:
            raise ValueError(f'No faces in {self.name}')
        geo.update()
        if smooth:
            for poly in geo.polygons:
                poly.use_smooth = True
        obj = bpy.data.objects.new(self.name,geo)
        self.collection.objects.link(obj)
        geo.materials.append(material(c))
        return obj

    def box(self,c,x,y,z,w,h,d,bevel=0,seg=1,rot=(0,0,0)):
        vertices = [(i*w/2, j*h/2, k*d/2) for k in (-1,1) for j in (-1,1) for i in (-1,1)]
        faces = [(0,2,3,1),(4,5,7,6),(0,1,5,4),(2,6,7,3),(0,4,6,2),(1,3,7,5)]
        obj = self.mesh(c,vertices,faces)
        if bevel > 0:
            bm = bmesh.new()
            bm.from_mesh(obj.data)
            bmesh.ops.bevel(bm,geom=list(bm.edges),offset=min(bevel,min(w,h,d)*.495),
                            segments=seg,profile=.5,affect='EDGES',clamp_overlap=True)
            bm.to_mesh(obj.data)
            bm.free()
            obj.data.update()
        return transform(obj,(x,y,z),rot)

    def loft(self,c,sections,n=12,power=1,caps=True):
        """(y, x radius, z radius, optional z offset, optional x offset) from low to high."""
        def curve(v):
            return math.copysign(abs(v)**power,v)
        verts, faces, rows = [], [], []
        for row in sections:
            y,rx,rz,cz,cx = (*row,0.,0.)[:5]
            if max(abs(rx),abs(rz))<1e-7:
                rows.append([len(verts)]*n)
                verts.append((cx,y,cz))
            else:
                rows.append(list(range(len(verts),len(verts)+n)))
                for i in range(n):
                    t=math.tau*i/n
                    verts.append((cx+rx*curve(math.cos(t)),y,cz+rz*curve(math.sin(t))))
        for prev,cur in zip(rows,rows[1:]):
            for i in range(n):
                f=tuple(dict.fromkeys((prev[i-1],cur[i-1],cur[i],prev[i])))
                if len(f)>2:
                    faces.append(f)
        side_count=len(faces)
        if caps:
            if len(set(rows[0]))>=3: faces.append(rows[0])
            if len(set(rows[-1]))>=3: faces.append(rows[-1][::-1])
        obj=self.mesh(c,verts,faces,True)
        for p in list(obj.data.polygons)[side_count:]:
            p.use_smooth=False
        return obj

    def cyl(self,c,x,y,z,r,h,n=12,rt=None,rot=(0,0,0)):
        rt=r if rt is None else rt
        return transform(self.loft(c,[(-h/2,r,r),(h/2,rt,rt)],n),(x,y,z),rot)

    def ellipsoid(self,c,x,y,z,rx,ry,rz,n=12,rings=8,rot=(0,0,0)):
        profile=[]
        for j in range(rings+1):
            a=math.pi*j/rings
            profile.append((-math.cos(a)*ry,rx*math.sin(a),rz*math.sin(a)))
        return transform(self.loft(c,profile,n,caps=False),(x,y,z),rot)

    def bar(self,c,p0,p1,r,n=8):
        a,b=Vector(p0),Vector(p1)
        if (b-a).length<1e-7:raise ValueError('zero length bar')
        obj=self.cyl(c,*((a+b)*.5),r,(b-a).length,n)
        obj.rotation_euler=Vector((0,0,1)).rotation_difference(AXES@(b-a).normalized()).to_euler()
        return obj

    def tube(self,c,points,r,n=6,closed=False):
        path=[Vector(p) for p in points]
        if closed and (path[0]-path[-1]).length<1e-6:path.pop()
        verts=[];faces=[]
        u=None
        for k,p in enumerate(path):
            prev=path[k-1] if k or closed else p
            nxt=path[(k+1)%len(path)] if k+1<len(path) or closed else p
            t=((p-prev).normalized()+(nxt-p).normalized()).normalized()
            if u is None:u=t.orthogonal().normalized()
            else:u=(u-t*t.dot(u)).normalized()
            if not u.length:u=t.orthogonal().normalized()
            v=t.cross(u).normalized()
            for i in range(n):
                a=i*math.tau/n
                verts.append(p+r*(u*math.cos(a)+v*math.sin(a)))
        for k in range(len(path) if closed else len(path)-1):
            j=(k+1)%len(path)
            for i in range(n):
                f=(i+1)%n
                faces.append((k*n+i,k*n+f,j*n+f,j*n+i))
        if not closed:
            faces += [list(reversed(range(n))),list(range(len(verts)-n,len(verts)))]
        return self.mesh(c,verts,faces,True)


def finish_id(mat):
    """The web palette uses the unlinked Principled Base Color for artist edits."""
    if mat is None:
        return ['',0xffffff]
    node=next((n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED'),None) if mat.node_tree else None
    color=node.inputs['Base Color'] if node else None
    if color and color.is_linked:
        raise ValueError('Bake a solid Base Color before exporting '+mat.name)
    channels=(color.default_value if color else mat.diffuse_color)[:3]
    rgb=0
    for v in channels:
        v=max(0.,min(1.,v))
        value=12.92*v if v<=.0031308 else 1.055*v**(1/2.4)-.055
        rgb=(rgb<<8)|round(value*255)
    return [mat.get('slot',''),rgb]


def pack(group):
    """Quantize evaluated Blender corners, preserving split normals, hard edges and paint slots."""
    positions, records, indices, palette = [],[],[],[]
    depsgraph=bpy.context.evaluated_depsgraph_get()
    finishes={}
    for item in group.all_objects:
        if item.type!='MESH':continue
        obj=item.evaluated_get(depsgraph)
        me=obj.to_mesh()
        m=obj.matrix_world
        nm=INV @ m.to_3x3().inverted_safe().transposed()
        flip=m.to_3x3().determinant()<0
        start=len(positions)
        positions.extend(INV @ (m @ v.co) for v in me.vertices)
        me.calc_loop_triangles()
        normals=me.corner_normals
        for tri in me.loop_triangles:
            mat=me.materials[tri.material_index] if tri.material_index < len(me.materials) else None
            if mat not in finishes: finishes[mat]=finish_id(mat)
            key=finishes[mat]
            if key not in palette:palette.append(key)
            ci=palette.index(key)
            for li in (tri.loops[::-1] if flip else tri.loops):
                p=start+me.loops[li].vertex_index
                norm=(nm@normals[li].vector).normalized()
                if not norm.length:norm=(nm@tri.normal).normalized()
                records.append((p,*[round(q*127) for q in norm],ci))
        obj.to_mesh_clear()
    if not records:
        raise ValueError(f'集合「{group.name}」缺少可导出的网格面，请将实例转成真实网格并放在该组定位父级下。')
    step=max(abs(f) for p in positions for f in p)/32760
    if not step or len(palette)>256:raise ValueError(group.name)
    raw=bytearray()
    lookup={}
    for vid,i,j,k,slot in records:
        vertex=(*[round(q/step) for q in positions[vid]],i,j,k,slot)
        if vertex not in lookup:
            lookup[vertex]=len(lookup)
            raw+=struct.pack('<hhhbbbB',*vertex)
        indices.append(lookup[vertex])
    if len(lookup)>65535:raise ValueError('split large asset '+group.name)
    raw+=struct.pack('<%dH'%len(indices),*indices)
    print(f'  {group.name:25} {len(indices)//3:5} tris  {len(lookup):5} verts   {len(raw):6} B')
    return [len(lookup),step,palette,base64.b64encode(raw).decode('ascii')]


def write_module(suite,groups):
    OUT.mkdir(exist_ok=True,parents=True)
    result={name:pack(group) for name,group in groups.items()}
    path=OUT/(suite+'.mjs')
    tmp=path.with_suffix('.tmp')
    tmp.write_text('// Generated by Blender / blender/forge.py — positions, corner normals, finish IDs, indices.\nexport default '+
                   json.dumps(result,ensure_ascii=False,separators=(',',':'))+';\n',
                   encoding='utf-8',newline='\n')
    tmp.replace(path)
    print(path.name, path.stat().st_size, 'bytes,',len(result),'assets')


def build(suite):
    if suite not in SUITES:raise ValueError(suite)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version=0
    assets.clear();materials.clear()
    importlib.import_module(suite).build()
    bpy.context.view_layer.update()
    write_module(suite,{name:a.collection for name,a in assets.items()})


def from_blend(path,suites=None):
    # Do not execute saved scripts. Only the source asset collections belong
    # in the running game. Snapshots, lenses and lighting are for art direction.
    bpy.ops.wm.open_mainfile(filepath=str(path.resolve()),load_ui=False,use_scripts=False)
    scenes=[s for s in bpy.data.scenes if s.get('library_scene')]
    if not scenes:
        raise ValueError('未找到场景 90「建模库」。单独拖入模型的场景或放映厅展示稿不含导出清单。'
                         '请打开「看台素材库/看台模型库.blend」，另存副本，在场景 90 的对应集合内编辑，'
                         '再导出该副本。单独修改五组放映厅配件时请用 sync.py --interior 指定配件工程。')
    if len(scenes)!=1:
        raise ValueError('找到多个建模库，请在待导出的副本中保留一个场景 90「建模库」。')
    scene=scenes[0]
    # A unified catalog carries its own auditorium. Look for both the order
    # and the collections, so damaged metadata cannot trigger a silent fallback.
    if suites is None:
        combined=('asset_order_'+INTERIOR in scene or
                  any(c.get('suite')==INTERIOR for c in scene.collection.children_recursive))
        suites=(*SUITES,INTERIOR) if combined else SUITES
    suites=tuple(suites)
    bpy.context.window.scene=scene
    for obj in scene.objects:
        if obj.get('layout_origin'):
            obj.matrix_basis=Matrix.Identity(4)
    bpy.context.view_layer.update()
    for suite in suites:
        groups={}
        for group in scene.collection.children_recursive:
            if group.get('suite')!=suite:continue
            name=group.get('asset_name')
            if not name:
                raise ValueError(f'集合「{group.name}」缺少 asset_name，请保留原有资产属性。')
            if name in groups:raise ValueError(f'多个集合使用了相同的 asset_name「{name}」。')
            groups[name]=group
        try:
            order=json.loads(scene['asset_order_'+suite])
        except (KeyError,TypeError,ValueError) as exc:
            raise ValueError(f'场景 90 缺少有效的 asset_order_{suite}，请从原始工程恢复该清单。') from exc
        if (not isinstance(order,list) or not order or not all(isinstance(k,str) for k in order)
                or len(order)!=len(groups) or set(groups)!=set(order)):
            raise ValueError(f'场景 90 的 {suite} 组与清单不符，请检查集合及其 asset_name 和 suite。')
        write_module(suite,{key:groups[key] for key in order})
    return suites


if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--blend',type=Path,help='Use the editable asset library in an exported studio file.')
    parser.add_argument('--out',type=Path,default=OUT,help='Directory for web modules')
    parser.add_argument('suites',nargs='*')
    args=parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else None)
    choices=(*SUITES,INTERIOR) if args.blend else SUITES
    if not all(s in choices for s in args.suites):parser.error('Choose from '+', '.join(choices))
    OUT=args.out
    if args.blend:
        from_blend(args.blend,args.suites or None)
    else:
        for name in args.suites or SUITES:build(name)
