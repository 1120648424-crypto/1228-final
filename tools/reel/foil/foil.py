"""A 45-frame champagne foil pass for the Grandstand camera, Blender 5.

blender -b --factory-startup --threads 4 --python-exit-code 31 \
    --python foil.py -- --out ./output --render
Run without --render to save the editable project alone. No linked assets,
drivers, plugins, caches or execution of embedded Python are needed on reopen.
All motion is baked to the native object transform channels.
"""
import argparse
import math
import random
import sys
import time
from math import cos, sin, pi, tau
from pathlib import Path

import bpy
from mathutils import Euler, Vector

args = argparse.ArgumentParser()
args.add_argument("--out", type=Path, default=Path.cwd())
args.add_argument("--test", type=int, nargs="+", help="Output chosen frames only")
args.add_argument("--render", action="store_true", help="Render the full PNG sequence")
args.add_argument("--samples", default=256, type=int)
opt = args.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
out = opt.out.resolve()
frames = out / "frames"
frames.mkdir(parents=True, exist_ok=True)
rng = random.Random(718015)
u = rng.uniform
FPS = 24
N = 45
start = time.monotonic()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
s = bpy.context.scene
s.name = "看台 · 金箔"
s.frame_start, s.frame_end = 1, N
s.render.resolution_x, s.render.resolution_y = 1920, 1080
s.render.resolution_percentage = 100
s.render.fps, s.render.fps_base = FPS, 1.0
s.render.engine = 'CYCLES'
s.render.threads_mode, s.render.threads = "FIXED", 4
s.render.use_persistent_data = True
s.cycles.device = 'CPU'
s.cycles.samples = opt.samples
s.cycles.use_adaptive_sampling = True
s.cycles.adaptive_threshold = 0.011
s.cycles.adaptive_min_samples = 4
s.cycles.use_denoising = False
s.cycles.seed = 347
s.cycles.max_bounces = 2
s.cycles.diffuse_bounces = 1
s.cycles.glossy_bounces = 1
s.cycles.transmission_bounces = 0
s.cycles.volume_bounces = 0
s.cycles.sample_clamp_indirect = 6
s.render.image_settings.file_format = 'PNG'
s.render.image_settings.color_mode = 'RGBA'
s.render.image_settings.color_depth = '8'
s.render.image_settings.compression = 33
s.render.film_transparent = True
s.render.dither_intensity = 0
s.render.use_motion_blur = True
s.render.motion_blur_shutter = .41
s.render.motion_blur_position = 'CENTER'
s.render.use_compositing = False
s.render.use_sequencer = False
s.render.filepath = '//frames/'
s.view_settings.view_transform = 'AgX'
s.view_settings.look = "AgX - Punchy"
s.view_settings.exposure = .18

def group(name):
    col = bpy.data.collections.new(name)
    s.collection.children.link(col)
    return col

rig = group("01 · 场灯与摄影机")
cam = bpy.data.cameras.new("24 mm · 观众席")
s.camera = camera = bpy.data.objects.new(cam.name, cam)
rig.objects.link(camera)
# +Y is the optical axis, +Z is up. Origin is the viewer's eye.
camera.rotation_euler = (pi/2, 0, 0)
cam.sensor_fit = "HORIZONTAL"
cam.sensor_width, cam.lens = 36, 24
cam.clip_start = .07
cam.dof.use_dof = True
cam.dof.focus_distance = 4.6
cam.dof.aperture_fstop = 2.8
cam.dof.aperture_blades = 7
# A hint of natural breath, without moving the compositing plate.
for f in range(-1, N+3, 2):
    t=(f-1)/FPS
    camera.location=(.002*sin(2.1*t),.0026*cos(2.7*t),.0021*sin(3.9*t))
    camera.rotation_euler=(pi/2+.0007*sin(3.2*t),.0014*sin(1.7*t),.0006*cos(2.9*t))
    for channel in ("location","rotation_euler"):
        camera.keyframe_insert(data_path=channel,frame=f)

