from urllib.parse import urlsplit
from playwright.sync_api import expect
from test_host_screen import visit


def test_repeated_picker_change_reuses_join_in_progress_and_keeps_seat(visit):
    page = visit('mode=guest&room=REPEAT18&theme=esports&capacity=6')
    probes = []
    joins = []

    def count_join(request):
        path = urlsplit(request.url).path
        if path == '/arena-mode':
            probes.append(path)
        if path == '/arena-room/events':
            joins.append(path)

    page.on('request', count_join)
    # Some interfaces dispatch both picker changes when changing room size.
    # Deliver the duplicate while /arena-mode is still pending.
    page.evaluate("""()=>{
        const size=document.querySelector('#roomCapacity')
        size.value='16'
        size.dispatchEvent(new Event('change',{bubbles:true}))
        document.querySelector('#venueTheme').dispatchEvent(new Event('change',{bubbles:true}))
    }""")
    expect(page.locator('#presence')).to_have_text('1 / 16 人')
    assert len(probes) == len(joins) == 1
    page.click('#autoSeat')
    expect(page.locator('#seatStatus')).to_contain_text('已入座',timeout=18000)
    selected=page.locator('#seatStatus').inner_text()
    page.evaluate("""()=>{
        for(const id of ['venueTheme','roomCapacity']){
            document.getElementById(id).dispatchEvent(new Event('change',{bubbles:true}))
        }
    }""")
    expect(page.locator('#presence')).to_have_text('1 / 16 人')
    expect(page.locator('#seatStatus')).to_have_text(selected)
    assert len(probes) == len(joins) == 1
