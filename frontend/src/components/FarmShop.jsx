import { useCallback, useEffect, useState } from 'react';
import { useUi, toast } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { farmApi } from '../api/farmApi.js';
import { CROPS, FARM_RULES } from '../data/catalog.js';
import { SELLABLE, farmSummary, growSeconds, josa, clockSkew } from '../game/farmView.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';
import { localizeItemName } from '../i18n/content.js';

// 🌾 농장섬 농장 상점 창 (ui.shop.kind)
//  'farmshop': 주인에게 말 건 뒤 — 내 텃밭(분양받기 · 넓히기) · 씨앗 사기 · 작물 팔기. 분양은 부동산 창과 같은 engine.claimFarmLot
//  'farmseed': 농장 빌딩 빈 칸 앞 E(고른 씨앗이 없을 때) · R — 심을 씨앗 고르기 (ui.shop.pick = { farmId, slot }). 고른 씨앗은 다음 빈 칸 E 로 바로 심음
//  바뀐 결과는 engine.farmChanged(빌딩 밭 모형) · engine.coinsChanged(HUD 잔액)로 알림

const why = (e) => (e?.status === 401 ? i18n.t('shopFarmLoginToUse') : localizedErrorMessage(e, i18n.t, 'shopFarmTryLater'));
const TABS = [['lots', 'shopFarmTabLots'], ['seeds', 'shopFarmTabSeeds'], ['sell', 'shopFarmTabSell']];
const cropName = (crop, language) => localizeItemName(crop.name, crop.code, language);
// 남은 시간 · 걸리는 시간 (farmView.leftText · durationText 와 같은 모양 · 고른 언어로)
const leftText = (ms) => {
  if (!(ms > 0)) return i18n.t('shopFarmSoon');
  const s = Math.ceil(ms / 1000);
  if (s >= 3600) return i18n.t('shopFarmHoursMinutes', { hours: Math.floor(s / 3600), minutes: Math.floor((s % 3600) / 60) });
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const durationText = (sec) => {
  if (sec < 60) return i18n.t('shopFarmSeconds', { seconds: sec });
  const m = Math.round(sec / 60);
  if (m < 60) return i18n.t('shopFarmMinutes', { minutes: m });
  return m % 60 ? i18n.t('shopFarmHoursMinutes', { hours: Math.floor(m / 60), minutes: m % 60 }) : i18n.t('shopFarmHours', { hours: Math.floor(m / 60) });
};

export default function FarmShop({ engine, player, kind, pick, onClose }) {
  const { t } = useI18n();
  const account = useUi((s) => s.account);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('lots');

  const load = useCallback(async () => {
    try { const r = await farmApi.mine(); setData({ ...r, skew: clockSkew(r.serverTime) }); setError(null); engine.farmChanged?.(r); }
    catch (e) { setError(why(e)); }
  }, [engine]);
  useEffect(() => { if (account) load(); }, [account, load]);

  const run = async (fn, done) => {
    if (busy) return;
    setBusy(true);
    try { const r = await fn(); if (r?.farm || r?.inventory) engine.farmChanged?.(r); done(r); }
    catch (e) { sfx.miss(); toast(why(e)); if (e?.status === 404 || e?.status === 409) load(); }
    finally { setBusy(false); }
  };
  // 씨앗 사기 · 작물 팔기 응답은 그 아이템 수량만 → 빌딩 밭(E 심기)에도 알림
  const setItem = (code, quantity) => {
    setData((d) => ({ ...d, inventory: { ...d.inventory, [code]: quantity } }));
    engine.farmChanged?.({ inventory: { ...data?.inventory, [code]: quantity } });
  };
  const coins = (balance) => engine.coinsChanged?.(balance);

  const title = kind === 'farmseed' ? t('shopFarmPlantTitle') : t('shopFarmTitle');
  let body;
  if (!account) body = <p className="shop-empty">{t('shopFarmLogin')}</p>;
  else if (!data) body = <p className="shop-empty">{error || t('shopFarmOpening')}</p>;
  else if (kind === 'farmseed') body = <SeedPick data={data} pick={pick} busy={busy} run={run} engine={engine} onClose={onClose} />;
  else {
    const ctx = { data, setData, busy, run, setItem, coins, engine, player };
    body = (
      <div className="farm-app">
        <div className="farm-tabs" role="tablist">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => { sfx.click(); setTab(id); }}>{t(label)}</button>
          ))}
        </div>
        {tab === 'lots' && <Lots {...ctx} />}
        {tab === 'seeds' && <Seeds {...ctx} />}
        {tab === 'sell' && <Sell {...ctx} />}
      </div>
    );
  }
  return (
    <div id="shopPanel" className="panel shop-farmshop" role="dialog" aria-label={title}
      onKeyDownCapture={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <div className="shop-head">
        <h2>{title}</h2>
        <span className="pill shop-coins"><span className="coin" /><b>{player.coins.toLocaleString()}</b> {t('currency')}</span>
        <button type="button" className="btn shop-x" onClick={onClose}>{t('close')}</button>
      </div>
      {body}
    </div>
  );
}

