"""Exercise a local 16-seat room with one observer and 15 real SSE sessions.

PLAYWRIGHT_CHANNEL=chrome python tests/manual/check_full_hall.py --url http://127.0.0.1:4173 --output /tmp/hall
The server must support /arena-room/events. No platform logins or media are used.
Optional --themes football limits the run to one theme. Metrics "contact", "shoe"
and "drift" are the min/max pelvis clearance above the nominal chair, maximum
outsole height error per fan and horizontal seat offset, all in metres.
Draw counts are WebGL submissions for the last rendered stage frame, not FPS.
"""
from contextlib import ExitStack
from http.client import HTTPConnection, HTTPException
import json
from math import pi
from secrets import token_hex
from socket import SHUT_RDWR
from threading import Thread
from urllib.parse import urlencode, urlsplit

from playwright.sync_api import expect, sync_playwright

from _court_browser import enter_stand, local_page, parser, report


class Guest:
    """One local viewer. Keep the event stream drained while the observer renders."""
    def __init__(self, origin, room, theme, seat=None):
        addr = urlsplit(origin)
        self.seat = seat
        self.args = dict(theme=theme, scope='private:' + room, capacity=16, session=token_hex(16))
        self.events = HTTPConnection(addr.hostname, addr.port, timeout=12)
        self.commands = HTTPConnection(addr.hostname, addr.port, timeout=12)
        self.events.request('GET', '/arena-room/events?' + urlencode(self.args))
        self.stream = self.events.getresponse()
        assert self.stream.status == 200
        self.event = self.stream.readline().decode().strip()
        self.start = json.loads(self.stream.readline().decode()[6:])
        if self.events.sock:
            self.events.sock.settimeout(None)
        self.reader = Thread(target=self.drain, daemon=True)
        self.reader.start()

    def drain(self):
        try:
            while self.stream.readline():
                pass
        except (OSError, ValueError, HTTPException):
            pass

    def close(self):
        self.commands.close()
        try:
            if self.events.sock:
                self.events.sock.shutdown(SHUT_RDWR)
        except OSError:
            pass
        self.reader.join(timeout=1)
        self.stream.close()
        self.events.close()

    def send(self, action, expected=204, body=None, **fields):
        query = {**self.args, 'selfId': self.start['selfId'], 'action': action, **fields}
        self.commands.request('POST', '/arena-room/action?' + urlencode(query),
                              body=json.dumps(body) if body else None,
                              headers={'Content-Type': 'application/json'} if body else {})
        resp = self.commands.getresponse()
        resp.read()
        self.commands.close()  # A walkthrough can exceed Node’s keep-alive interval.
        assert resp.status == expected, (action, self.seat['label'], resp.status)

    def place(self, i):
        self.send('fan', body=dict(kind='profile', token=token_hex(16), pals=[],
                                   name='观众 ' + str(i + 1)))
        self.send('appear', style='fan', gender=('male', 'female')[i % 2],
                  outfit=('jersey', 'warmup', 'hoodie', 'jersey')[i % 4],
                  hair=('short', 'long', 'spiky', 'short')[i % 4],
                  jersey=('#eb622f', '#2872be', '#2eb490', '#f29721', '#c63155')[i % 5],
                  hat='cap' if i in (5, 8) else 'none',
                  hairColor=('#36212f', '#532a24', '#241e27')[i % 3],
                  backName=self.seat['label'], kitNumber=f'{i+1:02d}')
        self.send('reserve', seatId=self.seat['label'])
        self.send('move', x=self.seat['approachX'], z=self.seat['approachZ'], yaw=0)


PROBE = """(() => {
 const gl=WebGL2RenderingContext.prototype
 let stats=window.drawStats={calls:0, triangles:0, frames:0}
 for (const fn of ['clear','drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']) {
  const native=gl[fn]
  gl[fn]=function(...args) {
   if(this.canvas.parentElement?.id==='stage') {
    if(fn==='clear'){ stats.calls=stats.triangles=0; stats.frames++ }
    else {
     stats.calls++
     if(args[0]===this.TRIANGLES)
      stats.triangles+=args[fn.startsWith('drawElements')?1:2]*(fn.endsWith('Instanced')?args.at(-1):1)/3
    }
   }
   return native.apply(this,args)
  }
 }
 window.EventSource=class extends EventSource {
  constructor(...args){
   super(...args)
   this.addEventListener('room',e=>window.hallRoom=JSON.parse(e.data))
  }
 }
})()"""

