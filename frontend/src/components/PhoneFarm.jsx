import { useCallback, useEffect, useRef, useState } from 'react';
import { useUi, toast } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { farmApi } from '../api/farmApi.js';
import { CROPS, CROP } from '../data/catalog.js';
import { SELLABLE, plotState, clockSkew, farmSummary, earliestReady, leftText, growSeconds, durationText, josa } from '../game/farmView.js';

// 🌱 폰 농장 앱 (회원만, 서버 /api/v1/me/farms · /me/farm-shop)
//  내 텃밭: 칸 상태 · 남은 시간 · 넓히기. 심기 · 물주기 · 거두기는 농장섬에 있을 때만 (밭 앞 UX 는 농장섬 3D 밭이 맡음)
//  씨앗 가게 · 작물 팔기는 어디서나. 벨이 바뀌면 engine.coinsChanged 로 HUD 잔액을 맞춤

const why = (e) => (e?.status === 401 ? '로그인하면 쓸 수 있어요' : e?.message || '잠시 뒤에 다시 해 주세요');
const TABS = [['field', '내 텃밭'], ['seeds', '씨앗 가게'], ['sell', '작물 팔기']];

export function FarmApp({ engine }) {
  const account = useUi((s) => s.account);
  if (!account) return <FarmEmpty title="회원 전용 텃밭이에요" note="로그인하고 농장섬을 사면 씨앗을 심고 키울 수 있어요." />;
  return <Farm engine={engine} />;
}

function FarmEmpty({ title, note, children }) {
  return (
    <div className="mail-empty farm-empty">
      <span className="phone-icon tone-green" aria-hidden="true">🌱</span>
      <b>{title}</b>
      <small>{note}</small>
      {children}
    </div>
  );
}

function Farm({ engine }) {
  const onIsland = useUi((s) => s.hud?.area === '농장섬');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('field');
  const [pick, setPick] = useState(0);
  const ask = useUi((s) => s.phone?.plant); // 농장섬 밭 칸 앞 E: { farmId, slot }
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    try { const r = await farmApi.mine(); setData({ ...r, skew: clockSkew(r.serverTime) }); setError(null); engine.farmChanged?.(r); }
    catch (e) { setError(why(e)); }
  }, [engine]);
  useEffect(() => { load(); }, [load]);
  // 남은 시간 표시는 1초마다, 서버 다시 부르기는 가장 이른 다음 단계 때 한 번만
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const next = data && earliestReady(data.farms);
    if (next == null) return undefined;
    const t = setTimeout(load, Math.min(Math.max(300, next - (Date.now() + data.skew) + 300), 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [data, load]);

  const run = async (fn, done) => {
    if (busy) return;
    setBusy(true);
    try { const r = await fn(); if (r?.farm || r?.inventory) engine.farmChanged?.(r); done(r); }
    catch (e) { sfx.miss(); toast(why(e)); if (e?.status === 404 || e?.status === 409) load(); }
    finally { setBusy(false); }
  };
  const setFarm = (farm) => setData((d) => ({ ...d, farms: d.farms.map((f) => (f.farmId === farm.farmId ? farm : f)) }));
  const setItem = (code, quantity) => setData((d) => ({ ...d, inventory: { ...d.inventory, [code]: quantity } }));
  const setInventory = (inventory) => inventory && setData((d) => ({ ...d, inventory }));
  const coins = (balance) => engine.coinsChanged?.(balance);

  if (error && !data) return <p className="phone-empty">{error}</p>;
  if (!data) return <p className="phone-empty">불러오는 중…</p>;
  const now = Date.now() + data.skew;
  const ctx = { data, now, busy, run, setFarm, setItem, setInventory, coins, onIsland, engine };
  return (
    <div className="farm-app">
      <div className="farm-tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => { sfx.click(); setTab(id); }}>{label}</button>
        ))}
      </div>
      {tab === 'field' && <Field {...ctx} pick={pick} setPick={setPick} ask={ask} goSeeds={() => setTab('seeds')} />}
      {tab === 'seeds' && <Seeds {...ctx} />}
      {tab === 'sell' && <Sell {...ctx} />}
    </div>
  );
}

