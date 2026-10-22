import apartmentPostcard from '../assets/property/apartment-postcard.svg';
import PropertyShopCounter from './PropertyShopCounter.jsx';
import homePostcard from '../assets/property/home-postcard.svg';
import shopPostcard from '../assets/property/shop-postcard.svg';
import deedSeal from '../assets/property/deed-seal.svg';
import coinArt from '../assets/property/coin.svg';
import { PROPERTY_CATEGORIES } from '../game/propertyDashboard.js';
import '../styles/property-introduction.css';

const fmt = n => Number(n || 0).toLocaleString('ko-KR');

export default function PropertyIntroduction({ property:p, ownerName, busy, message, onClose, engine, children }) {
  const kind = PROPERTY_CATEGORIES[p.propertyClass];
  const owned = !!p.propertyId;
  const operating = !owned || p.status==='ACTIVE';
  const price = p.price ?? p.sellQuote?.currentPrice ?? p.purchasePrice;
  const payback = p.paybackMinutes ?? p.sellQuote?.paybackMinutes;
  return <article className="estate-intro" aria-labelledby="estate-intro-title" aria-busy={busy}>
    <header className="estate-intro-heading">
      <div><span>서울섬 부동산 소개서</span><h2 id="estate-intro-title">{p.name}</h2></div>
      <button type="button" className="estate-intro-close" onClick={onClose} disabled={busy} aria-label="부동산 소개 닫기">×</button>
    </header>
    <div className="estate-intro-body" role="region" aria-label="부동산 소개 내용" tabIndex={0}>
      <figure className="estate-postcard">
        <img className="estate-postcard-art" src={p.propertyClass==='SHOP'?shopPostcard:p.propertyClass==='APARTMENT'?apartmentPostcard:homePostcard} alt={`${kind} 소개 일러스트`}/>
        <figcaption><b>{kind} · 건물 포함</b><span>{p.district || '서울섬'}</span></figcaption>
        <img className="estate-deed-seal" src={deedSeal} alt="" aria-hidden="true"/>
        <p>이 공간에서 시작하는 나의 서울섬 생활</p>
      </figure>
      <div className="estate-intro-information">
        <span className={`estate-intro-status ${owned?'is-owned':''}`}>{owned?(p.status==='ACTIVE'?'내 소유 · 운영 중':'내 소유 · 운영 중지'):p.status==='AVAILABLE'?'분양 중':p.status==='UNAVAILABLE'?'분양 중지':'분양 완료'}</span>
        <p className="estate-intro-copy">{p.description || (p.propertyClass==='SHOP'?'골목의 일상을 채우는 작은 가게예요. 운영 수익을 모아 다음 공간을 마련해 보세요.':'나만의 일상을 채울 주택이에요. 실내에 들어가 가구를 놓고 좋아하는 공간으로 꾸며 보세요.')}</p>
        <dl className="estate-intro-facts">
          <div><dt>소재지</dt><dd>{p.district || '서울섬'}</dd></div>
          <div><dt>소유자</dt><dd>{ownerName}</dd></div>
          <div><dt>건물 상태</dt><dd>완공 · {kind}</dd></div>
          <div><dt>거래 방식</dt><dd>{p.unitLabel?`호수별 소유 · ${p.unitLabel}`:'직접 소유'}</dd></div>
        </dl>
        <section className="estate-intro-economy" aria-label="부동산 운영 수익">
          <div className="estate-intro-income"><img src={coinArt} alt="" aria-hidden="true"/><div><span>{operating?'분당 순수익':'운영 시 분당 순수익'}</span><strong>{fmt(p.netIncomePerMinute)}<small> 벨 / 분</small></strong></div></div>
          <dl><div><dt>분당 수입</dt><dd>{fmt(p.incomePerMinute)}벨</dd></div><div><dt>분당 유지비</dt><dd>{fmt(p.maintenancePerMinute)}벨</dd></div></dl>
          <p>{!operating?'운영이 중지되어 수익이 적립되지 않아요.':p.netIncomePerMinute>0?`${owned?'':'구매 후 '}60초마다 적립 · 최대 ${fmt(p.offlineCapMinutes)}분 보관${payback?` · 회수 예상 ${fmt(payback)}분`:''}`:'이 건물은 운영 수익이 없는 생활 공간이에요.'}</p>
        </section>
        {owned && p.propertyClass==='SHOP' && p.status==='ACTIVE' && <PropertyShopCounter engine={engine} propertyId={p.propertyId}/> }
        {owned && <p className="estate-intro-purchase">매입 금액 {fmt(p.purchasePrice)}벨</p>}
      </div>
    </div>
    {(message||busy) && <p className="estate-intro-message" role="status">{message||'요청을 처리하고 있어요…'}</p>}
    <footer className="estate-intro-footer"><div className="estate-intro-price"><span>{owned?'현재 분양가':'분양 가격'}</span><strong>{fmt(price)}<small> 벨</small></strong></div><div className="estate-intro-actions">{children}</div></footer>
  </article>;
}
