import * as THREE from 'three';
import { rbox, toonMat, basic } from './toon.js';
import { DEFAULT_TEMPLATE, makeWheel } from './car.js';
import { GRADES } from './vehicleModels.js';
import { disposeVehicleAppearance } from './vehicleAppearance.js';
import { bodyColorOf, secondaryColorOf, trimColorOf, realChassis, realChassisBody, realModelKey } from './realCars.js';

// ============================================================
//  차종 5종의 실제 차체 (docs/designs/vehicle-visual-style-spec.md §4 · §5)
//  - OPEN = 기본 카트(무료 starter · 색만 칠함). 상점 슈퍼카는 realCars 실제 차 모델 차체
//    KEI · SEDAN · SUV · SPORTS 는 은퇴 차종: 실제 차 모델을 못 받았을 때만 둥근 상자(rbox) 조각으로 만든다
//  - 치수는 스펙 §4.2 표: 외형 L×W×H · 충돌 크기 · 바퀴 반지름·자리 · 운전석. 앞 +Z, 바닥 y=0
//  - 조각 목록은 차종마다 한 번만 만들고(PARTS), geometry 는 rbox 캐시 · 재질은 toonMat 캐시 · 등 재질은 이 모듈 공용
//    → 차 한 대를 버려도 다른 차가 쓰는 geometry·재질은 dispose 하지 않는다 (모두 userData.shared 또는 캐시)
//  - 등급은 모양을 바꾸지 않는다: 휠(색·살 모양) · 등 모양 · ELITE 벨트라인 장식 띠만 다르다 (스펙 §4.5)
//  - 시스템 차(기본 차 · PROCEDURAL 기준 차)만 이 차체를 쓴다. 그린 탈것 · AI GLB 는 고유 겉모습 그대로
// ============================================================

export const CHASSIS_CLASSES = ['OPEN', 'KEI', 'SEDAN', 'SUV', 'SPORTS'];

// look: 외형 상자(바퀴 포함) · size: 충돌 크기 · wheels: [x, z] (앞 2개 z>0 만 조향)
export const CHASSIS = {
  OPEN: { look: { length: 2.0, width: 1.3, height: 0.95 }, size: { width: 1.5, length: 2.6 }, wheelRadius: 0.2, wheelX: 0.6, wheelZ: [0.65, -0.62], seat: [0, 0.3, -0.25], roof: null }, // 기본 카트 (kartVehicle KART_LOOK)
  KEI: { look: { length: 2.30, width: 1.56, height: 1.32 }, size: { width: 1.5, length: 2.22 }, wheelRadius: 0.26, wheelX: 0.66, wheelZ: [0.74, -0.74], seat: [0, 0.30, -0.05], roof: 1.32 },
  SEDAN: { look: { length: 2.70, width: 1.66, height: 1.18 }, size: { width: 1.5, length: 2.6 }, wheelRadius: 0.28, wheelX: 0.71, wheelZ: [0.88, -0.88], seat: [0, 0.28, -0.15], roof: 1.18 },
  SUV: { look: { length: 2.66, width: 1.72, height: 1.36 }, size: { width: 1.5, length: 2.58 }, wheelRadius: 0.32, wheelX: 0.74, wheelZ: [0.86, -0.86], seat: [0, 0.40, -0.15], roof: 1.36 },
  SPORTS: { look: { length: 2.70, width: 1.72, height: 1.00 }, size: { width: 1.5, length: 2.6 }, wheelRadius: 0.28, wheelX: 0.74, wheelZ: [0.90, -0.84], seat: [0, 0.20, -0.30], roof: 1.00 },
};

// 등급: 휠 색 = 상점 등급 색(V41 appearance.hubCapColor 와 같음) · 휠 모양 · 등 모양 · 장식 띠
export const GRADE_STYLE = {
  COMMON: { hub: 'disc', light: 'square', trim: false },
  PREMIUM: { hub: 'disc', light: 'round', trim: false },
  RARE: { hub: 'spoke', light: 'bar', trim: false },
  ELITE: { hub: 'star', light: 'bar', trim: true },
};

