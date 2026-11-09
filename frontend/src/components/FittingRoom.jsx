import { useEffect, useMemo, useState } from 'react';
import { CUSTOM_ITEMS, WEAR_SLOTS, SHOP_TABS, tabItems, SLOT_ICON as icons, fittingOutfit, underwearPreview } from '../data/customization.js';
import ItemIcon from './ItemIcon.jsx';
import { i18n, useI18n } from '../i18n.js';
import { localizeItemName } from '../i18n/content.js';

// 👗 피팅룸 (성수 옷가게 · 회원): 여러 벌을 겹쳐 입어 보고 없는 것만 한 번에 사서 그대로 입기
//  들어오기 전 착장 위에 입어 본 것만 덮어 미리보기 · 같은 부위는 바꿔 입고 한벌옷 ↔ 상의/하의는 부위 규칙(wearPatch) 그대로
//  바탕은 속옷 차림 (여자 브라탑 + 반바지 · 남자 반바지) — 입던 옷에 가려 새 옷이 안 보이지 않게 · [내 옷 입고 보기] 로 원래 착장 위에
//  입어 본 순서를 기억해 하나를 벗으면 그 옷 때문에 벗겨졌던 부위도 되돌아옴 · 사지 않고 나가면 원래 착장 (미리보기만 지움)
const WEAR = WEAR_SLOTS.map(([slot]) => slot);
// 부위 이름 번역 키 (CustomizationShop 과 같은 shopSlot*)
const slotKey = (slot) => `shopSlot${slot[0].toUpperCase()}${slot.slice(1)}`;


