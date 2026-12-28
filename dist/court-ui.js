import {matchClock} from './match-clock.mjs'
import {mountCoach} from './coach.js';
import {mountCourtHUD,hudMarkup} from './court-hud.js'
import {createCourtSound} from './court-sound.js'
import {gameAudioButton} from './game-audio.js'
import { createCourtView } from './court-view.js';
import { attachControls } from './court-input.js';

export function initCourt(action, getRoom) {
  let dialog = null,coach,hud,gauge;
  let canvas = null;
  let sport = null;
  let selfId = '';
  let game = null;
  let view = null;
  let detach = null;
  let rafId = 0;
  let lastTime = 0;
  let joining = false;
  let generation = 0;
  let onExit = null;
  const sound=createCourtSound()

  function ensureDOM() {
    if (dialog) return;

    dialog = document.createElement('dialog');
    dialog.id = 'liveCourt';
    dialog.setAttribute('aria-labelledby','courtTitle')
    dialog.innerHTML = `
      <canvas id="courtCanvas" tabindex="-1"></canvas>
      <button id="courtExit" type="button" title="退出比赛 (Esc)">退出</button>
      <div id="courtLobby">
        <img id="courtPoster" alt="" draggable="false">
        <div class="courtIntro">
          <div class="courtBrand"><i></i>GRANDSTAND</div>
          <h2 id="courtTitle"></h2>
          <p class="courtRules"></p>
          <div id="courtGuide"></div>
          <div class="courtPick">选择队伍<span>空位由电脑补齐</span></div>
          <div class="court-select courtChoices">
            <button data-side="0" data-role="field">蓝队</button>
            <button data-side="1" data-role="field">橙队</button>
            <button data-side="0" data-role="keeper" hidden>蓝队门将</button>
            <button data-side="1" data-role="keeper" hidden>橙队门将</button>
          </div>
          <div id="courtError" role="alert"></div>
        </div>
      </div>
      <div id="courtPlay" hidden>
        ${hudMarkup}
        <div id="courtStick"><i></i></div>
        <div class="courtActions">
          <button data-move="shoot">投篮</button>
          <button data-move="pass">传球</button>
          <button data-move="skill">技能</button>
          <button data-move="dash">冲刺</button>
          <button data-move="jump" hidden>封盖</button>
        </div>
        <span id="courtKeys"></span>
      </div>
    `;
    document.body.appendChild(dialog);
    coach=mountCoach(dialog.querySelector('#courtPlay'));
    hud=mountCourtHUD(dialog,coach)
    gameAudioButton(dialog,'courtAudio',()=>dialog.open,()=>{if(view)sound.start()})
    gauge=dialog.querySelector('#courtGauge')

    canvas = dialog.querySelector('#courtCanvas');

    dialog.querySelector('#courtExit').addEventListener('click', () => {
      close();
    });

    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      close();
    });

    const selectBtns = dialog.querySelectorAll('.court-select button');
    selectBtns.forEach(btn => {
      btn.addEventListener('click', async () => {
        if (joining) return;
        joining = true;
        sound.start()
        selectBtns.forEach(b => b.disabled = true);
        const errEl = dialog.querySelector('#courtError');
        errEl.textContent = '';

        const gen = generation;
        try {
          const res = await action('court', {
            cmd: 'join',
            sport,
            team: Number(btn.dataset.side),
            role: btn.dataset.role
          });
          if (gen !== generation || !dialog || !dialog.open) return;
          if (res === 204) {
            dialog.querySelector('#courtLobby').hidden = true;
            dialog.querySelector('#courtPlay').hidden = false;
            startView();
          } else if (res === 409) {
            errEl.textContent = '该位子已被占用，请选择其他位置';
          } else {
            errEl.textContent = '加入失败，请重试';
          }
        } catch (err) {
          if(gen===generation)errEl.textContent = '网络错误，请重试';
        } finally {
          if(gen===generation){
            if(!view)sound.dispose()
            joining = false;
            selectBtns.forEach(b => b.disabled = false);
          }
        }
      });
    });
  }

  function startView() {
    try {
      view = createCourtView(canvas, sport);
    } catch (e) {
      if (dialog && dialog.open) {
        dialog.querySelector('#courtLobby').hidden = false;
        dialog.querySelector('#courtPlay').hidden = true;
        const errEl = dialog.querySelector('#courtError');
        if (errEl) {
          errEl.textContent = '渲染初始化失败';
        }
        action('court', { cmd: 'leave', sport });
      }
      return;
    }

    detach = attachControls(
      dialog,
      sport,
      selfId,
      () => game,
      (fields) => action('court', { cmd: 'move', sport, ...fields })
    );

    canvas.focus({preventScroll:true})
    lastTime = performance.now();
    tick();
  }

  function tick() {
    rafId = requestAnimationFrame((now) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      if (view && game && !matchClock.paused) {
        view.render(game, selfId, Math.min(dt,.08),gauge);
        hud.update(game,selfId,detach.intent,view)
        sound.update(game,selfId)
      }

      tick();
    });
  }

  function close(notify = true) {
    generation++;

    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    const entered=!!detach||joining
    if (detach) {
      detach();
      detach = null;
    }
    if (view) {
      view.dispose();
      view = null;
    }
    sound.dispose()
    coach?.reset();
    hud?.reset()
    game = null;
    joining = false;

    if (sport && entered) {
      action('court', { cmd: 'leave', sport }, true);
    }

    if (dialog && dialog.open) {
      dialog.close();
      document.dispatchEvent(new Event("courtvisibility"));
    }

    const lobby = dialog && dialog.querySelector('#courtLobby');
    const play = dialog && dialog.querySelector('#courtPlay');
    if (lobby) lobby.hidden = false;
    if (play) play.hidden = true;

    const errEl = dialog && dialog.querySelector('#courtError');
    if (errEl) errEl.textContent = '';

    sport = null;
    const exit = onExit;
    onExit = null;
    if (notify && typeof exit === 'function') exit();
  }

  function open(s, back) {
    ensureDOM();

    const room = getRoom();
    if (!room || room.status !== 'joined' || dialog.open) return false;
    onExit = back;

    selfId = room.selfId || '';
    sport = s;
    dialog.dataset.sport = s;
    dialog.querySelectorAll('.court-select button').forEach(b=>b.disabled=false)
    dialog.querySelector('#courtClear').hidden=true
    hud.reset()
    gauge.style.left=gauge.style.top=''
    gauge.hidden=true
    dialog.querySelector('#courtReadout').textContent='';

    const gamesPanel = document.getElementById('gamesPanel');
    if (gamesPanel) {
      gamesPanel.hidden = true;
    }

    const hoops=sport==='basketball'
    const poster='./assets/'+(hoops?'basketball':'football')+'.jpg'
    dialog.querySelector('#courtPoster').src=window.arenaFiles?.[poster]||poster
    dialog.querySelector('#courtTitle').innerHTML=hoops?'半场篮球 <i>2<small>v</small>2</i>':'三人足球 <i>3<small>v</small>3</i>'
    dialog.querySelector('.courtRules').textContent=hoops?'先得 11 分获胜　 /　24 秒进攻':'先进 3 球获胜　 /　双人配合 + 门将'
    const keys=hoops?
      [['持球','方向键移动，Shift 加速。E 假投，左右 + E 变向，Q 后撤。'],
       ['进攻','S 传球或要球。点 D 快投，按满自动出手，冲到篮下可扣篮。'],
       ['防守','F 抢断，A 封盖或争板。换球权后先出黄线。']]:
      [['跑位','方向键或 WASD 移动，Shift 加速，C 冲刺。'],
       ['进攻','E 传球或要球，Q 变向或抢断。按住空格左右瞄准，绿区松开。'],
       ['守门','方向 + 空格侧扑。E 定向出球，Q 快发，限时 8 秒。']]
    const touch=hoops?
      [['突破','推满摇杆加速，横推配合假投键变向。'],
       ['出手','点投篮快投，按满自动出手。冲近篮下可扣篮。'],
       ['争抢','对手出手时点封盖，弹框后点篮板。换球权先出黄线。']]:
      [['跑位','左手摇杆移动，推满加速。传球后斜插接应。'],
       ['射门','按住射门，左右滑动瞄准，绿区松开或按满。'],
       ['守门','横推摇杆点扑救。接球后 8 秒内点出球或快发。']]
    const lines=items=>items.map(([label,desc])=>'<p><b>'+label+'</b>'+desc+'</p>').join('')
    dialog.querySelector('#courtGuide').innerHTML='<div class="pcGuide">'+lines(keys)+'</div><div class="touchGuide">'+lines(touch)+'</div>'
    dialog.querySelectorAll('button[data-role="keeper"]').forEach(b=>b.hidden=hoops)
    dialog.querySelectorAll('button[data-role="field"]').forEach((b,i)=>{
      b.textContent=(i?'橙队':'蓝队')+(hoops?'':'球员')
    })
    dialog.querySelector('#courtLobby').hidden = false;
    dialog.querySelector('#courtPlay').hidden = true;
    const errEl = dialog.querySelector('#courtError');
    if (errEl) errEl.textContent = '';

    dialog.showModal();
    document.dispatchEvent(new Event("courtvisibility"));
    return true;
  }

  document.querySelectorAll('[data-team-court]').forEach(btn => {
    btn.addEventListener('click', () => {
      open(btn.dataset.teamCourt);
    });
  });

  return {
    open,
    receive(g) {
      if (!dialog || !dialog.open || !sport || g.sport !== sport) return;
      game = g;
    },
    close() {
      close(false);
    }
  };
}
