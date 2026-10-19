import { useUi } from '../game/ui.js';

// 미니게임 위쪽 표시줄 (게임 이름 · 하트 · 남은 시간 · 점수) + 나가기 + 게임별 오버레이 자리
export default function MiniHud({ engine, visible }) {
  const m = useUi((s) => s.mini) || {};
  const time = useUi((s) => s.miniTime);
  const cd = useUi((s) => s.countdown);
  return (
    <section id="miniHud" className={visible ? '' : 'hidden'}>
      <div className="mini-top">
        <div className="mini-title">{m.title}</div>
        {m.maxHearts > 0 && (
          <div className="hearts">{Array.from({ length: m.maxHearts }, (_, i) => <div key={i} className={`heart${i < m.hearts ? '' : ' off'}`} />)}</div>
        )}
        {m.showTimer && <div className="timer"><div id="timerFill" style={{ width: `${m.timer}%` }} /></div>}
        <div className="score">점수 <b>{m.score}</b> <span id="miniCombo">{m.combo}</span></div>
        <div className="mini-time">{time}</div>
      </div>
      <button type="button" id="quitMini" className="btn" title="나가기 (Esc) · 이번 판 보상은 받지 못해요" onClick={() => engine?.quitMini()}>✕ 나가기</button>
      {/* 각 미니게임이 직접 그리는 자리 (설명 화면·게이지·버튼 등) — React는 비워 두기만 함 */}
      <div id="miniOverlay" />
      {m.hint && <div className="hud-hint">{m.hint}</div>}
      {cd && <div id="countdown">{cd}</div>}
    </section>
  );
}
