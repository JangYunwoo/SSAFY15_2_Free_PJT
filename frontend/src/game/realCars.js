import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildCarShape } from './carShapes.js';
import { CAR_LINEUP, lineupCar } from './carLineup.js';

// ============================================================
//  실제 차 모델 차체 (상점 슈퍼카 하나 · 출처 public/models/vehicles/CREDITS.md)
//  - 열쇠(realModel): 성능 모델 appearance.realModel (서버 super-italia · racing-f1) · 없으면 차종 기본(CLASS_DEFAULT)
//  - GLB 는 scripts/build-real-car.mjs 가 만든다: 메시 이름 = 칠할 자리(body · secondary · trim · glass · light-head · light-tail)
//    장면 extras.seoulislandVehicle.chassis 에 차체 크기 · 바퀴 자리 · 반지름 (템플릿 바퀴가 휠하우스에 맞게)
//  - 섬에 들어가기 전에 한 번 받아 둔다(preloadRealCars). 그 뒤로 makeChassisBody 가 동기로 복제해 쓴다
//    시간 안에 못 받으면 이번 접속은 끝까지 절차형 차체: 중간에 바뀌면 템플릿 바퀴 자리와 차체가 어긋남
//  - 지오메트리는 모든 차가 같이 쓴다(userData.shared). 재질은 makeChassisBody 가 주는 것 (절차형 차와 같은 재질 · 같은 꾸미기)
// ============================================================

// 열쇠 → GLB · 차종 (옆면 꾸미기 템플릿 · 서버 chassis-sides.v2.json 이 이 차종으로 묶는다)
export const REAL_CAR_MODELS = {
  italia: { file: 'models/vehicles/italia.glb', bodyClass: 'SPORTS' },
  // 레이싱 리그 다이아 승급 보상 F1 (서버 racing-f1 · 상점에 없음). 레이싱 F1 GLB 를 섬 차 크기로 (build-real-car f1)
  f1: { file: 'models/vehicles/f1.glb', bodyClass: 'SPORTS' },
};
// 매장 라인업 차(carLineup.js): GLB 없이 모양 값으로 그 자리에서 만든다 (처음 쓸 때 한 번 · 받을 파일 없음)
export const LINEUP_MODELS = Object.freeze(Object.fromEntries(CAR_LINEUP.map((c) => [c.key, { bodyClass: c.bodyClass }])));
// 옆면 꾸미기 영역 · 판정을 만드는 모든 실제 차 모델 (GLB + 라인업)
export const ALL_REAL_MODELS = Object.freeze({ ...REAL_CAR_MODELS, ...LINEUP_MODELS });
// F1 은 꾸미기 색과 상관없이 언제나 흰 · 검 · 빨 (차체 빨강 · 보조색 흰색 · 트림 검정 · 차고 · 섬 · 다른 주민 화면 모두)
export const F1_LIVERY = Object.freeze({ body: '#d8141c', secondary: '#ffffff', trim: '#111111' });
export const F1_RED = F1_LIVERY.body;
const isF1 = (realModel) => realModel === 'f1';
export const bodyColorOf = (realModel, color) => (isF1(realModel) ? F1_LIVERY.body : color);
export const secondaryColorOf = (realModel, color) => (isF1(realModel) ? F1_LIVERY.secondary : color);
export const trimColorOf = (realModel, color) => (isF1(realModel) ? F1_LIVERY.trim : color);
/** 꾸미기 문서의 차체색 · 보조색을 F1 이면 고정 색으로 */
export const lockLiveryDoc = (realModel, doc) => (isF1(realModel)
  ? { ...doc, bodyColor: F1_LIVERY.body, secondaryColor: F1_LIVERY.secondary } : doc);

// 차종 기본 차체 (성능 모델에 realModel 이 없을 때). 차는 기본 카트(OPEN · 절차형 카트) + 슈퍼카 하나뿐:
//  은퇴한 차종(KEI · SEDAN · SUV · SPORTS)의 남은 차 · 모르는 열쇠도 슈퍼카 차체로 보인다
export const CLASS_DEFAULT = { KEI: 'italia', SEDAN: 'italia', SUV: 'italia', SPORTS: 'italia' };

// 메시 이름 → 재질 자리 · meshTag (vehicleChassis makeChassisBody 와 같은 규칙)
const SLOTS = {
  body: { mat: 'body', tag: 'body', paint: true },
  secondary: { mat: 'sec', tag: 'secondary' },
  trim: { mat: 'trim', tag: 'protected-wheel' },
  glass: { mat: 'glass', tag: 'protected-glass' },
  'light-head': { mat: 'head', tag: 'protected-light' },
  'light-tail': { mat: 'tail', tag: 'protected-light' },
};

