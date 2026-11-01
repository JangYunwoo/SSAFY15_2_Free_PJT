import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { walletApi, itemInfo, REASONS } from '../api/walletApi.js';
import { fishingApi } from '../api/fishingApi.js';
import { fishSvg } from '../fishdex/fishArt.js';
import { GRADE_COLOR } from '../fishdex/fishDexView.js';

// 🎒 가방 · 🪙 냥 내역 (MVP 2, 서버 /api/v1/me/...): HUD 냥을 누르거나 I 키로 열고 Esc·I 로 닫음
//  ui.bag = { tab: 'items' | 'coins' }
const TABS = [['items', '🎒 가방'], ['fish', '🐟 생선'], ['coins', '🪙 냥 내역']];

export default function BagPanel({ engine }) {
  const bag = useUi((s) => s.bag);
  if (!bag || !engine) return null;
  return <Bag engine={engine} tab={bag.tab} />;
}

// 서버 오류 → 보여 줄 문구
const why = (e) => (e?.status === 401 ? '로그인하면 볼 수 있어요. 시작 화면에서 로그인해 주세요.' : e?.message || '불러오지 못했어요');

function Bag({ engine, tab }) {
  const account = useUi((s) => s.account);
  const [items, setItems] = useState({ state: 'loading' });  // { state: loading | ok | error, list, error }
  const [coins, setCoins] = useState({ state: 'idle' });     // { state, balance, list, next, more }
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
      .catch((e) => alive.current && setItems({ state: 'error', error: why(e) }));
  }, []);

  // 냥 내역: 탭을 처음 열 때 한 번만 잔액 + 첫 20개
  useEffect(() => {
    if (tab !== 'coins' || coinsAsked.current) return;
    coinsAsked.current = true;
    setCoins({ state: 'loading' });
    Promise.all([walletApi.wallet(), walletApi.coinTransactions(null)])
      .then(([w, t]) => alive.current && setCoins({ state: 'ok', balance: w?.coinBalance ?? 0, list: t?.items || [], next: t?.nextCursor || null }))
      .catch((e) => alive.current && setCoins({ state: 'error', error: why(e) }));
  }, [tab]);

  useEffect(() => {
    if (tab !== 'fish') return;
    if (!account?.authenticated) { setFish({ state: 'guest', list: [] }); return; }
    let alive = true;
    setFish({ state: 'loading', list: [] });
    fishingApi.inventory().then((r) => { if (alive) setFish({ state: 'ok', list: r.items || [] }); })
      .catch((e) => { if (alive) setFish({ state: 'error', error: why(e), list: [] }); });
    return () => { alive = false; };
  }, [tab, account?.id, account?.authenticated]);

  const more = async () => {
    if (!coins.next || coins.more) return;
    sfx.click();
    setCoins((c) => ({ ...c, more: true }));
    try {
      const t = await walletApi.coinTransactions(coins.next);
      if (alive.current) setCoins((c) => ({ ...c, list: [...c.list, ...(t?.items || [])], next: t?.nextCursor || null, more: false, moreError: null }));
    } catch (e) { if (alive.current) setCoins((c) => ({ ...c, more: false, moreError: why(e) })); }
  };

  return (
    <div id="bagPanel" className="panel" role="dialog" aria-label="가방과 냥 내역">
      <div className="bag-head">
        <div className="auth-tabs" role="tablist">
          {TABS.map(([k, t]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip${tab === k ? ' on' : ''}`}
              onClick={() => { if (tab !== k) { sfx.click(); engine.openBag(k); } }}>{t}</button>
          ))}
        </div>
        <button type="button" className="btn shop-x" onClick={() => { sfx.click(); engine.closeBag(); }}>닫기</button>
      </div>
      {tab === 'items' ? <Items items={items} /> : tab === 'fish' ? <FishItems fish={fish} /> : <Coins coins={coins} onMore={more} />}
    </div>
  );
}

function FishItems({ fish }) {
  if (fish.state === 'guest') return <p className="bag-empty">로그인한 주민의 어획물만 보관돼요.</p>;
  if (fish.state === 'idle' || fish.state === 'loading') return <p className="bag-empty">생선 가방을 불러오는 중…</p>;
  if (fish.state === 'error') return <p role="alert" className="bag-empty">{fish.error}</p>;
  if (!fish.list.length) return <p className="bag-empty">아직 잡아 보관한 생선이 없어요.</p>;
  return <ul className="bag-items fish-bag-items">{fish.list.map((item) => <li key={item.id}>
    <span className="bag-icon fish-bag-pic" aria-hidden="true" dangerouslySetInnerHTML={{ __html: fishSvg(item, `bag-${item.id}`) }} />
    <b>{item.grade && <i className="fish-bag-grade" style={{ background: GRADE_COLOR[item.grade] }}>{item.grade}</i>}{item.name}</b><em>{item.lengthCm}cm · {item.salePrice.toLocaleString()}냥</em>
  </li>)}</ul>;
}

function Items({ items }) {
  if (items.state === 'loading') return <p className="bag-empty">가방을 여는 중…</p>;
  if (items.state === 'error') return <p className="bag-empty">{items.error}</p>;
  if (!items.list.length) return <p className="bag-empty">아직 가방이 비어 있어요.<br />농부의마켓 청과상 보리의 과일 심부름을 해 보세요!</p>;
  return (
    <ul className="bag-items">
      {items.list.map((it) => {
        const { name, icon, image } = itemInfo(it);
        return <li key={it.itemCode}><span className="bag-icon" aria-hidden="true">{image ? <img src={image} alt="" /> : icon}</span><b>{name}</b><em>×{it.quantity.toLocaleString()}</em></li>;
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

function Coins({ coins, onMore }) {
  if (coins.state === 'idle' || coins.state === 'loading') return <p className="bag-empty">냥 내역을 불러오는 중…</p>;
  if (coins.state === 'error') return <p className="bag-empty">{coins.error}</p>;
  return (
    <>
      <p className="bag-balance"><span className="coin" />지금 <b>{coins.balance.toLocaleString()}</b> 냥</p>
      {!coins.list.length ? <p className="bag-empty">아직 냥이 오간 기록이 없어요.</p> : (
        <ul className="bag-coins">
          {coins.list.map((t) => (
            <li key={t.id}>
              <span className="bag-when">{when(t.createdAt)}</span>
              <span className="bag-why">{REASONS[t.reasonType] || t.reasonType}</span>
              <b className={t.amount >= 0 ? 'plus' : 'minus'}>{t.amount >= 0 ? '+' : ''}{t.amount.toLocaleString()}</b>
              <span className="bag-after">{t.balanceAfter?.toLocaleString()}</span>
            </li>
          ))}
        </ul>
      )}
      {coins.moreError && <p className="make-error">{coins.moreError}</p>}
      {coins.next && <div className="btn-row"><button type="button" className="btn" onClick={onMore} disabled={coins.more}>{coins.more ? '불러오는 중…' : '더 보기'}</button></div>}
    </>
  );
}
