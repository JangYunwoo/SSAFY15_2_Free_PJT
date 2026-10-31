import '../styles/casino-controls.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { ROULETTE_MULTIPLIERS } from '../game/rouletteRules.js';
import { visibleRouletteResults } from '../game/roulettePresentation.js';
import { visibleRouletteRooms } from '../game/rouletteLobby.js';
import { sfx } from '../game/sfx.js';
import '../styles/roulette.css';

const STEP = 360 / ROULETTE_MULTIPLIERS.length;
const MAX_PLAYERS = 8;
const colors = { 0: ['#671b2b', '#7c2536'], 1: ['#218276'], 3: ['#397fb7'], 5: ['#d88543'], 10: ['#c6434b'], 20: ['#efc36b'] };
const point = (radius, degrees) => {
  const radians = degrees * Math.PI / 180;
  return [180 + Math.sin(radians) * radius, 180 - Math.cos(radians) * radius];
};
const wedge = (index) => {
  const a = point(164, index * STEP - STEP / 2 + .1);
  const b = point(164, index * STEP + STEP / 2 - .1);
  return `M180 180 L${a[0]} ${a[1]} A164 164 0 0 1 ${b[0]} ${b[1]} Z`;
};

function RouletteWheel({ phase, segment, spunAt, spinKey, revealed, onSettled }) {
  const wheel = useRef(null);
  const pointer = useRef(null);
  const angle = useRef(0);
  const previous = useRef(null);
  useEffect(() => {
    const old = previous.current;
    previous.current = { phase, spunAt };
    const target = Number.isInteger(segment) ? -segment * STEP : 0;
    const animate = old?.phase === 'BETTING' && phase === 'COMPLETE' && old.spunAt !== spunAt
      && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animate) {
      angle.current = target;
      if (wheel.current) wheel.current.style.transform = `rotate(${target}deg)`;
      if (pointer.current) pointer.current.style.transform = 'rotate(0deg)';
      if (phase === 'COMPLETE' && spinKey) onSettled(spinKey);
      return undefined;
    }
    const from = angle.current;
    const delta = ((from - target) % 360 + 360) % 360;
    const to = from - 360 * 6 - delta;
    sfx.rouletteStart();
    let frame;
    let pointerAngle = 0;
    let pointerVelocity = 0;
    let last = performance.now();
    const begin = last;
    const move = (now) => {
      const dt = Math.min((now - last) / 1000, .05);
      last = now;
      const progress = Math.min((now - begin) / 5200, 1);
      const eased = 1 - (1 - progress) ** 3;
      const next = from + (to - from) * eased;
      const pegs = Math.max(0, Math.floor(-next / STEP) - Math.floor(-angle.current / STEP));
      // Spring–damper pointer: every passing rim peg gives it a small impulse.
      pointerVelocity += Math.min(pegs, 4) * Math.min(95, Math.abs(next - angle.current) * 3.2);
      if (pegs > 0) sfx.roulettePeg(Math.min(1, Math.abs(next - angle.current) / STEP));
      pointerVelocity += (-145 * pointerAngle - 20 * pointerVelocity) * dt;
      pointerAngle = Math.max(-17, Math.min(17, pointerAngle + pointerVelocity * dt));
      angle.current = next;
      if (wheel.current) wheel.current.style.transform = `rotate(${next}deg)`;
      if (pointer.current) pointer.current.style.transform = `rotate(${pointerAngle}deg)`;
      if (now - begin < 6100) frame = requestAnimationFrame(move);
      else {
        if (pointer.current) pointer.current.style.transform = 'rotate(0deg)';
        sfx.rouletteStop(ROULETTE_MULTIPLIERS[segment] ?? 0);
        onSettled(spinKey);
      }
    };
    frame = requestAnimationFrame(move);
    return () => cancelAnimationFrame(frame);
  }, [phase, segment, spunAt, spinKey, onSettled]);

  return <div className="roulette-wheel-shell" role="img"
    aria-label={revealed && phase === 'COMPLETE' && segment != null ? `룰렛 결과 ${ROULETTE_MULTIPLIERS[segment] ? `x${ROULETTE_MULTIPLIERS[segment]}` : '꽝'}` : '30칸 세로 룰렛'}>
    <div className="roulette-pointer" ref={pointer} aria-hidden="true" />
    <div className="roulette-wheel-viewport">
    <svg className="roulette-wheel" viewBox="0 0 360 360" ref={wheel} aria-hidden="true">
      <circle cx="180" cy="180" r="177" fill="#2b1921" stroke="#e8b75c" strokeWidth="5" />
      {ROULETTE_MULTIPLIERS.map((multiplier, index) => {
        const color = colors[multiplier][index % colors[multiplier].length];
        const [x, y] = point(135, index * STEP);
        return <g key={index}>
          <path d={wedge(index)} fill={color} stroke="#dbac63" strokeWidth=".55" />
          {multiplier > 0 && <text x={x} y={y} transform={`rotate(${index * STEP}, ${x}, ${y})`}
            textAnchor="middle" dominantBaseline="middle" fill={multiplier === 20 ? '#431322' : '#fff9df'}
            stroke={multiplier === 20 ? '#fff2bd' : '#38101d'} strokeWidth="2.2" paintOrder="stroke"
            fontSize={multiplier >= 10 ? '13' : '16'} fontWeight="900">{`×${multiplier}`}</text>}
        </g>;
      })}
      <circle cx="180" cy="180" r="176" fill="none" stroke="#f6d989" strokeWidth="4" />
      {ROULETTE_MULTIPLIERS.map((_, index) => {
        const [x, y] = point(173, index * STEP);
        return <circle key={index} cx={x} cy={y} r="2.1" fill="#fff2bf" />;
      })}
      <circle cx="180" cy="180" r="31" fill="#581526" stroke="#e8b75c" strokeWidth="6" />
      <circle cx="180" cy="180" r="15" fill="#dfb365" />
    </svg>
    </div>
  </div>;
}

