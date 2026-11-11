import {createRoofAssembly,lockRoofPiece} from './constructionRoofAssembly.js';
import { createCrane, cranePose, stepCrane } from './constructionCrane.js';
import {labJobSlots,LAB_ROOF,LAB_TEAM_STEEL_TARGETS} from './constructionLabGeometry.js';
import { labMastery } from './constructionLabMastery.js';
import {cargoSupport,constrainCraneCargo,LAB_STEEL_PADS,LAB_STEEL_TARGETS} from './constructionCargoCollision.js';
import {LAB_GLASS_STATIONS,labFacadeDeckInside,labFacadeRampInside,labFacadeHeight,labFacadeWaypoint} from './constructionGlassSite.js';
import {labBuildingBlocked,labBuildingWaypoint} from './constructionLabWalk.js';
// 별도 체험판: 공정은 자동으로 이어지고 완공으로 쌓은 숙련도만 다음 판에 반영한다.
export const LAB_STAGES = [
  { name: '기초 시공', material: 'concrete', jobs: 3, cost: 2, color: '#d3b68c', part: '기초 블록', method:'tamp', points:[[-1.6,-2],[1.6,-2],[0,-4]], targets:[[-1.6,-2,.35],[1.6,-2,.35],[0,-4,.35]] },
  { name: '철골 조립', material: 'steel', jobs: 3, cost: 2, color: '#7797a5', part: '철골', method:'crane', points:LAB_STEEL_PADS, targets:LAB_STEEL_TARGETS },
  { name: '유리 외벽', material: 'glass', jobs: 3, cost: 2, color: '#8bd5df', part: '유리 패널', method:'bolt', points:LAB_GLASS_STATIONS.map(s=>[s.pad.x,s.pad.z]), targets:LAB_GLASS_STATIONS.map(s=>[s.target.x,s.target.z,s.target.y]) },
  { name: '지붕 설치', material: 'steel', jobs: 1, cost: 3, color: '#e7dfca', part: '지붕', method:'crane', points:[[0,4.3]], targets:[[0,-2.8125,LAB_ROOF.base]] },
];
export const LAB_SUPPLIES = [
  { kind: 'concrete', name: '콘크리트', x: -7, z: 4, color: '#d3b68c' },
  { kind: 'steel', name: '철골', x: -7, z: 0, color: '#7797a5' },
  { kind: 'glass', name: '유리', x: -7, z: -4, color: '#8bd5df' },
];
export function labPad(s) { const [x,z]=labStage(s).points[Math.min(s.built,labStage(s).jobs-1)];return {x,z}; }
export function labTarget(s) {
  const stage=labStage(s),i=Math.min(s.built,stage.jobs-1);
  if(!stage.targets)return {...labPad(s),y:0};
  const [x,z,y]=stage.targets[i];return {x,z,y};
}
export function labFoundationInside(p) {return (p.x/3.6)**2+((p.z+2.8)/2.6)**2<=1;}
export function labGroundHeight(s) {
  if(labStage(s).method==='bolt'||s.onFacade)return labFacadeHeight(s.player);
  if(labStage(s).method!=='tamp'&&!s.onFoundation)return 0;
  if(labFoundationInside(s.player))return .35;
  if(Math.abs(s.player.x)<=1.2&&s.player.z>=-.7&&s.player.z<=3)return .35*Math.max(0,Math.min(1,(3-s.player.z)/3));
  return 0;
}
export function labWaypoint(player, goal, foundation=false) {
  if(foundation==='facade'){const waypoint=labFacadeWaypoint(player,goal);if(waypoint)return waypoint;foundation=false;}
  if(foundation){
    const inside=labFoundationInside(player);
    if(inside&&labFoundationInside(goal))return goal;
    if(inside)return {x:0,z:-.3};
    if(Math.abs(player.x)<1.25&&player.z>=-.7&&player.z<3.3)return labFoundationInside(goal)?{x:0,z:-1}:{x:0,z:3.4};
    if(labFoundationInside(goal)){
      if(player.z<3)return {x:Math.sign(player.x)*5.6,z:3.4};
      return {x:0,z:3.1};
    }
  }
  return labBuildingWaypoint(player,goal);
}
export function labWorkProgress(s) { return s.manual?.kind==='tamp'?Math.min(1,s.manual.progress/(s.team?3.6:labMastery(s.masteryClears,s.masteryXP).workSeconds)):(Math.sin((s.elapsed-(s.manual?.since||0))*3)+1)/2; }
export function nextGlassZone(previous=null,randomValue=Math.random(),width=.16) {
  width=Math.max(.16,Math.min(.22,Number.isFinite(width)?width:.16));
  const value=Number.isFinite(randomValue)?Math.max(0,Math.min(1,randomValue)):.5;
  let center=.14+value*.72;
  if(previous&&Math.abs(center-(previous.start+previous.end)/2)<.22){const before=(previous.start+previous.end)/2;center=before<.5?Math.min(.86,before+.3):Math.max(.14,before-.3);}
  return {start:center-width/2,end:center+width/2};
}
export function createLab(duo = false, masteryClears = 0, masteryXP = undefined) {
  return { duo, masteryClears:labMastery(masteryClears).clears, masteryXP:labMastery(masteryClears,masteryXP).xp, masteryAwarded:false, practice:false, roofAssembly:null, stage: 0, built: 0, total: 0, stock: 0, carry: [],
    done: false, operating: false, manual:null, onFoundation:false, onFacade:false, player: { x: 0, z: 8 },
    crane:null, drop: null, glassBreak:null,brokenGlass:0, score: 0, combo: 0, perfect: 0, good: 0, misses: 0, elapsed: 0,
    message: '먼저 노란 자재 적치장에서 콘크리트를 모으세요.' };
}
export const labStage = s => {
  const stage=LAB_STAGES[s.stage],jobs=s.stage===3?1:s.team?(s.stage===1?6:3):labMastery(s.masteryClears,s.masteryXP).jobs;
  if(s.team&&s.stage===1)return {...stage,jobs,points:Array.from({length:6},(_,i)=>stage.points[i%3]),targets:LAB_TEAM_STEEL_TARGETS};
  const indices=s.stage===3?[0]:labJobIndices(jobs);
  return {...stage,jobs,points:indices.map(i=>stage.points[i]),targets:indices.map(i=>stage.targets[i])};
};
export const labJobIndices = labJobSlots;
export const labTotalJobs = s => s.team?13:labMastery(s.masteryClears,s.masteryXP).jobs*3+1;
export const labCapacity = s => labMastery(s.masteryClears,s.masteryXP).capacity;
const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < 1.9;
export function labAtWork(s){return labStage(s).method==='bolt'?labFacadeDeckInside(s.player)&&Math.hypot(s.player.x-labPad(s).x,s.player.z-labPad(s).z)<.8:near(s.player,labPad(s));}
export function labInteract(s,random=Math.random) {
  if (s.done) return false;
  if(s.drop)return false;
  if(s.roofAssembly?.active){s.message='지붕 패널을 조립한 뒤 크레인을 이용하세요.';return false;}
  if (s.manual) {s.message=s.manual.kind==='tamp'?'E를 계속 눌러 기초를 다지세요.':'초록 타이밍에 Space로 볼트를 고정하세요.';return labAtWork(s);}
  if (s.operating && !s.duo) { s.operating = false; s.message = '크레인에서 내렸어요. 자재를 운반하세요.'; return true; }
  const supply = LAB_SUPPLIES.find(p => near(s.player, p));
  if (supply) {
    if (s.carry.length >= labCapacity(s)) { s.message = '손이 가득 찼어요. 작업 구역에 내려놓으세요.'; return false; }
    if (s.carry.some(kind => kind !== supply.kind)) { s.message = '다른 종류의 자재는 함께 들 수 없어요.'; return false; }
    const count = Math.min(labCapacity(s) - s.carry.length, labMastery(s.masteryClears,s.masteryXP).pickup);
    s.carry.push(...Array(count).fill(supply.kind)); s.message = `${supply.name} ${count}개 확보! 작업 구역으로 운반하세요.`; return true;
  }
  if (near(s.player, labPad(s))) {
    if(s.crane?.loaded){if(!s.duo)s.operating=true;s.message='연결해 둔 부품을 계속 운반하세요. R/F로 와이어를 조작할 수 있어요.';return true;}
    if (s.carry.length && s.stock<labStage(s).cost) {
      if (s.carry[0] !== labStage(s).material) { s.carry = []; s.message = '이 공정에 맞지 않는 자재를 반납했어요. 표시된 종류를 가져오세요.'; return false; }
      const count=Math.min(s.carry.length,labStage(s).cost-s.stock);s.stock+=count;s.carry.splice(0,count);s.message = labStage(s).method==='crane'?'납품 완료! 크레인으로 설치하세요.':labStage(s).method==='tamp'&&s.stock>=labStage(s).cost?'E를 유지해 작업 진행':'납품 완료! E를 눌러 직접 설치하세요.'; return true;
    }
    if (s.stock >= labStage(s).cost || s.crane?.loaded) {
      if(labStage(s).method!=='crane') {
        if(s.manual)return false;
        if(!labAtWork(s)){s.message='발판 위의 노란 작업 구역으로 더 가까이 이동해 주세요.';return false;}
        if(labStage(s).method==='bolt')s.onFacade=true;
        if(labStage(s).method==='bolt'&&s.glassBreak&&s.elapsed-s.glassBreak.at<.8){s.message='깨진 유리를 정리하는 중이에요. 잠시 후 다시 설치하세요.';return false;}
        s.stock-=labStage(s).cost;s.manual={kind:labStage(s).method,progress:0,bolts:0,attempts:0,failures:0,results:[],since:s.elapsed,cost:labStage(s).cost};
        if(s.manual.kind==='bolt')s.manual.zone=nextGlassZone(null,random(),labMastery(s.masteryClears,s.masteryXP).glassWidth);
        s.message=labStage(s).method==='tamp'?'E를 계속 눌러 기초를 다지세요.':'랜덤 PERFECT 구간에서 총 4번 도전! 1회 실패는 균열, 2회 실패하면 파손돼요.';return true;
      }
      if(s.stage===3&&!s.roofAssembly?.ready){s.roofAssembly??=createRoofAssembly(labMastery(s.masteryClears,s.masteryXP).jobs,{masteryLevel:labMastery(s.masteryClears,s.masteryXP).level});s.roofAssembly.active=true;s.operating=false;s.message=s.roofAssembly.message;return true;}
      {s.operating=true;labLoadCrane(s);s.message='크레인 탑승! ←→ 회전 · ↑↓ 트롤리 · R/F 승강 · 낮춰서 Space 분리';return true;}
    }
    s.message = '현재 공정에 필요한 자재를 더 가져오세요.'; return false;
  }
  s.message = '자재 적치장이나 현재 노란 작업 구역에 가까이 가세요.'; return false;
}
export function labHook(s) {
  const c=s.crane||createCrane(labPad(s)),p=cranePose(c),goal=labTarget(s);
  return {...p,x:p.x-goal.x,z:p.z-goal.z};
}
function labLoadCrane(s) {
  if(s.stage===3&&!s.roofAssembly?.ready){s.message='지붕을 먼저 조립하세요. 납품한 자재 앞에서 E를 누르세요.';return false;}
  if(s.crane?.loaded)return true;
  if(s.stock<labStage(s).cost){s.message='자재가 부족해요. 운반 담당이 납품해야 합니다.';return false;}
  const pad=labPad(s);
  s.crane=createCrane(s.stage===3?{x:pad.x+LAB_ROOF.stagingX-1.6,z:pad.z}:pad);s.crane.loaded=true;s.stock-=labStage(s).cost;
  s.message='부품 연결! R로 올리고 회전·트롤리로 운반한 뒤 F로 내려놓으세요.';return true;
}
export function labDrop(s,random=Math.random) {
  if(s.manual?.kind==='bolt'&&!s.done) {
    if(!labAtWork(s))return false;
    if(s.manual.lastHit!=null&&s.elapsed-s.manual.lastHit<.22)return false;
    const p=labWorkProgress(s);
    const work=s.manual,perfect=p>=work.zone.start&&p<=work.zone.end;
    work.attempts++;work.results.push(perfect);work.lastHit=s.elapsed;work.since=s.elapsed+.5;
    if(perfect){work.bolts++;s.message=`PERFECT · 판정 ${work.attempts}/4 · 성공 ${work.bolts}회!`;}
    else{
      s.misses++;work.failures++;s.combo=0;
      if(work.failures===2){
        s.brokenGlass++;s.glassBreak={...labTarget(s),at:s.elapsed,id:s.brokenGlass};s.manual=null;
        s.message=`2회 실패로 유리가 깨졌어요! 유리 ${labStage(s).cost}개를 다시 납품하세요.`;return false;
      }
      s.message=`균열 발생! 판정 ${work.attempts}/4 · 실패 1/2회 · 한 번 더 실패하면 깨져요.`;
    }
    if(work.attempts===4){s.manual=null;labComplete(s,work.failures===0?'PERFECT':'GOOD');}
    else work.zone=nextGlassZone(work.zone,random(),labMastery(s.masteryClears,s.masteryXP).glassWidth);return perfect;
  }
  if(labStage(s).method!=='crane'||s.roofAssembly?.active)return false;
  if (s.done || s.drop || !s.operating) return false;
  if(!s.crane?.loaded)return labLoadCrane(s);
  const point = labHook(s), distance = Math.hypot(point.x, point.z);
  const deck=labTarget(s).y;
  const floor=cargoSupport(cranePose(s.crane),{stage:s.stage,built:s.built,jobs:labStage(s).jobs,target:labTarget(s)});
  if(point.height+1e-7<floor.height){s.message=floor.kind==='steel'?'설치된 철골과 겹쳐서 분리할 수 없어요. 자재의 높이나 위치를 조절해 주세요.':'자재가 건물에 걸려 있어요. R로 충분히 올린 뒤 초록 착지면 위로 옮겨 주세요.';return false;}
  if(point.height>deck+.7){s.message='F로 내려 부품을 건물의 초록 착지면 가까이에 맞추세요.';return false;}
  if(point.height<deck+.25){s.message='R로 부품을 올려 건물 착지면 위로 운반하세요.';return false;}
  if(point.speed>.65){s.message='조작을 멈추고 부품의 흔들림이 가라앉은 뒤 분리하세요.';return false;}
  const grade = distance <= .28 ? 'PERFECT' : distance <= .8 ? 'GOOD' : 'MISS';
  s.crane.loaded=false;s.drop = { ...point, landingY:deck+.25,grade, age: 0, cost: labStage(s).cost };
  s.message = '후크 분리 · 부품 안착 중…'; return true;
}

