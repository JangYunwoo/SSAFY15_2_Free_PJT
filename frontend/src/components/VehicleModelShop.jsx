import { useCallback, useEffect, useRef, useState } from 'react';
import { PURCHASE_ERROR, purchaseVehicleModel, vehicleModels } from '../api/vehicleModelApi.js';
import { newKey } from '../api/v1.js';
import { CLASS_ORDER, BODY_CLASSES, fallbackModels, nextGoal, STAT_KEYS, STAT_LABEL, statDiff, STARTER } from '../game/vehicleModels.js';
import ChassisPreview from './ChassisPreview.jsx';

// ============================================================
//  🏁 성능 상점: 차종(성격) × 등급(완성도) 모델을 산다 (스펙 §5.3)
//  - 산 모델은 그린 탈것 · AI 차 · 기본 차 어디에나 입힌다. 시스템 차(기본 차 · 기준 차)는 차종 차체로 바뀌고,
//    그린 탈것 · AI 차는 고유 겉모습 그대로 성능만 바뀐다. 위 미리보기는 섬과 같은 차종 차체 (등급 = 휠 · 등 · 장식)
//  - 가격 · 보유 · physics 는 서버가 정한다. 구매는 Idempotency-Key 로 한 번만 차감 (네트워크 오류 재시도는 같은 키)
//  - 서버에 못 닿으면 같은 계산식의 폴백 표로 둘러보기만 (구매 · 적용 막음)
// ============================================================
const BAR_MIN = 60, BAR_MAX = 170;
const barWidth = (v) => `${Math.max(4, Math.min(100, ((v - BAR_MIN) / (BAR_MAX - BAR_MIN)) * 100))}%`;
const sign = (d) => (d > 0 ? `+${d}` : d < 0 ? `−${-d}` : '±0');

// 슈퍼카 칸: 실제 차 모델 차체를 가진 모델(서버 appearance.realModel · 차종은 스포츠카)만 따로 모아 보여 준다
const SUPER = 'SUPER';
const realOf = (m) => m?.appearance?.realModel ?? null;
const TABS = [...CLASS_ORDER, SUPER];
const TAB = { ...Object.fromEntries(CLASS_ORDER.map((c) => [c, BODY_CLASSES[c]])), [SUPER]: { name: '슈퍼카', role: '실제 차 모델 · 스포츠카 최상급 성능' } };
const inTab = (m, tab) => (tab === SUPER ? !!realOf(m) : m.bodyClass === tab && !realOf(m));

