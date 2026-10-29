/**
 * 전 클래스 아케이드 아이템전. 순수 로직 — three · Rapier · DOM 없음.
 *
 * - 아이템 상자: 줄 사이 약 8초 (짧은 맵도 한 바퀴 최소 3줄), 줄마다 도로 폭에 맞춰 가로로 3~5개. 코너를 빠져나온 직선 초입에, 줄 사이가
 *   비슷한 주행 시간(약 8초)이 되게 맵 · 클래스마다 계산 (ITEM_ROWS). 지나가면 빈 칸일 때만 아이템 하나, 상자는 몇 초 뒤 다시 생김.
 * - 스파이크: 뒤에 남겨 밟은 차 타이어를 터뜨림. 빈손 Shift로 수리할 때까지 접지력을 잃는다.
 * - 미사일: 바로 앞 차 추적. 박격포: 앞 차 주변에 폭탄 10발을 차례로 낙하시킨다. 맞으면 스핀.
 * - AI 는 받은 뒤 1~3초 기다렸다 씀(미사일은 앞 차가 있을 때만). 무작위는 시드 하나로 결정적.
 * - 랭크전 · 방 · 기록하는 판에는 붙이지 않는다 (RacingSession `items` 옵션은 아케이드만).
 */

export type ItemKind = 'booster' | 'shield' | 'spike' | 'missile' | 'mortar';

export const ITEM_KINDS: readonly ItemKind[] = ['booster', 'shield', 'spike', 'missile', 'mortar'];
export const ITEM_ICON: Record<ItemKind, string> = { booster: '🚀', shield: '🛡️', spike: '🔩', missile: '🎯', mortar: '💣' };
export const ITEM_NAME: Record<ItemKind, string> = { booster: '부스터', shield: '실드', spike: '스파이크', missile: '미사일', mortar: '박격포' };

/** 클래스 주행 대략값 (랩 예상용): 최고 속도 · 옆 접지 · 가속 · 감속 (m/s, m/s²). AI 실측 랩에 맞춘 값. */
export interface ItemPace {
  top: number;
  lat: number;
  accel: number;
  brake: number;
  /** 아이템전에서 랩이 늘어나는 배율 (스핀 · 펑크 · 부스터, 실측). 줄 수만 이 랩으로 정한다. */
  itemLap?: number;
}

/** 아이템 상자 줄 배치 조절값 (모두 여기서). */
export const ITEM_ROWS = Object.freeze({
  /** 한 바퀴 줄 수 범위. 예상 랩 ÷ gapSeconds 를 이 범위로 자른다 (긴 맵은 줄을 늘려 간격 우선). */
  minRows: 3,
  maxRows: 12,
  /** 줄 사이 목표 주행 시간 (초). */
  gapSeconds: 8.5,
  /** 한 줄 상자 수 범위 · 상자 사이 가로 간격 (m) · 길가에서 띄우는 거리 (m). */
  minBoxes: 3,
  maxBoxes: 5,
  boxSpacing: 3,
  edgeMargin: 1.2,
  /** 반경이 이보다 작은 곳 = 코너 (m). */
  cornerRadius: 45,
  /** 코너 끝에서 직선 쪽으로 exitOffset ~ exitMax 안 (exitStep 간격)이 줄 자리 후보 (m). 직선이 minStraight 이상인 곳만. */
  exitOffset: 8,
  exitMax: 28,
  exitStep: 5,
  minStraight: 18,
  /** 줄이 많은 긴 맵: 목표 시각에서 한 바퀴 ÷ 줄 수의 이 비율 안에 직선 초입이 없으면 코너 아닌 가까운 지점에. */
  fitShare: 0.3,
  /** 출발선 뒤 이만큼은 비움 (m, 출발하자마자 줍지 않게). */
  startClear: 35,
  /** 먹은 상자가 다시 생길 때까지 (초). */
  respawn: 4,
  pace: {
    kart: { top: 25, lat: 10, accel: 3.5, brake: 8, itemLap: 1.25 },
    gt4: { top: 65, lat: 12, accel: 5, brake: 11 },
    gt3: { top: 79, lat: 14, accel: 6, brake: 13 },
    f1: { top: 94, lat: 18, accel: 9, brake: 25 },
  } as Record<string, ItemPace>,
});

