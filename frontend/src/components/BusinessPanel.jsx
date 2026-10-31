import { useCallback, useEffect, useState } from 'react';
import { storyApi } from '../api/storyApi.js';

// 4막 사업 운영 (2번작업 7단계): 업종 선택 · 이번 주 진행 · 정산 · 이력. 금액과 정산은 서버가 정하고 화면은 보여 주기만 한다.
export const STORY_SETTLEMENTS = 3;
export const STORY_PROFITABLE = 2;

const won = (value) => `${Number(value || 0).toLocaleString()}냥`;
const signed = (value) => `${value > 0 ? '+' : ''}${Number(value || 0).toLocaleString()}냥`;

/** 4막 목표 문구: 정산 n/3 · 흑자 n/2 */
export function businessGoalText(summary) {
  if (!summary?.sector) return `한 업종에서 주간 정산 ${STORY_SETTLEMENTS}회 (흑자 ${STORY_PROFITABLE}회 이상)`;
  if (summary.storyGoalMet) return '사업 목표 달성! 5막으로 넘어갔어요.';
  return `정산 ${summary.settlements}/${STORY_SETTLEMENTS} · 흑자 ${summary.profitable}/${STORY_PROFITABLE}`;
}

export function BusinessPanelView({ data, busy = false, onRegister = () => {}, onSettle = () => {} }) {
  if (!data) return null;
  if (!data.available) return <section className="business-panel locked" aria-label="사업 운영">
    <strong>🏢 나만의 사업 (4막)</strong>
    <p>콘텐츠 여권을 완성하면 업종을 골라 사업을 시작할 수 있어요.</p>
  </section>;
  const { business, preview, history = [], summary, sectors = [] } = data;
  const current = sectors.find((s) => s.code === business?.sector);
  return <section className="business-panel" aria-label="사업 운영">
    <header>
      <strong>🏢 {current ? current.label : '나만의 사업'}</strong>
      <small>{businessGoalText(summary)}</small>
    </header>
    {business && preview && <div className="business-week" aria-label="이번 주 진행">
      <p>계약 {preview.salesCount}/{preview.contractTarget}{preview.contractMet ? ' ✓' : ''} · 재고 {preview.inventory}</p>
      <dl>
        <dt>매출</dt><dd>{won(preview.statement.revenue)}</dd>
        <dt>계약 보너스</dt><dd>{won(preview.statement.bonus)}</dd>
        <dt>운영비</dt><dd>-{won(preview.statement.operatingCost)}</dd>
        {preview.statement.penalty > 0 && <><dt>위약금</dt><dd>-{won(preview.statement.penalty)}</dd></>}
        <dt>세금</dt><dd>-{won(preview.statement.tax)}</dd>
        <dt>예상 순이익</dt><dd className={preview.statement.netProfit > 0 ? 'profit' : 'loss'}>{signed(preview.statement.netProfit)}</dd>
      </dl>
      {preview.settledThisWeek
        ? <small>이번 주 정산 완료 · 다음 주 월요일에 다시 정산할 수 있어요.</small>
        : <button type="button" className="btn green" disabled={busy} onClick={onSettle}>이번 주 정산하기 ({signed(preview.statement.coinDelta)})</button>}
    </div>}
    {data.enabled && <div className="business-sectors" role="group" aria-label="업종 선택">
      {sectors.filter((s) => s.code !== business?.sector).map((s) => <button key={s.code} type="button" className="btn" disabled={busy}
        onClick={() => onRegister(s.code)} title={s.description}>
        {business ? '업종 변경' : '등록'} · {s.label} ({won(s.registrationFee)}, 주 운영비 {won(s.weeklyOperatingCost)})
      </button>)}
      {business && <small>업종을 바꾸면 정산 횟수는 0회부터 다시 셉니다.</small>}
    </div>}
    {history.length > 0 && <ul className="business-history" aria-label="정산 이력">
      {history.map((h) => <li key={h.id} className={h.netProfit > 0 ? 'profit' : 'loss'}>
        <span>{h.weekStart}</span><span>계약 {h.salesCount}/{h.contractTarget}</span><strong>{signed(h.netProfit)}</strong>
      </li>)}
    </ul>}
  </section>;
}

/** 사업 패널. refreshKey 가 바뀌면(스토리 진행 · 지갑 변화) 다시 불러온다. */
export default function BusinessPanel({ refreshKey, api = storyApi }) {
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
      onSettle={() => run(() => api.settleBusiness(), (r) => `${r.profitable ? '흑자' : '적자'} 정산 · 순이익 ${signed(r.statement?.netProfit)}${r.actAdvanced ? ' · 5막 시작!' : ''}`)} />
    {message && <p role="status">{message}</p>}
  </div>;
}
