import {battleKeyLabel} from './battleControls.js';
export class BattleOnboarding {
 constructor(storage,key){this.storage=storage;this.key=key;try{this.enabled=storage.getItem(key)!=='done'&&storage.getItem(key)!=='skip';}catch{this.enabled=true;}this.reset();}
 reset(){this.room=null;this.steps={weapon:false,aim:false,reload:false,zone:false};this.previous=null;}
 setEnabled(on){this.enabled=on;this.reset();try{this.storage.setItem(this.key,on?'active':'skip');}catch{}}
 observe(room,me,{scoped=false,mapOpen=false,interactive=true}={}){
  if(!this.enabled||room?.id==='training'||room?.phase!=='playing'||!me?.alive)return;
  if(this.room!==room.id){this.reset();this.room=room.id;}
  const g=me.weapon,old=this.previous;this.steps.weapon ||=!!g;
  this.steps.aim ||=!!g&&scoped&&interactive;
  this.steps.reload ||=!!g&&old?.gun===g.id&&old.reload>0&&!me.reloadMs&&g.magazine>old.magazine;
  const circle=room.nextZone||{x:room.zoneCenter?.[0]||0,z:room.zoneCenter?.[1]||0,radius:room.zone[0]};
  const safe=Math.hypot(me.x-circle.x,me.z-circle.z)<=circle.radius;
  this.steps.zone ||=safe&&(mapOpen||old?.unsafe===true);
  this.previous={gun:g?.id,magazine:g?.magazine||0,reload:me.reloadMs||0,unsafe:!safe};
  if(Object.values(this.steps).every(Boolean)){this.enabled=false;try{this.storage.setItem(this.key,'done');}catch{}}
 }
 hint(bindings,room,me){
  if(!this.enabled||!me?.alive||room?.id==='training'||room?.phase!=='playing')return '';
  const key=a=>battleKeyLabel(bindings[a]),done=Object.values(this.steps).filter(Boolean).length;
  let text=!this.steps.weapon?`총부터 찾아보세요 · 가까이 가서 [${key('pickup')}] 줍기`:!this.steps.aim?`[${key('scope')}] / 우클릭으로 조준 · 다시 눌러 해제`:!this.steps.reload?`발사 후 [${key('reload')}] 장전 · 완료될 때까지 기다리세요`:`[${key('map')}] 지도로 다음 원 확인 · 원 밖이면 안으로 이동`;
  if(me.weapon?.magazine===0&&me.ammo?.[me.weapon.category]===0)text='탄약이 떨어졌어요 · 다른 총이나 같은 종류 탄약을 찾아보세요';
  return `첫 경기 안내 ${done}/4\n${text}\nEsc 메뉴에서 안내 끄기`;
 }
}
