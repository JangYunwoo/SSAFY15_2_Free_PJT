// ============================================================
//  차종 · 등급 성능 모델 (docs/designs/vehicle-class-and-performance-spec.md §1·§3·§5.3)
//  - 정본은 서버(V41 · GET /api/v1/vehicle-models). 여기는 같은 계산식의 폴백 표 + 상점 화면 계산
//  - 차종은 겉모습 제한이 아니라 성능 프리셋: 어떤 탈것(그린 탈것 · AI 차 · 기본 차)에도 같은 모델을 입힌다
//  - physics[f] = round(base[f] × (1 + tuning[f]/100), 3). speed 는 maxSpeed·boostSpeed 함께
// ============================================================
import { DEFAULT_TEMPLATE } from './car.js';
import { CAR_LINEUP } from './carLineup.js';

export const STARTER = 'open-common';

// 차종 기본 physics (일반 등급) · 보너스 순서 · 잠금 능력치. durability 는 차종 고정 (OPEN 100 = 기존 주행)
export const BODY_CLASSES = {
  OPEN: { name: '오픈카', role: '기본 차 · 고르게 무난해요', order: ['speed', 'accel', 'steer'], locked: 'brake',
    physics: { ...DEFAULT_TEMPLATE.physics, plaza: 1.0, durability: 100 } },
  KEI: { name: '경차', role: '좁은 길 · 쉬운 조향', order: ['accel', 'steer', 'brake'], locked: 'speed',
    physics: { maxSpeed: 10.5, boostSpeed: 15, accel: 1.5, brake: 22, reverse: 4.5, steer: 2.4, coast: 0.7, offroad: 0.55, plaza: 1.0, durability: 85 } },
  SEDAN: { name: '세단', role: '균형형 · 일반 주행에서 가장 빨라요', order: ['speed', 'brake', 'accel'], locked: 'steer',
    physics: { maxSpeed: 11.5, boostSpeed: 16.5, accel: 1.2, brake: 20, reverse: 4, steer: 1.8, coast: 0.5, offroad: 0.5, plaza: 1.0, durability: 110 } },
  SUV: { name: 'SUV', role: '안정 · 비포장에서 가장 빨라요', order: ['speed', 'brake', 'steer'], locked: 'accel',
    physics: { maxSpeed: 10.3, boostSpeed: 15, accel: 1.0, brake: 18, reverse: 4.5, steer: 1.7, coast: 0.7, offroad: 0.8, plaza: 1.0, durability: 130 } },
  SPORTS: { name: '스포츠카', role: '고속 · 직선 도로에서 가장 빨라요', order: ['speed', 'accel', 'brake'], locked: 'steer',
    physics: { maxSpeed: 12.5, boostSpeed: 18, accel: 1.5, brake: 22, reverse: 3.5, steer: 1.7, coast: 0.45, offroad: 0.35, plaza: 0.8, durability: 90 } },
};
export const CLASS_ORDER = ['OPEN', 'KEI', 'SEDAN', 'SUV', 'SPORTS'];

export const GRADES = {
  // speed: 섬 주행 등급 속도 (기본 = 100, movementSpeed.GRADE_SPEED 와 같음 · 1101 #11)
  COMMON: { name: '기본', price: 2400, budget: [], color: '#e6e6e6', speed: 100 },
  PREMIUM: { name: '고급', price: 4800, budget: [4, 2], color: '#9fd3ff', speed: 130 },
  RARE: { name: '희귀', price: 9600, budget: [6, 4, 2], color: '#c3a6ff', speed: 160 },
  ELITE: { name: 'F1 보상', price: 0, budget: [10, 8], color: '#ffd36b', speed: 220 },
};
export const GRADE_ORDER = ['COMMON', 'PREMIUM', 'ELITE'];
export const DRAWABLE_GRADE_ORDER = ['COMMON', 'PREMIUM'];

export const STAT_LABEL = { speed: '속도', accel: '가속', brake: '제동', steer: '조향', offroad: '비포장', durability: '내구도' };
export const STAT_KEYS = Object.keys(STAT_LABEL);

const r3 = (v) => Math.round(v * 1000) / 1000;

/** 기본 physics × 튜닝(%) */
export function physicsFor(base, tuning = {}) {
  const p = { ...base }, b = (k) => Number(tuning[k]) || 0;
  p.maxSpeed = r3(base.maxSpeed * (1 + b('speed') / 100));
  p.boostSpeed = r3(base.boostSpeed * (1 + b('speed') / 100));
  for (const f of ['accel', 'brake', 'steer']) p[f] = r3(base[f] * (1 + b(f) / 100));
  return p;
}

