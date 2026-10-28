import { PROPERTY_LOT_BY_CODE, propertyLotDoor } from '../data/propertyLots.js';
import { RESIDENCE_UNIT_BY_CODE, RESIDENCE_BY_CODE, residenceDoor } from '../data/residences.js';
import { FARM_PIER } from './farmIsland.js';
import { islandPierLayout } from './islandPier.js';
import { homeDoor } from './homeSites.js';

// Only server-confirmed ownership gets a badge. Never invent a location for an unplaced house.
// mine: 내 부동산 목록 — 배치형 단독주택(homeSite)은 매물 목록에 없어서 여기서 놓은 자리(문 앞)로 표시
export function ownedPropertyMapPlaces(parcels = [], mine = []) {
  return [...parcels.filter(p => p.status === 'MINE' && ['HOME','APARTMENT','OFFICETEL','FARM'].includes(p.propertyClass)
    && (p.propertyClass !== 'FARM' || p.parcelCode === 'FARMISLAND')).map(p => {
    const lot=PROPERTY_LOT_BY_CODE.get(p.parcelCode);
    const unit=RESIDENCE_UNIT_BY_CODE.get(p.parcelCode),building=unit&&RESIDENCE_BY_CODE.get(unit.building);
    const point=p.parcelCode==='FARMISLAND'
      ? {x:islandPierLayout(FARM_PIER).land[0],z:islandPierLayout(FARM_PIER).land[1]}
      : lot ? propertyLotDoor(lot) : building ? residenceDoor(building) : null;
    return {id:`owned-property:${p.parcelCode}`,parcelCode:p.parcelCode,name:p.name,
      cat:p.propertyClass==='FARM'?'내 농장섬':'내 집',aliases:['내 집','내 부동산'],
      buildingCode:building?.code,buildingName:building?.name,placed:!!point,x:point?.x??null,z:point?.z??null};
  }), ...mine.filter(m => m.homeSite && !m.releasedAt).map(m => {
    const p=m.placement,door=p&&homeDoor(p.x,p.z,p.rot);
    return {id:`owned-property:${m.parcelCode}`,parcelCode:m.parcelCode,name:m.name,cat:'내 집',aliases:['내 집','내 부동산'],
      placed:!!door,x:door?.retX??null,z:door?.retZ??null};
  })];
}

export function mapPlacesWithOwnedHomes(places, homes) {
  const located=homes.filter(p=>p.placed);
  const codes=new Set(located.map(p=>p.parcelCode));
  const buildings=new Set(located.map(p=>p.buildingCode).filter(Boolean));
  return [...located,...places.filter(p=>!codes.has(p.parcelCode)&&!buildings.has(p.buildingCode))];
}

export function drawOwnedPropertyMapMarkers(ctx,homes,{sx,sy,width,height,dpr,big,label}) {
  const groups=new Map();
  for(const home of homes.filter(p=>p.placed)) {
    const key=`${home.x}:${home.z}`,group=groups.get(key);
    if(group)group.count++;else groups.set(key,{...home,count:1});
  }
  for(const home of groups.values()) {
    if(!home.placed) continue;
    const x=sx(home.x),y=sy(home.z),r=(big?12:9)*dpr;
    if(x < -r || y < -r || x > width+r || y > height+r) continue;
    ctx.save(); ctx.translate(x,y); ctx.scale(r/12,r/12);
    ctx.fillStyle='#277653'; ctx.strokeStyle='#fff9e9'; ctx.lineWidth=2.5;
    ctx.beginPath(); ctx.arc(0,0,12,0,Math.PI*2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle='#fff9e9'; ctx.lineWidth=1.8; ctx.lineJoin='round';
    ctx.beginPath();ctx.moveTo(-7,0);ctx.lineTo(0,-6);ctx.lineTo(7,0);ctx.moveTo(-5,-1);ctx.lineTo(-5,6);ctx.lineTo(5,6);ctx.lineTo(5,-1);ctx.moveTo(-1,6);ctx.lineTo(-1,2);ctx.lineTo(2,2);ctx.lineTo(2,6);ctx.stroke();
    ctx.restore();
    if(big) label(`${home.cat} · ${home.count>1?`${home.buildingName||home.name} (${home.count}세대)`:home.name}`,x,y-r-5*dpr,'#1d6545',{priority:4});
  }
}