world = bpy.data.worlds.new("夜场 · 环境反光")
s.world = world
if world.node_tree is None:
    world.use_nodes = True
world.node_tree.nodes.get("Background").inputs["Color"].default_value = (.32,.38,.51,1)
world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 1.1

def fixture(name, xyz, at, power, color, width, height):
    lamp = bpy.data.lights.new(name, type="AREA")
    lamp.shape = "RECTANGLE"
    lamp.size, lamp.size_y = width, height
    lamp.color = color
    lamp.energy = power
    light = bpy.data.objects.new(name, lamp)
    rig.objects.link(light)
    light.location = xyz
    light.rotation_euler = (Vector(at)-Vector(xyz)).to_track_quat('-Z','Y').to_euler()

fixture("顶棚灯带", (0, 7, 7), (0, 5, 0), 4300, (1, .82, .59), 16, 2.7)
fixture("右侧硬光", (5, 6, 3), (0, 5, 0), 2200, (1, .7, .37), 7, 1.5)
fixture("冷白侧光", (-6, 8, 2.1), (0, 7, 0), 2800, (.62, .82, 1), 9, 3)
fixture("记分屏补光", (0, -4, 2.1), (0, 6, 0), 2800, (1, .93, .83), 8, 3)
fixture("草坪反射", (0, 6, -7), (0, 6, 0), 1300, (1, .78, .49), 12, 9)

def foil(name, color, roughness):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    p=m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Metallic"].default_value = .76
    p.inputs["Roughness"].default_value = roughness
    # Warm base under the metallic coating also catches the broad distant
    # floodlights that fall outside the rect lights in the foreground rig.
    p.inputs["Emission Color"].default_value = (*color, 1)
    p.inputs["Emission Strength"].default_value = .18
    m.diffuse_color=(*color,1)
    return m

colors = [
    foil("香槟金", (.98, .50, .081), .25),
    foil("金橙", (1, .35, .031), .28),
    foil("暖银", (.99, .876, .65), .24),
    foil("赤铜", (.91,.181,.03), .25),
]
# Slightly curled ribbons with a different twist at either end. The changing
# surface normals let the strip of stadium lights travel along each face.
def strip(index, material):
    ratio = u(.30,.54)
    bend = u(-.21,.21)
    twist = u(-.85,.85)
    verts, faces = [], []
    for i in range(9):
        x=i/8-.5
        y=ratio*.5
        z=bend*(4*x*x-.42)
        for sign in (-1,1):
            verts.append((x,sign*y*cos(x*twist),z+sign*y*sin(x*twist)))
        a=2*i
        if a:
            faces.append((a-2,a,a+1,a-1))
    mesh=bpy.data.meshes.new(f"弧面 {material.name} · {index:02}")
    mesh.from_pydata(verts,[],faces)
    mesh.materials.append(material)
    for p in mesh.polygons:
        p.use_smooth=True
    mesh.update()
    return mesh