// 내 텃밭: 분양받기(동글서울 부동산과 같은 engine.claimFarmLot) · 넓히기 (심기 · 물 · 거두기는 농장 빌딩 칸 앞에서)
function Lots({ data, setData, busy, run, coins, engine, player }) {
  const { t } = useI18n();
  const [confirm, setConfirm] = useState(null); // 넓히기 확인 중인 farmId
  const claim = () => run(() => engine.claimFarmLot(), (r) => { if (r?.ok) setFarm(r.farm); }); // 성공 · 실패 알림은 engine 이 띄움
  const now = Date.now() + data.skew;
  const setFarm = (farm) => setData((d) => ({ ...d, farms: d.farms.some((f) => f.farmId === farm.farmId) ? d.farms.map((f) => (f.farmId === farm.farmId ? farm : f)) : [...d.farms, farm] }));
  const expand = (farm) => run(() => farmApi.expand(farm.farmId), (r) => {
    sfx.coin(); setFarm(r.farm); coins(r.coinBalance); setConfirm(null); toast(i18n.t('shopFarmExpanded', { count: r.farm.plotCount }));
  });
  return (
    <div className="phone-list">
      {!data.farms.length && <p className="phone-hint">{t('shopFarmClaimHint', { plots: FARM_RULES.basePlots })}</p>}
      {data.farms.map((farm) => {
        const sum = farmSummary(farm);
        return (
          <div key={farm.farmId} className="farm-lot">
            <div className="phone-row farm-lot-head">
              <span aria-hidden="true">🌱</span><b>{farm.name}</b>
              <em>{t('shopFarmPlots', { count: farm.plotCount })}</em>
              <small>💧 {sum.water} · 🧺 {sum.ripe} · ⏱ {sum.next == null ? '-' : leftText(sum.next - now)}</small>
            </div>
            {farm.expandPrice != null && (confirm === farm.farmId ? (
              <div className="farm-confirm">
                <b>{t('shopFarmExpandConfirm', { price: farm.expandPrice.toLocaleString() })}</b>
                <small>{t('shopFarmExpandNote')}</small>
                <div className="farm-actions">
                  <button type="button" className="btn" disabled={busy} onClick={() => expand(farm)}>{t('shopFarmExpand')}</button>
                  <button type="button" className="btn" onClick={() => setConfirm(null)}>{t('shopCancel')}</button>
                </div>
              </div>
            ) : (
              <button type="button" className="phone-row" onClick={() => { sfx.click(); setConfirm(farm.farmId); }}>
                <span aria-hidden="true">➕</span><b>{t('shopFarmExpandTwo')}</b><em>{t('shopNyang', { amount: farm.expandPrice.toLocaleString() })}</em>
                <small>{t('shopFarmExpandRange', { from: farm.plotCount, to: farm.plotCount + 2, max: farm.maxPlots })}</small>
              </button>
            ))}
          </div>
        );
      })}
      {data.farms.length
        ? <p className="farm-note">{t('shopFarmOnePerPerson', { max: FARM_RULES.maxPlots })}</p>
        : <button type="button" className="phone-row" disabled={busy || player.coins < FARM_RULES.lotPrice} onClick={() => { sfx.click(); claim(); }}>
          <span aria-hidden="true">🏠</span><b>{t('shopFarmClaim')}</b><em>{t('shopNyang', { amount: FARM_RULES.lotPrice.toLocaleString() })}{player.coins < FARM_RULES.lotPrice ? ` · ${t('shopNotEnough')}` : ''}</em>
          <small>{t('shopFarmClaimNote', { plots: FARM_RULES.basePlots })}</small>
        </button>}
    </div>
  );
}

