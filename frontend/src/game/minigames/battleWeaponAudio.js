const RIFLE_TAG='rifle-fire';
export const WEAPON_SOUND_IDS=['fire_pistol_01','fire_shotgun_01','fire_rifle_01','fire_rifle_burst','fire_rifle_auto','reload_weapon'];

export function rifleSoundForHold(milliseconds){
  return milliseconds>=2000?'fire_rifle_auto':milliseconds>=1000?'fire_rifle_burst':'fire_rifle_01';
}

/** Confirmed shots start sound; holding only chooses the recording, never fires a bullet. */
export class BattleWeaponAudio{
  constructor(audio){this.audio=audio;this.stop();}
  stop(){
    this.transitionGeneration=(this.transitionGeneration||0)+1;
    this.audio.stop(RIFLE_TAG);this.held=false;this.heldAt=null;this.weaponId=null;
    this.mode=null;this.lastShotAt=null;this.gain=1;
  }
  trigger(held,now=performance.now(),weaponId=null){
    if(!held){if(this.held||this.mode||this.lastShotAt!=null)this.stop();return;}
    if(!this.held||this.weaponId!==weaponId){this.stop();this.held=true;this.heldAt=now;this.weaponId=weaponId;}
  }
  shot(category,{now=performance.now(),gain=1}={}){
    if(category!=='rifle')return this.audio.fire(category,{gain});
    if(!this.audio.enabled)return;
    this.lastShotAt=now;this.gain=gain;
    const mode=rifleSoundForHold(this.held?now-this.heldAt:0);
    if(mode==='fire_rifle_01')return this.audio.play(mode,{tag:'rifle-shot',gain});
    return this.transition(mode);
  }
  transition(mode){
    if(this.mode===mode)return;
    this.audio.stop(RIFLE_TAG);this.audio.stop('rifle-shot');this.mode=mode;
    const generation=++this.transitionGeneration;
    // A burst plays once on entry; only automatic fire repeats indefinitely.
    return this.audio.play(mode,{tag:RIFLE_TAG,gain:this.gain,loop:mode==='fire_rifle_auto'}).catch(error=>{
      if(generation===this.transitionGeneration)this.mode=null;
      throw error;
    });
  }
  update(now,{active,weaponId,interval=.18}={}){
    if(!this.audio.enabled){if(this.held||this.mode||this.lastShotAt!=null)this.stop();return;}
    this.trigger(active,now,weaponId);
    if(!active)return;
    // Do not keep a loop alive when authoritative shot events stop arriving.
    if(this.lastShotAt==null)return;
    if(now-this.lastShotAt>interval*1000+250){this.audio.stop(RIFLE_TAG);this.mode=null;this.lastShotAt=null;return;}
    const mode=rifleSoundForHold(now-this.heldAt);
    if(mode!=='fire_rifle_01')this.transition(mode)?.catch(()=>{});
  }
}
