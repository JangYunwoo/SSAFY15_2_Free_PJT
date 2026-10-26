import { BATTLE_RULES as RULES, battleCategory, moveBattle,battleSight } from './battleModel.js';
import {battleHeight,battleGroundHit} from './battleTerrain.js';
import {obstacleHit,obstaclesAlong} from './battleObstacles.js';
import {battleVaultPlan,battleEyeHeight} from './battleLocomotion.js';
import {nextBattleFireAt} from './battleFireInput.js';
import {traceBattleBody} from './battleHitboxes.js';
import {battleTrainingInfiniteAmmo,setBattleTrainingInfiniteAmmo} from './battleTrainingOptions.js';
/** Explicit local shooting range only. Never joins a match or writes results/currency. */
export class BattleTraining {
  constructor(category, art, look,{mobility=false,infiniteAmmo=false}={}) {
    const c=battleCategory(category);if(!c)throw new Error('알 수 없는 카테고리');
    this.category=category;this.elapsed=0;this.fireAt=0;this.reloadUntil=0;this.shots=[];this.hits=0;this.headHits=0;this.bodyHits=0;this.burst=0;this.lastFired=-10;this.visualId=0;this.infiniteAmmo=infiniteAmmo===true;
    const gun={id:'training-gun',category,magazine:c.magazine,mods:{}};
    const me={id:'training',name:'나',alive:true,connected:true,visible:true,x:0,z:100,yaw:0,pitch:0,hp:100,weapon:gun,guns:[gun,null],slot:0,ammo:{pistol:80,rifle:120,shotgun:24},heals:0,chips:3,damage:0,kills:0,ack:-1,reloadMs:0,healMs:0,choices:[],art};
    this.room={id:'training',you:me.id,observer:me.id,host:me.id,phase:'playing',elapsed:0,duration:3600,zone:[110,0,0],players:[me,...[-6,0,6].map((x,i)=>({id:'target'+i,name:'연습 허수아비',trainingTarget:true,alive:true,connected:true,visible:true,x,z:88,hp:100,yaw:Math.PI,pitch:0,weapon:null,art:{},look}))],loot:[],bullets:[],events:[],rosterVersion:1};
    this.mobility=mobility;if(mobility){me.x=59.68;me.z=-8.5;this.room.players=this.room.players.slice(0,1);this.room.loot=[{id:1,type:'ammo',category,x:61.43,z:-8.5,amount:24}];}
  }
  setInfiniteAmmo(enabled){return setBattleTrainingInfiniteAmmo(this,enabled);}
  action(kind,target,extra={}) {
    const p=this.room.players[0],c=battleCategory(this.category);
    if(p.vault)return;
    if(kind==='pickup'){const item=this.room.loot.find(i=>i.id===target);if(item&&Math.hypot(item.x-p.x,item.z-p.z)<=2.6&&battleSight(p,item)){const take=Math.min(item.amount,battleCategory(item.category).maxAmmo-p.ammo[item.category]);if(take>0){p.ammo[item.category]+=take;item.amount-=take;this.pendingPickup=true;this.room.loot=this.room.loot.filter(i=>i.amount>0);}}}
    if(kind==='vault'){if(Number.isFinite(extra.yaw))p.yaw=extra.yaw;const plan=battleVaultPlan(p);if(plan&&this.elapsed>=(p.vaultReady||0)){p.vault=plan;p.crouched=false;p.vaultReady=this.elapsed+1.2;this.reloadUntil=0;p.reloadMs=0;}}
    if(kind==='reload'&&this.reloadUntil===0&&p.weapon.magazine<c.magazine&&(battleTrainingInfiniteAmmo(this)||p.ammo[this.category]>0)){this.reloadUntil=this.elapsed+c.reload*(1-.1*(p.weapon.mods.reload||0));}
    if(kind==='upgradeOpen'&&p.chips>0&&!p.choices.length){p.choices=['power','reload','stable'].filter(k=>(p.weapon.mods[k]||0)<2&&(k in p.weapon.mods||Object.keys(p.weapon.mods).length<2));if(p.choices.length){p.upgradeToken='range-'+this.elapsed;this.upgradeUntil=this.elapsed+8;}}
    if(kind==='upgrade'&&extra.token===p.upgradeToken&&p.choices.includes(extra.choice))this.upgrade(extra.choice);
  }
  upgrade(choice){
    const p=this.room.players[0];if(p.chips<=0||!p.choices.includes(choice))return;
    p.weapon.mods[choice]=(p.weapon.mods[choice]||0)+1;p.chips--;p.choices=[];p.upgradeMs=0;p.upgradeToken=null;this.upgradeUntil=0;this.pendingUpgrade=true;
  }
  tick(dt,input,random=Math.random) {
    dt=Math.min(.05,Math.max(0,dt));this.elapsed+=dt;const r=this.room,p=r.players[0],c=battleCategory(this.category);
    Object.assign(p,moveBattle(p,input,dt),{pitch:input.pitch});r.events=this.pendingUpgrade?[{type:'upgrade'}]:[];this.pendingUpgrade=false;r.effects=[];
    if(input.autoAmmo&&!p.vault)for(const it of [...r.loot])if(it.type==='ammo'&&it.category===this.category&&Math.hypot(it.x-p.x,it.z-p.z)<=1.6)this.action('pickup',it.id);
    if(this.pendingPickup){r.events.push({type:'pickup'});this.pendingPickup=false;}
    if(this.upgradeUntil>0&&this.elapsed>=this.upgradeUntil)this.upgrade(p.choices[0]);p.upgradeMs=Math.max(0,((this.upgradeUntil||0)-this.elapsed)*1000);
    if(this.reloadUntil>0&&this.elapsed>=this.reloadUntil){const infinite=battleTrainingInfiniteAmmo(this),missing=c.magazine-p.weapon.magazine,n=infinite?missing:Math.min(missing,p.ammo[this.category]);p.weapon.magazine+=n;if(!infinite)p.ammo[this.category]-=n;this.reloadUntil=0;}
    p.reloadMs=Math.max(0,(this.reloadUntil-this.elapsed)*1000);
    if(input.fire&&!p.vault&&this.reloadUntil===0&&p.weapon.magazine>0&&this.elapsed+1e-9>=this.fireAt){
      this.fireAt=nextBattleFireAt(this.fireAt,this.elapsed,c.interval);p.weapon.magazine--;r.events.push({type:'shot'});
      const aim=input.fireAim||{yaw:p.yaw,pitch:p.pitch,aim:input.aim};
      r.effects.push({id:++this.visualId,type:'shot',actor:p.id,category:this.category,x:p.x,y:battleHeight(p.x,p.z)+(p.lift||0)+battleEyeHeight(p),z:p.z,yaw:aim.yaw,pitch:aim.pitch});
      this.burst=this.elapsed-this.lastFired>(c.burstReset || 0)?1:this.burst+1;this.lastFired=this.elapsed;
      const spread=c.spread*(1-.1*(p.weapon.mods.stable||0))*Math.min(c.burstSpreadMax || 1,1+(this.burst-1)*(c.burstSpreadGrowth || 0));
      for(let i=0;i<c.pellets;i++){const yaw=aim.yaw+(random()-.5)*2*spread,pitch=aim.pitch+(c.recoilPitch || 0)+(random()-.5)*spread;this.shots.push({id:Math.random(),owner:p.id,category:this.category,aimed:!!aim.aim,damage:c.damage*(1+.1*(p.weapon.mods.power||0)),x:p.x,y:battleHeight(p.x,p.z)+(p.lift||0)+battleEyeHeight(p),z:p.z,vx:Math.sin(yaw)*Math.cos(pitch)*c.speed,vy:Math.sin(pitch)*c.speed,vz:-Math.cos(yaw)*Math.cos(pitch)*c.speed,life:c.range/c.speed,travel:0});}
    }
    for(const b of this.shots){
      const step=Math.min(dt,b.life),a=[b.x,b.y,b.z],end=[b.x+b.vx*step,b.y+b.vy*step,b.z+b.vz*step];let nearest=Infinity,target=null,bodyHit=null;
      nearest=battleGroundHit({x:a[0],y:a[1],z:a[2]},{x:end[0],y:end[1],z:end[2]});
      const from={x:a[0],y:a[1],z:a[2]},to={x:end[0],y:end[1],z:end[2]};for(const cover of obstaclesAlong(from,to))nearest=Math.min(nearest,obstacleHit(from,to,cover));
      for(const enemy of r.players.slice(1)){const hit=traceBattleBody(from,to,enemy);if(hit&&hit.t<nearest){nearest=hit.t;target=enemy;bodyHit=hit;}}
      if(target){const distance=b.travel+c.speed*step*nearest,falloff=distance<=c.effectiveRange?1:Math.max(.35,1-(distance-c.effectiveRange)/(c.range-c.effectiveRange)*.65),damage=Math.min(target.hp,b.damage*falloff*bodyHit.multiplier);target.hp-=damage;p.damage+=damage;this.hits++;this[bodyHit.region==='head'?'headHits':'bodyHits']++;this.lastHit={region:bodyHit.region,damage,at:this.elapsed,target:target.id};r.events.push({type:'hit',damage,category:b.category,region:bodyHit.region,hitRegion:bodyHit.region,headshot:bodyHit.region==='head'});if(target.hp<=0){p.kills++;target.hp=100;} }
      if(Number.isFinite(nearest)){
        const [x,y,z]=a.map((v,i)=>v+(end[i]-v)*nearest);
        r.effects.push({id:++this.visualId,type:'impact',actor:p.id,category:b.category,aimed:b.aimed===true,target:target?.id??null,surface:target?'character':'environment',region:bodyHit?.region??null,hitRegion:bodyHit?.region??null,headshot:bodyHit?.region==='head',x,y,z,ground:y<=battleHeight(x,z)+.04});
        b.life=0;
      }
      b.x=end[0];b.y=end[1];b.z=end[2];b.travel+=c.speed*step;b.life-=step;
    }
    this.shots=this.shots.filter(b=>b.life>0);r.bullets=this.shots;r.elapsed=this.elapsed;return r;
  }
}
