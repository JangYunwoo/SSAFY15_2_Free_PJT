import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { boothApi } from '../api/boothApi.js';
import { fishSaleLimitText } from '../api/fishingApi.js';
import { newKey } from '../api/v1.js';
import { FARM_ITEMS } from '../game/farmView.js';
import { sfx } from '../game/sfx.js';
import { toast } from '../game/ui.js';

/** 13번 10장 #4: 하루 한도(작물 · 활동 수입 소프트캡)로 깎였을 때 안내 */
const halved = (paid, face) => (paid != null && paid < face ? ' (오늘 수입이 많아 기준을 넘은 부분은 줄여서 받았어요)' : '');

// 🧺 농부의마켓 부스 사기 · 팔기 (shared/marketBooths.json · 서버 booth/MarketBoothService)
//  팔기: 내 가방 중 이 부스가 사는 품목만 · 품목별 개수 · 합계 · [팔기] · [전부 팔기] (가격은 서버가 정함)
//  사기: 꽃 부스 꽃다발 · 개수 · [사기]
//  생선은 한 마리마다 값이 달라서 같은 종류끼리 묶고, 개수만큼 비싼 것부터 팜
const why = (e) => (e?.status === 401 ? '로그인하면 쓸 수 있어요' : e?.message || '잠시 뒤에 다시 해 주세요');

function Stepper({ value, max, onChange, label, disabled }) {
  return (
    <div className="booth-step" role="group" aria-label={`${label} 개수`}>
      <button type="button" className="btn" disabled={disabled || value <= 0} onClick={() => onChange(value - 1)} aria-label="하나 빼기">−</button>
      <output aria-live="polite">{value}</output>
      <button type="button" className="btn" disabled={disabled || value >= max} onClick={() => onChange(value + 1)} aria-label="하나 더">+</button>
      <button type="button" className="btn booth-max" disabled={disabled || value >= max} onClick={() => onChange(max)}>전부</button>
    </div>
  );
}

