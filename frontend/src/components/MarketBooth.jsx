import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { boothApi } from '../api/boothApi.js';
import { fishSaleLimitText } from '../api/fishingApi.js';
import { newKey } from '../api/v1.js';
import { FARM_ITEMS } from '../game/farmView.js';
import { sfx } from '../game/sfx.js';
import { toast } from '../game/ui.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';
import { localizeBoothName, localizeBoothThanks, localizeItemName } from '../i18n/content.js';

/** 13번 10장 #4: 하루 한도(작물 · 활동 수입 소프트캡)로 깎였을 때 안내 */
const halved = (paid, face) => (paid != null && paid < face ? i18n.t('shopReducedIncome') : '');

// 🧺 농부의마켓 부스 사기 · 팔기 (shared/marketBooths.json · 서버 booth/MarketBoothService)
//  팔기: 내 가방 중 이 부스가 사는 품목만 · 품목별 개수 · 합계 · [팔기] · [전부 팔기] (가격은 서버가 정함)
//  사기: 꽃 부스 꽃다발 · 개수 · [사기]
//  생선은 한 마리마다 값이 달라서 같은 종류끼리 묶고, 개수만큼 비싼 것부터 팜
const why = (e) => (e?.status === 401 ? i18n.t('shopFarmLoginToUse') : localizedErrorMessage(e, i18n.t, 'shopFarmTryLater'));

function Stepper({ value, max, onChange, label, disabled }) {
  const { t } = useI18n();
  return (
    <div className="booth-step" role="group" aria-label={t('marketBoothCountAria', { name: label })}>
      <button type="button" className="btn" disabled={disabled || value <= 0} onClick={() => onChange(value - 1)} aria-label={t('marketBoothLess')}>−</button>
      <output aria-live="polite">{value}</output>
      <button type="button" className="btn" disabled={disabled || value >= max} onClick={() => onChange(value + 1)} aria-label={t('marketBoothMore')}>+</button>
      <button type="button" className="btn booth-max" disabled={disabled || value >= max} onClick={() => onChange(max)}>{t('marketBoothMax')}</button>
    </div>
  );
}

