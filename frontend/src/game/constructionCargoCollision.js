import {LAB_ROOF} from './constructionLabGeometry.js';
import {roofCraneContact,constrainRoofHoist} from './constructionCraneCollision.js';
import {cranePose} from './constructionCrane.js';
import {LAB_TEAM_STEEL_TARGETS,LAB_ROUNDNESS,LAB_FOUNDATION_TOP,LAB_COLUMN_HEIGHT,labColumnPosition,labFrameHeight,labJobSlots} from './constructionLabGeometry.js';

export const LAB_STEEL_PADS=[[-1.8,4.2],[0,4.2],[1.8,4.2]];
export const LAB_STEEL_TARGETS=[[-1.8,-2.3,1.45],[0,-2.3,2.2],[1.8,-2.3,2.9]];
const steelCache=new Map();
export function labSteelObstacles(built,jobs=3){
  built=Math.max(0,Math.min(jobs,built));const key=`${built}:${jobs}`;if(steelCache.has(key))return steelCache.get(key);
  const boxes=[],add=(x,y,z,w,h,d)=>boxes.push({x,z,x0:x-w/2,x1:x+w/2,z0:z-d/2,z1:z+d/2,y0:y-h/2,y1:y+h/2});
  const progress=.1+built/jobs*.35;
  for(let i=0;i<48;i++)if(progress>.1+i/48*.35+1e-9){
    const p=labColumnPosition(i);add(p.x,LAB_FOUNDATION_TOP+LAB_COLUMN_HEIGHT/2,p.z,.055*1.25,LAB_COLUMN_HEIGHT,.055*1.25*LAB_ROUNDNESS);
  }
  for(const i of labJobSlots(jobs).slice(0,built)){
    const [x,z,y]=(jobs===6?LAB_TEAM_STEEL_TARGETS:LAB_STEEL_TARGETS)[i],height=labFrameHeight(y);
    for(const dx of [-.65,.65]){add(x+dx,y+.06,z,.24,.055,.3);add(x+dx,LAB_FOUNDATION_TOP+height/2,z,.07,height,.09);add(x+dx,LAB_FOUNDATION_TOP,z,.24,.06,.3);}
    for(const dy of [-.1,.1])add(x,y+dy,z,1.65,.045,.35);
    add(x,y,z,1.65,.2,.045);
    for(let j=0;j<12;j++){const t=(j+.5)/12;add(x-.6+t*1.2,y-.9+t*.9,z,.15,.125,.056);}
  }
  steelCache.set(key,boxes);return boxes;
}
const overlapsBox=(p,size,b)=>p.x+size.x>b.x0+1e-7&&p.x-size.x<b.x1-1e-7&&p.z+size.z>b.z0+1e-7&&p.z-size.z<b.z1-1e-7;

// 체험판 서울아레나: 원본 모델 1.25배, z=-2. 곡면 외벽과 내부 작업 바닥을 분리한다.
export const LAB_BUILDING_HULL = {x:0,z:-2.8125,outerX:3.75,outerZ:2.3*LAB_ROUNDNESS,innerX:3.3,innerZ:1.95*LAB_ROUNDNESS,wallTop:3.18};
export function labCargoSize(stage) {
  return stage===3?{x:LAB_ROOF.halfX,y:LAB_ROOF.halfHeight,z:LAB_ROOF.halfZ,scaleX:1,scaleZ:1}:{x:.75,y:.25,z:.41,scaleX:1.5,scaleZ:1};
}

// 중심뿐 아니라 자재의 모서리와 가장자리가 곡면에 닿는 경우도 검사한다.
export function cargoSupport(p,{stage,built=0,jobs=3,target}) {
  const hull=LAB_BUILDING_HULL,size=labCargoSize(stage),x=Math.abs(p.x-hull.x),z=Math.abs(p.z-hull.z);
  const overlaps=(Math.max(0,x-size.x)/hull.outerX)**2+(Math.max(0,z-size.z)/hull.outerZ)**2<1;
  let top=0,kind='ground';
  if(overlaps){
    const inside=((x+size.x)/hull.innerX)**2+((z+size.z)/hull.innerZ)**2<=1;
    if(stage===1){top=.35;kind='floor';}
    else if(!inside){top=stage===3?LAB_ROOF.base:hull.wallTop;kind='wall';}
    else {top=stage===3?target.y:1.1;kind='floor';}
  }
  if(stage===1)for(const box of labSteelObstacles(built,jobs))if(overlapsBox(p,size,box)&&(p.height??Infinity)+size.y>box.y0+1e-7&&box.y1>top){top=box.y1;kind='steel';}
  // 자재의 끝이 시공대에 걸리는 경우도 검사해 옆면으로 밀어 넣을 수 없게 한다.
  const halfX=stage===3?1.7:.85,halfZ=stage===3?1.2:.85;
  if(Math.abs(p.x-target.x)<halfX+size.x&&Math.abs(p.z-target.z)<halfZ+size.z&&target.y>top){top=target.y;kind='landing';}
  return {height:top+size.y,kind};
}

// 수평 이동 궤적을 검사해 첫 접촉 위치에서 멈추고, 승강은 계속 조작할 수 있게 한다.
export function constrainCraneCargo(crane,previous,site) {
  const old=cranePose(previous),support=cargoSupport(old,site);
  let vertical=false,horizontal=false,kind=support.kind;
  if(crane.height<support.height){crane.height=support.height;crane.hoist=Math.max(0,crane.hoist);vertical=true;}
  if(site.stage===1){const size=labCargoSize(site.stage);for(const box of labSteelObstacles(site.built||0,site.jobs||3)){
    if(overlapsBox(old,size,box)&&previous.height+size.y<=box.y0+1e-7&&crane.height+size.y>box.y0){crane.height=box.y0-size.y;crane.hoist=Math.min(0,crane.hoist);vertical=true;kind='steel';}
  }}
  if(site.stage===3&&constrainRoofHoist(crane,previous,old)){vertical=true;kind='crane';}
  const proposed={...crane};
  const span=Math.abs(proposed.angle-previous.angle)*Math.max(proposed.radius,previous.radius)
    +Math.abs(proposed.radius-previous.radius)+Math.hypot(proposed.swayX-previous.swayX,proposed.swayZ-previous.swayZ);
  const steps=Math.max(1,Math.ceil(span/.035));
  const at=t=>{const c={...proposed};for(const key of ['angle','radius','swayX','swayZ'])c[key]=previous[key]+(proposed[key]-previous[key])*t;return c;};
  let safe=0;
  for(let i=1;i<=steps;i++){
    const fraction=i/steps,c=at(fraction),floor=cargoSupport(cranePose(c),site);
    const rigHit=site.stage===3&&roofCraneContact(cranePose(c));
    if(c.height+1e-7<floor.height||rigHit){
      let lo=safe,hi=fraction;
      for(let n=0;n<14;n++){const mid=(lo+hi)/2,m=at(mid),pose=cranePose(m);if(m.height+1e-7>=cargoSupport(pose,site).height&&!(site.stage===3&&roofCraneContact(pose)))lo=mid;else hi=mid;}
      const stopped=at(lo);for(const key of ['angle','radius','swayX','swayZ'])crane[key]=stopped[key];
      crane.turn=crane.travel=crane.swayVX=crane.swayVZ=0;horizontal=true;kind=rigHit?'crane':floor.kind;break;
    }
    safe=fraction;
  }
  return {horizontal,vertical,kind};
}
