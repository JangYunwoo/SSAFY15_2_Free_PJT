import { useCallback, useEffect, useState } from 'react';
import { storyApi } from '../api/storyApi.js';

// 나만의 사업 (서버 막 코드 ACT4 · 화면은 7막 2단계): 업종 선택 · 이번 주 진행 · 정산 · 이력. 금액과 정산은 서버가 정하고 화면은 보여 주기만 한다.
export const STORY_SETTLEMENTS = 3;
export const STORY_PROFITABLE = 2;

const won = (value) => `${Number(value || 0).toLocaleString()}냥`;
const signed = (value) => `${value > 0 ? '+' : ''}${Number(value || 0).toLocaleString()}냥`;

/** 사업 목표 진행 문구: 정산 n/3 · 흑자 n/2 */
export function businessGoalText(summary) {
  if (!summary?.sector) return `한 업종에서 주간 정산 ${STORY_SETTLEMENTS}회 (흑자 ${STORY_PROFITABLE}회 이상)`;
  if (summary.storyGoalMet) return '사업 목표 달성! 최종 조건으로 넘어갔어요.';
  return `정산 ${summary.settlements}/${STORY_SETTLEMENTS} · 흑자 ${summary.profitable}/${STORY_PROFITABLE}`;
}

/** 업종별로 매출이 쌓이는 일 (서버 BusinessSector 의 수입 원장) · 지금 할 일 버튼 */
export const SECTOR_WORK = {
  FISHERY: { earn: '잡은 물고기를 팔 때마다', guide: 'fishing', label: '물고기 팔러 가기' },
  AGRI: { earn: '수확한 작물을 팔 때마다', guide: 'market_booth', label: '작물 팔러 가기' },
  MOTORSPORT: { earn: '카트 · 레이스를 완주할 때마다', guide: 'game:racing', label: '레이싱 센터로 가기' },
  REAL_ESTATE: { earn: null, upkeep: true, label: '이번 주 유지비 내기' },
};

/** 사업 한 줄 설명: 서버 정산 규칙(매출 · 계약 보너스 · 위약금 · 운영비) 그대로 */
export function businessLoopText(sector) {
  if (!sector) return '업종을 고르면 그 일로 번 돈이 매출이 되고, 주마다 한 번 정산해 운영비를 내요.';
  const work = SECTOR_WORK[sector.code] || {};
  if (work.upkeep) return `그 주 집 · 차 유지비를 내면 계약 1건, 정산 때 임대료를 받아요. 주 운영비 ${won(sector.weeklyOperatingCost)}보다 더 받아야 흑자.`;
  return `${work.earn || '일할 때마다'} 매출이 쌓여요. 정산 전 계약 ${sector.contractTarget}건을 채우면 보너스, 못 채우면 위약금 · 주 운영비 ${won(sector.weeklyOperatingCost)}보다 더 벌어야 흑자.`;
}

/** 이번 주 상태 → 지금 할 일 하나: 업종 고르기 · 일하기 · 정산하기 (적자 예상이면 정산은 경고와 함께 뒤로) */
export function businessNextAction(data) {
  const { business, preview } = data || {};
  if (!business) return { kind: 'register' };
  if (!preview) return { kind: 'work' };
  if (preview.settledThisWeek) return { kind: 'work', settled: true };
  return { kind: preview.statement.netProfit > 0 ? 'settle' : 'work', loss: preview.statement.netProfit <= 0 };
}

/** v2 납품 버튼: 수산 = 가방 생선 전부(한 번에 50마리까지), 농산 = 작물별 수확분. 값은 서버가 매긴다. */
export function deliverChoices(operations) {
  const d = operations?.deliverable || {};
  const out = [];
  const fish = (d.fish || []).slice(0, 50);
  if (fish.length) out.push({ key: 'fish', label: `잡은 생선 ${fish.length}마리 납품`, request: { fishIds: fish.map((f) => f.id) } });
  for (const c of d.crops || []) {
    if (c.deliverable > 0) out.push({ key: c.itemCode, label: `${c.name} ${c.deliverable}개 납품`, request: { crops: [{ itemCode: c.itemCode, quantity: Math.min(99, c.deliverable) }] } });
  }
  return out;
}

