import { useEffect, useRef, useState } from 'react';
import { fishingApi } from '../api/fishingApi.js';
import { newKey } from '../api/v1.js';
import { sfx } from '../game/sfx.js';
import { BOAT_LABEL } from '../game/boatFishing.js';

// 🚤 낚싯배 출항권 (노량진 수산시장 · 회원). 사면 20분 동안 수상택시를 몰고 나가 멈춘 뒤 E 로 배낚시.
//  배 종류 · 목적지 구역은 서버 목록 (GET /fishing/boat). 구역 좌표는 월드맵 담당과 협의 전이라 목적지로 정한다.
export function BoatCharterView({ data, busy, notice, onStart, onEnd }) {
  const [pick, setPick] = useState({});
  if (!data) return <p className="bag-empty">낚싯배 정보를 불러오는 중…</p>;
  if (!data.enabled) return <p className="bag-empty">배낚시가 잠시 쉬고 있어요</p>;
  const trip = data.trip;
  const zoneName = (t) => (data.boats.find((b) => b.code === t.boatType)?.zones || []).find((z) => z.code === t.zone)?.name || t.zone;
  return (
    <section className="fish-boat" aria-label="낚싯배 출항권">
      <h4>🚤 낚싯배 출항권 <small>20분 · 배 + 미끼</small></h4>
      {trip ? (
        <div className="fish-boat-trip" role="status">
          <span>{BOAT_LABEL[trip.boatType] || trip.boatType} 출항 중 · {zoneName(trip)} · 미끼 {trip.baitLeft}개</span>
          <small>선착장에서 수상택시를 타고 나가 배를 멈춘 뒤 E 로 낚시해요</small>
          <button type="button" className="btn" disabled={busy} onClick={onEnd}>출항 끝내기</button>
        </div>
      ) : (
        <ul className="fish-boat-list">
          {data.boats.map((b) => {
            const zone = pick[b.code] || b.zones[0]?.code;
            return (
              <li key={b.code}>
                <span className="fish-boat-name"><b>{b.label}</b><small>{b.minLevel ? `낚시 숙련 Lv ${b.minLevel}+` : '누구나'} · {b.fee}냥</small></span>
                <select aria-label={`${b.label} 목적지`} value={zone} onChange={(e) => setPick((p) => ({ ...p, [b.code]: e.target.value }))}>
                  {b.zones.map((z) => <option key={z.code} value={z.code}>{z.name}</option>)}
                </select>
                <button type="button" className="btn green" disabled={busy} onClick={() => onStart(b.code, zone)}>출항</button>
              </li>
            );
          })}
        </ul>
      )}
      {notice && <p role="status" className="fish-market-notice">{notice}</p>}
    </section>
  );
}

export default function FishBoatCharter({ engine, player }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const key = useRef(null);
  useEffect(() => {
    let alive = true;
    fishingApi.boat().then((r) => { if (alive) setData(r); }).catch(() => { if (alive) setData({ enabled: false }); });
    return () => { alive = false; };
  }, []);
  const start = async (boatType, zone) => {
    if (busy) return;
    setBusy(true); setNotice('');
    key.current = key.current || newKey();
    try {
      const r = await fishingApi.startBoatTrip(boatType, zone, key.current);
      key.current = null;
      setData((d) => ({ ...d, trip: r }));
      engine?.setBoatTrip?.(r);
      if (Number.isFinite(r.coinBalance)) engine?.marketWallet?.(r.coinBalance, player?.id);
      setNotice(`출항권 -${r.fee}냥 · 선착장에서 수상택시를 타고 나가 보세요`);
      sfx.coin();
    } catch (e) {
      key.current = null;
      setNotice(e.message || '출항권을 사지 못했어요');
      sfx.miss();
    } finally { setBusy(false); }
  };
  const end = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await fishingApi.endBoatTrip();
      setData((d) => ({ ...d, trip: null }));
      engine?.setBoatTrip?.(null);
      setNotice('출항을 끝냈어요');
    } catch (e) {
      setNotice(e.message || '잠시 뒤에 다시 해 주세요');
    } finally { setBusy(false); }
  };
  return <BoatCharterView data={data} busy={busy} notice={notice} onStart={start} onEnd={end} />;
}
