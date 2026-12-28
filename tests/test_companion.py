import os
import re
import time
from viewer_offline import isolate
import pytest
from playwright.sync_api import sync_playwright, expect

URL = os.getenv('VENUE_TEST_URL','http://127.0.0.1:4173')

@pytest.fixture
def page():
    with sync_playwright() as p:
        browser = p.chromium.launch(channel=os.getenv('PLAYWRIGHT_CHANNEL') or None, headless=True)
        tab = browser.new_page(viewport={'width':785, 'height':750})
        isolate(tab, URL)
        errors = []
        tab.on('pageerror', lambda err: errors.append(str(err)))
        tab.goto(URL+'#mode=guest&room=AIWATCH&theme=football')
        expect(tab.locator('#presence')).to_contain_text(' / 6 人')
        yield tab
        browser.close()
        assert not errors, errors

def send(page,text):
    page.fill('#acInput',text)
    page.press('#acInput','Enter')

def enable_stub(page, reply):
    # Provider discovery happens on entry. Complete it before the first chat
    # request, and keep the same mock when the player changes rooms.
    def companion(route):
        if route.request.method == 'GET':
            return route.fulfill(json={'provider':'deepseek','cloud':True,'saved':True})
        return reply(route)
    page.route('**/arena-companion',companion)
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('#presence')).to_contain_text(' / 6 人')
    expect(page.locator('#acStatus')).to_contain_text('DeepSeek')


def test_private_prediction(page):
    page.click('#companionToggle')
    expect(page.locator('#acFormat')).to_have_value('football')
    send(page,'阿森纳 vs 切尔西')
    send(page,'我支持切尔西')
    send(page,'第70分钟，2比1')
    expect(page.locator('#acMinute')).to_have_value('70')
    expect(page.locator('#acBackRight')).to_have_attribute('aria-pressed','true')
    assert int(page.locator('#acOdds span').first.inner_text()[3:-1])>70
    send(page,'我支持谁？')
    expect(page.locator('#acLog p').last).to_contain_text('切尔西')
    send(page,'怎么算的？')
    expect(page.locator('#acLog p').last).to_contain_text('泊松')
    page.set_viewport_size({'width':375, 'height':667})
    assert page.locator('#companionPanel').evaluate('e=>e.scrollWidth<=e.clientWidth')
    expect(page.locator('#acInput')).to_be_in_viewport()
    page.keyboard.press('Escape')
    expect(page.locator('#companionPanel')).to_be_hidden()
    page.click('#companionToggle')
    expect(page.locator('#acA')).to_have_value('2')
    expect(page.locator('#messages')).to_be_empty()
    page.click('#exitArena')
    expect(page.locator('#acLog')).to_be_empty()
    expect(page.locator('#acDock')).to_be_hidden()

def test_chat_context_and_match_reset(page):
    sent = []
    def reply(route):
        sent.append(route.request.post_data_json)
        route.fulfill(json={'reply':'一起看！'})
    enable_stub(page,reply)
    page.click('#companionToggle')
    page.click('#acBackRight')
    send(page,'第42分钟，1:2')
    for text in ['接下来呢','说详细点']:
        send(page,text)
        expect(page.locator('#acLog p').last).to_have_text('一起看！')
    assert '右队' in sent[0]['context'] and '1 : 2' in sent[0]['context']
    assert len(sent[1]['messages'])==3
    page.select_option('#acFormat','bo3')
    send(page,'2:2')
    expect(page.locator('#acA')).to_have_value('0')
    send(page,'1:0')
    expect(page.locator('#acOdds')).to_contain_text('75%')
    send(page,'你好')
    expect(page.locator('#acLog p').last).to_have_text('一起看！')
    assert len(sent[-1]['messages'])==1
    page.select_option('#venueTheme','basketball')
    page.click('#companionToggle')
    expect(page.locator('#acFormat')).to_have_value('basketball')
    send(page,'第36分钟，88:90')
    expect(page.locator('#acB')).to_have_value('90')

def test_mock_local_qwen4_protocol_and_private_reply(page):
    exercise_local_chat(page,real_model=False)


@pytest.mark.skipif(not os.getenv('ARENA_MODEL_TEST'), reason='requires local MLX model')
def test_local_ai(page):
    exercise_local_chat(page,real_model=True)