export const ARCADE = Object.freeze({
  boxRadius: 1.6,
  respawn: ITEM_ROWS.respawn,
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
  /** AI 가 빈손 펑크를 고치기까지 (초). */
  aiRepairDelay: 2,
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

type Point = Vec2 & { y?: number };

/** 중심선 한 바퀴 분석: 점마다 누적 거리 · 굽은 반경 · 그 클래스 예상 통과 시각. */
export function lapProfile(points: readonly Point[], pace: ItemPace): { s: number[]; radius: number[]; time: number[]; total: number; lap: number } {
  const n = points.length;
  const seg = points.map((a, i) => Math.hypot(points[(i + 1) % n].x - a.x, points[(i + 1) % n].z - a.z));
  const total = seg.reduce((a, b) => a + b, 0);
  const s: number[] = [];
  seg.reduce((acc, d, i) => ((s[i] = acc), acc + d), 0);
  // 반경: 앞뒤 약 6m 떨어진 세 점의 외접원 (점 간격이 달라도 같은 길이로 봄)
  const k = Math.max(1, Math.round(6 / (total / n)));
  const radius = points.map((b, i) => {
    const a = points[(i - k + n) % n], c = points[(i + k) % n];
    const ab = Math.hypot(b.x - a.x, b.z - a.z), bc = Math.hypot(c.x - b.x, c.z - b.z), ac = Math.hypot(c.x - a.x, c.z - a.z);
    const cross = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    return cross < 1e-9 ? Infinity : (ab * bc * ac) / (2 * cross);
  });
  // 속도: 코너 한계 → 가속 (앞으로) · 감속 (뒤로), 한 바퀴 이어지게 두 번
  const v = radius.map((r) => Math.min(pace.top, Math.sqrt(pace.lat * r)));
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i <= n; i++) v[i % n] = Math.min(v[i % n], Math.sqrt(v[i - 1] ** 2 + 2 * pace.accel * seg[i - 1]));
    for (let i = n - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[(i + 1) % n] ** 2 + 2 * pace.brake * seg[i]));
  }
  const time: number[] = [];
  let t = 0;
  for (let i = 0; i < n; i++) {
    time[i] = t;
    t += seg[i] / Math.max(1, (v[i] + v[(i + 1) % n]) / 2);
  }
  return { s, radius, time, total, lap: t };
}

/** 한 줄 상자 수: 도로 폭(길가 여유 빼고)에 boxSpacing 간격으로 들어가는 만큼, 3~5개. */
export function boxesPerRow(halfWidth: number): number {
  const usable = Math.max(0, halfWidth * 2 - ITEM_ROWS.edgeMargin * 2);
  return Math.max(ITEM_ROWS.minBoxes, Math.min(ITEM_ROWS.maxBoxes, Math.floor(usable / ITEM_ROWS.boxSpacing) + 1));
}

/**
 * 상자 줄 자리 (중심선 누적 거리, m). 줄 수 = 예상 랩 ÷ gapSeconds (minRows~maxRows).
 * 후보 = 코너를 빠져나온 직선 초입 (코너 끝 + exitOffset~exitMax, 직선이 minStraight 이상). 후보 중 줄 사이 예상 시간이 가장 고른 조합.
 * 후보가 모자라면 시간으로 고르게 나눈 자리를 다음 직선 점으로 밀어 채운다.
 */
