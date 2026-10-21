import { useEffect, useState } from 'react';
import { vehicleModels } from '../api/vehicleModelApi.js';
import { fallbackModels, STARTER } from '../game/vehicleModels.js';

// 그린 탈것 다 꾸민 뒤: 성능(보유한 차종 모델) 고르고 섬에서 타기.
// 겉모습과 성능은 따로다 — 같은 몸통에 어떤 차종 모델이든 입힐 수 있다. 목록·보유는 서버가 정한다
export default function DrawnRideActions({ onRide }) {
  const [owned, setOwned] = useState(null);
  const [code, setCode] = useState(STARTER);

  useEffect(() => {
    let live = true;
    vehicleModels()
      .then((res) => { if (live) setOwned(res.models.filter((m) => m.owned)); })
      .catch(() => { if (live) setOwned(fallbackModels().filter((m) => m.starter)); });
    return () => { live = false; };
  }, []);

  const pick = owned?.find((m) => m.modelCode === code) ?? owned?.[0] ?? null;
  return (
    <>
      <label className="drawn-perf">
        성능
        <select value={code} onChange={(e) => setCode(e.target.value)} disabled={!owned} aria-label="탈 때 쓸 성능 모델">
          {(owned ?? []).map((m) => <option key={m.modelCode} value={m.modelCode}>{m.name} (속도 {m.stats.speed} · 가속 {m.stats.accel} · 조향 {m.stats.steer})</option>)}
        </select>
      </label>
      <button type="button" className="btn green big" disabled={!owned} onClick={() => onRide(pick ? { modelCode: pick.modelCode, physics: pick.physics } : null)}>🚗 섬에서 타기</button>
    </>
  );
}
