import { useState } from 'react';
import { CITY_HALL_FUNDS } from '../data/cityHallFunds.js';

// 🏛️ 서울시청 민원실 창구 — 받을 지원금이 여러 개 쌓였을 때 종류별 슬롯 (ui.shop.kind 'cityhall' · 엔진 openCityHallDesk 가 items 를 넘김)
//  [받기] 한 슬롯만 받는다 (engine.claimCityHallFund(mailId) → 서버 POST /me/mail/city-hall/claim?mailId=) · 다 받으면 창을 닫는다
export default function CityHallDesk({ engine, items: initial = [] }) {
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState('');

  const claim = async (item) => {
    if (busy) return;
    setBusy(item.id); setNotice('');
    const r = await engine.claimCityHallFund?.(item.id);
    setBusy(null);
    if (!r) return;
    const rest = items.filter((it) => it.id !== item.id);
    setItems(rest);
    setNotice(`${CITY_HALL_FUNDS[item.code]?.name || item.title} ${Number(r.coins).toLocaleString()}냥을 받았어요`);
    if (!rest.length) engine.closeShop();
  };

  const total = items.reduce((sum, it) => sum + (Number(it.coins) || 0), 0);
  return <section className="cityhall-desk" aria-label="서울시청 민원실 지원금 받기">
    <p className="cityhall-desk-total">받을 지원금 {items.length}건 · 합계 <b>{total.toLocaleString()}냥</b></p>
    <ul className="cityhall-desk-list">{items.map((item) => {
      const fund = CITY_HALL_FUNDS[item.code];
      return <li key={item.id}>
        <span className="cityhall-desk-mark" aria-hidden="true">{fund?.icon || '🎁'}</span>
        <span className="cityhall-desk-detail"><b>{fund?.name || item.title}</b>{fund?.note && <small>{fund.note}</small>}</span>
        <strong>{Number(item.coins).toLocaleString()}냥</strong>
        <button type="button" className="btn green" disabled={!!busy} onClick={() => claim(item)}>{busy === item.id ? '받는 중…' : '받기'}</button>
      </li>;
    })}</ul>
    {notice && <p role="status" className="cityhall-desk-notice">{notice}</p>}
  </section>;
}