/** v2 운영 영역: 사업장 · 설비 · 평판 · 판매 상한 · 이번 주 미션 · 손님 주문 · 창고 · 납품. 숫자는 모두 서버 값. */
export function BusinessOperationsView({ operations, statement, coinBalance = 0, busy = false, onUpgrade = () => {}, onDeliver = () => {}, onCustomer = () => {}, onFlyer = () => {} }) {
  if (!operations?.equipment) return null;
  const { equipment, site, reputation, missions = [], customerOrder, stock = [], flyer } = operations;
  const stockUnits = stock.reduce((a, s) => a + (s.quantity || 0), 0);
  const customer = missions.find((m) => m.code === 'CUSTOMER');
  const next = equipment.level < equipment.maxLevel ? equipment.level + 1 : null;
  const choices = deliverChoices(operations);
  return <div className="business-ops" aria-label="사업 운영">
    <p className="business-ops-line">
      {site?.stall ? '노점 (판매 50%)' : site?.label} · 설비 Lv{equipment.level}/{equipment.maxLevel} · 평판 {reputation}/100
      {statement ? ` · 이번 주 판매 상한 ${statement.salesCap}개` : ''} · 주 순이익 상한 {won(equipment.profitCap)}
    </p>
    {missions.length > 0 && <ul className="business-missions" aria-label="이번 주 미션">
      {missions.map((m) => <li key={m.code} className={m.done ? 'done' : ''}>{m.done ? '✓' : '·'} {m.label} ({m.progress}/{m.target})</li>)}
    </ul>}
    {missions.length > 0 && <small>미션 2개를 채우면 평판 +10, 못 채우면 그 주 판매 상한이 절반이에요.</small>}
    {customer && !customer.done && customer.attemptsLeft > 0 && customerOrder && <div className="business-customer" role="group" aria-label="손님 주문">
      <small>🧑‍🍳 손님: {customerOrder.hint} (기회 {customer.attemptsLeft}번)</small>
      {customerOrder.options.map((o) => <button key={o} type="button" className="btn" disabled={busy} onClick={() => onCustomer(o)}>{o}</button>)}
    </div>}
    <p className="business-stock">창고 {stockUnits}개 · 정산 때 시장가 ×1.3 으로 팔아요 (7일 지나면 반값, 14일이면 폐기)</p>
    {choices.length > 0 && <div className="business-deliver">
      {choices.map((c) => <button key={c.key} type="button" className="btn" disabled={busy} onClick={() => onDeliver(c.request)}>{c.label}</button>)}
    </div>}
    {next && <button type="button" className="btn business-equipment" disabled={busy || coinBalance < equipment.nextPrice} onClick={() => onUpgrade(next)}>
      설비 Lv{next} 투자 · {won(equipment.nextPrice)}
    </button>}
    {flyer && <button type="button" className="btn business-flyer" disabled={busy || flyer.left <= 0 || reputation >= 100 || coinBalance < flyer.price}
      onClick={onFlyer} title="홍보 전단을 인쇄하면 평판이 올라 판매 상한이 늘어요">
      📰 홍보 전단 인쇄 · {won(flyer.price)} (평판 +{flyer.reputation}, 이번 주 {flyer.left}번 남음)
    </button>}
  </div>;
}