const ready = new Map(); // realModel → { parts: [{ slot, geometry }], chassis }
let preload = null;

// 받아 둔 모델 · 없으면 라인업 차를 지금 만든다 (모르는 열쇠는 null)
function have(key) {
  if (!key) return null;
  let model = ready.get(key);
  if (!model) {
    const car = lineupCar(key);
    if (car) { model = buildCarShape({ key, ...car.spec }); ready.set(key, model); }
  }
  return model ?? null;
}

// GLB 장면 → 차체 조각 목록 · 차종 치수. 모르는 메시가 있거나 치수가 없으면 이 모델은 쓰지 않음
export function readRealCar(scene) {
  let chassis = null;
  const parts = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    chassis ??= o.userData?.seoulislandVehicle?.chassis ?? null;
    if (!o.isMesh) return;
    if (!SLOTS[o.name]) throw new Error(`모르는 차체 조각: ${o.name}`);
    const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld);
    geometry.userData.shared = true;
    parts.push({ slot: o.name, geometry });
  });
  const c = chassis;
  if (!c?.look || !(c.wheelRadius > 0) || !(c.wheelX > 0) || c.wheelZ?.length !== 2) throw new Error('차체 치수(extras.chassis)가 없어요');
  if (!parts.some((p) => p.slot === 'body')) throw new Error('차체색 조각(body)이 없어요');
  return { parts, chassis: { look: { ...c.look }, wheelRadius: c.wheelRadius, wheelX: c.wheelX, wheelZ: [...c.wheelZ] } };
}

/**
 * 실제 차 모델을 받아 둔다 (한 번만). timeoutMs 안에 못 받은 모델은 이번 접속에서 버린다.
 * load 는 테스트에서 바꿔 끼우는 자리 (url → THREE.Object3D)
 */
export function preloadRealCars({ timeoutMs = 4000, load } = {}) {
  if (preload) return preload;
  const base = import.meta.env?.BASE_URL ?? '/';
  const loader = load ?? ((url) => new GLTFLoader().loadAsync(url).then((g) => g.scene));
  let open = true;
  const jobs = Object.entries(REAL_CAR_MODELS).map(([key, { file }]) => loader(`${base}${file}`)
    .then((scene) => { if (open) ready.set(key, readRealCar(scene)); })
    .catch((e) => console.warn(`[realCars] ${key} 모델을 못 불러와 절차형 차체로 탑니다:`, e?.message ?? e)));
  preload = Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, timeoutMs))])
    .then(() => { open = false; return [...ready.keys()]; });
  return preload;
}

// 이 차에 쓸 실제 차 모델: 성능 모델이 정한 것이 받아져 있으면 그것, 아니면 차종 기본, 그것도 없으면 null
const pick = (bodyClass, realModel) => have(realModel) || ready.get(CLASS_DEFAULT[bodyClass]) || null;

/** 받아 둔 모델 열쇠인지 (서버가 모르는 열쇠를 보내도 차종 기본으로) */
export const realModelKey = (bodyClass, realModel) => (have(realModel) ? realModel : ready.has(CLASS_DEFAULT[bodyClass]) ? CLASS_DEFAULT[bodyClass] : null);

/** 받아 둔 모델 한 대 { parts: [{ slot, geometry }], chassis } · 없으면 null (옆면 꾸미기 영역을 이 차체에서 뽑음) */
export const realCarModel = (key) => have(key);

/** 이 차의 실제 차 치수 { look, wheelRadius, wheelX, wheelZ } · 없으면 null */
export const realChassis = (bodyClass, realModel = null) => pick(bodyClass, realModel)?.chassis ?? null;

/** 실제 차 차체 한 벌 (바퀴 제외). mats: { body, sec, trim, glass, head, tail } · 없으면 null */
export function realChassisBody(bodyClass, mats, realModel = null) {
  const model = pick(bodyClass, realModel);
  if (!model) return null;
  const g = new THREE.Group();
  for (const { slot, geometry } of model.parts) {
    const s = SLOTS[slot], m = new THREE.Mesh(geometry, mats[s.mat]);
    m.castShadow = true; m.userData.meshTag = s.tag;
    if (s.paint) m.userData.seoulislandPaintSlot = 'primary';
    g.add(m);
  }
  return g;
}

// 테스트용: 받아 둔 모델을 비움
export function resetRealCars() { ready.clear(); preload = null; }
// 테스트용: 장면을 바로 등록 (preload 없이)
export function registerRealCar(key, scene) { ready.set(key, readRealCar(scene)); }
