import { buildPhysics, rateCar } from '../vehicle/catalog/build';
import { CAR_SPECS, type CarSpec } from '../vehicle/catalog/specs';
import { findTier, TIERS, type TierId } from '../tiers';
import { classOfTier, type VehicleClass } from './raceSetup';

/**
 * 차 고르기 카탈로그 (레이싱 경험 3단계): 색이 아니라 '모델'을 고른다.
 * - 같은 모델의 색 차(gt4-strada-red · -white …)는 한 카드. 색 · 무늬는 다음 화면(내 디자인)과 차고에서.
 * - 수치는 실제 물리 값(buildPhysics → rateCar · 같은 힘 모델)으로: 최고속도 · 0→100 · 100→0 제동거리 · 횡 G · 출력 · 무게.
 * - 막대 1~10 은 레이싱 리그 모든 클래스 차 안에서 비교 (카트 = 낮음 … F1 = 높음). 안정성은 클래스 자동 보정 포함.
 * - 클래스 안 모델은 '성향'만 다르다 (4단계: GT 모델 · F1 팀 traits, 장점 하나 ↔ 단점 하나, 밸런스 MODELS=1 racing:balance):
 *   장단점 첫 줄 = 그 모델 성향, 둘째 줄 = 클래스 공통. 난이도 · 자동 보정 · 추천은 클래스 것.
 */
export interface VehicleNumbers {
  topKmh: number;
  t100: number;
  brake100: number;
  lateralG: number;
  kw: number;
  kg: number;
}
export type BarId = 'topSpeed' | 'acceleration' | 'braking' | 'cornering' | 'stability';
export interface VehicleModel {
  /** 카드 열쇠 (같은 모양 차 묶음). */
  key: string;
  tier: TierId;
  vehicleClass: VehicleClass;
  name: string;
  /** 모양 한 줄 (GT: 엔진 자리 · F1: 팀 성향). */
  shape: string;
  /** 이 모델로 고르면 쓰는 차 id (첫 색). */
  carId: string;
  carIds: string[];
  numbers: VehicleNumbers;
  bars: Record<BarId, number>;
  /** 1 쉬움 … 5 어려움. */
  difficulty: number;
  assist: string;
  pros: [string, string];
  cons: [string, string];
  recommended: string;
}

export const BAR_LABELS: Record<BarId, string> = { topSpeed: '최고속도', acceleration: '가속', braking: '제동', cornering: '코너링', stability: '안정성' };

const CLASS_TEXT: Record<VehicleClass, { pros: [string, string]; cons: [string, string]; recommended: string; difficulty: number; stability: number; assist: string }> = {
  kart: {
    pros: ['강한 자동 보정 — 처음 타도 코스를 잘 따라가요', '사이드 브레이크 드리프트 부스트로 코너 탈출이 빨라요'],
    cons: ['최고속도가 낮아요 (약 90 km/h)', '다운포스가 없어 긴 고속 코너는 미끄러워요'],
    recommended: '레이싱이 처음인 사람 · 아케이드를 좋아하는 사람', difficulty: 1, stability: 10, assist: '강한 자동 보정',
  },
  gt4: {
    pros: ['양산차 기반이라 움직임을 읽기 쉬워요', 'ABS · 중간 자동 보정으로 실수를 덜 해요'],
    cons: ['GT3보다 느리고 무거워요', '다운포스가 적어 고속 코너는 일찍 감속해야 해요'],
    recommended: '카트 다음 단계 · 실제 차 같은 무게 이동을 배우고 싶은 사람', difficulty: 2, stability: 7, assist: '중간 자동 보정',
  },
  gt3: {
    pros: ['큰 리어 윙 다운포스로 고속 코너가 빨라요', '투어링카보다 강한 가속 · 제동'],
    cons: ['자동 보정이 적어 조작이 민감해요', 'ABS 없음 — 제동을 직접 조절해야 해요'],
    recommended: '투어링카에 익숙하고 본격 레이스카를 원하는 사람', difficulty: 3, stability: 5, assist: '제한적 자동 보정',
  },
  f1: {
    pros: ['가속 · 제동 · 코너링 모두 최고', '다운포스 · ERS 로 고속에서 압도적'],
    cons: ['주행 자동 보정 없음 — 입력이 매우 민감해요', '작은 실수에도 스핀할 수 있어요'],
    recommended: '보조 없이 실력으로 겨루고 싶은 숙련자', difficulty: 5, stability: 2, assist: '자동 보정 없음',
  },
};

const LOOK_TEXT: Record<string, string> = { front: '앞 엔진 · 긴 보닛', mid: '미드십 · 짧은 앞부분', gt: '그랜드 투어러 · 긴 차체', rear: '뒤 엔진 · 짧은 뒷부분' };

