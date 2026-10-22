import { useEffect, useMemo, useRef, useState } from 'react';
import { PropertyDetails, PropertyModal, PropertyPreview, PropertyVisit } from './PropertyExperience.jsx';
import { blockerText } from '../game/housing.js';
import { marketSeries, propertyAssets, quoteChange } from '../game/propertyDashboard.js';
import homeArt from '../assets/property/home.svg';
import marketArt from '../assets/property/market.svg';
import carArt from '../assets/property/car.svg';
import friendsArt from '../assets/property/friends.svg';
import coinArt from '../assets/property/coin.svg';
import keyArt from '../assets/property/key.svg';
import landArt from '../assets/property/land.svg';
import toolArt from '../assets/property/tool.svg';
import '../styles/property-dashboard.css';

const fmt = n => Number(n || 0).toLocaleString('ko-KR');
const CLASSES = { LAND:'빈 토지', HOME:'주택', SMALL_GARAGE:'차고', WORKSHOP:'정비소', SHOP:'상점' };
const NAV = [['list','매물','market'],['mine','내 부동산','home'],['garage','차량 관리','car'],['visit','친구 방문','friends']];
const STATUS = { AVAILABLE:'분양 중', MINE:'내 부동산', SOLD:'다른 주민 소유', UNAVAILABLE:'분양 중지', ACTIVE:'운영 중', SUSPENDED:'운영 중지' };
const STICKERS = { home:homeArt, market:marketArt, car:carArt, friends:friendsArt, wallet:coinArt, coin:coinArt, key:keyArt, land:landArt, tool:toolArt };

// Hand-drawn sticker assets for spaces/actions; quiet line icons for utilities.
export function PropertyIcon({ name, size = 24 }) {
  if (STICKERS[name]) return <img className={`estate-sticker sticker-${name}`} src={STICKERS[name]} width={size} height={size} alt="" aria-hidden="true" draggable="false"/>;
  const paths = {
    chart:<><path d="M4 3v17h17M7 14l4-5 4 3 5-7"/><path d="M16 5h4v4"/></>,
    close:<path d="m6 6 12 12M18 6 6 18"/>,
    refresh:<><path d="M20 10a8 8 0 1 0-1 7M20 4v6h-6"/></>,
    arrow:<path d="M4 12h16m-6-6 6 6-6 6"/>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.arrow}</svg>;
}
const classIcon = p => ({LAND:'land',SMALL_GARAGE:'car',WORKSHOP:'tool',SHOP:'market'}[p.propertyClass] || 'home');

function PriceChart({ market, loading, error, onRetry, price }) {
  const [hours,setHours] = useState(24);
  const series = useMemo(() => marketSeries(market,hours), [market,hours]);
  const changes = series.slice(1).filter((p,i)=>p.price!==series[i].price).length;
  const change = quoteChange(series), values = series.map(p => p.price);
  const low = Math.min(...values), high = Math.max(...values);
  const pad = Math.max((high-low)*.2, (price || 1)*.04, 1);
  const min = low-pad, max = high+pad;
  const first = series[0]?.time || 0, span = Math.max(1,(series.at(-1)?.time || first)-first);
  const point = p => ({x:42+(p.time-first)/span*410,y:104-(p.price-min)/(max-min)*82});
  const points = series.map(point);
  const path = points.map((p,i) => i ? `H${p.x}V${p.y}` : `M${p.x},${p.y}`).join(' ');
  return <section className="estate-card estate-market" aria-label="부동산 시세 흐름">
    <div className="estate-card-heading"><h3>시세 흐름</h3><div className="estate-range" aria-label="시세 조회 기간">{[[1,'1시간'],[24,'하루']].map(([n,label]) => <button type="button" key={n} aria-pressed={hours===n} onClick={() => setHours(n)}>{label}</button>)}</div></div>
    <div className="estate-quote"><strong>{market?.currentPrice != null || price != null ? fmt(market?.currentPrice ?? price) : '—'} <small>벨</small></strong>{series.length > 0 && <span className={change < 0 ? 'estate-down' : 'estate-up'}>{change > 0 ? '+' : ''}{change.toFixed(1)}%</span>}</div>
    {loading ? <p className="estate-chart-message" role="status">시세 기록을 불러오고 있어요…</p> : error ? <div className="estate-chart-message" role="alert">{error}<button type="button" onClick={onRetry}>다시 불러오기</button></div> : !series.length ? <p className="estate-chart-message">아직 기록된 시세가 없어요.</p> : <svg className="estate-chart" viewBox="0 0 480 136" role="img" aria-label={`관측 기간 시작 ${fmt(series[0].price)}벨, 현재 ${fmt(series.at(-1).price)}벨, 변동 ${change.toFixed(1)}퍼센트`}>
      {[22,63,104].map((y,i)=><g key={y}><line x1="42" x2="452" y1={y} y2={y} stroke="var(--line)" strokeDasharray="3 4"/><text x="0" y={y+4}>{fmt(Math.round(max-(max-min)*i/2))}</text></g>)}
      {points.length > 1 && <path d={`${path} V104 H42 Z`} fill="var(--estate-chart-fill)"/>}<path d={path} stroke="var(--greenDk)" strokeWidth="2.5" fill="none"/>
      {points.length > 0 && <circle cx={points.at(-1).x} cy={points.at(-1).y} r="4" fill="var(--greenDk)" stroke="var(--panel)" strokeWidth="2"/>}
      <text x="42" y="130">{new Date(first).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}</text><text x="452" y="130" textAnchor="end">현재</text>
    </svg>}
    <p className="estate-chart-caption">{series.length > 0 && `${new Date(first).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}–현재 · `}{!market ? '분양가가 바뀐 기록만 표시해요.' : market.history?.length > 1 ? `기간 내 가격 변경 ${changes}회 · 최근 120개 기록` : market.history?.length ? '기록 시작 · 가격 변경 시 기록돼요' : '기록된 가격이 없어요.'}</p>
  </section>;
}

