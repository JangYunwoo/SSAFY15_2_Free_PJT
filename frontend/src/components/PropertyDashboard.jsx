import { useEffect, useMemo, useRef, useState } from 'react';
import { PropertyModal, PropertyPreview } from './PropertyExperience.jsx';
import PropertyIntroduction from './PropertyIntroduction.jsx';
import { blockerText } from '../game/housing.js';
import { isBrowsableProperty, marketSeries, PROPERTY_CATEGORIES, propertyAssets, quoteChange } from '../game/propertyDashboard.js';
import apartmentArt from '../assets/property/apartment.svg';
import officetelArt from '../assets/property/officetel.svg';
import farmlandArt from '../assets/property/farm-island.svg';
import homeArt from '../assets/property/home.svg';
import coinArt from '../assets/property/coin.svg';
import keyArt from '../assets/property/key.svg';
import '../styles/property-dashboard.css';

const fmt = n => Number(n || 0).toLocaleString('ko-KR');
const STICKERS = { officetel:officetelArt, farmland:farmlandArt, apartment:apartmentArt, home:homeArt, wallet:coinArt, coin:coinArt, key:keyArt };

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
const classIcon = p => p.propertyClass==='OFFICETEL'?'officetel':p.propertyClass==='FARM'?'farmland':p.propertyClass==='APARTMENT'?'apartment':'home';
const saleBlocker = b => ['PROPERTY_HAS_VEHICLES','VEHICLE_CAPACITY_EXCEEDED'].includes(b.code) ? '현재 이 부동산은 판매할 수 없는 상태예요.' : blockerText(b);

function PriceChart({ market, loading, error, onRetry, price }) {
  const chartHost=useRef(null);
  const [chartSize,setChartSize]=useState({width:480,height:240});
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect;
      if(width>0&&height>0)setChartSize({width,height});
    });
    observer.observe(chartHost.current);
    return()=>observer.disconnect();
  },[]);
  const [hours,setHours] = useState(24);
  const series = useMemo(() => marketSeries(market,hours), [market,hours]);
  const changes = series.slice(1).filter((p,i)=>p.price!==series[i].price).length;
  const change = quoteChange(series), values = series.map(p => p.price);
  const low = Math.min(...values), high = Math.max(...values);
  const pad = Math.max((high-low)*.2, (price || 1)*.04, 1);
  const min = low-pad, max = high+pad;
  const first = series[0]?.time || 0, span = Math.max(1,(series.at(-1)?.time || first)-first);
  const left=Math.max(58,fmt(Math.round(max)).length*8+12),right=chartSize.width-12;
  const top=14,bottom=Math.max(top+1,chartSize.height-30);
  const point = p => ({x:left+(p.time-first)/span*(right-left),y:bottom-(p.price-min)/(max-min)*(bottom-top)});
  const points = series.map(point);
  const path = points.map((p,i) => i ? `H${p.x}V${p.y}` : `M${p.x},${p.y}`).join(' ');
  return <section className="estate-card estate-market" aria-label="부동산 시세 흐름">
    <div className="estate-card-heading"><h3>시세 흐름</h3><div className="estate-range" aria-label="시세 조회 기간">{[[1,'1시간'],[24,'하루'],[0,'전체']].map(([n,label]) => <button type="button" key={n} aria-pressed={hours===n} onClick={() => setHours(n)}>{label}</button>)}</div></div>
    <div className="estate-quote"><strong>{market?.currentPrice != null || price != null ? fmt(market?.currentPrice ?? price) : '—'} <small>벨</small></strong>{series.length > 0 && <span className={change < 0 ? 'estate-down' : 'estate-up'}>{change > 0 ? '+' : ''}{change.toFixed(1)}%</span>}</div>
    <div ref={chartHost} className="estate-chart-frame">{loading ? <p className="estate-chart-message" role="status">시세 기록을 불러오고 있어요…</p> : error ? <div className="estate-chart-message" role="alert">{error}<button type="button" onClick={onRetry}>다시 불러오기</button></div> : !series.length ? <p className="estate-chart-message">아직 기록된 시세가 없어요.</p> : <svg className="estate-chart" viewBox={`0 0 ${chartSize.width} ${chartSize.height}`} role="img" aria-label={`관측 기간 시작 ${fmt(series[0].price)}벨, 현재 ${fmt(series.at(-1).price)}벨, 변동 ${change.toFixed(1)}퍼센트`}>
      {[top,(top+bottom)/2,bottom].map((y,i)=><g key={y}><line x1={left} x2={right} y1={y} y2={y} stroke="var(--line)" strokeDasharray="3 4"/><text x={left-10} y={y+4} textAnchor="end">{fmt(Math.round(max-(max-min)*i/2))}</text></g>)}
      {points.length > 1 && <path d={`${path} V${bottom} H${left} Z`} fill="var(--estate-chart-fill)"/>}<path d={path} stroke="var(--greenDk)" strokeWidth="2.5" fill="none"/>
      {points.length > 0 && <circle cx={points.at(-1).x} cy={points.at(-1).y} r="4" fill="var(--greenDk)" stroke="var(--panel)" strokeWidth="2"/>}
      <text x={left} y={chartSize.height-5}>{new Date(first).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}</text><text x={right} y={chartSize.height-5} textAnchor="end">현재</text>
    </svg>}</div>
    <p className="estate-chart-caption">{series.length > 0 && `${new Date(first).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}–현재 · `}{!market ? '분양가가 바뀐 기록만 표시해요.' : market.history?.length > 1 ? `기간 내 가격 변경 ${changes}회 · 최근 120개 기록` : market.history?.length ? '기록 시작 · 가격 변경 시 기록돼요' : '기록된 가격이 없어요.'}</p>
  </section>;
}

