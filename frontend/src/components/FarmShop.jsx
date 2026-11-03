import { useCallback, useEffect, useState } from 'react';
import { useUi, toast } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { farmApi } from '../api/farmApi.js';
import { CROPS, FARM_RULES, FERTILIZER } from '../data/catalog.js';
import { SELLABLE, farmSummary, leftText, growSeconds, durationText, josa, clockSkew } from '../game/farmView.js';

// 🌾 농장섬 농장 상점 창 (ui.shop.kind)
//  'farmshop': 주인에게 말 건 뒤 — 내 텃밭(분양받기 · 넓히기) · 씨앗 · 비료 사기 · 작물 팔기. 분양은 부동산 창과 같은 engine.claimFarmLot
//  'farmseed': 농장 빌딩 빈 칸 앞 E(고른 씨앗이 없을 때) · R — 심을 씨앗 고르기 (ui.shop.pick = { farmId, slot }). 고른 씨앗은 다음 빈 칸 E 로 바로 심음
//  바뀐 결과는 engine.farmChanged(빌딩 밭 모형) · engine.coinsChanged(HUD 잔액)로 알림

const why = (e) => (e?.status === 401 ? '로그인하면 쓸 수 있어요' : e?.message || '잠시 뒤에 다시 해 주세요');
const TABS = [['lots', '텃밭'], ['seeds', '씨앗 · 비료'], ['sell', '작물 팔기']];

export default function FarmShop({ engine, player, kind, pick, onClose }) {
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
  // 씨앗 · 비료 사기 · 작물 팔기 응답은 그 아이템 수량만 → 빌딩 밭(E 심기)에도 알림
  const setItem = (code, quantity) => {
    setData((d) => ({ ...d, inventory: { ...d.inventory, [code]: quantity } }));
    engine.farmChanged?.({ inventory: { ...data?.inventory, [code]: quantity } });
  };
  const coins = (balance) => engine.coinsChanged?.(balance);

  const title = kind === 'farmseed' ? '🌱 씨앗 심기' : '🌾 농장 상점';
  let body;
  if (!account) body = <p className="shop-empty">로그인한 주민만 텃밭을 가꿀 수 있어요. 시작 화면에서 로그인해 주세요.</p>;
  else if (!data) body = <p className="shop-empty">{error || '상점을 여는 중이에요…'}</p>;
  else if (kind === 'farmseed') body = <SeedPick data={data} pick={pick} busy={busy} run={run} engine={engine} onClose={onClose} />;
  else {
    const ctx = { data, setData, busy, run, setItem, coins, engine, player };
    body = (
      <div className="farm-app">
        <div className="farm-tabs" role="tablist">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => { sfx.click(); setTab(id); }}>{label}</button>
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
        <span className="pill shop-coins"><span className="coin" /><b>{player.coins.toLocaleString()}</b> 냥</span>
        <button type="button" className="btn shop-x" onClick={onClose}>닫기</button>
      </div>
      {body}
    </div>
  );
}

