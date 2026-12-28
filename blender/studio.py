"""Build an editable, self-contained Blender project from the game and the source library.
Usage: python blender/studio.py /path/to/frames /path/to/Arena.blend [--preview /path/to/preview.png]
"""
import argparse
import base64
import hashlib
import importlib
import json
import math
from pathlib import Path
import tempfile

import bpy
import numpy as np
from mathutils import Matrix, Vector
import forge

NAMES={'hall':'观赛厅', 'sports':'竞技场', 'characters':'人物与训练', 'plaza':'球迷广场'}
ORDER=['esports16','basketball16','football16','esports6','basketball6','football6',
       'courtBasketball','courtFootball','cage','shoot','kick','plaza',*[f'room{i}' for i in range(9)]]
LABELS={
 'hall':'近景座椅 远景座椅 壁灯 过道灯 桁架 射灯 双开门',
 'sports':'足球 篮球 球鞋 篮架 门柱 角旗 观众坐姿 观众站姿',
 'characters':'眼睛 眉毛 鞋面 手掌 展台 阿橙头部 阿橙眼睛 阿橙微笑 阿橙外套 阿橙手臂 阿橙脚掌 阿橙尾巴 拳套 护柱 八角笼灯架 训练灯 门将 门将手臂 篮板 训练球门',
 'plaza':'地图足球 地图篮球 领奖台 更衣柜 高脚凳 酒瓶 球衣 奖杯 沙发 茶几 电竞椅 柔光箱'}
AXIS=forge.AXES.to_4x4()
IMAGES={}
PAINTS={}


def add_object(col,name,data=None):
    o=bpy.data.objects.new(name,data)
    col.objects.link(o)
    return o


def subfolder(col,name,color):
    c=bpy.data.collections.new(name)
    c.color_tag='COLOR_%02d'%color
    col.children.link(c)
    return c


def aim(o,target):
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()


def camera(scene,col,settings):
    lens=bpy.data.cameras.new('主镜头 · '+scene.name)
    obj=add_object(col,'视角 · '+scene.name,lens)
    obj.matrix_world=axis_matrix(settings['world'])
    lens.clip_start=.045
    lens.clip_end=400
    lens.passepartout_alpha=1.
    if settings['width']:
        lens.type='ORTHO'
        lens.ortho_scale=settings['width']
    else:
        lens.sensor_fit='HORIZONTAL'
        lens.lens=lens.sensor_width/(2*settings['aspect']*math.tan(math.radians(settings['fov']/2)))
    lens.display_size=.3
    scene.camera=obj
    return obj


def light(col,name,pos,color,power,size,target=(0,0,0),sun=False):
    lamp=bpy.data.lights.new(name,'SUN' if sun else 'AREA')
    lamp.energy=power
    if sun: lamp.angle=.28
    else: lamp.size=size
    lamp.color=color
    o=add_object(col,name,lamp)
    o.location=pos
    aim(o,target)
    return o


def configure(scene,aspect,kind):
    scene.render.engine='CYCLES'
    scene.cycles.samples=32
    scene.cycles.use_denoising=True
    scene.cycles.preview_samples=10
    scene.cycles.max_bounces=4
    scene.cycles.diffuse_bounces=2
    scene.cycles.glossy_bounces=2
    scene.cycles.sample_clamp_indirect=4.
    scene.cycles.transparent_max_bounces=5
    scene.render.resolution_x=1920 if aspect>1.5 else 1536
    scene.render.resolution_y=round(scene.render.resolution_x/aspect)
    scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG'
    scene.render.image_settings.color_mode='RGB'
    scene.render.filepath='//renders/'+scene.name+'.png'
    scene.unit_settings.system='METRIC'
    scene.view_settings.view_transform='Standard'
    scene.view_settings.exposure=-.2
    sky=bpy.data.worlds.new('环境 · '+scene.name)
    scene.world=sky
    n=sky.node_tree.nodes.get('Background')
    if kind=='hall':
        n.inputs[0].default_value=(.21,.245,.39,1.)
        n.inputs[1].default_value=.24
    else:
        # Separate the stage background from the ambient fill.
        n.inputs[0].default_value=(.78,.85,1.,1.)
        n.inputs[1].default_value=.5 if kind!='practice' else .34
        out=sky.node_tree.nodes.get('World Output')
        path=sky.node_tree.nodes.new('ShaderNodeLightPath')
        mix=sky.node_tree.nodes.new('ShaderNodeMixShader')
        back=sky.node_tree.nodes.new('ShaderNodeBackground')
        back.inputs[0].default_value=(.006,.012,.025,1.)
        sky.node_tree.links.new(path.outputs['Is Camera Ray'],mix.inputs[0])
        sky.node_tree.links.new(n.outputs[0],mix.inputs[1])
        sky.node_tree.links.new(back.outputs[0],mix.inputs[2])
        sky.node_tree.links.new(mix.outputs[0],out.inputs[0])
        n.location=(-380,80);path.location=(-380,470);back.location=(-380,-100);mix.location=(-40,100);out.location=(220,80)