function Field({ data, now, busy, run, setFarm, setInventory, coins, onIsland, engine, pick, setPick, ask, goSeeds }) {
  const [planting, setPlanting] = useState(null);
  const asked = useRef(null); // 밭에서 온 심기 요청은 한 번만 연다 (심은 뒤 다시 열리지 않게)
  useEffect(() => {
    if (!ask || asked.current === ask) return;
    const i = data.farms.findIndex((f) => f.farmId === ask.farmId);
    if (i < 0) return;
    asked.current = ask; setPick(i); setPlanting(ask.slot);
  }, [ask, data.farms, setPick]);
  const [confirm, setConfirm] = useState(false);
  if (!data.farms.length) {
    return (
      <FarmEmpty title="아직 내 텃밭이 없어요" note="부동산에서 기존 농장섬 전체를 살 수 있어요. 섬을 소유하면 농사 칸 4칸부터 이용해요.">
        <button type="button" className="btn" onClick={() => engine.fromPhone(() => engine.openRealty())}>부동산 열기</button>
      </FarmEmpty>
    );
  }
  const farm = data.farms[Math.min(pick, data.farms.length - 1)];
  const sum = farmSummary(farm);
  const away = () => { sfx.miss(); toast('농장섬에 가면 할 수 있어요 · 강동 선착장에서 수상택시'); };
  const tap = (plot) => {
    if (!onIsland) return away();
    const st = plotState(plot);
    if (st.kind === 'empty') { sfx.click(); setPlanting(plot.slot); return; }
    if (plot.harvestable) {
      run(() => farmApi.harvest(farm.farmId, plot.slot), (r) => {
        setFarm(r.farm); setInventory(r.inventory);
        const crop = CROP[plot.cropCode];
        if (r.rare) { sfx.gold(); toast(`${crop?.icon || ''} ${josa(crop?.name || '작물', '과', '와')} ${crop?.rare?.icon || ''} ${josa(crop?.rare?.name || '희귀 작물', '을', '를')} 거뒀어요!`); }
        else { sfx.coin(); toast(`${crop?.icon || ''} ${josa(crop?.name || '작물', '을', '를')} 거뒀어요!`); }
      });
      return;
    }
    if (plot.needsWater) { run(() => farmApi.water(farm.farmId, plot.slot), (r) => { sfx.click(); setFarm(r.farm); }); return; }
    if (plot.readyAt) toast(`다음 단계까지 ${leftText(Date.parse(plot.readyAt) - now)}`);
  };
  const plant = (crop) => run(() => farmApi.plant(farm.farmId, planting, crop.code), (r) => {
    sfx.click(); setFarm(r.farm); setInventory(r.inventory); setPlanting(null);
  });
  const expand = () => run(() => farmApi.expand(farm.farmId), (r) => {
    sfx.coin(); setFarm(r.farm); coins(r.coinBalance); setConfirm(false); toast(`텃밭이 ${r.farm.plotCount}칸이 됐어요`);
  });

  return (
    <div className="phone-list">
      {data.farms.length > 1 && (
        <select className="rank-select" aria-label="텃밭 고르기" value={pick} onChange={(e) => setPick(Number(e.target.value))}>
          {data.farms.map((f, i) => <option key={f.farmId} value={i}>{f.name}</option>)}
        </select>
      )}
      <div className="farm-summary">
        <span>💧 물 <b>{sum.water}</b></span>
        <span>🧺 수확 <b>{sum.ripe}</b></span>
        <span>⏱ {sum.next == null ? '-' : leftText(sum.next - now)}</span>
      </div>
      {!onIsland && <p className="phone-hint">📍 심기 · 물주기 · 거두기는 농장섬에서 할 수 있어요 (강동 선착장 수상택시)</p>}

      {planting != null ? (
        <div className="farm-plant">
          <b>{planting + 1}번 칸에 무엇을 심을까요?</b>
          {CROPS.map((c) => {
            const have = data.inventory?.[c.seedItem] || 0;
            return (
              <button key={c.code} type="button" className="phone-row" disabled={busy || !have} onClick={() => plant(c)}>
                <span aria-hidden="true">{c.icon}</span><b>{c.name}</b><em>씨앗 {have}개</em>
                <small>다 자라는 데 {durationText(growSeconds(c, data.timeScale))} · 물 {c.stageSeconds.length}번</small>
              </button>
            );
          })}
          <div className="farm-actions">
            <button type="button" className="btn" onClick={goSeeds}>씨앗 사러 가기</button>
            <button type="button" className="btn" onClick={() => setPlanting(null)}>취소</button>
          </div>
        </div>
      ) : (
        <div className="farm-grid" role="grid" aria-label={`${farm.name} 칸`}>
          {farm.plots.map((p) => {
            const st = plotState(p);
            const sub = st.kind === 'empty' ? '심기' : p.harvestable ? '거두기' : p.needsWater ? '💧 물 주기' : p.readyAt ? leftText(Date.parse(p.readyAt) - now) : '';
            return (
              <button key={p.slot} type="button" role="gridcell" className={`farm-plot ${st.kind}${st.water ? ' thirsty' : ''}`} disabled={busy} onClick={() => tap(p)}
                aria-label={`${p.slot + 1}번 칸 ${st.label} ${sub}`}>
                <span aria-hidden="true">{st.icon}</span>
                <small>{sub}</small>
              </button>
            );
          })}
        </div>
      )}

      {farm.expandPrice != null && planting == null && (confirm ? (
        <div className="farm-confirm">
          <b>{farm.expandPrice.toLocaleString()}벨로 2칸 넓힐까요?</b>
          <small>넓힌 비용은 텃밭을 팔 때 돌려받지 못해요.</small>
          <div className="farm-actions">
            <button type="button" className="btn" disabled={busy} onClick={expand}>넓히기</button>
            <button type="button" className="btn" onClick={() => setConfirm(false)}>취소</button>
          </div>
        </div>
      ) : (
        <button type="button" className="phone-row" onClick={() => { sfx.click(); setConfirm(true); }}>
          <span aria-hidden="true">➕</span><b>2칸 넓히기</b><em>{farm.expandPrice.toLocaleString()}벨</em>
          <small>{farm.plotCount}칸 → {farm.plotCount + 2}칸 (최대 {farm.maxPlots}칸)</small>
        </button>
      ))}
    </div>
  );
}

