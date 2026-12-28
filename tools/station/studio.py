"""Build the capture-only module graph used by record.py.

Adapted from 看台竞技场 tools/arena_build.py and tools/boot.js. The studio has no
product menu, account data, LAN client or external assets. Keep the Three.js
license in the generated file as well as in the source distribution.
"""
import json
from pathlib import Path
import posixpath
import re

HERE = Path(__file__).resolve().parent
DIST = HERE.parents[1] / 'dist'
IMPORT = re.compile(r"""(\bfrom\s*|\bimport\s*)(['"])(\.\.?/[^'"\n]+?\.m?js)\2""")
ACTORS = {'supporterEye', 'supporterBrow', 'trainerTrim', 'fanPalm'}
CSP = ("default-src 'none'; connect-src 'none'; img-src data: blob:; "
       "script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; "
       "media-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")

def read(path):
    return path.read_text(encoding='utf-8')

def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))

def replace(text, old, new):
    if text.count(old) != 1:
        raise ValueError('Cannot locate camera insertion point: ' + old)
    return text.replace(old, new)

def studio_source(name, sports):
    if name in {'studio.js', 'station-camera.js'}:
        return read(HERE / name)
    # The original release rules differ from intermission games. The pinned
    # files take precedence unless explicitly rendering from another checkout.
    if sports is not None:
        base = sports / 'dist'
    elif (HERE / 'court' / name).is_file():
        base = HERE / 'court'
    else:
        base = DIST
    path = (base / name).resolve()
    if base not in path.parents or not path.is_file() or path.suffix not in {'.mjs', '.js'}:
        raise ValueError('Invalid or missing studio module: ' + name)
    text = read(path)
    if name == 'blender/characters.mjs':
        prefix, mesh = text.split('export default ', 1)
        kit = json.loads(mesh.rstrip(' ;\r\n'))
        if ACTORS - set(kit):
            raise ValueError('Missing Blender athlete components')
        text = prefix + 'export default ' + compact({k:v for k,v in kit.items() if k in ACTORS}) + '\n'
    if name == 'court-view.js':
        text = "import {stationCamera} from './station-camera.js'\n" + text
        text = replace(text, 'e.ring.mesh.visible = isSelf&&!replay;', 'e.ring.mesh.visible = false;')
        text = replace(text, 'if(p.id&&!replay){', 'if(false){')
        text = replace(text, 'const slotCache = [];', 'const modelScope={}; const slotCache = [];')
        text = replace(text, '  scene.userData.scoreRibbon(g,now)',
                       '  stationCamera(camera,modelScope,ballMesh.position,isBB,dt,g.score)\n'
                       '  scene.userData.scoreRibbon(g,now)')
    if not name.startswith('vendor/') and re.search(
            r'\bfetch\s*\(|https?://|XMLHttpRequest|sendBeacon|new WebSocket|import\s*\(|import\.meta', text):
        raise ValueError('Unexpected network or dynamic import in ' + name)
    return text

def graph(sports=None):
    modules, stack = {}, []

    def visit(name):
        if name in modules:
            return
        if name in stack:
            raise ValueError('Module cycle: ' + ' -> '.join(stack + [name]))
        stack.append(name)

        def dep(match):
            child = posixpath.normpath(posixpath.join(posixpath.dirname(name), match[3]))
            visit(child)
            return match[1] + match[2] + '@station/' + child + match[2]

        modules[name] = IMPORT.sub(dep, studio_source(name, sports))
        stack.pop()

    visit('studio.js')
    return modules

def build(target, sports=None):
    modules = graph(sports)
    payload = compact(list(modules.items())).replace('<', r'\u003c')
    credits = read((sports / 'dist' if sports else DIST) / 'vendor' / 'three-LICENSE')
    html = f'''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="{CSP}">
<title>看台 · 放映厅录制</title>
<!-- {credits} -->
<style>{read(HERE/'station.css')}</style>
<main id="liveCourt">
<canvas id="courtCanvas" tabindex="-1"></canvas><div id="courtGauge" hidden></div>
<div id="bug"><i></i>看台 <em>回放</em></div><div id="broadcast"></div>
</main><script type="application/json" id="embedded">{payload}</script>'''
    html += r"""
<script>
window.studioReady=(async()=>{
  const files=document.getElementById('embedded')
  const urls=Object.create(null)
  try{
    const payload=JSON.parse(files.textContent)
    files.remove()
    for(const [key,text] of payload){
      const source=text.replace(/@station\/([a-zA-Z0-9_./-]+\.m?js)\b/g,(_,dep)=>{
        if(!urls[dep])throw Error('Missing studio module '+dep)
        return urls[dep]
      })
      urls[key]=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
    }
    window.studio=await import(urls['studio.js'])
  }finally{
    for(const url of Object.values(urls))URL.revokeObjectURL(url)
  }
})()
</script></html>"""
    target.write_text(html, encoding='utf-8')
    print('studio', len(modules), 'modules,', target.stat().st_size, 'bytes', flush=True)
