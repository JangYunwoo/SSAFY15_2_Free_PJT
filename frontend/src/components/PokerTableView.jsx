import { useEffect, useRef, useState } from 'react';
import { pokerApi } from '../api/pokerApi.js';
import { pokerSeatView } from '../game/pokerSeatView.js';
import { BoardSlots, CardroomHand, ChipTransfer, CardroomChip } from './cardroom/LiveCards.jsx';
import { cardroomSeats } from './cardroom/motion.js';
import CasinoExchangeButton from './CasinoExchangeButton.jsx';
import PokerRoomChat from './PokerRoomChat.jsx';
import PokerLobby from './PokerLobby.jsx';
import PokerWinner from './PokerWinner.jsx';

const STREETS = { preflop: '프리플롭', flop: '플롭', turn: '턴', river: '리버' };
export default function PokerTableView({ room, rooms, name, setName, rounds, setRounds, buyIn, setBuyIn, amount, setAmount, busy, loading, error, perform, act, accept, engine, onBackToGames, backToGames }) {
  const [help, setHelp] = useState(false), helpButton = useRef(null), panel = useRef(null);
  useEffect(() => {
    const target = room ? panel.current?.querySelector('.poker-actions .primary:not(:disabled),.poker-next-actions .primary:not(:disabled)') || panel.current?.querySelector('.casino-quick-exchange-trigger') : panel.current?.querySelector('.poker-create-trigger');
    target?.focus();
  }, [room?.id]);
  const mine = room?.players.find(player => player.id === room.me), hand = room?.myHand, actions = room?.actions;
  const best = new Set(hand?.complete ? hand.cards : []), roundId = `${room?.id}:${room?.hand}`;
  const awards = new Map((room?.phase === 'showdown' ? room.awards : []).map(award => [award.id, award]));
  const target = Number(amount), validRaise = Number.isSafeInteger(target) && target <= actions?.max && (target >= actions?.min || target === actions?.max);
  const funded = room?.players.filter(player => !player.left && player.chips > 0).length || 0;
  const host = room?.host === room?.me, ownResult = room?.settlements?.find(row => row.id === room.me);
  const closeHelp = () => { setHelp(false); helpButton.current?.focus(); };
  const onKeyDown = event => {
    if (help && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeHelp(); }
    if (event.key === 'Tab') {
      const controls = [...event.currentTarget.querySelectorAll('button:not(:disabled),input:not(:disabled),summary,[tabindex="0"]')].filter(el => el.getClientRects().length);
      if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
    }
  };
  return <><div id="casinoScrim" aria-hidden="true" /><section ref={panel} className="poker-panel casino-enamel-ui cardroom-panel poker-friends" role="dialog" aria-modal="true" aria-label="크림슨 텍사스 홀덤" onKeyDown={onKeyDown}>
    <header className="poker-header"><div><small>CRIMSON CASINO · CARD ROOM</small><h2>텍사스 홀덤</h2></div><div className="poker-header-buttons"><CasinoExchangeButton engine={engine} /><button ref={helpButton} type="button" aria-expanded={help} onClick={() => setHelp(value => !value)}>? 도움말</button>{onBackToGames && <button type="button" disabled={busy} onClick={backToGames}>‹ 게임 목록</button>}<button type="button" className="poker-close" onClick={() => engine?.closeCasino()} aria-label="포커 창 닫기">×</button></div></header>
    {error && <p className="poker-error" role="alert">{error}</p>}
    {!room ? <PokerLobby {...{ rooms, name, setName, rounds, setRounds, buyIn, setBuyIn, busy, loading, error, perform }} /> : <>
      <div className="poker-table-heading"><b title={room.name}>{room.name}</b><span><strong>{room.roundInSet || 0} / {room.rounds || 3}</strong> 라운드 · 참가 {room.buyIn || 100}칩</span><span>지갑 {Number(room.chipBalance || 0).toLocaleString()}칩</span></div>
      {room.setComplete && <details className="poker-set-summary"><summary>세트 종료 · {ownResult ? `정산 후 손익 ${Number(ownResult.payout - ownResult.buyIn).toLocaleString()}칩` : '정산 결과'}{room.settlementPending ? ' · 정산 중…' : ''}</summary><div>{room.settlements?.map(row => <p key={row.id}><b>{row.name}</b><span>순손익 {row.profit} · 수수료 {row.fee} · 반환 {row.payout}칩</span></p>)}</div></details>}
      <div className="poker-game-layout">
        <div className="cardroom-arena poker-friends-arena">
          <div className="poker-felt"><div className="poker-pot"><CardroomChip amount={room.pot} label="현재 팟" /></div><BoardSlots simple cards={room.board} roundId={roundId} bestCards={best} /><span className="poker-street">{room.phase === 'waiting' ? '친구들을 기다리는 중' : room.phase === 'showdown' ? '쇼다운' : STREETS[room.street]}</span><span className="poker-table-mark" aria-hidden="true">TEXAS HOLD’EM</span></div>
          {cardroomSeats(room.players, room.me).filter(({ position }) => position !== 0).map(({ player, position }) => {
            if (!player || player.left) return <div className="poker-empty-seat" data-seat={position} key={position}>빈 좌석</div>;
            const seat = pokerSeatView(player, room), award = awards.get(player.id);
            return <section key={player.id} data-seat={position} className={`poker-seat${player.id === room.turn ? ' acting' : ''}${award?.winner ? ' winner' : ''}${player.folded ? ' folded' : ''}`}>
              <div className="poker-seat-name"><b title={player.name}>{player.name}</b>{player.dealer && <span className="poker-dealer" title="딜러 버튼">D</span>}</div><span className="poker-seat-stack">{player.chips.toLocaleString()}<small> 칩</small></span>
              <CardroomHand simple className="poker-hole" cards={seat.showCards ? player.cards : []} count={player.inHand ? 2 : 0} roundId={roundId} label={`${player.name} 카드`} />
              <span className="poker-seat-action" title={player.showdownHand?.detail}>{award?.winner ? '♛ ' : ''}{player.showdownHand?.name || seat.label}{award?.winner && <span className="poker-seat-prize"> · +{award.prize.toLocaleString()}칩</span>}</span><ChipTransfer amount={player.bet} roundId={roundId} />
            </section>;
          })}
          <PokerWinner room={room} />
        </div>
        <section className="poker-my-dock" aria-label="내 카드와 행동">
          <CardroomHand simple className="poker-my-cards" cards={mine?.cards || []} count={2} roundId={roundId} bestCards={best} label="내 카드" />
          <div className="poker-my-info"><small>내 칩</small><strong>{mine?.chips.toLocaleString()}<small> 칩</small></strong><div className="poker-my-hand">{hand?.name || '내 카드 대기'}{hand?.detail && <small>{hand.detail}</small>}</div>{awards.get(room.me)?.winner && <span className="poker-own-win">♛ +{awards.get(room.me).prize.toLocaleString()}칩</span>}</div>
          <div className="poker-my-controls">
            {room.phase === 'playing' ? <>
              <div className={`poker-turn${actions?.own ? ' own' : ''}`}><span>{actions?.own ? '내 차례' : `${room.players.find(player => player.id === room.turn)?.name || '상대'} 차례`}</span><span>{room.seconds}초</span></div>
              <div className="poker-time-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, room.seconds / 30 * 100))}%` }} /></div>
              <div className="poker-actions"><button className="fold" disabled={busy || !actions?.own} onClick={() => act('fold')}>폴드</button><button className="primary" disabled={busy || !actions?.own} onClick={() => act(actions.check ? 'check' : 'call')}>{actions?.check ? '체크' : `콜 ${actions?.call || 0}칩`}</button><button disabled={busy || !actions?.canRaise || !validRaise} onClick={() => act('raise')}>레이즈</button><button disabled={busy || !actions?.allin} onClick={() => act('allin')}>올인</button></div>
              <div className="poker-raise-control"><label>총 베팅<input type="number" aria-label="레이즈 후 총 베팅 칩" value={amount} min={Math.min(actions?.min || 0, actions?.max || 0)} max={actions?.max} disabled={busy || !actions?.canRaise} onChange={event => setAmount(event.target.value)} /></label>{[['최소', actions?.min || 0], ['½ 팟', Math.ceil(room.pot / 2)], ['팟', room.pot]].map(([label, value]) => <button type="button" key={label} disabled={busy || !actions?.canRaise} onClick={() => setAmount(String(Math.min(actions.max, Math.max(actions.min, value))))}>{label}</button>)}<span>{actions?.min}–{actions?.max}칩</span></div>
            </> : <div className="poker-next-actions"><p>{room.settlementPending ? '정산을 저장하고 있어요.' : room.setComplete ? '다음 세트를 준비하세요.' : mine?.chips === 0 ? '이번 세트가 끝날 때까지 대기해요.' : host ? room.hand ? '이번 판 종료' : '친구들이 준비되면 시작하세요.' : '방장이 시작할 때까지 기다려 주세요.'}</p>{host && <button className="primary" disabled={busy || room.settlementPending || !room.setComplete && funded < 2} onClick={() => act('start')}>{room.setComplete ? `새 세트 시작 · ${room.buyIn}칩` : room.hand ? '다음 판 시작' : '게임 시작'}</button>}</div>}
          </div>
        </section>
        <PokerRoomChat room={room} onState={accept} />
      </div>
      <footer className="poker-friends-footer"><span>세트 종료 후 정산 · 순이익 수수료 10%</span><button disabled={busy} onClick={() => perform(() => pokerApi.leave(room.id), true)}>방 나가기</button></footer>
    </>}
    {help && <aside className="poker-help-drawer"><header><h3>게임 방법</h3><button autoFocus onClick={closeHelp} aria-label="도움말 닫기">×</button></header><div className="poker-help-body"><p>내 카드 2장과 공유 카드 5장 중 가장 강한 5장으로 겨뤄요.</p><p>체크: 추가 베팅 없이 넘기기<br />콜: 상대 베팅에 맞추기<br />레이즈: 총 베팅액 올리기<br />폴드: 이번 판 포기<br />올인: 남은 테이블 칩 전부</p><p>족보: 스트레이트 플러시 → 포카드 → 풀 하우스 → 플러시 → 스트레이트 → 트리플 → 투 페어 → 원 페어 → 하이 카드</p><p>설정한 판 수가 끝나면 세트 순이익의 10%를 수수료로 차감해 지갑에 반환해요. 다음 세트에는 설정한 칩을 새로 예치해요. 0칩인 사람은 세트 종료까지 대기하며 중도 퇴장은 폴드 후 판이 끝나면 정산해요.</p><p>제한 시간은 30초예요. 시간 초과 시 체크 또는 폴드해요. 창을 닫아도 판은 진행되며, 판이 끝날 때까지 다시 열지 않으면 자동 퇴장해요.</p></div></aside>}
  </section></>;
}
