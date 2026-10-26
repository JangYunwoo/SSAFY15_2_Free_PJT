import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {BattleWeaponAudio,rifleSoundForHold,WEAPON_SOUND_IDS} from '../src/game/minigames/battleWeaponAudio.js';
import {ReviewAudio} from '../src/review/effects.js';

function fixture(){
  const calls=[],stops=[];
  const audio={enabled:true,stop:tag=>stops.push(tag),play:async(id,options)=>calls.push({id,...options}),fire:async(category,options)=>calls.push({category,...options})};
  return {controller:new BattleWeaponAudio(audio),audio,calls,stops};
}
const held=(controller,now,options={})=>controller.update(now,{active:true,weaponId:'rifle',...options});

test('rifle changes recording at exactly one and two seconds, without predicting shots',()=>{
  assert.equal(rifleSoundForHold(999.99),'fire_rifle_01');
  assert.equal(rifleSoundForHold(1000),'fire_rifle_burst');
  assert.equal(rifleSoundForHold(1999.99),'fire_rifle_burst');
  assert.equal(rifleSoundForHold(2000),'fire_rifle_auto');
  const {controller,calls}=fixture();held(controller,0);held(controller,3000);
  assert.equal(calls.length,0,'holding without a confirmed shot makes no sound');
});

test('confirmed rifle fire progresses from single to burst to a single automatic loop',async()=>{
  const {controller,calls}=fixture();held(controller,0);
  for(let now=0;now<=3000;now+=100){
    if(now%200===0)await controller.shot('rifle',{now,gain:.8});
    held(controller,now);
  }
  assert.equal(calls.filter(c=>c.id==='fire_rifle_01').length,5);
  assert.equal(calls.filter(c=>c.id==='fire_rifle_burst').length,1);
  assert.equal(calls.find(c=>c.id==='fire_rifle_burst').loop,false);
  assert.equal(calls.filter(c=>c.id==='fire_rifle_auto').length,1);
  assert.equal(calls.find(c=>c.id==='fire_rifle_auto').loop,true);
  assert.ok(calls.every(c=>c.gain===.8));
});

test('frame updates switch at thresholds between authoritative shot events',async()=>{
  const {controller,calls}=fixture();held(controller,0);
  await controller.shot('rifle',{now:900});held(controller,1000);
  await controller.shot('rifle',{now:1900});held(controller,2000);
  assert.deepEqual(calls.map(c=>c.id),['fire_rifle_01','fire_rifle_burst','fire_rifle_auto']);
});

test('release and gameplay interruptions stop loops and reset the next hold',async()=>{
  for(const reason of ['release','reload','empty','heal','death','menu','disconnect','blur','vault']){
    const {controller,calls,stops}=fixture();held(controller,0);
    await controller.shot('rifle',{now:2100});
    controller.update(2101,{active:false});
    assert.equal(controller.mode,null,reason);assert.equal(stops.at(-1),'rifle-fire');
    held(controller,3000);await controller.shot('rifle',{now:3000});
    assert.equal(calls.at(-1).id,'fire_rifle_01',reason);
  }
});

test('weapon swaps and stale shot events cannot keep automatic fire running',async()=>{
  const {controller,calls}=fixture();held(controller,0);
  await controller.shot('rifle',{now:2100});held(controller,2600);
  assert.equal(controller.mode,null);held(controller,2700);
  assert.equal(calls.length,1,'a stale loop does not restart without another shot');
  held(controller,2800,{weaponId:'different-rifle'});
  await controller.shot('rifle',{now:2801});assert.equal(calls.at(-1).id,'fire_rifle_01');
});

test('a click released before confirmation still plays one shot; sidearms keep per-shot audio',async()=>{
  const {controller,calls}=fixture();held(controller,0);controller.stop();
  await controller.shot('rifle',{now:50});await controller.shot('pistol',{gain:.7});await controller.shot('shotgun',{gain:.6});
  assert.equal(calls[0].id,'fire_rifle_01');assert.equal(calls[0].tag,'rifle-shot');
  assert.deepEqual(calls.slice(1),[{category:'pistol',gain:.7},{category:'shotgun',gain:.6}]);
});

test('muting during a hold cancels the loop and re-enabling starts a fresh timeline',async()=>{
  const {controller,audio,calls}=fixture();held(controller,0);await controller.shot('rifle',{now:2100});
  audio.enabled=false;held(controller,2110);await controller.shot('rifle',{now:2120});assert.equal(calls.length,1);
  audio.enabled=true;held(controller,2200);await controller.shot('rifle',{now:2200});assert.equal(calls.at(-1).id,'fire_rifle_01');
});