export function Seeds({ data, busy, run, setItem, coins }) {
  const { language, t } = useI18n();
  const [qty, setQty] = useState(1);
  const buy = (c) => run(() => farmApi.buySeeds(c.code, qty), (r) => {
    sfx.coin(); setItem(r.itemCode, r.quantity); coins(r.coinBalance); toast(i18n.t('shopFarmSeedsBought', { name: cropName(c, i18n.get()), count: qty }));
  });
  return (
    <div className="phone-list">
      <div className="farm-qty" role="radiogroup" aria-label={t('shopFarmQtyAria')}>
        {[1, 5, 10].map((n) => <button key={n} type="button" role="radio" aria-checked={qty === n} className={qty === n ? 'on' : ''} onClick={() => setQty(n)}>{t('shopFarmCount', { count: n })}</button>)}
      </div>
      {CROPS.map((c) => (
        <button key={c.code} type="button" className="phone-row" disabled={busy} onClick={() => buy(c)}>
          <span aria-hidden="true">{c.icon}</span>
          <b>{t('shopFarmSeedName', { name: cropName(c, language) })}</b>
          <em>{t('shopNyang', { amount: (c.seedPrice * qty).toLocaleString() })}</em>
          <small>
            {durationText(growSeconds(c, data.timeScale))} · {t('shopFarmSellsFor', { price: c.sellPrice })}{c.rare ? ` · ${c.rare.icon || ''}${localizeItemName(c.rare.name, c.rare.item, language)} ${c.rare.chanceBp / 100}%` : ''} · {t('shopFarmSeedsOwned', { count: data.inventory?.[c.seedItem] || 0 })}
          </small>
        </button>
      ))}
      <p className="phone-hint">{t('shopFarmNoFertilizer')}</p>
    </div>
  );
}

function Sell({ data, busy, run, setItem, coins }) {
  const { language, t } = useI18n();
  const items = SELLABLE.map((it) => ({ ...it, have: data.inventory?.[it.code] || 0 })).filter((it) => it.have > 0);
  if (!items.length) return <p className="shop-empty">{t('shopFarmNothingToSell')}</p>;
  const sell = (it, n) => run(() => farmApi.sell(it.code, n), (r) => {
    sfx.coin(); setItem(r.itemCode, r.quantity); coins(r.coinBalance);
    toast(i18n.t('shopFarmSold', { icon: it.icon, name: cropName(it, i18n.get()), count: n, amount: (r.paidCoins ?? r.amount).toLocaleString(), reduced: r.paidCoins != null && r.paidCoins < r.amount ? i18n.t('shopReducedIncome') : '' }));
  });
  return (
    <div className="phone-list">
      {items.map((it) => (
        <div key={it.code} className="phone-row farm-sell">
          <span aria-hidden="true">{it.icon}</span>
          <b>{cropName(it, language)} <small>×{it.have}</small></b>
          <em>{t('shopNyang', { amount: it.price })}</em>
          <div className="farm-actions">
            <button type="button" className="btn" disabled={busy} onClick={() => sell(it, 1)}>{t('shopFarmCount', { count: 1 })}</button>
            {it.have > 1 && <button type="button" className="btn" disabled={busy} onClick={() => sell(it, Math.min(it.have, 99))}>
              {t('shopFarmSellAll', { amount: (it.price * Math.min(it.have, 99)).toLocaleString() })}
            </button>}
          </div>
        </div>
      ))}
    </div>
  );
}

// 칸 앞 E: 가진 씨앗 중에서 하나 골라 심기
function SeedPick({ data, pick, busy, run, engine, onClose }) {
  const { language, t } = useI18n();
  const farm = data.farms.find((f) => f.farmId === pick?.farmId);
  if (!farm) return <p className="shop-empty">{t('shopFarmPlotMissing')}</p>;
  const plant = (c) => run(() => farmApi.plant(farm.farmId, pick.slot, c.code), () => {
    engine.chooseFarmSeed?.(c.code);
    const lang = i18n.get();
    sfx.click(); toast(i18n.t('shopFarmPlanted', { icon: c.icon, crop: lang === 'ko' ? josa(c.name, i18n.t('shopFarmJosaFinal'), i18n.t('shopFarmJosaPlain')) : cropName(c, lang) })); onClose();
  });
  return (
    <div className="phone-list">
      <b className="farm-pick-title">{t('shopFarmPickTitle', { name: farm.name, slot: pick.slot + 1 })}</b>
      {CROPS.map((c) => {
        const have = data.inventory?.[c.seedItem] || 0;
        return (
          <button key={c.code} type="button" className="phone-row" disabled={busy || !have} onClick={() => plant(c)}>
            <span aria-hidden="true">{c.icon}</span><b>{cropName(c, language)}</b><em>{t('shopFarmSeedCount', { count: have })}</em>
            <small>{t('shopFarmGrowInfo', { time: durationText(growSeconds(c, data.timeScale)), water: c.stageSeconds.length })}</small>
          </button>
        );
      })}
      <p className="phone-hint">{t('shopFarmPickHint')}</p>
    </div>
  );
}