forms=[[strip(i,m) for i in range(8)] for m in colors]
g = Vector((0,0,-9.81))
up = Vector((0,0,1))
def trajectory(depth, anchor_t, screen_u, screen_v, air):
    # Orientation changes derive from lengthwise tumble and a slower flutter
    # around the short axis. The drag of each face is proportional to the
    # squared normal component of the relative air velocity.
    phase, phi, theta = (u(0,tau) for _ in range(3))
    roll=rng.choice((-1,1))*u(5.5,14.2)
    pitch=u(-2.5,2.5)
    yaw=u(-3.4,3.4)
    def pose(t):
        return Euler((phase+t*roll+.34*sin(4.9*t+theta),
                      phi+t*pitch+.58*sin(4.4*t+phase),
                      theta+t*yaw+.41*cos(3.7*t+phi)))
    k=u(16,27)
    dt=1/(FPS*6)
    pos = Vector((0,0,0))
    v=Vector((.16,-air,-.87))
    keys=[]
    for n in range(-48, (N+2)*6):
        t=n*dt
        rot = pose(t)
        if n%6==0 and n>=-12:
            keys.append((n//6+1,pos.copy(),rot.copy()))
        wind=Vector((.29+.19*cos(3.1*t+phi)+.19*sin(5*t+phase),
                     -air-.19*sin(2.55*t+.4)+.11*cos(4.1*t+theta),
                     .09*cos(2.05*t+phi)+.15*sin(3.3*t+theta)))
        rel=wind-v
        normal=rot.to_matrix() @ up
        vn=normal.dot(rel)
        drag = k*(.20*rel.length*rel+.86*abs(vn)*vn*normal)
        v += dt*(g+drag)
        pos += dt*v
    mid=keys[round(anchor_t*FPS)+2][1]
    offset=Vector(((screen_u-.5)*1.5*depth,depth,(.5-screen_v)*.84375*depth))-mid
    return [(f,p+offset,r) for f,p,r in keys]

def keep(keys,layer):
    # Reject near passes through the title and the central faces. We filter
    # complete trajectories, not individual frames, so nothing pops in.
    samples=0
    for f,(x,y,z),_ in keys[2:-2:2]:
        if y<=.12:
            continue
        a=.5+x/(1.5*y)
        b=.5-z/(.84375*y)
        if not (-.04<a<1.04 and -.06<b<1.06):
            continue
        if layer>0 and (y<.36 or (a<.365 and b>.51)):
            return False
        if layer>0 and ((a-.5)/.168)**2 + ((b-.53)/.26)**2<1:
            return False
        if layer==2 and (a<.24 or a>.76) and b<.17:
            return False
        samples+=1
    return samples>=3

def swarm(label,layer,count,back,front,minimum,maximum):
    col=group(label)
    accepted=0
    for attempt in range(count*12):
        if accepted==count:break
        depth=u(back,front)
        at=u(.04,1.80)
        x,y=u(-.03,1.03),u(-.10,.98)
        if y>.5 and x<.37 and rng.random() < .8:continue
        if abs(x-.5)<.16 and y>.23 and rng.random()<.75:continue
        air=u(.53,1.08)
        keys=trajectory(depth,at,x,y,air)
        if not keep(keys,layer):continue
        palette=rng.choices(forms,weights=(49,27,14,10))[0]
        obj=bpy.data.objects.new(f"箔片 {layer+1}·{accepted+1:03}",rng.choice(palette))
        col.objects.link(obj)
        obj.scale=(u(minimum,maximum),)*3
        obj.rotation_mode='XYZ'
        for f,p,rot in keys[::2]:
            obj.location=p
            obj.rotation_euler=rot
            obj.keyframe_insert(data_path='location',frame=f)
            obj.keyframe_insert(data_path='rotation_euler',frame=f)
        accepted+=1
    print(label,accepted,"pieces",flush=True)

swarm("02 · 远景",0,515,6.7,16,.028,.070)
swarm("03 · 中景",1,142,2.6,6.7,.028,.069)
swarm("04 · 近景",2,19,1.05,2.55,.021,.052)
print("Bake time",round(time.monotonic()-start,2),flush=True)
s.frame_set(1)
for window in bpy.context.window_manager.windows:
    for area in window.screen.areas:
        if area.type == 'VIEW_3D':
            view = area.spaces.active
            view.region_3d.view_perspective = 'CAMERA'
            view.overlay.show_overlays = False
            view.shading.color_type = 'MATERIAL'
            view.shading.light = 'STUDIO'
s.render.filepath='//frames/'
bpy.ops.wm.save_as_mainfile(filepath=str(out/"Grandstand-Foil.blend"),compress=True)
if opt.test:
    for f in opt.test:
        s.frame_set(f)
        s.render.filepath=str(frames/f"{f:04}.png")
        bpy.ops.render.render(write_still=True)
        print("Preview", f, "elapsed",round(time.monotonic()-start,2),flush=True)
elif opt.render:
    bpy.ops.render.render(animation=True)
print("Total seconds",round(time.monotonic()-start,2),flush=True)

