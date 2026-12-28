"""Grandstand | assemble and render a self-contained audience hall in Blender 5.3.

Only rebuilding needs the source project (and Playwright for the capture step).
Use --from-scene with --build to update the shared screen without recapturing.
Opening a .blend or rendering it with --verify needs only Blender and its NumPy.
See README.md. No HTTP listener, game session or user browser profile is used.
"""
import argparse
import base64
import json
import math
import sys
import tempfile
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
from urllib.parse import urlsplit

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
MODELS = HERE.parent
WEB = MODELS.parent / 'dist'
SCREEN_SOURCE = 'dist/assets/welcome.jpg'
SCREEN_FILE = MODELS.parent / SCREEN_SOURCE
NEW = ('standSeat', 'standSeatLOD', 'standArray', 'standCanopy', 'standCoffer')
BASE = ('doubleDoor', 'rigSpot', 'luminousFin', 'roofFrame', 'aisleLamp')
SEATS = {16: ('B04', 'C06', 'D03', 'E05'), 6: ('B04', 'D05')}

# Capture the actual transforms before batching, two original canvas atlases
# and the live skinned models in bone-local space. No renderer or game backend.
CAPTURE = r"""
async ({capacity,empty}) => {
  const {roomForCapacity}=await import('./venue-layout.mjs')
  const {buildInterior}=await import('./venue-interior.js')
  const {VENUE_FINISHES}=await import('./venue-theme-decor.js')
  const {buildFanSection,poseFan}=await import('./stand-fans-model.js')
  const {orangeCat}=await import('./orange-cat.js')
  const T=await import('./vendor/three.js')
  const room=roomForCapacity(capacity), group=new T.Group()
  const paint=buildInterior(group,room), finish=VENUE_FINISHES.esports
  paint(finish)
  const fixtures=[]
  for(const {key,side,parts} of window.roomParts.values()){
    if(key==='shadow'||key==='wash')continue // physically lit in Blender
    for(const {o,color} of parts){
      o.updateMatrix()
      fixtures.push({key,side,color,matrix:o.matrix.toArray()})
    }
  }
  function canvas(name){
    return group.getObjectByName(name).material.map.image.toDataURL().split(',')[1]
  }
  const encode=a=>{
    const bytes=new Uint8Array(a.buffer)
    let output=''
    for(let i=0;i<bytes.length;i+=32768)output+=String.fromCharCode(...bytes.subarray(i,i+32768))
    return btoa(output)
  }
  function part(b,key,parent){
    return {key,parent,matrix:b.matrix.toArray(),p:[],n:[],c:[],ix:[],map:new Map()}
  }
  function attributes(g,part,i){
    if(!part.map.has(i)){
      part.map.set(i,part.map.size)
      const a=g.attributes
      for(const [list,attrib] of [[part.p,a.position],[part.c,a.color],[part.n,a.normal]]){
        list.push(attrib.getX(i),attrib.getY(i),attrib.getZ(i))
      }
    }
    part.ix.push(part.map.get(i))
  }
  function pack(p){
    delete p.map
    for(const k of ['p','n','c','ix'])p[k]=encode(k==='ix'?new Uint32Array(p[k]):new Float32Array(p[k]))
    return p
  }
  const crowd=buildFanSection(),fans=[], small=[0,3,5,6,8,11]
  for(const [i,seat] of room.seats.entries()){
    if(empty.includes(seat.label))continue
    const id=capacity===16?i:small[i],fan=crowd.slots[id]
    const [gesture,mix]=({
      B03:['clap',.52],B06:['raise',.73],C04:['clap',.61],
      D04:['cheer',.68],D06:['clap',.37],E06:['raise',.86]
    })[seat.label]||['',0]
    poseFan(fan,seat,room,gesture,.62+.04*id,mix)
    const bit=1<<id
    crowd.show(bit,bit,bit,bit)
    const mesh=crowd.mesh,g=mesh.geometry,bones=mesh.skeleton.bones
    const names=['围巾','腰','上衣','头部','左腿','左膝','左鞋','左肩','左手','右腿','右膝','右鞋','右肩','右手']
    const start=fan.root.part
    const pieces=names.map((name,i)=>part(bones[start+i],name,(bones[start+i].parent?.part??start-1)-start))
    for(let j=0;j<g.drawRange.count;j++){
      const index=g.index.getX(j),k=g.attributes.skinIndex.getX(index)-start
      attributes(g,pieces[k],index)
    }
    fans.push({seat:seat.label,gesture,pieces:pieces.map(pack)})
  }
  const cat=orangeCat(true),mascot=[]
  cat.pose('high',.42)
  cat.root.updateMatrixWorld(true)
  cat.root.traverse(o=>{
    if(!o.isMesh)return
    const piece=part(o,o.geometry.name,-1)
    piece.matrix=o.matrixWorld.toArray()
    for(const i of o.geometry.index.array)attributes(o.geometry,piece,i)
    mascot.push(pack(piece))
  })
  window.archive=JSON.stringify({room,finish,fixtures,art:window.surfaces,signs:window.signs,
    atlas:canvas('Seat IDs'),floorAtlas:canvas('Architectural finishes'),fans,mascot})
  return {size:window.archive.length,parts:fixtures.length,viewers:fans.length,cat:mascot.length}
}
"""


