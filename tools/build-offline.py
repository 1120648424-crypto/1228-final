#!/usr/bin/env python3
"""Build the standalone edition from the current dist. Python 3, no network or npm."""
from pathlib import Path
import argparse
import base64
import gzip
import json
import posixpath
import re

ROOT = Path(__file__).resolve().parent.parent
TOOLS = ROOT / 'tools'
DIST = ROOT / 'dist'
OUTPUT = ROOT / '看台.html'
SOURCE_MODULES = {'fan-room.mjs', 'court-session.mjs', 'room-play.mjs'}
IMPORT = re.compile(r"""(\bfrom\s*|\bimport\s*(?:\(\s*)?)(['"])(\.\.?/[^'"\n]+?\.m?js)\2""")
# Direct HTTPS links use native video or Hls.js (including cross-origin
# playlists and segments). Only the official embed endpoints can open frames.
# No external script, image, stylesheet or worker is needed by the stand.
CSP = ("default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; "
       "script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:; "
       "media-src data: blob: https:; connect-src https:; worker-src blob:; "
       "frame-src https://liveshare.huya.com/iframe/ "
       "https://www.bilibili.com/blackboard/live/live-activity-player.html "
       "https://player.bilibili.com/player.html https://www.youtube.com/embed/ https://player.twitch.tv")


def read(path):
    return path.read_text(encoding='utf-8')


def replace(source, old, new):
    if source.count(old) != 1:
        raise ValueError('Expected exactly one build marker: ' + old[:90])
    return source.replace(old, new)


def section(source, start, stop, replacement=''):
    i = source.index(start)
    j = source.index(stop, i + len(start))
    return source[:i] + replacement + source[j:]


def offline_app(s):
    s = re.sub(r"^import .*from './(?:schedule-sync|schedule-player|fixture-preview|home-promo|live-guide)\.js';\n", '', s, flags=re.M)
    s = "import {mountMatchPause} from './offline-pause.js';\n" + s
    s = replace(s, "const mini=schedulePlayer(el('home'));", 'const mini={close(){}};')
    s = replace(s, 'function enterArena(value){', "function enterArena(value){\n if(value?.mode!=='public')return;")
    s = replace(s, " try{history.replaceState(null,'','#'+new URLSearchParams(window.ARENA_ENTRY))}catch{}", '')
    # Keep manual playback. Never connect to a source from a URL fragment,
    # restore a network room, or start a calendar request in a local file.
    s = section(s, 'function restoreRoomLink(', 'stand=initStand(')
    s = s[:s.index('\nrestoreRoomLink();')] + """
mountMatchPause();
el('presence').title='本机观赛';
directSport();window.addEventListener('hashchange',directSport);
"""
    return s


