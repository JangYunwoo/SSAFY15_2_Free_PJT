/**
 * 전 클래스 아케이드 아이템전. 순수 로직 — three · Rapier · DOM 없음.
 *
 * - 아이템 상자: 중심선을 따라 10m마다 하나. 지나가면 빈 칸일 때만 아이템 하나, 상자는 3초 뒤 다시 생김.
 * - 스파이크: 뒤에 남겨 밟은 차 타이어를 터뜨림. 빈손 Shift로 수리할 때까지 접지력을 잃는다.
 * - 미사일: 바로 앞 차 추적. 박격포: 앞 차 주변에 폭탄 10발을 차례로 낙하시킨다. 맞으면 스핀.
 * - AI 는 받은 뒤 1~3초 기다렸다 씀(미사일은 앞 차가 있을 때만). 무작위는 시드 하나로 결정적.
 * - 랭크전 · 방 · 기록하는 판에는 붙이지 않는다 (RacingSession `items` 옵션은 아케이드만).
 */

export type ItemKind = 'booster' | 'shield' | 'spike' | 'missile' | 'mortar';

export const ITEM_KINDS: readonly ItemKind[] = ['booster', 'shield', 'spike', 'missile', 'mortar'];
export const ITEM_ICON: Record<ItemKind, string> = { booster: '🚀', shield: '🛡️', spike: '🔩', missile: '🎯', mortar: '💣' };
export const ITEM_NAME: Record<ItemKind, string> = { booster: '부스터', shield: '실드', spike: '스파이크', missile: '미사일', mortar: '박격포' };

export const ARCADE = Object.freeze({
  boxRadius: 1.6,
  respawn: 3,
  boostTime: 1.4,
  boostAccel: 9,
  shieldTime: 5,
  spinTime: 1.2,
  punctureSlip: 0.72,
  spikeLife: 12,
  spikeRadius: 1.7,
  mortarCount: 10,
  mortarGap: 0.18,
  mortarSpread: 9,
  mortarRadius: 3.2,
  /** 맞은 순간 남는 속도 비율. */
  hitKeep: 0.35,
  missileSpeed: 45,
  missileLife: 4,
  hitRadius: 2,
  aiDelayMin: 1,
  aiDelayMax: 3,
});

export interface Vec2 {
  x: number;
  z: number;
}

export interface ItemBox extends Vec2 {
  id: number;
  /** 도로 높이 (그리기용). */
  y: number;
  /** 0 이면 있음, 아니면 다시 생길 때까지 남은 초. */
  cooldown: number;
}

export interface CarState {
  item: ItemKind | null;
  boost: number;
  shield: number;
  spin: number;
  /** 스파이크로 난 펑크. 빈손 수리 전까지 유지. */
  punctured: boolean;
  /** AI 가 아이템을 쓸 때까지 남은 초 (사람은 쓰지 않음). */
  aiWait: number;
}

export interface Missile extends Vec2 {
  id: number;
  owner: number;
  target: number;
  life: number;
}

export interface Spike extends Vec2 {
  id: number;
  owner: number;
  life: number;
}

export interface MortarShell extends Vec2 {
  id: number;
  owner: number;
  delay: number;
  /** 폭발 판정 전이면 false. */
  hit: boolean;
}

/** 한 대의 이번 스텝 정보 (index 는 racers 순서). */
export interface CarView extends Vec2 {
  ai: boolean;
  /** 멀티에서 이 브라우저가 아이템 결정을 맡은 차. false면 사용 사건을 서버에서 받는다. */
  active?: boolean;
  /** 지금 순위 (1 = 선두). */
  place: number;
}

export type ItemEvent =
  | { t: 'pickup'; car: number; item: ItemKind }
  | { t: 'use'; car: number; item: ItemKind }
  | { t: 'hit'; car: number; by: number; weapon: 'missile' | 'mortar' }
  | { t: 'puncture'; car: number; by: number }
  | { t: 'repair'; car: number }
  | { t: 'blocked'; car: number; by: number; weapon: 'missile' | 'spike' | 'mortar' };

/** mulberry32 — 시드 하나로 같은 아이템 순서. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 상자 자리: 중심선 누적 거리 기준 10m마다 하나. 좌우 통행선을 번갈아 써서 어느 라인에서도 주울 수 있다.
 * `points` 는 x/z 만 보면 된다 (three Vector3 도 됨).
 */