export default function MarketBooth({ engine, player, booth, merchant }) {
  const { language, t } = useI18n();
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
    const crops = data.crops.map((c) => ({ id: c.itemCode, name: localizeItemName(c.name, c.itemCode, language), icon: FARM_ITEMS[c.itemCode]?.icon || '🧺', have: c.quantity, prices: Array(c.quantity).fill(c.unitPrice), unit: c.unitPrice }));
    const bySpecies = new Map();
    for (const f of data.fish) {
      if (!bySpecies.has(f.speciesCode)) bySpecies.set(f.speciesCode, { id: `fish:${f.speciesCode}`, name: localizeItemName(f.name, f.speciesCode, language), icon: '🐟', fish: [] });
      bySpecies.get(f.speciesCode).fish.push(f);
    }
    const fish = [...bySpecies.values()].map((g) => {
      g.fish.sort((a, b) => b.salePrice - a.salePrice);
      return { ...g, have: g.fish.length, prices: g.fish.map((f) => f.salePrice), unit: null };
    });
    return [...crops, ...fish];
  }, [data, language]);
  const sum = (row, n) => row.prices.slice(0, n).reduce((a, b) => a + b, 0);
  const total = rows.reduce((acc, r) => acc + sum(r, pick[r.id] || 0), 0);
  const allTotal = rows.reduce((acc, r) => acc + sum(r, r.have), 0);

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
      toast(r.fishKept > 0 ? i18n.t('marketBoothSoldKept', { count: r.soldCount, amount: got, kept: r.fishKept })
        : i18n.t('marketBoothSold', { count: r.soldCount, amount: got, reduced: halved(r.paidCoins, r.total) }));
      await load();
    }
  };

  const buy = async (item) => {
    const r = await send(`buy:${item.itemCode}:${buyN}`, (key) => boothApi.buy(booth, { itemCode: item.itemCode, quantity: buyN }, key));
    if (r) { toast(i18n.t('marketBoothBought', { name: localizeItemName(item.name, item.itemCode, i18n.get()), count: buyN, price: r.price.toLocaleString() })); engine.bouquetsChanged?.(r.quantity); setBuyN(1); await load(); }
  };

  if (error) return <p className="shop-empty">{error} <button type="button" className="btn" onClick={load}>{t('marketBoothRetry')}</button></p>;
  if (!data) return <p className="shop-empty">{t('marketBoothOpening')}</p>;
  const boothName = localizeBoothName(data.booth.name, booth, language);
  const tabs = [data.booth.buys && ['sell', 'marketBoothTabSell'], data.booth.sells && ['buy', 'marketBoothTabBuy']].filter(Boolean);
  return (
    <div className="market-booth">
      {thanks && <p className="booth-thanks" role="status"><b>{merchant}</b> “{localizeBoothThanks(thanks, booth, language)}”</p>}
      {tabs.length > 1 && <div className="farm-tabs" role="tablist">
        {tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => { sfx.click(); setTab(id); }}>{t(label)}</button>)}
      </div>}

      {tab === 'sell' && (!rows.length
        ? <p className="shop-empty">{booth === 'dry' ? t('marketBoothNoFish') : t('marketBoothNoCrops', { name: boothName })}</p>
        : <>
          <div className="phone-list">
            {rows.map((r) => (
              <div key={r.id} className="phone-row booth-row">
                <span aria-hidden="true">{r.icon}</span>
                <b>{r.name} <small>×{r.have}</small></b>
                <small>{r.unit ? t('shopNyang', { amount: r.unit }) : t('marketBoothPriceRange', { min: r.prices[r.prices.length - 1], max: r.prices[0] })}</small>
                <Stepper value={pick[r.id] || 0} max={r.have} label={r.name} disabled={busy} onChange={(n) => setPick((p) => ({ ...p, [r.id]: Math.max(0, Math.min(r.have, n)) }))} />
              </div>
            ))}
          </div>
          {data.fishSale && <p className="fish-market-limit">{fishSaleLimitText(data.fishSale)}</p>}
          <div className="booth-total">
            <span>{t('marketBoothTotal')} <b>{t('shopNyang', { amount: total.toLocaleString() })}</b></span>
            <button type="button" className="btn green" disabled={busy || total <= 0} onClick={() => sell(false)}>{busy ? t('marketSelling') : t('marketSell')}</button>
          </div>
          {!confirmAll
            ? <button type="button" className="btn booth-all" disabled={busy} onClick={() => setConfirmAll(true)}>{t('marketBoothSellAll')} · {t('shopNyang', { amount: allTotal.toLocaleString() })}</button>
            : <div className="fish-market-confirm" role="group" aria-label={t('marketBoothConfirmAria')}>
              <span>{t('marketBoothConfirm', { name: boothName, amount: allTotal.toLocaleString() })}</span>
              <div>
                <button type="button" className="btn" disabled={busy} onClick={() => setConfirmAll(false)}>{t('shopCancel')}</button>
                <button type="button" className="btn green" disabled={busy} onClick={() => sell(true)}>{t('marketBoothSellAll')}</button>
              </div>
            </div>}
        </>)}

      {tab === 'buy' && <div className="phone-list">
        {data.goods.map((g) => (
          <div key={g.itemCode} className="phone-row booth-row">
            <span aria-hidden="true">💐</span>
            <b>{localizeItemName(g.name, g.itemCode, language)} <small>{t('marketBoothOwned', { count: g.owned })}</small></b>
            <small>{t('marketBoothGift', { price: g.price.toLocaleString() })}</small>
            <Stepper value={buyN} max={99} label={localizeItemName(g.name, g.itemCode, language)} disabled={busy} onChange={(n) => setBuyN(Math.max(1, Math.min(99, n)))} />
            <button type="button" className="btn green booth-buy" disabled={busy || player.coins < g.price * buyN} onClick={() => buy(g)}>
              {t('marketBoothBuyFor', { amount: (g.price * buyN).toLocaleString() })}
            </button>
          </div>
        ))}
        <p className="phone-hint">{t('marketBoothFlowerHint')}</p>
      </div>}
    </div>
  );
}
