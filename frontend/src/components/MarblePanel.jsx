import '../styles/casino-controls.css';
import { useEffect, useRef, useState } from 'react';
import { marbleApi } from '../api/marbleApi.js';
import { newKey } from '../api/v1.js';
import { won, currencyUnit, roomBalance } from '../game/marbleView.js';
import { MarbleLobby, MarbleWaiting } from './marble/MarbleLobby.jsx';
import MarbleTable from './marble/MarbleTable.jsx';
import '../styles/poker.css';
import '../styles/casino-obsidian.css';
import '../styles/cardroom.css';
import '../styles/cardroom-premium.css';
import '../styles/poker-friends.css';
import '../styles/poker-lobby.css';
import '../styles/marble.css';

// 동글마블 창. 방 상태 받기(750ms 폴링 · 창 토큰 · 한 번에 요청 하나 · 오류 뒤 서버 상태로 맞춤)는 홀덤 PokerPanel 과 같은 방식이다.
export default function MarblePanel({ engine, look, onBackToGames }) {
  const [room, setRoom] = useState(null), [rooms, setRooms] = useState([]), [config, setConfig] = useState(null);
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [help, setHelp] = useState(false), [closedResult, setClosedResult] = useState(null);
  const flight = useRef(false), pollFlight = useRef(false), active = useRef(true), current = useRef(null), generation = useRef(0), pollError = useRef(false);
  const accept = (value) => {
    if (!active.current) return;
    if (value && current.current?.id === value.id && value.revision < current.current.revision) return;
    if (value) value.receivedAt = Date.now(); // 남은 시간은 "받은 뒤 흐른 시간"으로 센다
    current.current = value; setRoom(value);
  };
  useEffect(() => {
    active.current = true;
    const windowId = newKey();
    const refresh = async () => {
      if (flight.current || pollFlight.current) return;
      pollFlight.current = true; const owner = generation.current;
      try {
        const value = current.current ? await marbleApi.state(current.current.id, windowId) : await marbleApi.me(windowId);
        if (!active.current || owner !== generation.current) return;
        accept(value);
        if (!value) { const list = await marbleApi.rooms(); if (active.current && owner === generation.current) { setRooms(list.items); setConfig(list.config); } }
        if (active.current && owner === generation.current && pollError.current) { pollError.current = false; setError(''); }
      } catch (e) {
        if (active.current && owner === generation.current) { pollError.current = true; setError(e.message); if (e.status === 404 || e.code === 'MARBLE_INVALID_ACTION') accept(null); }
      } finally { pollFlight.current = false; if (active.current) setLoading(false); }
    };
    refresh(); const timer = setInterval(refresh, 750);
    return () => { active.current = false; clearInterval(timer); if (current.current) void marbleApi.closeWindow(current.current.id, windowId).catch(() => {}); };
  }, []);
  const perform = async (work, leave = false) => {
    if (flight.current) return;
    flight.current = true; generation.current++; pollError.current = false; setBusy(true); setError('');
    try { const value = await work(); accept(leave ? null : value); }
    catch (e) {
      if (active.current) setError(e.message);
      // 응답을 못 받은 요청은 다시 보내지 않고 서버 상태로 맞춘다
      if (current.current) { try { accept(await marbleApi.state(current.current.id)); } catch { /* 다음 폴링이 다시 시도 */ } }
    } finally { flight.current = false; if (active.current) setBusy(false); }
  };
  const act = (body) => perform(() => marbleApi.action(room.id, body));
  const playing = room?.phase === 'playing';
  const resultKey = room?.phase === 'finished' ? room.game.id : null;
  const showTable = playing || (resultKey && closedResult !== resultKey);
  const leave = () => perform(() => marbleApi.leave(room.id), true);
  const back = () => (room ? perform(async () => { await marbleApi.leave(room.id); accept(null); onBackToGames?.(); }, true) : onBackToGames?.());
  return <><div id="casinoScrim" aria-hidden="true" /><section className="poker-panel casino-enamel-ui cardroom-panel poker-friends marble-panel" role="dialog" aria-modal="true" aria-label="동글마블"
    onKeyDown={(event) => { if (help && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setHelp(false); } }}>
    <header className="poker-header"><div><small>CRIMSON CASINO · BOARD ROOM</small><h2>동글마블</h2></div><div className="poker-header-buttons">
      {room && roomBalance(room) != null && <span className="marble-wallet" aria-label={`보유 ${currencyUnit(room.currency)}`}>보유 {won(roomBalance(room), room.currency)}</span>}
      <button type="button" aria-expanded={help} onClick={() => setHelp((value) => !value)}>? 도움말</button>
      {onBackToGames && !playing && <button type="button" disabled={busy} onClick={back}>‹ 게임 목록</button>}
      <button type="button" className="poker-close" onClick={() => engine?.closeCasino()} aria-label="동글마블 창 닫기">×</button></div></header>
    {error && <p className="poker-error" role="alert">{error}</p>}
    {!room ? <MarbleLobby {...{ rooms, config, busy, loading, error }} onCreate={(settings) => perform(() => marbleApi.create(settings, look))} onJoin={(id) => perform(() => marbleApi.join(id, look))} />
      : showTable ? <MarbleTable {...{ room, busy, act }} onCloseResult={() => setClosedResult(resultKey)} />
        : <MarbleWaiting {...{ room, busy, act }} onLeave={leave} />}
    {help && <aside className="poker-help-drawer"><header><h3>게임 방법</h3><button autoFocus onClick={() => setHelp(false)} aria-label="도움말 닫기">×</button></header><div className="poker-help-body">
      <p>모두 같은 금액의 냥 또는 칩을 맡기고 시작해요. 맡긴 재화로 땅을 사고 통행료를 내며, 끝나면 남은 현금과 부동산에 넣은 재화를 그대로 돌려받아요. 수수료는 없어요.</p>
      <p>매 라운드 모두가 동시에 주사위 3개를 굴려 눈의 합만큼 가요. 빈 땅은 살 수 있고, 내 땅에 다시 오면 주택 → 빌딩으로 한 단계씩 올려요.</p>
      <p>통행료: 매입가의 20% · 주택 2배 · 빌딩 4배 · 같은 색 두 칸을 모두 가지면 1.5배 · 피버(마지막 20% 라운드) 2배.</p>
      <p>강탈: 남의 땅에서 통행료에 더해 그 땅 예치금의 20%를 주인에게 내고 30% 확률로 땅과 건물을 가져와요. 한 사람 2번, 땅마다 1번. 주인은 방어권(1번)으로 확률을 15%로 낮출 수 있어요.</p>
      <p>같은 칸을 여럿이 사려 하면 그 라운드 순서가 앞선 사람이 사요. 순서는 라운드마다 한 자리씩 돌아요. 밀린 사람은 잔액이 줄지 않아요.</p>
      <p>현금이 모자라면 예치금이 작은 땅부터 자동으로 정리해서 내고, 다 정리해도 모자라면 파산해요. 창을 닫아도 경기는 계속되고, 선택하지 않으면 사지 않기 · 통행료 내기로 진행돼요.</p>
    </div></aside>}
  </section></>;
}
