/**
 * The 2026 F1 grid: ten teams with real headline figures (approximate, public
 * data): power, mass, top speed and dimensions. Physics and ratings are
 * derived from these numbers (see ./build.ts); the body is the shared F1 GLB
 * painted in team colors. The other classes and body types stay in the types
 * so the procedural visuals and build tables keep working if cars are added.
 */
export type CarClass = 'kart' | 'street' | 'sports' | 'gt' | 'hyper' | 'formula';
export type Drive = 'FWD' | 'RWD' | 'AWD';
/** Body archetype used by the procedural model. */
export type BodyType = 'kart' | 'hatch' | 'sedan' | 'sports' | 'wagon' | 'coupe' | 'roadster' | 'mid' | 'gt4' | 'gt3' | 'supercar' | 'lmp' | 'f1' | 'openwheel' | 'indy' | 'fe';
/**
 * Shape of a league GT car (ParametricCarVisual): engine layout of the road car it is based on.
 * front = front-engine coupe, gt = long-bonnet front-engine GT, mid = mid-engine, rear = rear-engine.
 * Only the look changes: every car of a tier has the same physics.
 */
export type GtLook = 'front' | 'gt' | 'mid' | 'rear';
/** Engine sound family. */
export type EngineType = 'i4' | 'i6' | 'flat6' | 'v6' | 'v8' | 'v10' | 'v12' | 'w16' | 'f1' | 'electric';

export interface CarSpec {
  id: string;
  brand: string;
  model: string;
  cls: CarClass;
  body: BodyType;
  /** Peak power (kW). */
  kw: number;
  /** Mass incl. driver (kg). */
  kg: number;
  /** Real top speed (km/h). */
  top: number;
  drive: Drive;
  /** Length, width, height, wheelbase (m). */
  dims: [number, number, number, number];
  engine: EngineType;
  /** League GT car shape (gt4 · gt3 bodies): the code-built fallback while `glb` loads (or if it fails). */
  look?: GtLook;
  /** League GT car body model: public/racing/models/gt/<glb>.glb (open-source model, invented name · no logos). */
  glb?: string;
  /** Body color, accent (wings, stripes). */
  color: number;
  accent?: number;
  /** Electronically limited top speed (power could go faster). */
  limited?: boolean;
  /** Real top speed (km/h) of a car whose limiter (`top`, with `limited`) holds it far below: its drag comes from this. */
  realTop?: number;
  /** Team character (F1): multipliers around the shared 2026 baseline (top speed then follows from power and drag). */
  traits?: CarTraits;
  /**
   * Practice car: tyre μ, aero load (½ρClA), launch force (g), centre-of-mass height (m) and
   * steering lock (rad at standstill, rad at speed, fade speed m/s) in place of the body template's;
   * cornerAssist: the player is held to this share of the racing line's speed limit (lifts, then brakes).
   */
  tune?: { mu: number; downforce: number; launchG: number; cgHeight: number; steer: [low: number, high: number, fadeSpeed: number]; cornerAssist: number };
}

export interface CarTraits {
  /** Aero load: speed through fast bends (more wing also means a little more drag). */
  downforce: number;
  /** Aero efficiency: drag at the same downforce (lower = slippier, higher top speed). */
  drag: number;
  /** Braking grip: brake stability, how late it can brake. */
  braking: number;
  /** Mechanical grip: slow corners. */
  grip: number;
  /** Rear traction out of slow corners (less wheelspin / snap oversteer). */
  traction: number;
  /** Tyre wear rate (lower = kinder on tyres). */
  tyreWear: number;
  /** Short description for the menu. */
  label: string;
}

type Row = [id: string, brand: string, model: string, body: BodyType, kw: number, kg: number, top: number, drive: Drive, dims: [number, number, number, number], engine: EngineType, color: number, accent?: number, limited?: boolean];

const rows = (cls: CarClass, list: Row[]): CarSpec[] =>
  list.map(([id, brand, model, body, kw, kg, top, drive, dims, engine, color, accent, limited]) => ({ id, brand, model, cls, body, kw, kg, top, drive, dims, engine, color, accent, limited }));

