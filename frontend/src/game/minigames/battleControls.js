export const CONTROL_KEY = 'seoul-island-battle-controls-v1';
export const BATTLE_HUD_LAYOUTS = Object.freeze([
  {id:'spread',name:'A-1 기본 분산형',description:'체력 왼쪽 아래 · 무기 오른쪽 아래 · 지도 오른쪽 위'},
  {id:'combat',name:'A-2 전투 집중형',description:'체력과 무기를 하단 중앙 양옆에서 확인'},
  {id:'explore',name:'A-3 탐색 우선형',description:'지도 왼쪽 위 · 경기 정보 오른쪽 위 · 기본 배치'},
]);
export const BATTLE_ACTIONS = {
  forward:['앞으로','KeyW'], back:['뒤로','KeyS'], left:['왼쪽','KeyA'], right:['오른쪽','KeyD'],
  sprint:['달리기','ShiftLeft'],crouch:['웅크리기 전환','KeyC'],prone:['엎드리기 전환','KeyX'],vault:['낮은 장애물 넘기','Space'],help:['조작 도움말','KeyH'],
  pickup:['줍기','KeyE'], reload:['장전','KeyR'], scope:['조준 전환','KeyQ'], view:['시점 전환','KeyV'],
  heal:['회복','Digit3'], drop:['버리기','KeyG'], map:['지도','KeyM'], sound:['소리','KeyB'], cycleLoot:['주울 아이템 변경','KeyZ'], shoulder:['어깨 전환','KeyT'],
};
export const BINDABLE_KEYS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(k=>'Key'+k).concat(['Digit1','Digit2','Digit3','Digit4','Digit5','ShiftLeft','ShiftRight','ControlLeft','ControlRight','Space']);
// 1 / 2 and Escape are reserved so a remap cannot strand weapon selection or menus.
export const DEFAULT_CONTROLS = Object.freeze({hudLayout:'explore',sensitivity:.7, sensitivityMode:'relative',dpiDeclared:800,targetCm360:40,calibrationScale:1,ads:.55,aimMode:'toggle', invertY:false, rawInput:true, crosshair:1.2,audioCaptions:false,autoAmmo:true,sprintToggle:false,motionEnabled:true,weaponSway:1,cameraShake:1,damageMask:1,adaptiveGraphics:true,graphics:'high',
  bindings:Object.freeze(Object.fromEntries(Object.entries(BATTLE_ACTIONS).map(([id,[,key]])=>[id,key])))});