// 실제 차 모델(realCars.js)을 받아 둔 차는 그 모델의 차체 크기 · 바퀴 자리로 (충돌 크기 · 운전석은 차종 값 그대로)
//  realModel: 성능 모델 appearance.realModel (슈퍼카) · 없으면 차종 기본 모델
export const chassisDims = (cls, realModel = null) => {
  const c = CHASSIS[cls], real = realChassis(cls, realModel);
  return real ? { ...c, look: real.look, wheelRadius: real.wheelRadius, wheelX: real.wheelX, wheelZ: real.wheelZ } : c;
};

export const chassisClass = (c) => (CHASSIS[String(c ?? '').toUpperCase()] ? String(c).toUpperCase() : 'OPEN');
export const chassisGrade = (g) => (GRADE_STYLE[String(g ?? '').toUpperCase()] ? String(g).toUpperCase() : 'COMMON');

/** 서버 모델 view({ bodyClass, grade: { code }, appearance }) · 섬 카드 tpl({ bodyClass, grade, realModel }) 어느 쪽이든 → { bodyClass, grade, realModel } */
export function chassisOf(src) {
  const grade = typeof src?.grade === 'string' ? src.grade : src?.grade?.code;
  const real = src?.realModel ?? src?.appearance?.realModel;
  const out = { bodyClass: chassisClass(src?.bodyClass), grade: chassisGrade(grade) };
  return typeof real === 'string' ? { ...out, realModel: real } : out; // 슈퍼카가 아니면 예전 모양 그대로
}

export function hubStyle(grade) {
  const g = chassisGrade(grade);
  return { color: GRADES[g].color, shape: GRADE_STYLE[g].hub };
}

/**
 * 차종 템플릿: base(서버 템플릿 · 기본 차)의 성능은 그대로, 크기·바퀴·운전석·등급 휠만 차종 값으로.
 * Car.setTemplate 에 그대로 넣는다.
 */
export function chassisTemplate(bodyClass, base = DEFAULT_TEMPLATE, grade = 'COMMON', realModel = null) {
  const cls = chassisClass(bodyClass), c = chassisDims(cls, realModel), [zf, zb] = c.wheelZ, x = c.wheelX, real = realModelKey(cls, realModel);
  const { realModel: _prev, ...rest } = base ?? {}; // 앞 차의 실제 차 모델 열쇠는 물려받지 않음
  return {
    ...rest, bodyClass: cls, grade: chassisGrade(grade), ...(real ? { realModel: real } : {}),
    physics: { ...(base?.physics ?? DEFAULT_TEMPLATE.physics) },
    size: { ...c.size },
    attachment: { seat: [...c.seat], wheels: [[-x, zf], [x, zf], [-x, zb], [x, zb]], wheelRadius: c.wheelRadius, hub: hubStyle(grade) },
  };
}