function Assets({ player, state, onPick }) {
  const totals = propertyAssets(state.mine,state.parcels), cap = state.owned?.capacity;
  return <aside className="estate-assets" aria-label="내 자산 정보">
    <div className="estate-balance"><div><PropertyIcon name="wallet" size={36}/><span>내 자산 · 보유 벨</span></div><strong>{fmt(player.coins)}<small> 벨</small></strong><span>{player.nickname}님의 자산 수첩</span></div>
    {!state.loaded ? <p role="status">{state.loading?'자산 정보를 불러오는 중…':'부동산 자산을 확인하지 못했어요. 새로고침해 주세요.'}</p> : <>
    <dl className="estate-asset-stats"><div><dt>부동산 평가액</dt><dd>{fmt(totals.propertyValue)} <small>벨</small></dd></div><div><dt>받을 수익</dt><dd>{fmt(totals.claimable)} <small>벨</small></dd></div><div><dt>분당 순수익</dt><dd>{fmt(totals.perMinute)} <small>벨</small></dd></div><div><dt>보유 부동산</dt><dd>{state.mine.length}<small> / {state.owned?.maxProperties ?? 5}개</small></dd></div></dl>
    <div className="estate-capacity"><PropertyIcon name="car"/><div><b>차량 {fmt(cap?.usedSlots)}대</b><span>차고 {fmt(cap?.usedSlots)} / {fmt(cap?.providedSlots)}칸 사용</span></div></div>
    <div className="estate-income-stamp"><PropertyIcon name="coin" size={30}/><span>1분마다 차곡차곡<small>최대 24분 적립</small></span></div>
    <div className="estate-owned-heading"><h3>보유 공간</h3><span>{state.mine.length}개</span></div>
    <div className="estate-owned-shortlist">{state.mine.length ? state.mine.map(p=><button type="button" key={p.propertyId} onClick={()=>onPick(p.parcelId)}><span className={`estate-mini-icon kind-${p.propertyClass}`}><PropertyIcon name={classIcon(p)} size={20}/></span><span><b>{p.name}</b><small>{p.status==='ACTIVE'?'운영 중':'운영 중지'} · {fmt(p.claimableIncome)}벨 수익</small></span><PropertyIcon name="arrow" size={16}/></button>) : <p>첫 부동산을 만나 보세요.<br/>레이스에서 모은 벨로 시작해요.</p>}</div>
    <p className="estate-asset-note">분양가 기준 · 대출/차량 가치 제외</p>
    </>}
  </aside>;
}