def exercise_local_chat(page,real_model):
    # The optional real integration route can only request a local provider.
    def local_only(route):
        if route.request.method=='GET':
            return route.fulfill(json=dict(available=True,cloud=False,local=True,localModel='Qwen4',saved=False))
        body=route.request.post_data_json
        if real_model:
            return route.continue_(post_data={**body,'useCloud':False,'provider':'local'})
        route.fulfill(json={'provider':'local','reply':'最后二十分钟，切尔西需要争取下一次控球。'})
    page.route('**/arena-companion',local_only)
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('#presence')).to_contain_text(' / 6 人')
    page.click('#companionToggle')
    send(page,'阿森纳 vs 切尔西')
    send(page,'我支持切尔西')
    send(page,'第70分钟，2比1')
    expect(page.locator('#acStatus')).to_contain_text('本机 API')
    with page.expect_response(lambda r: r.url.endswith('/arena-companion') and r.request.method=='POST',timeout=35000) as response:
        send(page,'接下来如何调整防守阵型？')
    request=response.value.request.post_data_json
    assert request['provider']=='local' and not request['useCloud'] and 'key' not in request
    assert all(item in request['context'] for item in ('阿森纳','切尔西','2 : 1'))
    assert response.value.ok and response.value.json()['reply']
    expect(page.locator('#acLog .pending')).to_have_count(0,timeout=35000)
    expect(page.locator('#acLog p').last).to_have_text(response.value.json()['reply'])
    expect(page.locator('#acStatus')).to_contain_text('本机 API')
    page.screenshot(path='/tmp/arena-companion.png')
    page.set_viewport_size({'width':375,'height':667})
    page.screenshot(path='/tmp/arena-companion-mobile.png')
    page.keyboard.press('Escape')
    page.set_viewport_size({'width':785,'height':750})
    page.click('[data-type=cheer]')
    expect(page.locator('#acBubble')).to_contain_text('切尔西')
    page.screenshot(path='/tmp/arena-companion-dock.png')


def test_guess_and_cinema(page):
    page.click('#autoSeat')
    expect(page.locator('#seatStatus')).to_contain_text('已入座',timeout=15000)
    page.click('#companionToggle')
    page.click('#acPlay')
    page.click('#acPickRight')
    page.click('#acAddRight')
    expect(page.locator('#acLog p').last).to_contain_text('你猜中了')
    expect(page.locator('#acGuess')).to_be_hidden()
    page.click('#acPlay')
    page.click('#acPickRight')
    send(page,'第60分钟，2比2')
    expect(page.locator('#acLog p').last).to_contain_text('没法判断')
    page.click('#acQuiet')
    page.keyboard.press('Escape')
    page.click('[data-type=cheer]')
    expect(page.locator('#acBubble')).to_be_hidden()
    page.click('#walkToggle')
    expect(page.locator('#seatStatus')).to_have_text('在过道')


def test_unavailable_fallback(page):
    # No provider configured. A private score update still works locally.
    posts=[]
    page.on('request',lambda r:posts.append(r.method) if r.method=='POST' and r.url.endswith('/arena-companion') else None)
    page.click('#companionToggle')
    send(page,'你好呀')
    expect(page.locator('#acLog p').last).to_contain_text('尚未启用 API')
    assert posts==[]
    # A configured service may be unreachable, or may give a fallback reason.
    def unavailable(route):
        body={} if len(posts)==1 else {'fallback':'暂时没连上'}
        route.fulfill(status=503,json=body)
    enable_stub(page,unavailable)
    page.click('#companionToggle')
    send(page,'你好呀')
    expect(page.locator('#acLog p').last).to_contain_text('服务连接失败')
    expect(page.locator('#acStatus')).to_contain_text('API 暂不可用')
    send(page,'再试一次')
    expect(page.locator('#acLog p').last).to_contain_text('暂时没连上')
    send(page,'第60分钟，2比2')
    expect(page.locator('#acLog p').last).to_contain_text('同分')
    assert posts==['POST','POST']