function Assets({player,state,onPick}) {
  const totals=propertyAssets(state.mine,state.parcels), listed=state.mine.filter(isBrowsableProperty);
  return <aside className="estate-assets" aria-label="내 자산 정보">
    <div className="estate-balance"><div><PropertyIcon name="wallet" size={36}/><span>내 자산 · 보유 벨</span></div><strong>{fmt(player.coins)}<small> 벨</small></strong><span>{player.nickname}님의 자산 수첩</span></div>
    {!state.loaded?<p role="status">{state.loading?'자산 정보를 불러오는 중…':'자산을 확인하지 못했어요. 새로고침해 주세요.'}</p>:<>
      <dl className="estate-asset-stats"><div><dt>부동산 평가액</dt><dd>{fmt(totals.propertyValue)} <small>벨</small></dd></div><div><dt>받을 수익</dt><dd>{fmt(totals.claimable)} <small>벨</small></dd></div><div><dt>분당 순수익</dt><dd>{fmt(totals.perMinute)} <small>벨</small></dd></div><div><dt>보유 부동산</dt><dd>{state.owned?.heldProperties ?? state.mine.filter(p=>!['SHOP','FARM'].includes(p.propertyClass)).length}<small> / {state.owned?.maxProperties ?? 5}개</small></dd></div></dl>
      <p className="estate-holding-note">농장섬은 5개 보유 제한에서 제외돼요.</p><div className="estate-income-stamp"><PropertyIcon name="coin" size={30}/><span>1분마다 차곡차곡<small>최대 24분 적립</small></span></div>
      <div className="estate-owned-heading"><h3>나의 부동산</h3><span>{listed.length}개</span></div>
      <div className="estate-owned-shortlist">{listed.length?listed.map(p=><button type="button" key={p.propertyId} onClick={()=>onPick(p.parcelId)}><PropertyIcon name={classIcon(p)} size={28}/><span><b>{p.name}</b><small>{p.status==='ACTIVE'?'운영 중':'운영 중지'} · {fmt(p.claimableIncome)}벨 수익</small></span><PropertyIcon name="arrow" size={16}/></button>):<p>첫 공간을 마련해 보세요.<br/>건물을 눌러 미리 볼 수 있어요.</p>}</div>
      <p className="estate-asset-note">평가액은 분양가 기준 · 대출 제외</p>
    </>}
  </aside>;
}

