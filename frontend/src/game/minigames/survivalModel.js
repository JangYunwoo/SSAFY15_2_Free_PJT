import { Vehicle, Vector3, SeekBehavior } from 'yuka';
import { rollRewards, rollBossRewards, applyReward } from './survivalRewards.js';
import { BOSS_RULES, makeBoss, stepBoss, specialDamage, blastRadius, blastPower } from './survivalBoss.js';

import {COMBAT,enemyHitHeight} from './survivalCombat.js';
import {shotSpeed,shotLife,dashDelay,sustainNeed,criticalMultiplier} from './survivalGrowth.js';

export const ARENA_HALF = 13;
export const COVER = [{ x: -4, z: 3, r: 1.05 }, { x: 4, z: -3, r: 1.05 }, { x: -5, z: -5, r: 1.05 }, { x: 5, z: 5, r: 1.05 }];
export const WEAPONS = {
  single: { label: '단발', interval: 0.28, damage: 1.5, spread: [0] },
};
export function survivalDifficulty(elapsed) {
  const stage = Math.floor(Math.max(0, elapsed) / 30);
  return { stage: stage + 1, health: 1.18 ** stage, speed: Math.min(1.85, 1 + stage * 0.035), spawnInterval: Math.max(0.22, 1.6 * 0.85 ** stage), maxEnemies: Math.min(64, 18 + stage * 3), enemyFireInterval: Math.max(0.85, 2.6 - stage * 0.1), bulletSpeed: Math.min(11.5, 6 + stage * 0.25) };
}

// 선분에서 원에 처음 닿는 비율. 빠른 탄환도 프레임 사이의 적·엄폐물을 건너뛰지 않는다.
export function segmentCircle(ax, az, bx, bz, circle, extra = 0) {
  const dx = bx - ax, dz = bz - az, ox = ax - circle.x, oz = az - circle.z, r = circle.r + extra;
  const c = ox * ox + oz * oz - r * r;
  if (c <= 0) return 0;
  const a = dx * dx + dz * dz;
  if (!a) return null;
  const b = 2 * (ox * dx + oz * dz), disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : null;
}

export function segmentSphere(a, b, target, extra = 0) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const ox = a.x - target.x, oy = a.y - (target.y ?? 0.65), oz = a.z - target.z, r = target.r + extra;
  const c = ox * ox + oy * oy + oz * oz - r * r;
  if (c <= 0) return 0;
  const length = dx * dx + dy * dy + dz * dz;
  if (!length) return null;
  const dot = ox * dx + oy * dy + oz * dz, disc = dot * dot - length * c;
  if (disc < 0) return null;
  const t = (-dot - Math.sqrt(disc)) / length;
  return t >= 0 && t <= 1 ? t : null;
}
export function segmentCover(a, b, cover, extra = 0) {
  let near = 0, far = 1;
  for (const [axis, low, high] of [['x', cover.x - 0.79 - extra, cover.x + 0.79 + extra], ['y', -extra, 1.3 + extra], ['z', cover.z - 0.79 - extra, cover.z + 0.79 + extra]]) {
    const delta = b[axis] - a[axis];
    if (Math.abs(delta) < 1e-9) { if (a[axis] < low || a[axis] > high) return null; }
    else {
      const t0 = (low - a[axis]) / delta, t1 = (high - a[axis]) / delta;
      near = Math.max(near, Math.min(t0, t1)); far = Math.min(far, Math.max(t0, t1));
      if (near > far) return null;
    }
  }
  return near;
}

export function traceProjectile(a, b, targets, extra = COMBAT.bulletRadius) {
  let hit = null, first = Infinity;
  for (const target of [...COVER, ...targets]) {
    const t = 'hp' in target || target.player ? segmentSphere(a, b, target, extra) : segmentCover(a, b, target, extra);
    if (t !== null && t < first) { first = t; hit = target; }
  }
  return hit ? { target: hit, t: first } : null;
}

