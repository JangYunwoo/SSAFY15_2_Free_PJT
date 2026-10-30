import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {relativeAudioPosition,positionAudioVoice,audibleEvents,audioCaption} from '../src/game/minigames/battleSpatialAudio.js';
import {battleCameraFrame,easeBattleCamera,cameraBodyOpacity} from '../src/game/minigames/battleCamera.js';
import {localBodyFade,damageRecapText} from '../src/game/minigames/battleExperience.js';
import {BattleTraining} from '../src/game/minigames/battleTraining.js';
import {normalizeBattleControls,DEFAULT_CONTROLS} from '../src/game/minigames/battleControls.js';
import {ReviewAudio} from '../src/review/effects.js';

test('audio stays in world direction when the listener turns, including rear bearings',()=>{
  const right=relativeAudioPosition(Math.PI/2,0);assert.ok(Math.abs(right.x-1)<1e-10);
  assert.ok(relativeAudioPosition(Math.PI,0).z>.99);assert.ok(relativeAudioPosition(0,Math.PI/2).x<-.99);
  const param=()=>({setValueAtTime(v){this.value=v;}}),voice={bearing:Math.PI/2,panner:{positionX:param(),positionY:param(),positionZ:param()}};
  positionAudioVoice(voice,Math.PI/2);assert.ok(Math.abs(voice.panner.positionX.value)<1e-10);assert.ok(voice.panner.positionZ.value<-.99);
});
test('overlapping audio snapshots are deduplicated and captions use approximate direction only',()=>{
  const events=[{id:1,kind:'shot',bearing:Math.PI/2,gain:.3,distanceBand:'mid',occluded:true},{id:2,kind:'step',bearing:0,gain:.5},{id:3,kind:'other',bearing:0,gain:1}];
  assert.deepEqual(audibleEvents({audio:events},1).map(e=>e.id),[2]);assert.deepEqual(audibleEvents({},0),[]);
  assert.match(audioCaption(events[0],0),/총성 · 오른쪽 · 중간 거리 · 장애물 너머/);assert.match(audioCaption(events[0],Math.PI/2),/정면/);
});
test('Web Audio connects an occlusion filter and HRTF panner, rotates and cleans each voice',async()=>{
  const links=[],nodes=[];const node=(id)=>{const n={id,connect(other){links.push([id,other.id]);return other;},disconnect(){this.disconnected=true;}};nodes.push(n);return n;};
  const parameter=()=>({value:0,setValueAtTime(value){this.value=value;}});
  const context={currentTime:0,destination:{id:'output'},createBufferSource(){return Object.assign(node('source'),{start(){},stop(){this.onended?.();}});},createGain(){return Object.assign(node('gain'),{gain:parameter()});},createBiquadFilter(){return Object.assign(node('filter'),{frequency:parameter()});},createPanner(){return Object.assign(node('panner'),{panningModel:'equalpower',positionX:parameter(),positionY:parameter(),positionZ:parameter()});}};
  const audio=new ReviewAudio({sounds:[{id:'shot',gain:1}]});audio.context=context;audio.enabled=true;audio.buffer=async()=>({});
  const voice=await audio.play('shot',{bearing:Math.PI/2,occluded:true,gain:.4});assert.equal(voice.panner.panningModel,'HRTF');assert.equal(voice.panner.rolloffFactor,0);assert.equal(voice.filter.frequency.value,1400);assert.deepEqual(links,[['source','filter'],['filter','panner'],['panner','gain'],['gain','output']]);
  audio.setYaw(Math.PI/2);assert.ok(Math.abs(voice.panner.positionX.value)<1e-10);audio.stop();assert.equal(audio.voices.size,0);assert.ok(nodes.every(n=>n.disconnected));
});
test('shoulder switching preserves canonical aim and obstacle contraction recovers without overshoot',()=>{
  const args=[{x:0,z:100},0,0,[],[],'me',85];const right=battleCameraFrame(...args,1),left=battleCameraFrame(...args,-1);
  assert.deepEqual(left.target,right.target);assert.deepEqual(left.eye,right.eye);assert.ok(left.position.x<0&&right.position.x>0);
  const recovered=easeBattleCamera(right,.8,.016);assert.ok(recovered.distance>.8&&recovered.distance<right.distance);assert.deepEqual(recovered.target,right.target);
  const blocked={...right,distance:.4,position:{...right.eye,z:right.eye.z+.4}};assert.equal(easeBattleCamera(blocked,3,.016),blocked);assert.equal(cameraBodyOpacity(.8),0);assert.equal(cameraBodyOpacity(4),1);assert.ok(cameraBodyOpacity(1.8)<.5);
});
test('local body fading never mutates a material shared with another avatar and is reversible',()=>{
  const material=new THREE.MeshBasicMaterial(),root=new THREE.Group();const a=new THREE.Mesh(new THREE.BoxGeometry(),material),b=a.clone();root.add(a,b);const opponent=a.clone();
  const fade=localBodyFade(root);fade.set(.2);assert.notEqual(a.material,material);assert.equal(a.material,b.material);assert.equal(opponent.material.opacity,1);assert.equal(a.material.opacity,.2);assert.equal(a.material.depthWrite,false);
  const cloned=a.material;let disposed=0;cloned.addEventListener('dispose',()=>disposed++);fade.set(1);assert.equal(a.material.opacity,1);assert.equal(a.material.transparent,false);fade.dispose();assert.equal(a.material,material);assert.equal(disposed,1);material.dispose();a.geometry.dispose();
});
test('new shoulder binding preserves older custom T layouts and captions remain opt-in',()=>{
  const old={...DEFAULT_CONTROLS.bindings,forward:'KeyT'};delete old.shoulder;const controls=normalizeBattleControls({bindings:old});assert.equal(controls.bindings.forward,'KeyT');assert.notEqual(controls.bindings.shoulder,'KeyT');assert.equal(new Set(Object.values(controls.bindings)).size,Object.keys(controls.bindings).length);assert.equal(controls.audioCaptions,false);assert.equal(normalizeBattleControls({audioCaptions:true}).audioCaptions,true);
});
test('range uses fixed weapon stats and removed upgrade actions create no state',()=>{
  const range=new BattleTraining('pistol',{},{}),p=range.room.players[0];range.action('upgradeOpen');range.action('upgrade',-1,{token:'old',choice:'power'});
  range.tick(.05,{x:1,z:0,yaw:0,pitch:0,fire:false});assert.ok(p.x>0);assert.equal(p.weapon.magazine,8);
  for(const key of ['chips','choices','upgradeToken','upgradeMs'])assert.equal(key in p,false);
  assert.equal('mods' in p.weapon,false);range.tick(.05,{x:0,z:0,yaw:0,pitch:0,fire:true});assert.equal(p.weapon.magazine,7);
});
test('recap explains lethal cause, weapon and approximate range without exposing hidden identifiers',()=>{
  const recap=damageRecapText({cause:'combat',at:14,entries:[{at:13,cause:'combat',weapon:'rifle',distance:20,damage:30,source:'secret',x:99},{at:14,cause:'zone',weapon:'zone',distance:null,damage:2}]});
  assert.equal(recap.reason,'교전 중 탈락');assert.match(recap.rows[0],/자기장 · -2 HP/);assert.match(recap.rows[1],/1.0초 전 · 라이플 · 약 20m · -30 HP/);assert.ok(!recap.rows.join('').includes('secret'));assert.deepEqual(damageRecapText(null).rows,[]);
});
