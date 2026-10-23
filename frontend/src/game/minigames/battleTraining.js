import { BATTLE_RULES as RULES, battleCategory, moveBattle } from './battleModel.js';
const segmentBox = (a, b, lo, hi) => {
  let near=0, far=1;
  for (let i=0;i<3;i++) { const d=b[i]-a[i]; if(Math.abs(d)<1e-9){if(a[i]<lo[i]||a[i]>hi[i])return Infinity;continue;} const x=(lo[i]-a[i])/d,y=(hi[i]-a[i])/d;near=Math.max(near,Math.min(x,y));far=Math.min(far,Math.max(x,y));if(near>far)return Infinity; }
  return near;
};
/** Explicit local shooting range only. Never joins a match or writes results/currency. */
export class BattleTraining {
  constructor(category, art, look) {
    const c=battleCategory(category);if(!c)throw new Error('알 수 없는 카테고리');
    this.category=category;this.elapsed=0;this.fireAt=0;this.reloadUntil=0;this.shots=[];this.hits=0;this.burst=0;this.lastFired=-10;
    const gun={id:'training-gun',category,magazine:c.magazine,mods:{}};
    const me={id:'training',name:'나',alive:true,connected:true,visible:true,x:0,z:100,yaw:0,pitch:0,hp:100,weapon:gun,guns:[gun,null],slot:0,ammo:{pistol:80,rifle:120,shotgun:24},heals:0,chips:0,damage:0,kills:0,ack:-1,reloadMs:0,healMs:0,choices:[],art};
    this.room={id:'training',you:me.id,observer:me.id,host:me.id,phase:'playing',elapsed:0,duration:3600,zone:[110,0,0],players:[me,...[-6,0,6].map((x,i)=>({id:'target'+i,name:'연습 표적',alive:true,connected:true,visible:true,x,z:88,hp:100,yaw:Math.PI,pitch:0,weapon:null,art:{},look}))],loot:[],bullets:[],events:[],rosterVersion:1};
  }
  action(kind) {
    const p=this.room.players[0],c=battleCategory(this.category);
    if(kind==='reload'&&this.reloadUntil===0&&p.weapon.magazine<c.magazine){this.reloadUntil=this.elapsed+c.reload;}
  }
  tick(dt,input,random=Math.random) {
    dt=Math.min(.05,Math.max(0,dt));this.elapsed+=dt;const r=this.room,p=r.players[0],c=battleCategory(this.category);
    Object.assign(p,moveBattle(p,input,dt),{yaw:input.yaw,pitch:input.pitch});r.events=[];
    if(this.reloadUntil>0&&this.elapsed>=this.reloadUntil){p.weapon.magazine=c.magazine;this.reloadUntil=0;}
    p.reloadMs=Math.max(0,(this.reloadUntil-this.elapsed)*1000);
    if(input.fire&&this.reloadUntil===0&&p.weapon.magazine>0&&this.elapsed>=this.fireAt){
      this.fireAt=this.elapsed+c.interval;p.weapon.magazine--;r.events.push({type:'shot'});
      this.burst=this.elapsed-this.lastFired>(c.burstReset || 0)?1:this.burst+1;this.lastFired=this.elapsed;
      const spread=c.spread*Math.min(c.burstSpreadMax || 1,1+(this.burst-1)*(c.burstSpreadGrowth || 0));
      for(let i=0;i<c.pellets;i++){const yaw=p.yaw+(random()-.5)*2*spread,pitch=p.pitch+(c.recoilPitch || 0)+(random()-.5)*spread;this.shots.push({id:Math.random(),x:p.x,y:1.25,z:p.z,vx:Math.sin(yaw)*Math.cos(pitch)*c.speed,vy:Math.sin(pitch)*c.speed,vz:-Math.cos(yaw)*Math.cos(pitch)*c.speed,life:c.range/c.speed,travel:0});}
    }
    for(const b of this.shots){
      const step=Math.min(dt,b.life),a=[b.x,b.y,b.z],end=[b.x+b.vx*step,b.y+b.vy*step,b.z+b.vz*step];let nearest=Infinity,target=null;
      for(const cover of RULES.map.covers)nearest=Math.min(nearest,segmentBox(a,end,[cover.x-cover.width/2,0,cover.z-cover.depth/2],[cover.x+cover.width/2,cover.height,cover.z+cover.depth/2]));
      for(const enemy of r.players.slice(1)){const hit=segmentBox(a,end,[enemy.x-.4,0,enemy.z-.4],[enemy.x+.4,1.7,enemy.z+.4]);if(hit<nearest){nearest=hit;target=enemy;}}
      if(target){const distance=b.travel+c.speed*step*nearest,falloff=distance<=c.effectiveRange?1:Math.max(.35,1-(distance-c.effectiveRange)/(c.range-c.effectiveRange)*.65),damage=Math.min(target.hp,c.damage*falloff);target.hp-=damage;p.damage+=damage;this.hits++;if(target.hp<=0){p.kills++;target.hp=100;} }
      if(Number.isFinite(nearest)||end[1]<0)b.life=0;b.x=end[0];b.y=end[1];b.z=end[2];b.travel+=c.speed*step;b.life-=step;
    }
    this.shots=this.shots.filter(b=>b.life>0);r.bullets=this.shots;r.elapsed=this.elapsed;return r;
  }
}