export class SurvivalModel {
  constructor({ random = Math.random, spawning = true } = {}) {
    this.random = random; this.weapon = WEAPONS.single; this.spawning = spawning;
    this.player = { x: 0, z: 0, y: 0.95, r: 0.36, player: true }; this.target = new Vector3();
    this.enemies = []; this.bullets = []; this.events = []; this.nextId = 1;
    this.elapsed = 0; this.spawnAt = 0.8; this.fireAt = 0; this.invincible = 0; this.dashLeft = 0; this.dashCooldown = 0;
    this.hp = 5; this.maxHp = 5; this.kills = 0; this.level = 1; this.upgradeDue = false; this.damage = 1; this.speed = 1;
    this.burstCount = 1; this.pellets = 1; this.fireRate = 1; this.burstRemaining = 0; this.burstAt = 0; this.nextLevelKills = 6;
    this.crit=0;this.range=0;this.dash=0;this.sustain=0;this.sustainKills=0;
    this.rewardChoices = null;
    this.rewardQueue = []; this.pierce = 0; this.ricochet = 0; this.blast = 0;
    this.nextBossAt = BOSS_RULES.interval; this.bossRound = 0; this.bossKills = 0;
  }
  spawn(type) {
    let angle = this.random() * Math.PI * 2; const edge = ARENA_HALF - 0.5;
    if (Math.hypot(Math.cos(angle) * edge - this.player.x, Math.sin(angle) * edge - this.player.z) < 5) angle += Math.PI;
    const x = Math.cos(angle) * edge, z = Math.sin(angle) * edge, difficulty = survivalDifficulty(this.elapsed);
    const ai = new Vehicle(); ai.position.set(x, 0, z);
    ai.maxSpeed = (type === 'runner' ? 3 : type === 'shooter' ? 1.2 : 1.7) * difficulty.speed;
    ai.maxForce = 12; ai.steering.add(new SeekBehavior(this.target));
    const hp = (type === 'runner' ? 1.5 : type === 'shooter' ? 3 : 2.5) * difficulty.health;
    const enemy = { id: this.nextId++, x, z, r: 0.46, hp, maxHp: hp, type, ai, fireAt: this.elapsed + 1.8 };
    this.enemies.push(enemy); return enemy;
  }
  move(body, dx, dz, ignoreCover = false) {
    // A boss that finishes a charge inside cover must still be able to leave it.
    const escaping = body.type === 'boss' && COVER.some(c => Math.hypot(c.x-body.x,c.z-body.z)<c.r+body.r);
    const valid = (x, z) => Math.abs(x) <= ARENA_HALF - body.r && Math.abs(z) <= ARENA_HALF - body.r && (ignoreCover || escaping || !COVER.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + body.r));
    if (valid(body.x + dx, body.z)) body.x += dx;
    if (valid(body.x, body.z + dz)) body.z += dz;
  }
  hurt(source) {
    if (this.invincible > 0 || this.dashLeft > 0) return;
    this.hp = Math.max(0, this.hp - 1); this.invincible = 1.1; this.events.push({ type: 'hurt', source: source && { x: source.x, z: source.z } });
  }
  cancelFire() { this.burstRemaining = 0; }
  shoot(origin, aim, trigger = true) {
    if (this.hp <= 0 || this.upgradeDue) return;
    if (this.burstRemaining > 0) {
      if (this.elapsed < this.burstAt) return;
      this.burstRemaining--; this.burstAt = this.elapsed + 0.09;
    } else {
      if (!trigger || this.elapsed < this.fireAt) return;
      this.burstRemaining = this.burstCount - 1; this.burstAt = this.elapsed + 0.09;
      this.fireAt = this.elapsed + (this.burstCount - 1) * 0.09 + this.weapon.interval / this.fireRate;
    }
    const from = { x: this.player.x, y: origin.y ?? 0.95, z: this.player.z }, start = { ...origin, y: origin.y ?? 0.95 };
    if (COVER.some((cover) => segmentCover(from, start, cover) !== null)) return;
    const yaw = Math.atan2(aim.x - origin.x, aim.z - origin.z);
    const pitch = Math.atan2((aim.y ?? 0.95) - start.y, Math.hypot(aim.x - origin.x, aim.z - origin.z));
    const speed=shotSpeed(this);
    for (let n = 0; n < this.pellets; n++) {
      const spread = (n - (this.pellets - 1) / 2) * 0.075;
      this.bullets.push({ id: this.nextId++, x: origin.x, y: start.y, z: origin.z, vx: Math.sin(yaw + spread) * Math.cos(pitch) * speed, vy: Math.sin(pitch) * speed, vz: Math.cos(yaw + spread) * Math.cos(pitch) * speed, life: shotLife(this), enemy: false, damage: this.weapon.damage * this.damage * specialDamage(this) * criticalMultiplier(this,this.random), pierceLeft: Math.min(4, this.pierce), bouncesLeft: Math.min(3, this.ricochet), ricochet: this.ricochet, blast: this.blast });
    }
    this.events.push({ type: 'shot' });
  }
  upgrade(id) {
    if (!this.upgradeDue) return false;
    const card = this.upgradeChoices().find((c) => c.id === id);
    if (!card || !applyReward(this, card)) return false;
    this.rewardChoices = this.rewardQueue.shift() || null; this.upgradeDue = !!this.rewardChoices; return true;
  }
  upgradeChoices() {
    if (!this.upgradeDue) return [];
    return this.rewardChoices ??= rollRewards(this, this.level, this.random);
  }
  queueReward(cards) {
    if (this.upgradeDue) this.rewardQueue.push(cards);
    else { this.upgradeDue = true; this.rewardChoices = cards; this.cancelFire(); }
  }
  startBoss() {
    this.enemies = []; this.bullets = this.bullets.filter((b) => !b.enemy);
    // 가장 먼 경기장 가장자리에서 등장해 플레이어와 겹치지 않는다.
    const positions = [[0,-10],[10,0],[0,10],[-10,0]].sort((a,b) => Math.hypot(b[0]-this.player.x,b[1]-this.player.z)-Math.hypot(a[0]-this.player.x,a[1]-this.player.z));
    const [x,z] = positions[0]; this.enemies.push(makeBoss(this.nextId++, ++this.bossRound, 1, this.elapsed, x, z));
    this.nextBossAt = Infinity; this.spawnAt = this.elapsed + 3; this.events.push({type:'bossStart'});
  }
  damageEnemy(enemy, amount) {
    if (enemy.hp <= 0) return;
    enemy.hp -= amount * (enemy.type === 'boss' ? enemy.phase === 'recover' ? BOSS_RULES.weakness : BOSS_RULES.armor : 1);
    if (enemy.hp > 0) return;
    this.kills++;
    if(this.hp>0&&this.sustain>0&&++this.sustainKills>=sustainNeed(this)){this.sustainKills=0;this.hp=Math.min(this.maxHp,this.hp+1);}
    this.events.push({type:'kill',x:enemy.x,z:enemy.z});
    if (enemy.type === 'boss') {
      this.bossKills++; this.nextBossAt = this.elapsed + BOSS_RULES.interval;
      for (const b of this.bullets) if (b.enemy) b.life = 0;
      this.queueReward(rollBossRewards(this)); this.events.push({type:'bossDefeated'});
    }
  }
  playerBullet(bullet, dt) {
    bullet.hitIds ??= new Set(); let left = dt;
    for (let n=0;n<8&&left>1e-6&&bullet.life>0;n++) {
      const from = {x:bullet.x,y:bullet.y??.95,z:bullet.z}, to = {x:from.x+bullet.vx*left,y:from.y+(bullet.vy||0)*left,z:from.z+bullet.vz*left};
      const collision = traceProjectile(from,to,this.enemies.filter((e)=>e.hp>0&&!bullet.hitIds.has(e.id)));
      if (!collision) { Object.assign(bullet,to); break; }
      const hit=collision.target;bullet.x=from.x+(to.x-from.x)*collision.t;bullet.y=from.y+(to.y-from.y)*collision.t;bullet.z=from.z+(to.z-from.z)*collision.t;
      if (!('hp' in hit)) {bullet.life=0;break;}
      bullet.hitIds.add(hit.id); this.damageEnemy(hit,bullet.damage);
      if (bullet.blast>0) {
        const radius=blastRadius(bullet.blast), center={x:hit.x,y:hit.y??.65,z:hit.z};
        for (const e of this.enemies) if(e!==hit&&e.hp>0&&Math.hypot(e.x-hit.x,e.z-hit.z)<=radius&&!COVER.some((c)=>segmentCover(center,{x:e.x,y:e.y??.65,z:e.z},c)!==null)) this.damageEnemy(e,bullet.damage*blastPower(bullet.blast));
        this.events.push({type:'blast',source:{x:hit.x,z:hit.z},radius});
      }
      left*=1-collision.t;
      if (bullet.pierceLeft>0) {bullet.pierceLeft--;continue;}
      if (bullet.bouncesLeft>0) {
        const center={x:hit.x,y:hit.y??.65,z:hit.z};
        const next=this.enemies.filter((e)=>e.hp>0&&!bullet.hitIds.has(e.id)&&Math.hypot(e.x-hit.x,e.z-hit.z)<=6&&!COVER.some((c)=>segmentCover(center,{x:e.x,y:e.y??.65,z:e.z},c)!==null)).sort((a,b)=>Math.hypot(a.x-hit.x,a.z-hit.z)-Math.hypot(b.x-hit.x,b.z-hit.z))[0];
        if (next) { const dx=next.x-bullet.x,dy=(next.y??.65)-bullet.y,dz=next.z-bullet.z,d=Math.max(.001,Math.hypot(dx,dy,dz)),speed=Math.hypot(bullet.vx,bullet.vy||0,bullet.vz);bullet.vx=dx/d*speed;bullet.vy=dy/d*speed;bullet.vz=dz/d*speed;bullet.damage*=Math.min(.95,.65+.05*bullet.ricochet);bullet.bouncesLeft--;continue; }
      }
      bullet.life=0;
    }
  }
  tick(dt, input = {}) {
    this.events = [];
    if (this.hp <= 0 || this.upgradeDue) return;
    dt = Math.min(0.05, Math.max(0, dt)); this.elapsed += dt;
    this.invincible = Math.max(0, this.invincible - dt); this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (input.dash && this.dashCooldown === 0 && (input.x || input.z)) { this.dashLeft = 0.18; this.dashCooldown = dashDelay(this); }
    const length = Math.hypot(input.x || 0, input.z || 0) || 1, speed = this.dashLeft > 0 ? 18 : 5.2 * this.speed;
    this.move(this.player, (input.x || 0) / length * speed * dt, (input.z || 0) / length * speed * dt);
    this.dashLeft = Math.max(0, this.dashLeft - dt);
    this.target.set(this.player.x, 0, this.player.z);
    const difficulty = survivalDifficulty(this.elapsed);
    if (this.spawning && this.elapsed >= this.nextBossAt && !this.enemies.some((e)=>e.type==='boss'&&e.hp>0)) this.startBoss();
    const bossActive = this.enemies.some((e)=>e.type==='boss'&&e.hp>0);
    if (this.spawning && !bossActive && this.elapsed >= this.spawnAt && this.enemies.length < difficulty.maxEnemies) {
      const roll = this.random(); this.spawn(this.elapsed > 25 && roll > 0.7 ? 'shooter' : this.elapsed > 12 && roll < 0.3 ? 'runner' : 'chaser');
      this.spawnAt = this.elapsed + difficulty.spawnInterval;
    }
    for (const enemy of this.enemies) {
      enemy.y=enemyHitHeight(enemy,this.elapsed);
      if (enemy.type === 'boss') {
        for (const action of stepBoss(enemy,dt,this.elapsed,this.player)) {
          if(action.type==='move') { const steps=Math.max(1,Math.ceil(Math.hypot(action.x,action.z)/.12));for(let i=0;i<steps;i++)this.move(enemy,action.x/steps,action.z/steps,enemy.phase==='charge'); }
          if(action.type==='quake'&&Math.hypot(this.player.x-action.x,this.player.z-action.z)<=action.radius+this.player.r)this.hurt({x:action.x,z:action.z});
          if(action.type==='nova') for(let i=0;i<action.count;i++){const a=i/action.count*Math.PI*2;this.bullets.push({id:this.nextId++,enemy:true,x:enemy.x,y:.95,z:enemy.z,vx:Math.sin(a)*action.speed,vy:0,vz:Math.cos(a)*action.speed,life:4,source:{x:enemy.x,z:enemy.z}});}
        }
        if(Math.hypot(enemy.x-this.player.x,enemy.z-this.player.z)<enemy.r+this.player.r)this.hurt(enemy);
        continue;
      }
      const ox = enemy.x, oz = enemy.z, distance = Math.hypot(ox - this.player.x, oz - this.player.z);
      if (enemy.type !== 'shooter' || distance > 6) {
        enemy.ai.update(dt); this.move(enemy, enemy.ai.position.x - ox, enemy.ai.position.z - oz);
        enemy.ai.position.set(enemy.x, 0, enemy.z);
      }
      if (distance < enemy.r + this.player.r) this.hurt(enemy);
      if (enemy.type === 'shooter' && this.elapsed >= enemy.fireAt) {
        enemy.fireAt = this.elapsed + difficulty.enemyFireInterval;
        const yaw = Math.atan2(this.player.x - enemy.x, this.player.z - enemy.z);
        this.bullets.push({ id: this.nextId++, x: enemy.x, y: 0.95, z: enemy.z, vx: Math.sin(yaw) * difficulty.bulletSpeed, vy: 0, vz: Math.cos(yaw) * difficulty.bulletSpeed, life: 4, enemy: true, source: { x: enemy.x, z: enemy.z } });
      }
    }
    for (const bullet of this.bullets) {
      if(bullet.life<=0)continue;
      if(!bullet.enemy){this.playerBullet(bullet,dt);bullet.life-=dt;continue;}
      if (bullet.enemy && !bullet.warned) {
        const from = { x: bullet.x, y: bullet.y ?? 0.95, z: bullet.z };
        const horizon = Math.min(0.9, bullet.life);
        const ahead = { x: from.x + bullet.vx * horizon, y: from.y + (bullet.vy || 0) * horizon, z: from.z + bullet.vz * horizon };
        const threat = traceProjectile(from, ahead, [this.player], 0.12);
        if (threat?.target === this.player) { bullet.warned = true; this.events.push({ type: 'threat', source: bullet.source || { x: bullet.x, z: bullet.z } }); }
      }
      const bx = bullet.x + bullet.vx * dt, bz = bullet.z + bullet.vz * dt;
      const y = bullet.y ?? 0.95, by = y + (bullet.vy || 0) * dt;
      const collision = traceProjectile({ x: bullet.x, y, z: bullet.z }, { x: bx, y: by, z: bz }, bullet.enemy ? [this.player] : this.enemies.filter((e) => e.hp > 0));
      const hit = collision?.target;
      if (hit) {
        bullet.life = 0;
        if (hit === this.player) this.hurt(bullet.source || bullet);
      }
      bullet.x = bx; bullet.y = by; bullet.z = bz; bullet.life -= dt;
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
    this.enemies = this.enemies.filter((e) => e.hp > 0);
    if (this.kills >= this.nextLevelKills) { this.level++; this.nextLevelKills += 6 + (this.level - 1) * 2; this.queueReward(rollRewards(this, this.level, this.random)); }
  }
}
