import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { vehicleMarket, vehicleMarketMessage, validPrice } from '../api/vehicleMarketApi.js';
import VehiclePreview from './VehiclePreview.jsx';
import DrawnVehiclePreview from './DrawnVehiclePreview.jsx';
import { loadSavedModel } from '../vehicle/drawing3d/savedModel.js';
import { disposeModel } from '../vehicle/drawing3d/generate.js';

// 생성 AI 차량 소유권 거래 (6/12, Beta v2). 자동차 매장의 '주민 작품'·'내 작품' 탭 아래에 붙는다.
// 사용권(외형) 거래와 달리 차 한 대가 통째로 넘어가고, 팔린 차는 다시 살 수 없다.
const coins = (n) => Number(n || 0).toLocaleString();

function Thumb({ url, drawn }) {
  const [failed, setFailed] = useState(false);
  return <span className="market-cover" aria-hidden="true">{url && !failed ? <img src={url} alt="" onError={() => setFailed(true)} /> : <span className="market-cover-icon">🚗</span>}<span className="market-cover-tag">{drawn ? '그린 차량' : 'AI 차량'}</span></span>;
}

function DrawnListingPreview({ saved }) {
  const [model, setModel] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true, loaded;
    loadSavedModel(saved).then(({ model }) => {
      if (alive) { loaded = model; setModel(model); }
      else disposeModel(model);
    }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; if (loaded) disposeModel(loaded); };
  }, [saved]);
  if (failed) return <p>3D 미리보기를 사용할 수 없어요.</p>;
  return model ? <DrawnVehiclePreview model={model} height={240} /> : <p role="status">3D 차량을 불러오는 중…</p>;
}