def test_home_schedule_and_ask(page):
    page.route('**/arena-schedule',lambda r:r.fulfill(json={'games':[],'unavailable':[]}))
    page.route('**/liquipedia.net/**',lambda route:route.abort())
    page.route('**/arena-broadcasts',lambda r:r.fulfill(json={'games':[]}))
    page.route('**/www.thesportsdb.com/**',lambda route:route.fulfill(json={'events':[
        {'strSport':'Basketball','strLeague':'东区联赛','strTime':'18:30:00','strHomeTeam':'星河队','strAwayTeam':'野狼队'},
        {'strSport':'Tennis','strLeague':'网球公开赛','strTime':'20:00:00','strHomeTeam':'小林','strAwayTeam':'小张'}
    ]}))
    sent=[]
    def reply(route):
        sent.append(route.request.post_data_json)
        route.fulfill(json={'reply':'看看防守篮板。','provider':'deepseek'})
    enable_stub(page,reply)
    expect(page.locator('#homeSchedule')).to_contain_text('星河队')
    page.click('#companionToggle')
    page.click('[data-page=picks]')
    cards=page.locator('#acCards .ac-pick')
    listings=page.locator('#homeSchedule .sched-card')
    excluded=re.compile('示例|缓存')
    eligible=listings.filter(has_not_text=excluded)
    expect(eligible).to_have_count(2)
    expect(cards).to_have_count(eligible.count())
    assert listings.count()>eligible.count()
    for home in listings.all():
        for name in home.locator('b').all_text_contents():
            if excluded.search(home.inner_text()):
                expect(page.locator('#acCards')).not_to_contain_text(name)
            else:
                expect(page.locator('#acCards')).to_contain_text(name)
    page.screenshot(path='/tmp/arena-picks.png')
    page.set_viewport_size({'width':375,'height':667})
    assert page.locator('#acPicks').evaluate('e=>e.scrollWidth<=e.clientWidth')
    cards.filter(has_text='小林').click()
    expect(page.locator('#acDiscuss')).to_contain_text('小林')
    expect(page.locator('.ac-match')).to_be_hidden()
    page.click('#acDiscuss button')
    send(page,'今天有篮球吗？')
    expect(page.locator('.ac-inline-picks .ac-pick')).to_have_count(1)
    page.locator('.ac-inline-picks .ac-pick').click()
    expect(page.locator('#acFormat')).to_have_value('basketball')
    expect(page.locator('#acLeft')).to_have_value('星河队')
    expect(page.locator('#acLog')).to_contain_text('东区联赛')
    send(page,'这场要注意什么？')
    expect(page.locator('#acLog p').last).to_have_text('看看防守篮板。')
    assert len(sent)==1
    # Ordinary chat carries the selected fixture only. The full eligible
    # schedule is checked separately on the recommendation request below.
    assert all(text in sent[0]['context'] for text in ('东区联赛','星河队','野狼队'))
    assert '网球公开赛' not in sent[0]['context'] and 'schedule' not in sent[0]


def test_cloud_controls_and_local_fallback(page):
    sent=[]
    def model(route):
        body=route.request.post_data_json
        sent.append(body)
        action=body.get('action')
        if action:
            route.fulfill(json={'cloud':action in ['connect','resume'],'saved':action!='delete'})
        else:
            route.fulfill(json={'provider':'local','reply':'一起加油！','fallback':'连接失败'})
    page.route('**/arena-companion',model)
    page.click('#companionToggle')
    page.click('[data-page=api]')
    page.set_viewport_size({'width':375,'height':667})
    page.fill('#acKey','sk-testing-placeholder')
    page.click('#acConnect button')
    expect(page.locator('#acKey')).to_have_value('')
    expect(page.locator('#acStatus')).to_contain_text('DeepSeek')
    page.screenshot(path='/tmp/arena-provider.png')
    page.click('[data-page=chat]')
    send(page,'今天心情怎么样？')
    expect(page.locator('#acStatus')).to_contain_text('连接失败')
    assert sent[-1]['useCloud'] and 'key' not in sent[-1]
    page.click('[data-page=api]')
    page.click('#acDisconnect')
    expect(page.locator('#acDisconnect')).to_contain_text('启用已保存')
    page.click('#acDisconnect')
    expect(page.locator('#acStatus')).to_contain_text('DeepSeek')
    page.once('dialog',lambda dialog:dialog.accept())
    page.click('#acDelete')
    expect(page.locator('#acDelete')).to_be_hidden()
    assert sent[-1]['action']=='delete'