def bake_library(scene):
    scene.name='90 · 建模库 / EDIT'
    scene['library_scene']=True
    configure(scene,16/9,'library')
    bpy.context.window.scene=scene
    for j,suite in enumerate(forge.SUITES):
        folder=subfolder(scene.collection,'%02d · '%(j+1)+NAMES[suite],(4,2,5,3)[j])
        old=set(forge.assets)
        importlib.import_module(suite).build()
        names=[k for k in forge.assets if k not in old]
        scene['asset_order_'+suite]=json.dumps(names)
        bpy.context.view_layer.update()
        for i,(key,label) in enumerate(zip(names,LABELS[suite].split(),strict=True)):
            c=forge.assets[key].collection
            c['suite']=suite
            c.name=f'{label} · {key}'
            folder.children.link(c)
            scene.collection.children.unlink(c)
            corners=[o.matrix_world@Vector(pt) for o in c.objects for pt in o.bound_box]
            lo=min(p.z for p in corners)
            # All web coordinates remain local to the display origin.
            # Resetting these parents at export avoids float drift.
            x=(i%5-2)*7.2+(-19 if j%2==0 else 19)
            y=(8 if j<2 else -8)-5.25*(i//5)
            origin=add_object(c,'定位 · '+key)
            origin['layout_origin']=True
            origin.empty_display_type='PLAIN_AXES'
            origin.empty_display_size=.1
            origin.hide_select=True
            for o in c.objects:
                if o!=origin:o.parent=origin
            origin.location=(x,y,-lo)
            c.instance_offset=origin.location
            c.asset_mark()
            info=c.asset_data
            info.description=f'看台竞技场 · {NAMES[suite]} / {label} · {key}'
            for tag in ['Grandstand',NAMES[suite],label]:info.tags.new(tag)
    for j in [0,1]:
        floor=add_object(scene.collection,'展板 · '+str(j),bpy.data.meshes.new('展板'))
        y=6 if not j else -15
        floor.data.from_pydata([(-37,y-6-5*j,-.045),(37,y-6-5*j,-.045),(37,y+6+5*j,-.045),(-37,y+6+5*j,-.045)],[],[(0,1,2,3)])
        floor.data.materials.append(forge.material(0x253753))
        floor.hide_select=True
    light(scene.collection,'漫射日光',(-6,-5,10),(1.,.94,.86),2.5,0,sun=True)
    cam=add_object(scene.collection,'模型库全景',bpy.data.cameras.new('模型库'))
    cam.location=(0,-46,63)
    aim(cam,(0,-7,0));cam.data.type='ORTHO';cam.data.ortho_scale=81
    scene.camera=cam
    print('Library:',len(forge.assets),'editable assets',flush=True)


def contact_sheet(folder):
    """Colour-coded asset index and embedded Asset Browser previews.
    The camera and gallery cards are independent of the real-scale originals.
    """
    scene=bpy.data.scenes.new('80 · 资产索引 / INDEX')
    scene['arena_scene']='index'
    configure(scene,4/3,'library')
    scene.cycles.samples=8
    # One square per asset, last square is the maker's mark.
    folder3d=subfolder(scene.collection,'01 · 按资产名查找',4)
    labels=subfolder(scene.collection,'02 · 编号与名称',5)
    lights=subfolder(scene.collection,'03 · 摄影棚',2)
    labels.hide_select=True
    tilt=Matrix.Rotation(math.radians(66),3,'X')
    cam=add_object(lights,'索引总览',bpy.data.cameras.new('图鉴'))
    cam.rotation_euler=tilt.to_euler()
    cam.location=tilt@Vector((0,0,40))
    cam.data.type='ORTHO';cam.data.ortho_scale=8*3.2
    scene.camera=cam
    light(lights,'主光',(-5,-8,11),(.97,.98,1.),2.4,0,sun=True)
    light(lights,'轮廓光',(6,8,10),(.69,.83,1.),1.32,0,sun=True)
    def print_mat(color):
        return surface('索引 · '+str(color),{'color':tuple(forge.linear(color>>b&255) for b in [16,8,0]),'unlit':True},None)
    paper=print_mat(0x203047)
    letters=print_mat(0xeff7ff)
    tints=[print_mat(k) for k in (0x52d9ff,0xff9965,0xb99aff,0x54e3bf)]
    def rect(x,y,z,width,height,mat):
        me=bpy.data.meshes.new('展卡')
        me.from_pydata([(width*i*.5,height*j*.5,0) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]],[],[(0,1,2,3)])
        me.materials.append(mat)
        o=add_object(labels,'展卡',me)
        o.location=tilt@Vector((x,y,z));o.rotation_euler=tilt.to_euler()
        o.visible_shadow=False
    def caption(x,y,txt,size,mat,align='CENTER'):
        data=bpy.data.curves.new(txt,'FONT')
        data.body=txt;data.align_x=align;data.align_y='CENTER';data.size=size
        data.materials.append(mat)
        o=add_object(labels,'标注 · '+txt,data)
        o.location=tilt@Vector((x,y,1.65));o.rotation_euler=tilt.to_euler()
        o.visible_shadow=False
    for i in range(48):
        x=(i%8-3.5)*3.2;y=(2.5-i//8)*3.2
        rect(x,y,-1.9,3.13,3.13,paper)
        if i==47:
            caption(x,y+.41,'GRANDSTAND',.331,letters)
            caption(x,y-.05,'BLENDER  /  47',.242,tints[0])
            caption(x,y-.64,'ASSET  INDEX',.161,tints[3])
            continue
        key,source=list(forge.assets.items())[i]
        col=source.collection
        accent=tints[forge.SUITES.index(col['suite'])]
        angle=(154 if key.startswith('clubSeat') else
              5 if key in ['orangeEyes','orangeSmile','supporterBrow','supporterEye'] else -23)
        rot=Matrix.Rotation(math.radians(angle),3,'Z')
        # Offset is zero in the source frame; display transforms never change the web size.
        points=[tilt.transposed()@rot@(o.matrix_basis@v.co) for o in col.objects if o.type=='MESH' for v in o.data.vertices]
        hi=Vector([max(p[n] for p in points) for n in range(3)])
        lo=Vector([min(p[n] for p in points) for n in range(3)])
        size=hi-lo
        scale=min(2.45/max(size.x,.001),2.07/max(size.y,.001),2.34/max(size.z,.001))
        inst=add_object(folder3d,'%02d  ·  %s'%(i+1,key))
        inst.instance_type='COLLECTION';inst.instance_collection=col
        inst.empty_display_size=min(.1,.1/scale)
        inst.location=tilt@(Vector((x,y+.09,0))-(hi+lo)*(.5*scale))
        inst.scale=(scale,)*3
        inst.rotation_euler=rot.to_euler()
        rect(x-1.135,y+1.39,1.6,.55,.038,accent)
        caption(x-1.39,y+1.19,'%02d'%(i+1),.224,accent,'LEFT')
        caption(x,y-1.252,key,.231,letters)
    scene.render.resolution_x=2048;scene.render.resolution_y=1536
    bpy.context.window.scene=scene
    scene.render.filepath=str(folder/'index.png')
    bpy.ops.render.render(write_still=True,scene=scene.name)
    raster=bpy.data.images.load(scene.render.filepath)
    pixels=np.empty(2048*1536*4,dtype='f4');raster.pixels.foreach_get(pixels)
    img=pixels.reshape((1536,2048,4))
    img[:,:,:3]=np.where(img[:,:,:3]<=.0031308,12.92*img[:,:,:3],1.055*np.maximum(0,img[:,:,:3])**(1/2.4)-.055)
    for i,asset in enumerate(forge.assets.values()):
        y,x=(5-i//8)*256,i%8*256
        # Leave the model prominent when the asset browser scales to a 96 px tile.
        cut=img[y+36:y+228,x+32:x+224,:]
        icon=asset.collection.preview_ensure()
        icon.image_size=(192,192)
        icon.image_pixels_float=cut.copy().ravel()
    bpy.data.images.remove(raster)
    scene.render.filepath='//renders/asset-index.png'
    scene.cycles.samples=24
    print('Saved 47 individual Asset Browser previews.',flush=True)
    return scene



def decode(s,n,kind='<f4'):
    return np.frombuffer(base64.b64decode(s),dtype=kind).reshape(-1,n)


def axis_matrix(values):
    # Three.js serializes transforms in column-major order. Both cameras look down local -Z.
    return AXIS@Matrix(np.asarray(values).reshape(4,4).T.tolist())


def image(data,folder,tag):
    raw=base64.b64decode(data)
    key=hashlib.sha256(raw).hexdigest()
    if key in IMAGES:return IMAGES[key]
    path=folder/(key+'.png')
    path.write_bytes(raw)
    im=bpy.data.images.load(str(path),check_existing=True)
    im.name=tag
    im.pack()
    im.filepath_raw='//textures/'+tag+'.png'
    IMAGES[key]=im
    return im


def surface(name,info,pic,vertex=False,lit=False,tint=False):
    k=(json.dumps(info,sort_keys=True),pic.name if pic else None,vertex,lit,tint)
    if k in PAINTS:return PAINTS[k]
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*info['color'],1)
    graph=m.node_tree
    nodes=graph.nodes
    p=nodes.get('Principled BSDF')
    p.location=(280,200)
    out=nodes.get('Material Output')
    out.location=(660,195)
    p.inputs['Roughness'].default_value=info.get('matte',.7)
    p.inputs['Metallic'].default_value=info.get('metal',0.)
    sources=[]
    if pic:
        tex=nodes.new('ShaderNodeTexImage');tex.image=pic;tex.location=(-970,480)
        sources.append(tex.outputs['Color'])
        if info.get('alpha'):
            graph.links.new(tex.outputs['Alpha'],p.inputs['Alpha'])
    if vertex:
        paint=nodes.new('ShaderNodeVertexColor');paint.location=(-970,110);paint.layer_name='Finish'
        sources.append(paint.outputs['Color'])
    if tint:
        oc=nodes.new('ShaderNodeObjectInfo');oc.location=(-970,-70)
        sources.append(oc.outputs['Color'])
    if not sources or any(abs(v-1)>.001 for v in info['color']):
        swatch=nodes.new('ShaderNodeRGB');swatch.location=(-970,-355)
        swatch.outputs[0].default_value=(*info['color'],1.)
        sources.append(swatch.outputs[0])
    rgb=sources[0]
    for i,s in enumerate(sources[1:]):
        mult=nodes.new('ShaderNodeMixRGB');mult.blend_type='MULTIPLY'
        mult.location=(-620+i*245,300-i*132);mult.inputs[0].default_value=1.
        graph.links.new(rgb,mult.inputs[1]);graph.links.new(s,mult.inputs[2])
        rgb=mult.outputs[0]
    if not pic:p.inputs['Alpha'].default_value=info.get('opacity',1.)
    if lit or info.get('unlit'):
        p.inputs['Base Color'].default_value=(0.,0.,0.,1.)
        p.inputs['Specular IOR Level'].default_value=0.
        graph.links.new(rgb,p.inputs['Emission Color'])
        p.inputs['Emission Strength'].default_value=3.15 if lit else 1.05
    else:
        graph.links.new(rgb,p.inputs['Base Color'])
        if info.get('printMix'):
            graph.links.new(rgb,p.inputs['Emission Color'])
            p.inputs['Emission Strength'].default_value=.44
            p.inputs['Roughness'].default_value=.9
            p.inputs['Specular IOR Level'].default_value=.14
        glow=info.get('illuminance') or [0,0,0]
        if max(glow)>.0001:
            p.inputs['Emission Color'].default_value=(*glow,1.)
            p.inputs['Emission Strength'].default_value=1.
    PAINTS[k]=m
    return m

def wire(name,points,idx,color):
    # Represent the original game line segments as editable renderable tubing.
    data=bpy.data.curves.new(name,'CURVE')
    data.dimensions='3D';data.resolution_u=1
    data.bevel_depth=.0055;data.bevel_resolution=0
    for i,j in idx:
        s=data.splines.new('POLY')
        s.points.add(1)
        s.points[0].co=(*points[i],1.);s.points[1].co=(*points[j],1.)
    data.materials.append(color)
    return data


def geometry(name,g,entry,pictures):
    verts=decode(g['pos'],3)
    ix=decode(g['ix'],2 if g['lines'] else 3,'<u4')
    info=entry['materials'][0]
    if g['lines']:
        if 'rgb' in g:
            info=dict(info,color=decode(g['rgb'],3).mean(axis=0).tolist())
        return wire(name,verts,ix,surface('编织网',info,None))
    valid=(ix[:,0]!=ix[:,1])&(ix[:,1]!=ix[:,2])&(ix[:,2]!=ix[:,0])
    ix=ix[valid]
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts.tolist(),[],ix.tolist())
    mesh.update()
    if len(mesh.loops)!=ix.size:raise RuntimeError(name+' invalid triangle list')
    if 'uv' in g:
        uv=mesh.uv_layers.new(name='UVMap')
        uv.data.foreach_set('uv',decode(g['uv'],2)[ix.ravel()].ravel())
    if 'rgb' in g:
        rgb=decode(g['rgb'],3)
        colors=mesh.color_attributes.new(name='Finish',type='FLOAT_COLOR',domain='POINT')
        rgba=np.ones((len(rgb),4),dtype='f4');rgba[:,:3]=rgb
        colors.data.foreach_set('color',rgba.ravel())
    if 'normal' in g:
        mesh.polygons.foreach_set('use_smooth',np.ones(len(ix),dtype=bool))
        mesh.normals_split_custom_set_from_vertices(decode(g['normal'],3).tolist())
    tint=any(any(abs(v-1)>.001 for v in rgb) for _,rgb in entry['placements'])
    for m in entry['materials']:
        tex=pictures[m['map']] if m.get('map') is not None else None
        # The printed wall atlas and floors stay legible in dim light and receive
        # real contact shadows. Display screens and signage remain emissive.
        if name=='顶棚、墙面与地毯' or (name=='贴图与标识' and m.get('map') in [2,3] and m['unlit'] and not m['alpha']):
            m=dict(m,unlit=False,printMix=True)
        mesh.materials.append(surface(name,m,tex,'rgb' in g and m['vertex'],tint=tint))
    if 'emit' in g:
        mask=decode(g['emit'],1).ravel()
        mesh.materials.append(surface(name+' / 灯带',info,None,True,True))
        mesh.polygons.foreach_set('material_index',np.asarray(mask[ix[:,0]]>0,dtype=np.int32))
    elif entry['groups']:
        ids=np.zeros(len(valid),dtype=np.int32)
        for part in entry['groups']:
            ids[part['start']//3:(part['start']+part['count'])//3]=part['materialIndex']
        mesh.polygons.foreach_set('material_index',ids[valid])
    mesh.update()
    return mesh


def seats(scene,data):
    # Link seat components to the source library. Materials may differ per side.
    source=forge.assets['clubSeat'].collection
    folder=subfolder(scene.collection,'03 · 分区座椅',4)
    f=data['finish']
    for side,zone in [(-1,'leftAisle'),(1,'rightAisle')]:
        cast=bpy.data.collections.new(scene.name[:2]+' · '+('左翼' if side<0 else '右翼')+'座椅')
        accent=f[zone]
        trim=0
        for bit in (16,8,0):
            v=forge.linear((accent>>bit)&255)*.51
            c=round(255*(12.92*v if v<.0031308 else 1.055*v**(1/2.4)-.055))
            trim=(trim<<8)|c
        paint={'glowRail':accent,'accent':trim,'shell':f['shell'],'cloth':f['cloth']}
        for o in source.objects:
            if o.type!='MESH':continue
            new=add_object(cast,'座椅 · '+o.name,o.data)
            new.matrix_basis=o.matrix_basis
            slot=o.data.materials[0].get('slot')
            if slot in paint:
                new.material_slots[0].link='OBJECT'
                new.material_slots[0].material=forge.material((slot,paint[slot]))
        for s in data['seats']:
            if side*s['x']<=0:continue
            inst=add_object(folder,'座位 · '+s['label'])
            inst.empty_display_size=.19
            inst.instance_type='COLLECTION';inst.instance_collection=cast
            inst.location=(s['x'],-s['z'],s['height'])


def build_scene(data,folder):
    key=data['key'];mode=data['kind']
    scene=bpy.data.scenes.new('%02d · '%(1+ORDER.index(key))+data['title'])
    scene['arena_scene']=key
    scene['source']='dist · '+data['title']
    configure(scene,data['camera']['aspect'],mode)
    stage=subfolder(scene.collection,'01 · 场景与道具',5)
    printwork=subfolder(scene.collection,'02 · 图案与标识',3)
    lenses=subfolder(scene.collection,'04 · 灯光与相机',2)
    supporters=None
    pictures=[image(t,folder,scene.name[:2]+' · 贴图 %02d'%i) for i,t in enumerate(data['textures'])]
    aliases={'Seat IDs':'座位编号','Hall shell, rigs and aisle lighting':'建筑、桁架与引导灯',
      'Architectural finishes':'顶棚、墙面与地毯','orangeStanding':'阿橙 · 站姿',
      'fanSeated':'观众 · 就座','fanUp':'观众 · 助威','Plaza · art':'灯箱标牌',
      'Plaza · floor':'地坪','Plaza · light':'光源','Plaza · matte':'墙面与陈设'}
    shared={}
    for item in data['objects']:
        label=item['name']
        if 'shadow' in label.lower():continue
        # A real camera can remove the near-side web guard while keeping it editable.
        if key=='cage' and item['materials'][0].get('opacity',1)<=.12:
            item['camera_guard']=True
        name=aliases.get(label,label)
        gid=item['geo']
        batch=(gid,json.dumps(item['materials'],sort_keys=True),len(item['placements'])>1)
        if batch not in shared:
            shared[batch]=geometry(name,data['geometry'][gid],item,pictures)
        mesh=shared[batch]
        col=printwork if item['materials'][0].get('map') is not None else stage
        if mode=='court' and len(item['placements'])>10:
            if not supporters:supporters=subfolder(scene.collection,'03 · 观众看台',4)
            col=supporters
        for matrix,color in item['placements']:
            o=add_object(col,name,mesh)
            o.matrix_world=axis_matrix(matrix)
            if item.get('camera_guard'):
                o.visible_camera=False;o.visible_shadow=False
                o.name='近端网 · 渲染让景'
            o.color=(*color,1.)
    camera(scene,lenses,data['camera'])
    if mode=='hall':
        seats(scene,data)
        big=key.endswith('16')
        height=8.95 if big else 6.18
        length=1. if big else .68
        for i,y in enumerate([-11.,-4.,3.,8.]):
            pos=(0,y*length,height)
            light(lenses,'天花漫射 %02d'%(i+1),pos,(.84,.9,1.),690*length**2,6*length,(0,pos[1],0))
        for side,k in [(-1,'leftAisle'),(1,'rightAisle')]:
            color=tuple(forge.linear(data['finish'][k]>>b&255) for b in [16,8,0])
            for i,y in enumerate([-9.,-.2,6.3]):
                pos=(side*(7.35 if big else 4.23),y*length,height*.51)
                light(lenses,'侧墙反打 · '+k,pos,color,315*length**2,4.4*length,(0,pos[1]+1,.8))
        light(lenses,'银幕补光',(0,(10.3 if big else 8.1),4.2*length),(.65,.85,1.),470*length,6*length,(0,-4,.6))
    else:
        light(lenses,'主光',(-5,-7,11),(1.,.90,.8),2.15,0,sun=True)
        light(lenses,'侧光',(4,2,7),(.58,.78,1.),290.,5.,(0,0,1.))
        if mode=='practice':light(lenses,'正面柔光',(0,-1,4.5),(.96,.93,1.),150,4.,(0,1,.8))
    print(scene.name,len(scene.objects),'objects',len(pictures),'maps',flush=True)
    return scene


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('frames',type=Path)
    cli.add_argument('output',type=Path)
    cli.add_argument('--only',nargs='+',choices=ORDER)
    cli.add_argument('--preview',type=Path)
    cli.add_argument('--samples',type=int,default=12)
    cli.add_argument('--width',type=int,default=1280)
    args=cli.parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version=0
    bake_library(bpy.context.scene)
    with tempfile.TemporaryDirectory() as d:
        index=contact_sheet(Path(d))
        frames=[build_scene(json.loads((args.frames/(k+'.json')).read_text()),Path(d)) for k in args.only or ORDER]
    active=frames[0]
    bpy.context.window.scene=active
    bpy.context.view_layer.update()
    for workspace in bpy.data.screens:
        for area in workspace.areas:
            if area.type!='VIEW_3D':continue
            space=area.spaces.active
            space.region_3d.view_perspective='CAMERA'
            space.region_3d.view_camera_zoom=9
            space.overlay.show_overlays=False
            space.shading.color_type='MATERIAL'
            space.shading.type='MATERIAL'
            space.shading.use_scene_world=True
            space.shading.use_scene_lights=True
            space.clip_start=.035;space.clip_end=400
    readme=bpy.data.texts.new('START · 看台竞技场')
    readme.write('看台竞技场  /  GRANDSTAND\n\n右上角切换场景。数字键盘 0 进出镜头，F12 渲染。\n')
    readme.write('01–21 是真实场景构图快照，贴图已内嵌，包含镜头与灯光。\n')
    readme.write('80 是 47 项资产的可视化索引，图标缩放只用于展示。\n')
    readme.write('90 是网页可回写的模型库。切到实体视图，使用右上角叠加层开关辅助编辑。\n')
    readme.write('选择构件后点按小键盘 . 单独取景。修改网格或材质基础色，保留资产集合及其自定义属性。\n')
    readme.write('另存后用 python blender/forge.py --blend FILE.blend 回写网格。详情见 blender/README.md。\n\n')
    for s in frames:readme.write(s.name+'\n')
    args.output.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(args.output.resolve()),compress=True,relative_remap=False)
    print('Packaged',len(IMAGES),'textures,',len(frames),'game scenes + index + asset library.',flush=True)
    if args.preview:
        active.render.resolution_y=round(args.width*active.render.resolution_y/active.render.resolution_x)
        active.render.resolution_x=args.width
        active.cycles.samples=args.samples
        active.render.filepath=str(args.preview.resolve())
        bpy.ops.render.render(write_still=True,scene=active.name)


if __name__=='__main__':main()