export function rowDistances(points: readonly Point[], pace: ItemPace): number[] {
  const n = points.length;
  if (n < 4) return [];
  const p = lapProfile(points, pace);
  const R = ITEM_ROWS;
  const rows = Math.max(R.minRows, Math.min(R.maxRows, Math.round((p.lap * (pace.itemLap ?? 1)) / R.gapSeconds)));
  const corner = p.radius.map((r) => r < R.cornerRadius);
  const usable = (d: number) => d >= R.startClear && d < p.total - 5;
  const timeAt = (d: number) => {
    const i = Math.max(0, p.s.findIndex((x, j) => j === n - 1 || p.s[j + 1] > d));
    const next = i + 1 < n ? p.s[i + 1] : p.total, tNext = i + 1 < n ? p.time[i + 1] : p.lap;
    return p.time[i] + ((d - p.s[i]) / Math.max(1e-6, next - p.s[i])) * (tNext - p.time[i]);
  };
  const candidates: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!corner[(i - 1 + n) % n] || corner[i]) continue;
    let run = 0;
    for (let j = i; j < i + n && !corner[j % n]; j++) run += Math.hypot(points[(j + 1) % n].x - points[j % n].x, points[(j + 1) % n].z - points[j % n].z);
    if (run < R.minStraight) continue;
    // 직선 초입: 코너 끝 + exitOffset ~ exitMax (직선 끝 10m 전까지), exitStep 마다 후보
    for (let off = R.exitOffset; off <= Math.min(R.exitMax, run - 10); off += R.exitStep) {
      const d = (p.s[i] + off) % p.total;
      if (usable(d)) candidates.push(d);
    }
  }
  let best: number[] = [];
  const combos = (n: number, k: number) => { let c = 1; for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1); return c; };
  if (candidates.length === 0 || rows > 4 || combos(candidates.length, rows) > 60000) {
    // 줄이 많은 긴 맵: 시작 자리마다 목표 시각(시작 + k · 한 바퀴 ÷ 줄 수)에 줄을 놓는다. 그 근처(±fitShare)에 직선 초입 후보가
    // 있으면 그 자리, 없으면(긴 직선 · 완만한 코너가 이어지는 구간) 코너가 아닌 가장 가까운 지점. 줄 사이는 한 바퀴 ÷ 줄 수의 절반 이상.
    const ideal = p.lap / rows, exits = candidates.map(timeAt);
    const plain: [number, number][] = []; // [시각, 거리] 코너 아닌 지점 10m 간격
    for (let i = 0, last = -Infinity; i < n; i++) if (!corner[i] && usable(p.s[i]) && p.s[i] - last >= 10) { plain.push([p.time[i], p.s[i]]); last = p.s[i]; }
    const nearest = (list: [number, number][], want: number, after: number) => {
      let pick: [number, number] | null = null;
      for (const c of list) {
        const t = c[0] < after - 1e-6 ? c[0] + p.lap : c[0];
        if (t - after < ideal * 0.5 || t - after > ideal * 1.5) continue;
        if (!pick || Math.abs(t - want) < Math.abs(pick[0] - want)) pick = [t, c[1]];
      }
      return pick;
    };
    const starts: [number, number][] = candidates.length ? candidates.map((d, i) => [exits[i], d]) : plain;
    let bestErr = Infinity;
    for (const start of starts) {
      const chosen: [number, number][] = [start];
      for (let k = 1; k < rows; k++) {
        const want = start[0] + k * ideal, prev = chosen[k - 1][0];
        const exit = nearest(candidates.map((d, i) => [exits[i], d]), want, prev);
        const pick = exit && Math.abs(exit[0] - want) <= ideal * R.fitShare ? exit : nearest(plain, want, prev) ?? exit;
        if (!pick || pick[0] >= start[0] + p.lap - ideal * 0.5) break;
        chosen.push(pick);
      }
      let e = (rows - chosen.length) * ideal ** 2;
      for (let i = 0; i < chosen.length; i++) e += ((i + 1 < chosen.length ? chosen[i + 1][0] : start[0] + p.lap) - chosen[i][0] - ideal) ** 2;
      if (e < bestErr) [bestErr, best] = [e, chosen.map((c) => c[1])];
    }
  } else if (candidates.length >= rows) {
    // 후보 조합 전부 (후보는 거리순 = 시간순). 줄 사이 시간이 한 바퀴 ÷ 줄 수에서 덜 벗어날수록 좋음
    const times = candidates.map(timeAt), ideal = p.lap / rows;
    let bestErr = Infinity;
    const chosen: number[] = [];
    const pick = (from: number) => {
      if (chosen.length === rows) {
        let e = 0;
        for (let i = 0; i < rows; i++) e += ((i + 1 < rows ? times[chosen[i + 1]] : times[chosen[0]] + p.lap) - times[chosen[i]] - ideal) ** 2;
        if (e < bestErr) [bestErr, best] = [e, chosen.map((c) => candidates[c])];
        return;
      }
      for (let i = from; i <= candidates.length - (rows - chosen.length); i++) {
        chosen.push(i);
        pick(i + 1);
        chosen.pop();
      }
    };
    pick(0);
  } else {
    best = [...candidates];
    const t0 = timeAt(best[0] ?? R.startClear);
    for (let r = 0; best.length < rows && r < rows * 3; r++) {
      const want = (t0 + (p.lap / rows) * (r + 1)) % p.lap;
      let i = p.time.findIndex((t) => t >= want);
      if (i < 0) i = 0;
      for (let step = 0; step < n && (corner[i] || !usable(p.s[i])); step++) i = (i + 1) % n;
      const d = p.s[i];
      if (usable(d) && best.every((x) => Math.abs(timeAt(x) - timeAt(d)) > p.lap / rows / 2)) best.push(d);
    }
  }
  return best.sort((a, b) => a - b);
}