def test_suggested_match_is_from_home(page):
    page.route('**/liquipedia.net/**',lambda route:route.abort())
    page.route('**/www.thesportsdb.com/**',lambda route:route.abort())
    sent=[]
    def model(route):
        sent.append(route.request.post_data_json)
        route.fulfill(json={'provider':'deepseek','index':1,'reason':'留意开局的经济分配。'})
    enable_stub(page,model)
    expect(page.locator('#scheduleLiveTag')).to_contain_text('示例数据')
    page.click('#companionToggle')
    send(page,'今晚最值得看哪场？')
    expect(page.locator('#acLog')).to_contain_text('首页暂时没有符合条件的比赛')
    expect(page.locator('#acCount')).to_have_text('0')
    assert not sent

    # Supply real-shaped fixtures for today. The football room ranks the
    # football fixture first, so the mock promotes the second choice (CS2).
    html=f"""<div class="match-ticker-card" data-match-timestamp="{int(time.time())}">
      <a href="/counterstrike/G2" title="G2"></a>
      <a href="/counterstrike/Rival" title="海湾队"></a></div>"""
    page.route('**/liquipedia.net/counterstrike/**',
               lambda r:r.fulfill(json={'parse':{'text':{'*':html}}}))
    page.route('**/www.thesportsdb.com/**',lambda r:r.fulfill(json={'events':[
        {'strSport':'Soccer','strLeague':'城市杯','strHomeTeam':'北岸队','strAwayTeam':'南港队'},
        {'strSport':'Tennis','strLeague':'网球公开赛','strHomeTeam':'小林','strAwayTeam':'小张'}
    ]}))
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('#presence')).to_contain_text(' / 6 人')
    expect(page.locator('#acStatus')).to_contain_text('DeepSeek')
    expect(page.locator('#acCount')).to_have_text('3')
    page.click('#companionToggle')
    send(page,'今晚最值得看哪场？')
    expect(page.locator('#acLog')).to_contain_text('留意开局的经济分配')
    assert len(sent)==1 and sent[0]['intent']=='pick' and sent[0]['useCloud']
    schedule=sent[0]['schedule']
    assert len(schedule)==3
    assert '城市杯' in schedule[0] and 'G2' in schedule[1] and '网球公开赛' in schedule[2]
    assert all(not row.startswith('示例') for row in schedule)
    expect(page.locator('.ac-inline-picks button').first).to_contain_text('G2')
    page.locator('.ac-inline-picks button').first.click()
    expect(page.locator('#acLeft')).to_have_value('G2')
    expect(page.locator('#acFormat')).to_have_value('bo3')


def test_provider_switch_clears_draft_and_chat_context(page):
    requests=[]
    def reply(route):
        if route.request.method=='GET':
            return route.fulfill(json=dict(provider='deepseek',savedProviders=[],cloud=False))
        data=route.request.post_data_json
        requests.append(data)
        if data.get('action'):
            return route.fulfill(json=dict(provider=data['provider'],savedProviders=['gemini','openai'],cloud=True))
        route.fulfill(json=dict(provider=data['provider'],reply='一起看'+data['provider']))
    page.route('**/arena-companion',reply)
    page.click('#companionToggle')
    page.click('[data-page=api]')
    expect(page.locator('#acProvider option')).to_have_count(4)
    page.fill('#acKey','sk-placeholder')
    page.select_option('#acProvider','gemini')
    expect(page.locator('#acKey')).to_have_value('')
    page.fill('#acKey','AIza-placeholder-123')
    page.click('#acConnect button')
    expect(page.locator('#acStatus')).to_contain_text('Gemini')
    page.click('[data-page=chat]')
    send(page,'嗨，今天心情怎么样？')
    expect(page.locator('#companionPanel')).to_contain_text('一起看gemini')
    page.click('[data-page=api]')
    page.select_option('#acProvider','openai')
    page.click('#acDisconnect')
    expect(page.locator('#acStatus')).to_contain_text('OpenAI')
    page.click('[data-page=chat]')
    send(page,'你觉得气氛怎么样？')
    expect(page.locator('#companionPanel')).to_contain_text('一起看openai')
    assert len(requests[-1]['messages'])==1
    assert 'key' not in requests[-1]


def test_late_settings_cannot_retarget_a_key_draft(page):
    page.add_init_script("""{
      const original=window.fetch;
      window.fetch=(url,opts)=>{
        if(url!=='/arena-companion')return original(url,opts);
        if(!opts?.method)return new Promise(resolve=>{
          window.loadSettings=()=>resolve(Response.json({
            provider:'openai',savedProviders:['openai'],cloud:true
          }));
        });
        const {provider}=JSON.parse(opts.body);
        window.targetProvider=provider;
        return new Promise(resolve=>{
          window.finishVerification=()=>resolve(Response.json({provider,savedProviders:['openai',provider],cloud:true}));
        });
      };
    }""")
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('#presence')).to_contain_text(' / 6 人')
    page.click('#companionToggle')
    page.click('[data-page=api]')
    page.select_option('#acProvider','qwen')
    page.fill('#acKey','sk-local-placeholder')
    page.evaluate('window.loadSettings()')
    expect(page.locator('#acStatus')).to_contain_text('OpenAI')
    expect(page.locator('#acProvider')).to_have_value('qwen')
    expect(page.locator('#acKey')).to_have_value('sk-local-placeholder')
    page.click('#acConnect button')
    assert page.evaluate('window.targetProvider')=='qwen'
    expect(page.locator('#acKey')).to_be_disabled()
    expect(page.locator('#acProvider')).to_be_disabled()
    page.evaluate('window.finishVerification()')
    expect(page.locator('#acStatus')).to_contain_text('通义千问')
    expect(page.locator('#acKey')).to_be_enabled()
    expect(page.locator('#acKey')).to_have_value('')