OBSERVE = """async () => {
 const T=await import('/vendor/three.js')
 const {roomForCapacity,chair}=await import('/venue-layout.mjs')
 const seats=roomForCapacity(16).seats
 const update=T.Scene.prototype.updateMatrixWorld
 let hall,cam
 T.Scene.prototype.updateMatrixWorld=function(...params){
  const result=update.apply(this,params)
  const lens=this.children.find(c=>c.isPerspectiveCamera)
  if(lens){hall=this;cam=lens}
  return result
 }
 const minimum=o=>new T.Box3().setFromObject(o,true).min.y
 window.inspectHall=()=>{
  if (!hall||!window.hallRoom) return []
  const rect=document.querySelector('#stage').getBoundingClientRect()
  const out=[]
  for(const viewer of hallRoom.players){
   if(viewer.id===hallRoom.selfId)continue
   const model=hall.getObjectByName('viewer-'+viewer.id)
   if(!model?.visible)continue
   const seat=seats.find(s=>s.label===viewer.seatId)
   const {legs,torso,arms}=model.userData.sportRig
   const pelvis=torso.parent.children.find(c=>c.isMesh&&c.position.y<0)
   const p=model.position.clone()
   const view=p.clone().add(new T.Vector3(0,.89,0)).project(cam)
   const boots=legs.map(l=>minimum(l.ankle.children[1])-seat.height)
   const raised=arms.map(a=>a.elbow.localToWorld(new T.Vector3(0,a.grip,0)).y-seat.height)
   out.push({seat:seat.label,seated:viewer.seated,stand:model.userData.standing,
      hand:Math.max(...raised),action:model.userData.action,
      contact:minimum(pelvis)-seat.height-chair.top,shoe:Math.max(...boots.map(Math.abs)),
      drift:Math.hypot(p.x-seat.x,p.z-(seat.z-.22)),
      xy:[rect.left+(view.x+1)*rect.width/2,rect.top+(1-view.y)*rect.height/2]})
  }
  return out
 }
 return seats
}"""


