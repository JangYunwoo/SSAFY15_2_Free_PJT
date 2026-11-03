import '../styles/casino-controls.css';
import { useEffect, useRef, useState } from 'react';
import { casinoChipApi } from '../api/casinoChipApi.js';
import { newKey } from '../api/v1.js';
import { sfx } from '../game/sfx.js';
import { ui } from '../game/ui.js';
import { casinoExchangeQuantity, clampCasinoExchangeInput } from './casinoExchangeQuantity.js';
import { CASINO_RTP_NOTICE } from './casinoSafety.js';

const RATE = 100;
const CHIP_IMAGE = `${import.meta.env.BASE_URL || '/'}assets/casino-chip-red-45deg.png`;

export default function CasinoExchange({ engine, player }) {
  const [state, setState] = useState({ loading: true, coinBalance: 0, chipBalance: 0, error: '' });
  const [quantities, setQuantities] = useState({ BUY: '1', SELL: '1' });
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const pending = useRef(new Map());

  useEffect(() => {
    let alive = true;
    casinoChipApi.balance().then((data) => {
      if (alive) setState({ loading: false, ...data, error: '' });
    }).catch((error) => {
      if (alive) setState((old) => ({ ...old, loading: false, error: error.message || '환전 정보를 불러오지 못했어요.' }));
    });
    return () => { alive = false; };
  }, []);

  const maximums = { BUY: Math.floor(state.coinBalance / RATE), SELL: state.chipBalance };
  useEffect(() => {
    if (state.loading) return;
    setQuantities((old) => ({
      BUY: clampCasinoExchangeInput(old.BUY, Math.floor(state.coinBalance / RATE)),
      SELL: clampCasinoExchangeInput(old.SELL, state.chipBalance),
    }));
  }, [state.loading, state.coinBalance, state.chipBalance]);

  async function exchange(direction) {
    if (busy || state.loading) return;
    const { count, error: quantityError } = casinoExchangeQuantity(clampCasinoExchangeInput(quantities[direction], maximums[direction]));
    if (quantityError) {
      setNotice({ direction, error: true, text: quantityError });
      return;
    }
    const cost = count * RATE;
    if (direction === 'BUY' ? state.coinBalance < cost : state.chipBalance < count) {
      setNotice({ direction, error: true, text: direction === 'BUY' ? '냥이 부족해요.' : '칩이 부족해요.' });
      sfx.miss();
      return;
    }
    setBusy(direction); setNotice(null);
    const request = `${direction}:${count}`;
    const key = pending.current.get(request) || newKey();
    pending.current.set(request, key);
    try {
      const result = await casinoChipApi.exchange(direction, count, key);
      pending.current.delete(request);
      setState((old) => ({ ...old, coinBalance: result.coinBalance, chipBalance: result.chipBalance, error: '' }));
      ui.set({ casinoChips: result.chipBalance });
      engine.marketWallet(result.coinBalance, player.id);
      setNotice({ direction, text: direction === 'BUY'
        ? `${count.toLocaleString()}칩을 받았어요.` : `${cost.toLocaleString()}냥을 받았어요.` });
      sfx.coin();
    } catch (error) {
      if (error.status) pending.current.delete(request);
      const shortage = error.code === 'INSUFFICIENT_COIN' || error.code === 'INSUFFICIENT_ITEM';
      setNotice({ direction, error: true, text: shortage
        ? (direction === 'BUY' ? '냥이 부족해요.' : '칩이 부족해요.')
        : error.message || '환전에 실패했어요. 다시 시도해 주세요.' });
      sfx.miss();
    } finally { setBusy(null); }
  }

  const products = [
    { direction: 'BUY', name: '카지노 칩', unit: '1칩', owned: state.coinBalance, ownedUnit: '냥', image: true },
    { direction: 'SELL', name: '냥', unit: '100냥', owned: state.chipBalance, ownedUnit: '칩', image: false },
  ];

  return <section className="casino-exchange casino-enamel-ui" aria-label="카지노 칩 환전">
    {state.loading ? <p className="bag-empty">환전 정보를 불러오는 중…</p>
      : state.error ? <p role="alert" className="make-error">{state.error}</p>
        : <>
        <div className="casino-exchange-safety" role="note">
          <p>{CASINO_RTP_NOTICE}</p>
        </div>
        <div className="casino-exchange-list">
          {products.map((product) => {
            const { previewCount } = casinoExchangeQuantity(quantities[product.direction]);
            const total = previewCount == null ? null : product.direction === 'BUY' ? previewCount * RATE : previewCount;
            return <div className="casino-exchange-row" key={product.direction}>
              <div className="casino-exchange-product">
                <span className="casino-exchange-item-icon" aria-hidden="true">
                  {product.image ? <img src={CHIP_IMAGE} alt="" /> : <span className="coin" />}
                </span>
                <div><b>{product.name}</b><small>{product.unit}</small></div>
              </div>
              <div className="casino-exchange-price">
                <small>교환 비용</small>
                <b>{total == null ? '—' : total.toLocaleString()}{product.ownedUnit}</b>
                <small>보유 {product.owned.toLocaleString()}{product.ownedUnit}</small>
              </div>
              <div className="casino-exchange-count">
                <label>수량
                  <input type="number" min="1" max={maximums[product.direction]} step="1" inputMode="numeric"
                    aria-label={`${product.name} 교환 수량`} value={quantities[product.direction]} disabled={!!busy}
                    onChange={(event) => {
                      setQuantities((old) => ({ ...old, [product.direction]: clampCasinoExchangeInput(event.target.value, maximums[product.direction]) }));
                      setNotice(null);
                    }} />
                </label>
                <button type="button" className="casino-exchange-max" aria-label={`${product.name} 최대 수량`}
                  disabled={!!busy || maximums[product.direction] < 1}
                  onClick={() => {
                    setQuantities((old) => ({ ...old, [product.direction]: String(maximums[product.direction]) }));
                    setNotice(null);
                  }}>최대</button>
              </div>
              <button type="button" className="btn casino-exchange-button" disabled={!!busy || maximums[product.direction] < 1}
                onClick={() => exchange(product.direction)}>{busy === product.direction ? '교환 중…' : '교환'}</button>
              {notice?.direction === product.direction && <p className={`casino-exchange-message${notice.error ? ' error' : ''}`} role="status">{notice.text}</p>}
            </div>;
          })}
        </div></>}
  </section>;
}
