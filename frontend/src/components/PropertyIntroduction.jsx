import apartmentPostcard from '../assets/property/apartment-postcard.svg';
import officetelPostcard from '../assets/property/officetel-postcard.svg';
import farmlandPostcard from '../assets/property/farm-island-postcard.svg';
import homePostcard from '../assets/property/home-postcard.svg';
import deedSeal from '../assets/property/deed-seal.svg';
import { PROPERTY_CATEGORIES } from '../game/propertyDashboard.js';
import '../styles/property-introduction.css';

const fmt = n => Number(n || 0).toLocaleString('ko-KR');

export default function PropertyIntroduction({ property:p, ownerName, busy, message, onClose, children }) {
  const kind = PROPERTY_CATEGORIES[p.propertyClass];
  const owned = !!p.propertyId;
  const farmland = p.propertyClass==='FARM';
  const price = p.price ?? p.sellQuote?.currentPrice ?? p.purchasePrice;
  return <article className="estate-intro" aria-labelledby="estate-intro-title" aria-busy={busy}>
    <header className="estate-intro-heading">
      <div><span>서울섬 부동산 소개서</span><h2 id="estate-intro-title">{p.name}</h2></div>
      <button type="button" className="estate-intro-close" onClick={onClose} disabled={busy} aria-label="부동산 소개 닫기">×</button>
    </header>
    <div className="estate-intro-body" role="region" aria-label="부동산 소개 내용" tabIndex={0}>
      <figure className="estate-postcard">
        <img className="estate-postcard-art" src={farmland?farmlandPostcard:p.propertyClass==='OFFICETEL'?officetelPostcard:p.propertyClass==='APARTMENT'?apartmentPostcard:homePostcard} alt={`${kind} 소개 일러스트`}/>
        <figcaption><b>{kind} · {farmland?'섬 전체 소유':'건물 포함'}</b><span>{p.district || '서울섬'}</span></figcaption>
        <img className="estate-deed-seal" src={deedSeal} alt="" aria-hidden="true"/>
        <p>이 공간에서 시작하는 나의 서울섬 생활</p>
      </figure>
      <div className="estate-intro-information">
        <span className={`estate-intro-status ${owned?'is-owned':''}`}>{owned?(p.status==='ACTIVE'?'내 소유':'내 소유 · 이용 중지'):p.status==='AVAILABLE'?'분양 중':p.status==='UNAVAILABLE'?'분양 중지':'분양 완료'}</span>
        <p className="estate-intro-copy">{p.description || (farmland?'기존 농장섬 전체를 사고팔아요. 선착장·광장·밭 8구역을 함께 소유하고 농사를 지어 보세요.':'나만의 일상을 채울 집이에요. 실내에 들어가 가구를 놓고 좋아하는 공간으로 꾸며 보세요.')}</p>
        <dl className="estate-intro-facts">
          <div><dt>소재지</dt><dd>{p.district || '서울섬'}</dd></div>
          <div><dt>소유자</dt><dd>{ownerName}</dd></div>
          <div><dt>{farmland?'이용 용도':'건물 상태'}</dt><dd>{farmland?'농사 · 기존 섬 시설 포함':`완공 · ${kind}`}</dd></div>
          <div><dt>거래 방식</dt><dd>{farmland?'섬 전체 매매 · 단독 소유':p.unitLabel?`호수별 소유 · ${p.unitLabel}`:'직접 소유'}</dd></div>
          {farmland&&<><div><dt>경작 면적</dt><dd>{fmt(p.areaM2)}㎡</dd></div><div><dt>토양 · 급수</dt><dd>{p.soilType} · {p.waterSupply}</dd></div></>}
        </dl>
        {/* 부동산은 사고팔기만 해요 — 가지고 있어도 수익은 쌓이지 않음 (V20261026012038) */}
        <p className="estate-intro-purchase">{farmland?'섬 안의 밭은 개별 매물이 아니에요. 작물을 키워 팔아 벨을 모아 보세요.':'가지고 있어도 수익은 생기지 않아요. 팔면 매입 기준가에서 수수료를 뺀 만큼 받아요.'}</p>
        {owned && <p className="estate-intro-purchase">매입 금액 {fmt(p.purchasePrice)}벨</p>}
      </div>
    </div>
    {(message||busy) && <p className="estate-intro-message" role="status">{message||'요청을 처리하고 있어요…'}</p>}
    <footer className="estate-intro-footer"><div className="estate-intro-price"><span>{owned?'현재 분양가':'분양 가격'}</span><strong>{fmt(price)}<small> 벨</small></strong></div><div className="estate-intro-actions">{children}</div></footer>
  </article>;
}
