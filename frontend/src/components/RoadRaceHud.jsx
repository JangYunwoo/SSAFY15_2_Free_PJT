import { useUi } from '../game/ui.js';
import RaceBoard from './RaceBoard.jsx';

// 서울섬 도로 레이스 (16단계): 경기 중 HUD + 끝난 뒤 결과 카드
const REASON = { finish: '완주', timeout: '시간 초과', teleport: '순간이동 감지 — 기록 무효', leftCar: '차에서 내림', leftWorld: '섬을 떠남', abandon: '포기' };
const SAVE = { saving: '기록 저장 중…', saved: '서버에 기록을 저장했어요', failed: '저장 실패 — 잠시 뒤 다시 시도해 주세요', rejected: '기록을 저장하지 못했어요', guest: '손님 기록이라 이번 접속에서만 남아요', none: '체크포인트를 하나도 지나지 않아 기록이 없어요' };
const sec = (v) => (v == null ? '-' : `${Number(v).toFixed(2)}초`);

export default function RoadRaceHud({ engine }) {
  const r = useUi((s) => s.roadRace);
  const res = useUi((s) => s.roadRaceResult);
  return (
    <>
      {r && (
        <div className="road-race-hud" id="roadRaceHud" data-phase={r.phase}>
          <b>🏁 {r.name}</b>
          <span>체크포인트 {r.cp}/{r.cps}</span>
          <span>⏱ {r.time.toFixed(1)}초 · 남은 {Math.ceil(r.left)}초</span>
          {r.remain != null && <span className="road-race-next">{r.last ? '🏁 결승까지' : `➜ ${r.cp + 1}번까지`} <b>{r.remain}m</b> · 바닥 화살표를 따라 차도로</span>}
          {r.phase === 'countdown' && <div className="road-race-cd">{r.countdown || '출발!'}</div>}
          {r.warn && <div className={`road-race-warn${r.off ? ' bad' : ''}`}>{r.warn}</div>}
        </div>
      )}
      {res && (
        <div className="road-race-result panel" id="roadRaceResult" data-state={res.state}>
          <h3>{res.name} · {REASON[res.reason] || res.reason}</h3>
          {res.finished ? <p>기록 <b>{sec(res.time)}</b>{res.returns ? ` (복귀 ${res.returns}번 벌점 포함)` : ''}</p> : <p>체크포인트 {res.checkpoints}/{res.total}</p>}
          {res.reward != null && <p className="earn"><i className="coin" /> +<b>{res.reward}</b>벨 {res.state === 'saved' ? <small>(서버가 한 번만 지급)</small> : null}</p>}
          {res.best != null && <p>코스 최고 기록 <b>{sec(res.best)}</b>{res.newBest ? <em> 새 기록!</em> : null}</p>}
          <p className="sub">{SAVE[res.state]}</p>
          {res.state === 'saved' && <RaceBoard board={{ kind: 'road', course: res.courseId }} />}
          <div className="btn-row">
            <button type="button" className="btn small" onClick={() => engine.openGarage?.('shop')}>🚗 벨로 새 차 사기</button>
            <button type="button" className="btn small green" onClick={() => engine.closeRoadRaceResult?.()}>닫기</button>
          </div>
        </div>
      )}
    </>
  );
}
