import { useEffect, useRef, useState } from 'react';
import { fishingApi } from '../api/fishingApi.js';
import { newKey } from '../api/v1.js';
import { sfx } from '../game/sfx.js';

export default function FishMarket({ engine, player, onTutorial }) {
  const [state, setState] = useState({ loading: true, items: [], error: '' });
  const [selling, setSelling] = useState(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [notice, setNotice] = useState('');
  const keys = useRef(new Map());
  const allKey = useRef(null);

  useEffect(() => {
    let alive = true;
    fishingApi.inventory().then(({ items }) => {
      if (alive) setState({ loading: false, items: items || [], error: '' });
    }).catch((e) => {
      if (alive) setState({ loading: false, items: [], error: e.message || '생선을 불러오지 못했어요' });
    });
    return () => { alive = false; };
  }, []);

  const sell = async (fish) => {
    if (selling) return;
    setSelling(fish.id); setNotice('');
    const key = keys.current.get(fish.id) || newKey();
    keys.current.set(fish.id, key);
    try {
      const result = await fishingApi.sell(fish.id, key);
      engine.marketWallet(result.coinBalance, player.id);
      setState((before) => ({ ...before, items: before.items.filter((item) => item.id !== fish.id) }));
      keys.current.delete(fish.id);
      allKey.current = null;
      setConfirmAll(false);
      setNotice(`${fish.name} ${fish.lengthCm}cm 판매 · +${result.salePrice}벨`);
      sfx.coin();
    } catch (e) {
      setNotice(e.message || '판매하지 못했어요. 다시 시도해 주세요.');
      sfx.miss();
    } finally { setSelling(null); }
  };

  const sellAll = async () => {
    if (selling || !state.items.length) return;
    setSelling('all'); setNotice('');
    const key = allKey.current || newKey();
    allKey.current = key;
    try {
      const result = await fishingApi.sellAll(key);
      engine.marketWallet(result.coinBalance, player.id);
      setState((before) => ({ ...before, items: [] }));
      keys.current.clear();
      allKey.current = null;
      setConfirmAll(false);
      setNotice(`${result.soldCount}마리 모두 판매 · +${result.totalPrice.toLocaleString()}벨`);
      sfx.coin();
    } catch (e) {
      setNotice(e.message || '모두 팔지 못했어요. 다시 시도해 주세요.');
      sfx.miss();
    } finally { setSelling(null); }
  };

  const total = state.items.reduce((sum, fish) => sum + fish.salePrice, 0);
  return <section className="fish-market" aria-label="내가 잡은 생선 판매">
    <button type="button" className="btn fish-market-tutorial" onClick={onTutorial}>튜토리얼</button>
    {state.loading ? <p className="bag-empty">오늘의 조과를 불러오는 중…</p>
      : state.error ? <p role="alert" className="make-error">{state.error}</p>
        : !state.items.length ? <p className="bag-empty">보관한 생선이 없어요. 바닷가에서 낚시해 보세요!</p>
          : <>
            <div className="fish-market-summary">
              <p className="fish-market-total">보유 {state.items.length}마리 · 예상 판매가 합계 <b>{total.toLocaleString()}벨</b></p>
              {!confirmAll && <button type="button" className="btn fish-market-all" disabled={!!selling} onClick={() => setConfirmAll(true)}>모두 팔기</button>}
            </div>
            {confirmAll && <div className="fish-market-confirm" role="group" aria-label="모두 팔기 확인">
              <span>전부 판매할까요?</span>
              <div>
                <button type="button" className="btn" disabled={!!selling} onClick={() => setConfirmAll(false)}>취소</button>
                <button type="button" className="btn green" disabled={!!selling} onClick={sellAll}>{selling === 'all' ? '판매 중…' : '판매 확정'}</button>
              </div>
            </div>}
            <ul className="fish-market-list">{state.items.map((fish) => <li key={fish.id}>
              <span className="fish-market-mark" style={{ '--fish-color': fish.color }} aria-hidden="true">🐟</span>
              <span className="fish-market-detail"><b>{fish.name}</b><small>{fish.lengthCm}cm</small></span>
              <strong>{fish.salePrice.toLocaleString()}벨</strong>
              <button type="button" className="btn green" disabled={!!selling} onClick={() => sell(fish)}>
                {selling === fish.id ? '판매 중…' : '판매'}
              </button>
            </li>)}</ul>
          </>}
    {notice && <p role="status" className="fish-market-notice">{notice}</p>}
  </section>;
}
