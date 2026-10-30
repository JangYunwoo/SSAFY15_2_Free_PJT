import { useEffect, useRef } from 'react';
import { useUi } from '../game/ui.js';
import { SPEAKER, SKIP_NOTE } from '../game/firstTutorialScript.js';

// 🎬 신규 가입자 첫 튜토리얼 화면 (engine.firstTutorial*): 컷신이면 위아래 검은 띠 · 아래 자막 · 오른쪽 위 건너뛰기,
//  직접 걸어가는 단계면 위쪽 목표 띠. 건너뛰기는 늘 확인창을 거침
export default function FirstTutorial({ engine }) {
  const ft = useUi((s) => s.firstTutorial);
  if (!ft) return null;
  const cutscene = ft.phase === 'cutscene', shot = ft.shot;
  return (
    <div className={`first-tut${cutscene ? ' cutscene' : ''}`} onClick={cutscene ? () => engine?.firstTutorialNext() : undefined}>
      {cutscene && <><div className="ft-bar top" /><div className="ft-bar bottom" /></>}
      {cutscene && shot?.cut && <div key={`fade-${shot.n}`} className="ft-fade" />}
      {cutscene && shot?.id === 'map' && <MapCard />}
      {cutscene && shot?.badge && <div key={`badge-${shot.n}`} className="ft-badge">{shot.badge}</div>}
      {cutscene && shot && (
        <div key={`cap-${shot.n}`} className="ft-caption" role="status" aria-live="polite" aria-label={`${SPEAKER}: ${shot.fullLine}`}>
          <b>{SPEAKER}</b>
          <div className="ft-line">
            <span className="ft-line-space" aria-hidden="true">{shot.fullLine}</span>
            <span className="ft-line-typed" aria-hidden="true">{shot.line}</span>
          </div>
          <small className="ft-advance-hint">{ft.touch ? '화면을 눌러 계속' : '클릭 또는 E·Space로 계속'}</small>
        </div>
      )}
      {!cutscene && ft.goal && (
        <div className="ft-goal" role="status">
          <span className="ft-step">튜토리얼</span>
          <b>{ft.goal.title}</b>
          <small>{ft.touch ? ft.goal.touch : ft.goal.pc}</small>
          <button type="button" className="ft-skip inline" onClick={() => engine?.firstTutorialSkip()}>건너뛰기{!ft.touch && <small> Esc</small>}</button>
        </div>
      )}
      {cutscene && <button type="button" className="ft-skip" onClick={(e) => { e.stopPropagation(); engine?.firstTutorialSkip(); }}>건너뛰기{!ft.touch && <small> Esc</small>}</button>}
      {ft.confirm && (
        <div className="ft-confirm-back" onClick={(e) => e.stopPropagation()}>
          <div className="panel ft-confirm" role="dialog" aria-modal="true" aria-labelledby="ft-confirm-title">
            <b id="ft-confirm-title">튜토리얼을 건너뛸까요?</b>
            <p>{SKIP_NOTE}</p>
            <div className="ft-confirm-actions">
              <button type="button" className="btn" autoFocus onClick={() => engine?.firstTutorialCancelSkip()}>계속 보기</button>
              <button type="button" className="btn green" onClick={() => engine?.firstTutorialConfirmSkip()}>건너뛰기</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// 지도 장면: HUD 미니맵(엔진이 별을 통통 키워 그림)을 크게 베껴 보여 줌
function MapCard() {
  const ref = useRef(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const src = document.querySelector('.mapWrap canvas'), dst = ref.current;
      if (src && dst && src.width) {
        if (dst.width !== src.width || dst.height !== src.height) { dst.width = src.width; dst.height = src.height; }
        const g = dst.getContext('2d');
        g.clearRect(0, 0, dst.width, dst.height);
        g.drawImage(src, 0, 0);
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="ft-map">
      <canvas ref={ref} aria-label="미니맵: 노란 별이 미니게임 자리" />
      <span>⭐ 노란 별 = 미니게임</span>
    </div>
  );
}