def snapshot(path, capacity, channel):
    from playwright.sync_api import sync_playwright
    # All http(s) requests are fulfilled from memory or aborted. There is no
    # listening server. Only this project's JS modules are eligible.
    origin = 'http://127.0.0.1:42317'
    denied = []

    def intercept(route):
        url = route.request.url
        if url == origin + '/studio.html':
            route.fulfill(content_type='text/html', body='<!doctype html><meta charset="utf-8"><body>')
            return
        file = (WEB / urlsplit(url).path.lstrip('/')).resolve()
        if not (url.startswith(origin + '/') and file.is_relative_to(WEB)
                and file.suffix in ('.mjs', '.js') and file.is_file()):
            denied.append(url)
            route.abort()
            return
        source = file.read_text(encoding='utf-8')
        # Expose the authored arrays without modifying any project module on disk.
        if file.name == 'venue-interior.js':
            source = source.replace('return applyFinish;', 'window.roomParts=sets; return applyFinish;')
        elif file.name in ('stand-decor.js', 'venue-art.js'):
            bucket = 'signs' if file.name == 'stand-decor.js' else 'surfaces'
            source = 'window.' + bucket + '=[];\n' + source
            needle = 'function quad(key,x,y,z,U,V'
            start = source.index('{', source.index(needle)) + 1
            source = (source[:start] + 'window.' + bucket +
                      '.push({key,p:[x,y,z],u:U,v:V});' + source[start:])
            if bucket == 'signs':
                source = source.replace('cv.width=cv.height=1024', 'cv.width=cv.height=3072')
                source = source.replace('function tile(', 'ctx.scale(3,3);function tile(', 1)
        route.fulfill(content_type='text/javascript; charset=utf-8', body=source)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=channel, headless=True, args=[
            '--mute-audio', '--disable-background-networking', '--disable-sync',
            '--disable-component-update', '--disable-default-apps'])
        try:
            page = browser.new_page(service_workers='block')
            page.route('**/*', intercept)
            page.goto(origin + '/studio.html')
            meta = page.evaluate(CAPTURE, dict(capacity=capacity, empty=SEATS[capacity]))
            if denied:
                raise RuntimeError('Unexpected request during capture')
            with path.open('x', encoding='utf-8') as f:
                for i in range(0, meta['size'], 524288):
                    f.write(page.evaluate("i=>window.archive.slice(i,i+524288)", i))
            print('Captured local room', meta, flush=True)
        finally:
            browser.close()

# Blender's Z axis points up. The JS project places the screen on negative Z.
def xyz(p):
    return Vector((p[0], -p[2], p[1]))


def matrix(data):
    raw = Matrix([data[k:k + 4] for k in (0, 4, 8, 12)]).transposed()
    return AX @ raw @ AX.transposed()


def folder(root, label, colour=4):
    col = bpy.data.collections.new(label)
    col.color_tag = 'COLOR_%02d' % colour
    root.children.link(col)
    return col


def obj(col, name, data=None, parent=None):
    o = bpy.data.objects.new(name, data)
    col.objects.link(o)
    if parent:
        o.parent = parent
    if not data:
        o.empty_display_size = .065
    return o


def color(rgb):
    def linear(c):
        c /= 255
        return c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4
    return tuple(linear((rgb >> i) & 255) for i in (16, 8, 0))


def texture(name, file):
    image = bpy.data.images.load(str(file), check_existing=False)
    image.name = name
    image.pack()
    image.filepath_raw = '//textures/' + file.name
    for packed in image.packed_files:
        packed.filepath = image.filepath_raw
    return image


def shader_node(mat, kind, x, y, label=None):
    nd = mat.node_tree.nodes.new('ShaderNode' + kind)
    nd.location = (x, y)
    if label:
        nd.label = label
    return nd


@lru_cache(None)
def finish(label, rgb=0x1e2a3d, rough=.53, metal=.0, glow=0., fibre=0., image=None, paint=False):
    """Local PBR, optional weave microgeometry, vertex colours or packed atlas."""
    mat = bpy.data.materials.new(label)
    mat.diffuse_color = (*color(rgb), 1.)
    tree = mat.node_tree
    connect = tree.links.new
    p = tree.nodes.get('Principled BSDF')
    p.location = (120, 240)
    tree.nodes['Material Output'].location = (440, 240)
    p.inputs['Base Color'].default_value = mat.diffuse_color
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    base = None
    if image:
        src = shader_node(mat, 'TexImage', -400, 400, image.name)
        src.image = image
        src.extension = 'EXTEND'
        base = src.outputs['Color']
    if paint:
        src = shader_node(mat, 'VertexColor', -400, 400, '球衣与表情配色')
        src.layer_name = 'Grandstand'
        base = src.outputs['Color']
    if base:
        connect(base, p.inputs['Base Color'])
    if glow:
        if base:
            connect(base, p.inputs['Emission Color'])
        else:
            p.inputs['Emission Color'].default_value = mat.diffuse_color
        p.inputs['Emission Strength'].default_value = glow
        # Dedicated area emitters model each bank of narrow LED strips.
        mat.cycles.emission_sampling = 'NONE'
        if glow > .9:
            p.inputs['Specular IOR Level'].default_value = .13
    if fibre:
        coords = shader_node(mat, 'TexCoord', -920, -90)
        noise = shader_node(mat, 'TexNoise', -660, -90, '每米纹理密度')
        noise.inputs['Scale'].default_value = abs(fibre)
        noise.inputs['Detail'].default_value = 1.7
        noise.inputs['Roughness'].default_value = .67
        bump = shader_node(mat, 'Bump', -260, -90, '细纤维' if fibre > 0 else '压纹')
        bump.inputs['Strength'].default_value = .46 if fibre > 0 else .23
        bump.inputs['Distance'].default_value = .0018 if fibre > 0 else .00055
        connect(coords.outputs['Object'], noise.inputs['Vector'])
        connect(noise.outputs['Fac'], bump.inputs['Height'])
        connect(bump.outputs['Normal'], p.inputs['Normal'])
        if fibre > 0:
            p.inputs['Sheen Weight'].default_value = .022 if fibre < 200 else .068
            p.inputs['Sheen Roughness'].default_value = .66
    if '天鹅绒' in label:
        # The runtime cloth shader uses channels spaced 12 cm apart.
        wave = shader_node(mat,'TexWave',-670,-580,'立体竖纹')
        wave.wave_type = 'BANDS'
        wave.bands_direction = 'X'
        wave.inputs['Scale'].default_value = 2*math.pi/(.12*20)
        connect(coords.outputs['Object'],wave.inputs['Vector'])
        channels = shader_node(mat,'Bump',-260,-485,'滚边')
        channels.inputs['Strength'].default_value = .76
        channels.inputs['Distance'].default_value = .0038
        connect(wave.outputs['Fac'],channels.inputs['Height'])
        connect(bump.outputs['Normal'],channels.inputs['Normal'])
        connect(channels.outputs['Normal'],p.inputs['Normal'])
    return mat


def screen_image():
    image = texture('大屏 · ' + SCREEN_FILE.name, SCREEN_FILE)
    w, h = image.size
    if not w or w*9 != h*16:
        raise ValueError('Use a 16:9 image for the shared screen')
    image['source_sha256'] = sha256(SCREEN_FILE.read_bytes()).hexdigest()
    return image


