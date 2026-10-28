import { onGangwonIsland } from './seoulMap.js';
import { onFarmIsland, FARM_PIER, FARM_TOWER_DOOR } from './farmIsland.js';
import { islandPierLayout } from './islandPier.js';
import { homeDoor } from './homeSites.js';
import { PROPERTY_LOT_BY_CODE, propertyLotDoor } from '../data/propertyLots.js';
import { RESIDENCE_UNIT_BY_CODE, RESIDENCE_BY_CODE, residenceDoor } from '../data/residences.js';

export function propertyCabPlaces(properties) {
  const towerLot=p=>String(p.parcelCode||'').startsWith('FARMTOWER-'); // 농장 빌딩 텃밭 → 빌딩 출입구 앞
  return (properties || []).filter(p=>p.status==='ACTIVE'&&['HOME','APARTMENT','OFFICETEL','FARM'].includes(p.propertyClass)&&(p.propertyClass!=='FARM'||p.parcelCode==='FARMISLAND'||towerLot(p))).map(p=>{
    // 송파 주거 단지 세대는 propertyLots 가 아니라 residences.js 의 건물 출입구 (지도 배지 ownedPropertyMap 과 같은 자리)
    const lot=PROPERTY_LOT_BY_CODE.get(p.parcelCode),unit=RESIDENCE_UNIT_BY_CODE.get(p.parcelCode),building=unit&&RESIDENCE_BY_CODE.get(unit.building);
    const home=p.homeSite&&p.placement&&homeDoor(p.placement.x,p.placement.z,p.placement.rot); // 배치형 단독주택: 놓은 자리 문 앞 (안 놓았으면 unplaced)
    const door=p.homeSite?(home&&{x:home.retX,z:home.retZ}):towerLot(p)?{x:FARM_TOWER_DOOR.x,z:FARM_TOWER_DOOR.retZ}:p.parcelCode==='FARMISLAND'?{x:islandPierLayout(FARM_PIER).land[0],z:islandPierLayout(FARM_PIER).land[1]}:lot?propertyLotDoor(lot):building?residenceDoor(building):null;
    return {cat:'내 부동산',name:p.name,parcelId:p.parcelId,parcelCode:p.parcelCode,free:true,unplaced:!door,x:door?.x??null,z:door?.z??null};
  });
}

export function cabPlacesForProperties(world,{mine=[],parcels=[]}) {
  const owned=propertyCabPlaces(mine),ownCodes=new Set(owned.map(p=>p.parcelCode));
  return [...cabPlaces(world).filter(d=>!ownCodes.has(d.parcelCode)).map(d=>d.parcelCode?
    {...d,name:parcels.find(p=>p.parcelCode===d.parcelCode)?.name||d.name}:d),...owned];
}

export function cabPlaces(world) {
  const out = [];
  for (const p of world.landmarkPins) out.push({ cat: '명소', name: p.name, x: p.x, z: p.z, ...(p.id?.startsWith('property-')?{parcelCode:p.id.slice(9)}:{}) });
  for (const it of world.interactables) if (it.kind === 'minigame') out.push({ cat: '놀이', name: it.title || it.label, x: it.ret?.[0] ?? it.x, z: it.ret?.[1] ?? it.z });
  for (const s of world.stations || []) out.push({ cat: '지하철', name: `${s.name}역`, x: s.exit[0], z: s.exit[1] });
  for (const p of world.piers || []) out.push({ cat: '수상택시', name: `${p.name} 선착장`, x: p.land[0], z: p.land[1] });
  // 도로 택시의 순간 이동 목록에서만 섬(강원 아일랜드 · 농장섬)을 숨긴다. 수상택시 선착장과 운항은 유지한다.
  return out.filter((place) => !onGangwonIsland(place.x, place.z) && !onFarmIsland(place.x, place.z));
}