// --- F1 2026: ten teams, two cars each in a race ----------------------------
const F1_DIMS: [number, number, number, number] = [5.4, 1.9, 0.95, 3.4];
const FORMULA = rows('formula', [
  ['f1-ferrari', '한강 레이싱', 'F1 2026', 'f1', 790, 800, 348, 'RWD', F1_DIMS, 'f1', 0xd40000, 0x1c1c1c],
  ['f1-mercedes', '남산 모터스', 'F1 2026', 'f1', 785, 800, 347, 'RWD', F1_DIMS, 'f1', 0xc7ccd1, 0x00a19b],
  ['f1-redbull', '관악 레이싱', 'F1 2026', 'f1', 765, 800, 343, 'RWD', F1_DIMS, 'f1', 0x1e2a5a, 0xd0021b],
  ['f1-mclaren', '노을 레이싱', 'F1 2026', 'f1', 750, 800, 342, 'RWD', F1_DIMS, 'f1', 0xff8000, 0x1c1c1c],
  ['f1-aston', '숲 그랑프리', 'F1 2026', 'f1', 735, 800, 340, 'RWD', F1_DIMS, 'f1', 0x00665e, 0xc4d600],
  ['f1-alpine', '파도 레이싱', 'F1 2026', 'f1', 720, 800, 343, 'RWD', F1_DIMS, 'f1', 0x1f5fbf, 0xff4fa0],
  ['f1-williams', '청계 레이싱', 'F1 2026', 'f1', 770, 800, 350, 'RWD', F1_DIMS, 'f1', 0x00205b, 0x00a0de],
  ['f1-racingbulls', '서울숲 주니어', 'F1 2026', 'f1', 760, 800, 343, 'RWD', F1_DIMS, 'f1', 0xf2f2f2, 0x2f5fd0],
  ['f1-haas', '광화문 레이싱', 'F1 2026', 'f1', 760, 800, 345, 'RWD', F1_DIMS, 'f1', 0xf2f2f2, 0xd0021b],
  ['f1-audi', '잠실 레이싱', 'F1 2026', 'f1', 755, 808, 341, 'RWD', F1_DIMS, 'f1', 0x8a8f94, 0xbb0a30],
]);

// Team characters (before evening out, below): strengths and weaknesses, after The Race's "every 2025 car's key
// strength and weakness" and the 2025 speed traps (Ferrari / Williams fastest, McLaren
// slow on the straights but best in corners). Each team trades: the sum is balanced by
// lap-time simulation over five circuits (scripts/team-balance.ts), so a different team
// wins at Monza, Monaco and Suzuka. Power (kW) is in the rows above.
const TRAITS: Record<string, CarTraits> = {
  'f1-ferrari': { downforce: 0.96, drag: 0.94, grip: 0.985, traction: 0.97, braking: 1.02, tyreWear: 0.95, label: '최고속도 · 파워 / 저속 트랙션 약함' },
  'f1-mercedes': { downforce: 1.01, drag: 0.95, grip: 1, traction: 1.07, braking: 0.95, tyreWear: 1.12, label: '엔진 · 효율 · 트랙션 / 제동 · 타이어 마모' },
  'f1-redbull': { downforce: 1.07, drag: 1, grip: 0.99, traction: 0.97, braking: 1.03, tyreWear: 1.1, label: '고속 코너 · 제동 / 저속 · 뒷타이어' },
  'f1-mclaren': { downforce: 1.09, drag: 1.06, grip: 1.02, traction: 1.02, braking: 0.91, tyreWear: 0.85, label: '코너 최강 · 타이어 관리 / 직선 · 제동' },
  'f1-aston': { downforce: 1.08, drag: 1.04, grip: 0.98, traction: 0.96, braking: 1.1, tyreWear: 0.98, label: '다운포스 · 제동 / 파워 · 저속 코너' },
  'f1-alpine': { downforce: 1.06, drag: 0.98, grip: 0.99, traction: 1.07, braking: 0.99, tyreWear: 1, label: '고속 코너 · 트랙션 / 파워 부족' },
  'f1-williams': { downforce: 0.99, drag: 0.9, grip: 0.985, traction: 0.98, braking: 1, tyreWear: 1.02, label: '직선 최강 / 저속 코너' },
  'f1-racingbulls': { downforce: 0.92, drag: 0.98, grip: 1.035, traction: 1.04, braking: 0.92, tyreWear: 1, label: '저속 코너 · 트랙션 / 고속 코너 · 제동' },
  'f1-haas': { downforce: 1, drag: 1, grip: 1, traction: 1, braking: 1, tyreWear: 1, label: '균형형' },
  'f1-audi': { downforce: 0.93, drag: 0.97, grip: 0.99, traction: 1, braking: 1.05, tyreWear: 0.9, label: '제동 · 타이어 관리 / 다운포스 부족' },
};
// Players found the gaps too big (some cars turned in badly): every team keeps its character
// but only SPREAD of each difference, and no car falls below a floor in what makes it turn
// and stop (downforce, mechanical grip, traction, braking) or above a ceiling in drag and
// tyre wear. Power is evened out the same way.
const SPREAD = 0.4;
const FLOOR = 0.985;
const CEILING = 1.03;
const REF_KW = 760;
const MIN_KW = 750;
const close = (v: number) => 1 + (v - 1) * SPREAD;
for (const spec of FORMULA) {
  const t = TRAITS[spec.id];
  spec.traits = {
    downforce: Math.max(close(t.downforce), FLOOR),
    grip: Math.max(close(t.grip), FLOOR),
    traction: Math.max(close(t.traction), FLOOR),
    braking: Math.max(close(t.braking), FLOOR),
    drag: Math.min(close(t.drag), CEILING),
    tyreWear: Math.min(close(t.tyreWear), CEILING),
    label: t.label,
  };
  spec.kw = Math.max(Math.round(REF_KW + (spec.kw - REF_KW) * SPREAD), MIN_KW);
}