// 내 텃밭: 분양받기(동글서울 부동산과 같은 engine.claimFarmLot) · 넓히기 (심기 · 물 · 거두기는 농장 빌딩 칸 앞에서)
function Lots({ data, setData, busy, run, coins, engine, player }) {
  const [confirm, setConfirm] = useState(null); // 넓히기 확인 중인 farmId
  const claim = () => run(() => engine.claimFarmLot(), (r) => { if (r?.ok) setFarm(r.farm); }); // 성공 · 실패 알림은 engine 이 띄움
  const now = Date.now() + data.skew;
  const setFarm = (farm) => setData((d) => ({ ...d, farms: d.farms.some((f) => f.farmId === farm.farmId) ? d.farms.map((f) => (f.farmId === farm.farmId ? farm : f)) : [...d.farms, farm] }));
  const expand = (farm) => run(() => farmApi.expand(farm.farmId), (r) => {
    sfx.coin(); setFarm(r.farm); coins(r.coinBalance); setConfirm(null); toast(`텃밭이 ${r.farm.plotCount}칸이 됐어요`);
  });
  return (
    <div className="phone-list">
      {!data.farms.length && <p className="phone-hint">🏢 텃밭을 여기서 바로 분양받을 수 있어요. 받으면 옆 농장 빌딩에 밭 {FARM_RULES.basePlots}칸이 생겨요.</p>}
      {data.farms.map((farm) => {
        const sum = farmSummary(farm);
        return (
          <div key={farm.farmId} className="farm-lot">
            <div className="phone-row farm-lot-head">
              <span aria-hidden="true">🌱</span><b>{farm.name}</b>
              <em>{farm.plotCount}칸</em>
              <small>💧 {sum.water} · 🧺 {sum.ripe} · ⏱ {sum.next == null ? '-' : leftText(sum.next - now)}</small>
            </div>
            {farm.expandPrice != null && (confirm === farm.farmId ? (
              <div className="farm-confirm">
                <b>{farm.expandPrice.toLocaleString()}냥으로 2칸 넓힐까요?</b>
                <small>넓힌 비용은 텃밭을 팔 때 돌려받지 못해요.</small>
                <div className="farm-actions">
                  <button type="button" className="btn" disabled={busy} onClick={() => expand(farm)}>넓히기</button>
                  <button type="button" className="btn" onClick={() => setConfirm(null)}>취소</button>
                </div>
              </div>
            ) : (
              <button type="button" className="phone-row" onClick={() => { sfx.click(); setConfirm(farm.farmId); }}>
                <span aria-hidden="true">➕</span><b>2칸 넓히기</b><em>{farm.expandPrice.toLocaleString()}냥</em>
                <small>{farm.plotCount}칸 → {farm.plotCount + 2}칸 (최대 {farm.maxPlots}칸)</small>
              </button>
            ))}
          </div>
        );
      })}
      {data.farms.length
        ? <p className="farm-note">🌱 텃밭은 한 사람당 하나예요. 위에서 칸을 넓혀 {FARM_RULES.maxPlots}칸까지 키워 보세요.</p>
        : <button type="button" className="phone-row" disabled={busy || player.coins < FARM_RULES.lotPrice} onClick={() => { sfx.click(); claim(); }}>
          <span aria-hidden="true">🏠</span><b>텃밭 분양받기</b><em>{FARM_RULES.lotPrice.toLocaleString()}냥{player.coins < FARM_RULES.lotPrice ? ' · 냥 부족' : ''}</em>
          <small>농장 빌딩 밭 {FARM_RULES.basePlots}칸 · 한 사람당 하나 · 동글서울 성북구 부동산에서도 받을 수 있어요</small>
        </button>}
    </div>
  );
}

function Seeds({ data, busy, run, setItem, coins }) {
  const [qty, setQty] = useState(1);
  const buy = (c) => run(() => farmApi.buySeeds(c.code, qty), (r) => {
    sfx.coin(); setItem(r.itemCode, r.quantity); coins(r.coinBalance); toast(`${c.name} 씨앗 ${qty}개를 샀어요`);
  });
  const buyFertilizer = () => run(() => farmApi.buyFertilizer(qty), (r) => {
    sfx.coin(); setItem(r.itemCode, r.quantity); coins(r.coinBalance); toast(`${FERTILIZER.icon} ${FERTILIZER.name} ${qty}개를 샀어요`);
  });
  return (
    <div className="phone-list">
      <div className="farm-qty" role="radiogroup" aria-label="살 개수">
        {[1, 5, 10].map((n) => <button key={n} type="button" role="radio" aria-checked={qty === n} className={qty === n ? 'on' : ''} onClick={() => setQty(n)}>{n}개</button>)}
      </div>
      {CROPS.map((c) => (
        <button key={c.code} type="button" className="phone-row" disabled={busy} onClick={() => buy(c)}>
          <span aria-hidden="true">{c.icon}</span>
          <b>{c.name} 씨앗</b>
          <em>{(c.seedPrice * qty).toLocaleString()}냥</em>
          <small>
            {durationText(growSeconds(c, data.timeScale))} · 팔면 {c.sellPrice}냥{c.rare ? ` · ${c.rare.icon || ''}${c.rare.name} ${c.rare.chanceBp / 100}%` : ''} · 가진 씨앗 {data.inventory?.[c.seedItem] || 0}개
          </small>
        </button>
      ))}
      <button type="button" className="phone-row" disabled={busy} onClick={buyFertilizer}>
        <span aria-hidden="true">{FERTILIZER.icon}</span>
        <b>{FERTILIZER.name}</b>
        <em>{(FERTILIZER.price * qty).toLocaleString()}냥</em>
        <small>비료를 사용하면 바로 작물을 수확할 수 있어요 · 심은 칸 앞에서 E · 가진 {FERTILIZER.name} {data.inventory?.[FERTILIZER.item] || 0}개</small>
      </button>
    </div>
  );
}

