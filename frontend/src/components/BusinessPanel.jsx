import { useCallback, useEffect, useState } from 'react';
import { storyApi } from '../api/storyApi.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';
import { localizeItemName } from '../i18n/content.js';
import { localizeCustomerHint, localizeCustomerOption, localizeMissionLabel, localizeSector, localizeSiteLabel } from '../i18n/storyContent.js';

// 나만의 사업 (서버 막 코드 ACT4 · 화면은 7막 2단계): 업종 선택 · 이번 주 진행 · 정산 · 이력. 금액과 정산은 서버가 정하고 화면은 보여 주기만 한다.
export const STORY_SETTLEMENTS = 3;
export const STORY_PROFITABLE = 2;

const won = (value) => i18n.t('businessCoins', { amount: Number(value || 0).toLocaleString() });
const signed = (value) => i18n.t('businessCoins', { amount: `${value > 0 ? '+' : ''}${Number(value || 0).toLocaleString()}` });

/** 사업 목표 진행 문구: 정산 n/3 · 흑자 n/2 */
export function businessGoalText(summary) {
  const { t } = i18n;
  if (!summary?.sector) return t('businessGoalStart', { settlements: STORY_SETTLEMENTS, profitable: STORY_PROFITABLE });
  if (summary.storyGoalMet) return t('businessGoalMet');
  return t('businessGoalProgress', { settlements: summary.settlements, settlementsTarget: STORY_SETTLEMENTS, profitable: summary.profitable, profitableTarget: STORY_PROFITABLE });
}

/** 업종별로 매출이 쌓이는 일 (서버 BusinessSector 의 수입 원장) · 지금 할 일 버튼 (문구는 번역 키) */
export const SECTOR_WORK = {
  FISHERY: { earn: 'businessEarnFishery', guide: 'fishing', label: 'businessWorkFishery' },
  AGRI: { earn: 'businessEarnAgri', guide: 'market_booth', label: 'businessWorkAgri' },
  MOTORSPORT: { earn: 'businessEarnMotorsport', guide: 'game:racing', label: 'businessWorkMotorsport' },
  REAL_ESTATE: { earn: null, upkeep: true, label: 'businessWorkRealEstate' },
};

/** 사업 한 줄 설명: 서버 정산 규칙(매출 · 계약 보너스 · 위약금 · 운영비) 그대로 */
export function businessLoopText(sector) {
  const { t } = i18n;
  if (!sector) return t('businessLoopNone');
  const work = SECTOR_WORK[sector.code] || {};
  if (work.upkeep) return t('businessLoopUpkeep', { cost: won(sector.weeklyOperatingCost) });
  return t('businessLoopWork', { earn: t(work.earn || 'businessEarnDefault'), target: sector.contractTarget, cost: won(sector.weeklyOperatingCost) });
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
  const { t } = i18n;
  const d = operations?.deliverable || {};
  const out = [];
  const fish = (d.fish || []).slice(0, 50);
  if (fish.length) out.push({ key: 'fish', label: t('businessDeliverFish', { count: fish.length }), request: { fishIds: fish.map((f) => f.id) } });
  for (const c of d.crops || []) {
    if (c.deliverable > 0) out.push({ key: c.itemCode, label: t('businessDeliverCrop', { name: localizeItemName(c.name, c.itemCode, i18n.get()), count: c.deliverable }), request: { crops: [{ itemCode: c.itemCode, quantity: Math.min(99, c.deliverable) }] } });
  }
  return out;
}