/** The safety car (Mercedes-AMG GT Black Series class): race control only. */
export const SAFETY_CAR: CarSpec = rows('sports', [
  ['safety-car', 'Safety Car', 'GT', 'supercar', 537, 1520, 325, 'RWD', [4.6, 2.0, 1.25, 2.63], 'v8', 0xb9bec4, 0x00a19b],
])[0];

/**
 * Practice car: the safety car's body (no light bar), limited to 99 km/h, with everything else maxed:
 * AWD, high-grip tyres, heavy aero and launch force (acceleration, handling and braking bars at 100).
 * Beginner-proof: a low centre of mass so full lock can't roll it, a lock that shrinks with speed
 * to about what the tyres can hold (~2 g at 99 km/h), so the nose runs wide instead of the car tipping
 * or spinning (a hairpin still gets the full low-speed lock), and a corner speed assist that lifts and
 * brakes for the next bend so the car can follow the racing line. Its rivals are practice cars too.
 */
const PRACTICE_CAR: CarSpec = {
  ...SAFETY_CAR,
  id: 'practice-amg',
  brand: '연습용 GT',
  model: '(세이프티카 기반)',
  top: 99,
  limited: true,
  realTop: SAFETY_CAR.top,
  drive: 'AWD',
  tune: { mu: 2, downforce: 6.5, launchG: 2, cgHeight: 0.2, steer: [0.54, 0.08, 25], cornerAssist: 0.9 },
};