def module_source(path):
    # Overlay selected transports and the launch page only in memory. Formal
    # online sources are never written or copied into a second source tree.
    if path == 'dist/offline-pause.js':
        return read(TOOLS / 'offline-pause.js')
    if path == 'dist/venue-room.js':
        return 'export const standPosition=()=>0;\n' + read(TOOLS / 'offline-room.js')
    if path == 'dist/media.js':
        s = read(DIST / 'media.js')
        return replace(s, "new URL('./vendor/hls.min.js',import.meta.url)", "window.STAND_ASSETS.hls")
    if path == 'dist/stats.js':
        return 'export function initStats(root){root.textContent="联网版提供实时赛事中心。"}'
    if path == 'dist/companion-provider.js':
        return """export function initProvider(){
          return {enabled:()=>false,ready:async()=>{},refresh:async()=>{},
            clearSecret(){},settings:()=>({}),showResult(){}};
        }"""
    if path == 'dist/schedule-sync.js':
        return "export const refreshScores=async()=>({games:[]});"
    if path == 'dist/fan-voice.js':
        return "export const spatialVoice=()=>({sync(){},stop(){},toggle(){},signal(){},locate(){}});"
    if path == 'dist/room-sharing.js':
        return "export const roomSharing=()=>({room(){},sync(){},signal(){},playback(){},clear(){}});"
    if not path.startswith('dist/') and path not in SOURCE_MODULES:
        raise ValueError('Unexpected module outside dist: ' + path)
    s = read(ROOT / path)
    if path == 'dist/app.js':
        return offline_app(s)
    if path == 'dist/companion.js':
        # No user/API settings or keychain client exist in the standalone page.
        s = s.replace("fetch('/arena-companion'", "offlineOnly('/arena-companion'")
        return "const offlineOnly=async()=>{throw Error('离线模式')};\n" + s
    if path == 'dist/coach.js':
        s = section(s, ' review.onclick=async()=>{', ' return {reset,court:', """ review.onclick=()=>{
   if(!current)return;
   const replay=until<=performance.now();
   until=replay?performance.now()+6500:0;
   line.textContent=replay?current.report+'。'+training.summary(current.sport):current.tip;
   review.textContent=replay?'实时':'复盘';
 };
""")
        return replace(s, '发送当前匿名战况给已选 API，可能产生费用', '查看本地训练记录')
    if path == 'dist/fan-hub.js':
        s = section(s, ' async function readFeed(){', ' function remind(m){',
                    """ function readFeed(){text('fFeedNote','离线模式可自建比赛，体验竞猜、应援和纪念票。');}
""")
        s = section(s, " click('fDota',async()=>{", ' function start(demo){')
        s = section(s, " click('acListen',()=>{", " el('nickname').value=data.name")
        s = section(s, ' function say(message){', ' function comment(message,', ' function say(){}\n')
        s = section(s, "     ()=>{const entry=window.ARENA_ENTRY,source=room.source||entry||{};", "     ()=>travel('basketball')", "     ()=>notify('本机版可在包厢入座。好友同看请用联机版。'),\n")
        s = replace(s, "'新建私人好友房'", "'查看包厢说明'")
        s = s.replace('将离开当前观赛厅，创建有独立邀请码的 6 人包厢。','在这里休息或试试入座。')
        return s
    if path in SOURCE_MODULES:
        # Reuse the shipped simulation. A one-member in-page session has
        # neither server identities nor HTTP request bodies or SSE sockets.
        s = s.replace('.unref();', '.unref?.();')
        s = re.sub(r"import \{randomUUID(?:,createHash)?\} from 'node:crypto';",
                   'const randomUUID=()=>crypto.randomUUID();', s)
        if path == 'court-session.mjs':
            s = replace(s, "entry.timer = setInterval(() => {",
                        "entry.timer = setInterval(() => {\n    if(room.isPaused())return;")
            s = section(s, 'function sendSSE(', '/* ── timer lifecycle', """function sendSSE(room,sport){
  const court=getCache(room)[sport]?.g;
  if(court&&findSlot(court,room.member.player.id)>=0)room.member.send('game',{court});
}

""")
        elif path == 'fan-room.mjs':
            s = replace(s, "import {liveGame} from './live.mjs';", 'const liveGame=async()=>null;')
            s = section(s, 'const deliver=', 'const ranking=', "const deliver=(m,data)=>m.send('fan',data);\n")
            s = replace(s, "const uid=createHash('sha256').update(b.token).digest('hex').slice(0,20);",
                        "const uid='single-player';")
            s = s[:s.index('  async function post(request,')] + '  return {action,leave};\n}\n'
    return s


def modules(mesh_dir=None):
    result = {}
    def visit(path):
        if path in result:
            return
        result[path] = None
        def resolve(m):
            target = posixpath.normpath(posixpath.join(posixpath.dirname(path), m[3]))
            visit(target)
            return m[1] + m[2] + '@solo/' + target + m[2]
        if mesh_dir is not None and posixpath.dirname(path) == 'dist/blender':
            code = read(Path(mesh_dir) / posixpath.basename(path))
        else:
            code = module_source(path)
        source = IMPORT.sub(resolve, code)
        if 'import.meta.url' in source or 'node:crypto' in source:
            raise ValueError('Unhandled dependency in ' + path)
        result[path] = source
    visit('dist/app.js')
    # This UMD file is loaded as a classic script only for a selected playlist.
    result['dist/vendor/hls.min.js'] = read(DIST / 'vendor' / 'hls.min.js').split('//# sourceMappingURL=', 1)[0]
    return result


def bundled_files():
    def data_uri(path, mime):
        return 'data:' + mime + ';base64,' + base64.b64encode(path.read_bytes()).decode('ascii')
    files = {}
    for sport in ('basketball','football'):
        files['./assets/' + sport + '.jpg'] = data_uri(DIST / 'assets' / (sport + '.jpg'), 'image/jpeg')
    files['welcomePoster'] = data_uri(DIST / 'assets/welcome.jpg','image/jpeg')
    files['riverPoster'] = data_uri(DIST / 'assets/river.jpg','image/jpeg')
    files['poster'] = data_uri(DIST / 'assets/poster.jpg','image/jpeg')
    voices = sorted((DIST / 'assets/voices').glob('*.mp3'))
    if len(voices) != 22:
        raise ValueError('Original quick voice pack is incomplete')
    crests = sorted((DIST / 'assets/crests').glob('*.png'))
    if len(crests) != 105:
        raise ValueError('Original crest pack is incomplete')
    for crest in crests:
        files['./assets/crests/' + crest.name] = data_uri(crest,'image/png')
    for clip in voices:
        files['./assets/voices/' + clip.name] = data_uri(clip,'audio/mpeg')
    return files


