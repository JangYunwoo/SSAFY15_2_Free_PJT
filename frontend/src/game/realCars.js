import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// ============================================================
//  실제 차 모델 차체 (시범: 스포츠카 = Kenney Car Kit sedan-sports, CC0)
//  - GLB 는 scripts/build-real-car.mjs 가 만든다: 메시 이름 = 칠할 자리(body · secondary · trim · glass · light-head · light-tail)
//    장면 extras.seoulislandVehicle.chassis 에 차체 크기 · 바퀴 자리 · 반지름 (템플릿 바퀴가 휠하우스에 맞게)
//  - 섬에 들어가기 전에 한 번 받아 둔다(preloadRealCars). 그 뒤로 makeChassisBody 가 동기로 복제해 쓴다
//    시간 안에 못 받으면 이번 접속은 끝까지 절차형 차체: 중간에 바뀌면 템플릿 바퀴 자리와 차체가 어긋남
//  - 지오메트리는 모든 차가 같이 쓴다(userData.shared). 재질은 makeChassisBody 가 주는 것 (절차형 차와 같은 재질 · 같은 꾸미기)
// ============================================================

export const REAL_CAR_MODELS = { SPORTS: 'models/vehicles/sports-coupe.glb' };

// 메시 이름 → 재질 자리 · meshTag (vehicleChassis makeChassisBody 와 같은 규칙)
const SLOTS = {
  body: { mat: 'body', tag: 'body', paint: true },
  secondary: { mat: 'sec', tag: 'secondary' },
  trim: { mat: 'trim', tag: 'protected-wheel' },
  glass: { mat: 'glass', tag: 'protected-glass' },
  'light-head': { mat: 'head', tag: 'protected-light' },
  'light-tail': { mat: 'tail', tag: 'protected-light' },
};

const ready = new Map(); // bodyClass → { parts: [{ slot, geometry }], chassis }
let preload = null;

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
  const jobs = Object.entries(REAL_CAR_MODELS).map(([cls, file]) => loader(`${base}${file}`)
    .then((scene) => { if (open) ready.set(cls, readRealCar(scene)); })
    .catch((e) => console.warn(`[realCars] ${cls} 모델을 못 불러와 절차형 차체로 탑니다:`, e?.message ?? e)));
  preload = Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, timeoutMs))])
    .then(() => { open = false; return [...ready.keys()]; });
  return preload;
}

/** 이 차종의 실제 차 치수 { look, wheelRadius, wheelX, wheelZ } · 없으면 null */
export const realChassis = (bodyClass) => ready.get(bodyClass)?.chassis ?? null;

/** 실제 차 차체 한 벌 (바퀴 제외). mats: { body, sec, trim, glass, head, tail } · 없으면 null */
export function realChassisBody(bodyClass, mats) {
  const model = ready.get(bodyClass);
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
export function registerRealCar(bodyClass, scene) { ready.set(bodyClass, readRealCar(scene)); }