function Seeds({ data, busy, run, setItem, coins }) {
  const [qty, setQty] = useState(1);
  const buy = (c) => run(() => farmApi.buySeeds(c.code, qty), (r) => {
    sfx.coin(); setItem(r.itemCode, r.quantity); coins(r.coinBalance); toast(`${c.name} 씨앗 ${qty}개를 샀어요`);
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
          <em>{(c.seedPrice * qty).toLocaleString()}벨</em>
          <small>
            {durationText(growSeconds(c, data.timeScale))} · 팔면 {c.sellPrice}벨{c.rare ? ` · ${c.rare.icon || ''}${c.rare.name} ${c.rare.chanceBp / 100}%` : ''} · 가진 씨앗 {data.inventory?.[c.seedItem] || 0}개
          </small>
        </button>
      ))}
    </div>
  );
}

function Sell({ data, busy, run, setItem, coins }) {
  const items = SELLABLE.map((it) => ({ ...it, have: data.inventory?.[it.code] || 0 })).filter((it) => it.have > 0);
  if (!items.length) return <FarmEmpty title="팔 작물이 없어요" note="농장섬 텃밭에서 거둔 작물을 여기서 팔 수 있어요." />;
  const sell = (it, n) => run(() => farmApi.sell(it.code, n), (r) => {
    sfx.coin(); setItem(r.itemCode, r.quantity); coins(r.coinBalance); toast(`${it.icon} ${it.name} ${n}개를 ${r.amount.toLocaleString()}벨에 팔았어요`);
  });
  return (
    <div className="phone-list">
      {items.map((it) => (
        <div key={it.code} className="phone-row farm-sell">
          <span aria-hidden="true">{it.icon}</span>
          <b>{it.name} <small>×{it.have}</small></b>
          <em>{it.price}벨</em>
          <div className="farm-actions">
            <button type="button" className="btn" disabled={busy} onClick={() => sell(it, 1)}>1개</button>
            {it.have > 1 && <button type="button" className="btn" disabled={busy} onClick={() => sell(it, Math.min(it.have, 99))}>
              모두 {(it.price * Math.min(it.have, 99)).toLocaleString()}벨
            </button>}
          </div>
        </div>
      ))}
    </div>
  );
}