// details: 주거 세대 문 앞 [분양 안내 보기]처럼 그 매물 상세(구매하기)를 바로 열기
export default function PropertyDashboard({engine,player,onClose,parcelId=null,details=false}) {
  const [filter,setFilter]=useState('ALL'),[selectedId,setSelectedId]=useState(parcelId);
  const [state,setState]=useState({loading:true,loaded:false,parcels:[],mine:[],owned:null});
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[operation,setOperation]=useState(parcelId&&details?{kind:'details',parcelId}:null);
  const [market,setMarket]=useState(null),[marketLoading,setMarketLoading]=useState(false),[marketError,setMarketError]=useState(''),[revision,setRevision]=useState(0);
  const [page,setPage]=useState(0),[pageSize,setPageSize]=useState(10),[mobilePane,setMobilePane]=useState('model');
  const [incomeSyncError,setIncomeSyncError]=useState(false);
  const picker=useRef(null),inFlight=useRef(false);
  const adopt=fresh=>{setState({loading:false,loaded:true,...fresh});setIncomeSyncError(false);};
  const reload=async()=>adopt(await engine.loadHomes());
  useEffect(()=>{
    let live=true;
    engine.loadHomes().then(fresh=>{if(live)adopt(fresh);}).catch(e=>{if(live){setState(s=>({...s,loading:false}));setMessage(e.message || '부동산을 불러오지 못했어요. 새로고침해 주세요.');}});
    return()=>{live=false;};
  },[engine]);
  // Only the server credits income; refresh when the next full minute completes.
  useEffect(()=>{
    if(!state.loaded||busy)return;
    const serverTime=Date.parse(state.owned?.serverTime);
    if(!Number.isFinite(serverTime))return;
    const waits=state.mine.filter(p=>p.status==='ACTIVE'&&p.netIncomePerMinute>0&&p.claimableIncome<p.netIncomePerMinute*p.offlineCapMinutes)
      .map(p=>60000-Math.max(0,serverTime-Date.parse(p.incomeCalculatedAt))%60000).filter(Number.isFinite);
    if(!waits.length)return;
    let live=true,timer;
    const update=async()=>{
      if(!live)return;
      if(document.hidden||inFlight.current){timer=setTimeout(update,15000);return;}
      try{const fresh=await engine.loadHomes();if(live&&!inFlight.current)adopt(fresh);}
      catch{if(live){setIncomeSyncError(true);timer=setTimeout(update,15000);}}
    };
    timer=setTimeout(update,Math.max(1000,Math.min(...waits)+150));
    return()=>{live=false;clearTimeout(timer);};
  },[engine,state,busy]);
  const act=async fn=>{
    if(inFlight.current)return null;
    inFlight.current=true;setBusy(true);setMessage('');
    try{const r=await fn();if(r?.fresh)adopt(r.fresh);else if(r?.ok)await reload();if(r?.ok===false)setMessage(r.message||'처리하지 못했어요. 다시 확인해 주세요.');setRevision(n=>n+1);return r;}
    catch(e){setMessage(e.message||'요청을 처리하지 못했어요. 다시 시도해 주세요.');return null;}
    finally{inFlight.current=false;setBusy(false);}
  };
  const allBuildings=[...new Map([...state.parcels,...state.mine.map(m=>({...state.parcels.find(p=>p.parcelId===m.parcelId),...m}))].map(p=>[p.parcelId,p])).values()].filter(isBrowsableProperty);
  const items=allBuildings.filter(p=>filter==='ALL'||p.propertyClass===filter);
  const property=items.find(p=>p.parcelId===selectedId)||items[0];
  const pages=Math.max(1,Math.ceil(items.length/pageSize)),currentPage=Math.min(page,pages-1),shown=items.slice(currentPage*pageSize,(currentPage+1)*pageSize);
  const selectProperty=id=>{setSelectedId(id);setMessage('');setMobilePane('model');};
  const openProperty=id=>{selectProperty(id);setOperation({kind:'details',parcelId:id});};
  useEffect(()=>{setPage(0);},[filter]);
  useEffect(()=>{const index=items.findIndex(p=>p.parcelId===selectedId);if(index>=0)setPage(Math.floor(index/pageSize));},[selectedId,filter,pageSize]);
  useEffect(()=>{
    const node=picker.current;if(!node)return;
    const resize=()=>{const columns=getComputedStyle(node).gridTemplateColumns.split(' ').filter(Boolean).length;setPageSize(Math.max(1,columns)*2);};
    const observer=new ResizeObserver(resize);observer.observe(node);resize();return()=>observer.disconnect();
  },[state.loading]);
  useEffect(()=>{
    if(!property?.parcelId){setMarket(null);setMarketLoading(false);setMarketError('');return;}
    let live=true;setMarket(null);setMarketLoading(true);setMarketError('');
    engine.homeMarket(property.parcelId).then(r=>{if(live)setMarket(r);}).catch(e=>{if(live)setMarketError(e.message||'시세 기록을 불러오지 못했어요.');}).finally(()=>{if(live)setMarketLoading(false);});
    return()=>{live=false;};
  },[engine,property?.parcelId,property?.price,revision]);
  const introProperty=operation?.kind==='details'?allBuildings.find(p=>p.parcelId===operation.parcelId):null;
  const confirmProperty=operation?.property,short=confirmProperty?Math.max(0,confirmProperty.price-player.coins):0;
  const limitReached=confirmProperty?.requirements?.blockers?.includes('PROPERTY_LIMIT_REACHED');
  const canLoan=confirmProperty?.status==='AVAILABLE'&&!limitReached&&short>0&&short<=Math.floor(confirmProperty.price*.7);
  const closeOperation=()=>{if(!busy){setOperation(null);setMessage('');}};
  const showPurchase=p=>act(async()=>{const fresh=await engine.homeDetail(p.parcelId);if(!isBrowsableProperty(fresh)){setMessage('지금은 선택할 수 없는 부동산이에요. 새로고침해 주세요.');return null;}setState(s=>({...s,parcels:s.parcels.map(p=>p.parcelId===fresh.parcelId?{...p,...fresh}:p)}));setOperation({kind:'buy',property:fresh});return null;});
  const confirmTrade=()=>act(async()=>{
    const selling=operation.kind==='sell';
    const r=await(selling?engine.sellHome(confirmProperty.propertyId):canLoan?engine.buyHomeWithLoan(confirmProperty.parcelId,short):engine.buyHome(confirmProperty.parcelId));
    if(r?.ok){setOperation(selling?null:{kind:'details',parcelId:confirmProperty.parcelId});setMessage(selling?`${fmt(r.payout)}벨에 판매했어요.`:'새 공간을 마련했어요!');}return r;
  });
  return <PropertyModal board label="서울섬 부동산" onClose={onClose}>
    <div className={`estate-dashboard mobile-${mobilePane}`}>
      <nav className="estate-sidebar" aria-label="부동산 메뉴"><button type="button" aria-current="page" onClick={()=>{setFilter('ALL');setMobilePane('model');setPage(0);}}><PropertyIcon name="home" size={38}/><span>부동산</span></button><button type="button" className="estate-leave" onClick={onClose}><PropertyIcon name="close"/><span>돌아가기</span></button></nav>
      <header className="estate-header"><div><h2>나의 부동산 수첩</h2></div><div className="estate-header-actions"><span>{player.nickname}님의 공간</span><button type="button" aria-label="부동산 새로고침" disabled={busy} onClick={()=>act(async()=>{await reload();return null;})}><PropertyIcon name="refresh" size={20}/></button><button type="button" aria-label="부동산 닫기" onClick={onClose}><PropertyIcon name="close" size={20}/></button></div></header>
      <main className="estate-workspace">
        <nav className="estate-mobile-sections" aria-label="부동산 정보 보기">{[['model','3D 미리보기'],['market','시세'],['assets','내 자산']].map(([key,label])=><button type="button" key={key} aria-pressed={mobilePane===key} onClick={()=>setMobilePane(key)}>{label}</button>)}</nav>
        {state.loading?<p className="estate-loading" role="status">나만의 공간을 찾고 있어요…</p>:<>
          <div className="estate-top"><section className="estate-card estate-model" aria-label="선택한 부동산 3D 구조"><div className="estate-card-heading"><h3>나만의 공간, 미리 보기</h3><span className="estate-status">{property?.propertyId?'내 소유':property?.status==='AVAILABLE'?'분양 중':'선택 대기'}</span></div>{property?<><PropertyPreview style={property.exteriorStyle||'HANOK'}/><div className="estate-model-label"><div><b>{property.name}</b><span>{property.district} · {PROPERTY_CATEGORIES[property.propertyClass]}</span></div></div></>:<p>표시할 부동산이 없어요. 다른 종류를 선택해 주세요.</p>}</section><PriceChart market={market} loading={marketLoading} error={marketError} onRetry={()=>setRevision(n=>n+1)} price={property?.price??property?.purchasePrice}/></div>
          <section className="estate-picker" aria-label="부동산 목록"><div className="estate-picker-heading"><h3>부동산 둘러보기 <span>{items.length}</span></h3><div><select aria-label="부동산 종류" value={filter} onChange={e=>setFilter(e.target.value)}>{Object.entries({ALL:'전체 종류',...PROPERTY_CATEGORIES}).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>{pages>1&&<nav aria-label="부동산 페이지"><button type="button" disabled={currentPage===0} onClick={()=>setPage(currentPage-1)} aria-label="이전 부동산 페이지">‹</button><span>{currentPage+1}/{pages}</span><button type="button" disabled={currentPage+1>=pages} onClick={()=>setPage(currentPage+1)} aria-label="다음 부동산 페이지">›</button></nav>}</div></div><div ref={picker} className="estate-picker-grid">
              {shown.map(p=><div className="estate-picker-item" key={p.parcelId}>
                <button type="button" className="estate-picker-select" aria-pressed={p.parcelId===property?.parcelId} aria-label={`${p.name} 선택`} onClick={()=>selectProperty(p.parcelId)}>
                  <PropertyIcon name={classIcon(p)} size={36}/>
                  <span><b>{p.name}</b><small>{fmt(p.price??p.purchasePrice)} 벨</small><em>{p.propertyId?'내 소유':PROPERTY_CATEGORIES[p.propertyClass]}</em></span>
                </button>
                <button type="button" className="estate-picker-more" aria-label={`${p.name} 상세 보기`} aria-haspopup="dialog" onClick={()=>openProperty(p.parcelId)}><span aria-hidden="true">＋</span></button>
              </div>)}
              {state.loaded&&Array.from({length:Math.max(0,pageSize-shown.length)},(_,index)=><div key={`empty-${currentPage}-${index}`} className="estate-picker-placeholder" aria-hidden="true"/>)}
              {!items.length&&<p className="estate-picker-empty-message">해당 부동산이 없어요. 다른 종류를 선택해 주세요.</p>}
            </div></section>
        </>}
      </main>
      <Assets player={player} state={state} onPick={id=>{setFilter('ALL');selectProperty(id);}}/>
      {!operation&&(message||incomeSyncError)&&<output key={message} className="estate-notice" role="status"><PropertyIcon name="key" size={28}/>{message||'수익 갱신을 기다리고 있어요. 연결되면 다시 확인해요.'}<button type="button" aria-label="안내 닫기" onClick={()=>{setMessage('');setIncomeSyncError(false);}}>×</button></output>}
    </div>
    {introProperty&&<PropertyModal className="estate-intro-dialog" label={`${introProperty.name} 부동산 소개`} onClose={closeOperation}><PropertyIntroduction property={introProperty} ownerName={introProperty.propertyId?player.nickname:introProperty.ownerName||'서울섬 분양소'} busy={busy} message={message} onClose={closeOperation}>
      {introProperty.propertyId?<>{introProperty.propertyClass==='FARM'&&<button type="button" className="estate-intro-primary" disabled={busy||introProperty.status!=='ACTIVE'} onClick={()=>{onClose();engine.openPhone('farm');}}>농장 관리</button>}{introProperty.propertyClass!=='FARM'&&<button type="button" className="estate-intro-primary" disabled={busy||introProperty.status!=='ACTIVE'} onClick={()=>act(()=>engine.enterHome(introProperty.spaceId))}>입장하기</button>}<button type="button" disabled={busy||introProperty.status!=='ACTIVE'||!(introProperty.claimableIncome>0)} onClick={()=>act(async()=>{const r=await engine.claimHomeIncome(introProperty.propertyId);if(r?.ok)setMessage(r.claimedIncome>0?`${fmt(r.claimedIncome)}벨 수익을 받았어요!`:'아직 받을 수익이 없어요. 1분마다 쌓여요.');return r;})}>수익 받기 {fmt(introProperty.claimableIncome)}</button><button type="button" disabled={busy} onClick={()=>{setMessage('');setOperation({kind:'sell',property:introProperty});}}>판매 조건</button></>:<button type="button" className="estate-intro-primary" disabled={busy||introProperty.status!=='AVAILABLE'} onClick={()=>showPurchase(introProperty)}>{introProperty.status==='AVAILABLE'?'구매하기':introProperty.status==='UNAVAILABLE'?'분양 중지':'다른 주민 소유'}</button>}
    </PropertyIntroduction></PropertyModal>}
    {confirmProperty&&<PropertyModal className="estate-trade-dialog" label={operation.kind==='sell'?'부동산 판매 확인':'부동산 구매 확인'} onClose={closeOperation}>
      <header className="estate-trade-heading"><PropertyIcon name="key" size={44}/><div><span>{operation.kind==='sell'?'판매 전 확인해 주세요':'새 공간을 마련할까요?'}</span><h2>{confirmProperty.name}</h2></div></header>
      {operation.kind==='sell'?<><dl className="estate-trade-summary"><div><dt>매입 기준</dt><dd>{fmt(confirmProperty.sellQuote?.gross)}벨</dd></div><div><dt>판매 수수료</dt><dd>−{fmt(confirmProperty.sellQuote?.fee)}벨</dd></div><div><dt>최종 판매 금액</dt><dd>{fmt(confirmProperty.sellQuote?.payout)}벨</dd></div></dl><p>남은 수익 {fmt(confirmProperty.claimableIncome)}벨도 함께 정산해요.</p>{confirmProperty.propertyClass==='FARM'&&<p role="note">농장섬을 팔면 재배 중인 작물과 확장한 농사 칸의 이용이 끝나요. 작물·확장 비용은 판매 대금에 포함되지 않으니 수확 후 판매해 주세요.</p>}{(confirmProperty.sellBlockers||[]).map(b=><p key={b.code}>{saleBlocker(b)}</p>)}</>:<><dl className="estate-trade-summary"><div><dt>현재 분양가</dt><dd>{fmt(confirmProperty.price)}벨</dd></div><div><dt>내 잔액</dt><dd>{fmt(player.coins)}벨</dd></div></dl>{confirmProperty.status!=='AVAILABLE'&&<p>지금은 구매할 수 없는 부동산이에요. 소개로 돌아가 현재 상태를 확인해 주세요.</p>}{limitReached&&<p>농장섬을 제외한 부동산은 5개까지 보유할 수 있어요.</p>}{short>0&&<p>부족한 금액 {fmt(short)}벨{canLoan?'을 빌려 구매할 수 있어요. 하루 이자 1%, 14일 안에 서울섬 은행에서 갚아야 해요. 미상환 시 7일 뒤 압류돼요.':'이 필요해요.'}</p>}</>}
      {message&&<p role="alert">{message}</p>}<div className="estate-trade-actions"><button type="button" disabled={busy} onClick={()=>{setMessage('');setOperation({kind:'details',parcelId:confirmProperty.parcelId});}}>소개로 돌아가기</button><button type="button" className="estate-intro-primary" disabled={busy||(operation.kind==='sell'?!confirmProperty.canSell:confirmProperty.status!=='AVAILABLE'||limitReached||(short>0&&!canLoan))} onClick={confirmTrade}>{busy?'처리 중…':operation.kind==='sell'?'판매 확정':canLoan?`${fmt(short)}벨 빌려서 사기`:'구매 확정'}</button></div>
    </PropertyModal>}
  </PropertyModal>;
}
