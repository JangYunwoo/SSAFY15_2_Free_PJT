export const BATTLE_QUALITY={low:{name:'가벼움',ratio:.75,shadow:0,shadowRate:0,scatter:.45,effects:.5,terrain:0},balanced:{name:'균형',ratio:1,shadow:1024,shadowRate:20,scatter:.75,effects:.75,terrain:1},high:{name:'선명함',ratio:1.5,shadow:2048,shadowRate:30,scatter:1,effects:1,terrain:1}};
const FRAME_PRIORITY=[{ratio:.75,shadow:512,shadowRate:15,scatter:.45,effects:.5,terrain:0},{ratio:1,shadow:1024,shadowRate:20,scatter:.75,effects:.75,terrain:1},{ratio:1.5,shadow:2048,shadowRate:30,scatter:1,effects:1,terrain:1}];

/** React to sustained frame pressure, not one slow frame or menu/background time. */
export class BattleGraphicsBudget {
 constructor(maxTier=2){this.maxTier=maxTier;this.tier=Math.min(1,maxTier);this.last=null;this.average=1000/60;this.bad=0;this.good=0;this.downAfter=0;this.upAfter=0;}
 update(now,active){
  if(!active){this.last=null;this.average=1000/60;this.bad=this.good=0;return this.tier;}
  const dt=this.last===null?0:now-this.last;this.last=now;
  if(dt<=0||dt>250){this.average=1000/60;this.bad=this.good=0;return this.tier;}
  this.average+=(dt-this.average)*.08;
  if(this.average>18.5){this.bad+=dt;this.good=0;}
  else if(this.average<12){this.good+=dt;this.bad=0;}
  else{this.bad=Math.max(0,this.bad-dt);this.good=Math.max(0,this.good-dt);}
  if(this.bad>=750&&this.tier>0&&now>=this.downAfter){this.tier--;this.bad=this.good=0;this.downAfter=now+3000;this.upAfter=now+60000;}
  else if(this.good>=15000&&this.tier<this.maxTier&&now>=this.upAfter){this.tier++;this.bad=this.good=0;this.downAfter=now+1500;this.upAfter=now+30000;}
  return this.tier;
 }
}
export class BattleFrameStats {
 constructor(){this.reset();}
 reset(){this.samples=[];this.last=null;this.calls=0;this.triangles=0;}
 sample(now,active,info={}){if(!active){this.last=null;return;}if(this.last!==null){const dt=now-this.last;if(dt>0&&dt<=2000){this.samples.push(dt);if(this.samples.length>1200)this.samples.shift();}}this.last=now;this.calls=info.calls||0;this.triangles=info.triangles||0;}
 view(){const values=[...this.samples].sort((a,b)=>a-b),q=n=>values.length?values[Math.max(0,Math.min(values.length-1,Math.ceil(values.length*n)-1))]:null;return {samples:values.length,medianMs:q(.5),p95Ms:q(.95),fps:q(.5)?1000/q(.5):null,calls:this.calls,triangles:this.triangles};}
}
export function battlePerformanceText(stats){const v=stats.view();return v.samples<30?'프레임 측정 대기 · 메뉴를 닫고 플레이해 주세요.':`이 기기 최근 ${v.samples}프레임 · 중앙 ${v.fps.toFixed(0)} FPS · 느린 구간 ${v.p95Ms.toFixed(1)}ms · 그리기 ${v.calls}회 · 삼각형 ${v.triangles.toLocaleString()}개`;}
export function applyBattleQuality(game,renderer){
 const id=game.controls.graphics||'high',maximum=BATTLE_QUALITY[id],adaptive=game.controls.adaptiveGraphics===true&&id!=='low',settingsKey=id+':'+adaptive;
 if(game.qualityRenderer!==renderer||game.qualitySettingsKey!==settingsKey){
  game.qualityBudget=adaptive?new BattleGraphicsBudget(id==='high'?2:1):null;game.qualitySettingsKey=settingsKey;game.frameStats?.reset();
 }
 const active=game.firstPerson&&!game.localMenu&&!globalThis.document?.hidden&&game.snapshot?.phase==='playing';
 const tier=game.qualityBudget?.update(performance.now(),active),p=adaptive?(FRAME_PRIORITY[tier]||maximum):maximum;
 const ratio=Math.min(globalThis.devicePixelRatio||1,maximum.ratio,p.ratio),shadow=Math.min(maximum.shadow,p.shadow),shadowRate=shadow?Math.min(maximum.shadowRate,p.shadowRate):0,workload={scatter:Math.min(maximum.scatter,p.scatter),effects:Math.min(maximum.effects,p.effects),terrain:Math.min(maximum.terrain,p.terrain)},profileKey=settingsKey+':'+ratio+':'+shadow+':'+shadowRate+':'+workload.scatter+':'+workload.effects+':'+workload.terrain;
 game.presentation?.setQuality?.(workload);
 if(game.qualityRenderer===renderer&&game.qualityProfileKey===profileKey)return;
 if(!game.qualityRenderer){game.qualityOriginal={ratio:renderer.getPixelRatio(),shadow:renderer.shadowMap.enabled};game.qualityRenderer=renderer;}
 renderer.setPixelRatio(ratio);renderer.shadowMap.enabled=!!shadow;
 const sun=game.daylight.sun;sun.castShadow=!!shadow;
 game.daylight.setShadowRate?.(shadowRate);
 if(shadow&&sun.shadow.mapSize.x!==shadow){sun.shadow.map?.dispose();sun.shadow.map=null;sun.shadow.mapSize.set(shadow,shadow);sun.shadow.needsUpdate=true;}
 renderer.getSize(game.qualitySize??={set(x,y){this.x=x;this.y=y;return this;}});renderer.setSize(game.qualitySize.x,game.qualitySize.y,false);game.qualityApplied=id;game.qualityProfileKey=profileKey;
}
export function restoreBattleQuality(game){const r=game.qualityRenderer,o=game.qualityOriginal;if(r&&o){r.setPixelRatio(o.ratio);r.shadowMap.enabled=o.shadow;r.getSize(game.qualitySize);r.setSize(game.qualitySize.x,game.qualitySize.y,false);}game.daylight?.setShadowRate?.(null);game.presentation?.setQuality?.({scatter:1,effects:1,terrain:1});game.qualityRenderer=null;game.qualityApplied=null;game.qualityProfileKey=null;game.qualitySettingsKey=null;game.qualityBudget=null;}