const bounded = (v,min,max,fallback) => typeof v==='number'&&Number.isFinite(v)?Math.max(min,Math.min(max,v)):fallback;
export function normalizeBattleControls(value={}) {
  if(!value||typeof value!=='object')value={};
  const bindings={...DEFAULT_CONTROLS.bindings}, candidate=value.bindings;
  if(candidate&&typeof candidate==='object') {
    const next=Object.fromEntries(Object.keys(bindings).map(id=>[id,candidate[id]??bindings[id]]));
    // A new action must not erase a player's older custom key layout.
    for(const id of ['cycleLoot','shoulder','sprint','crouch','vault','prone','help'])if(candidate[id]===undefined&&Object.entries(next).some(([other,key])=>other!==id&&key===next[id])){
      next[id]=BINDABLE_KEYS.find(key=>!['Digit1','Digit2'].includes(key)&&!Object.values(next).includes(key))||next[id];
    }
    const keys=Object.values(next);
    if(keys.every(k=>BINDABLE_KEYS.includes(k)&&!['Digit1','Digit2'].includes(k))&&new Set(keys).size===keys.length)Object.assign(bindings,next);
  }
  return {hudLayout:BATTLE_HUD_LAYOUTS.some(layout=>layout.id===value.hudLayout)?value.hudLayout:DEFAULT_CONTROLS.hudLayout,
    sensitivity:bounded(value.sensitivity,.2,2,.7),sensitivityMode:value.sensitivityMode==='cm360'?'cm360':'relative',
    dpiDeclared:bounded(value.dpiDeclared,100,32000,800),targetCm360:bounded(value.targetCm360,5,200,40),calibrationScale:bounded(value.calibrationScale,.1,10,1),ads:bounded(value.ads,.2,1.2,.55),aimMode:value.aimMode==='hold'?'hold':'toggle',
    invertY:value.invertY===true,rawInput:value.rawInput!==false,crosshair:bounded(value.crosshair,1,2,1.2),audioCaptions:value.audioCaptions===true,autoAmmo:value.autoAmmo!==false,sprintToggle:value.sprintToggle===true,
    motionEnabled:value.motionEnabled!==false,weaponSway:bounded(value.weaponSway,0,1,1),cameraShake:bounded(value.cameraShake,0,1,1),damageMask:bounded(value.damageMask,0,1,1),adaptiveGraphics:value.adaptiveGraphics!==false,graphics:['low','balanced','high'].includes(value.graphics)?value.graphics:'high',bindings};
}
export function loadBattleControls(storage) {try{return normalizeBattleControls(JSON.parse(storage.getItem(CONTROL_KEY)));}catch{return normalizeBattleControls();}}
export function saveBattleControls(storage,value) {try{storage.setItem(CONTROL_KEY,JSON.stringify(normalizeBattleControls(value)));return true;}catch{return false;}}
export function battleLook(yaw,pitch,dx,dy,settings,scoped=false) {
  const gain=battleRadiansPerCount(settings)*(scoped?settings.ads:1);
  const next=yaw+(Number.isFinite(dx)?dx:0)*gain;
  // Preserve this game's positive-yaw convention and server pitch bounds.
  return {yaw:Math.atan2(Math.sin(next),Math.cos(next)),pitch:Math.max(-1.1,Math.min(1.1,pitch-(Number.isFinite(dy)?dy:0)*gain*(settings.invertY?-1:1)))};
}
export function battleRadiansPerCount(settings){
  return settings.sensitivityMode==='cm360'
    ?2*Math.PI*2.54/(bounded(settings.dpiDeclared,100,32000,800)*bounded(settings.targetCm360,5,200,40))*bounded(settings.calibrationScale,.1,10,1)
    :.0023*bounded(settings.sensitivity,.2,2,.7);
}
export const battleKeyLabel = key => ({ShiftLeft:'Shift',ShiftRight:'오른쪽 Shift',ControlLeft:'Ctrl',ControlRight:'오른쪽 Ctrl',Space:'Space'}[key]||key.replace(/^Key|^Digit/,''));
export function battleAction(code,settings) {return Object.keys(BATTLE_ACTIONS).find(id=>settings.bindings[id]===code);}
export function rebindBattleAction(settings,action,key) {
  if(!BATTLE_ACTIONS[action]||!BINDABLE_KEYS.includes(key)||['Digit1','Digit2'].includes(key))return '1·2는 무기 교체 전용입니다.';
  const duplicate=Object.keys(settings.bindings).find(id=>id!==action&&settings.bindings[id]===key);
  if(duplicate)return `${battleKeyLabel(key)} 키는 ‘${BATTLE_ACTIONS[duplicate][0]}’에서 사용 중입니다.`;
  settings.bindings[action]=key;return '';
}
export function battleMoveInput(keys,settings,enabled) {
  if(!enabled)return {x:0,z:0};const b=settings.bindings;
  return {x:Number(keys.has(b.right)||keys.has('ArrowRight'))-Number(keys.has(b.left)||keys.has('ArrowLeft')),
    z:Number(keys.has(b.back)||keys.has('ArrowDown'))-Number(keys.has(b.forward)||keys.has('ArrowUp'))};
}
export function battleAimState(mode,current,pressed){return mode==='hold'?!!pressed:(pressed?!current:!!current);}