def compact(data):
    return json.dumps(data, separators=(',', ':'), ensure_ascii=False)


def movie_data(name):
    # Keep large strings out of the JS parser. Each inert node represents
    # at most 768 KiB of decoded media and has its own base64 boundary.
    with (DIST/'assets'/(name+'.mp4')).open('rb') as source:
        while part := source.read(768*1024):
            data = base64.b64encode(part).decode('ascii')
            yield f'<script type="application/octet-stream" data-stand-media="{name}">{data}</script>\n'


def build(mesh_dir=None, output=OUTPUT):
    graph = modules(mesh_dir)
    files = bundled_files()
    template = read(DIST / 'index.html')
    template = replace(template, '<html lang="zh-CN">', '<html lang="zh-CN" data-edition="local">')
    template = replace(template, 'href="stand.svg"', 'href="data:image/svg+xml;base64,' + base64.b64encode((DIST/'stand.svg').read_bytes()).decode('ascii') + '"')
    # The media observer uses the dialog's open state. Keep that anchor,
    # with its own accessible name, after removing the remote schedule.
    template = section(template, '<dialog id="fixtureList"', '<dialog id="standFriends"',
                       '<dialog id="fixtureList" aria-label="近期赛事" data-network hidden></dialog>\n')
    template = replace(template, '<body>', '<body><div id="soloLoad" role="status">正在打开看台…</div>')
    template = replace(template, '<meta charset="utf-8">', '<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="'+CSP+'">')
    template = replace(template, '<title>看台 · 沉浸观赛厅</title>', '<title>看台 · 本机观赛厅</title>')
    template = section(template, '  <section id="acConfig"', '  <div id="acDiscuss"', '  <section id="acConfig" hidden></section>\n')
    template = re.sub(r'<link rel="stylesheet" href="([\w-]+\.css)">', lambda m: '<style>\n'+read(DIST / m[1])+'</style>', template)
    template = replace(template, 'url("assets/welcome.jpg")', 'url("'+files['welcomePoster']+'")')
    template = replace(template, '<body>', '<style>\n'+read(TOOLS / 'offline-style.css')+'</style>\n<body>')
    template = replace(template, '<p data-network><b>邀好友</b>', '<p><b>邀好友</b> 用看台.app 或解压联机版启动看台，就能在大厅创建好友房。朋友可用浏览器加入。</p><p data-network><b>邀好友</b>')
    template = template.replace('仅自己可见</small>', '本机记分 · 仅自己可见</small>')
    template = template.replace('启用云端时会将偏好与最近观赛对阵用于回答。', '').replace('启用云端时这两项会按比赛事件调用模型。', '')
    template = template.replace('双方开启后直连，越近听得越清楚。需要本机或 HTTPS 和麦克风权限。','多人语音和邀请功能请用联网版。')
    template = template.replace('>好友</button>', '>资料</button>')
    template = template.replace('进入公共厅并自动选座', '进入本机观赛厅并自动选座')
    template = template.replace('进入公共厅', '进入本机厅')
    template = template.replace('>公共直播厅<', '>本机看直播<')
    code = gzip.compress(compact(graph).encode('utf8'), compresslevel=7, mtime=0)
    script = read(TOOLS / 'offline-loader.js')
    script = replace(script, '__MODULES__', base64.b64encode(code).decode('ascii'))
    script = replace(script, '__ASSETS__', compact(files))
    films = ''.join(tag for name in ('welcome','arena','river') for tag in movie_data(name))
    notice = '\n'.join(read(DIST / 'vendor' / name) for name in ('three-LICENSE', 'hls-LICENSE'))
    notice += '\n快捷语音 / 用户提供的原版音频\n' + read(DIST / 'assets/voices/sources.txt')
    template = replace(template, '<script type="module" src="app.js"></script>',
                       '<!--\n'+notice+'\n-->\n'+films+'<script>\n'+script+'\n</script>')
    if re.search(r'''(?:src|href)=["'](?:https?:|\.{0,2}/)''', template):
        raise ValueError('An external HTML reference remains')
    output.write_bytes(template.encode('utf8'))
    print(f'{output.name}  {output.stat().st_size / 1024**2:.2f} MiB')
    print(f'{len(graph)} modules including welcome film, replay, local players and room assets')


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,default=OUTPUT)
    args=parser.parse_args()
    args.output.parent.mkdir(parents=True,exist_ok=True)
    build(output=args.output)

