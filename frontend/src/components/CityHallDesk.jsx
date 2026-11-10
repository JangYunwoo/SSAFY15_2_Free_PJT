import { useState } from 'react';
import { CITY_HALL_FUNDS } from '../data/cityHallFunds.js';
import { useI18n } from '../i18n.js';
import { localizeFundName, localizeFundNote } from '../i18n/content.js';

// 🏛️ 서울시청 민원실 창구 — 받을 지원금이 여러 개 쌓였을 때 종류별 슬롯 (ui.shop.kind 'cityhall' · 엔진 openCityHallDesk 가 items 를 넘김)
//  [받기] 한 슬롯만 받는다 (engine.claimCityHallFund(mailId) → 서버 POST /me/mail/city-hall/claim?mailId=) · 다 받으면 창을 닫는다
export default function CityHallDesk({ engine, items: initial = [] }) {
  const { t, language } = useI18n();
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState('');
  const fundName = (item) => localizeFundName(CITY_HALL_FUNDS[item.code]?.name || item.title, item.code, language);

  const claim = async (item) => {
    if (busy) return;
    setBusy(item.id); setNotice('');
    const r = await engine.claimCityHallFund?.(item.id);
    setBusy(null);
    if (!r) return;
    const rest = items.filter((it) => it.id !== item.id);
    setItems(rest);
    setNotice(t('cityHallReceived', { name: fundName(item), amount: Number(r.coins).toLocaleString() }));
    if (!rest.length) engine.closeShop();
  };

  const total = items.reduce((sum, it) => sum + (Number(it.coins) || 0), 0);
  return <section className="cityhall-desk" aria-label={t('cityHallAria')}>
    <p className="cityhall-desk-total">{t('cityHallTotal', { count: items.length })} <b>{t('cityHallAmount', { amount: total.toLocaleString() })}</b></p>
    <ul className="cityhall-desk-list">{items.map((item) => {
      const fund = CITY_HALL_FUNDS[item.code];
      const note = fund?.note ? localizeFundNote(fund.note, item.code, language) : '';
      return <li key={item.id}>
        <span className="cityhall-desk-mark" aria-hidden="true">{fund?.icon || '🎁'}</span>
        <span className="cityhall-desk-detail"><b>{fundName(item)}</b>{note && <small>{note}</small>}</span>
        <strong>{t('cityHallAmount', { amount: Number(item.coins).toLocaleString() })}</strong>
        <button type="button" className="btn green" disabled={!!busy} onClick={() => claim(item)}>{busy === item.id ? t('cityHallClaiming') : t('cityHallClaim')}</button>
      </li>;
    })}</ul>
    {notice && <p role="status" className="cityhall-desk-notice">{notice}</p>}
  </section>;
}