export default function VehicleMarket({ client, tab, player, onWallet }) {
  const api = useMemo(() => vehicleMarket(client), [client]);
  const [rows, setRows] = useState([]), [mine, setMine] = useState([]), [detail, setDetail] = useState(null);
  const [prices, setPrices] = useState({}), [confirm, setConfirm] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const run = useRef(0), selection = useRef(0), lock = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; run.current++; }; }, []);

  const load = useCallback(async () => {
    const current = ++run.current; setLoading(true);
    try {
      const value = tab === 'mine' ? (await api.mine()).items : await api.listings();
      if (!mounted.current || current !== run.current) return;
      if (tab === 'mine') setMine(value.filter((vehicle) => vehicle.sellable)); else setRows(value);
    } catch (e) { if (mounted.current && current === run.current) setError(vehicleMarketMessage(e)); }
    finally { if (mounted.current && current === run.current) setLoading(false); }
  }, [api, tab]);
  useEffect(() => { selection.current++; setDetail(null); setConfirm(false); setError(''); setNotice(''); load(); }, [load]);

  async function act(work) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try { const done = await work(); if (mounted.current) { setNotice(done); await load(); } }
    catch (e) { if (mounted.current) setError(vehicleMarketMessage(e)); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function choose(row) {
    const current = ++selection.current;
    setDetail(null); setError(''); setConfirm(false);
    try { const value = await api.detail(row.id); if (mounted.current && current === selection.current) setDetail(value); }
    catch (e) { if (mounted.current && current === selection.current) setError(vehicleMarketMessage(e)); }
  }
  const purchase = () => act(async () => {
    try {
      const result = await api.buy(detail.data.id, detail.etag);
      onWallet?.(result.coinBalance); setConfirm(false); setDetail(null);
      return `구매 완료! ${coins(result.paidCoins)}냥 결제 · 판매자 ${coins(result.sellerEarnings)}냥 · 수수료 ${coins(result.platformFee)}냥. 차고에서 골라 타 보세요.`;
    } catch (e) {
      setConfirm(false);
      // 가격 변경·판매 완료는 최신 상태를 다시 보여 주고 자동으로 결제하지 않는다.
      if ([404, 409, 412].includes(e.status)) setDetail(await api.detail(detail.data.id).catch(() => null));
      throw e;
    }
  });

  const selected = detail?.data;
  const blocked = busy || loading;
  return <section className="vehicle-market" aria-label="차량 소유권 거래">
    <h3>{tab === 'mine' ? '내 차 판매하기' : '주민이 만든 차 사기'}</h3>
    <p className="shop-desc">{tab === 'mine' ? '직접 만들어 저장한 차를 팔 수 있어요. 팔리면 차가 구매자에게 넘어가요.' : '다른 주민이 만든 차를 통째로 사요. 산 차는 내 차고에서 골라 탈 수 있어요.'}</p>
    {error && <p className="market-error" role="alert">{error}</p>}
    {notice && <p className="market-notice" role="status">{notice}</p>}
    {loading && <p role="status">차량을 불러오는 중…</p>}

    {tab === 'market' && <>
      <div className="market-cards">{rows.map((l) => <button key={l.id} type="button" disabled={blocked} aria-pressed={selected?.id === l.id} className={`market-work${selected?.id === l.id ? ' selected' : ''}`} onClick={() => choose(l)}>
        <Thumb url={l.thumbnailUrl} drawn={l.drawn} /><span className="market-work-text"><b>{l.name || `${l.creatorNickname || l.sellerNickname}님이 만든 차`}</b><small>{l.sellerNickname}님이 판매</small><strong>{coins(l.price)}<span> 냥</span></strong></span></button>)}</div>
      {!rows.length && !loading && <p className="shop-empty">판매 중인 차가 없어요.</p>}
      {selected && <div className="market-detail">
        <b>{selected.creatorNickname}님이 만든 차 · {selected.vehicleTemplate?.code || '자동차'}</b>
        {selected.drawnPreview ? <div className="vehicle-market-preview">
          <p>드래그해서 차량을 돌려 보세요.</p>
          <DrawnListingPreview key={selected.id} saved={selected.drawnPreview} />
        </div> : selected.previewUrl ? <div className="vehicle-market-preview">
          <p>드래그하거나 방향 버튼을 눌러 차량을 돌려 보세요.</p>
          <VehiclePreview key={selected.id} url={selected.previewUrl} height={240} views />
        </div> : selected.status === 'ACTIVE' && <p>3D 미리보기를 사용할 수 없어요.</p>}
        <span>{selected.status === 'ACTIVE' ? `${coins(selected.price)}냥` : selected.status === 'SOLD' ? '판매 완료' : '판매 중단'}</span>
        {selected.sellerPlayerId === player.id ? <span>내가 올린 차예요</span>
          : selected.status !== 'ACTIVE' ? null
          : !confirm ? <button type="button" className="btn green" disabled={blocked || !detail.etag || player.coins < selected.price} onClick={() => setConfirm(true)}>{player.coins < selected.price ? '냥이 모자라요' : `${coins(selected.price)}냥에 사기`}</button>
          : <><span>{coins(selected.price)}냥을 내고 이 차의 주인이 돼요. 잔액 {coins(player.coins)}냥</span><button type="button" className="btn green" disabled={blocked} onClick={purchase}>{busy ? '구매 처리 중…' : '결제하기'}</button><button type="button" className="btn" disabled={busy} onClick={() => setConfirm(false)}>취소</button></>}
      </div>}
    </>}

    {tab === 'mine' && (mine.length ? mine.map((v) => {
      const price = prices[v.vehicleAssetId] ?? v.listing?.price ?? 100;
      return <article key={v.vehicleAssetId} className="market-detail">
        <Thumb url={v.thumbnailUrl} drawn={v.drawn} />
        {v.name && <b>{v.name}</b>}
        <span>{v.listing ? `판매 중 · ${coins(v.listing.price)}냥` : '판매할 수 있어요'}</span>
        <label>판매 가격 (냥) <input type="number" min="1" max="1000000000" step="1" value={price} onChange={(e) => setPrices((p) => ({ ...p, [v.vehicleAssetId]: e.target.value }))} /></label>
          <button type="button" className="btn green" disabled={blocked || !validPrice(price)} onClick={() => act(async () => {
            if (v.listing) { const latest = await api.detail(v.listing.id); await api.change(v.listing.id, Number(price), latest.etag); return '판매 가격을 바꿨어요.'; }
            await api.list(v.vehicleAssetId, Number(price)); return '판매를 시작했어요. 팔리면 냥이 바로 들어와요.';
          })}>{v.listing ? '가격 변경' : '판매 시작'}</button>
        {v.listing && <button type="button" className="btn" disabled={blocked} onClick={() => act(async () => { const latest = await api.detail(v.listing.id); await api.cancel(v.listing.id, latest.etag); return '판매를 취소했어요.'; })}>판매 취소</button>}
      </article>;
    }) : !loading && <p className="shop-empty">판매할 수 있는 차가 없어요. 내 차 만들기에서 직접 만들어 저장해 주세요.</p>)}
  </section>;
}