// ---------- 조각 목록 (로컬 m, 스펙 §4.2 치수에 맞춤) ----------
//  [재질, [w, h, d], [x, y, z], rotX?]  재질: body(차체색) · sec(보조색) · glass · trim · grade(등급 장식)
//  창(glass) 앞뒤 끝은 기둥이 0.01 바깥에서 덮는다: 같은 면에 겹치면 z-fighting 줄무늬가 생김
//  등은 따로 (등급마다 모양이 달라서): light = { head: [x, y, z], tail: [x, y, z] } — x 는 ± 한 쌍
const B = 'body', S = 'sec', G = 'glass', T = 'trim';
const PARTS = {
  // 짧고 키 큰 상자, 보닛 거의 없음 · 창이 길이 대부분 · 두 가지 색 지붕(보조색)
  KEI: {
    parts: [
      [B, [1.44, 0.60, 2.24], [0, 0.52, 0]],
      [S, [1.46, 0.10, 2.26], [0, 0.30, 0]],
      [G, [1.30, 0.36, 1.86], [0, 1.00, -0.08]],
      [B, [1.34, 0.36, 0.08], [0, 1.00, 0.82]],
      [B, [1.34, 0.36, 0.10], [0, 1.00, -0.12]],
      [B, [1.34, 0.36, 0.08], [0, 1.00, -0.98]],
      [S, [1.38, 0.14, 1.96], [0, 1.25, -0.08]],
    ],
    light: { head: [0.48, 0.62, 1.13], tail: [0.5, 0.64, -1.13] }, belt: 0.82, bodyW: 1.44, bodyL: 2.24,
  },
  // 보닛 · 실내 · 트렁크 3단 (0.30 : 0.45 : 0.25), 낮은 지붕
  SEDAN: {
    parts: [
      [B, [1.50, 0.56, 2.62], [0, 0.50, 0]],
      [S, [1.52, 0.10, 2.64], [0, 0.30, 0]],
      [B, [1.44, 0.06, 0.78], [0, 0.79, 0.92]],
      [B, [1.44, 0.06, 0.60], [0, 0.79, -1.0]],
      [G, [1.30, 0.30, 1.18], [0, 0.93, -0.08]],
      [B, [1.34, 0.30, 0.08], [0, 0.93, 0.48]],
      [B, [1.34, 0.30, 0.10], [0, 0.93, -0.08]],
      [B, [1.34, 0.30, 0.08], [0, 0.93, -0.64]],
      [B, [1.36, 0.10, 1.04], [0, 1.13, -0.10]],
    ],
    light: { head: [0.5, 0.60, 1.32], tail: [0.5, 0.62, -1.32] }, belt: 0.78, bodyW: 1.50, bodyL: 2.62,
  },
  // 가장 높은 2박스 · 바퀴 둘레 어두운 휠아치 띠 · 루프랙
  SUV: {
    parts: [
      [B, [1.52, 0.60, 2.58], [0, 0.62, 0]],
      [T, [1.56, 0.16, 2.60], [0, 0.40, 0]],
      [S, [1.54, 0.08, 2.60], [0, 0.52, 0]],
      [G, [1.36, 0.28, 1.84], [0, 1.06, -0.17]],
      [B, [1.40, 0.28, 0.08], [0, 1.06, 0.73]],
      [B, [1.40, 0.28, 0.10], [0, 1.06, -0.20]],
      [B, [1.40, 0.28, 0.08], [0, 1.06, -1.06]],
      [B, [1.44, 0.12, 1.92], [0, 1.25, -0.17]],
      [T, [0.06, 0.05, 1.60], [-0.56, 1.335, -0.17]],
      [T, [0.06, 0.05, 1.60], [0.56, 1.335, -0.17]],
      [T, [1.18, 0.04, 0.06], [0, 1.34, 0.45]],
      [T, [1.18, 0.04, 0.06], [0, 1.34, -0.80]],
      [T, [1.30, 0.10, 0.06], [0, 0.40, 1.30]],
    ],
    light: { head: [0.5, 0.76, 1.30], tail: [0.5, 0.78, -1.30] }, belt: 0.92, bodyW: 1.52, bodyL: 2.58,
  },
  // 가장 낮고 넓은 쐐기: 낮은 코 + 앞으로 숙인 긴 보닛 · 뒤로 물린 실내 · 뒤 스포일러(보조색)
  SPORTS: {
    parts: [
      [B, [1.56, 0.50, 1.62], [0, 0.41, -0.50]],
      [B, [1.56, 0.36, 1.10], [0, 0.34, 0.76]],
      [B, [1.50, 0.08, 1.12], [0, 0.585, 0.74], 0.125],
      [S, [1.58, 0.08, 2.64], [0, 0.22, 0]],
      [G, [1.28, 0.26, 0.98], [0, 0.79, -0.30]],
      [B, [1.32, 0.26, 0.08], [0, 0.79, 0.17]],
      [B, [1.32, 0.26, 0.08], [0, 0.79, -0.77]],
      [B, [1.32, 0.08, 0.84], [0, 0.96, -0.32]],
      [B, [0.06, 0.18, 0.08], [-0.52, 0.75, -1.18]],
      [B, [0.06, 0.18, 0.08], [0.52, 0.75, -1.18]],
      [S, [1.48, 0.05, 0.26], [0, 0.86, -1.18]],
    ],
    light: { head: [0.52, 0.42, 1.32], tail: [0.5, 0.54, -1.32] }, belt: 0.66, bodyW: 1.56, bodyL: 2.62,
  },
};