export function BusinessPanelView({ data, busy = false, onRegister = () => {}, onSettle = () => {}, onWork = () => {},
  onUpgrade = () => {}, onDeliver = () => {}, onCustomer = () => {}, onFlyer = () => {} }) {
  if (!data) return null;
  if (!data.available) return <section className="business-panel locked" aria-label="사업 운영">
    <strong>🏢 나만의 사업</strong>
    <p>콘텐츠 스탬프을 완성하면 업종을 골라 사업을 시작할 수 있어요.</p>
  </section>;
  const { business, preview, history = [], summary, sectors = [] } = data;
  const current = sectors.find((s) => s.code === business?.sector);
  const next = businessNextAction(data);
  const work = SECTOR_WORK[business?.sector] || {};
  const st = preview?.statement;
  const workButton = (primary) => <button type="button" className={`btn${primary ? ' green business-primary' : ''}`} disabled={busy} onClick={() => onWork(business.sector)}>{work.label || '일거리 찾기'}</button>;
  const sectorList = <ul className="business-sector-list" role="group" aria-label="업종 선택">
    {sectors.filter((s) => s.code !== business?.sector).map((s) => <li key={s.code}>
      <span><strong>{s.label}</strong><small>등록 {won(s.registrationFee)} · 운영비 주 {won(s.weeklyOperatingCost)} · 계약 {s.contractTarget}건</small></span>
      <button type="button" className="btn" disabled={busy || !data.enabled} onClick={() => onRegister(s.code)} title={s.description}>
        {business ? `업종 변경 · ${s.label}` : `${s.label} 시작`}
      </button>
    </li>)}
  </ul>;
  return <section className="business-panel" aria-label="사업 운영">
    <header>
      <strong>🏢 {current ? current.label : '나만의 사업'}</strong>
      <span className="business-goal">목표 · 한 업종으로 주간 정산 {STORY_SETTLEMENTS}번 중 {STORY_PROFITABLE}번 흑자</span>
      <small>{businessGoalText(summary)}</small>
    </header>
    <p className="business-loop">{businessLoopText(current)}</p>
    {next.kind === 'register' && <>
      <p className="business-next">지금 할 일 · 업종을 골라 사업자 등록하기</p>
      {data.enabled ? sectorList : <small>지금은 새 사업 등록을 잠시 멈췄어요.</small>}
    </>}
    {business && preview && <div className="business-week" aria-label="이번 주 진행">
      <p>이번 주 계약 {preview.salesCount}/{preview.contractTarget}{preview.contractMet ? ' ✓' : ''} · 예상 순이익 <b className={st.netProfit > 0 ? 'profit' : 'loss'}>{signed(st.netProfit)}</b></p>
      {next.kind === 'settle'
        ? <button type="button" className="btn green business-primary" disabled={busy} onClick={onSettle}>이번 주 정산하기 · 흑자 {signed(st.netProfit)} (지갑 {signed(st.coinDelta)})</button>
        : workButton(true)}
      {next.settled && <small>이번 주 정산 완료 · 다음 주 월요일에 다시 정산할 수 있어요.</small>}
      {next.kind === 'settle' && workButton(false)}
      {next.loss && !next.settled && <div className="business-loss" role="note">
        <small>⚠ 지금 정산하면 적자로 기록돼요{preview.contractMet ? '' : ` (계약 ${preview.salesCount}/${preview.contractTarget} · 위약금 ${won(st.penalty)})`}. 계약을 더 채운 뒤 정산하세요.</small>
        <button type="button" className="btn business-settle-loss" disabled={busy} onClick={onSettle}>그래도 정산하기 (순이익 {signed(st.netProfit)} · 지갑 {signed(st.coinDelta)})</button>
      </div>}
      <details className="business-details">
        <summary>상세 보기</summary>
        <dl>
          <dt>매출</dt><dd>{won(st.revenue)}</dd>
          <dt>계약 보너스</dt><dd>{won(st.bonus)}</dd>
          <dt>운영비</dt><dd>-{won(st.operatingCost)}</dd>
          {st.penalty > 0 && <><dt>위약금</dt><dd>-{won(st.penalty)}</dd></>}
          {st.stockSold > 0 && <><dt>재고 판매 ({st.stockSold}개)</dt><dd>{won(st.stockValue)}</dd><dt>차익</dt><dd>{won(st.markup)}</dd></>}
          {st.packagingCost > 0 && <><dt>포장비</dt><dd>-{won(st.packagingCost)}</dd></>}
          <dt>세금</dt><dd>-{won(st.tax)}</dd>
          {st.profitCapCut > 0 && <><dt>주간 순이익 상한 초과</dt><dd>-{won(st.profitCapCut)} (평판으로)</dd></>}
          <dt>예상 순이익</dt><dd className={st.netProfit > 0 ? 'profit' : 'loss'}>{signed(st.netProfit)}</dd>
          <dt>재고 (참고)</dt><dd>{preview.inventory}</dd>
        </dl>
        {history.length > 0 && <ul className="business-history" aria-label="정산 이력">
          {history.map((h) => <li key={h.id} className={h.netProfit > 0 ? 'profit' : 'loss'}>
            <span>{h.weekStart}</span><span>계약 {h.salesCount}/{h.contractTarget}</span><strong>{signed(h.netProfit)}</strong>
          </li>)}
        </ul>}
      </details>
    </div>}
    {business && data.v2 && <BusinessOperationsView operations={data.operations} statement={st} coinBalance={data.coinBalance} busy={busy}
      onUpgrade={onUpgrade} onDeliver={onDeliver} onCustomer={onCustomer} onFlyer={onFlyer} />}
    {business && data.enabled && <details className="business-sectors">
      <summary>업종 바꾸기</summary>
      {sectorList}
      <small>업종을 바꾸면 등록비를 다시 내고, 정산 횟수는 0회부터 다시 셉니다.{data.v2 ? ' 업종은 4주에 한 번만 바꿀 수 있고, 창고 재고 · 설비는 넘어가지 않아요.' : ''}</small>
    </details>}
  </section>;
}

