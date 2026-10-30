import * as THREE from 'three';
import {Sky} from 'three/addons/objects/Sky.js';
import appearance from '../../../../shared/battle-appearance.json' with {type:'json'};

/** One daylight rig for real matches and the field review, including shared renderer exposure. */
export const BATTLE_DAYLIGHT=Object.freeze(appearance.daylight);
export function renderBattleDaylight(renderer,scene,camera){const mapping=renderer.toneMapping,exposure=renderer.toneMappingExposure;renderer.toneMapping=THREE.AgXToneMapping;renderer.toneMappingExposure=BATTLE_DAYLIGHT.exposure;try{renderer.render(scene,camera);}finally{renderer.toneMapping=mapping;renderer.toneMappingExposure=exposure;}}
export function createBattleDaylight(scene,{extent=42}={}){
 const profile=BATTLE_DAYLIGHT,direction=new THREE.Vector3(...profile.direction).normalize(),sky=new Sky();sky.name='Battle daylight sky';sky.scale.setScalar(1400);sky.material.uniforms.sunPosition.value.copy(direction);sky.material.uniforms.turbidity.value=3.8;sky.material.uniforms.rayleigh.value=1.5;sky.material.uniforms.mieCoefficient.value=.004;
 if(sky.material.uniforms.showSunDisc)sky.material.uniforms.showSunDisc.value=false;
 if(sky.material.uniforms.cloudCoverage)sky.material.uniforms.cloudCoverage.value=.18;
 const fog=new THREE.Fog('#cad4da',135,340);scene.add(sky);scene.background=new THREE.Color('#cad4da');scene.fog=fog;scene.environmentIntensity=profile.environmentIntensity;
 const hemi=new THREE.HemisphereLight(profile.skyColor,profile.groundColor,profile.hemisphereIntensity);hemi.name='Battle diffuse sky fill';scene.add(hemi);
 const sun=new THREE.DirectionalLight(profile.sunColor,profile.sunIntensity);sun.name='Battle afternoon sun';sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-extent,right:extent,top:extent,bottom:-extent,near:.1,far:450});sun.shadow.bias=-.00006;sun.shadow.normalBias=.018;sun.shadow.radius=2;scene.add(sun,sun.target);
 let environment=null,disposed=false,shadowRate=null,lastShadowAt=-Infinity;const offset=direction.clone().multiplyScalar(160);
 function focus(point){sun.target.position.copy(point);sun.position.copy(point).add(offset);}
 focus(new THREE.Vector3());
 function setShadowRate(fps){shadowRate=Number.isFinite(fps)?Math.max(0,fps):null;lastShadowAt=-Infinity;sun.shadow.autoUpdate=shadowRate===null;sun.shadow.needsUpdate=shadowRate!==0;}
 function updateShadow(now=performance.now()){
  if(shadowRate===null)return false;
  if(!sun.castShadow||shadowRate===0){sun.shadow.needsUpdate=false;return false;}
  if(now-lastShadowAt<1000/shadowRate){sun.shadow.needsUpdate=false;return false;}
  lastShadowAt=now;sun.shadow.needsUpdate=true;return true;
 }
 function prepare(renderer){if(environment||disposed)return;const generator=new THREE.PMREMGenerator(renderer),environmentScene=new THREE.Scene(),copy=sky.clone();copy.material=sky.material.clone();environmentScene.add(copy);environment=generator.fromScene(environmentScene,.045,.1,1800);scene.environment=environment.texture;copy.material.dispose();generator.dispose();}
 function render(renderer,camera,now=performance.now()){updateShadow(now);prepare(renderer);renderBattleDaylight(renderer,scene,camera);}
 function dispose(){if(disposed)return;disposed=true;if(scene.environment===environment?.texture)scene.environment=null;environment?.dispose();sky.geometry.dispose();sky.material.dispose();sky.removeFromParent();hemi.removeFromParent();sun.removeFromParent();sun.target.removeFromParent();sun.shadow.map?.dispose();}
 return {sun,hemi,sky,fog,direction,focus,setShadowRate,updateShadow,prepare,render,dispose};
}