// --- 레이싱 리그 티어 차 (shared/racing-tiers.json) ---------------------------
// 티어 안에서는 모두 같은 성능(색만 다름): 차 성능 차이는 2b 의 스탯 200 으로만 생긴다.
// 실버 카트: 경량 카트(엔진 ~15 kW, 운전자 포함 165 kg) — 레이싱 리그 입문용, 약 90 km/h.
const KART_DIMS: [number, number, number, number] = [1.9, 1.35, 0.65, 1.12];
// 골드 GT4: 공도용 스포츠카 기반 입문 레이스카(BoP 약 320 kW, 운전자 포함 1480 kg) — 작은 리어 윙 · 낮은 다운포스, 약 235 km/h.
const GT4_DIMS: [number, number, number, number] = [4.45, 1.9, 1.27, 2.55];
// 플래티넘 GT3: 레이스 전용 GT(약 410 kW, 1330 kg) — 넓은 펜더 · 큰 리어 윙 · 스플리터 · 디퓨저, 약 285 km/h.
const GT3_DIMS: [number, number, number, number] = [4.6, 2.04, 1.2, 2.65];
const TIER_COLORS: [suffix: string, name: string, color: number, accent: number][] = [
  ['red', '레드', 0xd8312b, 0x1c1c1c],
  ['blue', '블루', 0x2766d6, 0xf2f2f2],
  ['yellow', '옐로', 0xf2c014, 0x1c1c1c],
  ['green', '그린', 0x1f9d55, 0xf2f2f2],
  ['white', '화이트', 0xeeeeee, 0xd8312b],
];
const tierCars = (prefix: string, brand: string, cls: CarClass, body: BodyType, kw: number, kg: number, top: number, drive: Drive, dims: [number, number, number, number], engine: EngineType, limited?: boolean): CarSpec[] =>
  TIER_COLORS.map(([suffix, name, color, accent]) => ({ id: `${prefix}-${suffix}`, brand, model: name, cls, body, kw, kg, top, drive, dims, engine, color, accent, limited }));
/** Z카트 2026-11-22 시연: 90 → 110 km/h (출력 15 → 20 kW, shared/racing-tiers.json topSpeedKmh 와 같이). Z카트만 8색 (위 5색 + 주황 · 보라 · 분홍). */
const KART_EXTRA_COLORS: typeof TIER_COLORS = [
  ['orange', '오렌지', 0xf28c28, 0x1c1c1c],
  ['purple', '퍼플', 0x7b4fd6, 0xf2f2f2],
  ['pink', '핑크', 0xf27ba8, 0x1c1c1c],
];
export const KARTS = [...tierCars('kart', '카트', 'kart', 'kart', 20, 165, 110, 'RWD', KART_DIMS, 'i4', true),
  ...KART_EXTRA_COLORS.map(([suffix, name, color, accent]): CarSpec => ({ id: `kart-${suffix}`, brand: '카트', model: name, cls: 'kart', body: 'kart', kw: 20, kg: 165, top: 110, drive: 'RWD', dims: KART_DIMS, engine: 'i4', color, accent, limited: true }))];

/**
 * GT4 · GT3: 차 모양 3가지 × 색 2가지. 이름은 실제 차(포르쉐 · BMW · 페라리 …)를 떠올리게 하는 가상 이름 — 로고 · 실제 차 이름 없음.
 * 티어 안에서는 모양 · 엔진 소리만 다르고 성능은 같다.
 * 차체는 오픈소스 모델 GLB `<접두>-<key>` (public/racing/models/gt, 출처 public/racing/CREDITS.md):
 *   gt4-strada · gt4-media · gt4-gran · gt3-corsa · gt3-centro · gt3-boxer. look 은 GLB 를 받기 전 · 못 받았을 때의 코드 모양.
 */
const GT_COLOR_NAMES: Record<string, string> = { red: '레드', blue: '블루', yellow: '옐로', green: '그린', white: '화이트', silver: '실버', black: '블랙', orange: '오렌지' };
/**
 * GT 모델 성향 (레이싱 경험 4단계): 클래스 안에서 '장점 하나 ↔ 단점 하나' 교환만. traits 는 F1 팀과 같은 뜻
 * (downforce 고속 코너 · grip 저속 코너 · traction 탈출 · braking 제동), top/kg 는 클래스 기준과의 차이.
 * 밸런스: MODELS=1 TIERS=gold,platinum npm run racing:balance — 어느 모델도 평균보다 1% 넘게 빠르지 않고 모든 맵 1등이 아님.
 */