/**
 * 상자 자리: 줄(rowDistances)마다 도로 폭에 맞춰 가로로 3~5개 (boxesPerRow), 어느 라인에서도 하나는 주울 수 있다.
 * `points` 는 x/z 만 보면 된다 (three Vector3 도 됨). `pace` 는 이 판 클래스 (ITEM_ROWS.pace).
 */
export function boxLayout(points: readonly Point[], halfWidth: number, pace: ItemPace = ITEM_ROWS.pace.kart): ItemBox[] {
  const out: ItemBox[] = [];
  const n = points.length;
  if (n < 4) return out;
  const segments = points.map((a, i) => Math.hypot(points[(i + 1) % n].x - a.x, points[(i + 1) % n].z - a.z));
  const count = boxesPerRow(halfWidth);
  const span = Math.min(halfWidth * 2 - ITEM_ROWS.edgeMargin * 2, (count - 1) * ITEM_ROWS.boxSpacing);
  for (const distance of rowDistances(points, pace)) {
    let seg = 0, start = 0;
    while (seg < n - 1 && start + segments[seg] < distance) start += segments[seg++];
    const a = points[seg], b = points[(seg + 1) % n], len = segments[seg] || 1;
    const t = Math.min(1, (distance - start) / len);
    const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
    for (let k = 0; k < count; k++) {
      const off = -span / 2 + (span * k) / (count - 1);
      out.push({ id: out.length, x: a.x + (b.x - a.x) * t - dz * off,
        y: (a.y ?? 0) + ((b.y ?? a.y ?? 0) - (a.y ?? 0)) * t,
        z: a.z + (b.z - a.z) * t + dx * off, cooldown: 0 });
    }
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
      } else if (c.ai && c.active !== false && s.punctured) {
        // AI 펑크: 빈손이면 잠깐 뒤 수리 (사람의 빈손 Shift 와 같음 — 안 고치면 상자 줄이 드문 맵에서 완주를 못 함)
        s.aiWait -= dt;
        if (s.aiWait <= 0) {
          const e = this.useOrRepair(i, cars);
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
        else {
          s.punctured = true;
          s.boost = 0;
          if (!s.item) s.aiWait = ARCADE.aiRepairDelay; // 무작위 안 씀 (멀티에서 아이템 뽑기 순서가 어긋나지 않게)
          events.push({ t: 'puncture', car: victim, by: spike.owner });
        }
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
