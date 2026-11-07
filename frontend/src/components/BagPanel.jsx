import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { walletApi, itemInfo } from '../api/walletApi.js';
import { fishingApi } from '../api/fishingApi.js';
import { fishSvg } from '../fishdex/fishArt.js';
import { fishPhotoUrl } from '../fishdex/fishPhoto.js';
import { GRADE_COLOR } from '../fishdex/fishDexView.js';
import { sortFishInventory } from '../fishdex/fishInventory.js';
import { localizedErrorMessage, useI18n } from '../i18n.js';
import { localizeItemName } from '../i18n/content.js';

// 🎒 가방 · 🪙 냥 내역 (MVP 2, 서버 /api/v1/me/...): HUD 냥을 누르거나 I 키로 열고 Esc·I 로 닫음
//  ui.bag = { tab: 'items' | 'coins' }
const TABS = [['items', 'bagTabItems'], ['fish', 'bagTabFish'], ['coins', 'bagTabCoins']];

export default function BagPanel({ engine }) {
  const bag = useUi((s) => s.bag);
  if (!bag || !engine) return null;
  return <Bag engine={engine} tab={bag.tab} />;
}

// 서버 오류 → 보여 줄 문구
const why = (e, t) => (e?.status === 401 ? t('bagLoginRequired') : localizedErrorMessage(e, t, 'bagLoadFailed'));

