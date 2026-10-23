import { useEffect, useRef, useState } from 'react';
import { applyLicense, buyDesign, chassisNames, fitsChassis, keyRing, listDesigns, marketErrorText, myLicenses, sellDesign, stopDesign } from '../../vehicle/designMarket.js';
import { snapshotLabel } from '../../vehicle/presets.js';

// 12단계: 디자인 장터 (사용권). 차 소유권 거래와 따로 — 차는 그대로, 디자인만 사고판다.
//  사기 전에 맞는 차종이 보이고, 산 디자인은 판매가 멈춰도 "산 디자인"에 남는다. 계정 · 차가 바뀌면 부모가 key 로 새로 그린다
const TABS = [['buy', '사기'], ['mine', '산 디자인'], ['sell', '팔기']];

export default function DesignMarket({ vehicleAssetId, bodyClass, preset, disabled, onApplied }) {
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
    } catch (e) { if (alive.current) setMsg({ kind: 'warn', text: marketErrorText(e) }); }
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
      if (alive.current) setMsg({ kind: 'warn', text: marketErrorText(e) });
    } finally { if (alive.current) setBusy(''); }
  }

  const buy = (it) => act(`buy:${it.listingId}`, '사는 중…', (k) => buyDesign(it.listingId, k),
    (r) => setMsg({ kind: 'success', text: `"${it.name}" 디자인을 샀어요 (${r.paidCoins}벨). "산 디자인"에서 내 차에 입혀 보세요.` }));
  const use = (l) => act(`apply:${l.licenseId}:${vehicleAssetId}`, '내 차에 입히는 중…',
    (k) => applyLicense(l.licenseId, { vehicleAssetId, activate: fitsChassis(l, bodyClass) }, k),
    async (res) => { await onApplied?.(res); setMsg({ kind: 'success', text: res.active ? `"${l.name}" 을 입혔어요.` : `"${l.name}" 을 꾸미기로 받았어요. 이 차종에는 스티커가 맞지 않아 장착은 하지 않았어요.` }); });
  const sell = () => act(`sell:${preset.customizationId}@${preset.version}:${price}`, '올리는 중…',
    (k) => sellDesign({ customizationId: preset.customizationId, price: Number(price) }, k),
    () => setMsg({ kind: 'success', text: '판매를 시작했어요. 팔아도 내 디자인은 그대로예요.' }));
  const stop = (it) => act(`stop:${it.listingId}`, '멈추는 중…', () => stopDesign(it.listingId),
    () => setMsg({ kind: 'info', text: '판매를 멈췄어요. 이미 산 사람은 계속 쓸 수 있어요.' }));

  const off = disabled || !!busy;
  const priceOk = /^\d+$/.test(price) && Number(price) >= 1 && Number(price) <= 1000000;
  const mine = (items ?? []).filter((it) => it.mine);
  return (
    <details className="vc-market" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>🛍️ 디자인 장터 <small>— 차는 그대로, 디자인만 사고팔아요</small></summary>
      <div className="vc-row" role="tablist">
        {TABS.map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`btn${tab === id ? ' green' : ''}`} onClick={() => setTab(id)}>{name}</button>
        ))}
      </div>
      {busy && <p className="garage-note" role="status">{busy}</p>}
      {msg && <p className={`garage-note ${msg.kind}`} role={msg.kind === 'warn' ? 'alert' : 'status'}>{msg.text}</p>}
      {tab === 'buy' && (items == null ? <p className="garage-note">불러오는 중…</p> : (
        <ul className="vc-market-list">
          {items.filter((it) => !it.mine).length === 0 && <li className="garage-note">지금 파는 디자인이 없어요.</li>}
          {items.filter((it) => !it.mine).map((it) => (
            <li key={it.listingId} className="vc-market-item">
              <span className="vc-swatch" style={{ background: it.preview?.bodyColor }} aria-hidden="true" />
              <span className="vc-swatch" style={{ background: it.preview?.secondaryColor }} aria-hidden="true" />
              <b>{it.name}</b> <small>{it.seller} · {snapshotLabel(it.savedOn)}</small>
              <small className={fitsChassis(it, bodyClass) ? 'ok' : 'warn'}>맞는 차종: {chassisNames(it.compatibleBodyClasses)}</small>
              {it.licensed
                ? <span className="garage-note">✔ 산 디자인</span>
                : <button type="button" className="btn" disabled={off} onClick={() => buy(it)}>{it.price}벨에 사기</button>}
            </li>
          ))}
        </ul>
      ))}
      {tab === 'mine' && (licenses == null ? <p className="garage-note">불러오는 중…</p> : (
        <ul className="vc-market-list">
          {licenses.length === 0 && <li className="garage-note">아직 산 디자인이 없어요.</li>}
          {licenses.map((l) => (
            <li key={l.licenseId} className="vc-market-item">
              <span className="vc-swatch" style={{ background: l.data?.bodyColor }} aria-hidden="true" />
              <b>{l.name}</b> <small>{l.seller}{l.onSale ? '' : ' · 판매 끝남 (계속 쓸 수 있어요)'}</small>
              <small className={fitsChassis(l, bodyClass) ? 'ok' : 'warn'}>맞는 차종: {chassisNames(l.compatibleBodyClasses)}</small>
              <button type="button" className="btn" disabled={off || !vehicleAssetId} onClick={() => use(l)}>{fitsChassis(l, bodyClass) ? '내 차에 입히기' : '꾸미기로 받기'}</button>
            </li>
          ))}
        </ul>
      ))}
      {tab === 'sell' && (
        <div>
          {preset
            ? <div className="vc-row">
                <span>"{preset.name}" 지금 버전을</span>
                <input className="vc-price" inputMode="numeric" value={price} aria-label="판매 가격(벨)" onChange={(e) => setPrice(e.target.value.trim())} />
                <span>벨에</span>
                <button type="button" className="btn" disabled={off || !priceOk} onClick={sell}>팔기</button>
              </div>
            : <p className="garage-note">저장한 꾸미기를 열면 팔 수 있어요.</p>}
          <small className="garage-note">산 디자인 · 직접 올린 스티커가 있는 디자인은 팔 수 없어요. 판 뒤에 고쳐도 산 사람 디자인은 그대로예요.</small>
          <ul className="vc-market-list">
            {mine.map((it) => (
              <li key={it.listingId} className="vc-market-item">
                <b>{it.name}</b> <small>{it.price}벨 · {snapshotLabel(it.savedOn)}</small>
                <button type="button" className="btn" disabled={off} onClick={() => stop(it)}>판매 멈추기</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </details>
  );
}
