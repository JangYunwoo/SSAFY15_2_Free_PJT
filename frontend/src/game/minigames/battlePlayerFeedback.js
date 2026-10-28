import {battleCategory} from './battleModel.js';
import {battleHeight,battleGroundHit} from './battleTerrain.js';
import {obstaclesAlong,obstacleHit} from './battleObstacles.js';
import {battleEyeHeight} from './battleLocomotion.js';

export const lootLabel=item=>item.type==='gun'?battleCategory(item.category)?.name||'총':item.type==='ammo'?(battleCategory(item.category)?.name||'')+' 탄약':item.type==='heal'?'회복 아이템':'강화 칩';
export function weaponPickupComparison(item,me){
 if(item?.type!=='gun')return '';
 const slot=me.guns?.[0]==null?0:me.guns?.[1]==null?1:me.slot,current=me.guns?.[slot],next=item.gun||{category:item.category,mods:{}},stats=g=>{const c=battleCategory(g.category);return {damage:c.damage*c.pellets*(1+.1*(g.mods?.power||0)),magazine:c.magazine,reload:c.reload*(1-.1*(g.mods?.reload||0))};};
 const n=stats(next),label=g=>battleCategory(g.category).name;
 if(!current)return `${slot+1}번 빈 슬롯에 장착 · 피해 ${Number(n.damage.toFixed(1))} · 탄창 ${n.magazine} · 장전 ${n.reload.toFixed(1)}초`;
 const c=stats(current);return `${slot+1}번 ${label(current)} → ${label(next)}\n피해 ${Number(c.damage.toFixed(1))} → ${Number(n.damage.toFixed(1))} · 탄창 ${c.magazine} → ${n.magazine} · 장전 ${c.reload.toFixed(1)} → ${n.reload.toFixed(1)}초${battleCategory(next.category).pellets>1?'\n샷건 피해는 모든 탄환 적중 기준':''}`;
}
export function lootCapacityReason(item,me) {
  if(item.type==='ammo'&&(me.ammo?.[item.category]||0)>=battleCategory(item.category)?.maxAmmo)return '이 탄약은 가득 찼어요.';
  if(item.type==='heal'&&me.heals>=2)return '회복 아이템은 2개까지 소지해요.';
  if(item.type==='chip'&&me.chips>=6)return '강화 칩은 6개까지 소지해요.';
  return '';
}
export function selectBattleLoot(items,selectedId,me) {
  return items.find(item=>item.id===selectedId)||items.find(item=>!lootCapacityReason(item,me))||items[0]||null;
}
export function battleMovementPermission({alive,locked,menu,connected,phase}) {
  const interactive=alive&&locked&&!menu&&connected;
  return {canMove:interactive&&phase==='playing',blockHeld:!interactive||phase==='finished'};
}
export function nearbyAimBlock(player,yaw,pitch,maxDistance=1.6) {
  const from={x:player.x,y:battleHeight(player.x,player.z)+(player.lift||0)+battleEyeHeight(player),z:player.z};
  const to={x:from.x+Math.sin(yaw)*Math.cos(pitch)*maxDistance,y:from.y+Math.sin(pitch)*maxDistance,z:from.z-Math.cos(yaw)*Math.cos(pitch)*maxDistance};
  const hit=Math.min(battleGroundHit(from,to),...[...obstaclesAlong(from,to)].map(c=>obstacleHit(from,to,c)));
  return Number.isFinite(hit)?hit*maxDistance:null;
}
const sample=p=>({id:p.id,hp:p.hp,kills:p.kills||0,heals:p.heals||0,chips:p.chips||0,ammo:{...p.ammo},gunId:p.weapon?.id,category:p.weapon?.category,magazine:p.weapon?.magazine||0,reloading:p.reloadMs>0,healing:p.healMs>0});
export class BattlePlayerFeedback {
  reset(){this.previous=null;this.roomId=null;this.hit=null;this.notice=null;this.confirmation=null;}
  constructor(){this.reset();}
  consume(room,me,now) {
    const current=sample(me),previous=this.roomId===room.id?this.previous:null;
    this.roomId=room.id;this.previous=current;
    if(!previous){this.hit=null;this.notice=null;this.confirmation=null;return;}
    const hits=(room.events||[]).filter(e=>e.type==='hit'),damage=hits.reduce((sum,e)=>sum+(Number.isFinite(e.damage)?e.damage:0),0),kills=current.kills-previous.kills;
    if(kills>0||hits.length){const heads=hits.filter(e=>e.headshot||e.region==='head'||e.hitRegion==='head').length,bodies=hits.filter(e=>e.region==='body'||e.hitRegion==='body').length,label=heads?(bodies?'헤드·바디 적중':'헤드샷'):bodies?'바디샷':'적중';this.confirmation={text:kills>0?'처치 +'+kills:damage>0?label+' '+Number(damage.toFixed(1)):label,headshot:heads>0,until:now+(kills>0?1200:600)};}
    const hurt=(room.events||[]).filter(e=>e.type==='hurt');
    if(hurt.length){
      const last=hurt.at(-1),kind=last.cause==='zone'||last.text?.includes('자기장')?'zone':'combat';
      const damage=hurt.reduce((sum,event)=>sum+(Number.isFinite(event.damage)?event.damage:0),0)||Math.max(0,previous.hp-current.hp);
      const bearing=kind==='combat'&&Number.isFinite(last.bearing)?last.bearing:null;
      const recent=this.hit?.kind===kind&&now-this.hit.at<350?this.hit.damage:0;
      this.hit={kind,bearing,damage:damage+recent,at:now,until:now+1100};
    }
    if(!me.alive)return;
    if((room.events||[]).some(e=>e.type==='pickup')){
      let text='아이템 획득';
      if(current.gunId!==previous.gunId&&me.weapon)text=lootLabel({type:'gun',category:me.weapon.category})+' 획득 · 탄창 '+me.weapon.magazine+'발';
      else if(current.heals>previous.heals)text='회복 아이템 획득 · '+current.heals+'/2개';
      else if(current.chips>previous.chips)text='강화 칩 획득 · '+current.chips+'/6개';
      else for(const category of Object.keys(current.ammo)){const n=current.ammo[category]-(previous.ammo[category]||0);if(n>0){text=battleCategory(category).name+' 탄약 +'+n+'발';break;}}
      this.notice={text,until:now+2000};
    }else if(previous.reloading&&!current.reloading&&current.gunId===previous.gunId){
      this.notice={text:current.magazine>previous.magazine?'장전 완료 · '+current.magazine+'발':'장전 취소',until:now+1500};
    }else if(previous.healing&&!current.healing&&!(room.events||[]).some(e=>e.type==='healComplete')){
      this.notice={text:'회복 중단 · 움직이거나 공격받으면 취소돼요.',until:now+2000};
    }
  }
}
