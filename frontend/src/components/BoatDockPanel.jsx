import { useEffect, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { dockView } from '../game/boatDock.js';

// ⚓ 선착장 메뉴: 내 보트가 있는 회원이 선착장에서 E → 수상택시 · 내 보트 타기 · 회수 · 보트 고르기 (차고)
//  ui.boatDock = { pierId, pierName }. 실제 요청 · 안내 문구는 engine (ownBoat) 이 함
export default function BoatDockPanel({ engine }) {
  const dock = useUi((s) => s.boatDock);
  if (!dock || !engine) return null;
  return <Dock engine={engine} pierId={dock.pierId} pierName={dock.pierName} />;
}

function Dock({ engine, pierId, pierName }) {
  const [state, setState] = useState(() => engine.boatState());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    engine.boatRefresh().then((s) => alive && setState(s)).catch(() => {});
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); engine.closeBoatDock(); } };
    addEventListener('keydown', onKey);
    return () => { alive = false; removeEventListener('keydown', onKey); };
  }, [engine, pierId]);

  const v = dockView(state, pierId);
  const run = async (fn) => {
    if (busy) return; // 두 번 누름 막기
    setBusy(true); sfx.click();
    try { await fn(); setState(engine.boatState()); } finally { setBusy(false); }
  };

  return (
    <div className="panel shop-panel boat-dock" role="dialog" aria-label={`${pierName} 선착장`}>
      <div className="shop-head">
        <b>⚓ {pierName} 선착장</b>
        <button type="button" className="btn shop-x" onClick={() => engine.closeBoatDock()}>닫기</button>
      </div>
      <p className="boat-dock-note">W/S·↑/↓ 가속·후진 · A/D·←/→ 조향 · Shift 가속 · Space 제동 (누르고 있으면 정지) · 선착장 앞에서 E 내리기</p>
      <div className="boat-dock-actions">
        {v.rideLabel && <button type="button" className="btn primary" disabled={busy} onClick={() => run(() => engine.boatDockRide(pierId))}>🚤 {v.rideLabel}</button>}
        {v.elsewhere && <p className="boat-dock-note">내 보트는 {v.elsewhere.name} 선착장에 있어요. 거기서 타거나 회수할 수 있어요.</p>}
        {!v.selected && !v.active && <p className="boat-dock-note">아직 탈 보트를 고르지 않았어요.</p>}
        {v.canRecall && <button type="button" className="btn" disabled={busy} onClick={() => run(() => engine.boatDockRecall())}>보트 회수하기</button>}
        <button type="button" className="btn" disabled={busy} onClick={() => engine.boatDockTaxi(pierId)}>⛴️ 수상택시 타기</button>
        <button type="button" className="btn" disabled={busy} onClick={() => engine.boatDockGarage()}>🎨 보트 그리기 · 고르기</button>
      </div>
    </div>
  );
}