def run(page, origin, theme, output):
    room = 'AUD' + token_hex(5).upper()
    page.goto(origin, wait_until='domcontentloaded')
    enter_stand(page)
    seats = page.evaluate(OBSERVE)
    stats = {}
    stage = page.locator('#stage')

    def capture(name):
        if output:
            output.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(output / f'{theme}-{name}.png'))
        if name in ('full', 'map', 'picked'):
            return  # The 3D canvas can be paused under modal UI or cinema mode.
        draws = page.evaluate('drawStats')
        stats[name] = {'calls': draws['calls'], 'triangles': draws['triangles']}
        print(theme, name, stats[name], flush=True)

    def wait_pose(expression):
        page.wait_for_function("""expression => {
          const a=inspectHall()
          return a.length===15 && a.every(m=>expression==='standing'?m.stand>.99:
            expression==='cheering'?m.stand>.97 && m.action==='cheer':m.seated&&m.stand<.01)
        }""", arg=expression, timeout=12000)
        return page.evaluate('inspectHall()')

    with ExitStack() as stack:
        guests = []
        for i, seat in enumerate(seats[:-1]):
            fan = Guest(origin, room, theme, seat)
            stack.callback(fan.close)
            assert fan.event == 'event: room'
            fan.place(i)
            guests.append(fan)
        guests[0].send('reserve', seatId=guests[1].seat['label'], expected=409)
        stats['duplicateSeatRefused'] = True
        page.evaluate("hash=>location.hash=hash", f'mode=guest&room={room}&theme={theme}&capacity=16')
        expect(page.locator('#presence')).to_have_text('16 / 16 人', timeout=15000)
        expect(stage).to_have_attribute('data-visible-players', '15')
        expect(stage).to_have_attribute('data-venue-theme', theme)
        overflow = Guest(origin, room, theme)
        stack.callback(overflow.close)
        assert overflow.event == 'event: full', overflow.event
        stats['extraGuestRefused'] = True
        wait_pose('standing')
        page.wait_for_timeout(460)
        capture('standing')
        for fan in guests:
            fan.send('sit', seatId=fan.seat['label'])
        poses = wait_pose('seated')
        page.wait_for_timeout(520)
        capture('entrance')
        for key in ('contact', 'shoe', 'drift'):
            values = [item[key] for item in poses]
            stats[key] = [round(op(values), 5) for op in (min, max)]
        print('contact', stats['contact'], 'shoe', stats['shoe'], 'drift', stats['drift'], flush=True)
        assert max(abs(p['drift']) for p in poses) < .001
        assert max(abs(p['contact']) for p in poses) < .026
        assert max(abs(p['shoe']) for p in poses) < .012
        # Navigate using the same camera inputs as a spectator.
        def walk_until(key, axis, threshold):
            page.keyboard.down(key)
            try:
                page.wait_for_function("""([i,t])=>Number(document.querySelector('#seatStatus')
                    .dataset.playerPosition.split(',')[i])<=t""", arg=[axis, threshold], timeout=30000)
            finally:
                page.keyboard.up(key)

        # A full room staggers arrivals. Line up with the centre aisle first.
        walk_until('a', 0, .28)
        walk_until('w', 1, -4.75)
        page.mouse.move(246, 400)
        page.mouse.down()
        page.mouse.move(246 + pi/.0035, 442, steps=9)
        page.mouse.up()
        page.wait_for_timeout(550)
        capture('seated')
        poses = wait_pose('seated')
        rect = stage.bounding_box()
        stats['framed'] = sum(rect['x'] < x < rect['x'] + rect['width'] and
                              rect['y'] < y < rect['y'] + rect['height']
                              for x, y in (p['xy'] for p in poses))
        assert stats['framed'] == len(guests)
        point = next(p['xy'] for p in poses if p['seat']=='B05')
        page.mouse.click(*point)
        expect(page.locator('#spectatorPanel')).to_be_visible()
        stats['picked'] = page.locator('#spectatorName').inner_text()
        assert stats['picked'] == page.evaluate("hallRoom.players.find(v=>v.seatId==='B05').name")
        capture('picked')
        page.click('#spectatorClose')
        for fan in guests:
            fan.send('reaction', type='cheer')
        cheering = wait_pose('cheering')
        seated_hands = {p['seat']: p['hand'] for p in poses}
        stats['raised'] = sum(p['hand'] > seated_hands[p['seat']] + .20 for p in cheering)
        print('raised', stats['raised'], 'in frame', stats['framed'], flush=True)
        assert stats['raised'] == len(guests)
        capture('cheer')
        wait_pose('seated')
        page.wait_for_timeout(850)
        before = page.evaluate('drawStats.frames')
        page.wait_for_timeout(550)
        stats['idleRedraws550ms'] = page.evaluate('drawStats.frames') - before
        page.click('#openSeatMap')
        expect(page.locator('button[data-state=occupied]')).to_have_count(15)
        expect(page.locator('button[data-state=available]')).to_have_count(1)
        page.click('button[data-seat=B05]')
        expect(page.locator('#seatMapDetails')).to_contain_text('已入座')
        capture('map')
        page.click('button[data-state=available]')
        expect(page.locator('#seatStatus')).to_have_text(seats[-1]['label']+' · 已入座', timeout=130000)
        page.wait_for_function('()=>hallRoom.players.filter(p=>p.seated).length===16')
        stats['seatedCount'] = 16
        page.wait_for_timeout(480)
        capture('full')
        page.click('#walkToggle')
        expect(page.locator('#seatStatus')).to_contain_text('在过道')
        page.click('#exitArena')
        expect(page.locator('#home')).to_be_visible()
    return stats


def main():
    cli = parser(__doc__)
    cli.add_argument('--themes', nargs='+', choices=['esports', 'football', 'basketball'],
                     default=['esports', 'football', 'basketball'])
    args = cli.parse_args()
    result = {}
    with sync_playwright() as api, local_page(api, args.url, (1440, 900)) as page:
        page.add_init_script(PROBE)
        try:
            for theme in args.themes:
                result[theme] = run(page, args.url, theme, args.output)
                report(result, args.output, 'full-hall.json')
        except Exception:
            print('Last observer position', page.evaluate("document.querySelector('#seatStatus')?.dataset.playerPosition"))
            print('Pose sample', page.evaluate("window.inspectHall?.().slice(0,2)"))
            if args.output:
                args.output.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(args.output / 'failure.png'))
            raise


if __name__ == '__main__':
    main()