/** v2 운영 영역: 사업장 · 설비 · 평판 · 판매 상한 · 이번 주 미션 · 손님 주문 · 창고 · 납품. 숫자는 모두 서버 값. */
export function BusinessOperationsView({ operations, statement, sector = null, coinBalance = 0, busy = false, onUpgrade = () => {}, onDeliver = () => {}, onCustomer = () => {}, onFlyer = () => {} }) {
  const { language, t } = useI18n();
  if (!operations?.equipment) return null;
  const { equipment, site, reputation, missions = [], customerOrder, stock = [], flyer } = operations;
  const stockUnits = stock.reduce((a, s) => a + (s.quantity || 0), 0);
  const customer = missions.find((m) => m.code === 'CUSTOMER');
  const next = equipment.level < equipment.maxLevel ? equipment.level + 1 : null;
  const choices = deliverChoices(operations);
  return <div className="business-ops" aria-label={t('businessAria')}>
    <p className="business-ops-line">
      {t('businessOpsLine', {
        site: site?.stall ? t('businessStall') : localizeSiteLabel(site, language), level: equipment.level, max: equipment.maxLevel, reputation,
        salesCap: statement ? t('businessSalesCap', { count: statement.salesCap }) : '', profitCap: won(equipment.profitCap),
      })}
    </p>
    {missions.length > 0 && <ul className="business-missions" aria-label={t('businessMissionsAria')}>
      {missions.map((m) => <li key={m.code} className={m.done ? 'done' : ''}>{m.done ? '✓' : '·'} {localizeMissionLabel(m, sector, language)} ({m.progress}/{m.target})</li>)}
    </ul>}
    {missions.length > 0 && <small>{t('businessMissionsNote')}</small>}
    {customer && !customer.done && customer.attemptsLeft > 0 && customerOrder && <div className="business-customer" role="group" aria-label={t('businessCustomerAria')}>
      <small>{t('businessCustomer', { hint: localizeCustomerHint(customerOrder.hint, language), count: customer.attemptsLeft })}</small>
      {customerOrder.options.map((o, i) => <button key={o} type="button" className="btn" disabled={busy} onClick={() => onCustomer(o)}>{localizeCustomerOption(o, i, language)}</button>)}
    </div>}
    <p className="business-stock">{t('businessStock', { count: stockUnits })}</p>
    {choices.length > 0 && <div className="business-deliver">
      {choices.map((c) => <button key={c.key} type="button" className="btn" disabled={busy} onClick={() => onDeliver(c.request)}>{c.label}</button>)}
    </div>}
    {next && <button type="button" className="btn business-equipment" disabled={busy || coinBalance < equipment.nextPrice} onClick={() => onUpgrade(next)}>
      {t('businessUpgrade', { level: next, price: won(equipment.nextPrice) })}
    </button>}
    {flyer && <button type="button" className="btn business-flyer" disabled={busy || flyer.left <= 0 || reputation >= 100 || coinBalance < flyer.price}
      onClick={onFlyer} title={t('businessFlyerTitle')}>
      {t('businessFlyer', { price: won(flyer.price), reputation: flyer.reputation, left: flyer.left })}
    </button>}
  </div>;
}

export function BusinessPanelView({ data, busy = false, onRegister = () => {}, onSettle = () => {}, onWork = () => {},
  onUpgrade = () => {}, onDeliver = () => {}, onCustomer = () => {}, onFlyer = () => {} }) {
  const { language, t } = useI18n();
  if (!data) return null;
  if (!data.available) return <section className="business-panel locked" aria-label={t('businessAria')}>
    <strong>🏢 {t('businessTitle')}</strong>
    <p>{t('businessLocked')}</p>
  </section>;
  const { business, preview, history = [], summary } = data;
  const sectors = (data.sectors || []).map((s) => localizeSector(s, language));
  const current = sectors.find((s) => s.code === business?.sector);
  const next = businessNextAction(data);
  const work = SECTOR_WORK[business?.sector] || {};
  const st = preview?.statement;
  const workButton = (primary) => <button type="button" className={`btn${primary ? ' green business-primary' : ''}`} disabled={busy} onClick={() => onWork(business.sector)}>{t(work.label || 'businessFindWork')}</button>;
  const sectorList = <ul className="business-sector-list" role="group" aria-label={t('businessSectorAria')}>
    {sectors.filter((s) => s.code !== business?.sector).map((s) => <li key={s.code}>
      <span><strong>{s.label}</strong><small>{t('businessSectorInfo', { fee: won(s.registrationFee), cost: won(s.weeklyOperatingCost), target: s.contractTarget })}</small></span>
      <button type="button" className="btn" disabled={busy || !data.enabled} onClick={() => onRegister(s.code)} title={s.description}>
        {business ? t('businessSwitchTo', { sector: s.label }) : t('businessStart', { sector: s.label })}
      </button>
    </li>)}
  </ul>;
  return <section className="business-panel" aria-label={t('businessAria')}>
    <header>
      <strong>🏢 {current ? current.label : t('businessTitle')}</strong>
      <span className="business-goal">{t('businessGoal', { settlements: STORY_SETTLEMENTS, profitable: STORY_PROFITABLE })}</span>
      <small>{businessGoalText(summary)}</small>
    </header>
    <p className="business-loop">{businessLoopText(current)}</p>
    {next.kind === 'register' && <>
      <p className="business-next">{t('businessNextRegister')}</p>
      {data.enabled ? sectorList : <small>{t('businessRegisterPaused')}</small>}
    </>}
    {business && preview && <div className="business-week" aria-label={t('businessWeekAria')}>
      <p>{t('businessWeekLine', { count: preview.salesCount, target: preview.contractTarget, met: preview.contractMet ? ' ✓' : '' })}<b className={st.netProfit > 0 ? 'profit' : 'loss'}>{signed(st.netProfit)}</b></p>
      {next.kind === 'settle'
        ? <button type="button" className="btn green business-primary" disabled={busy} onClick={onSettle}>{t('businessSettle', { profit: signed(st.netProfit), wallet: signed(st.coinDelta) })}</button>
        : workButton(true)}
      {next.settled && <small>{t('businessSettledNote')}</small>}
      {next.kind === 'settle' && workButton(false)}
      {next.loss && !next.settled && <div className="business-loss" role="note">
        <small>{t('businessLossWarn', { contract: preview.contractMet ? '' : t('businessLossContract', { count: preview.salesCount, target: preview.contractTarget, penalty: won(st.penalty) }) })}</small>
        <button type="button" className="btn business-settle-loss" disabled={busy} onClick={onSettle}>{t('businessSettleAnyway', { profit: signed(st.netProfit), wallet: signed(st.coinDelta) })}</button>
      </div>}
      <details className="business-details">
        <summary>{t('businessDetails')}</summary>
        <dl>
          <dt>{t('businessRevenue')}</dt><dd>{won(st.revenue)}</dd>
          <dt>{t('businessBonus')}</dt><dd>{won(st.bonus)}</dd>
          <dt>{t('businessOperatingCost')}</dt><dd>-{won(st.operatingCost)}</dd>
          {st.penalty > 0 && <><dt>{t('businessPenalty')}</dt><dd>-{won(st.penalty)}</dd></>}
          {st.stockSold > 0 && <><dt>{t('businessStockSold', { count: st.stockSold })}</dt><dd>{won(st.stockValue)}</dd><dt>{t('businessMarkup')}</dt><dd>{won(st.markup)}</dd></>}
          {st.packagingCost > 0 && <><dt>{t('businessPackaging')}</dt><dd>-{won(st.packagingCost)}</dd></>}
          <dt>{t('businessTax')}</dt><dd>-{won(st.tax)}</dd>
          {st.profitCapCut > 0 && <><dt>{t('businessProfitCapCut')}</dt><dd>-{won(st.profitCapCut)}{t('businessToReputation')}</dd></>}
          <dt>{t('businessExpectedProfit')}</dt><dd className={st.netProfit > 0 ? 'profit' : 'loss'}>{signed(st.netProfit)}</dd>
          <dt>{t('businessInventory')}</dt><dd>{preview.inventory}</dd>
        </dl>
        {history.length > 0 && <ul className="business-history" aria-label={t('businessHistoryAria')}>
          {history.map((h) => <li key={h.id} className={h.netProfit > 0 ? 'profit' : 'loss'}>
            <span>{h.weekStart}</span><span>{t('businessHistoryContracts', { count: h.salesCount, target: h.contractTarget })}</span><strong>{signed(h.netProfit)}</strong>
          </li>)}
        </ul>}
      </details>
    </div>}
    {business && data.v2 && <BusinessOperationsView operations={data.operations} statement={st} sector={business.sector} coinBalance={data.coinBalance} busy={busy}
      onUpgrade={onUpgrade} onDeliver={onDeliver} onCustomer={onCustomer} onFlyer={onFlyer} />}
    {business && data.enabled && <details className="business-sectors">
      <summary>{t('businessChangeSector')}</summary>
      {sectorList}
      <small>{t('businessChangeNote')}{data.v2 ? t('businessChangeNoteV2') : ''}</small>
    </details>}
  </section>;
}