export default function PropertyDashboard({ engine, player, onClose, parcelId = null }) {
  const [tab,setTab] = useState('list'), [filter,setFilter] = useState('ALL'), [selectedId,setSelectedId] = useState(parcelId);
  const [state,setState] = useState({loading:true,loaded:false,parcels:[],mine:[],owned:null});
  const [busy,setBusy] = useState(false), [message,setMessage] = useState(''), [operation,setOperation] = useState(null);
  const [market,setMarket] = useState(null), [marketLoading,setMarketLoading] = useState(false), [marketError,setMarketError] = useState(''), [revision,setRevision] = useState(0);
  const [moveTo,setMoveTo] = useState({}), [page,setPage] = useState(0), [pageSize,setPageSize] = useState(10);
  const [mobilePane,setMobilePane] = useState('model');
  const picker = useRef(null), inFlight = useRef(false);
  const [incomeSyncError,setIncomeSyncError] = useState(false);
  const reload = async () => { try { const fresh = await engine.loadHomes(); setState({loading:false,loaded:true,...fresh}); } catch(e) { setState(s=>({...s,loading:false})); setMessage(e.message || '부동산을 불러오지 못했어요. 새로고침해 주세요.'); } };
  useEffect(()=>{ let live=true; engine.loadHomes().then(fresh=>{if(live)setState({loading:false,loaded:true,...fresh});}).catch(e=>{if(live){setState(s=>({...s,loading:false}));setMessage(e.message || '부동산을 불러오지 못했어요.');}}); return()=>{live=false;}; },[engine]);
  // Refresh at the next server minute boundary. The browser never credits income.
  useEffect(()=>{
    if(!state.loaded || busy)return;
    const serverTime=Date.parse(state.owned?.serverTime);
    if(!Number.isFinite(serverTime))return;
    const waits=state.mine.filter(p=>p.status==='ACTIVE' && p.netIncomePerMinute>0 && p.claimableIncome<p.netIncomePerMinute*p.offlineCapMinutes)
      .map(p=>{const elapsed=Math.max(0,serverTime-Date.parse(p.incomeCalculatedAt));return 60000-elapsed%60000;}).filter(Number.isFinite);
    if(!waits.length)return;
    let live=true,timer;
    const update=async()=>{
      if(!live)return;
      if(document.hidden || inFlight.current){timer=setTimeout(update,15000);return;}
      try {const fresh=await engine.loadHomes();if(live&&!inFlight.current){setState({loading:false,loaded:true,...fresh});setIncomeSyncError(false);}}
      catch {if(live){setIncomeSyncError(true);timer=setTimeout(update,15000);}}
    };
    timer=setTimeout(update,Math.max(1000,Math.min(...waits)+150));
    return()=>{live=false;clearTimeout(timer);};
  },[engine,state,busy]);
  const act = async fn => {
    if(inFlight.current) return null;
    inFlight.current=true;setBusy(true);setMessage('');
    try { const r=await fn(); if(r?.fresh)setState({loading:false,loaded:true,...r.fresh});else if(r?.ok)await reload(); if(r?.ok===false)setMessage(r.message || '처리하지 못했어요. 다시 확인해 주세요.');setRevision(n=>n+1);return r; }
    catch(e){setMessage(e.message || '요청을 처리하지 못했어요. 다시 시도해 주세요.');return null;}
    finally{inFlight.current=false;setBusy(false);}
  };
  const mergedMine = state.mine.map(m=>({...state.parcels.find(p=>p.parcelId===m.parcelId),...m}));
  const items = (tab==='mine'?mergedMine:state.parcels).filter(p=>filter==='ALL'||p.propertyClass===filter);
  const selected = items.find(p=>p.parcelId===selectedId) || items[0];
  const own = selected && mergedMine.find(p=>p.parcelId===selected.parcelId);
  const property = own || selected;
  const pages = Math.max(1,Math.ceil(items.length/pageSize)), currentPage=Math.min(page,pages-1);
  const shown = items.slice(currentPage*pageSize,(currentPage+1)*pageSize);
  useEffect(()=>{setPage(0);},[tab,filter]);
  useEffect(()=>{const index=items.findIndex(p=>p.parcelId===selectedId);if(index>=0)setPage(Math.floor(index/pageSize));},[selectedId,tab,pageSize]);
  useEffect(()=>{
    const node=picker.current;if(!node)return;
    const resize=()=>{const columns=getComputedStyle(node).gridTemplateColumns.split(' ').filter(Boolean).length;setPageSize(Math.max(1,columns)*2);};
    const observer=new ResizeObserver(resize);observer.observe(node);resize();return()=>observer.disconnect();
  },[state.loading,tab]);
  useEffect(()=>{
    if(!selected?.parcelId){setMarket(null);setMarketLoading(false);setMarketError('');return;}
    let live=true;setMarket(null);setMarketLoading(true);setMarketError('');
    engine.homeMarket(selected.parcelId).then(r=>{if(live)setMarket(r);}).catch(e=>{if(live)setMarketError(e.message || '시세 기록을 불러오지 못했어요.');}).finally(()=>{if(live)setMarketLoading(false);});
    return()=>{live=false;};
  },[engine,selected?.parcelId,selected?.price,revision]);
  const pickOwned = id => {setTab('mine');setFilter('ALL');setSelectedId(id);setPage(0);};
  const buy = () => act(async()=>{const fresh=await engine.homeDetail(selected.parcelId);setOperation({kind:'buy',property:fresh});return null;});
  const confirmProperty = operation?.property;
  const short = confirmProperty ? Math.max(0,confirmProperty.price-player.coins) : 0;
  const canLoan = confirmProperty?.status==='AVAILABLE' && !(confirmProperty.requirements?.blockers || []).includes('PROPERTY_LIMIT_REACHED') && short>0 && short<=Math.floor(confirmProperty.price*.7);
  return <PropertyModal board label="서울섬 부동산 대시보드" onClose={onClose}>
    <div className={`estate-dashboard mobile-${mobilePane} mode-${tab}`}>
      <nav className="estate-sidebar" aria-label="부동산 메뉴"><span className="estate-brand" aria-label="서울섬"><PropertyIcon name="key" size={40}/></span>{NAV.map(([key,label,icon])=><button type="button" key={key} disabled={busy} aria-pressed={tab===key} onClick={()=>{setTab(key);setFilter('ALL');setMessage('');}}><PropertyIcon name={icon} size={38}/><span>{label}</span></button>)}<button type="button" className="estate-leave" onClick={onClose}><PropertyIcon name="close"/><span>돌아가기</span></button></nav>
      <header className="estate-header"><div><span>SEOUL ISLAND</span><h2>나의 부동산 수첩</h2></div><div className="estate-header-actions"><span>{player.nickname}님의 공간</span><button type="button" title="새로고침" aria-label="부동산 새로고침" disabled={busy} onClick={()=>act(async()=>{await reload();return null;})}><PropertyIcon name="refresh" size={20}/></button><button type="button" aria-label="부동산 닫기" onClick={onClose}><PropertyIcon name="close" size={20}/></button></div></header>
      <main className={`estate-workspace view-${tab}`}>
        {(tab==='list'||tab==='mine') && <nav className="estate-mobile-sections" aria-label="부동산 정보 보기">{[['model','3D 건물'],['market','시세'],['details','상세'],['assets','내 자산']].map(([key,label])=><button type="button" key={key} aria-pressed={mobilePane===key} onClick={()=>setMobilePane(key)}>{label}</button>)}</nav>}
        {state.loading ? <p className="estate-loading" role="status">나만의 공간을 찾고 있어요…</p> : tab==='visit' ? <section className="estate-utility estate-card"><PropertyVisit engine={engine} busy={busy} act={act}/></section> : tab==='garage' ? <section className="estate-utility estate-card"><div className="estate-card-heading"><h3>차량 관리</h3><span>차고를 골라 내 차를 옮겨 보세요</span></div>{!(state.owned?.vehicles || []).length && <p>보유한 차량이 없어요. 자동차 매장에서 첫 차를 만나 보세요.</p>}<div className="estate-vehicle-list">{(state.owned?.vehicles || []).map(v=>{const target=moveTo[v.vehicleAssetId]??(v.parkedPropertyId || '');return <div className="estate-vehicle" key={v.vehicleAssetId}><span className="estate-mini-icon"><PropertyIcon name="car"/></span><div><b>{v.templateCode || '내 차'}</b><small>{mergedMine.find(m=>m.propertyId===v.parkedPropertyId)?.name || '미배치'}</small></div><select aria-label={`${v.templateCode || '내 차'} 주차 위치`} value={target} disabled={busy} onChange={e=>setMoveTo(s=>({...s,[v.vehicleAssetId]:e.target.value}))}><option value="">미배치 (빼기)</option>{mergedMine.filter(m=>m.status==='ACTIVE'&&(m.occupancy<m.garageSlots||m.propertyId===v.parkedPropertyId)).map(m=><option key={m.propertyId} value={m.propertyId}>{m.name} ({m.occupancy}/{m.garageSlots})</option>)}</select><button type="button" className="estate-primary" disabled={busy||(target||null)===(v.parkedPropertyId||null)} onClick={()=>act(async()=>{const r=await engine.parkVehicle(v.vehicleAssetId,target||null,v.rowVersion);if(r?.ok)setMoveTo(s=>{const next={...s};delete next[v.vehicleAssetId];return next;});return r;})}>이동</button></div>;})}</div></section> : <>
          <div className="estate-top">
            <section className="estate-card estate-model" aria-label="선택한 부동산 3D 구조"><div className="estate-card-heading"><h3>나만의 공간, 미리 보기</h3><span className="estate-status">{STATUS[property?.status] || '선택 대기'}</span></div>{property ? <><PropertyPreview style={property.exteriorStyle || (property.developmentStage==='LAND'?'LAND':'HANOK')}/><div className="estate-model-label"><span className={`estate-mini-icon kind-${property.propertyClass}`}><PropertyIcon name={classIcon(property)} size={20}/></span><div><b>{property.name}</b><span>{property.district} · {property.classDisplayName || CLASSES[property.propertyClass]}</span></div></div></> : <p>표시할 부동산이 없어요.</p>}</section>
            <PriceChart market={market} loading={marketLoading} error={marketError} onRetry={()=>setRevision(n=>n+1)} price={property?.price}/>
          </div>
          <section className="estate-picker" aria-label={tab==='mine'?'내 부동산 목록':'부동산 매물'}><div className="estate-picker-heading"><h3>{tab==='mine'?'보유 부동산':'매물 둘러보기'} <span>{items.length}</span></h3><div><select aria-label="부동산 종류" value={filter} onChange={e=>setFilter(e.target.value)}>{Object.entries({ALL:'전체 종류',...CLASSES}).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>{pages>1 && <nav aria-label="부동산 페이지"><button type="button" disabled={currentPage===0} onClick={()=>setPage(currentPage-1)} aria-label="이전 부동산 페이지">‹</button><span aria-live="polite">{currentPage+1}/{pages}</span><button type="button" disabled={currentPage+1>=pages} onClick={()=>setPage(currentPage+1)} aria-label="다음 부동산 페이지">›</button></nav>}</div></div><div ref={picker} className="estate-picker-grid">{shown.map(p=><button type="button" key={p.parcelId} aria-pressed={p.parcelId===property?.parcelId} aria-label={`${p.name} 선택`} onClick={()=>setSelectedId(p.parcelId)}><PropertyIcon name={classIcon(p)} size={30}/><span><b>{p.name}</b><small>{fmt(p.price ?? p.purchasePrice)} 벨</small></span></button>)}{!items.length && <p>해당 부동산이 없어요. 다른 종류를 선택해 주세요.</p>}</div></section>
          <section className="estate-card estate-description" aria-label="부동산 상세 정보">{property ? <><div className="estate-card-heading"><h3>{property.name}</h3><span>{property.parcelCode || '서울섬 부동산'}</span></div><p>{property.developmentStage==='LAND'?'건물이 없는 토지예요. 구매 후 원하는 건물을 지을 수 있어요. 건축비는 별도이며 완공 전에는 차고와 수익이 없어요.':`${property.classDisplayName || CLASSES[property.propertyClass]} 건물이 포함된 부동산이에요. 입장해 꾸미고 친구를 초대하거나, 운영 수익을 모아 보세요.`}</p><dl className="estate-property-facts"><div><dt>건물 유무</dt><dd>{property.developmentStage==='LAND'?'빈 토지 · 건축 전':'건물 포함 · 완공'}</dd></div><div><dt>소재지</dt><dd>{property.district || '서울섬'}</dd></div><div><dt>소유자</dt><dd>{own ? player.nickname : market?.ownerName || property.ownerName || (property.status==='AVAILABLE'?'서울섬 분양소':'확인 중')}</dd></div><div><dt>임대인·계약</dt><dd>해당 없음 · 직접 소유</dd></div></dl><div className="estate-property-footer"><div className="estate-property-metrics"><span>차고 <b>{property.garageSlots}칸</b></span><span>순수익 <b>{fmt(property.netIncomePerMinute)}벨/분</b></span><span>유지비 <b>{fmt(property.maintenancePerMinute)}벨/분</b></span></div><div className="estate-actions">{own ? <><button type="button" className="estate-primary" disabled={busy||own.status!=='ACTIVE'} onClick={()=>own.developmentStage==='LAND'?setOperation({kind:'details',property:own}):act(()=>engine.enterHome(own.spaceId))}>{own.developmentStage==='LAND'?'건축 설계':'들어가기'}</button>{own.developmentStage!=='LAND' && <button type="button" disabled={busy||own.status!=='ACTIVE'} onClick={()=>setOperation({kind:'details',property:own})}>운영·친구 초대</button>}<button type="button" className="estate-claim" data-ready={own.claimableIncome>0} disabled={busy||!(own.claimableIncome>0)} onClick={()=>act(async()=>{const r=await engine.claimHomeIncome(own.propertyId);if(r?.ok)setMessage(r.claimedIncome>0?`${fmt(r.claimedIncome)}벨 수익을 받았어요!`:"아직 받을 수익이 없어요. 1분마다 쌓여요.");return r;})}><PropertyIcon name="coin" size={24}/>수익 받기 {fmt(own.claimableIncome)}</button><button type="button" disabled={busy} onClick={()=>setOperation({kind:'sell',property:own})}>판매 조건</button></> : <button type="button" className="estate-primary" disabled={busy||property.status!=='AVAILABLE'} onClick={buy}>{property.status==='AVAILABLE'?`${fmt(property.price)}벨 · 구매하기`:STATUS[property.status]}</button>}</div></div></> : <p>매물을 선택하면 상세 정보가 표시돼요.</p>}</section>
        </>}
      </main>
      <Assets player={player} state={state} onPick={pickOwned}/>
      {incomeSyncError && !message && <output className="estate-notice" role="status">수익 갱신을 기다리고 있어요. 연결되면 다시 확인해요.</output>}
      {message && <output key={message} className="estate-notice" role="status" aria-live="polite"><PropertyIcon name="key" size={32}/>{message}<button type="button" aria-label="안내 닫기" onClick={()=>setMessage('')}>×</button></output>}
    </div>
    {operation && <PropertyModal label={operation.kind==='details'?'부동산 운영':operation.kind==='sell'?'부동산 판매 확인':'부동산 구매 확인'} onClose={()=>setOperation(null)}>{operation.kind==='details'?<PropertyDetails property={mergedMine.find(p=>p.propertyId===confirmProperty.propertyId)||confirmProperty} engine={engine} coins={player.coins} busy={busy} act={act} onClose={()=>setOperation(null)} showPreview={false}/> : <><h3>{confirmProperty.name} {operation.kind==='sell'?'판매 조건':'구매 확인'}</h3>{operation.kind==='sell'?<><p>매입 기준 {fmt(confirmProperty.sellQuote?.gross)} − 수수료 {fmt(confirmProperty.sellQuote?.fee)} = <b>{fmt(confirmProperty.sellQuote?.payout)}벨</b></p><p>남은 수익 {fmt(confirmProperty.claimableIncome)}벨도 함께 정산해요.</p>{(confirmProperty.sellBlockers||[]).map(b=><p key={b.code}>{blockerText(b)}</p>)}</> : <><p>현재 분양가 <b>{fmt(confirmProperty.price)}벨</b> · 내 잔액 {fmt(player.coins)}벨</p>{confirmProperty.developmentStage==='LAND'&&<p>빈 토지예요. 건축비는 별도로 필요해요.</p>}{(confirmProperty.requirements?.blockers||[]).includes('PROPERTY_LIMIT_REACHED')&&<p>부동산은 5개까지 보유할 수 있어요.</p>}{short>0&&<p>부족한 금액 {fmt(short)}벨{canLoan?'을 빌려 구매할 수 있어요. 하루 이자 1%, 14일 안에 서울섬 은행에서 갚아야 해요. 미상환 시 7일 뒤 압류돼요.':'이 필요해요.'}</p>}</>}{message&&<p role="alert">{message}</p>}<div className="property-buttons"><button type="button" className="btn" disabled={busy} onClick={()=>setOperation(null)}>취소</button><button type="button" className="btn green" disabled={busy||(operation.kind==='sell'?!confirmProperty.canSell:confirmProperty.status!=='AVAILABLE'||(confirmProperty.requirements?.blockers||[]).includes('PROPERTY_LIMIT_REACHED')||(short>0&&!canLoan))} onClick={()=>act(async()=>{const r=await (operation.kind==='sell'?engine.sellHome(confirmProperty.propertyId):canLoan?engine.buyHomeWithLoan(confirmProperty.parcelId,short):engine.buyHome(confirmProperty.parcelId));if(r?.ok){setOperation(null);setMessage(operation.kind==='sell'?`${fmt(r.payout)}벨에 판매했어요.`:'새 공간을 마련했어요!');}return r;})}>{operation.kind==='sell'?'판매 확정':canLoan?`${fmt(short)}벨 빌려서 사기`:'구매 확정'}</button></div></>}</PropertyModal>}
  </PropertyModal>;
}