function Sell({ data, busy, run, setItem, coins }) {
  const items = SELLABLE.map((it) => ({ ...it, have: data.inventory?.[it.code] || 0 })).filter((it) => it.have > 0);
  if (!items.length) return <p className="shop-empty">팔 작물이 없어요. 농장 빌딩 텃밭에서 거둔 작물을 여기서 팔 수 있어요.</p>;
  const sell = (it, n) => run(() => farmApi.sell(it.code, n), (r) => {
    sfx.coin(); setItem(r.itemCode, r.quantity); coins(r.coinBalance); toast(`${it.icon} ${it.name} ${n}개를 ${(r.paidCoins ?? r.amount).toLocaleString()}냥에 팔았어요${r.paidCoins != null && r.paidCoins < r.amount ? ' (오늘 수입이 많아 기준을 넘은 부분은 줄여서 받았어요)' : ''}`);
  });
  return (
    <div className="phone-list">
      {items.map((it) => (
        <div key={it.code} className="phone-row farm-sell">
          <span aria-hidden="true">{it.icon}</span>
          <b>{it.name} <small>×{it.have}</small></b>
          <em>{it.price}냥</em>
          <div className="farm-actions">
            <button type="button" className="btn" disabled={busy} onClick={() => sell(it, 1)}>1개</button>
            {it.have > 1 && <button type="button" className="btn" disabled={busy} onClick={() => sell(it, Math.min(it.have, 99))}>
              모두 {(it.price * Math.min(it.have, 99)).toLocaleString()}냥
            </button>}
          </div>
        </div>
      ))}
    </div>
  );
}

// 칸 앞 E: 가진 씨앗 중에서 하나 골라 심기
function SeedPick({ data, pick, busy, run, engine, onClose }) {
  const farm = data.farms.find((f) => f.farmId === pick?.farmId);
  if (!farm) return <p className="shop-empty">이 텃밭을 찾지 못했어요. 다시 칸 앞에서 E를 눌러 주세요.</p>;
  const plant = (c) => run(() => farmApi.plant(farm.farmId, pick.slot, c.code), () => {
    engine.chooseFarmSeed?.(c.code);
    sfx.click(); toast(`${c.icon} ${josa(c.name, '을', '를')} 심었어요 · 다음 빈 칸도 E 로 바로 심어요 (R 로 바꾸기)`); onClose();
  });
  return (
    <div className="phone-list">
      <b className="farm-pick-title">{farm.name} {pick.slot + 1}번 칸에 무엇을 심을까요?</b>
      {CROPS.map((c) => {
        const have = data.inventory?.[c.seedItem] || 0;
        return (
          <button key={c.code} type="button" className="phone-row" disabled={busy || !have} onClick={() => plant(c)}>
            <span aria-hidden="true">{c.icon}</span><b>{c.name}</b><em>씨앗 {have}개</em>
            <small>다 자라는 데 {durationText(growSeconds(c, data.timeScale))} · 물 {c.stageSeconds.length}번</small>
          </button>
        );
      })}
      <p className="phone-hint">고른 씨앗은 다음 빈 칸부터 E 한 번으로 심어요. 바꾸려면 빈 칸 앞에서 R. 씨앗은 광장 옆 농장 상점에서 살 수 있어요.</p>
    </div>
  );
}