// 옆면 꾸미기 템플릿(vehicle/chassisSides.js)이 같은 조각 목록에서 차체 · 창 · 보조색 영역을 만든다
export const CHASSIS_PARTS = PARTS;

// 등 모양 (스펙 §3.4 최소 크기: 전조등 0.24×0.12 · 후미등 0.22×0.10)
const LIGHT_GEO = {
  square: { head: () => rbox(0.30, 0.16, 0.06), tail: () => rbox(0.28, 0.12, 0.06) },
  round: { head: () => roundLens(0.13), tail: () => roundLens(0.11) },
  bar: { head: () => rbox(0.42, 0.12, 0.06), tail: () => rbox(0.40, 0.10, 0.06) },
};
const lensCache = new Map();
function roundLens(r) {
  let g = lensCache.get(r);
  if (!g) { g = new THREE.CylinderGeometry(r, r, 0.06, 16); g.rotateX(Math.PI / 2); g.userData.shared = true; lensCache.set(r, g); }
  return g;
}
let LAMP = null; // 등 재질은 모든 차가 같이 쓴다 (빛을 받지 않아 밤에도 밝음 · 스펙 §5.1)
const lamps = () => (LAMP ??= { head: basic({ color: '#fff6c8' }), tail: basic({ color: '#ff6b6b' }) });

export const DEFAULT_SECONDARY = '#ffffff'; // makeBody 흰 줄과 같음

/**
 * 차종 차체 한 벌 (바퀴 제외 · 바퀴는 chassisTemplate 의 템플릿 바퀴).
 * OPEN 은 기본 카트(등급과 무관).
 */
export function makeChassisBody(bodyClass, color, { secondary = DEFAULT_SECONDARY, grade = 'COMMON', realModel = null } = {}) {
  const cls = chassisClass(bodyClass);
  color = bodyColorOf(realModel, color); secondary = secondaryColorOf(realModel, secondary);
  const def = PARTS[cls], style = GRADE_STYLE[chassisGrade(grade)];
  const mats = { body: toonMat(color), sec: toonMat(secondary), glass: toonMat('#cfeaf6'), trim: toonMat(trimColorOf(realModel, '#34343c')), grade: toonMat(GRADES[chassisGrade(grade)].color) };
  // 실제 차 모델이 있는 차종: 그 모델의 차체 조각에 같은 재질 · 같은 meshTag (등 · 장식 띠는 모델 것 그대로)
  const real = realChassisBody(cls, { ...mats, head: lamps().head, tail: lamps().tail }, realModel);
  if (real) { real.userData.chassis = { bodyClass: cls, grade: chassisGrade(grade), real: true, realModel: realModelKey(cls, realModel) }; return real; }
  if (cls === 'OPEN') return makeKartBody(mats, lamps());
  const TAG = { body: 'body', sec: 'secondary', glass: 'protected-glass', trim: 'protected-wheel', grade: 'protected-wheel' };
  const g = new THREE.Group();
  const add = (geo, mat, tag, x, y, z) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.userData.meshTag = tag; g.add(m); return m;
  };
  for (const [kind, [w, h, d], [x, y, z], rx] of def.parts) {
    const m = add(rbox(w, h, d), mats[kind], TAG[kind], x, y, z);
    if (rx) m.rotation.x = rx;
    if (kind === 'body') m.userData.seoulislandPaintSlot = 'primary';
  }
  // ELITE: 벨트라인 바로 아래 등급 색 장식 띠 (양옆)
  if (style.trim) for (const s of [-1, 1]) add(rbox(0.02, 0.04, def.bodyL - 0.3), mats.grade, TAG.grade, s * (def.bodyW / 2 + 0.005), def.belt - 0.05, 0);
  const L = LIGHT_GEO[style.light], lamp = lamps();
  for (const s of [-1, 1]) {
    const [hx, hy, hz] = def.light.head, [tx, ty, tz] = def.light.tail;
    add(L.head(), lamp.head, 'protected-light', s * hx, hy, hz);
    add(L.tail(), lamp.tail, 'protected-light', s * tx, ty, tz);
  }
  g.userData.chassis = { bodyClass: cls, grade: chassisGrade(grade) };
  return g;
}

