export const BATTLE_QUALITY={low:{name:'가벼움',ratio:.75,shadow:0},balanced:{name:'균형',ratio:1,shadow:1024},high:{name:'선명함',ratio:1.5,shadow:2048}};
export class BattleFrameStats {
 constructor(){this.reset();}
 reset(){this.samples=[];this.last=null;this.calls=0;this.triangles=0;}
 sample(now,active,info={}){if(!active){this.last=null;return;}if(this.last!==null){const dt=now-this.last;if(dt>0&&dt<=2000){this.samples.push(dt);if(this.samples.length>1200)this.samples.shift();}}this.last=now;this.calls=info.calls||0;this.triangles=info.triangles||0;}
 view(){const values=[...this.samples].sort((a,b)=>a-b),q=n=>values.length?values[Math.max(0,Math.min(values.length-1,Math.ceil(values.length*n)-1))]:null;return {samples:values.length,medianMs:q(.5),p95Ms:q(.95),fps:q(.5)?1000/q(.5):null,calls:this.calls,triangles:this.triangles};}
}
export function battlePerformanceText(stats){const v=stats.view();return v.samples<30?'프레임 측정 대기 · 메뉴를 닫고 플레이해 주세요.':`이 기기 최근 ${v.samples}프레임 · 중앙 ${v.fps.toFixed(0)} FPS · 느린 구간 ${v.p95Ms.toFixed(1)}ms · 그리기 ${v.calls}회 · 삼각형 ${v.triangles.toLocaleString()}개`;}
export function applyBattleQuality(game,renderer){
 const id=game.controls.graphics||'high',p=BATTLE_QUALITY[id];
 if(game.qualityRenderer===renderer&&game.qualityApplied===id)return;
 game.frameStats?.reset();
 if(!game.qualityRenderer){game.qualityOriginal={ratio:renderer.getPixelRatio(),shadow:renderer.shadowMap.enabled};game.qualityRenderer=renderer;}
 renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio||1,p.ratio));renderer.shadowMap.enabled=!!p.shadow;
 const sun=game.daylight.sun;sun.castShadow=!!p.shadow;
 if(p.shadow&&sun.shadow.mapSize.x!==p.shadow){sun.shadow.map?.dispose();sun.shadow.map=null;sun.shadow.mapSize.set(p.shadow,p.shadow);}
 renderer.getSize(game.qualitySize??={set(x,y){this.x=x;this.y=y;return this;}});renderer.setSize(game.qualitySize.x,game.qualitySize.y,false);game.qualityApplied=id;
}
export function restoreBattleQuality(game){const r=game.qualityRenderer,o=game.qualityOriginal;if(r&&o){r.setPixelRatio(o.ratio);r.shadowMap.enabled=o.shadow;r.getSize(game.qualitySize);r.setSize(game.qualitySize.x,game.qualitySize.y,false);}game.qualityRenderer=null;game.qualityApplied=null;}
