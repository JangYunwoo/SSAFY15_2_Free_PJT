import { useCallback, useEffect, useState } from 'react';
import { deleteDrawnVehicle, getDrawnVehicle, listDrawnVehicles, SAVE_ERROR } from '../api/drawnVehicleApi.js';
import { deleteVehicle } from '../api/vehicleApi.js';
import { loadSavedModel } from '../vehicle/drawing3d/savedModel.js';
import { GRADES } from '../game/vehicleModels.js';
import { countByGrade, deleteConfirmText, filterByGrade, garageItems, gradeSummary, tierSpeed, toggleGradeFilter } from '../vehicle/ownership.js';
import { market } from '../game/market.js';
import { rewardVehicleName, rewardVehicleThumbnail } from '../game/racingF1.js';
import RepairShop from './RepairShop.jsx';

// ============================================================
//  내 차 (1101 #18): 차(AI · F1 보상)와 그린 탈것을 한 목록으로. 등급 칩을 누르면 그 등급만
//  - 기본 차는 무료로 주지 않는다 (자동차 매장에서 산다) · F1 보상은 1/1, 받기 전엔 회색
//  - 등급마다 5대 (차 + 그린 탈것 합산 · 서버 VehicleGradeLimits 가 정본). 예전 그린 탈것 20대 한도는 없음
//  - 카드: 등급 배지 · 속도(등급에서만 나옴) · 타기 · 팔기(AI 차 · 매장 안) / 지우기
//  - 꾸미기 · 색 바꾸기는 뺐다. 저장된 꾸미기는 그대로 섬에 보인다 (서버 데이터는 건드리지 않음)
// ============================================================
const RECOVERED = {
  regenerated: '저장된 몸통을 읽지 못해서 원본 그림으로 다시 만들었어요.',
  fallback: '저장된 몸통과 원본 그림을 읽지 못해서 기본 3D 실루엣으로 불러왔어요.',
};