function Bag({ engine, tab }) {
  const { language, t } = useI18n();
  const account = useUi((s) => s.account);
  const [items, setItems] = useState({ state: 'loading' });  // { state: loading | ok | error, list, error }
  const [coins, setCoins] = useState({ state: 'idle' });     // { state, balance, list, next, more }
  const [showing, setShowing] = useState(null);
  const [fish, setFish] = useState({ state: 'idle', list: [] });
  const alive = useRef(true), coinsAsked = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    const onKey = (e) => { if ((e.key === 'Escape' || e.code === 'KeyI') && e.target.tagName !== 'INPUT') { e.preventDefault(); sfx.click(); engine.closeBag(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine]);

  // 가방: 열 때 한 번
  useEffect(() => {
    walletApi.inventory()
      .then((r) => alive.current && setItems({ state: 'ok', list: (r?.items || []).filter((it) => it.quantity > 0) }))
      .catch((e) => alive.current && setItems({ state: 'error', error: e }));
  }, []);

  // 냥 내역: 탭을 처음 열 때 한 번만 잔액 + 첫 20개
  useEffect(() => {
    if (tab !== 'coins' || coinsAsked.current) return;
    coinsAsked.current = true;
    setCoins({ state: 'loading' });
    Promise.all([walletApi.wallet(), walletApi.coinTransactions(null)])
      .then(([w, t]) => alive.current && setCoins({ state: 'ok', balance: w?.coinBalance ?? 0, list: t?.items || [], next: t?.nextCursor || null }))
      .catch((e) => alive.current && setCoins({ state: 'error', error: e }));
  }, [tab]);

  useEffect(() => {
    if (tab !== 'fish') return;
    if (!account?.authenticated) { setFish({ state: 'guest', list: [] }); return; }
    let alive = true;
    setFish({ state: 'loading', list: [] });
    fishingApi.inventory().then((r) => { if (alive) setFish({ state: 'ok', list: r.items || [] }); })
      .catch((e) => { if (alive) setFish({ state: 'error', error: e, list: [] }); });
    return () => { alive = false; };
  }, [tab, account?.id, account?.authenticated]);

  const showFish = async item => {
    if (showing) return;
    setShowing(item.id);
    try { await engine.showFish(item.id); } finally { if (alive.current) setShowing(null); }
  };
  const more = async () => {
    if (!coins.next || coins.more) return;
    sfx.click();
    setCoins((c) => ({ ...c, more: true }));
    try {
      const t = await walletApi.coinTransactions(coins.next);
      if (alive.current) setCoins((c) => ({ ...c, list: [...c.list, ...(t?.items || [])], next: t?.nextCursor || null, more: false, moreError: null }));
    } catch (e) { if (alive.current) setCoins((c) => ({ ...c, more: false, moreError: e })); }
  };

  return (
    <div id="bagPanel" className="panel" role="dialog" aria-label={t('bagAria')}>
      <div className="bag-head">
        <div className="auth-tabs" role="tablist">
          {TABS.map(([k, key]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip${tab === k ? ' on' : ''}`}
              onClick={() => { if (tab !== k) { sfx.click(); engine.openBag(k); } }}>{t(key)}</button>
          ))}
        </div>
        <button type="button" className="btn shop-x" onClick={() => { sfx.click(); engine.closeBag(); }}>{t('close')}</button>
      </div>
      {tab === 'items' ? <Items items={items} t={t} language={language} /> : tab === 'fish' ? <FishItems fish={fish} t={t} language={language} onShow={showFish} showing={showing} /> : <Coins coins={coins} onMore={more} t={t} />}
    </div>
  );
}

// 가방 물고기 그림: 손으로 칠한 옆모습 (없거나 못 불러오면 코드 그림)
function FishBagPic({ item }) {
  const [failed, setFailed] = useState(false);
  const photo = failed ? null : fishPhotoUrl(item.speciesCode || item.code);
  if (photo) return <span className="bag-icon fish-bag-pic photo" aria-hidden="true"><img src={photo} alt="" loading="lazy" decoding="async" draggable="false" onError={() => setFailed(true)} /></span>;
  return <span className="bag-icon fish-bag-pic" aria-hidden="true" dangerouslySetInnerHTML={{ __html: fishSvg(item, `bag-${item.id}`) }} />;
}

export function FishItems({ fish, t, language = 'ko', onShow, showing }) {
  if (fish.state === 'guest') return <p className="bag-empty">{t('bagFishLogin')}</p>;
  if (fish.state === 'idle' || fish.state === 'loading') return <p className="bag-empty">{t('bagFishLoading')}</p>;
  if (fish.state === 'error') return <p role="alert" className="bag-empty">{why(fish.error, t)}</p>;
  if (!fish.list.length) return <p className="bag-empty">{t('bagFishEmpty')}</p>;
  return <ul className="bag-items fish-bag-items">{sortFishInventory(fish.list).map((item) => <li key={item.id}>
    <FishBagPic item={item} />
    <b>{item.grade && <i className="fish-bag-grade" style={{ background: GRADE_COLOR[item.grade] }}>{item.grade}</i>}{localizeItemName(item.name, item.speciesCode || item.code, language)}</b><em>{t('bagFishValue', { length: item.lengthCm, price: item.salePrice.toLocaleString() })}</em>
    {onShow && <button type="button" className="chip fish-showcase-button" disabled={!!showing} onClick={() => onShow(item)}>{t(showing === item.id ? 'bagShowing' : 'bagShowOff')}</button>}
  </li>)}</ul>;
}

export function Items({ items, t, language = 'ko' }) {
  if (items.state === 'loading') return <p className="bag-empty">{t('bagLoading')}</p>;
  if (items.state === 'error') return <p className="bag-empty">{why(items.error, t)}</p>;
  if (!items.list.length) return <p className="bag-empty">{t('bagEmpty')}<br />{t('bagEmptyHint')}</p>;
  return (
    <ul className="bag-items">
      {items.list.map((it) => {
        const { name, icon, image } = itemInfo(it);
        return <li key={it.itemCode}><span className="bag-icon" aria-hidden="true">{image ? <img src={image} alt="" /> : icon}</span><b>{localizeItemName(name, it.itemCode, language)}</b><em>×{it.quantity.toLocaleString()}</em></li>;
      })}
    </ul>
  );
}

const when = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

const reasonLabel = (reasonType, t) => {
  const key = `bagReason${String(reasonType || '').toLowerCase().replace(/(^|_)([a-z])/g, (_, __, letter) => letter.toUpperCase())}`;
  const label = t(key);
  return label === key ? reasonType : label;
};

export function Coins({ coins, onMore, t }) {
  if (coins.state === 'idle' || coins.state === 'loading') return <p className="bag-empty">{t('bagCoinsLoading')}</p>;
  if (coins.state === 'error') return <p className="bag-empty">{why(coins.error, t)}</p>;
  return (
    <>
      <p className="bag-balance"><span className="coin" />{t('bagBalance', { amount: coins.balance.toLocaleString() })}</p>
      {!coins.list.length ? <p className="bag-empty">{t('bagCoinsEmpty')}</p> : (
        <ul className="bag-coins">
          {coins.list.map((tx) => (
            <li key={tx.id}>
              <span className="bag-when">{when(tx.createdAt)}</span>
              <span className="bag-why">{reasonLabel(tx.reasonType, t)}</span>
              <b className={tx.amount >= 0 ? 'plus' : 'minus'}>{tx.amount >= 0 ? '+' : ''}{tx.amount.toLocaleString()}</b>
              <span className="bag-after">{tx.balanceAfter?.toLocaleString()}</span>
            </li>
          ))}
        </ul>
      )}
      {coins.moreError && <p className="make-error">{why(coins.moreError, t)}</p>}
      {coins.next && <div className="btn-row"><button type="button" className="btn" onClick={onMore} disabled={coins.more}>{t(coins.more ? 'loadingMore' : 'showMore')}</button></div>}
    </>
  );
}
