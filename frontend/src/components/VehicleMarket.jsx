import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { statsLine, tiersOf, vehicleMarket, vehicleMarketMessage, validPrice } from '../api/vehicleMarketApi.js';
import VehiclePreview from './VehiclePreview.jsx';
import DrawnVehiclePreview from './DrawnVehiclePreview.jsx';
import { loadSavedModel } from '../vehicle/drawing3d/savedModel.js';
import { disposeModel } from '../vehicle/drawing3d/generate.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';

// 생성 AI 차량 복제 판매 (6/12, Beta v2). 자동차 매장의 '주민 작품'·'내 작품' 탭 아래에 붙는다.
// 원본은 판매자에게 남고 각 구매자는 별도 차량을 받는다. 같은 판매 글은 구매자별 한 번만 산다.
const coins = (n) => Number(n || 0).toLocaleString();
// 서버 거절 문구 (api/vehicleMarketApi.js 는 한국어 표) — 영어는 공통 오류 문구로
const marketError = (e) => e?.code === 'VEHICLE_ALREADY_PURCHASED' ? i18n.t('marketVehicleAlreadyPurchased')
  : (i18n.get() === 'ko' ? vehicleMarketMessage(e) : localizedErrorMessage(e, i18n.t, 'marketErrorGeneric'));

function Thumb({ url, drawn }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  return <span className="market-cover" aria-hidden="true">{url && !failed ? <img src={url} alt="" onError={() => setFailed(true)} /> : <span className="market-cover-icon">🚗</span>}<span className="market-cover-tag">{drawn ? t('marketVehicleDrawn') : t('marketVehicleAi')}</span></span>;
}

function DrawnListingPreview({ saved }) {
  const { t } = useI18n();
  const [model, setModel] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true, loaded;
    loadSavedModel(saved, { symmetric: true }).then(({ model }) => {
      if (alive) { loaded = model; setModel(model); }
      else disposeModel(model);
    }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; if (loaded) disposeModel(loaded); };
  }, [saved]);
  if (failed) return <p>{t('marketVehicleNoPreview')}</p>;
  return model ? <DrawnVehiclePreview model={model} height={240} /> : <p role="status">{t('marketVehicleLoading3d')}</p>;
}

