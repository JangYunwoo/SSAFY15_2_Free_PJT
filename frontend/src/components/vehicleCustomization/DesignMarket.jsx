import { useEffect, useRef, useState } from 'react';
import { applyLicense, buyDesign, fitsChassis, keyRing, listDesigns, myLicenses, sellDesign, stopDesign } from '../../vehicle/designMarket.js';
import { localizedErrorMessage, useI18n } from '../../i18n.js';

// 12단계: 디자인 장터 (사용권). 차 소유권 거래와 따로 — 차는 그대로, 디자인만 사고판다.
//  사기 전에 맞는 차종이 보이고, 산 디자인은 판매가 멈춰도 "산 디자인"에 남는다. 계정 · 차가 바뀌면 부모가 key 로 새로 그린다
const TABS = ['buy', 'mine', 'sell'];

export default function DesignMarket({ vehicleAssetId, bodyClass, preset, disabled, onApplied }) {
  const { t, formatNumber } = useI18n();
  const chassisNames = (classes) => (classes ?? []).map((c) => t(`vehicleBody${c}`)).join(' · ') || t('vehicleNoCompatibleChassis');
  const snapshotLabel = (s) => s ? `${t(`vehicleBody${s.bodyClass}`)} ${t(`vehicleGrade${s.gradeCode === 'COMMON' ? 'Common' : s.gradeCode === 'PREMIUM' ? 'Premium' : s.gradeCode === 'RARE' ? 'Rare' : 'Elite'}`)}${s.photo ? ' · 📷' : ''} · v${s.version}` : '';
  const [tab, setTab] = useState('buy');
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState(null);
  const [licenses, setLicenses] = useState(null);
  const [price, setPrice] = useState('100');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const keys = useRef(keyRing()).current;
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  async function load() {
    try {
      const [a, b] = await Promise.all([listDesigns(), myLicenses()]);
      if (!alive.current) return;
      setItems(a); setLicenses(b);
    } catch (e) { if (alive.current) setMsg({ kind: 'warn', text: localizedErrorMessage(e, t, 'vehicleMarketError') }); }
  }
  useEffect(() => { if (open) load(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- 펼칠 때 한 번

  async function act(action, label, run, done) {
    setBusy(label); setMsg(null);
    try {
      const res = await run(keys.key(action));
      keys.settle(action);
      if (!alive.current) return;
      await done?.(res);
      await load();
    } catch (e) {
      keys.settle(action, e);
      if (alive.current) setMsg({ kind: 'warn', text: localizedErrorMessage(e, t, 'vehicleMarketError') });
    } finally { if (alive.current) setBusy(''); }
  }

  const buy = (it) => act(`buy:${it.listingId}`, t('vehicleMarketBuying'), (k) => buyDesign(it.listingId, k),
    (r) => setMsg({ kind: 'success', text: t('vehicleMarketBought', { name: it.name, price: formatNumber(r.paidCoins) }) }));
  const use = (l) => act(`apply:${l.licenseId}:${vehicleAssetId}`, t('vehicleMarketApplying'),
    (k) => applyLicense(l.licenseId, { vehicleAssetId, activate: fitsChassis(l, bodyClass) }, k),
    async (res) => { await onApplied?.(res); setMsg({ kind: 'success', text: t(res.active ? 'vehicleMarketApplied' : 'vehicleMarketReceived', { name: l.name }) }); });
  const sell = () => act(`sell:${preset.customizationId}@${preset.version}:${price}`, t('vehicleMarketListing'),
    (k) => sellDesign({ customizationId: preset.customizationId, price: Number(price) }, k),
    () => setMsg({ kind: 'success', text: t('vehicleMarketListed') }));
  const stop = (it) => act(`stop:${it.listingId}`, t('vehicleMarketStopping'), () => stopDesign(it.listingId),
    () => setMsg({ kind: 'info', text: t('vehicleMarketStopped') }));

  const off = disabled || !!busy;
  const priceOk = /^\d+$/.test(price) && Number(price) >= 1 && Number(price) <= 1000000;
  const mine = (items ?? []).filter((it) => it.mine);
  return (
    <details className="vc-market" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>🛍️ {t('vehicleMarketTitle')} <small>— {t('vehicleMarketSubtitle')}</small></summary>
      <div className="vc-row" role="tablist">
        {TABS.map((id) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`btn${tab === id ? ' green' : ''}`} onClick={() => setTab(id)}>{t(`vehicleMarketTab${id[0].toUpperCase()}${id.slice(1)}`)}</button>
        ))}
      </div>
      {busy && <p className="garage-note" role="status">{busy}</p>}
      {msg && <p className={`garage-note ${msg.kind}`} role={msg.kind === 'warn' ? 'alert' : 'status'}>{msg.text}</p>}
      {tab === 'buy' && (items == null ? <p className="garage-note">{t('loading')}</p> : (
        <ul className="vc-market-list">
          {items.filter((it) => !it.mine).length === 0 && <li className="garage-note">{t('vehicleMarketEmpty')}</li>}
          {items.filter((it) => !it.mine).map((it) => (
            <li key={it.listingId} className="vc-market-item">
              <span className="vc-swatch" style={{ background: it.preview?.bodyColor }} aria-hidden="true" />
              <span className="vc-swatch" style={{ background: it.preview?.secondaryColor }} aria-hidden="true" />
              <b>{it.name}</b> <small>{it.seller} · {snapshotLabel(it.savedOn)}</small>
              <small className={fitsChassis(it, bodyClass) ? 'ok' : 'warn'}>{t('vehicleCompatibleChassis', { names: chassisNames(it.compatibleBodyClasses) })}</small>
              {it.licensed
                ? <span className="garage-note">✔ {t('vehiclePurchasedDesign')}</span>
                : <button type="button" className="btn" disabled={off} onClick={() => buy(it)}>{t('vehicleBuyFor', { price: formatNumber(it.price) })}</button>}
            </li>
          ))}
        </ul>
      ))}
      {tab === 'mine' && (licenses == null ? <p className="garage-note">{t('loading')}</p> : (
        <ul className="vc-market-list">
          {licenses.length === 0 && <li className="garage-note">{t('vehicleNoPurchasedDesigns')}</li>}
          {licenses.map((l) => (
            <li key={l.licenseId} className="vc-market-item">
              <span className="vc-swatch" style={{ background: l.data?.bodyColor }} aria-hidden="true" />
              <b>{l.name}</b> <small>{l.seller}{l.onSale ? '' : t('vehicleSaleEnded')}</small>
              <small className={fitsChassis(l, bodyClass) ? 'ok' : 'warn'}>{t('vehicleCompatibleChassis', { names: chassisNames(l.compatibleBodyClasses) })}</small>
              <button type="button" className="btn" disabled={off || !vehicleAssetId} onClick={() => use(l)}>{t(fitsChassis(l, bodyClass) ? 'vehicleApplyToCar' : 'vehicleReceiveCustomization')}</button>
            </li>
          ))}
        </ul>
      ))}
      {tab === 'sell' && (
        <div>
          {preset
            ? <div className="vc-row">
                <span>{t('vehicleSellCurrent', { name: preset.name })}</span>
                <input className="vc-price" inputMode="numeric" value={price} aria-label={t('vehicleSalePrice')} onChange={(e) => setPrice(e.target.value.trim())} />
                <span>{t('currencyNyang')}</span>
                <button type="button" className="btn" disabled={off || !priceOk} onClick={sell}>{t('vehicleSell')}</button>
              </div>
            : <p className="garage-note">{t('vehicleOpenSavedToSell')}</p>}
          <small className="garage-note">{t('vehicleMarketSellHelp')}</small>
          <ul className="vc-market-list">
            {mine.map((it) => (
              <li key={it.listingId} className="vc-market-item">
                <b>{it.name}</b> <small>{t('vehiclePriceNyang', { price: formatNumber(it.price) })} · {snapshotLabel(it.savedOn)}</small>
                <button type="button" className="btn" disabled={off} onClick={() => stop(it)}>{t('vehicleStopSelling')}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </details>
  );
}
