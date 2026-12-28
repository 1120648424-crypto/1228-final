"""Editable club seating and auditorium fittings for Grandstand.

From the project root with Blender 5.3.1's Python module:
  python -B blender/stand-interior.py --studio blender/stand-interior.blend
  python -B blender/stand-interior.py --from-blend blender/stand-interior.blend --out /tmp/rebuilt

The Blender CLI can run the same script after --factory-startup --background
--disable-autoexec --python blender/stand-interior.py -- [options]. The original
asset library is never opened or overwritten. Coordinates here are Y-up metres.
"""
import sys
from argparse import ArgumentParser
from pathlib import Path
from math import pi, sin, cos
sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import bpy
import forge
from forge import Asset
from mathutils import Matrix

SHELL = ('shell', 0x283044)
CLOTH = ('cloth', 0x62516E)
PIPING = ('accent', 0xBD823F)
LED = ('glowRail', 0xFFAE62)
BEAM = ('glowDiffuser', 0xFFDEC3)
TRIM = ('metal', 0x96816A)
INK = 0x0C101A
STEEL = 0x323B4B
BRUSHED = 0x697180
NAMES = ('standSeat', 'standSeatLOD', 'standCanopy', 'standArray', 'standCoffer')


def club(detail):
    a = Asset(NAMES[0 if detail else 1])
    n = 16 if detail else 8
    # Splayed stanchion, inset foot and a welt under the waterfall cushion.
    a.box(INK, 0, .024, 0, .642, .048, .475, .018 if detail else 0)
    a.loft(STEEL, [(.046,.288,.18),(.099,.192,.117),(.244,.146,.084),(.311,.275,.162)], 8,.46)
    a.loft(SHELL, [(.238,.292,.162),(.3,.447,.284,-.021),(.355,.45,.316,-.036)], n,.46)
    a.loft(CLOTH, [(.326,.406,.26,-.086),(.391,.439,.302,-.066),
                   (.438,.425,.281,-.074),(.46,.349,.221,-.082)], n,.45)
    # Broad, reclined outer back and separate shoulder roll. Bound the hard
    # shell to the existing walkable footprint and keep the eye line open.
    a.loft(SHELL, [(.262,.303,.083,.153),(.404,.45,.102,.19),(.782,.473,.116,.224),
                   (1.141,.463,.104,.246),(1.238,.425,.093,.259),
                   (1.304,.329,.07,.26),(1.314,.235,.046,.255)], n,.43)
    a.loft(CLOTH, [(.438,.329,.073,.085),(.533,.404,.098,.096),
                   (.728,.422,.083,.133),(1.028,.421,.069,.162),
                   (1.18,.378,.063,.18),(1.254,.3,.037,.192)], n,.52)
    a.loft(CLOTH, [(1.01,.235,.049,.128),(1.055,.326,.068,.124),
                   (1.231,.331,.07,.15),(1.275,.264,.058,.155)], n,.48)
    # Metal spine trim, back pocket with a folded lip and a separate plate
    # for the live B04 / C05 etc label. No seat identifiers baked in here.
    a.box(INK,0,1.10,.349,.475,.199,.055,.023 if detail else 0)
    a.box(TRIM,0,.99,.353,.426,.011,.023)
    a.box(INK,0,.671,.331,.646,.224,.044,.021 if detail else 0)
    a.box(STEEL,0,.690,.353,.586,.157,.023,.011 if detail else 0)
    a.box(PIPING,0,.77,.36,.573,.016,.021)
    for s in (-1,1):
        # Bolt-on armrests. The seat widens to 1.078 m only at the caps.
        a.box(SHELL,.471*s,.439,-.02,.115,.323,.541,.045 if detail else 0)
        a.box(PIPING,.47*s,.595,-.047,.13,.024,.61,.009 if detail else 0)
        a.box(CLOTH,.47*s,.639,-.044,.137,.074,.624,.035 if detail else 0)
        a.box(TRIM,.373*s,.904,.334,.036,.515,.026,rot=(.046,0,-s*.043))
        a.box(LED,.37*s,1.016,.352,.018,.236,.013,rot=(.046,0,-s*.043))
        a.box(LED,.471*s,.558,-.298,.086,.016,.009)
        if detail:
            # The welt follows the side of the pad instead of cutting through it.
            a.tube(PIPING,[(s*.342,.507,.04),(s*.364,.686,.075),
                            (s*.365,.99,.099),(s*.299,1.168,.112)],.007,5)
            a.loft(CLOTH,[(.475,.052,.044,.056,s*.355),(.589,.076,.071,.02,s*.353),
                          (.782,.074,.059,.062,s*.356),(1.042,.063,.059,.115,s*.362),
                          (1.131,.047,.034,.134,s*.349)],8,.66)
            a.cyl(INK,s*.47,.678,-.234,.057,.009,14)
            a.cyl(TRIM,s*.47,.684,-.234,.053,.004,14)
            a.cyl(INK,s*.47,.687,-.234,.046,.004,14)
            a.box(STEEL,s*.47,.512,-.295,.085,.056,.015,.006)
            a.box(BRUSHED,s*.47,.511,-.303,.046,.006,.005)
    if detail:
        for i in (-1,0,1):
            a.box(TRIM,i*.037,1.147,.063,.021,.085-.022*abs(i),.008,
                  rot=(.12,0,.31))
        for i in (-2,-1,0,1,2):
            a.box(INK,i*.088,.687,.366,.039,.059,.005,rot=(0,0,-.27))


