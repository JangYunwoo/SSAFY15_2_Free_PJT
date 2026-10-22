import { Vehicle, Vector3, SeekBehavior } from 'yuka';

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

export function traceProjectile(a, b, targets, extra = 0.08) {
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
  move(body, dx, dz) {
    const valid = (x, z) => Math.abs(x) <= ARENA_HALF - body.r && Math.abs(z) <= ARENA_HALF - body.r && !COVER.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + body.r);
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
    for (let n = 0; n < this.pellets; n++) {
      const spread = (n - (this.pellets - 1) / 2) * 0.075;
      this.bullets.push({ id: this.nextId++, x: origin.x, y: start.y, z: origin.z, vx: Math.sin(yaw + spread) * Math.cos(pitch) * 24, vy: Math.sin(pitch) * 24, vz: Math.cos(yaw + spread) * Math.cos(pitch) * 24, life: 1.8, enemy: false, damage: this.weapon.damage * this.damage });
    }
    this.events.push({ type: 'shot' });
  }
  upgrade(kind) {
    if (!this.upgradeDue || !this.upgradeChoices().some((c) => c.id === kind)) return false;
    if (kind === 'power') this.damage *= 1.22;
    if (kind === 'speed') this.speed = Math.min(1.7, this.speed + 0.12);
    if (kind === 'heal') { this.maxHp = Math.min(10, this.maxHp + 1); this.hp = Math.min(this.maxHp, this.hp + 2); }
    if (kind === 'burst') this.burstCount++;
    if (kind === 'pellets') this.pellets++;
    if (kind === 'haste') this.fireRate = Math.min(2.5, this.fireRate * 1.15);
    this.upgradeDue = false; return true;
  }
  upgradeChoices() {
    return [
      { id: 'power', label: '⚡ 공격력 +22%' },
      ...(this.burstCount < 5 ? [{ id: 'burst', label: `🔥 연사 수 ${this.burstCount} → ${this.burstCount + 1}회` }] : []),
      ...(this.pellets < 5 ? [{ id: 'pellets', label: `💠 동시 탄환 ${this.pellets} → ${this.pellets + 1}발` }] : []),
      ...(this.fireRate < 2.5 ? [{ id: 'haste', label: '⏩ 공격 속도 +15%' }] : []),
      ...(this.speed < 1.7 ? [{ id: 'speed', label: '👟 이동 속도 +12%' }] : []),
      { id: 'heal', label: this.maxHp < 10 ? '❤️ 최대 체력 +1 · 2칸 회복' : '❤️ 체력 2칸 회복' },
    ];
  }
  tick(dt, input = {}) {
    this.events = [];
    if (this.hp <= 0 || this.upgradeDue) return;
    dt = Math.min(0.05, Math.max(0, dt)); this.elapsed += dt;
    this.invincible = Math.max(0, this.invincible - dt); this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (input.dash && this.dashCooldown === 0 && (input.x || input.z)) { this.dashLeft = 0.18; this.dashCooldown = 2; }
    const length = Math.hypot(input.x || 0, input.z || 0) || 1, speed = this.dashLeft > 0 ? 18 : 5.2 * this.speed;
    this.move(this.player, (input.x || 0) / length * speed * dt, (input.z || 0) / length * speed * dt);
    this.dashLeft = Math.max(0, this.dashLeft - dt);
    this.target.set(this.player.x, 0, this.player.z);
    const difficulty = survivalDifficulty(this.elapsed);
    if (this.spawning && this.elapsed >= this.spawnAt && this.enemies.length < difficulty.maxEnemies) {
      const roll = this.random(); this.spawn(this.elapsed > 25 && roll > 0.7 ? 'shooter' : this.elapsed > 12 && roll < 0.3 ? 'runner' : 'chaser');
      this.spawnAt = this.elapsed + difficulty.spawnInterval;
    }
    for (const enemy of this.enemies) {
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
        else if ('hp' in hit) {
          hit.hp -= bullet.damage;
          if (hit.hp <= 0) { this.kills++; this.events.push({ type: 'kill', x: hit.x, z: hit.z }); }
        }
      }
      bullet.x = bx; bullet.y = by; bullet.z = bz; bullet.life -= dt;
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
    this.enemies = this.enemies.filter((e) => e.hp > 0);
    if (this.kills >= this.nextLevelKills) { this.level++; this.nextLevelKills += 6 + (this.level - 1) * 2; this.upgradeDue = true; this.cancelFire(); }
  }
}
