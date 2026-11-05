import { useEffect, useRef, useState } from 'react';
import { fishingApi, fishSaleLimitText } from '../api/fishingApi.js';
import { newKey } from '../api/v1.js';
import { sfx } from '../game/sfx.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';
import { localizeItemName } from '../i18n/content.js';

/** 13번 10장 #4: 하루 활동 수입 소프트캡으로 깎였을 때 안내 */
const halved = (paid, face) => (paid != null && paid < face ? i18n.t('shopReducedIncome') : '');
const fishName = (fish, language) => localizeItemName(fish.name, fish.speciesCode || fish.code, language);

export default function FishMarket({ engine, player, onTutorial }) {
  const { language, t } = useI18n();
  const [state, setState] = useState({ loading: true, items: [], error: '', sale: null });
  const [selling, setSelling] = useState(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [notice, setNotice] = useState('');
  const keys = useRef(new Map());
  const allKey = useRef(null);

  useEffect(() => {
    let alive = true;
    fishingApi.inventory().then(({ items, dailySale }) => {
      if (alive) setState({ loading: false, items: items || [], error: '', sale: dailySale || null });
    }).catch((e) => {
      if (alive) setState({ loading: false, items: [], error: localizedErrorMessage(e, i18n.t, 'marketFishLoadFailed') });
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
      setState((before) => ({ ...before, items: before.items.filter((item) => item.id !== fish.id), sale: result.dailySale || before.sale }));
      keys.current.delete(fish.id);
      allKey.current = null;
      setConfirmAll(false);
      setNotice(i18n.t('marketFishSold', { name: fishName(fish, i18n.get()), length: fish.lengthCm, amount: result.paidCoins ?? result.salePrice, reduced: halved(result.paidCoins, result.salePrice) }));
      sfx.coin();
    } catch (e) {
      if (e.code === 'FISH_SALE_DAILY_LIMIT') setState((before) => ({ ...before, sale: e.details || before.sale }));
      setNotice(localizedErrorMessage(e, i18n.t, 'marketFishSellFailed'));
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
      // 한도가 차면 일부만 팔린다 — 판 생선만 목록에서 뺀다
      const sold = new Set(result.soldIds || []);
      setState((before) => ({ ...before, items: result.soldIds ? before.items.filter((item) => !sold.has(item.id)) : [], sale: result.dailySale || before.sale }));
      keys.current.clear();
      allKey.current = null;
      setConfirmAll(false);
      const amount = (result.paidCoins ?? result.totalPrice).toLocaleString();
      setNotice(result.keptCount > 0
        ? i18n.t('marketFishSoldSome', { count: result.soldCount, amount, kept: result.keptCount })
        : i18n.t('marketFishSoldAll', { count: result.soldCount, amount, reduced: halved(result.paidCoins, result.totalPrice) }));
      sfx.coin();
    } catch (e) {
      if (e.code === 'FISH_SALE_DAILY_LIMIT') setState((before) => ({ ...before, sale: e.details || before.sale }));
      setNotice(localizedErrorMessage(e, i18n.t, 'marketFishSellAllFailed'));
      sfx.miss();
    } finally { setSelling(null); }
  };

  const total = state.items.reduce((sum, fish) => sum + fish.salePrice, 0);
  return <section className="fish-market" aria-label={t('marketFishAria')}>
    <button type="button" className="btn fish-market-tutorial" onClick={onTutorial}>{t('marketFishTutorial')}</button>
    {state.loading ? <p className="bag-empty">{t('marketFishLoading')}</p>
      : state.error ? <p role="alert" className="make-error">{state.error}</p>
        : !state.items.length ? <p className="bag-empty">{t('marketFishEmpty')}</p>
          : <>
            <div className="fish-market-summary">
              <p className="fish-market-total">{t('marketFishTotal', { count: state.items.length })} <b>{t('shopNyang', { amount: total.toLocaleString() })}</b></p>
              {!confirmAll && <button type="button" className="btn fish-market-all" disabled={!!selling} onClick={() => setConfirmAll(true)}>{t('marketFishSellAll')}</button>}
            </div>
            {state.sale && <p className="fish-market-limit">{fishSaleLimitText(state.sale)}</p>}
            {confirmAll && <div className="fish-market-confirm" role="group" aria-label={t('marketFishConfirmAria')}>
              <span>{t('marketFishConfirm')}</span>
              <div>
                <button type="button" className="btn" disabled={!!selling} onClick={() => setConfirmAll(false)}>{t('shopCancel')}</button>
                <button type="button" className="btn green" disabled={!!selling} onClick={sellAll}>{selling === 'all' ? t('marketSelling') : t('marketFishConfirmSell')}</button>
              </div>
            </div>}
            <ul className="fish-market-list">{state.items.map((fish) => <li key={fish.id}>
              <span className="fish-market-mark" style={{ '--fish-color': fish.color }} aria-hidden="true">🐟</span>
              <span className="fish-market-detail"><b>{fishName(fish, language)}</b><small>{fish.lengthCm}cm</small></span>
              <strong>{t('shopNyang', { amount: fish.salePrice.toLocaleString() })}</strong>
              <button type="button" className="btn green" disabled={!!selling} onClick={() => sell(fish)}>
                {selling === fish.id ? t('marketSelling') : t('marketSell')}
              </button>
            </li>)}</ul>
          </>}
    {notice && <p role="status" className="fish-market-notice">{notice}</p>}
  </section>;
}
