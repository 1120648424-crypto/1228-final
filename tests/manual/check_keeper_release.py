"""Use real local room inputs to check the 8-second keeper rule and quick throws."""
from contextlib import ExitStack
from uuid import uuid4
from playwright.sync_api import expect, sync_playwright
from _court_browser import local_page, parser, report


WATCH = """(() => {
  const states=window.framesOut=[]
  const Source=window.EventSource
  window.EventSource=class extends Source{
    constructor(...args){
      super(...args)
      this.addEventListener('game',e=>{
        const g=JSON.parse(e.data).court
        if(!g)return
        const f=g.ball.flight
        states.push({
          frame:Math.round(g.time*1000), keeperAt:Math.round(g.players[2].receivedAt*1000),
          count:g.players.filter(p=>p.id).length,owner:g.ball.owner,passes:g.stats[0].passes,
          from:f?.from,to:f?.to,start:f?Math.round(f.start*1000):null,note:g.notice
        })
      })
    }
  }
})()"""


def play(pw,origin,auto,out):
    with ExitStack() as stack:
        key='keeper-'+uuid4().hex
        sizes=[(1280,780),(390,844)]
        field,keeper=pages=[stack.enter_context(local_page(pw,origin,size,key)) for size in sizes]
        for page in pages:
            page.add_init_script(WATCH)
            page.goto(origin+'/#play=football',wait_until='domcontentloaded')
            page.wait_for_selector('#courtLobby')
        for page,role in zip(pages,('field','keeper')):
            page.click('[data-side="0"][data-role="'+role+'"]')
            expect(page.locator('.courtTop')).to_be_visible()
            expect(page.locator('.soloPause')).to_have_count(0)
        field.wait_for_function("framesOut.at(-1)?.count===2")
        field.keyboard.down('ArrowDown')
        field.keyboard.press('e')
        field.keyboard.up('ArrowDown')
        keeper.wait_for_function("framesOut.at(-1)?.owner===2")
        expect(keeper.locator('[data-move=skill]')).to_have_text('快发')
        expect(keeper.locator('#courtReadout')).to_contain_text('秒后自动出球')
        if auto:
            # A scorecard and the offline pause key cannot freeze other players.
            field.keyboard.press('p')
            field.keyboard.press('e')
            expect(field.locator('#courtReadout')).to_contain_text('门将',timeout=7700)
            expect(keeper.locator('#courtReadout')).to_contain_text('秒后自动出球')
            if out:
                out.mkdir(parents=True,exist_ok=True)
                keeper.screenshot(path=out/'keeper-release.png')
        else:
            keeper.click('[data-move=skill]')
        for page in pages:
            page.wait_for_function('framesOut.some(x=>x.from===2)',timeout=11000)
        a,b=(page.evaluate('framesOut.find(x=>x.from===2)') for page in pages)
        assert a['passes']==b['passes']==2
        assert a['start']==b['start'] and a['to']==b['to'] and a['to'] in (0,1),(a,b)
        held=a['start']-a['keeperAt']
        if auto:
            assert 7999<=held<=8050 and '自动出球' in a['note'],a
        else:
            assert held<8000 and '快发' in a['note'],a
        return {'held_ms':held,'passes':a['passes'],'target':a['to'],'same_release':True}


if __name__=='__main__':
    args=parser(__doc__).parse_args()
    with sync_playwright() as pw:
        data={key:play(pw,args.url,auto,args.output) for key,auto in [('automatic',True),('quick',False)]}
    report(data,args.output,'keeper-release.json')
