import { useEffect, useRef, useState } from 'react';
import Dice3D from '../casinoLounge/Dice3D.jsx';
const SICBO_ROLL_MS = 2800;
import { sfx } from '../../game/sfx.js';
import { createBoardScene } from './boardScene.js';
import { diceProgress, secondsLeft, tollNote, won as formatMoney, currencyUnit, LEVEL_NAME, PHASE_LABEL, PLAYER_COLORS } from '../../game/marbleView.js';

// 식보와 같은 연출 설정 (효과음 · 빠른 연출 · 모션 줄이기) — 카지노 라운지 설정을 그대로 따른다
function loungeSettings() {
  try { return { sound: true, fast: false, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, ...JSON.parse(localStorage.getItem('casino-lounge-settings') || '{}') }; }
  catch { return { sound: true, fast: false, reduced: true }; }
}
const SOUNDS = { buy: 'coin', build: 'coin', toll: 'tick', vault: 'tick', steal: 'gold', jackpot: 'gold', fever: 'go', miss: 'miss', liquidate: 'miss', bankrupt: 'hurt', event: 'open' };
const FLASH = new Set(['fever', 'jackpot', 'steal', 'bankrupt']);

/** 동글마블 경기 화면: 보드 · 참가자 · 행동 · 기록. 모든 금액과 선택지는 서버가 준 값을 그대로 보여 준다 */
export default function MarbleTable({ room, busy, act, onCloseResult }) {
  const g = room.game, me = g.me, mine = me >= 0 ? g.players[me] : null, offer = g.offer;
  const won = (n) => formatMoney(n, g.currency);
  const settings = useRef(loungeSettings()).current;
  const boardHost = useRef(null), scene = useRef(null);
  const roll = useRef({ key: null, start: 0, walked: true }), shown = useRef(null), lastSeq = useRef(null);
  const [progress, setProgress] = useState(1), [, setClock] = useState(0), [flash, setFlash] = useState(null);
  const rollKey = `${room.id}:${g.round}`, left = secondsLeft(g.deadline, room.now, room.receivedAt);

  // 주사위: 이 화면에서 처음 보는 라운드만 굴린다. 이미 지나간 굴림(재접속 · 다시 열기)은 결과만 보여 준다
  if (roll.current.key !== rollKey) {
    const first = roll.current.key === null;
    const elapsed = g.phase === 'roll' ? room.config.rollMs - (g.deadline - room.now) : Infinity;
    roll.current = { key: rollKey, start: performance.now() - (first ? elapsed : 0), walked: first };
    if (first) shown.current = g.players.map((p) => p.pos);
  }
  useEffect(() => {
    let frame; const tick = () => {
      const p = diceProgress(performance.now() - roll.current.start, SICBO_ROLL_MS, settings);
      setProgress(p);
      if (p < 1) frame = requestAnimationFrame(tick); else if (settings.sound && g.phase === 'roll') sfx.tick();
    };
    tick(); return () => cancelAnimationFrame(frame);
  }, [rollKey]);
  useEffect(() => { const timer = setInterval(() => setClock((n) => n + 1), 250); return () => clearInterval(timer); }, []); // 남은 시간 표시

  // 보드: 주사위가 멈춘 뒤에 말을 옮긴다 (이번 굴림은 눈의 합만큼 걸어가고, 이벤트 이동은 바로)
  const playerKey = g.players.map((p) => p.id).join(',');
  useEffect(() => {
    scene.current = createBoardScene(boardHost.current, { board: g.board, players: g.players, reduced: settings.reduced, currency: g.currency });
    return () => { scene.current.dispose(); scene.current = null; };
  }, [room.id, playerKey, g.currency]);
  useEffect(() => {
    if (!scene.current) return;
    const walk = {};
    if (progress >= 1) {
      if (!roll.current.walked) { g.players.forEach((p, n) => { if (!p.bankrupt && p.dice?.length) walk[n] = p.dice.reduce((a, b) => a + b, 0); }); roll.current.walked = true; }
      shown.current = g.players.map((p) => p.pos);
    }
    scene.current.update({ lots: g.board, pawns: g.players.map((p, n) => ({ pos: shown.current[n], bankrupt: p.bankrupt })), walk, vault: g.vault, stake: g.stake, fever: g.fever });
  });

  // 새 기록: 효과음 + 큰 사건만 한 줄 띠로 (처음 받은 기록은 지나간 일이라 소리 · 띠 없음)
  const newest = g.log.at(-1);
  useEffect(() => {
    const before = lastSeq.current; lastSeq.current = newest?.seq ?? 0;
    if (before === null) return undefined;
    const fresh = g.log.filter((entry) => entry.seq > before);
    if (settings.sound) for (const kind of new Set(fresh.map((entry) => entry.kind))) sfx[SOUNDS[kind]]?.();
    const big = fresh.findLast((entry) => FLASH.has(entry.kind));
    if (!big) return undefined;
    setFlash(big); const timer = setTimeout(() => setFlash(null), 2200);
    return () => clearTimeout(timer);
  }, [newest?.seq]);

  const tile = offer ? g.board[offer.tile] : null, ownerName = offer?.owner >= 0 ? g.players[offer.owner].name : null;
  const rolling = g.phase === 'roll' && progress < 1;
  const choose = (choice) => act({ kind: 'choose', round: g.round, choice });
  const finished = g.phase === 'finished';
  const idle = g.phase === 'roll' ? '곧 선택할 수 있어요.' : g.phase === 'choice' ? '선택 시간이에요.' : '선택 시간이 끝났어요.';
  const ranked = finished ? [...g.players].sort((a, b) => a.rank - b.rank) : [];

  return <div className={`marble-table${g.fever ? ' fever' : ''}`}>
    <div className="marble-top" role="status">
      <b>{g.round} / {g.rounds} 라운드</b>
      <span className="marble-phase">{PHASE_LABEL[g.phase]}{!finished && ` · ${left}초`}</span>
      <span>1인 베팅 {won(g.stake)}</span>
      <span className="marble-fever-tag">{g.fever ? '피버! 통행료 2배' : `피버까지 ${g.feverIn}라운드`}</span>
      <span>공동 금고 {won(g.vault)}</span>
    </div>
    <div className="marble-main">
      <div className="marble-board-wrap">
        <div className="marble-board" ref={boardHost} role="img" aria-label={`동글마블 보드. ${g.players.map((p) => `${p.name} ${g.board[p.pos].name}`).join(', ')}`} />
        {flash && <p className={`marble-flash ${flash.kind}`} key={flash.seq} aria-live="polite">{flash.text}</p>}
        {mine && !mine.bankrupt && g.phase === 'roll' && <div className="marble-dice"><Dice3D dice={mine.dice} progress={progress} roundId={rollKey} />
          {!rolling && <b>{mine.dice.join(' + ')} = {mine.dice.reduce((a, b) => a + b, 0)}칸</b>}</div>}
      </div>
      <aside className="marble-side">
        <ol className="marble-players">{g.players.map((p, n) => <li key={p.id} className={`${p.bankrupt ? 'out' : ''}${n === me ? ' me' : ''}`} style={{ '--seat': PLAYER_COLORS[n] }}>
          <b><i aria-hidden="true">{n + 1}</i><span title={p.name}>{p.name}{n === me ? ' (나)' : ''}</span>
            <em>{p.bankrupt ? '파산' : !p.present ? '자리 비움' : g.phase === 'choice' && p.chosen ? '선택 완료' : `${g.order.indexOf(n) + 1}번째`}</em></b>
          <span>현금 <strong>{won(p.cash)}</strong> · 부동산 {won(p.estate)} · 합계 {won(p.total)}</span>
          <span>강탈 {p.steals}회 · 방어권 {p.defense}개{p.tollPass ? ' · 면제권' : ''}{!rolling && p.dice?.length ? ` · 주사위 ${p.dice.join('·')} = ${p.dice.reduce((a, b) => a + b, 0)}칸` : ''}</span>
        </li>)}</ol>

        <section className="marble-action" aria-live="polite">
          {finished ? <p>경기가 끝났어요.</p>
            : !mine ? <p>관전 중이에요.</p>
            : mine.bankrupt ? <p>파산해서 관전 중이에요. 경기가 끝나면 결과를 볼 수 있어요.</p>
            : rolling ? <p>주사위를 굴리는 중…</p>
            : g.defenseAsk ? <>
              <h3>{g.players[g.defenseAsk.attacker].name}님이 {g.board[g.defenseAsk.tile].name}을(를) 강탈하려 해요</h3>
              <p>방어권을 쓰면 성공 확률이 {g.defenseAsk.percent}% → {g.defenseAsk.defendedPercent}%로 내려가요. 비용은 들지 않아요. (남은 방어권 {mine.defense}개)</p>
              <div className="marble-buttons"><button className="primary" disabled={busy} onClick={() => act({ kind: 'defend', round: g.round, on: true })}>방어권 쓰기</button>
                <button disabled={busy} onClick={() => act({ kind: 'defend', round: g.round, on: false })}>쓰지 않기</button></div></>
            : <>
              <h3>{tile.name}{tile.kind === 'land' && ` · ${ownerName ? `${ownerName}님 땅` : '빈 땅'}`}</h3>
              {offer.kind === 'buy' && <><p>매입가 {won(offer.price)} · 사면 통행료 {won(tile.baseToll)}부터 받아요.</p>
                {g.needsChoice ? <div className="marble-buttons"><button className="primary" disabled={busy} onClick={() => choose('buy')}>{won(offer.price)}에 사기</button><button disabled={busy} onClick={() => choose('pass')}>사지 않기</button></div>
                  : <p>{g.choice ? (g.choice === 'buy' ? '사기로 했어요.' : '사지 않기로 했어요.') : mine.cash < offer.price ? '현금이 모자라 살 수 없어요.' : idle}</p>}</>}
              {offer.kind === 'build' && <><p>내 땅이에요. {LEVEL_NAME[offer.level + 1]}을 지으면 통행료가 {offer.level ? '빌딩 4배' : '주택 2배'}가 돼요.</p>
                {g.needsChoice ? <div className="marble-buttons"><button className="primary" disabled={busy} onClick={() => choose('build')}>{LEVEL_NAME[offer.level + 1]} 짓기 {won(offer.price)}</button><button disabled={busy} onClick={() => choose('pass')}>짓지 않기</button></div>
                  : <p>{g.choice ? (g.choice === 'build' ? '짓기로 했어요.' : '짓지 않기로 했어요.') : mine.cash < offer.price ? '현금이 모자라 지을 수 없어요.' : idle}</p>}</>}
              {offer.kind === 'toll' && <><p>통행료 {offer.pass ? `${won(0)} (면제권 사용)` : won(offer.toll)} · {tollNote(offer)}</p>
                {g.needsChoice ? <><div className="marble-buttons"><button className="primary" disabled={busy} onClick={() => choose('pay')}>통행료 내기 {won(offer.toll)}</button>
                  <button disabled={busy} onClick={() => choose('steal')}>강탈 도전 {won(offer.stealCost)}</button></div>
                  <p>강탈: 성공 확률 {g.stealPercent}% · 비용 {won(offer.stealCost)} (통행료 {won(offer.toll)} + 예치금의 20% {won(offer.stealCost - offer.toll)}) · 성공하면 {won(offer.stealValue)} 가치의 땅을 가져와요. 실패해도 비용은 돌아오지 않아요. 남은 강탈 {mine.steals}회.</p></>
                  : <p>{g.choice === 'steal' ? '강탈에 도전해요.' : g.choice === 'pay' ? '통행료를 내요.' : g.phase === 'choice' || g.phase === 'roll' ? `${ownerName}님에게 통행료를 내요.${mine.steals > 0 && !offer.canSteal ? ' (이 땅은 강탈할 수 없어요)' : ''}` : '처리했어요.'}</p>}</>}
              {offer.kind === 'none' && <p>{{ start: '출발 칸이에요. 쉬어 가요.', rest: '한강 쉼터에서 쉬어 가요.', vault: `공동 금고에 ${won(g.vaultFee)}을 넣어요.`, jackpot: g.vault ? `잭팟 도전! 당첨 확률 ${g.jackpotPercent}% · 최대 ${won(Math.min(g.vault, g.jackpotCap))}` : '공동 금고가 비어 있어요.', event: '이벤트 칸! 무슨 일이 생길까요?', land: '내 빌딩이에요. 더 지을 수 없어요.' }[tile.kind]}</p>}
              {g.phase === 'choice' && !g.needsChoice && <p className="marble-wait">다른 참가자를 기다리는 중…</p>}
            </>}
        </section>

        <section className="marble-log" aria-label="경기 기록"><h3>기록</h3><ol>{[...g.log].reverse().slice(0, 14).map((entry) => <li key={entry.seq} className={entry.kind}><small>{entry.round}R</small>{entry.text}</li>)}</ol></section>
        <details className="marble-lots"><summary>부동산 현황</summary><table><thead><tr><th>칸</th><th>주인</th><th>단계</th><th>통행료</th></tr></thead><tbody>
          {g.board.map((t, i) => t.kind === 'land' && <tr key={i}><td>{i}. {t.name}</td><td>{t.owner >= 0 ? `${t.owner + 1} ${g.players[t.owner].name}` : '—'}</td><td>{t.owner >= 0 ? LEVEL_NAME[t.level] : '—'}</td><td>{t.owner >= 0 ? won(t.toll) : won(t.price)}{t.owner < 0 && ' (매입가)'}</td></tr>)}
        </tbody></table></details>
      </aside>
    </div>
    {finished && <div className="marble-result" role="dialog" aria-modal="true" aria-label="경기 결과"><section>
      <h3>경기 결과</h3>
      <table><thead><tr><th>순위</th><th>이름</th><th>시작 예치금</th><th>종료 정산액</th><th>순손익</th></tr></thead><tbody>
        {ranked.map((p) => <tr key={p.id} className={p.id === room.you ? 'me' : ''}><td>{p.rank}위</td><td>{p.name}{p.bankrupt ? ' (파산)' : ''}</td><td>{won(g.stake)}</td><td>{won(p.payout)}</td><td className={p.net > 0 ? 'plus' : p.net < 0 ? 'minus' : ''}>{p.net > 0 ? '+' : ''}{won(p.net)}</td></tr>)}
      </tbody></table>
      {g.highlights?.length > 0 && <ol className="marble-highlights">{g.highlights.slice(-8).map((entry) => <li key={entry.seq}><small>{entry.round}R</small>{entry.text}</li>)}</ol>}
      <p>정산액은 보유 {currencyUnit(g.currency)}으로 돌아갔어요. 다시 하려면 대기실에서 다시 준비해 주세요.</p>
      <button className="primary" autoFocus onClick={onCloseResult}>대기실로</button>
    </section></div>}
  </div>;
}