export default function RoulettePanel({ engine, onTutorial }) {
  const state = useUi((s) => s.casino);
  const [now, setNow] = useState(Date.now());
  const [betInput, setBetInput] = useState('100');
  const [roomName, setRoomName] = useState('');
  const [passwordProtected, setPasswordProtected] = useState(false);
  const [createPassword, setCreatePassword] = useState('');
  const [roomSearch, setRoomSearch] = useState('');
  const [passwordRoom, setPasswordRoom] = useState(null);
  const [joinPassword, setJoinPassword] = useState('');
  const [revealedSpinKey, setRevealedSpinKey] = useState(null);
  const handleWheelSettled = useCallback((settledKey) => {
    setRevealedSpinKey(settledKey);
    engine?.revealRouletteResult(settledKey);
  }, [engine]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (state?.roundId) setBetInput(String(state.betAmount ?? 100));
  }, [state?.roundId]);
  if (state?.kind !== 'roulette') return null;
  if (state.loading) return <><div id="casinoScrim" aria-hidden="true" />
    <div className="roulette-loading casino-enamel-ui" role="status">룰렛 정보를 불러오는 중...</div>
  </>;
  if (state.lobby) {
    const rooms = visibleRouletteRooms(state.rooms, roomSearch);
    return <><div id="casinoScrim" aria-hidden="true" /><div className="casino-enamel-ui roulette-panel-frame roulette-lobby-frame">
      <button type="button" className="casino-tutorial-launch" onClick={() => onTutorial?.('roulette')}>튜토리얼</button>
      <section className="casino-enamel-ui roulette-panel roulette-lobby-panel" role="dialog" aria-modal="true" aria-label="크림슨 룰렛 방 목록">
        <header className="roulette-header">
          <div><small>CRIMSON CASINO · MULTIPLAYER</small><h2>크림슨 룰렛</h2></div>
          <button type="button" className="roulette-close" onClick={() => engine?.closeCasino()} aria-label="룰렛 창 닫기">×</button>
        </header>
        {state.error && <p className="roulette-error" role="alert">{state.error}</p>}
        {state.blockedUntil && <p className="roulette-error" role="alert">경고 누적으로 {new Date(state.blockedUntil).toLocaleTimeString()}까지 룰렛을 이용할 수 없어요.</p>}
        <div className="roulette-lobby-grid">
          <form className="roulette-create-room" onSubmit={(event) => {
            event.preventDefault();
            if (passwordProtected && createPassword.length < 4) return;
            engine?.createRouletteRoom(roomName, passwordProtected ? createPassword : null);
          }}>
            <h3>방 만들기</h3>
            <label htmlFor="roulette-room-name">방 이름</label>
            <input id="roulette-room-name" maxLength={30} placeholder="친구들과 즐길 룰렛" value={roomName}
              onChange={(event) => setRoomName(event.target.value)} />
            <label className="roulette-room-private-option" htmlFor="roulette-room-private">
              <input id="roulette-room-private" type="checkbox" checked={passwordProtected}
                onChange={(event) => { setPasswordProtected(event.target.checked); setCreatePassword(''); }} />
              비밀번호 설정
            </label>
            {passwordProtected && <><label htmlFor="roulette-room-password">방 비밀번호</label>
              <input id="roulette-room-password" type="password" autoComplete="new-password" minLength={4} maxLength={30}
                placeholder="4~30자" value={createPassword} onChange={(event) => setCreatePassword(event.target.value)} /></>}
            <button type="submit" disabled={state.busy || !!state.blockedUntil || (passwordProtected && createPassword.length < 4)}>방 만들기</button>
            <p>최대 {MAX_PLAYERS}명 · 게임 중에 입장하면 다음 판부터 참여해요.</p>
          </form>
          <div className="roulette-room-browser">
            <h3>방 목록</h3>
            <label htmlFor="roulette-room-search">방 제목 검색</label>
            <input id="roulette-room-search" type="search" placeholder="방 제목을 입력하세요" value={roomSearch}
              onChange={(event) => setRoomSearch(event.target.value)} />
            <div className="roulette-room-list">
              {rooms.length === 0 && <p className="roulette-empty-rooms">{roomSearch.trim() ? '검색 결과가 없어요.' : '아직 열린 방이 없어요. 첫 방을 만들어 보세요.'}</p>}
              {rooms.map((room) => <div className="roulette-room-row" key={room.id}>
                <div className="roulette-room-details"><strong>{room.name}</strong>
                  <small>{room.hasPassword ? '비밀번호 있음' : '공개방'} · {room.count} / {MAX_PLAYERS}명 · {room.phase === 'BETTING' ? '베팅 중' : room.phase === 'COMPLETE' ? '결과 확인 중' : '시작 준비'} · ROUND {room.roundNo}</small></div>
                {passwordRoom === room.id ? <form className="roulette-join-password" onSubmit={(event) => {
                  event.preventDefault();
                  if (joinPassword) engine?.joinRoulette(room.id, joinPassword);
                }}>
                  <input type="password" aria-label={`${room.name} 비밀번호`} autoComplete="off" placeholder="비밀번호" value={joinPassword}
                    onChange={(event) => setJoinPassword(event.target.value)} />
                  <button type="submit" disabled={state.busy || !!state.blockedUntil || Number(room.count) >= MAX_PLAYERS || !joinPassword}>입장</button>
                </form> : <button type="button" disabled={state.busy || !!state.blockedUntil || Number(room.count) >= MAX_PLAYERS}
                  onClick={() => room.hasPassword ? (setPasswordRoom(room.id), setJoinPassword('')) : engine?.joinRoulette(room.id, null)}>
                  {Number(room.count) >= MAX_PLAYERS ? '가득 참' : '참가'}</button>}
              </div>)}
            </div>
          </div>
        </div>
      </section></div>
    </>;
  }
  if (!state.phase) return <><div id="casinoScrim" aria-hidden="true" /><div className="casino-enamel-ui roulette-panel-frame">
    <button type="button" className="casino-tutorial-launch" onClick={() => onTutorial?.('roulette')}>튜토리얼</button>
    <section className="casino-enamel-ui roulette-panel" role="dialog" aria-modal="true" aria-label="크림슨 룰렛">
      <header className="roulette-header">
        <div><small>CRIMSON CASINO · {state.roomName || 'MULTIPLAYER'}</small><h2>크림슨 룰렛</h2></div>
        <div className="roulette-header-actions"><button type="button" className="roulette-leave-room" disabled={state.busy}
          onClick={() => engine?.leaveRouletteRoom()}>방 나가기</button>
          <button type="button" className="roulette-close" onClick={() => engine?.closeCasino()} aria-label="룰렛 창 닫기">×</button></div>
      </header>
      <p role="alert">{state.error || '룰렛 정보를 불러오지 못했어요.'}</p>
    </section></div>
  </>;
  const { phase, members = [], host, joined, playing, wager, betReady, deadlineAt } = state;
  const spinKey = phase === 'COMPLETE' ? `${state.roundId}:${state.spunAt}` : null;
  const spinPending = phase === 'COMPLETE' && !!spinKey && revealedSpinKey !== spinKey;
  const seconds = Math.max(0, Math.ceil((Date.parse(deadlineAt || 0) - now) / 1000));
  const othersReady = members.filter((seat) => !seat.host && (phase !== 'BETTING' || seat.playing))
    .every((seat) => seat.ready);
  const canAct = joined && !state.busy && !state.loading;
  const betAmount = Number(betInput);
  const validBet = betInput.trim() !== '' && Number.isSafeInteger(betAmount)
    && betAmount >= Number(state.minBet ?? 1)
    && betAmount <= Number(state.coinBalance ?? 0);
  const visibleRecentResults = visibleRouletteResults(state.recentResults, state.roundNo, spinPending);
  return <><div id="casinoScrim" aria-hidden="true" /><div className="casino-enamel-ui roulette-panel-frame">
    <button type="button" className="casino-tutorial-launch" onClick={() => onTutorial?.('roulette')}>튜토리얼</button>
    <section className="casino-enamel-ui roulette-panel" role="dialog" aria-modal="true" aria-label="크림슨 룰렛">
      <header className="roulette-header">
        <div><small>CRIMSON CASINO</small><h2>크림슨 룰렛</h2></div>
        <button type="button" className="roulette-close" onClick={() => engine?.closeCasino()} aria-label="룰렛 나가기">×</button>
      </header>
      <div className="roulette-main">
        <RouletteWheel phase={phase} segment={state.segment} spunAt={state.spunAt}
          spinKey={spinKey} revealed={!spinPending} onSettled={handleWheelSettled} />
        <aside className="roulette-info">
          <div className="roulette-phase">
            <small>ROUND {state.roundNo ?? 0}</small>
            <strong>{phase === 'START' ? '시작 준비' : phase === 'BETTING' ? '베팅 중' : phase === 'COMPLETE' ? spinPending ? '회전 중' : '결과 발표' : '입장 중'}</strong>
            {phase === 'BETTING' && <b className="roulette-timer">{seconds}초</b>}
          </div>
          <section className="roulette-history" aria-label="최근 결과">
            <h3>최근 결과</h3>
            {visibleRecentResults === null ? <p role="status">최근 결과를 불러올 수 없어요. 백엔드를 다시 실행해 주세요.</p> : visibleRecentResults.length ? <ol>
              {visibleRecentResults.map((entry, index) => <li key={entry.roundNo ?? index}>
                <span>#{entry.roundNo}</span>
                <strong className={Number(entry.multiplier) === 0 ? 'roulette-history-miss' : ''}>
                  {Number(entry.multiplier) === 0 ? '꽝' : `×${entry.multiplier}`}
                </strong>
              </li>)}
            </ol> : <p>{spinPending ? '원판이 돌아가고 있어요.' : '아직 완료된 판이 없어요.'}</p>}
          </section>
          <section className="roulette-participants" aria-label="참여자 목록">
            <h3>참여자</h3>
            <div className="roulette-seats">
              {members.map((seat, index) => <div className="roulette-seat" key={seat.playerId ?? index}>
                  <span>{index + 1}</span>
                  <div className="roulette-seat-name">
                    <strong>{seat.nickname}</strong>
                    {seat.host && <em>방장</em>}
                  </div>
                  {seat.wager != null && <small className="roulette-seat-wager">베팅 {Number(seat.wager).toLocaleString()}냥</small>}
                  {!seat.host && <small>{seat.ready ? '준비 완료' : seat.playing || phase === 'START' ? '대기 중' : '다음 판'}</small>}
                </div>)}
            </div>
          </section>
          {state.warningCount > 0 && <p className="roulette-warning">최근 1시간 경고 {state.warningCount}/2 · 미베팅 상태로 원판이 돌면 경고</p>}
          {phase === 'BETTING' && !playing && <p className="roulette-help">이번 판 진행 중 입장했어요. 다음 판부터 참여해요.</p>}
          {phase === 'BETTING' && playing && <p className="roulette-help">{wager ? '베팅됨 · 결과 전까지 방을 나가도 기록은 유지돼요.' : '베팅하지 않으면 회전 순간 경고를 받아요.'}</p>}
          {state.blockedUntil ? <p className="roulette-error" role="alert">경고 누적으로 {new Date(state.blockedUntil).toLocaleTimeString()}까지 룰렛을 이용할 수 없어요.</p>
            : state.error && <p className="roulette-error" role="alert">{state.error}</p>}
          <div className="roulette-actions">
            {phase === 'START' && joined && (host
              ? <button type="button" disabled={!canAct || !othersReady} onClick={() => engine?.rouletteAction('start')}>시작</button>
              : <button type="button" disabled={!canAct || state.myReady} onClick={() => engine?.rouletteAction('ready')}>준비완료</button>)}
            {phase === 'BETTING' && playing && <>
              <div className="roulette-bet-entry">
                <label htmlFor="roulette-bet-amount">베팅 금액</label>
                <input id="roulette-bet-amount" type="number" min={1} step="1" inputMode="numeric"
                  value={wager == null ? betInput : String(wager)} onChange={(event) => setBetInput(event.target.value)}
                  disabled={!canAct || wager != null} />
                <span>냥</span>
                <button type="button" disabled={!canAct || wager != null || !validBet}
                  onClick={() => engine?.rouletteAction('bet', betAmount)}>{wager == null ? '베팅' : '베팅 완료'}</button>
              </div>
              {host
                ? <button type="button" disabled={!canAct || !wager || !othersReady} onClick={() => engine?.rouletteAction('spin')}>원판 돌리기</button>
                : <button type="button" disabled={!canAct || !wager || betReady} onClick={() => engine?.rouletteAction('bet-ready')}>베팅 완료</button>}
            </>}
          </div>
        </aside>
      </div>
    </section></div>
  </>;
}
