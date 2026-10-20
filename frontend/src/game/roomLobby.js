// ============================================================
//  게임방 로비 (방 목록 · 만들기 · 참가 · 준비 · 나가기)
//  - 화면 상태만 들고 있고, 방의 정본은 서버 (REST + RoomClient)
//  - 창을 다시 열면 서버에 "내가 들어가 있는 방"을 먼저 물어봄 → 새로고침·재로그인 뒤에도 같은 방으로
// ============================================================
import { roomActive } from './roomClient.js';

export function createRoomLobby({ api, makeClient, onState, onMessage }) {
  let state = { open: false, view: 'list', list: [], room: null, me: null, busy: false, error: '' };
  let client = null, epoch = 0;

  const emit = (patch) => { state = { ...state, ...patch }; onState?.(state); };
  const fail = (e) => emit({ busy: false, error: e?.message || '잠시 뒤에 다시 해 주세요.' });

  function attach(room) {
    if (client?.roomId === room.roomId) { emit({ view: 'room', room, busy: false, error: '' }); return; }
    client?.stop();
    const owner = ++epoch;
    client = makeClient(room.roomId, {
      room: (r) => { if (owner === epoch) emit({ view: 'room', room: r, me: client?.me ?? state.me }); },
      message: (m) => { if (owner === epoch) onMessage?.(m, client); },
      closed: (reason, message) => {
        if (owner !== epoch) return;
        client = null;
        emit({ view: 'list', room: null, error: message || '' });
        onMessage?.({ t: 'bye', reason, message }, null);
      },
    });
    emit({ view: 'room', room, busy: false, error: '' });
  }

  function detach() {
    epoch++;
    client?.stop(); client = null;
  }

  async function run(action) {
    if (state.busy) return;
    emit({ busy: true, error: '' });
    try { await action(); } catch (e) { fail(e); }
  }

  const lobby = {
    get state() { return state; },
    get client() { return client; },
    async open() {
      emit({ open: true, error: '' });
      await run(async () => {
        const mine = await api.mine();
        if (mine && roomActive(mine)) attach(mine);
        else if (client && roomActive(client.room)) emit({ view: 'room', busy: false });
        else { await refreshList(); }
      });
    },
    close() { emit({ open: false }); },
    refresh: () => run(refreshList),
    create: (name, maxPlayers) => run(async () => attach(await api.create(name, maxPlayers))),
    join: (roomId) => run(async () => attach(await api.join(roomId))),
    ready: (on) => run(async () => {
      const room = await api.ready(state.room.roomId, on);
      emit({ busy: false, room: client?.room?.status === room.status ? client.room : room });
    }),
    // 대기 중이면 방에서 빠짐 · 경기 중이면 몰수패 · 끝난 방이면 결과 창 닫기
    leave: () => run(async () => {
      const roomId = state.room?.roomId;
      detach();
      if (roomId) { try { await api.leave(roomId); } catch (e) { if (e?.status !== 404) throw e; } }
      await refreshList();
    }),
    // 끝난 방 정리 (결과를 본 뒤) — 서버 방은 알아서 사라짐
    done() { detach(); emit({ view: 'list', room: null }); },
    // 로그아웃·계정 바뀜
    reset() { detach(); state = { open: false, view: 'list', list: [], room: null, me: null, busy: false, error: '' }; onState?.(state); },
  };

  async function refreshList() {
    const r = await api.list();
    emit({ view: client ? state.view : 'list', list: r?.items || [], busy: false });
  }

  return lobby;
}