def cinema_poster():
    image = screen_image()
    mat = finish('放映画面 · 替换此图', 0x315788, .45, image=image)
    tree = mat.node_tree
    src = next(n for n in tree.nodes if n.type == 'TEX_IMAGE')
    tree.nodes.remove(tree.nodes.get('Principled BSDF'))
    em = shader_node(mat, 'Emission', 110, 250, '大屏亮度')
    em.inputs['Strength'].default_value = 2.05
    tree.links.new(src.outputs[0], em.inputs[0])
    tree.links.new(em.outputs[0], tree.nodes['Material Output'].inputs['Surface'])
    mat.cycles.emission_sampling = 'NONE'
    return mat


def bevel(o, r, segments=2):
    if r <= 0:
        return
    m = o.modifiers.new('金属圆角', 'BEVEL')
    m.width = r
    m.segments = segments
    m.harden_normals = True
    m.limit_method = 'ANGLE'


def body(col, label, mat, vertices, faces, parent=None, uv=None):
    data = bpy.data.meshes.new(label)
    data.from_pydata(vertices, [], faces)
    data.materials.append(mat)
    if uv is not None:
        tex = data.uv_layers.new(name='Canvas UV')
        coords = np.array(uv, dtype=np.float32)
        idx = np.empty(len(data.loops), dtype=np.int32)
        data.loops.foreach_get('vertex_index', idx)
        tex.data.foreach_set('uv', coords[idx].ravel())
    data.update()
    return obj(col, label, data, parent)


CORNERS = ((-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),
           (-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1))
PANELS = ((0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7))


def blocks(col, label, mat, basis, pieces, radius=0, segments=2):
    """An editable mesh per prefabricated panel, with separate slats."""
    verts, faces = [], []
    for x, y, z, w, h, d in pieces:
        i = len(verts)
        verts.extend((x+a*w/2, y+b*h/2, z+c*d/2) for a,b,c in CORNERS)
        faces.extend(tuple(i+k for k in f) for f in PANELS)
    o = body(col, label, mat, verts, faces)
    o.matrix_basis = basis
    bevel(o, radius, segments)
    return o


def spline(quad):
    u, v = (xyz(quad[k]) for k in ('u', 'v'))
    unit, up = u.normalized(), v.normalized()
    n = unit.cross(up).normalized()
    basis = Matrix([unit, up, n]).transposed().to_4x4()
    basis.translation = xyz(quad['p'])
    return basis, u.length, v.length


def front_plane(col, label, q, mat, tile=None, atlas=(1024, 1024), ripple=False, offset=.002, parent=None):
    basis, w, h = spline(q)
    if tile:
        x, y, dx, dy = tile
        u0, v0 = (x+2)/atlas[0], 1-(y+dy-2)/atlas[1]
        du, dv = (dx-4)/atlas[0], (dy-4)/atlas[1]
    else:
        u0, v0, du, dv = 0, 0, 1, 1
    nu, nv = (48, 20) if ripple else (1, 1)
    pits, uv, faces = [], [], []
    for j in range(nv+1):
        for i in range(nu+1):
            u, v = i/nu, j/nv
            t, dz = v, offset
            if ripple:
                t += .12*abs(2*u-1)*(1-v)
                dz += (.009 + .037*(1-t)) * (math.sin(u*26+.77*t)+.35*math.sin(u*47-1.4*t))
            pits.append(((u-.5)*w, (t-.5)*h, dz))
            uv.append((u0+du*u, v0+dv*t))
            if i and j:
                k = j*(nu+1)+i
                faces.append((k-nu-2, k-nu-1, k, k-1))
    o = body(col, label, mat, pits, faces, parent=parent, uv=uv)
    o.matrix_basis = basis
    if ripple:
        o.data.polygons.foreach_set('use_smooth', np.ones(len(faces), dtype=bool))
        m = o.modifiers.new('毡布厚度', 'SOLIDIFY')
        m.thickness = .005
    return o


def load_parts():
    groups = {}
    for filename, keys in (('stand-interior.blend', NEW), ('看台竞技场.blend', BASE)):
        with bpy.data.libraries.load(str(MODELS / filename), link=False) as (lib, selected):
            selected.collections = [next(name for name in lib.collections
                                         if name.split(' · ')[-1] == key) for key in keys]
        for key, c in zip(keys, selected.collections, strict=True):
            if c.get('asset_name') != key:
                raise RuntimeError('Missing model ' + key)
            if c.asset_data:
                c.asset_clear()
            c.use_fake_user = False
            # A single local copy clears Blender's weak append path. All hall
            # seats still share this dataset, without a file reference.
            groups[key] = [(o.data.copy(), o.matrix_basis.copy(),
                            [(m.get('slot',''), m.get('rgb')) for m in o.data.materials])
                           for o in c.objects if o.type == 'MESH']
    return groups


ASSET_LABELS = dict(standSeat='俱乐部座椅',standSeatLOD='轻量座椅',standArray='线阵音响',
                    standCanopy='弧顶灯肋',standCoffer='檐口灯槽',doubleDoor='入口双扇门',
                    rigSpot='桁架射灯',luminousFin='墙面灯柱',roofFrame='屋架',aisleLamp='过道足灯')


def instance_material(asset, slot, rgb, side):
    blue = side < 0
    if slot == 'glowRail':
        if asset == 'standCoffer' or side == 0:
            return finish('琥珀 · 暗槽', 0xFFAD65, .36, .1, 4.7)
        return (finish('冰蓝 · 灯芯', 0x5fc7ff, .31, .08, 4.35) if blue else
                finish('紫晶 · 灯芯', 0xbca4ff, .31, .08, 4.15))
    if slot == 'glowDiffuser':
        return finish('暖白 · 散光板', 0xffdca7, .27, 0., 4.7)
    if slot == 'cloth':
        return (finish('苍蓝 · 天鹅绒', 0x415d80, .83, .0, fibre=267) if blue else
                finish('靛紫 · 天鹅绒', 0x544a6f, .83, .0, fibre=267))
    if slot == 'shell':
        return finish('椅壳 · 蓝石墨', 0x273650, .37, .25, fibre=-227)
    if slot == 'accent':
        return (finish('蓝色嵌条', 0x518cb4, .32, .54) if blue else
                finish('紫色嵌条', 0x917bc4, .32, .54))
    if slot == 'metal':
        return finish('钛金 · 收边', 0xcea16d, .26, .72, fibre=-342)
    return finish('铸件 · %06X' % rgb, rgb, .35, .48)


