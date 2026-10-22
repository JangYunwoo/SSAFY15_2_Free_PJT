import { useUi } from '../game/ui.js';
import '../styles/owned-homes-map.css';

export default function OwnedHomesMap({engine}) {
  const homes=useUi(s=>s.ownedMapHomes)||[];
  if(!homes.length)return null;
  return <section className="map-owned-homes" aria-label="지도에 표시된 내 부동산">
    <div className="map-owned-heading"><b><span aria-hidden="true">⌂</span> 내 집 · {homes.length}</b><span>초록 집 표시가 내 소유예요</span></div>
    <div className="map-owned-list">{homes.map(home=><button key={home.id} type="button" disabled={!home.placed}
      aria-label={`${home.name}${home.placed?' 지도에서 찾기':' · 위치 미정'}`} onClick={()=>engine.focusMapPlace(home.id)}>
      <span>{home.name}</span><small>{home.placed?'지도에서 찾기':'위치 미정'}</small>
    </button>)}</div>
  </section>;
}
