import { useUi } from '../game/ui.js';

// 지하철 2호선 노선도 (숫자키나 클릭으로 역 고르기)
export default function SubwayPanel({ engine }) {
  const sw = useUi((s) => s.subway);
  if (!sw) return null;
  return (
    <div id="subwayPanel" className="panel">
      <h2><span className="line2-badge">2</span> 2호선 <b>{sw.here}</b>역</h2>
      <p className="subway-sub">어디로 갈까요? 고르면 승강장에서 기다렸다가, 열차가 서면 저절로 타고 그 역에서 내려요</p>
      <div className="subway-loop">
        <div className="loop-line" />
        {sw.stops.map((s) => (
          <button key={s.id} type="button" className={`stop${s.here ? ' here' : ''}`} style={{ left: `${s.left}%`, top: `${s.top}%` }}
            disabled={s.here} onClick={() => engine.rideTo(s.id)}>
            <i /><b>{s.name}</b><small>{s.here ? '현재 위치' : s.secs ? `${s.key} · 타고 약 ${s.secs}초` : `${s.key} · ${s.minutes}분`}</small><em>{s.near}</em>
          </button>
        ))}
      </div>
      <div className="btn-row"><button type="button" className="btn" onClick={() => engine.closeSubway()}>닫기 (Esc)</button></div>
    </div>
  );
}