/** 사업 패널. refreshKey 가 바뀌면(스토리 진행 · 지갑 변화) 다시 불러온다. */
export default function BusinessPanel({ refreshKey, api = storyApi, onGuide }) {
  const { t } = useI18n();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const load = useCallback(() => api.business().then(setData).catch(() => setMessage(i18n.t('businessLoadFailed'))), [api]);
  useEffect(() => { void load(); }, [load, refreshKey]);
  const run = async (action, done) => {
    setBusy(true);
    setMessage('');
    try {
      const result = await action();
      setMessage(done(result));
      await load();
    } catch (error) {
      setMessage(localizedErrorMessage(error, t, 'businessRequestFailed'));
    } finally {
      setBusy(false);
    }
  };
  return <div className="business-panel-wrap">
    <BusinessPanelView data={data} busy={busy}
      onRegister={(sector) => run(() => api.registerBusiness(sector), (r) => t('businessRegistered', { fee: won(r.registrationFee) }))}
      onSettle={() => run(() => api.settleBusiness(), (r) => t('businessSettledResult', { result: t(r.profitable ? 'businessProfit' : 'businessLoss'), profit: signed(r.statement?.netProfit), advanced: r.actAdvanced ? t('businessActAdvanced') : '' }))}
      onWork={(sector) => SECTOR_WORK[sector]?.upkeep
        ? run(() => api.settleUpkeep(), (r) => t('businessUpkeepPaid', { amount: won(r?.total) }))
        : onGuide?.(SECTOR_WORK[sector]?.guide || 'minigame')}
      onUpgrade={(level) => run(() => api.upgradeBusinessEquipment(level), (r) => t('businessUpgraded', { level: r.level, price: won(r.price), cap: won(r.profitCap) }))}
      onDeliver={(request) => run(() => api.deliverBusinessStock(request), (r) => t('businessDelivered', { units: r.units, value: won(r.stockValue) }))}
      onCustomer={(choice) => run(() => api.serveBusinessCustomer(choice), (r) => (r.correct ? t('businessCustomerHappy') : t('businessCustomerWrong', { count: r.attemptsLeft })))}
      onFlyer={() => run(() => api.printBusinessFlyer(), (r) => t('businessFlyerDone', { price: won(r.price), reputation: r.reputation, left: r.printsLeft }))} />
    {message && <p role="status">{message}</p>}
  </div>;
}