test('MP3 playback uses the configured attack offset and gap-free loop region',async()=>{
  const requests=[],sources=[],audio=new ReviewAudio({sounds:[{id:'auto',mp3:'audio/user/auto_rifle.mp3',offset:.12,loopStart:.12,loopEnd:.81,gain:.75}]});
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async url=>{requests.push(url);return {ok:true,arrayBuffer:async()=>new ArrayBuffer(8)};};
  const node=()=>({connect(other){return other;},disconnect(){}});
  audio.context={currentTime:10,destination:node(),decodeAudioData:async()=>({duration:1.149375}),createGain:()=>({...node(),gain:{value:0}}),createBufferSource:()=>{const source={...node(),start(...args){this.started=args;},stop(){this.onended?.();}};sources.push(source);return source;}};
  audio.enabled=true;
  try{
    await audio.play('auto',{tag:'rifle-fire',loop:true});
    assert.deepEqual(requests,['/battle-assets/audio/user/auto_rifle.mp3']);
    assert.equal(sources[0].loop,true);assert.equal(sources[0].loopStart,.12);assert.equal(sources[0].loopEnd,.81);assert.deepEqual(sources[0].started,[10,.12]);
    audio.stop('rifle-fire');assert.equal(audio.voices.size,0);
  }finally{globalThis.fetch=originalFetch;}
});

test('releasing while decoding invalidates a pending automatic voice',async()=>{
  const audio=new ReviewAudio({sounds:[]});let decoded,created=0;
  audio.enabled=true;audio.buffer=()=>new Promise(resolve=>{decoded=resolve;});
  audio.context={createBufferSource(){created++;throw Error('cancelled source must never be created');}};
  const pending=audio.play('auto',{tag:'rifle-fire',loop:true});audio.stop('rifle-fire');decoded({duration:1});await pending;
  assert.equal(created,0);
});

test('shipped weapon recordings match the shipped source inventory',async()=>{
  const base=new URL('../public/battle-assets/',import.meta.url);
  const manifest=JSON.parse(await readFile(new URL('audio/manifest.json',base),'utf8'));
  for(const id of WEAPON_SOUND_IDS){const record=manifest.sounds.find(s=>s.id===id);assert.ok(record?.mp3);assert.equal(record.wav,undefined);}
  const inventory=JSON.parse(await readFile(new URL('audio/user/sources.json',base),'utf8'));
  for(const source of inventory.recordings){
    const bytes=await readFile(new URL('audio/user/'+source.file,base));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),source.sha256);
  }
});

// Regression: AUDIO-002 — a failed loop decode must not latch a silent mode.
// Found by /qa on 2026-10-26; report: docs/qa/battle-weapon-audio-recheck-20261026.md
test('a failed automatic recording is retried on the next confirmed shot',async()=>{
  const {controller,audio,calls}=fixture();let attempts=0;
  audio.play=async(id,options)=>{attempts++;if(attempts===1)throw Error('temporary decode failure');calls.push({id,...options});};
  held(controller,0);await assert.rejects(controller.shot('rifle',{now:2100}),/decode failure/);
  await controller.shot('rifle',{now:2200});assert.equal(attempts,2);assert.equal(calls.at(-1).id,'fire_rifle_auto');
});

// Regression: AUDIO-003 — shotgun reload timings must share the gameplay duration.
// Found by /qa on 2026-10-26; report: docs/qa/battle-weapon-audio-recheck-20261026.md
test('shipped reload metadata matches shared rules and its animation markers',async()=>{
  const rules=JSON.parse(await readFile(new URL('../../shared/battle-rules.json',import.meta.url),'utf8'));
  for(const base of [new URL('../public/battle-assets/',import.meta.url)]){
    const cues=JSON.parse(await readFile(new URL('audio/reload_cues.json',base),'utf8'));
    for(const category of ['pistol','rifle','shotgun']){
      const clip=JSON.parse(await readFile(new URL(`exports/reload_${category}.json`,base),'utf8'));
      assert.equal(cues[category].baseDuration,rules.categories[category].reload,category);
      assert.equal(clip.duration,rules.categories[category].reload,category);
      assert.ok(Object.values(clip.channels).flat().every(frame=>frame.t<=clip.duration));
      cues[category].cues.forEach((cue,i)=>{assert.ok(Math.abs(cue.start-clip.visualMarkers[i].t)<1e-9);assert.ok(cue.start+cue.length<=clip.duration);});
    }
  }
});