/** 상점 막대 (OPEN 일반 = 100) — 서버 VehicleModelRules.stats 와 같은 식 */
export function statsFor(p) {
  const pct = (v) => Math.round(v * 100);
  return {
    speed: pct(p.maxSpeed / 11), accel: pct(p.accel / 1.2), brake: pct(p.brake / 20), steer: pct(p.steer / 1.9),
    offroad: pct((p.boostSpeed * p.offroad) / (16 * 0.5)), durability: Math.round(p.durability ?? 100),
  };
}

// 폴백 목록 (서버가 없을 때 · 손님 오프라인): 차종 × 등급, 보너스는 차종 순서대로 등급 예산을 나눔
export function fallbackModels() {
  const out = [];
  let sort = 0;
  for (const grade of DRAWABLE_GRADE_ORDER) for (const cls of CLASS_ORDER) {
    const C = BODY_CLASSES[cls], G = GRADES[grade];
    const tuning = Object.fromEntries(G.budget.map((v, i) => [C.order[i], v]));
    const physics = physicsFor(C.physics, tuning), code = `${cls.toLowerCase()}-${grade.toLowerCase()}`;
    out.push({
      modelCode: code, bodyClass: cls, bodyClassName: C.name, role: C.role, name: `${C.name} ${G.name}`,
      grade: { code: grade, name: G.name, color: G.color, price: G.price },
      price: code === STARTER ? 0 : G.price, physics, stats: statsFor(physics), appearance: { hubCapColor: G.color },
      starter: code === STARTER, owned: code === STARTER, sortOrder: ++sort,
    });
  }
  return out;
}

// 상점에서 파는 차 = 기본 카트(starter) + 슈퍼카 + 매장 라인업 (서버 V20261023055153 · V20261116122754). 서버가 없을 때 상점 폴백
export const SUPERCAR = 'super-italia';
export function shopFallbackModels() {
  const all = fallbackModels(), kart = all.find((m) => m.starter), premium = all.find((m) => m.modelCode === 'sports-premium');
  return [
    { ...kart, name: '기본 카트' },
    { ...premium, modelCode: SUPERCAR, name: '이탈리아 V8', appearance: { ...premium.appearance, realModel: 'italia' }, sortOrder: 30 },
    // 매장 라인업 (서버 V20261116122754 · 같은 차종 고급 모델 성능)
    ...CAR_LINEUP.map((c, i) => {
      const base = all.find((m) => m.modelCode === `${c.bodyClass.toLowerCase()}-premium`) ?? premium;
      return { ...base, modelCode: c.key, name: c.name, appearance: { ...base.appearance, realModel: c.key, category: c.category }, sortOrder: 100 + i };
    }),
  ];
}

/** 지금 모델 대비 능력치 차이 (+ 좋아짐 / − 나빠짐 / 0 같음) */
export function statDiff(model, current) {
  return Object.fromEntries(STAT_KEYS.map((k) => [k, (model?.stats?.[k] ?? 0) - (current?.stats?.[k] ?? 0)]));
}

/**
 * 다음 목표 (스펙 §5.3): 지금 차종의 다음 등급(이미 가진 등급은 건너뜀) → 없으면 아직 없는 가장 싼 모델 (지금 상점: 슈퍼카).
 * 반환 { model, remaining, days } 또는 null (전부 가짐)
 */
export function nextGoal(models, currentCode, balance, dailyCoins = 640) {
  const byOrder = (a, b) => a.sortOrder - b.sortOrder;
  const current = models.find((m) => m.modelCode === currentCode) ?? models.find((m) => m.starter);
  const gi = (m) => GRADE_ORDER.indexOf(m.grade.code);
  let goal = null;
  if (current) {
    goal = models.filter((m) => m.bodyClass === current.bodyClass && gi(m) > gi(current) && !m.owned)
      .sort((a, b) => gi(a) - gi(b) || byOrder(a, b))[0] ?? null;
  }
  goal ??= models.filter((m) => !m.owned).sort((a, b) => a.price - b.price || byOrder(a, b))[0] ?? null;
  if (!goal) return null;
  const remaining = Math.max(0, goal.price - (balance ?? 0));
  return { model: goal, remaining, days: remaining === 0 ? 0 : Math.ceil(remaining / dailyCoins) };
}