def canopy():
    # Stadium ribs. Unit profile starts at the ceiling and recedes into a
    # side wall. An extruded polyline keeps the cove edges genuinely curved.
    a = Asset('standCanopy')
    def strip(color, width, shift, depth, at=0):
        profile = [(0,1.83),(-.17,1.42),(-.39,.97),(-.62,.64),
                   (-.92,.41),(-1.23,.293),(-1.69,.232),(-2,.212)]
        verts, faces = [], []
        for i,(y,z) in enumerate(profile):
            verts.extend((at+x,y,z+shift+t) for x,t in [
                (-width/2,0),(width/2,0),(width/2,depth),(-width/2,depth)])
            if i:
                k=i*4
                for p in range(4):
                    q=(p+1)%4
                    faces.append((k-4+p,k+p,k+q,k-4+q))
        faces.extend([(0,1,2,3),(-4,-1,-2,-3)])
        # Explicit positive indices also make the source easy to re-export.
        a.mesh(color,verts,[tuple(j%len(verts) for j in reversed(f)) for f in faces])
    strip(INK,.486,-.195,.24)
    strip(STEEL,.334,.045,.06)
    strip(LED,.064,.108,.012)
    for sign in (-1,1):
        strip(TRIM,.021,.062,.029,sign*.191)


def auditorium_sound():
    a = Asset('standArray')
    a.box(STEEL,0,.755,-.119,.42,.091,.278)
    for i in range(4):
        angle=.058*i
        y=.504-i*.333
        z=-.026*i*i
        a.box(INK,0,y,z,.546,.326,.311,.023,rot=(-angle,0,0))
        a.box(STEEL,0,y+.018*i,z+.157,.491,.268,.016,rot=(-angle,0,0))
        for k in (-1,0,1):
            a.box(INK,0,y+.018*i+.063*k,z+.171-.063*k*angle,
                  .457,.041,.018,rot=(-angle,0,0))
        for s in (-1,1):
            a.box(BRUSHED,s*.254,y,z+.151,.013,.216,.022,rot=(-angle,0,0))
        a.box(TRIM,0,y-.119+.018*i,z+.179,.078,.013,.013)
    a.box(LED,0,.697,-.014,.156,.013,.021)


def coffer():
    # A warm indirect slot tucked behind a metal acoustic baffle. The
    # brackets face the seats. Length is fitted to the bay in the client.
    a = Asset('standCoffer')
    a.box(INK,0,.112,0,1,.224,.354)
    a.box(STEEL,0,.086,.156,1,.162,.067)
    a.box(TRIM,0,.02,.191,1,.024,.012)
    a.box(BEAM,0,.158,.193,.978,.021,.016)
    a.box(LED,0,-.006,.066,.979,.012,.068)
    for i in (-1,0,1):
        a.box(BRUSHED,0,.006,-.099+i*.041,1,.016,.014)


def create():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    club(True)
    club(False)
    canopy()
    auditorium_sound()
    coffer()
    bpy.context.view_layer.update()
    return {name:forge.assets[name].collection for name in NAMES}


def studio(groups,path):
    # Organise the assets without baking their display offsets into the meshes.
    bpy.context.scene.name='看台 · Grandstand | Club seating & auditorium'
    bpy.context.scene.unit_settings.system='METRIC'
    for name,pos in zip(NAMES,[(-1.30,0,0),(.1,0,0),(2,2.04,-.8),(-2.6,.83,0),(.2,1.7,0)]):
        group=groups[name]
        anchor=bpy.data.objects.new(name+' · layout',None)
        anchor['stand_anchor']=True
        anchor.empty_display_size=.08
        for o in group.objects:
            o.parent=anchor
        group.objects.link(anchor)
        forge.transform(anchor,pos)
        # Show the front upholstery and the rear display at the same time.
        if name=='standSeat':
            anchor.rotation_euler.z=pi
    bpy.context.view_layer.update()
    for area in bpy.context.screen.areas:
        if area.type=='VIEW_3D':
            space=area.spaces.active
            space.region_3d.view_location=(0,0,1.05)
            space.region_3d.view_rotation=(.79,.58,-.11,-.16)
            space.region_3d.view_distance=6.7
            space.shading.type='SOLID'
            space.shading.color_type='MATERIAL'
            space.overlay.show_overlays=False
    path.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path.resolve()),compress=True,check_existing=False)


def export_interior(path,output):
    """Use the same anchor convention for individual and batch exports."""
    bpy.ops.wm.open_mainfile(filepath=str(path.resolve()),load_ui=False,use_scripts=False)
    groups={name:bpy.data.collections[name] for name in NAMES}
    for obj in bpy.context.scene.objects:
        if obj.get('stand_anchor'):
            obj.matrix_basis=Matrix.Identity(4)
    bpy.context.view_layer.update()
    forge.OUT=output
    forge.write_module('stand-interior',groups)


def main():
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--studio',type=Path)
    parser.add_argument('--from-blend',type=Path)
    parser.add_argument('--out',type=Path,default=forge.OUT)
    args=parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv[1:])
    if args.studio and args.from_blend:
        parser.error('Choose --studio or --from-blend.')
    if args.studio and args.studio.exists():
        parser.error('Use an unused --studio file name so your edits are preserved.')
    if args.from_blend:
        export_interior(args.from_blend,args.out)
        return
    groups=create()
    forge.OUT=args.out
    forge.write_module('stand-interior',groups)
    if args.studio:
        studio(groups,args.studio)


if __name__=='__main__':
    main()