// 기본 카트 차체 (바퀴 제외 · 바퀴는 템플릿 바퀴): 낮은 바닥 판 · 앞 노즈 · 옆 포드 · 뒤 날개 · 등받이
//  차체색 = 바닥 판 · 노즈 · 포드, 보조색 = 앞 범퍼 줄 · 뒤 날개 (kartVehicle makeKart 와 같은 배치)
function makeKartBody(mats, lamp) {
  const g = new THREE.Group();
  const add = (mat, tag, [w, h, d], [x, y, z]) => {
    const m = new THREE.Mesh(rbox(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; m.userData.meshTag = tag; g.add(m);
    if (tag === 'body') m.userData.seoulislandPaintSlot = 'primary';
    return m;
  };
  add(mats.body, 'body', [1.0, 0.16, 1.9], [0, 0.22, 0]);              // 바닥 판
  add(mats.body, 'body', [0.7, 0.22, 0.55], [0, 0.36, 0.68]);           // 앞 노즈
  for (const s of [-1, 1]) add(mats.body, 'body', [0.2, 0.2, 0.8], [s * 0.48, 0.36, -0.05]); // 옆 포드
  add(mats.sec, 'secondary', [0.9, 0.1, 0.16], [0, 0.32, 0.98]);        // 앞 범퍼 줄
  add(mats.sec, 'secondary', [1.3, 0.08, 0.32], [0, 0.62, -0.9]);       // 뒤 날개
  for (const s of [-1, 1]) add(mats.trim, 'protected-wheel', [0.06, 0.3, 0.06], [s * 0.42, 0.45, -0.9]);
  add(mats.trim, 'interior', [0.6, 0.3, 0.12], [0, 0.45, -0.45]);       // 등받이
  add(mats.trim, 'interior', [0.08, 0.08, 0.35], [0, 0.45, 0.3]).rotation.x = -0.6; // 핸들 기둥
  for (const s of [-1, 1]) {
    add(lamp.head, 'protected-light', [0.14, 0.08, 0.04], [s * 0.22, 0.4, 0.96]);
    add(lamp.tail, 'protected-light', [0.12, 0.06, 0.04], [s * 0.36, 0.24, -0.96]);
  }
  g.userData.chassis = { bodyClass: 'OPEN', grade: 'COMMON', kart: true };
  return g;
}

/** 템플릿 바퀴까지 단 한 벌 (미리보기 · 크기 측정) */
export function makeChassisModel(bodyClass, color, opts = {}) {
  const g = new THREE.Group(), tpl = chassisTemplate(bodyClass, DEFAULT_TEMPLATE, opts.grade, opts.realModel);
  g.add(makeChassisBody(bodyClass, color, opts));
  const r = tpl.attachment.wheelRadius;
  for (const [x, z] of tpl.attachment.wheels) { const w = makeWheel(r, tpl.attachment.hub); w.position.set(x, r, z); g.add(w); }
  return g;
}

/** Car 를 시스템 차종 차로: 템플릿(크기·바퀴·좌석) 먼저, 그다음 차체. physics 를 주면 그 값으로 바꾸고, 없으면 지금 성능 그대로 */
export function equipChassis(car, { bodyClass, grade, color, secondary, physics, realModel = null } = {}) {
  const base = physics ? { ...car.tpl, physics: { ...physics } } : car.tpl;
  car.setTemplate(chassisTemplate(bodyClass, base, grade, realModel));
  disposeVehicleAppearance(car.body); // 이전 GLB 인스턴스가 복제해 가진 칠 재질만 (공유 자원은 그대로)
  car.setBody(makeChassisBody(bodyClass, color, { secondary, grade, realModel }));
  for (const w of car.wheels) w.visible = true;
}