export function boxLayout(points: readonly (Vec2 & { y?: number })[], halfWidth: number): ItemBox[] {
  const out: ItemBox[] = [];
  const n = points.length;
  if (n < 4) return out;
  const segments = points.map((a, i) => Math.hypot(points[(i + 1) % n].x - a.x, points[(i + 1) % n].z - a.z));
  const total = segments.reduce((a, b) => a + b, 0);
  let seg = 0, start = 0;
  for (let distance = 10; distance < total - 2; distance += 10) {
    while (seg < n - 1 && start + segments[seg] < distance) start += segments[seg++];
    const a = points[seg], b = points[(seg + 1) % n], len = segments[seg] || 1;
    const t = Math.min(1, (distance - start) / len);
    const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
    const lane = [-0.48, 0, 0.48][out.length % 3];
    out.push({ id: out.length, x: a.x + (b.x - a.x) * t - dz * halfWidth * lane,
      y: (a.y ?? 0) + ((b.y ?? a.y ?? 0) - (a.y ?? 0)) * t,
      z: a.z + (b.z - a.z) * t + dx * halfWidth * lane, cooldown: 0 });
  }
  return out;
}

export class ArcadeItems {
  readonly boxes: ItemBox[];
  readonly cars: CarState[];
  readonly missiles: Missile[] = [];
  readonly spikes: Spike[] = [];
  readonly mortars: MortarShell[] = [];
  private readonly random: () => number;
  private nextMissile = 0;
  private nextHazard = 0;

  constructor(boxes: ItemBox[], carCount: number, seed = 1) {
    this.boxes = boxes;
    this.cars = Array.from({ length: carCount }, () => ({ item: null, boost: 0, shield: 0, spin: 0, punctured: false, aiWait: 0 }));
    this.random = rng(seed);
  }

  /** 아이템 고르기: 뒤에 있을수록 부스터 · 미사일이 잘 나옴 (place 1 = 선두). */
  private roll(place: number, count: number): ItemKind {
    const back = count > 1 ? (place - 1) / (count - 1) : 0;
    const w = { booster: 1 + back, shield: 1.2 - back * 0.6, spike: 0.9, missile: place === 1 ? 0.25 : 1 + back * 0.4, mortar: place === 1 ? 0.15 : 0.55 + back };
    let r = this.random() * ITEM_KINDS.reduce((sum, k) => sum + w[k], 0);
    for (const k of ITEM_KINDS) {
      r -= w[k];
      if (r <= 0) return k;
    }
    return 'booster';
  }

  /** 사람 · AI 공통으로 아이템 쓰기. 쓸 게 없으면 null. */
  use(car: number, cars: readonly CarView[]): ItemEvent | null {
    const s = this.cars[car];
    const item = s.item;
    if (!item) return null;
    s.item = null;
    if (item === 'booster') s.boost = ARCADE.boostTime;
    else if (item === 'shield') s.shield = ARCADE.shieldTime;
    else if (item === 'spike') {
      const me = cars[car];
      this.spikes.push({ id: this.nextHazard++, owner: car, x: me.x, z: me.z, life: ARCADE.spikeLife });
    } else if (item === 'missile') {
      const me = cars[car];
      const target = cars.findIndex((c) => c.place === me.place - 1);
      // 앞 차가 없으면(선두) 그냥 날아감 — 맞을 차 없음
      this.missiles.push({ id: this.nextMissile++, owner: car, target, x: me.x, z: me.z, life: target >= 0 ? ARCADE.missileLife : 0.5 });
    } else {
      const me = cars[car];
      const target = cars.find((c) => c.place === me.place - 1) ?? me;
      for (let i = 0; i < ARCADE.mortarCount; i++) {
        const angle = this.random() * Math.PI * 2, radius = Math.sqrt(this.random()) * ARCADE.mortarSpread;
        this.mortars.push({ id: this.nextHazard++, owner: car, x: target.x + Math.cos(angle) * radius,
          z: target.z + Math.sin(angle) * radius, delay: 0.45 + i * ARCADE.mortarGap, hit: false });
      }
    }
    return { t: 'use', car, item };
  }

  /** 빈손일 때만 펑크 수리. 아이템이 있으면 기존 Shift 조작처럼 아이템을 쓴다. */
  useOrRepair(car: number, cars: readonly CarView[]): ItemEvent | null {
    if (this.cars[car].item) return this.use(car, cars);
    if (!this.cars[car].punctured) return null;
    this.cars[car].punctured = false;
    return { t: 'repair', car };
  }

