import { useState } from 'react';
import { useUi } from '../game/ui.js';
import { OUTCOME_TEXT, clock } from '../game/coopRules.js';

// 🏗️ 협동 건설 퀘스트 창: 대기(참가자 · 준비) → 진행(진행도 · 남은 시간 · 재고 · 내 손) → 결과(보상 · 완공도)
// 값은 서버가 보낸 판을 coop.js 가 정리한 것 (ui.coop). 버튼은 서버 요청만 보냄
export default function CoopPanel({ engine }) {
  const c = useUi((s) => s.coop);
  const [confirmLeave, setConfirmLeave] = useState(false);
  if (!c) return null;
  const others = c.players.filter((p) => !p.me);
  const leaveButton = (playing) => (confirmLeave
    ? <span className="coop-confirm">{playing ? '지금 나가면 내 보상이 없어요.' : '대기에서 나갈까요?'}
      <button type="button" className="btn" onClick={() => { setConfirmLeave(false); engine?.coopLeave(); }}>나가기</button>
      <button type="button" className="btn" onClick={() => setConfirmLeave(false)}>취소</button></span>
    : <button type="button" className="btn" onClick={() => setConfirmLeave(true)}>나가기</button>);

  if (c.status === 'WAITING' || c.status === 'READY') {
    return (
      <div className="coop-panel" aria-label="공사 대기">
        <b>🏗️ {c.siteName} · 일꾼 {c.players.length}/{c.maxPlayers}</b>
        <ul className="coop-players">
          {c.players.map((p) => <li key={p.playerId} className={p.me ? 'me' : ''}>{p.ready ? '✅' : '⏳'} {p.nickname}{p.me ? ' (나)' : ''}{!p.online && <em> · 연결 끊김</em>}</li>)}
        </ul>
        <small>{c.status === 'READY' ? `모두 준비 완료! ${c.countdown}초 뒤 시작해요` : c.players.length < c.minPlayers ? `${c.minPlayers}명 이상 모이면 시작할 수 있어요` : '모두 준비하면 시작해요'}</small>
        <div className="coop-actions">
          <button type="button" className={`btn${c.me?.ready ? '' : ' green'}`} onClick={() => engine?.coopReady(!c.me?.ready)}>{c.me?.ready ? '준비 취소' : '준비'}</button>
          {leaveButton(false)}
        </div>
      </div>
    );
  }

  if (c.status === 'PLAYING') {
    const pct = c.goal ? Math.min(100, Math.round((c.assembled / c.goal) * 100)) : 0;
    return (
      <div className="coop-panel playing" aria-label="공사 진행">
        <div className="coop-row"><b>🏗️ 조립 {c.assembled}/{c.goal}</b><span className="coop-time">⏱ {clock(c.left)}</span></div>
        <div className="coop-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
        <div className="coop-row"><span>📦 납품함 {c.stock}개</span><span>🪵 내 손 {c.me?.carry ?? 0}/3</span><span>⭐ 내 기여 {c.me?.score ?? 0}</span></div>
        <ul className="coop-players small">
          {others.map((p) => <li key={p.playerId}>{p.nickname} ⭐{p.score}{p.left !== 'NONE' ? <em> · 나감</em> : !p.online ? <em> · 재접속 대기 ({p.grace}초)</em> : null}</li>)}
        </ul>
        <small>자재를 주워 납품함에 넣고, 조립대에서 E를 길게 눌러요{c.holding ? ' · 조립 중…' : ''}</small>
        <div className="coop-actions">{leaveButton(true)}</div>
      </div>
    );
  }

  if (c.status === 'FINISHED') {
    const mine = c.myResult;
    return (
      <div className="coop-panel result" aria-label="공사 결과">
        <b>🏗️ {OUTCOME_TEXT[c.outcome] || '공사 끝'}</b>
        <span>이번 판 조립 {c.delta}개가 현장 완공도에 더해졌어요</span>
        <ul className="coop-players">
          {c.results.map((r) => <li key={r.playerId} className={r.me ? 'me' : ''}>{r.nickname}{r.me ? ' (나)' : ''} · ⭐{r.score} · {r.amount > 0 ? `${r.amount}벨${r.pay === 'PENDING' ? ' (지급 중)' : ''}` : r.left === 'VOLUNTARY' ? '먼저 나감' : '0벨'}</li>)}
        </ul>
        {mine && <small>내 보상: {mine.amount}벨</small>}
        <div className="coop-actions"><button type="button" className="btn green" onClick={() => engine?.coopClose()}>닫기</button></div>
      </div>
    );
  }
  return null;
}