export default function VehicleModelShop({ engine, coins }) {
  const [data, setData] = useState(null);       // { models, member, dailyRoutineCoins, offline }
  const [cls, setCls] = useState('OPEN');
  const [peek, setPeek] = useState(null);       // 미리보기 모델 코드 (카드에 마우스 · 키보드 포커스) · null = 칸의 첫 모델
  const [busy, setBusy] = useState(null);       // 사거나 입히는 중인 모델 코드
  const [note, setNote] = useState(null);       // { kind: 'success'|'error'|'warn', text }
  const [current, setCurrent] = useState(() => engine?.currentModelCode?.() ?? STARTER);
  const keys = useRef(new Map());               // 모델 코드 → 아직 결과를 모르는 구매 키 (재시도 때 같은 키)

  const load = useCallback(async () => {
    try {
      const res = await vehicleModels();
      setData({ ...res, offline: false });
      if (res.member && typeof res.coinBalance === 'number') engine?.coinsChanged?.(res.coinBalance);
    } catch {
      setData({ models: fallbackModels(), member: false, dailyRoutineCoins: 640, offline: true });
    }
  }, [engine]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <p className="garage-note">상점을 여는 중…</p>;
  const models = data.models;
  const currentModel = models.find((m) => m.modelCode === current) ?? models.find((m) => m.starter);
  const goal = data.member ? nextGoal(models, current, coins, data.dailyRoutineCoins) : null;

  async function buy(m) {
    setBusy(m.modelCode); setNote(null);
    const key = keys.current.get(m.modelCode) ?? newKey();
    keys.current.set(m.modelCode, key);
    try {
      const res = await purchaseVehicleModel(m.modelCode, key);
      keys.current.delete(m.modelCode);
      engine?.coinsChanged?.(res.coinBalance);
      setData((d) => ({ ...d, coinBalance: res.coinBalance, models: d.models.map((x) => (x.modelCode === m.modelCode ? { ...x, owned: true } : x)) }));
      setNote({ kind: 'success', text: `${m.name}을(를) 샀어요! '지금 탈것에 입히기'로 바로 써 보세요.` });
    } catch (e) {
      // 서버가 답한 거절(4xx)은 확정 → 키를 버림. 결과를 모르면(네트워크 · 5xx) 같은 키로 다시 시도할 수 있게 둔다
      const known = e?.status >= 400 && e.status < 500;
      if (known) keys.current.delete(m.modelCode);
      if (e?.code === 'VEHICLE_MODEL_OWNED') setData((d) => ({ ...d, models: d.models.map((x) => (x.modelCode === m.modelCode ? { ...x, owned: true } : x)) }));
      setNote({ kind: 'error', text: PURCHASE_ERROR[e?.code] ?? (known ? e.message : '연결이 끊겼어요. 다시 누르면 같은 주문으로 이어서 확인해요(두 번 빠지지 않아요).') });
    } finally { setBusy(null); }
  }

  async function wear(m) {
    setBusy(m.modelCode); setNote(null);
    try {
      const r = await engine?.applyVehicleModel?.(m);
      if (r?.applied) {
        setCurrent(m.modelCode);
        setNote({ kind: 'success', text: r.chassis
          ? `${m.name}(으)로 바꿨어요. 차체와 성능이 함께 바뀌어요.${r.target === 'local' ? ' (이번 판 기본 차)' : ''}`
          : `${m.name} 성능을 지금 탈것에 입혔어요. 겉모습은 그대로예요.` });
      }
    } catch (e) {
      setNote({ kind: 'error', text: PURCHASE_ERROR[e?.code] ?? e?.message ?? '입히지 못했어요.' });
    } finally { setBusy(null); }
  }

  const shown = models.filter((m) => inTab(m, cls)).sort((a, b) => a.sortOrder - b.sortOrder);
  const peeked = shown.find((m) => m.modelCode === peek) ?? shown[0];

  return (
    <div className="vc vm-shop">
      {data.offline && <p className="vc-notice warn">서버에 연결하지 못해 둘러보기만 할 수 있어요. 가격·성능은 같은 기준표예요.</p>}
      {!data.offline && !data.member && <p className="vc-notice">손님은 둘러볼 수 있어요. 사려면 로그인해 주세요.</p>}
      {note && <p className={`vc-notice ${note.kind}`} role="status">{note.text}</p>}

      {goal && (
        <section className="vc-section vm-goal" aria-label="다음 목표">
          <h3>다음 목표 <small>일과 기준 하루 {data.dailyRoutineCoins}벨</small></h3>
          <div className="vc-row">
            <span className="vm-badge" style={{ background: goal.model.grade.color }}>{goal.model.grade.name}</span>
            <b>{goal.model.name}</b>
            <span className="vm-gain">{STAT_KEYS.map((k) => [k, statDiff(goal.model, currentModel)[k]]).filter(([, d]) => d > 0).map(([k, d]) => `${STAT_LABEL[k]} +${d}`).join(' · ') || '새 차종'}</span>
          </div>
          <p className="vc-cap">{goal.remaining === 0 ? '지금 살 수 있어요!' : `${goal.remaining.toLocaleString()}벨 더 모으면 돼요 · 일과 기준 약 ${goal.days}일`}</p>
        </section>
      )}

      <div className="vc-chips" role="tablist" aria-label="차종">
        {TABS.filter((c) => c !== SUPER || models.some(realOf)).map((c) => (
          <button key={c} type="button" role="tab" aria-selected={cls === c} className={`vc-chip${cls === c ? ' sel' : ''}`} onClick={() => { setCls(c); setPeek(null); }}>{TAB[c].name}</button>
        ))}
      </div>
      <p className="vc-cap">{TAB[cls].role} · 지금 탈것 대비 숫자를 보여 줘요 (오픈카 일반 = 100)</p>
      {peeked && <ChassisPreview bodyClass={peeked.bodyClass} grade={peeked.grade.code} realModel={realOf(peeked)} />}

      <div className="vm-grid">
        {shown.map((m) => {
          const diff = statDiff(m, currentModel), using = m.modelCode === current;
          const short = !m.owned && data.member && (coins ?? 0) < m.price;
          return (
            <article key={m.modelCode} className={`vm-card${using ? ' using' : ''}${peeked?.modelCode === m.modelCode ? ' peek' : ''}`} data-model={m.modelCode}
              onMouseEnter={() => setPeek(m.modelCode)} onFocus={() => setPeek(m.modelCode)}>
              <header>
                <span className="vm-badge" style={{ background: m.grade.color }}>{m.grade.name}</span>
                <b>{m.name}</b>
                <span className={`vm-status${short ? ' short' : ''}`}>
                  {using ? '사용 중' : m.owned ? '✓ 보유' : short ? `${(m.price - (coins ?? 0)).toLocaleString()}벨 부족` : `${m.price.toLocaleString()}벨`}
                </span>
              </header>
              <ul className="vm-stats">
                {STAT_KEYS.map((k) => (
                  <li key={k}>
                    <span>{STAT_LABEL[k]}</span>
                    <i className="vm-bar"><i style={{ width: barWidth(m.stats[k]) }} /></i>
                    <output>{m.stats[k]}</output>
                    <em className={diff[k] > 0 ? 'up' : diff[k] < 0 ? 'down' : ''}>{sign(diff[k])}</em>
                  </li>
                ))}
              </ul>
              <div className="vc-row">
                {!m.owned && <button type="button" className="btn green" disabled={data.offline || !data.member || short || busy === m.modelCode} onClick={() => buy(m)}>
                  {busy === m.modelCode ? '사는 중…' : '사기'}
                </button>}
                {m.owned && !using && <button type="button" className="btn green" disabled={data.offline || busy === m.modelCode} onClick={() => wear(m)}>
                  {busy === m.modelCode ? '입히는 중…' : '지금 탈것에 입히기'}
                </button>}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
