import {BattleTraining} from './battleTraining.js';
import {battleCategory,battleSight} from './battleModel.js';
import {battleKeyLabel} from './battleControls.js';

export const TUTORIAL_VERSION=1;
export const TUTORIAL_STEPS=Object.freeze([
 {id:'look',title:'시선을 움직여 보세요'}, {id:'move',title:'표시된 곳까지 이동하세요'},
 {id:'loot',title:'총을 주워 보세요'}, {id:'aim',title:'조준해서 표적을 맞히세요'},
 {id:'reload',title:'장전을 끝까지 마치세요'}, {id:'swap',title:'두 총을 바꿔 들어 보세요'},
 {id:'mobility',title:'달리고, 몸을 낮춰 보세요'}, {id:'heal',title:'회복 아이템을 사용하세요'},
 {id:'upgrade',title:'현재 총을 강화하세요'}, {id:'zone',title:'다음 안전지대로 이동하세요'},
]);
export function tutorialDirection(player,objective,yaw=0){
 if(!objective)return null;
 const distance=Math.hypot(objective.x-player.x,objective.z-player.z);
 if(distance<=objective.radius)return {distance,sector:-1,label:'◎ 표식 안에 있어요'};
 const angle=Math.atan2(objective.x-player.x,-(objective.z-player.z))-yaw;
 const sector=(Math.round(Math.atan2(Math.sin(angle),Math.cos(angle))/(Math.PI/4))+8)%8;
 return {distance,sector,label:['↑ 앞쪽','↗ 오른쪽 앞','→ 오른쪽','↘ 오른쪽 뒤','↓ 뒤쪽 · 돌아보세요','↙ 왼쪽 뒤','← 왼쪽','↖ 왼쪽 앞'][sector]};
}
export class BattleTutorialProgress {
 constructor(storage,account='guest'){
  this.storage=storage;this.key='seoul-island-battle-tutorial-v'+TUTORIAL_VERSION+':'+account;this.status='new';this.persisted=true;
  try{const value=storage?.getItem(this.key);if(['done','skip'].includes(value))this.status=value;}catch{this.persisted=false;}
 }
 get shouldOffer(){return this.status==='new';}
 save(status){this.status=status;try{this.storage.setItem(this.key,status);this.persisted=true;}catch{this.persisted=false;}return this.persisted;}
}
/** New menus wait for held confirmation buttons to release before accepting them. */
export class TutorialMenuPad {
 constructor(){this.ready=false;this.lastA=false;this.lastB=false;this.lastDirection=0;this.lastMove=0;this.frame={move:0,confirm:false,back:false};}
 sample(pad,now){
  const frame=this.frame;frame.move=0;frame.confirm=frame.back=false;
  if(!pad){this.ready=false;return frame;}
  const down=i=>!!pad.buttons?.[i]?.pressed;
  const direction=down(13)||down(15)||pad.axes?.[1]>.6||pad.axes?.[0]>.6?1:down(12)||down(14)||pad.axes?.[1]<-.6||pad.axes?.[0]<-.6?-1:0,a=down(0),b=down(1);
  if(this.ready){
   if(direction&&(direction!==this.lastDirection||now-this.lastMove>=200)){frame.move=direction;this.lastMove=now;}
   frame.confirm=a&&!this.lastA;frame.back=b&&!this.lastB;
  }else{this.ready=true;this.lastMove=now;}
  this.lastA=a;this.lastB=b;this.lastDirection=direction;return frame;
 }
}

