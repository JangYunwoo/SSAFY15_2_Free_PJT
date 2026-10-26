/** No damage prediction: only the authoritative hit summary feeds this display. */
export function damageMaskFrame(hit,yaw,now,strength=1,reduced=false){
  if(!hit||strength<=0)return {opacity:0,x:50,y:0,zone:false};
  const age=Math.max(0,now-hit.at),duration=reduced?140:220;
  if(age>duration)return {opacity:0,x:50,y:0,zone:hit.kind==='zone'};
  const angle=hit.bearing==null?0:hit.bearing-yaw;
  return {opacity:Math.min(.3,.10+hit.damage*.003)*strength*(reduced?1:1-age/duration),
    x:50+Math.sin(angle)*50,y:50-Math.cos(angle)*50,zone:hit.kind==='zone',unlocated:hit.bearing==null};
}
export class BattleDamageOverlay{
  constructor(host){this.element=document.createElement('div');this.element.className='battle-damage-mask';this.element.setAttribute('aria-hidden','true');host.prepend(this.element);}
  update(hit,yaw,now,strength,reduced){
    const frame=damageMaskFrame(hit,yaw,now,strength,reduced),el=this.element;
    el.style.opacity=frame.opacity;el.style.setProperty('--damage-x',frame.x+'%');el.style.setProperty('--damage-y',frame.y+'%');el.classList.toggle('is-zone',frame.zone);el.classList.toggle('is-unlocated',!!frame.unlocated);
  }
  dispose(){this.element.remove();}
}