def model(col, source, asset, transform, side, code=''):
    """Directly editable parts. Linked mesh data preserves the repeated design."""
    prefix = (code+' · ' if code else '') + ASSET_LABELS[asset]
    anchor = obj(col, prefix)
    anchor.matrix_basis = transform
    anchor['source_asset'] = asset
    anchor['source_file'] = 'stand-interior.blend' if asset in NEW else '看台竞技场.blend'
    if code:
        anchor['seat'] = code
    for i, (data, basis, slots) in enumerate(source[asset]):
        part = obj(col, (code or ASSET_LABELS[asset])+' · '+(slots[0][0] or '骨架')+f' {i+1:02d}',
                   data, anchor)
        part.matrix_basis = basis
        for m, (slot, rgb) in zip(part.material_slots, slots, strict=True):
            replacement = instance_material(asset, slot, rgb, side)
            if not data.get('finished'):
                data.materials[m.slot_index] = replacement
            if m.material != replacement:
                m.link = 'OBJECT'
                m.material = replacement
        data['finished'] = True
    return anchor


def tinted_model(col, name, item, mat, parent=None):
    def decode(k):
        a = np.frombuffer(base64.b64decode(item[k]), dtype='<u4' if k == 'ix' else '<f4').reshape(-1,3)
        if k in ('p','n'):
            a = a[:,[0,2,1]].copy()
            a[:,1] *= -1
        return a
    points, normals, tint, indices = map(decode, ('p','n','c','ix'))
    o = body(col, name, mat, points.tolist(), indices.tolist(), parent)
    o.matrix_basis = matrix(item['matrix'])
    geo = o.data
    colors = geo.color_attributes.new(name='Grandstand', type='FLOAT_COLOR', domain='POINT')
    rgba = np.ones((len(tint), 4), dtype=np.float32)
    rgba[:,:3] = tint
    colors.data.foreach_set('color', rgba.ravel())
    geo.polygons.foreach_set('use_smooth', np.ones(len(indices), dtype=bool))
    geo.normals_split_custom_set_from_vertices(normals.tolist())
    return o


def mascot_mark(room):
    if room['capacity']==16:
        return (room['sideAisleCenter']-.072, room['seats'][4]['height'], room['seats'][4]['z']+.36)
    return (room['sideAisleEdge']+.94, 0, room['seats'][0]['z']-.43)


def audience(col, data):
    people = folder(col, '球迷 · 跟随所选动作的关节层级', 2)
    pc = finish('观众 · 球衣', 0x4088aa, .74, paint=True)
    scarves = finish('观众 · 编织围巾', 0xba563e, .75, fibre=360, paint=True)
    for fan in data['fans']:
        pieces = []
        name = fan['seat']
        for i, item in enumerate(fan['pieces']):
            o = tinted_model(people, name+' · '+item['key'], item, pc if i else scarves,
                             pieces[item['parent']] if i else None)
            # Three profiles graze the bottom of the screen by 1–2 cm.
            # Give just those viewers a slightly shorter seated upper body.
            if i == 2 and ((data['room']['capacity'] == 16 and name in ('B06','D05'))
                           or (data['room']['capacity'] == 6 and name == 'C05')):
                o.scale.z *= .954
            if not i:
                o.name = name + ' · 球迷与围巾'
                o['gesture'] = fan['gesture'] or 'rest'
                o['source'] = 'stand-fans-model.js'
            pieces.append(o)
    mascot = folder(col, '吉祥物 · 阿橙', 2)
    cat = obj(mascot, '阿橙 · high')
    cat['source'] = 'orange-cat.js'
    room = data['room']
    cat.location = xyz(mascot_mark(room))
    cat.rotation_euler.z = math.atan2(-cat.location.x, room['entrance']['z']+cat.location.y)
    cat.scale = (1.23,)*3
    for item in data['mascot']:
        o = tinted_model(mascot, '阿橙 · '+item['key'].replace('orange',''), item,
                         finish('阿橙 · 橘白', 0xff9027, .60, paint=True), cat)
        o['source_asset'] = item['key']


def structure(room, source, cols, parts, palette):
    width, roof = room['width'], room['screenHeight']+2.85
    sh, sw = room['screenHeight'], room['screenWidth']
    front, back = room['screenZ'], room['maxZ']
    screen = dict(p=(0, sh/2+1, front+.055),u=(sw,0,0),v=(0,sw*9/16,0),key='screen')
    display = front_plane(cols['display'], '大屏 · 16∶9', screen, palette['poster'], offset=0)
    display['source'] = SCREEN_SOURCE
    display['width_m'] = sw
    display['screen_height_m'] = sw*9/16
    for part in parts:
        key = part['key']
        t = matrix(part['matrix'])
        x,y,z = t.translation
        col = cols['room']
        if key == 'standArray' or y > -front-.84:
            col = cols['display']
        elif key == 'doubleDoor' or y < -back+.7:
            col = cols['entry']
        elif key in ('standCanopy', 'roofFrame', 'rigSpot') or z > roof-.73:
            col = cols['roof']
        elif key in ('aisleLamp',) or z < 1.54:
            col = cols['steps']
        if key not in ('solid','lit'):
            model(col, source, key, t, part['side'])
            continue
        k = part['color']
        rgb = palette.get(k, k)
        if key == 'lit':
            if k in ('rowMarker','cove'):
                mat = finish('琥珀 · 轴线', 0xffb66f, .34, .05, 4.7)
            elif k in ('leftAisle','rightAisle'):
                mat = finish('行道 · '+k, rgb, .26, .16, 2.05)
            else:
                mat = finish('线光 · '+k, rgb, .28, .1, 3.4)
            label = '导光带 · '+k
        else:
            if k == 'metal' or k == 0x556174:
                mat = finish('护边 · %06X'%rgb, rgb, .25, .74)
            else:
                mat = finish('面板 · %06X'%rgb, rgb, .44, .24, fibre=-140)
            label = {'tiers':'座席台阶','floor':'幕前地台','wall':'实墙','metal':'金属饰边',
                     'pier':'声学隔墙','soffit':'吊顶'}.get(k,'包边')
        pos, rot, scale = t.decompose()
        s = tuple(abs(v) for v in scale)
        basis = Matrix.Translation(pos) @ rot.to_matrix().to_4x4()
        blocks(col, label, mat, basis, [(0,0,0,*s)], min(.019,min(s)*.2))