  /** 한 스텝: 상자 줍기 · AI 사용 · 미사일 이동 · 효과 시간. 일어난 일을 돌려줌. */
  update(dt: number, cars: readonly CarView[]): ItemEvent[] {
    const events: ItemEvent[] = [];
    for (const b of this.boxes) if (b.cooldown > 0) b.cooldown = Math.max(0, b.cooldown - dt);
    const r2 = ARCADE.boxRadius * ARCADE.boxRadius;
    cars.forEach((c, i) => {
      const s = this.cars[i];
      s.boost = Math.max(0, s.boost - dt);
      s.shield = Math.max(0, s.shield - dt);
      s.spin = Math.max(0, s.spin - dt);
      for (const b of this.boxes) {
        if (b.cooldown > 0 || (b.x - c.x) ** 2 + (b.z - c.z) ** 2 > r2) continue;
        b.cooldown = ARCADE.respawn;
        if (s.item) continue; // 이미 들고 있으면 상자만 깨짐
        s.item = this.roll(c.place, cars.length);
        s.aiWait = ARCADE.aiDelayMin + this.random() * (ARCADE.aiDelayMax - ARCADE.aiDelayMin);
        events.push({ t: 'pickup', car: i, item: s.item });
      }
      if (c.ai && c.active !== false && s.item) {
        s.aiWait -= dt;
        const noTarget = s.item === 'missile' && c.place === 1;
        if (s.aiWait <= 0 && !noTarget) {
          const e = this.use(i, cars);
          if (e) events.push(e);
        }
      }
    });
    for (let k = this.missiles.length - 1; k >= 0; k--) {
      const m = this.missiles[k];
      m.life -= dt;
      const t = m.target >= 0 ? cars[m.target] : null;
      if (t) {
        const dx = t.x - m.x, dz = t.z - m.z, d = Math.hypot(dx, dz);
        if (d <= ARCADE.hitRadius) {
          this.missiles.splice(k, 1);
          const s = this.cars[m.target];
          if (s.shield > 0) {
            s.shield = 0;
            events.push({ t: 'blocked', car: m.target, by: m.owner, weapon: 'missile' });
          } else {
            s.spin = ARCADE.spinTime;
            s.boost = 0;
            events.push({ t: 'hit', car: m.target, by: m.owner, weapon: 'missile' });
          }
          continue;
        }
        const step = Math.min(d, ARCADE.missileSpeed * dt);
        m.x += (dx / d) * step;
        m.z += (dz / d) * step;
      }
      if (m.life <= 0) this.missiles.splice(k, 1);
    }
    for (let k = this.spikes.length - 1; k >= 0; k--) {
      const spike = this.spikes[k];
      spike.life -= dt;
      const victim = cars.findIndex((c, i) => i !== spike.owner && (c.x - spike.x) ** 2 + (c.z - spike.z) ** 2 <= ARCADE.spikeRadius ** 2);
      if (victim >= 0) {
        const s = this.cars[victim];
        if (s.shield > 0) { s.shield = 0; events.push({ t: 'blocked', car: victim, by: spike.owner, weapon: 'spike' }); }
        else { s.punctured = true; s.boost = 0; events.push({ t: 'puncture', car: victim, by: spike.owner }); }
        this.spikes.splice(k, 1);
      } else if (spike.life <= 0) this.spikes.splice(k, 1);
    }
    for (let k = this.mortars.length - 1; k >= 0; k--) {
      const bomb = this.mortars[k];
      bomb.delay -= dt;
      if (bomb.delay > 0) continue;
      const victim = cars.findIndex((c, i) => i !== bomb.owner && (c.x - bomb.x) ** 2 + (c.z - bomb.z) ** 2 <= ARCADE.mortarRadius ** 2);
      if (victim >= 0) {
        const s = this.cars[victim];
        if (s.shield > 0) { s.shield = 0; events.push({ t: 'blocked', car: victim, by: bomb.owner, weapon: 'mortar' }); }
        else { s.spin = ARCADE.spinTime; s.boost = 0; events.push({ t: 'hit', car: victim, by: bomb.owner, weapon: 'mortar' }); }
      }
      this.mortars.splice(k, 1);
    }
    return events;
  }

  reset(): void {
    for (const b of this.boxes) b.cooldown = 0;
    for (const s of this.cars) Object.assign(s, { item: null, boost: 0, shield: 0, spin: 0, punctured: false, aiWait: 0 });
    this.missiles.length = 0;
    this.spikes.length = 0;
    this.mortars.length = 0;
  }
}