export default function MarketBooth({ engine, player, booth, merchant }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(null);
  const [pick, setPick] = useState({}); // 품목(작물 코드 · 생선 종류) → 팔 개수
  const [buyN, setBuyN] = useState(1);
  const [busy, setBusy] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [thanks, setThanks] = useState('');
  const keys = useRef(new Map()); // 같은 요청을 다시 보낼 때 같은 키 (두 번 처리 막기)

  const load = useCallback(async () => {
    try {
      const r = await boothApi.view(booth);
      setData(r); setError(''); setPick({});
      setTab((t) => t || (r.booth.buys ? 'sell' : 'buy'));
    } catch (e) { setError(why(e)); }
  }, [booth]);
  useEffect(() => { load(); }, [load]);

  // 팔 수 있는 줄: 작물은 코드별 · 생선은 종류별 (비싼 것부터)
  const rows = useMemo(() => {
    if (!data) return [];
    const crops = data.crops.map((c) => ({ id: c.itemCode, name: c.name, icon: FARM_ITEMS[c.itemCode]?.icon || '🧺', have: c.quantity, prices: Array(c.quantity).fill(c.unitPrice), unit: c.unitPrice }));
    const bySpecies = new Map();
    for (const f of data.fish) {
      if (!bySpecies.has(f.speciesCode)) bySpecies.set(f.speciesCode, { id: `fish:${f.speciesCode}`, name: f.name, icon: '🐟', fish: [] });
      bySpecies.get(f.speciesCode).fish.push(f);
    }
    const fish = [...bySpecies.values()].map((g) => {
      g.fish.sort((a, b) => b.salePrice - a.salePrice);
      return { ...g, have: g.fish.length, prices: g.fish.map((f) => f.salePrice), unit: null };
    });
    return [...crops, ...fish];
  }, [data]);
  const sum = (row, n) => row.prices.slice(0, n).reduce((a, b) => a + b, 0);
  const total = rows.reduce((t, r) => t + sum(r, pick[r.id] || 0), 0);
  const allTotal = rows.reduce((t, r) => t + sum(r, r.have), 0);

  const send = async (label, call) => {
    if (busy) return;
    setBusy(true);
    const key = keys.current.get(label) || newKey();
    keys.current.set(label, key);
    try {
      const r = await call(key);
      keys.current.delete(label);
      engine.marketWallet(r.coinBalance, player.id);
      setThanks(r.thanks || '');
      sfx.coin();
      return r;
    } catch (e) {
      sfx.miss(); toast(why(e));
      if (e?.status && e.status < 500) keys.current.delete(label);
      if (e?.status === 409 || e?.status === 422) load();
      return null;
    } finally { setBusy(false); }
  };

  const sell = async (all) => {
    const body = all ? { all: true } : {
      crops: rows.filter((r) => !r.fish && pick[r.id] > 0).map((r) => ({ itemCode: r.id, quantity: pick[r.id] })),
      fishIds: rows.filter((r) => r.fish && pick[r.id] > 0).flatMap((r) => r.fish.slice(0, pick[r.id]).map((f) => f.id)),
    };
    const label = all ? 'sell-all' : `sell:${JSON.stringify(body)}`;
    const r = await send(label, (key) => boothApi.sell(booth, body, key));
    setConfirmAll(false);
    if (r) {
      const got = (r.paidCoins ?? r.total).toLocaleString();
      toast(r.fishKept > 0 ? `💰 ${r.soldCount}개를 팔아서 +${got}냥 · 오늘 생선 한도가 차서 ${r.fishKept}마리는 남겼어요`
        : `💰 ${r.soldCount}개를 팔아서 +${got}냥${halved(r.paidCoins, r.total)}`);
      await load();
    }
  };

  const buy = async (item) => {
    const r = await send(`buy:${item.itemCode}:${buyN}`, (key) => boothApi.buy(booth, { itemCode: item.itemCode, quantity: buyN }, key));
    if (r) { toast(`💐 ${item.name} ${buyN}개를 샀어요 (-${r.price.toLocaleString()}냥)`); engine.bouquetsChanged?.(r.quantity); setBuyN(1); await load(); }
  };

  if (error) return <p className="shop-empty">{error} <button type="button" className="btn" onClick={load}>다시</button></p>;
  if (!data) return <p className="shop-empty">부스를 여는 중이에요…</p>;
  const tabs = [data.booth.buys && ['sell', '팔기'], data.booth.sells && ['buy', '사기']].filter(Boolean);
  return (
    <div className="market-booth">
      {thanks && <p className="booth-thanks" role="status"><b>{merchant}</b> “{thanks}”</p>}
      {tabs.length > 1 && <div className="farm-tabs" role="tablist">
        {tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => { sfx.click(); setTab(id); }}>{label}</button>)}
      </div>}

      {tab === 'sell' && (!rows.length
        ? <p className="shop-empty">{booth === 'dry' ? '팔 생선이 없어요. 바닷가에서 낚시해 보세요!' : `${data.booth.name} 부스에 팔 작물이 없어요. 텃밭에서 길러 보세요!`}</p>
        : <>
          <div className="phone-list">
            {rows.map((r) => (
              <div key={r.id} className="phone-row booth-row">
                <span aria-hidden="true">{r.icon}</span>
                <b>{r.name} <small>×{r.have}</small></b>
                <small>{r.unit ? `${r.unit}냥` : `${r.prices[r.prices.length - 1]}~${r.prices[0]}냥 · 비싼 것부터`}</small>
                <Stepper value={pick[r.id] || 0} max={r.have} label={r.name} disabled={busy} onChange={(n) => setPick((p) => ({ ...p, [r.id]: Math.max(0, Math.min(r.have, n)) }))} />
              </div>
            ))}
          </div>
          {data.fishSale && <p className="fish-market-limit">{fishSaleLimitText(data.fishSale)}</p>}
          <div className="booth-total">
            <span>합계 <b>{total.toLocaleString()}냥</b></span>
            <button type="button" className="btn green" disabled={busy || total <= 0} onClick={() => sell(false)}>{busy ? '판매 중…' : '판매'}</button>
          </div>
          {!confirmAll
            ? <button type="button" className="btn booth-all" disabled={busy} onClick={() => setConfirmAll(true)}>전부 팔기 · {allTotal.toLocaleString()}냥</button>
            : <div className="fish-market-confirm" role="group" aria-label="전부 팔기 확인">
              <span>{data.booth.name} 부스에 전부 팔까요? (+{allTotal.toLocaleString()}냥)</span>
              <div>
                <button type="button" className="btn" disabled={busy} onClick={() => setConfirmAll(false)}>취소</button>
                <button type="button" className="btn green" disabled={busy} onClick={() => sell(true)}>전부 팔기</button>
              </div>
            </div>}
        </>)}

      {tab === 'buy' && <div className="phone-list">
        {data.goods.map((g) => (
          <div key={g.itemCode} className="phone-row booth-row">
            <span aria-hidden="true">💐</span>
            <b>{g.name} <small>가진 것 {g.owned}개</small></b>
            <small>{g.price.toLocaleString()}냥 · 친구에게 줄 수 있어요</small>
            <Stepper value={buyN} max={99} label={g.name} disabled={busy} onChange={(n) => setBuyN(Math.max(1, Math.min(99, n)))} />
            <button type="button" className="btn green booth-buy" disabled={busy || player.coins < g.price * buyN} onClick={() => buy(g)}>
              {(g.price * buyN).toLocaleString()}냥에 사기
            </button>
          </div>
        ))}
        <p className="phone-hint">💐 폰 → 친구에서 친구 한 명에게 하루 한 번 꽃을 보낼 수 있어요. 꽃을 주고받은 날마다 친한 친구 점수가 올라요.</p>
      </div>}
    </div>
  );
}