export default function VehicleMarket({ client, tab, player, onWallet }) {
  const { t } = useI18n();
  const api = useMemo(() => vehicleMarket(client), [client]);
  const [rows, setRows] = useState([]), [mine, setMine] = useState([]), [detail, setDetail] = useState(null);
  const [tier, setTier] = useState(''); // 티어 거르기 ('' = 전체) — 매물에 실제로 있는 티어만 칩으로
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
    } catch (e) { if (mounted.current && current === run.current) setError(marketError(e)); }
    finally { if (mounted.current && current === run.current) setLoading(false); }
  }, [api, tab]);
  useEffect(() => { selection.current++; setDetail(null); setConfirm(false); setError(''); setNotice(''); load(); }, [load]);

  async function act(work) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try { const done = await work(); if (mounted.current) { setNotice(done); await load(); } }
    catch (e) { if (mounted.current) setError(marketError(e)); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function choose(row) {
    const current = ++selection.current;
    setDetail(null); setError(''); setConfirm(false);
    try { const value = await api.detail(row.id); if (mounted.current && current === selection.current) setDetail(value); }
    catch (e) { if (mounted.current && current === selection.current) setError(marketError(e)); }
  }
  const purchase = () => act(async () => {
    try {
      const result = await api.buy(detail.data.id, detail.etag);
      onWallet?.(result.coinBalance); setConfirm(false); setDetail(null);
      return i18n.t('marketVehiclePurchased', { paid: coins(result.paidCoins), seller: coins(result.sellerEarnings), fee: coins(result.platformFee) });
    } catch (e) {
      setConfirm(false);
      // 가격 변경·판매 완료는 최신 상태를 다시 보여 주고 자동으로 결제하지 않는다.
      if ([404, 409, 412].includes(e.status)) setDetail(await api.detail(detail.data.id).catch(() => null));
      throw e;
    }
  });

  const selected = detail?.data;
  const blocked = busy || loading;
  return <section className="vehicle-market" aria-label={t('marketVehicleAria')}>
    <h3>{tab === 'mine' ? t('marketVehicleSellTitle') : t('marketVehicleBuyTitle')}</h3>
    <p className="shop-desc">{tab === 'mine' ? t('marketVehicleSellDesc') : t('marketVehicleBuyDesc')}</p>
    {error && <p className="market-error" role="alert">{error}</p>}
    {notice && <p className="market-notice" role="status">{notice}</p>}
    {loading && <p role="status">{t('marketVehicleLoading')}</p>}

    {tab === 'market' && <>
      {tiersOf(rows).length > 0 && <div className="shop-tabs market-tiers" role="group" aria-label={t('marketTierFilterAria')}>
        {[['', t('marketTierAll')], ...tiersOf(rows).map((x) => [x.code, x.label])].map(([code, label]) => <button key={code || 'all'} type="button" className={`chip${tier === code ? ' on' : ''}`} aria-pressed={tier === code} onClick={() => setTier(code)}>{label}</button>)}
      </div>}
      <div className="market-cards">{rows.filter((l) => !tier || l.tier?.code === tier).map((l) => <button key={l.id} type="button" disabled={blocked} aria-pressed={selected?.id === l.id} className={`market-work${selected?.id === l.id ? ' selected' : ''}`} onClick={() => choose(l)}>
        <Thumb url={l.thumbnailUrl} drawn={l.drawn} /><span className="market-work-text"><b>{l.name || t('marketVehicleMadeBy', { name: l.creatorNickname || l.sellerNickname })}</b><small>{t('marketVehicleSoldBy', { name: l.sellerNickname })}</small>{l.tier && <small className="market-tier" style={{ borderColor: l.tier.color }}>{l.tier.label}</small>}{l.stats && <small className="market-stats">{statsLine(l.stats, t)}</small>}<strong>{coins(l.price)}<span> {t('currency')}</span></strong></span></button>)}</div>
      {!rows.length && !loading && <p className="shop-empty">{t('marketVehicleNone')}</p>}
      {selected && <div className="market-detail">
        <b>{t('marketVehicleMadeBy', { name: selected.creatorNickname })} · {selected.vehicleTemplate?.code || t('marketKindCar')}</b>
        {selected.drawnPreview ? <div className="vehicle-market-preview">
          <p>{t('marketVehicleDragHint')}</p>
          <DrawnListingPreview key={selected.id} saved={selected.drawnPreview} />
        </div> : selected.previewUrl ? <div className="vehicle-market-preview">
          <p>{t('marketVehicleDragButtonsHint')}</p>
          <VehiclePreview key={selected.id} url={selected.previewUrl} height={240} views />
        </div> : selected.status === 'ACTIVE' && <p>{t('marketVehicleNoPreview')}</p>}
        {selected.tier && <span className="market-tier" style={{ borderColor: selected.tier.color }}>{selected.tier.label}</span>}
        {selected.stats && <span className="market-stats">{statsLine(selected.stats, t)}</span>}
        <span>{selected.status === 'ACTIVE' ? t('shopNyang', { amount: coins(selected.price) }) : selected.status === 'SOLD' ? t('marketVehicleSold') : t('marketStopSale')}</span>
        {selected.sellerPlayerId === player.id ? <span>{t('marketVehicleMine')}</span>
          : selected.purchased ? <span>{t('marketVehicleAlreadyPurchased')}</span>
          : selected.status !== 'ACTIVE' ? null
          : !confirm ? <button type="button" className="btn green" disabled={blocked || !detail.etag || player.coins < selected.price} onClick={() => setConfirm(true)}>{player.coins < selected.price ? t('shopShort') : t('marketBoothBuyFor', { amount: coins(selected.price) })}</button>
          : <><span>{t('marketVehicleConfirm', { price: coins(selected.price), balance: coins(player.coins) })}</span><button type="button" className="btn green" disabled={blocked} onClick={purchase}>{busy ? t('marketPurchasing') : t('marketVehiclePay')}</button><button type="button" className="btn" disabled={busy} onClick={() => setConfirm(false)}>{t('shopCancel')}</button></>}
      </div>}
    </>}

    {tab === 'mine' && (mine.length ? mine.map((v) => {
      const price = prices[v.vehicleAssetId] ?? v.listing?.price ?? 100;
      return <article key={v.vehicleAssetId} className="market-detail">
        <Thumb url={v.thumbnailUrl} drawn={v.drawn} />
        {v.name && <b>{v.name}</b>}
        <span>{v.listing ? t('marketVehicleListed', { price: coins(v.listing.price) }) : t('marketVehicleSellable')}</span>
        <label>{t('marketPriceAria')} <input type="number" min="1" max="1000000000" step="1" value={price} onChange={(e) => setPrices((p) => ({ ...p, [v.vehicleAssetId]: e.target.value }))} /></label>
          <button type="button" className="btn green" disabled={blocked || !validPrice(price)} onClick={() => act(async () => {
            if (v.listing) { const latest = await api.detail(v.listing.id); await api.change(v.listing.id, Number(price), latest.etag); return i18n.t('marketVehiclePriceChanged'); }
            await api.list(v.vehicleAssetId, Number(price)); return i18n.t('marketVehicleListedDone');
          })}>{v.listing ? t('marketChangePrice') : t('marketStartSale')}</button>
        {v.listing && <button type="button" className="btn" disabled={blocked} onClick={() => act(async () => { const latest = await api.detail(v.listing.id); await api.cancel(v.listing.id, latest.etag); return i18n.t('marketVehicleCancelled'); })}>{t('marketVehicleCancel')}</button>}
      </article>;
    }) : !loading && <p className="shop-empty">{t('marketVehicleNoneMine')}</p>)}
  </section>;
}