def fabric_wall(col, q):
    k = q['key']
    t,w,h = spline(q)
    if k == 'recess':
        # Warm grazing light picks up real relief at the ledge and screen apron.
        n = round(w/.106)
        f = finish('蜂蜜铜 · 吸音槽', 0x946447, .41, .48, fibre=-143)
        blocks(col,'铜色吸音格栅',f,t,
               [((i+.5-n/2)*w/n, 0, 0, w/n*.47, h-.028, .058) for i in range(n)],.008)
        blocks(col,'嵌边灯 · 暖白',finish('琥珀 · 暗槽',0xffad65,.36,.1,4.7),t,
               [(0,h/2-.012,.034,w-.026,.018,.027)], .004)
    elif k == 'roof':
        blocks(col,'天花 · 暗肋',finish('深海蓝 · 粗纹',0x182339,.55,.22),t,
               [(0,(i-7.5)*h/16,.018,w-.024,h/16-.045,.038) for i in range(16)],.005,1)
    elif k == 'dado':
        f = finish('蓝钢 · 静压箱',0x29354c,.42,.54)
        blocks(col,'回风罩',f,t,[((i-3.5)*w/8,0,.009,w/8-.017,h-.026,.024) for i in range(8)],.006)
        f = finish('静压箱 · 百叶',0x0e1520,.35,.61)
        blocks(col,'回风百叶',f,t,
               [((i-3.5)*w/8,(j-4.5)*.079+.09,.027,w/8-.125,.028,.014) for i in range(8)
                for j in range(10)], .004, 1)
    else:
        wall = k.startswith('wall')
        n = 15 if wall else 24
        rows = 3 if wall else 1
        f = (finish('侧墙 · 蓝黑吸音布',0x35405b,.8,.08,fibre=156) if wall else
             finish('端墙 · 缎面',0x324059,.48,.26,fibre=132))
        blocks(col,'吸音饰板',f,t,
               [((i+.5-n/2)*w/n, (j+.5-rows/2)*h/rows, .008, w/n-.021, h/rows-.026,
                 .032+.016*(i%2)) for i in range(n) for j in range(rows)], .01, 2)
        if wall:
            f = finish('吸音饰板 · 枪灰封边',0x435675,.29,.62)
            blocks(col,'不锈钢分隔',f,t,
                   [(0,(j-.5)*h/rows,.011,w-.048,.01,.012) for j in range(2)])


