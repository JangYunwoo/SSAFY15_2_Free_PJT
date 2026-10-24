/**
 * 실버 아케이드 아이템전 (레이싱 리그 7단계). 순수 로직 — three · Rapier · DOM 없음.
 *
 * - 아이템 상자: 한 바퀴의 정해진 세 곳에 길 폭을 가로질러 3개씩. 지나가면 빈 칸일 때만 아이템 하나, 상자는 3초 뒤 다시 생김.
 * - 부스터: 1.4초 동안 앞으로 가속. 실드: 5초 동안 미사일 하나를 막음. 미사일: 바로 앞 차를 쫓아가 맞으면 1.2초 스핀.
 * - AI 는 받은 뒤 1~3초 기다렸다 씀(미사일은 앞 차가 있을 때만). 무작위는 시드 하나로 결정적.
 * - 랭크전 · 방 · 기록하는 판에는 붙이지 않는다 (RacingSession `items` 옵션은 아케이드만).
 */

export type ItemKind = 'booster' | 'shield' | 'missile';

export const ITEM_KINDS: readonly ItemKind[] = ['booster', 'shield', 'missile'];
export const ITEM_ICON: Record<ItemKind, string> = { booster: '🚀', shield: '🛡️', missile: '🎯' };
export const ITEM_NAME: Record<ItemKind, string> = { booster: '부스터', shield: '실드', missile: '미사일' };

export const ARCADE = Object.freeze({
  boxRadius: 1.6,
  respawn: 3,
  boostTime: 1.4,
  boostAccel: 9,
  shieldTime: 5,
  spinTime: 1.2,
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
  /** AI 가 아이템을 쓸 때까지 남은 초 (사람은 쓰지 않음). */
  aiWait: number;
}

export interface Missile extends Vec2 {
  id: number;
  owner: number;
  target: number;
  life: number;
}

/** 한 대의 이번 스텝 정보 (index 는 racers 순서). */
export interface CarView extends Vec2 {
  ai: boolean;
  /** 지금 순위 (1 = 선두). */
  place: number;
}

export type ItemEvent =
  | { t: 'pickup'; car: number; item: ItemKind }
  | { t: 'use'; car: number; item: ItemKind }
  | { t: 'hit'; car: number; by: number }
  | { t: 'blocked'; car: number; by: number };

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
 * 상자 자리: 중심선 점 배열에서 한 바퀴의 25% · 55% · 85% 지점, 길 폭의 −0.5 · 0 · +0.5 옆.
 * `points` 는 x/z 만 보면 된다 (three Vector3 도 됨).
 */
export function boxLayout(points: readonly (Vec2 & { y?: number })[], halfWidth: number): ItemBox[] {
  const out: ItemBox[] = [];
  const n = points.length;
  if (n < 4) return out;
  for (const f of [0.25, 0.55, 0.85]) {
    const i = Math.floor(n * f) % n;
    const a = points[i], b = points[(i + 1) % n];
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len, nz = dx / len; // 진행 방향의 옆
    for (const s of [-0.5, 0, 0.5]) out.push({ id: out.length, x: a.x + nx * halfWidth * s, y: a.y ?? 0, z: a.z + nz * halfWidth * s, cooldown: 0 });
  }
  return out;
}

export class ArcadeItems {
  readonly boxes: ItemBox[];
  readonly cars: CarState[];
  readonly missiles: Missile[] = [];
  private readonly random: () => number;
  private nextMissile = 0;

  constructor(boxes: ItemBox[], carCount: number, seed = 1) {
    this.boxes = boxes;
    this.cars = Array.from({ length: carCount }, () => ({ item: null, boost: 0, shield: 0, spin: 0, aiWait: 0 }));
    this.random = rng(seed);
  }

  /** 아이템 고르기: 뒤에 있을수록 부스터 · 미사일이 잘 나옴 (place 1 = 선두). */
  private roll(place: number, count: number): ItemKind {
    const back = count > 1 ? (place - 1) / (count - 1) : 0;
    const w = { booster: 1 + back, shield: 1.2 - back * 0.6, missile: place === 1 ? 0.3 : 1 + back * 0.5 };
    let r = this.random() * (w.booster + w.shield + w.missile);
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
    else {
      const me = cars[car];
      const target = cars.findIndex((c) => c.place === me.place - 1);
      // 앞 차가 없으면(선두) 그냥 날아감 — 맞을 차 없음
      this.missiles.push({ id: this.nextMissile++, owner: car, target, x: me.x, z: me.z, life: target >= 0 ? ARCADE.missileLife : 0.5 });
    }
    return { t: 'use', car, item };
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
      if (c.ai && s.item) {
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
            events.push({ t: 'blocked', car: m.target, by: m.owner });
          } else {
            s.spin = ARCADE.spinTime;
            s.boost = 0;
            events.push({ t: 'hit', car: m.target, by: m.owner });
          }
          continue;
        }
        const step = Math.min(d, ARCADE.missileSpeed * dt);
        m.x += (dx / d) * step;
        m.z += (dz / d) * step;
      }
      if (m.life <= 0) this.missiles.splice(k, 1);
    }
    return events;
  }

  reset(): void {
    for (const b of this.boxes) b.cooldown = 0;
    for (const s of this.cars) Object.assign(s, { item: null, boost: 0, shield: 0, spin: 0, aiWait: 0 });
    this.missiles.length = 0;
  }
}