export function labStep(s, dt, input = {}) {
  if (!Number.isFinite(dt) || dt <= 0 || s.done) return;
  dt = Math.min(dt, .05); s.elapsed += dt;
  if(s.roofAssembly?.active)return;
  if (!s.operating || s.duo) {
    const dx = input.walkX || 0, dz = input.walkZ || 0, k = dt * labMastery(s.masteryClears,s.masteryXP).walkSpeed / Math.max(1, Math.hypot(dx, dz));
    const x = Math.max(-9, Math.min(9, s.player.x + dx * k));
    const foundation=labStage(s).method==='tamp'||s.onFoundation;
    const facade=labStage(s).method==='bolt'||s.onFacade;
    const fromHeight=labGroundHeight(s);
    const blocked = (x, z) => (facade&&labFacadeHeight({x,z})>fromHeight+.15)||labBuildingBlocked(x,z) && !(foundation&&(labFoundationInside({x,z})||(Math.abs(x)<=1.2&&z>=-.7)))&&!(facade&&(labFacadeDeckInside({x,z})||labFacadeRampInside({x,z})));
    // 축별로 벽을 따라 미끄러진다. 건물에 닿아도 다른 통로로 순간 이동하지 않는다.
    if (!blocked(x, s.player.z)) s.player.x = x;
    const z = Math.max(-6, Math.min(9, s.player.z + dz * k));
    if (!blocked(s.player.x, z)) s.player.z = z;
    if(s.player.z>=3)s.onFoundation=false;
    else if(labStage(s).method==='tamp'&&(labFoundationInside(s.player)||Math.abs(s.player.x)<=1.2))s.onFoundation=true;
    if(s.player.z>=3.4)s.onFacade=false;
    else if(labStage(s).method==='bolt'&&(labFacadeDeckInside(s.player)||labFacadeRampInside(s.player)))s.onFacade=true;
  }
  if (s.operating && !s.drop) {
    s.crane??=createCrane(labPad(s));const previous={...s.crane};
    const mastery=labMastery(s.masteryClears,s.masteryXP);
    stepCrane(s.crane,dt,{turn:input.hookX,travel:-input.hookZ,hoist:input.hoist},mastery.stabilized,mastery.craneSpeed);
    if(s.crane.loaded){const contact=constrainCraneCargo(s.crane,previous,{stage:s.stage,built:s.built,jobs:labStage(s).jobs,target:labTarget(s)});
      if(contact.kind==='crane'&&(contact.horizontal||contact.vertical))s.message=contact.horizontal?'지붕이 크레인 기둥에 닿았어요. ↑로 트롤리를 바깥쪽으로 뺀 뒤 회전하세요.':'지붕이 크레인 운전실에 닿았어요. 높이를 낮추거나 트롤리를 바깥쪽으로 이동하세요.';
      else if(contact.kind==='steel'&&(contact.horizontal||contact.vertical))s.message='설치된 철골에 닿았어요. 높이를 조절하거나 옆으로 이동해 주세요.';
      else if(contact.horizontal)s.message='건물에 닿았어요. 먼저 R로 외벽보다 높이 올린 뒤 안쪽으로 옮겨 주세요.';
      else if(contact.vertical)s.message='자재가 건물 위에 닿았어요. 더 낮출 수 없어요. 정렬 후 Space로 분리하세요.';
    }
  }
  if(s.manual) {
    if(!labAtWork(s)){s.stock+=s.manual.cost;s.manual=null;s.message='작업 구역을 벗어나 설치를 취소했어요. 자재는 반환됩니다.';}
    else if(s.manual.kind==='tamp'&&input.work){s.manual.progress+=dt;if(s.manual.progress>=labMastery(s.masteryClears,s.masteryXP).workSeconds){s.manual=null;labComplete(s,'GOOD');}}
  }
  if (!s.drop) return;
  s.drop.age += dt;
  if (s.drop.age < .75) return;
  const { grade, cost } = s.drop; s.drop = null;
  if (grade === 'MISS') { s.stock += cost; s.misses++; s.combo = 0; s.message = 'MISS · 자재 반환! 부품을 초록 목표 안에 정렬하세요.'; return; }
  labComplete(s,grade);
}
export function labLockRoof(s,index){
  if(s.stage!==3||s.done||!s.roofAssembly?.active)return false;
  const grade=lockRoofPiece(s.roofAssembly,index);s.message=s.roofAssembly.message;
  if(!grade)return false;
  labScore(s,grade);if(s.roofAssembly.ready&&s.duo)s.operating=true;return true;
}
function labScore(s,grade){
  if (grade === 'PERFECT') { s.perfect++; s.combo++; s.score += 50 + (s.combo - 1) * 25; }
  else { s.good++; s.combo = 0; s.score += 25; }
}
function labComplete(s,grade) {
  s.built++; s.total++;labScore(s,grade);
  s.message = `${grade}! ${labStage(s).part} 설치 완료${s.combo > 1 ? ` · 연속 퍼펙트 ×${s.combo}` : ''}`;
  s.crane=null;
  if (s.built < labStage(s).jobs) {s.operating=s.duo&&labStage(s).method==='crane';s.message+=' · 다음 노란 작업 구역으로 이동하세요.';return;}
  if (s.stage === LAB_STAGES.length - 1) { s.done = true; s.message = '서울아레나 완공! 수고했어요.'; return; }
  s.stage++; s.built = 0; s.stock = 0; s.carry = [];
  s.operating = s.duo&&labStage(s).method==='crane';
}