type GtTune = { top: number; kg: number; traits: CarTraits };
type GtModel = [key: string, name: string, look: GtLook, engine: EngineType, colors: [suffix: string, color: number, accent: number][], tune: GtTune];
const gtTraits = (t: Partial<CarTraits> & { label: string }): CarTraits => ({ downforce: 1, drag: 1, braking: 1, grip: 1, traction: 1, tyreWear: 1, ...t });
const gtCars = (prefix: string, body: 'gt4' | 'gt3', kw: number, kg: number, top: number, dims: [number, number, number, number], models: GtModel[]): CarSpec[] =>
  models.flatMap(([key, name, look, engine, colors, tune]) => colors.map(([suffix, color, accent]): CarSpec => ({
    id: `${prefix}-${key}-${suffix}`, brand: name, model: GT_COLOR_NAMES[suffix] ?? suffix, cls: 'gt', body, kw, kg: kg + tune.kg, top: top + tune.top, drive: 'RWD', dims, engine, look, glb: `${prefix}-${key}`, color, accent,
    traits: tune.traits,
  })));
export const GT4_CARS = gtCars('gt4', 'gt4', 320, 1480, 235, GT4_DIMS, [
  ['strada', '스트라다 투어링', 'front', 'i6', [['red', 0xd8312b, 0x1c1c1c], ['white', 0xeeeeee, 0x2766d6]],
    { top: 0, kg: 0, traits: gtTraits({ braking: 1.04, traction: 1.03, grip: 0.975, label: '늦은 제동 · 탈출 안정 / 코너 회전 둔함' }) }],
  ['media', '메디아 투어링', 'mid', 'flat6', [['yellow', 0xf2c014, 0x1c1c1c], ['blue', 0x2766d6, 0xf2f2f2]],
    { top: -5, kg: -10, traits: gtTraits({ grip: 1.03, downforce: 1.02, label: '코너링 · 회전성 / 직선 · 최고속도' }) }],
  ['gran', '그란투어 투어링', 'gt', 'v8', [['green', 0x1f9d55, 0xf2f2f2], ['silver', 0xb9bec4, 0xd8312b]],
    { top: 5, kg: 20, traits: gtTraits({ downforce: 0.975, grip: 0.985, braking: 1.01, label: '최고속도 · 긴 직선 / 무겁고 코너 둔함' }) }],
]);
export const GT3_CARS = gtCars('gt3', 'gt3', 410, 1330, 285, GT3_DIMS, [
  ['corsa', '코르사 GT3', 'front', 'v8', [['red', 0xd8312b, 0xf2f2f2], ['black', 0x1f2226, 0xf2c014]],
    { top: 0, kg: 0, traits: gtTraits({ braking: 1.04, traction: 1.02, grip: 0.98, label: '늦은 제동 · 안정 / 저속 코너 회전 둔함' }) }],
  ['centro', '첸트로 GT3', 'mid', 'v6', [['green', 0x1f9d55, 0x1c1c1c], ['orange', 0xf28c28, 0x1c1c1c]],
    { top: -5, kg: 0, traits: gtTraits({ downforce: 1.05, grip: 1.02, traction: 0.97, braking: 0.98, label: '고속 코너 다운포스 / 직선 · 탈출' }) }],
  ['boxer', '복서 GT3 R', 'rear', 'flat6', [['white', 0xeeeeee, 0xd8312b], ['blue', 0x2766d6, 0xf2c014]],
    { top: 5, kg: 10, traits: gtTraits({ traction: 1.06, downforce: 0.97, grip: 0.985, label: '탈출 트랙션 · 직선 / 고속 코너' }) }],
]);

/** Selectable cars: the ten F1 teams, the practice car, then the league's tier cars. */
export const CAR_SPECS: CarSpec[] = [...FORMULA, PRACTICE_CAR, ...KARTS, ...GT4_CARS, ...GT3_CARS];

export const CLASS_INFO: Record<CarClass, { label: string; description: string }> = {
  kart: { label: '카트', description: '레이싱 리그 Z 카트' },
  street: { label: '스트리트', description: '핫해치 · 고성능 세단' },
  sports: { label: '스포츠', description: '로드 스포츠카 · 쿠페' },
  gt: { label: 'GT 레이스', description: 'GT4 · GT3 레이스카' },
  hyper: { label: '하이퍼', description: '하이퍼카 · 르망 프로토타입' },
  formula: { label: 'F1 2026', description: '10개 팀 · 팀당 2대' },
};
