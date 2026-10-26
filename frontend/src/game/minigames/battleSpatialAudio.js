import {threatDirection} from './survivalView.js';
/** Directions are world bearings; turn the listener without moving hidden sound sources. */
export function relativeAudioPosition(bearing,yaw=0){
  const angle=(Number.isFinite(bearing)?bearing:0)-(Number.isFinite(yaw)?yaw:0);
  return {x:Math.sin(angle),y:0,z:-Math.cos(angle)};
}
export function positionAudioVoice(voice,yaw,time=0){
  if(!voice.panner)return;const p=relativeAudioPosition(voice.bearing,yaw);
  if(voice.panner.positionX){for(const axis of ['x','y','z'])voice.panner['position'+axis.toUpperCase()].setValueAtTime(p[axis],time);}
  else if(voice.panner.setPosition)voice.panner.setPosition(p.x,p.y,p.z);
  else if(voice.panner.pan)voice.panner.pan.setValueAtTime(p.x,time);
}
export function audibleEvents(room,lastId=0){
  if(!Array.isArray(room.audio))return [];
  const seen=new Set();
  return room.audio.filter(e=>e&&Number.isFinite(e.id)&&e.id>lastId&&Number.isFinite(e.bearing)&&Number.isFinite(e.gain)&&e.gain>0&&['shot','step'].includes(e.kind)&&(e.kind!=='shot'||['pistol','rifle','shotgun'].includes(e.category)))
    .sort((a,b)=>a.id-b.id).filter(e=>{if(seen.has(e.id))return false;seen.add(e.id);return true;});
}
/** One cursor per listener stream; hidden actors need only a coarse bearing, never coordinates. */
export class BattleSoundStream{
  constructor(audio){this.audio=audio;this.clear();}
  suspend(){this.audio.stop('remote-shot');this.audio.stop('remote-step');this.audio.stop('remote-fire');this.heardCue=null;}
  clear(){this.suspend();this.roomId=null;this.lastId=0;}
  consume(room,yaw=0,now=performance.now()){
    if(this.roomId!==room.id){this.clear();this.roomId=room.id;}
    this.audio.setYaw(yaw);
    for(const cue of audibleEvents(room,this.lastId)){
      this.lastId=cue.id;
      if(!cue.self&&(!this.heardCue||this.heardCue.until<now||cue.kind==='shot'||this.heardCue.kind!=='shot'))this.heardCue={...cue,until:now+1200};
      const id=cue.kind==='step'?`footstep_yard_0${cue.id%4+1}`:`fire_${cue.category}_01`;
      this.audio.play(id,{tag:'remote-'+cue.kind,gain:cue.gain,bearing:cue.self?undefined:cue.bearing,occluded:cue.occluded}).catch(()=>{});
    }
    return this.heardCue;
  }
}
export function audioCaption(cue,yaw){
  if(!cue)return '';const direction=threatDirection({x:Math.sin(cue.bearing),z:-Math.cos(cue.bearing)},{x:0,z:0},yaw).label;
  return (cue.kind==='step'?'발소리':'총성')+' · '+direction+' · '+({near:'가까움',mid:'중간 거리',far:'멀리'}[cue.distanceBand]||'거리 미상')+(cue.occluded?' · 장애물 너머':'');
}