/** 사업 패널. refreshKey 가 바뀌면(스토리 진행 · 지갑 변화) 다시 불러온다. */
export default function BusinessPanel({ refreshKey, api = storyApi, onGuide }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const load = useCallback(() => api.business().then(setData).catch(() => setMessage('사업 정보를 불러오지 못했어요.')), [api]);
  useEffect(() => { void load(); }, [load, refreshKey]);
  const run = async (action, done) => {
    setBusy(true);
    setMessage('');
    try {
      const result = await action();
      setMessage(done(result));
      await load();
    } catch (error) {
      setMessage(error?.message || '요청을 처리하지 못했어요.');
    } finally {
      setBusy(false);
    }
  };
  return <div className="business-panel-wrap">
    <BusinessPanelView data={data} busy={busy}
      onRegister={(sector) => run(() => api.registerBusiness(sector), (r) => `사업자 등록 완료 (-${won(r.registrationFee)})`)}
      onSettle={() => run(() => api.settleBusiness(), (r) => `${r.profitable ? '흑자' : '적자'} 정산 · 순이익 ${signed(r.statement?.netProfit)}${r.actAdvanced ? ' · 최종 조건 시작!' : ''}`)}
      onWork={(sector) => SECTOR_WORK[sector]?.upkeep
        ? run(() => api.settleUpkeep(), (r) => `이번 주 유지비 ${won(r?.total)}을 냈어요.`)
        : onGuide?.(SECTOR_WORK[sector]?.guide || 'minigame')}
      onUpgrade={(level) => run(() => api.upgradeBusinessEquipment(level), (r) => `설비 Lv${r.level} (-${won(r.price)}) · 주 순이익 상한 ${won(r.profitCap)}`)}
      onDeliver={(request) => run(() => api.deliverBusinessStock(request), (r) => `${r.units}개 납품 (값 ${won(r.stockValue)}) · 정산 때 팔아요`)}
      onCustomer={(choice) => run(() => api.serveBusinessCustomer(choice), (r) => (r.correct ? '손님이 만족했어요! 미션 완료' : `다른 걸 찾으셨대요. 남은 기회 ${r.attemptsLeft}번`))}
      onFlyer={() => run(() => api.printBusinessFlyer(), (r) => `전단을 돌렸어요 (-${won(r.price)}) · 평판 ${r.reputation} · 이번 주 ${r.printsLeft}번 남음`)} />
    {message && <p role="status">{message}</p>}
  </div>;
}
