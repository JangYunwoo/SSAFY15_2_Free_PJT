import {battleCategory} from './battleModel.js';

export function battleEliminationText(event){
  const victim=String(event?.victim||'참가자');
  if(event?.cause==='zone'||!event?.killer)return `${victim} · 자기장 탈락`;
  const weapon=event.cause==='melee'?'맨손':battleCategory(event.weapon)?.name||'공격';
  return `${event.killer} → ${victim} · ${weapon}`;
}

export class BattleCombatFeed{
  constructor(root){this.root=root;this.entries=[];this.seen=new Set();}
  consume(room,now=performance.now()){
    for(const event of room?.events||[]){
      if(event.type!=='elimination')continue;
      const key=`${room.id}:${event.id??`${event.killer}:${event.victim}:${event.weapon}`}`;
      if(this.seen.has(key))continue;this.seen.add(key);
      this.entries.unshift({key,text:battleEliminationText(event),until:now+6000});
    }
    this.entries=this.entries.slice(0,5);this.render(now);
  }
  render(now=performance.now()){
    this.entries=this.entries.filter(entry=>entry.until>now);
    this.root.replaceChildren(...this.entries.map(entry=>{const item=document.createElement('li');item.className='battle-ui-panel';item.textContent=entry.text;return item;}));
  }
  dispose(){this.entries=[];this.seen.clear();this.root.replaceChildren();}
}