/** 100 → 0 km/h 제동 거리 (rateCar 와 같은 힘 모델, 클래스끼리 같은 속도에서 비교). */
function brake100(c: ReturnType<typeof buildPhysics>): number {
  const G = 9.81, dt = 0.01, mu = c.frontFriction * (c.braking ?? 1); // braking = 모델 제동 성향 (traits)
  let v = 100 / 3.6, d = 0;
  while (v > 0.5) {
    const decel = mu * (G + (c.downforce * v * v) / c.mass) + (c.dragCoefficient * v * v) / c.mass;
    d += v * dt;
    v -= decel * dt;
  }
  return Math.round(d * 10) / 10;
}

/** 리그 클래스 차 (연습용 · 세이프티카 제외). */
function leagueSpecs(tier: TierId): CarSpec[] {
  const t = findTier(tier);
  return CAR_SPECS.filter((s) => s.body === t.body && s.cls === t.cls);
}

function modelKey(s: CarSpec): string {
  if (s.body === 'kart') return 'kart';
  if (s.glb) return s.glb;
  return s.id;
}

let cache: VehicleModel[] | null = null;

/** 모든 클래스의 모델 (막대 비교 기준이 모든 클래스라 한 번에 만든다). */
export function allVehicleModels(): VehicleModel[] {
  if (cache) return cache;
  const raw: (Omit<VehicleModel, 'bars'> & { spec: CarSpec })[] = [];
  for (const tier of TIERS.map((t) => t.id)) {
    const cls = classOfTier(tier);
    const text = CLASS_TEXT[cls];
    const groups = new Map<string, CarSpec[]>();
    for (const s of leagueSpecs(tier)) groups.set(modelKey(s), [...(groups.get(modelKey(s)) ?? []), s]);
    for (const [key, specs] of groups) {
      const spec = specs[0];
      const phys = buildPhysics(spec);
      const r = rateCar(spec, phys);
      // 모델 성향 '장점 / 단점' (traits.label) → 장단점 첫 줄
      const [pro, con] = (spec.traits?.label ?? '').split('/').map((x) => x.trim());
      raw.push({
        key, tier, vehicleClass: cls, spec,
        name: cls === 'kart' ? 'Z 카트' : spec.brand,
        shape: cls === 'kart' ? '섬 기본 카트 차체 · 열린 운전석' : cls === 'f1' ? 'F1 2026 규정 차체' : LOOK_TEXT[spec.look ?? ''] ?? '',
        carId: spec.id,
        carIds: specs.map((s) => s.id),
        numbers: { topKmh: spec.top, t100: r.t100, brake100: brake100(phys), lateralG: Math.round(r.lateralG * (phys.mechGrip ?? 1) * 100) / 100, kw: spec.kw, kg: spec.kg },
        difficulty: text.difficulty,
        assist: text.assist,
        pros: pro ? [`${pro} (이 모델)`, text.pros[0]] : text.pros,
        cons: con ? [`${con} (이 모델)`, text.cons[0]] : text.cons,
        recommended: text.recommended,
      });
    }
  }
  // 막대: 모든 클래스 안에서 1~10 (작을수록 좋은 값은 뒤집음)
  const scale = (v: number, lo: number, hi: number, invert = false) => {
    const k = hi === lo ? 1 : (v - lo) / (hi - lo);
    // 소수 한 자리: 클래스 안 모델 성향 차이(몇 km/h · 몇 %)도 막대에 보이게
    return Math.max(1, Math.min(10, Math.round((1 + 9 * (invert ? 1 - k : k)) * 10) / 10));
  };
  const span = (f: (x: (typeof raw)[number]) => number) => [Math.min(...raw.map(f)), Math.max(...raw.map(f))] as const;
  const [tLo, tHi] = span((x) => x.numbers.topKmh);
  const [aLo, aHi] = span((x) => x.numbers.t100);
  const [bLo, bHi] = span((x) => x.numbers.brake100);
  const [cLo, cHi] = span((x) => x.numbers.lateralG);
  cache = raw.map(({ spec: _spec, ...m }) => ({
    ...m,
    bars: {
      topSpeed: scale(m.numbers.topKmh, tLo, tHi),
      acceleration: scale(m.numbers.t100, aLo, aHi, true),
      braking: scale(m.numbers.brake100, bLo, bHi, true),
      cornering: scale(m.numbers.lateralG, cLo, cHi),
      stability: CLASS_TEXT[m.vehicleClass].stability,
    },
  }));
  return cache;
}

/** 그 클래스 모델 카드 목록. */
export function classModels(tier: TierId): VehicleModel[] {
  return allVehicleModels().filter((m) => m.tier === tier);
}

/** 차 id → 그 모델 (색 차도 같은 모델). */
export function modelOfCar(carId: string): VehicleModel | null {
  return allVehicleModels().find((m) => m.carIds.includes(carId)) ?? null;
}