def finishes(cols, data, files):
    cap = data['room']['capacity']
    def canvas(name):
        file = files / (name+str(cap)+'.png')
        file.write_bytes(base64.b64decode(data[name]))
        return texture(('指引 · ' if name == 'atlas' else '地贴 · ')+str(cap), file)
    art, sheet = canvas('floorAtlas'), canvas('atlas')
    marks = {'B':(1792,768,128,128),'C':(1920,768,128,128),'D':(1792,896,128,128),
             'E':(1920,896,128,128),'exit':(1792,640,256,120)}
    seat_ids = {s['label']:(i%4*160,i//4*128,160,128) for i,s in enumerate(data['room']['seats'])}
    atlas = dict(sign=(0,512,1024,128),flagL=(640,0,192,512),flagR=(832,0,192,512),
                 left=(0,640,512,128),right=(512,640,512,128),grille=(832,768,192,256))
    floor1 = finish('地面 · 蓝灰毡',0x222b43,.47,.18,fibre=132)
    floor2 = finish('地面 · 石墨毡',0x1e2840,.52,.16,fibre=143)
    for q in data['art']:
        k = q['key']
        if k in marks:
            c = cols['entry'] if k=='exit' else cols['steps']
            front_plane(c,'导视 · '+k,q,finish('导视 · 地贴 '+str(cap),0x9e8862,.55,glow=.69,
                        image=art),marks[k],(2048,1024),offset=.002)
        elif k == 'floor':
            t,w,h = spline(q)
            i = round(2*t.translation.x/w)+round(2*t.translation.y/h)
            blocks(cols['steps'],'方毯',floor1 if i%4<2 else floor2,t,
                   [(0,0,.001,w-.011,h-.009,.006)],.002)
        else:
            col = cols['roof'] if k=='roof' else cols['room']
            fabric_wall(col,q)
    for q in data['signs']:
        k = q['key']
        if k in seat_ids:
            mat = finish('座位号码 · '+str(cap),0x928d7e,.42,.1,.85,image=sheet)
            front_plane(cols['ids'],k+' · 座号',q,mat,seat_ids[k],offset=.001)
        elif k == 'recess':
            fabric_wall(cols['room'],q)
        elif k.startswith('flag'):
            mat = finish('应援旗 · '+str(cap),0x3774a2,.81,glow=.19,fibre=208,image=sheet)
            front_plane(cols['flags'],'电竞旗 · '+('左' if k=='flagL' else '右'),q,mat,atlas[k],ripple=True)
        elif k == 'grille':
            front_plane(cols['display'],'音箱 · 防尘网',q,
                        finish('声学金属网 · '+str(cap),0x344053,.45,.51,image=sheet),atlas[k])
        else:
            sign = k == 'sign'
            col = cols['display' if q['p'][2]<0 else 'entry'] if sign else cols['flags']
            mat = finish(('品牌灯箱 · ' if sign else '排号 · ')+str(cap),0x6f7375,.33,.14,
                         1.32 if sign else .85,image=sheet)
            front_plane(col,'看台 | GRANDSTAND' if sign else '分区路牌',q,mat,atlas[k],offset=.005)
            if sign:
                # Chamfered return on each edge of the lightbox.
                t,w,h = spline(q)
                blocks(col,'灯箱 · 黄铜折边',finish('灯箱 · 钛灰边框',0xa58e70,.30,.73),t,
                       [(0,side*(h/2+.023),.001,w+.063,.017,.031) for side in (-1,1)], .004)


def aim(o, pos, look):
    o.location = xyz(pos)
    o.rotation_euler = (xyz(look) - o.location).to_track_quat('-Z','Y').to_euler()


def lighting(col, room):
    large = room['capacity']==16
    roof, half = room['screenHeight']+2.85, room['width']/2
    sw, cy = room['screenWidth'], room['screenHeight']/2+1
    front, back = room['screenZ'], room['maxZ']
    bays = 6 if large else 5
    depth = (back-front)/bays
    def area(label, pos, aim_at, width, height, watts, rgb, spread=135):
        lamp = bpy.data.lights.new(label,'AREA')
        lamp.energy = watts if large else watts*.64
        lamp.color = color(rgb)
        lamp.shape = 'RECTANGLE'
        lamp.size, lamp.size_y = width, height
        lamp.spread = math.radians(spread)
        ob = obj(col,label,lamp)
        aim(ob,pos,aim_at)
        return ob
    area('银幕反射 · 冰白',(0,cy,front+.135),(0,1.38,3),sw*.93,sw*.53,516,0x94c8ff,137)
    area('幕底槽 · 金色',(0,.92,front+.186),(0,.04,front-.01),sw*.95,.12,66,0xffa054,87)
    area('顶光 · 厅中央',(0,roof-.89,2),(0,1.05,1.45),sw*.57,5.8,147,0xa9c5ff,98)
    area('入场 · 柔光',(0,roof-1.,back-2.),(0,1.7,back-3.4),half,3.,139,0x8fb8f5,121)
    area('暖光 · 座区背板',(0,roof*.60,room['seats'][-1]['z']+4.3),(0,1.26,1),half*.816,2.55,96,0xffce9f,114)
    cx,cy_cat,cz = mascot_mark(room)
    area('阿橙 · 柔光', (cx-1.20,cy_cat+2.44,cz+1.87),
         (cx,cy_cat+.74,cz),1.26,1.17,9 if large else 15,0xffd4a1,67)
    for side in (-1,1):
        cold = 0x6ac6ff if side<0 else 0xad94ff
        cove = 3.32 if large else 2.95
        x = side*(half-.52)
        area('阵列音箱 · 掠光',(x*.858,cy+sw*.235,front+1.49),(x*.92,cy,front),
             1.68,1.35,104,cold,90)
        for j in range(bays):
            z = front+(j+.5)*depth
            # Looking across the room, local X of these lamps follows the wall.
            area('侧墙 · 洗墙',(x-side*1.23,roof-.69,z),(x,cove+2.95,z),
                 depth*.92,.26,121,cold,118)
            area('檐下 · 琥珀',(x-side*.304,cove-.084,z),(x,cove-.86,z),
                 depth-.42,.075,28,0xff9a49,95)
            if j:
                area('灯带 · 天棚反光',(side*half*.61,roof-.69,z-depth*.5),
                     (side*half*.68,roof,z-depth*.5+.04),half*.42,.11,27,cold,116)
        for seat in room['seats']:
            if seat['column'] != (2 if large else 3):
                continue
            y, z = seat['height'], seat['z']
            area('地脚 · '+seat['label'][0], (x-side*.51,y+.192,z+.28),
                 (x-side*1.28,y,z+.28),.75,.056,4.31,cold,84)
        area('观众轮廓 · 冷光',(side*half*.67,roof*.48,.31),(side*1.4,1.1,3.56),
             4.19,1.98,118,cold,99)
        area('观众轮廓 · 暖光',(side*half*.64,roof*.48,room['seats'][-1]['z']+1.75),
             (side*2.7,1.1,3.56),3.,1.28,76,0xff994d,92)
        area('入口 · 洗墙',(side*half*.47,roof-.92,back-1.95),(side*half*.47,1.75,back),
             half*.68,.34,209,0xffbd78,135)
        gleam = area('幕墙 · 落地反光',(side*sw*.29,.32,front+.235),(side*sw*.29,.08,front+1.54),
             sw*.34,.19,9.2,cold,145)
        gleam.data.shape = 'ELLIPSE'


def cameras(scene, col, room):
    large = room['capacity']==16
    front, sw, sh = room['screenZ']+.055, room['screenWidth'], room['screenHeight']
    center = sh/2+1
    target = (0,center,front)
    aspect = 16/9
    positions = {s['label']:s for s in room['seats']}
    def lens(frame, name, origin, look, mm):
        label = f'{frame:02} · '+name
        cam = bpy.data.cameras.new(label)
        ob = obj(col,label,cam)
        aim(ob,origin,look)
        cam.clip_start = .035
        cam.clip_end = 150
        cam.sensor_fit = 'HORIZONTAL'
        cam.lens = mm
        cam.display_size = .145
        cam.passepartout_alpha = 1.
        marker = scene.timeline_markers.new(label,frame=frame)
        marker.camera = ob
        return ob
    # Architectural shift keeps the portal and screen vertical while framing
    # the viewer's seats in the foreground.
    eye = (0,5.39,15.4) if large else (0,3.72,9.46)
    hero = lens(1,'全厅 · 中轴',eye,(0,eye[1],front),28.9 if large else 31.1)
    hero.data.shift_y = ((2.92 if large else 2.05)-eye[1])/(eye[2]-front)*hero.data.lens/36
    lens(2,'侧廊 · 看台',(-5.45,4.04,11.75) if large else (-3.62,2.90,6.85),
         (1.33 if large else .89,2.65 if large else 1.75,front*.46),21.4 if large else 23.3)
    lens(3,'银幕前 · 观众席',(1.32,1.72,-5.57) if large else (.78,1.69,-5.52),
         (0,1.85 if large else 1.83,2.34 if large else -.2),23 if large else 30)
    for frame, label in enumerate(SEATS[room['capacity']],4):
        seat = positions[label]
        # The web player fits the four screen corners in an oblique projection.
        origin = (seat['x'], seat['height']+1.42, seat['z']-.08)
        eye = xyz(origin)
        inv = (xyz(target)-eye).to_track_quat('-Z','Y').inverted()
        slope = .31
        for dx in (-.5,.5):
            for dy in (-.5,.5):
                p = inv @ (xyz((dx*sw, center+dy*sw*9/16, front))-eye)
                slope = max(slope, abs(p.x)/-p.z/(aspect*.89), abs(p.y)/-p.z/.76)
        cam = lens(frame, '入座 · '+label, origin,target,36/(2*aspect*slope))
        cam['seat'] = label
    lens(8 if large else 6, '细节 · 座椅与织物',
         (-4.28,2.26,2.29) if large else (2.84,2.03,.75),
         (-2.77,1.47,4.38) if large else (1.10,1.33,2.77),34)
    x,y,z = mascot_mark(room)
    lens(9 if large else 7, '细节 · 阿橙', (x+.36,1.59+y,z+3.24),(x,.72+y,z),34)
    # Match scene.js/lobbyView() at the scene’s 16:9 aspect ratio.
    depth = room['entrance']['z']+(.84 if large else .48)
    height = 5.58 if large else 4.26
    distance = depth-front
    half = (sw*.5/distance)/min(.69*aspect,.715)
    pitch = math.atan2(center-height,distance)-math.atan(.166*half)
    last = 10 if large else 8
    lens(last, '实机首页 · 16∶9', (0,height,depth), (0,height+math.tan(pitch)*distance,front),
         36/(2*aspect*half))
    scene.frame_start, scene.frame_end = 1,last
    scene.camera = hero
    scene.frame_set(1)


def configure(scene, threads):
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 24
    scene.cycles.preview_samples = 8
    scene.cycles.use_denoising = True
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.cycles.sample_clamp_indirect = 3.1
    scene.cycles.seed = 71
    scene.render.compositor_device = 'CPU'
    scene.render.compositor_denoise_device = 'CPU'
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = threads
    scene.render.resolution_x, scene.render.resolution_y = 1920,1080
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.use_stamp_filename = False
    scene.render.filepath = '//renders/'+scene.name+'-'
    scene.unit_settings.system = 'METRIC'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.world = bpy.data.worlds.new('夜色 · '+scene.name)
    scene.world.color = (.016,.026,.04)
    sky = scene.world.node_tree.nodes.get('Background')
    sky.inputs['Color'].default_value = (.014,.026,.062,1)
    sky.inputs['Strength'].default_value = .17
    # A subtle lens halo, editable in Blender's native compositor.
    tree = bpy.data.node_groups.new('镜头 · 光晕 / '+scene.name,'CompositorNodeTree')
    scene.compositor_effects.new('光晕').node_group = tree
    tree.interface.new_socket(name='Image',in_out='OUTPUT',socket_type='NodeSocketColor')
    layers = tree.nodes.new('CompositorNodeRLayers')
    layers.scene = scene
    glow = tree.nodes.new('CompositorNodeGlare')
    glow.location = (320,0)
    glow.inputs['Type'].default_value = 'Fog Glow'
    glow.inputs['Threshold'].default_value = 1.17
    glow.inputs['Strength'].default_value = .39
    glow.inputs['Size'].default_value = .36
    out = tree.nodes.new('NodeGroupOutput')
    out.location = (620,0)
    tree.links.new(layers.outputs['Image'], glow.inputs['Image'])
    tree.links.new(glow.outputs['Image'], out.inputs['Image'])


def hall(scene, source, data, files, poster, threads):
    room = data['room']
    cap = room['capacity']
    scene.name = ('01 · 中央放映厅' if cap == 16 else '02 · 好友放映厅') + f' · {cap} 座'
    scene['capacity'] = cap
    scene['source'] = 'venue-layout.mjs / venue-interior.js'
    scene['theme'] = 'esports'
    scene['seated_views'] = ', '.join(SEATS[cap])
    bpy.context.window.scene = scene
    configure(scene,threads)
    cols = {}
    for key, name, tag in (
            ('display','01 · 银幕与音响',2),('room','02 · 声学围护',4),
            ('roof','03 · 灯肋与屋架',4),('steps','04 · 台阶与过道',4),
            ('entry','05 · 入口',5),('flags','06 · 旗帜与引导',3),
            ('seats','07 · 观众座椅',5),('people','08 · 观众与阿橙',2),
            ('lights','09 · 光线',3),('cameras','10 · 机位',6)):
        cols[key] = folder(scene.collection,f'{cap} / '+name,tag)
    structure(room, source, cols, data['fixtures'], dict(data['finish'],poster=poster))
    cols['ids'] = folder(cols['seats'],f'{cap} · 座号',5)
    finishes(cols,data,files)
    for lod in (False,True):
        key = 'standSeatLOD' if lod else 'standSeat'
        bank = folder(cols['seats'],f'{cap} · '+('轻量座椅 / 备用' if lod else '精细座椅 / 使用中'),5)
        bank.hide_viewport = bank.hide_render = lod
        for seat in room['seats']:
            at = xyz((seat['x'],seat['height'],seat['z']))
            model(bank,source,key,Matrix.Translation(at),seat['x'],seat['label'])
    audience(cols['people'],data)
    lighting(cols['lights'],room)
    cameras(scene,cols['cameras'],room)
    print('Assembled',scene.name,len(scene.objects),'objects',flush=True)


def build(out, captures, threads):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    source = load_parts()
    poster = cinema_poster()
    initial = bpy.context.scene
    with tempfile.TemporaryDirectory() as temp:
        for i, file in enumerate(captures):
            data = json.loads(file.read_text(encoding='utf-8'))
            scene = bpy.data.scenes.new('厅') if i else initial
            hall(scene,source,data,Path(temp),poster,threads)
    bpy.context.window.scene = initial
    bpy.context.view_layer.update()
    bpy.data.orphans_purge(do_recursive=True)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type != 'VIEW_3D':
                continue
            s = area.spaces.active
            s.region_3d.view_perspective = 'CAMERA'
            s.region_3d.view_camera_zoom = 8
            s.overlay.show_overlays = False
            s.shading.type = 'MATERIAL'
            s.shading.use_scene_lights = True
            s.shading.use_scene_world = True
            s.shading.color_type = 'TEXTURE'
            s.clip_start = .03
            s.clip_end = 260
    save(out)


def save(out):
    bpy.context.preferences.filepaths.save_version = 0
    bpy.context.preferences.filepaths.file_preview_type = 'NONE'
    bpy.ops.wm.save_as_mainfile(filepath=str(out), compress=True, relative_remap=False)


def display_in(scene):
    # Identify the screen by its physical aperture even in an older hall.
    screen, = (o for o in scene.objects if 'screen_height_m' in o and 'width_m' in o)
    return screen


def screen_node(display):
    tree = display.active_material.node_tree
    node, = (n for n in tree.nodes if n.type == 'TEX_IMAGE')
    if not any(link.to_node.type == 'EMISSION' for link in node.outputs['Color'].links):
        raise ValueError('Screen texture must feed the emission material directly')
    return node


def refresh_screen(source, out):
    # Preserve the editable cameras, materials, lights, audience and seat banks.
    bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=True, use_scripts=False)
    screens = [display_in(scene) for scene in bpy.data.scenes]
    if len(screens) != 2 or screens[0].active_material != screens[1].active_material:
        raise ValueError('Expected two halls with one shared display material')
    node = screen_node(screens[0])
    previous = node.image
    node.image = screen_image()
    for display in screens:
        display['source'] = SCREEN_SOURCE
    if previous and not previous.users:
        bpy.data.images.remove(previous)
    node.image.name = '大屏 · ' + SCREEN_FILE.name
    node.label = node.image.name
    save(out)


def clear_view(scene, screen):
    # A physically placed camera cannot push heads behind an always-on-top CSS
    # player. Check every seated camera against the rendered aperture instead.
    bpy.context.window.scene = scene
    bpy.context.view_layer.update()
    deps = bpy.context.view_layer.depsgraph
    w, h = screen['width_m'], screen['screen_height_m']
    checks = 0
    for eye in (o for o in scene.objects if o.type=='CAMERA' and o.get('seat')):
        origin = eye.matrix_world.translation
        for row in range(17):
            n = 121 if row < 4 else 23
            y = (-.4999 + row/16*.9998)*h
            for i in range(n):
                world = screen.matrix_world @ Vector((((i+.5)/n-.5)*w,y,0))
                hit, _, _, _, item, _ = scene.ray_cast(deps,origin,(world-origin).normalized())
                if not hit or item != screen:
                    raise ValueError(f'{eye.name} obstructed by {item.name if item else "missing screen"}')
                checks += 1
    print('Unobstructed screen samples',checks,flush=True)


def verify(path, frame, which, render, width, samples, threads):
    bpy.ops.wm.open_mainfile(filepath=str(path),load_ui=False,use_scripts=False)
    assert not bpy.data.libraries, 'Unexpected linked assets'
    assert not bpy.utils.blend_paths(absolute=False, packed=False), 'Unpacked path or weak library link'
    assert not bpy.data.texts and not bpy.data.sounds and not bpy.data.movieclips
    packed = [i for i in bpy.data.images if i.source=='FILE']
    assert all(i.packed_file and i.packed_file.size and i.size[0]>0 for i in packed)
    # A single --from-capture snapshot also makes a valid standalone hall.
    assert sorted(s['capacity'] for s in bpy.data.scenes) in ([6], [16], [6, 16])
    assert len(packed) == 1+2*len(bpy.data.scenes)
    image, = (i for i in packed if i.filepath == '//textures/' + SCREEN_FILE.name)
    assert image.size[0]*9 == image.size[1]*16
    assert sha256(image.packed_file.data).hexdigest() == image['source_sha256']
    print('Packed screen', image.name, tuple(image.size), image['source_sha256'], flush=True)
    active = None
    shared = None
    for s in bpy.data.scenes:
        cap = s['capacity']
        models = [o.get('source_asset') for o in s.objects]
        assert set(NEW+BASE).issubset(models)
        assert models.count('standSeat') == models.count('standSeatLOD') == cap
        assert set(SEATS[cap]) == {o.get('seat') for o in s.objects if o.type=='CAMERA' and o.get('seat')}
        assert s.camera and s.frame_current==1
        assert len(s.timeline_markers) == s.frame_end
        display = display_in(s)
        assert display['source'] == SCREEN_SOURCE and screen_node(display).image == image
        assert shared is None or shared == display.active_material
        shared = display.active_material
        clear_view(s, display)
        for marker in s.timeline_markers:
            assert marker.camera and marker.camera.type=='CAMERA'
            s.frame_set(marker.frame)
            assert s.camera == marker.camera
        s.frame_set(1)
        if cap == which:
            active = s
        print('Checked',s.name,len(s.objects),'objects,',len(s.timeline_markers),'cameras',flush=True)
    print('Packed',len(packed),'images. No external libraries or scripts.',flush=True)
    if not render:
        return
    if not active or frame not in [m.frame for m in active.timeline_markers]:
        raise ValueError('No camera at selected frame in that scene')
    bpy.context.window.scene = active
    active.frame_set(frame)
    active.cycles.device = 'CPU'
    active.render.threads_mode = 'FIXED'
    active.render.threads = threads
    active.render.use_stamp_filename = False
    if width:
        active.render.resolution_x = width
        active.render.resolution_y = round(width*9/16)
    if samples:
        active.cycles.samples = samples
    active.render.filepath = str(render)
    bpy.ops.render.render(write_still=True,scene=active.name)
    assert render.stat().st_size > 500
    print('Rendered',render,active.camera.name,flush=True)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    command = cli.add_mutually_exclusive_group(required=True)
    command.add_argument('--capture',type=Path,help='Write one local snapshot to a new JSON file')
    command.add_argument('--build',type=Path,help='Create a new self-contained Blender scene')
    command.add_argument('--verify',type=Path,help='Reopen a scene and check all camera markers')
    inputs = cli.add_mutually_exclusive_group()
    inputs.add_argument('--from-capture',type=Path,nargs='+',help='Use saved JSON snapshots when building')
    inputs.add_argument('--from-scene',type=Path,help='Refresh the lobby screen in a copy of an existing dual hall')
    cli.add_argument('--channel',default='chrome',help='Playwright browser channel')
    cli.add_argument('--room',type=int,choices=(16,6),default=16)
    cli.add_argument('--render',type=Path,help='Write an actual PNG after building or verifying')
    cli.add_argument('--frame',type=int,default=1)
    cli.add_argument('--width',type=int)
    cli.add_argument('--samples',type=int)
    cli.add_argument('--threads',type=int,choices=range(1,9),default=3)
    args = cli.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv[1:])
    if (args.from_scene or args.from_capture) and not args.build:
        cli.error('Specify a new --build output when using a scene or snapshots')
    for p in (args.capture,args.build,args.render):
        if p:
            if p.exists():
                cli.error('Use a new output path to preserve your work: '+str(p))
            p.parent.mkdir(exist_ok=True,parents=True)
    if args.capture:
        snapshot(args.capture,args.room,args.channel)
        return
    if args.build and args.build.suffix.lower() != '.blend':
        cli.error('Use --build with a .blend file name')
    if args.render and args.render.suffix.lower() != '.png':
        cli.error('Use --render with a .png file name')
    if (args.samples is not None and args.samples < 1) or (args.width is not None and args.width < 32):
        cli.error('Choose a positive sample count and a width of at least 32 pixels.')
    global bpy, np, Vector, Matrix, AX
    import bpy
    import numpy as np
    from mathutils import Vector, Matrix
    AX = Matrix(((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1)))
    if args.from_scene:
        refresh_screen(args.from_scene.resolve(),args.build.resolve())
    elif args.build:
        with tempfile.TemporaryDirectory() as temp:
            captures = args.from_capture
            if not captures:
                captures = [Path(temp)/(str(k)+'.json') for k in (16,6)]
                for path in captures:
                    snapshot(path,int(path.stem),args.channel)
            build(args.build.resolve(),captures,args.threads)
    verify((args.build or args.verify).resolve(),args.frame,args.room,
           args.render.resolve() if args.render else None,args.width,args.samples,args.threads)


if __name__ == '__main__':
    main()
