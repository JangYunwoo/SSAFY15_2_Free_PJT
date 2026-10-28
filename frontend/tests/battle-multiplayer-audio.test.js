import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {audibleEvents,relativeAudioPosition,BattleSoundStream} from '../src/game/minigames/battleSpatialAudio.js';
import {BattlePresentation} from '../src/game/minigames/battlePresentation.js';
import {ReviewAudio} from '../src/review/effects.js';

// Regression: repeated cue IDs in one incoming frame must not double a gunshot.
test('multiplayer sound cues deduplicate one frame and reject malformed weapon records',()=>{
  const cue={id:7,at:1,kind:'shot',category:'rifle',bearing:0,gain:.8};
  assert.deepEqual(audibleEvents({audio:[cue,{...cue},{...cue,id:8,category:'missing'}]},0),[cue]);
  assert.deepEqual(audibleEvents({audio:{invalid:true}},0),[]);
});

test('world bearings become listener-relative front/right/rear/left under yaw rotation',()=>{
  const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
  for(const yaw of [0,Math.PI/2,Math.PI,-Math.PI/2])for(const [relative,x,z]of [[0,0,-1],[Math.PI/2,1,0],[Math.PI,0,1],[-Math.PI/2,-1,0]]){
    const p=relativeAudioPosition(yaw+relative,yaw);near(p.x,x);near(p.z,z);near(p.y,0);
  }
});

function soundFixture(){
  const calls=[],stops=[],audio={setYaw(yaw){this.yaw=yaw;},stop:tag=>stops.push(tag),play:async(id,options)=>calls.push({id,...options})};
  return {audio,calls,stops,stream:new BattleSoundStream(audio)};
}
const shot=(id,extra={})=>({id,kind:'shot',category:'rifle',bearing:Math.PI/2,gain:.4,occluded:false,...extra});

test('same-room repeated snapshots and reconnect do not replay old sounds; new rooms reset IDs',()=>{
  const {stream,calls,audio}=soundFixture(),cue=shot(12);
  stream.consume({id:'one',audio:[cue]},0,100);
  stream.consume({id:'one',audio:[cue,shot(13)]},Math.PI/2,200);
  stream.suspend();assert.equal(stream.heardCue,null);
  stream.consume({id:'one',audio:[cue,shot(13)]},Math.PI,300);
  assert.equal(calls.length,2);assert.equal(audio.yaw,Math.PI);
  stream.consume({id:'two',audio:[shot(1)]},0,400);assert.equal(calls.length,3);assert.equal(stream.lastId,1);
});

test('coarse hidden-player cues preserve gain and bearing without requiring actor coordinates',()=>{
  const {stream,calls}=soundFixture();const cue=shot(1,{gain:.11,occluded:true,distanceBand:'far'});
  const caption=stream.consume({id:'r',audio:[cue]},.5,1000);
  assert.deepEqual(calls,[{id:'fire_rifle_01',tag:'remote-shot',gain:.11,bearing:Math.PI/2,occluded:true}]);
  assert.equal(caption.until,2200);assert.equal(caption.occluded,true);assert.equal(caption.actor,undefined);assert.equal(caption.x,undefined);
  stream.consume({id:'r',audio:[shot(2,{self:true})]},0,1100);
  assert.equal(calls.at(-1).bearing,undefined,'spectator-heard subject is centered');
  assert.equal(stream.heardCue.id,1,'subject sound does not add directional captions');
});

test('own confirmed effects and remote hearing cues each dispatch exactly one gunshot',()=>{
  const game={scene:new THREE.Scene(),yaw:0,opponents:new Map()},p=new BattlePresentation(game);p.combat.dispose();
  const {audio,calls,stream}=soundFixture(),own=[];
  Object.assign(p,{ready:true,audio,spatialAudio:stream,weaponAudio:{stop(){},shot(category){own.push(category);return Promise.resolve();}},lastRoom:'r',lastPhase:'playing',clips:{},fx:{spawn(){},cancel(){}},combat:{shot(){}},zones:{root:{},update(){}},world:{supply:{visible:false,getObjectByName(){}}}});
  const me={id:'me',alive:true,visible:true,x:0,z:0,weapon:{id:'w1',category:'rifle',magazine:2}},other={...me,id:'other',weapon:{id:'w2',category:'rifle',magazine:2}};
  const room={id:'r',you:'me',phase:'playing',players:[me,other],audio:[shot(10)],effects:[{id:1,type:'shot',actor:'me',category:'rifle',x:0,y:1,z:0},{id:2,type:'shot',actor:'other',category:'rifle',x:2,y:1,z:0}],zone:[110,0,0]};
  p.consume(room,me);p.consume(room,me);
  assert.deepEqual(own,['rifle']);assert.equal(calls.filter(c=>c.id.startsWith('fire_')).length,1);
});

test('disconnect cancels delayed remote decoding and preserves the same-room cursor',async()=>{
  const audio=new ReviewAudio({sounds:[]});audio.enabled=true;
  let resolveBuffer,created=0;audio.buffer=()=>new Promise(resolve=>{resolveBuffer=resolve;});audio.context={currentTime:0,createBufferSource(){created++;throw Error('stale voice must not start');}};
  const stream=new BattleSoundStream(audio);stream.consume({id:'r',audio:[shot(9)]},0,100);
  const presentation={audio,spatialAudio:stream,weaponAudio:{stop(){}},heardCue:shot(9)};
  BattlePresentation.prototype.connectionChanged.call(presentation,'offline');resolveBuffer({});await Promise.resolve();await Promise.resolve();
  assert.equal(created,0);assert.equal(audio.enabled,true);assert.equal(stream.lastId,9);assert.equal(presentation.heardCue,null);
  BattlePresentation.prototype.connectionChanged.call(presentation,'online');assert.equal(created,0);
});
