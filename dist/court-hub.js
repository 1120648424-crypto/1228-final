import {beginQuick} from './quick-entry.js'
import {initCourt} from './court-ui.js';
import {createVenueRoom} from './venue-room.js';

export function initCourtHub(action, getRoom, quickProfile) {
  let client = null;
  let quickRoom = null;
  let opened = false;
  let timer = null;
  const btns = document.querySelectorAll('[data-quick-court]');
  let finishQuick

  const proxyAction = (type, fields, closing=false) => {
    // Closing a direct room already removes its player server-side.
    // Avoid racing the closed EventSource with a second leave request.
    if(client&&opened&&fields.cmd==='leave'&&closing)return Promise.resolve(204)
    if (client) return client.action(type, fields);
    return action(type, fields);
  };
  const proxyGetRoom = () => client ? quickRoom : getRoom();

  function cleanup(message) {
    clearTimeout(timer); timer = null;
    if (client) { try { client.leave(); } catch(e){} }
    client = null; quickRoom = null; opened = false;
    finishQuick?.(message)
    finishQuick=null
  }


  const controller = initCourt(proxyAction, proxyGetRoom);

  btns.forEach(btn => btn.addEventListener('click', () => {
    const home = document.getElementById('home');
    if (home && home.hidden) return;
    if (client) return;
    const sport = btn.dataset.quickCourt;
    finishQuick=beginQuick(btn,'正在连接快速比赛…')
    if(!finishQuick)return

    client = createVenueRoom({
      quickProfile,
      update(state) {
        if (client !== c) return;
        if (home && home.hidden) { cleanup('房间已关闭'); return; }
        if (state.status === 'full' || state.status === 'local' || (opened && state.status !== 'joined')) {
          if (opened) controller.close();
          cleanup(state.status === 'full' ? '房间已满，请重试' : state.status === 'local' ? '服务断开，请重试' : '服务断开，请重试'); return;
        }
        quickRoom = state;
        if (state.status === 'joined' && !opened) {
          opened = true;
          clearTimeout(timer); timer = null;
          const ok = controller.open(sport, cleanup);
          if (!ok || (home && home.hidden)) cleanup();
        }
      },
      receive(type, data) {
        if (client !== c) return;
        if (type === 'game' && data.court) {
          controller.receive(data.court);
        }
      }
    });

    const c = client;
    timer = setTimeout(() => {
      if (client !== c) return;
      cleanup('连接超时，请重试');
    }, 8000);

    c.join({ theme: sport, capacity: 6, scope: 'quick:' + sport }).catch(e => {
      if (client === c) cleanup('连接失败：' + (e.message || '未知错误'));
    });
  }));

  return controller;
}