export default function GarageVehicleList({ engine, cars, member, onCarsChanged, onDraw }) {
  const [drawn, setDrawn] = useState(member ? null : []);
  const [counts, setCounts] = useState(null);
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const [grade, setGrade] = useState(null);   // 등급 칩 필터 (null = 전체)

  const loadDrawn = useCallback(async () => {
    if (!member) { setDrawn([]); return; }
    try {
      const r = await listDrawnVehicles();
      setDrawn(r.items ?? []);
      setCounts(r.gradeCounts ?? null);
    } catch { setDrawn([]); setNote({ kind: 'warn', text: '그린 탈것 목록을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.' }); }
  }, [member]);
  useEffect(() => { loadDrawn(); }, [loadDrawn]);

  const items = cars && drawn ? garageItems(cars, drawn) : null;
  const summary = gradeSummary(counts ?? (items ? countByGrade(items) : null));
  const shown = filterByGrade(items, grade);

  async function ride(it) {
    setBusy(it.key); setNote(null);
    try {
      if (it.kind === 'drawn') {
        const saved = await getDrawnVehicle(it.id);
        const { model, recovered } = await loadSavedModel(saved);
        if (recovered) setNote({ kind: 'warn', text: RECOVERED[recovered] });
        engine?.rideDrawnVehicle?.(model, { modelCode: saved.model.modelCode, physics: saved.model.physics }, saved.id);
      } else {
        await engine?.chooseMyCar?.(it.id);
        await onCarsChanged?.();
        engine?.closeGarage?.();
      }
    } catch (e) { setNote({ kind: 'error', text: SAVE_ERROR[e?.code] ?? e?.message ?? '불러오지 못했어요.' }); }
    finally { setBusy(null); }
  }

  // 팔기: 차 소유권 거래소(자동차 매장의 주민 작품 · 내 작품)로 보낸다. 매장 밖에서는 안내만
  function sell() {
    if (!engine?.canTrade?.('car')) { setNote({ kind: 'warn', text: '자동차 매장 직원에게 말을 건 뒤 팔 수 있어요.' }); return; }
    engine?.closeGarage?.();
    engine?.openMarket?.(undefined, 'mine');
  }

  async function remove(it, name) {
    if (!window.confirm(deleteConfirmText(name))) return;
    setBusy(it.key); setNote(null);
    try {
      if (it.kind === 'drawn') {
        await deleteDrawnVehicle(it.id);
        if (it.active) engine?.dropDrawnVehicle?.();
      } else {
        await deleteVehicle(it.id);
        await engine?.refreshMyCar?.();
      }
      setNote({ kind: 'success', text: `'${name}'을(를) 지웠어요.` });
      await Promise.all([loadDrawn(), onCarsChanged?.()]);
    } catch (e) { setNote({ kind: 'error', text: SAVE_ERROR[e?.code] ?? e?.message ?? '지우지 못했어요.' }); }
    finally { setBusy(null); }
  }

  return (
    <section className="garage-mine" aria-label="내 차">
      {member && (
        <div className="garage-grades" role="group" aria-label="등급별 보유 대수 · 눌러서 그 등급만 보기">
          {summary.map((g) => (
            <button key={g.code} type="button" aria-pressed={grade === g.code}
              className={`garage-grade${g.full ? ' full' : ''}${g.locked ? ' locked' : ''}${grade === g.code ? ' sel' : ''}`} style={{ '--grade': g.color }}
              title={g.locked ? '레이싱 리그를 모두 끝내면 받아요' : undefined}
              onClick={() => setGrade((cur) => toggleGradeFilter(cur, g.code))}>{g.locked && '🔒 '}{g.name} <b>{g.count}</b>/{g.limit}</button>
          ))}
        </div>
      )}
      {member && <RepairShop nameOf={(id) => market.carName(id) || '내 차'} onRepaired={() => engine?.refreshMyCar?.()} />}
      {note && <p className={`vc-notice ${note.kind}`} role="status">{note.text}</p>}
      {!items && <p className="garage-note">불러오는 중…</p>}
      {items?.length === 0 && (
        <p className="garage-note">아직 내 차가 없어요. 자동차 매장에서 사거나 <button type="button" className="btn green" onClick={onDraw}>그리기</button></p>
      )}
      {items?.length > 0 && shown.length === 0 && <p className="garage-note">이 등급 차가 없어요.</p>}
      <div className="garage-list">
        {shown?.map((it) => {
          const v = it.raw, grade = GRADES[it.grade];
          const name = it.kind === 'drawn' ? v.name : (rewardVehicleName(v) || market.carName(v.assetId) || v.vehicleTemplate?.code || '내 차');
          const thumb = it.kind === 'drawn' ? v.sourceUrl : rewardVehicleThumbnail(v);
          const on = busy === it.key;
          return (
            <div key={it.key} className={`garage-card-wrap garage-unified${it.active ? ' active' : ''}`} data-kind={it.kind} data-id={it.id}>
              <div className="garage-card">
                <span className="garage-card-pics">
                  {thumb ? <img src={thumb} alt="" />
                    : it.kind === 'drawn' ? <span className="drawn-swatches" aria-hidden="true">{(v.colors ?? []).slice(0, 6).map((c, i) => <i key={i} style={{ background: c }} />)}</span>
                      : <span className="garage-noimg">🚗</span>}
                  {it.kind === 'car' && v.sourceUrl && <img className="garage-source" src={v.sourceUrl} alt="이 차를 만든 그림" />}
                </span>
                <b>{name}</b>
                <span className="garage-tier-row">
                  <span className="garage-tier" style={{ '--grade': grade.color }}>{grade.name}</span>
                  <span className="garage-speed" title="등급에서 정해지는 속도 (기본 카트 = 100)">⚡ 속도 {tierSpeed(it.grade)}</span>
                </span>
                {it.active && <em>타는 중</em>}
              </div>
              <div className="vc-row">
                <button type="button" className="btn green" disabled={on} onClick={() => ride(it)}>{on ? '불러오는 중…' : '타기'}</button>
                {it.sellable && <button type="button" className="btn" disabled={on} onClick={sell}>팔기</button>}
                {!it.sellable && it.deletable && <button type="button" className="btn" disabled={on} onClick={() => remove(it, name)}>지우기</button>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