export default function FittingRoom({ engine, player }) {
  const { language, t } = useI18n();
  const [slot, setSlot] = useState('top');
  const [tried, setTried] = useState([]);
  const [message, setMessage] = useState('');
  const [underwear, setUnderwear] = useState(true);
  const busy = player.customBusy;
  const inv = player.inventory || {};
  const outfit = useMemo(() => fittingOutfit(tried, player.look), [tried, player.look]);
  // 지금 보이는 착장 = 원래 착장 + 입어 본 것 (부위마다 한 벌만 목록에 남음)
  const wearing = useMemo(() => WEAR.map((s) => outfit[s]).filter((id) => CUSTOM_ITEMS[id]), [outfit]);
  const missing = wearing.filter((id) => !inv[id]);
  const cost = missing.reduce((sum, id) => sum + CUSTOM_ITEMS[id].price, 0);
  const short = Math.max(0, cost - player.coins);
  const nameOf = (it) => localizeItemName(it.name, it.id, language);
  // 미리보기만 속옷 바탕 · 사기(checkout)는 입어 본 것만 (outfit)
  useEffect(() => { engine.previewLook(underwear ? underwearPreview(outfit, player.look.gender) : outfit); }, [engine, outfit, underwear, player.look.gender]);
  useEffect(() => () => engine.previewLook({}), [engine]); // 사지 않고 나가면 원래 착장으로
  // 천막 친 탈의실 배경 (가게 · 다른 주민 안 보임) · 상점 탭으로 돌아가거나 가게를 나가면 되돌림
  useEffect(() => { engine.fittingRoom?.(true); return () => engine.fittingRoom?.(false); }, [engine]);

  const tryOn = (id) => {
    setMessage('');
    // 같은 부위에서 지금 입어 보는 걸 또 누르면 벗음 · 아니면 목록 끝에 (같은 부위 옛 것은 빼서 순서를 짧게)
    const s = CUSTOM_ITEMS[id].slot;
    setTried((list) => (outfit[s] === id ? list.filter((x) => x !== id) : [...list.filter((x) => CUSTOM_ITEMS[x].slot !== s), id]));
  };
  const takeOff = (id) => { setMessage(''); setTried((list) => list.filter((x) => x !== id)); };
  const checkout = async () => {
    if (short) { setMessage(i18n.t('wardrobeFitShort', { short: short.toLocaleString(), cost: cost.toLocaleString(), coins: player.coins.toLocaleString() })); return; }
    setMessage('');
    const r = await engine.checkout(outfit);
    if (r?.ok === false) { setMessage(r.message); return; }
    setTried([]); setMessage(cost ? i18n.t('wardrobeFitBought', { cost: cost.toLocaleString(), count: missing.length }) : i18n.t('wardrobeFitWorn'));
  };

  return <div className="fitting">
    <p className="shop-desc">{t('wardrobeFitDesc')}</p>
    <div className="shop-tabs" role="group" aria-label={t('wardrobeFitBaseAria')}>
      <button type="button" className={`chip${underwear ? ' on' : ''}`} aria-pressed={underwear} onClick={() => setUnderwear(true)}>{t('wardrobeFitBaseUnderwear')}</button>
      <button type="button" className={`chip${underwear ? '' : ' on'}`} aria-pressed={!underwear} onClick={() => setUnderwear(false)}>{t('wardrobeFitBaseOwn')}</button>
    </div>
    <section className="fit-tried" aria-label={t('wardrobeFitTriedAria')}>
      <div className="fit-tried-head"><b>{t('wardrobeFitTried')} {wearing.length ? t('wardrobeFitPieces', { count: wearing.length }) : ''}</b>
        <button type="button" className="btn" disabled={!tried.length || busy} onClick={() => { setTried([]); setMessage(''); }}>{t('wardrobeFitTakeOffAll')}</button></div>
      {wearing.length ? <ul>{wearing.map((id) => {
        const it = CUSTOM_ITEMS[id], own = !!inv[id];
        return <li key={id} className={own ? 'own' : ''}>
          <ItemIcon id={id} fallback={icons[it.slot]} />
          <span><b>{nameOf(it)}</b><small>{t(slotKey(it.category === 'swim' ? 'swim' : it.slot))} · {own ? t('wardrobeFitOwned') : t('shopNyang', { amount: it.price })}</small></span>
          <button type="button" className="btn" aria-label={t('wardrobeFitTakeOffAria', { name: nameOf(it) })} disabled={busy} onClick={() => takeOff(id)}>{t('wardrobeFitTakeOff')}</button>
        </li>;
      })}</ul> : <p className="shop-hint">{t('wardrobeFitEmpty')}</p>}
      <div className="fit-total">
        <span>{t('wardrobeFitMissing', { count: missing.length })} <i className="coin" /><b>{cost.toLocaleString()}</b>{t('currency')}{short ? <em> · {t('wardrobeFitShortBy', { amount: short.toLocaleString() })}</em> : null}</span>
        <button type="button" className="btn big green" disabled={!tried.length || busy} onClick={checkout}>
          {cost ? t('wardrobeFitBuyAll', { amount: cost.toLocaleString() }) : t('wardrobeFitWearAsIs')}
        </button>
      </div>
      {message && <p role="alert">{message}</p>}
    </section>
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
      <div className="shop-tabs">{SHOP_TABS.map(([s]) => <button key={s} type="button" className={`chip${slot === s ? ' on' : ''}`} onClick={() => setSlot(s)}>{t(slotKey(s))}</button>)}</div>
      <div className="item-grid">{tabItems(slot, player.look.gender).filter((it) => !it.reward || inv[it.id]).map((it) => {
        const on = outfit[it.slot] === it.id, own = !!inv[it.id];
        return <button key={it.id} type="button" className={`item-card${on ? ' sel' : ''}`} aria-pressed={on} onClick={() => tryOn(it.id)}>
          <ItemIcon id={it.id} fallback={icons[slot]} /><b>{nameOf(it)}</b>
          <span>{own ? t('wardrobeFitOwned') : t('shopNyang', { amount: it.price })}</span><em>{on ? t('wardrobeFitTrying') : player.look[it.slot] === it.id ? t('shopItemWearing') : ''}</em>
        </button>;
      })}</div>
    </fieldset>
    <p aria-live="polite">{busy ? t('shopSaving') : t('wardrobeFitSavedNote')}</p>
  </div>;
}