/** Local, safe training only. No match, account art, rewards or results are written. */
export class BattleTutorialTraining extends BattleTraining {
 constructor(art,look){
  super('pistol',art,look);this.isTutorial=true;this.index=0;this.listeners=new Set();this.lookDistance=0;this.aimHits=0;this.reloads=0;this.swaps=0;this.healed=0;this.upgrades=0;
  this.lastView=null;this.lastNotice='';this.healUntil=0;this.mapSeen=false;this.didSprint=false;this.didCrouch=false;this.view={yaw:0,scoped:false,mapOpen:false};this.healCancelled=false;
  const p=this.room.players[0];p.weapon=null;p.guns=[null,null];p.chips=1;p.heals=0;
  this.room.duration=0;this.room.tutorial=true;this.room.loot=['pistol','rifle','shotgun'].map((category,i)=>({id:100+i,type:'gun',category,x:(i-1)*.9,z:95.5,gun:{id:'tutorial-'+category,category,magazine:battleCategory(category).magazine,mods:{}}}));
  this.enterStep();
 }
 get step(){return TUTORIAL_STEPS[this.index];}
 get complete(){return this.index>=TUTORIAL_STEPS.length;}
 subscribe(fn){this.listeners.add(fn);fn(this);return ()=>this.listeners.delete(fn);}
 notify(){for(const fn of this.listeners)fn(this);}
 objective(){
  if(this.step?.id==='move')return {x:0,z:96,radius:1,label:'이동 지점'};
  if(['loot','swap'].includes(this.step?.id)){
   const p=this.room.players[0];if(this.step.id==='swap'&&p.guns.filter(Boolean).length===2)return null;
   const item=this.room.loot.filter(i=>i.type==='gun').sort((a,b)=>Math.hypot(a.x-p.x,a.z-p.z)-Math.hypot(b.x-p.x,b.z-p.z))[0];
   return item?{...item,radius:.7,label:'총 줍기'}:null;
  }
  if(this.step?.id==='aim')return {x:0,z:88,radius:.7,label:'연습 표적'};
  if(this.step?.id==='zone')return {x:0,z:92.5,radius:2,label:'다음 안전지대'};
  return null;
 }
 enterStep(){
  const p=this.room.players[0];this.baseline={aimHits:this.aimHits,reloads:this.reloads,swaps:this.swaps,healed:this.healed,upgrades:this.upgrades};this.lastNotice='';this.healCancelled=false;
  if(this.step?.id==='heal'){p.hp=65;p.heals=1;}
  if(this.step?.id==='upgrade')p.chips=Math.max(1,p.chips);
  if(this.step?.id==='zone'){this.mapSeen=false;this.room.nextZone={x:0,z:92.5,radius:2,in:0};this.room.zoneCenter=[0,92.5];this.room.zone=[8,0,0];}
  if(!this.complete)this.checkpoint=structuredClone({player:Object.fromEntries(['x','z','hp','heals','chips','guns','slot','ammo','damage','kills','crouched','prone'].map(key=>[key,p[key]])),loot:this.room.loot,targets:this.room.players.slice(1).map(target=>({id:target.id,hp:target.hp})),hits:this.hits});
 }
 observe({interactive=false,yaw=0,pitch=0,scoped=false,mapOpen=false}={}){
  if(this.complete||!interactive){this.lastView=null;return;}
  this.view={yaw,scoped,mapOpen};
  const p=this.room.players[0],id=this.step.id;
  if(this.lastView)this.lookDistance+=Math.abs(Math.atan2(Math.sin(yaw-this.lastView.yaw),Math.cos(yaw-this.lastView.yaw)))+Math.abs(pitch-this.lastView.pitch);
  this.lastView={yaw,pitch};
  if(id==='mobility'){this.didSprint ||=!!p.sprinting;this.didCrouch ||=this.didSprint&&!!p.crouched;}
  if(id==='zone')this.mapSeen ||=mapOpen;
  const objective=this.objective(),inside=objective&&Math.hypot(p.x-objective.x,p.z-objective.z)<=objective.radius;
  const done={look:this.lookDistance>=.18,move:inside,loot:!!p.weapon,aim:this.aimHits>this.baseline.aimHits,
   reload:this.reloads>this.baseline.reloads,swap:this.swaps>this.baseline.swaps&&p.guns.filter(Boolean).length===2,
   mobility:this.didSprint&&this.didCrouch,heal:this.healed>this.baseline.healed,upgrade:this.upgrades>this.baseline.upgrades,zone:this.mapSeen&&inside};
  if(done[id]){this.index++;this.lastView=null;this.enterStep();this.notify();return;}
  const direction=tutorialDirection(p,objective,yaw);
  const notice=[direction?Math.round(direction.distance*2)/2:'',direction?.sector,this.didSprint,this.didCrouch,this.mapSeen,scoped,p.crouched,p.weapon?.magazine,p.weapon?.category,p.ammo[p.weapon?.category],p.guns.filter(Boolean).length,p.slot,Math.ceil(p.reloadMs/1000),Math.ceil(p.healMs/1000),this.healCancelled,p.choices.length].join(':');
  if(notice!==this.lastNotice){this.lastNotice=notice;this.notify();}
 }
 action(kind,target,extra={}){
  if(this.complete)return;const p=this.room.players[0];
  if(kind==='pickup'){
   const item=this.room.loot.find(i=>i.id===target);
   if(item?.type==='gun'){
    if(Math.hypot(item.x-p.x,item.z-p.z)>2.6||!battleSight(p,item))return;
    const slot=p.guns[0]===null?0:p.guns[1]===null?1:-1;if(slot<0)return;
    p.guns[slot]=item.gun;p.slot=slot;p.weapon=item.gun;this.category=item.category;this.reloadUntil=0;p.reloadMs=0;this.room.loot=this.room.loot.filter(i=>i!==item);return;
   }
  }
  if(kind==='slot'){
   if((target===0||target===1)&&target!==p.slot&&p.guns[target]){p.slot=target;p.weapon=p.guns[target];this.category=p.weapon.category;this.reloadUntil=0;p.reloadMs=0;this.swaps++;}return;
  }
  if(kind==='heal'){
   if(p.hp<100&&p.heals>0&&!this.healUntil){this.reloadUntil=0;p.reloadMs=0;this.healUntil=this.elapsed+3;p.healMs=3000;this.healCancelled=false;}return;
  }
  if(!p.weapon||kind==='drop')return;
  if(kind==='reload'||kind==='upgradeOpen'){this.healUntil=0;p.healMs=0;}
  super.action(kind,target,extra);
  // Let a new player read every choice; only their explicit selection advances training.
  if(kind==='upgradeOpen'){this.upgradeUntil=0;p.upgradeMs=0;}
 }
 upgrade(choice){const before=this.room.players[0].chips;super.upgrade(choice);if(this.room.players[0].chips<before)this.upgrades++;}
 tick(dt,input,random=Math.random){
  if(this.complete)return this.room;
  const p=this.room.players[0],before={reload:p.reloadMs,magazine:p.weapon?.magazine||0,gun:p.weapon?.id,hits:this.hits};
  if(p.weapon)this.category=p.weapon.category;
  if(this.healUntil&&(input.x||input.z||input.fire||p.vault)){this.healUntil=0;p.healMs=0;this.healCancelled=true;}
  // The shared range needs a gun object internally; bare hands never fire it.
  const bare=!p.weapon;if(bare)p.weapon={id:'tutorial-empty',category:'pistol',magazine:0,mods:{}};
  const room=super.tick(dt,{...input,fire:!bare&&!this.healUntil&&input.fire},random);if(bare)p.weapon=null;
  this.aimHits+=room.effects.filter(event=>event.type==='impact'&&event.surface==='character'&&event.aimed).length;
  if(before.reload>0&&!p.reloadMs&&p.weapon?.id===before.gun&&p.weapon.magazine>before.magazine)this.reloads++;
  if(this.healUntil&&this.elapsed>=this.healUntil){p.hp=100;p.heals--;this.healUntil=0;this.healed++;room.events.push({type:'healComplete'});}
  p.healMs=this.healUntil?Math.max(0,(this.healUntil-this.elapsed)*1000):0;
  return room;
 }
 retry(){
  if(this.complete)return;
  const p=this.room.players[0],checkpoint=structuredClone(this.checkpoint);Object.assign(p,checkpoint.player);p.weapon=p.guns[p.slot]||null;this.category=p.weapon?.category||'pistol';this.room.loot=checkpoint.loot;this.hits=checkpoint.hits;
  for(const target of this.room.players.slice(1))target.hp=checkpoint.targets.find(row=>row.id===target.id)?.hp??100;
  this.shots=[];this.reloadUntil=0;this.healUntil=0;p.reloadMs=p.healMs=p.upgradeMs=0;p.choices=[];p.upgradeToken=null;p.vault=null;p.lift=0;p.sprinting=false;p.vaultReady=this.elapsed;this.upgradeUntil=0;this.fireAt=this.elapsed;this.burst=0;this.lastFired=-10;this.pendingPickup=this.pendingUpgrade=false;
  if(this.step?.id==='look'){this.lookDistance=0;this.lastView=null;}
  if(this.step?.id==='move'){p.x=0;p.z=100;}
  if(['loot','aim','swap','mobility'].includes(this.step?.id)){p.x=0;p.z=96;}
  if(p.weapon&&['aim','reload'].includes(this.step?.id))p.ammo[p.weapon.category]=Math.min(80,battleCategory(p.weapon.category).maxAmmo);
  if(p.weapon&&this.step?.id==='reload')p.weapon.magazine=Math.max(1,battleCategory(p.weapon.category).magazine-1);
  if(this.step?.id==='mobility'){this.didSprint=this.didCrouch=false;p.crouched=false;}
  if(this.step?.id==='zone')this.mapSeen=false;
  this.enterStep();this.notify();
 }
 description(bindings,controls={}){
  const k=id=>'['+battleKeyLabel(bindings[id])+']',p=this.room.players[0];
  return ({look:'마우스 버튼을 누르지 말고 좌우로 움직여 주변을 둘러보세요.',
   move:`${k('forward')} 앞으로 · ${k('back')} 뒤로 · ${k('left')} 왼쪽 · ${k('right')} 오른쪽. 바닥의 금색 원 안으로 가세요.`,
   loot:`바닥의 총 가까이에서 ${k('pickup')}를 누르세요. ${k('cycleLoot')}로 주울 총을 바꿀 수 있어요. 내 그림이 없으면 기본 총을 사용해요.`,
   aim:`우클릭 또는 ${k('scope')}를 한 번 눌러 조준을 켜세요. 가운데 조준선을 연습 표적의 몸에 맞추고 왼쪽 클릭하세요.`,
   reload:`${k('reload')}로 장전하고 탄창 숫자가 늘어날 때까지 기다리세요.`,
   swap:p.guns.filter(Boolean).length===2?`두 총을 주웠어요. 숫자 [${p.slot===0?2:1}]을 눌러 다른 슬롯의 총을 드세요.`:`남은 총 가까이에서 ${k('pickup')}로 두 번째 총을 주우세요. 주우면 새 총을 바로 들어요.`,
   mobility:this.didSprint?`달리기 완료! 이제 ${k('crouch')}를 한 번 눌러 웅크리세요.`:`${k('forward')}로 앞으로 이동하며 ${k('sprint')}를 ${controls.sprintToggle?'한 번 누르세요':'함께 누르고 계세요'}. 먼저 달린 뒤 웅크립니다.`,
   heal:`연습용으로 체력이 줄었습니다. ${k('heal')}로 회복하고 3초 동안 이동·사격을 멈추세요.`,
   upgrade:p.choices.length?`강화 설명을 읽고 숫자 [1]~[${p.choices.length}] 중 하나를 누르세요. 훈련에서는 자동으로 선택하지 않아요.`:`${k('upgrade')}로 강화 목록을 여세요. 강화는 칩을 써서 현재 총의 성능을 높이는 기능이에요.`,
   zone:this.mapSeen?`지도 확인 완료! ${k('map')}로 큰 지도를 닫고, 방향 안내를 따라 금색 원 안으로 가세요.`:`${k('map')}를 한 번 눌러 큰 지도를 여세요. 흰 점이 내 위치, 흰 점선 원이 다음 안전지대예요.`,
  })[this.step?.id]||'기본 훈련을 모두 마쳤어요.';
 }
 status(bindings){
  const p=this.room.players[0],k=id=>'['+battleKeyLabel(bindings[id])+']',id=this.step?.id;
  if(id==='look')return '커서가 사라지는 것은 정상이에요. Esc로 잠시 멈출 수 있어요.';
  if(['aim','reload'].includes(id)){
   if(p.reloadMs>0)return `장전 중 · ${Math.ceil(p.reloadMs/1000)}초 남음. 기다려 주세요.`;
   if(!p.ammo[p.weapon?.category]&&(!p.weapon?.magazine||id==='reload'))return '예비 탄약이 없어요. Esc → 현재 훈련 다시 시도로 보충하세요.';
   if(id==='aim')return p.weapon?.magazine===0?`탄창이 비었어요. ${k('reload')}로 장전한 뒤 다시 조준하세요.`:this.view.scoped?'조준 켜짐 ✓ · 표적을 맞혀 보세요.':`조준 꺼짐 · 우클릭 / ${k('scope')}로 켜세요. 다시 누르면 꺼져요.`;
   if(p.weapon?.magazine===battleCategory(p.weapon.category).magazine)return `지금 탄창은 가득 찼어요. 한 발 쏜 뒤 ${k('reload')}를 누르세요.`;
   return `탄창 ${p.weapon?.magazine} / ${battleCategory(p.weapon?.category)?.magazine} · ${k('reload')}를 한 번 누르세요.`;
  }
  if(id==='mobility'){
   if(this.didSprint)return '달리기 ✓ · 웅크리기 대기';
   if(this.view.scoped)return `조준 중에는 달릴 수 없어요. 우클릭 / ${k('scope')}로 조준을 끄세요.`;
   if(p.crouched)return `웅크린 상태예요. ${k('crouch')}를 다시 눌러 선 뒤 달리세요.`;
   return '달리기 대기 → 웅크리기 대기';
  }
  if(id==='heal')return p.healMs>0?`회복 중 · ${Math.ceil(p.healMs/1000)}초 남음. 손을 떼고 기다리세요.`:this.healCancelled?`이동·사격으로 회복이 취소됐어요. 아이템은 그대로예요. 멈춘 뒤 ${k('heal')}를 다시 누르세요.`:'체력 65는 훈련용 상황이에요. 공격받는 중이 아니에요.';
  if(id==='swap')return p.guns.filter(Boolean).length===2?'총 2정 ✓ · 다른 슬롯 선택 대기':'총 1정 ✓ · 두 번째 총 줍기 대기';
  if(id==='upgrade')return p.choices.length?'선택 대기 · 마우스 대신 숫자키를 누르세요.':`강화 칩 ${p.chips}개 · 시간 제한 없음`;
  if(id==='zone')return `지도 확인 ${this.mapSeen?'✓':'대기'} · 안전지대 진입 ${Math.hypot(p.x,p.z-92.5)<=2?'✓':'대기'} · 원 밖 피해 없음`;
  return '';
 }
 dispose(){this.listeners.clear();this.shots=[];}
}
