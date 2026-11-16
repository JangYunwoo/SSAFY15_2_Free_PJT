import { readSeat } from './seatEdit.js';
import { editRole } from './visualModel.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DEFAULT_TEMPLATE, DEFAULT_LOOK, makeBody, makeWheel } from './car.js';
import { soft, toonMat, solidObject, stylize } from './toon.js';
import * as vehicleApi from '../api/vehicleApi.js';
import { applyVehicleAppearance, disposeVehicleAppearance, instantiateVehicleModel, vehiclePaintKind, wheelsOf } from './vehicleAppearance.js';
import { applyWheelChoice, releaseWheelChoice, wheelInfo } from './wheelChoice.js';
import { chassisOf, chassisTemplate, equipChassis, hubStyle, makeChassisBody } from './vehicleChassis.js';
import { loadProceduralBody } from '../vehicle/proceduralVehicle.js';
import { withRewardF1Livery } from './racingF1.js';

// ============================================================
//  서버에 저장된 내 차를 섬으로 가져오기 (MVP 3)
//  - 사진으로 만든 GLB 를 car.setBody 에, vehicle_templates 성능을 car.setTemplate 에 끼움
//  - 실패하면 조용히 기본 차로 탐: 차를 못 불러온다고 게임이 멈추면 안 됨
//  - GLB 규약(앞 +z · 바닥 y=0 · m 단위)은 서버가 저장 전에 검사해서 통과한 것만 들어옴
// ============================================================

const loader = new GLTFLoader();

// 서버 템플릿(JSON) → Car 가 읽는 모양. 빠진 값은 기본 차 값을 씀
export function toTemplate(detail) {
  const t = detail?.vehicleTemplate;
  if (!t) return DEFAULT_TEMPLATE;
  const D = DEFAULT_TEMPLATE;
  const a = t.attachment ?? {};
  const size = a.collisionSize ?? {};
  return {
    code: t.code ?? D.code,
    version: t.version ?? D.version,
    physics: { ...D.physics, ...(t.physics ?? {}) },
    size: {
      width: num(size.widthM, D.size.width),
      length: num(size.lengthM, D.size.length),
    },
    attachment: {
      seat: Array.isArray(a.seat) && a.seat.length === 3 ? a.seat : D.attachment.seat,
      wheels: Array.isArray(a.wheels) && a.wheels.length ? a.wheels : D.attachment.wheels,
      wheelRadius: num(a.wheelRadius, D.attachment.wheelRadius),
    },
  };
}

const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

// GLB 한 개 불러오기 → three 오브젝트
export function loadGlb(url) {
  return new Promise((resolve, reject) => {
    loader.load(url, (gltf) => resolve(gltf.scene), undefined, reject);
  });
}

// 그린 차의 정점 색에도 기본 차와 같은 파스텔 보정(soft)을 입힌다.
// toonMat 은 vertexColors 일 때 재질 색만 흰색으로 두고 soft 를 건너뛰어서, 그린 색이 원색 그대로 나왔다.
// COLOR_0 은 선형 색이다. Worker 가 색을 몇 가지로 줄여 보내므로 같은 색은 한 번만 계산한다
const _vc = new THREE.Color();
export function softenVertexColors(geometry) {
  const attr = geometry.attributes.color;
  if (!attr || geometry.userData.softened) return geometry;
  const done = new Map();
  for (let i = 0; i < attr.count; i++) {
    _vc.setRGB(attr.getX(i), attr.getY(i), attr.getZ(i), THREE.LinearSRGBColorSpace);
    const key = _vc.getHex(THREE.LinearSRGBColorSpace);
    if (!done.has(key)) done.set(key, soft(_vc, new THREE.Color()));
    const c = done.get(key);
    attr.setXYZ(i, c.r, c.g, c.b);
  }
  attr.needsUpdate = true;
  geometry.userData.softened = true;
  return geometry;
}

// 섬 그림체로 바꾸기: GLB 기본 재질(MeshStandard)은 휘는 지평선 셰이더를 안 타서
// 멀리 줌아웃하면 땅·바퀴는 내려가는데 차체만 떠 보인다. 금속 재질이면 빛 반대쪽이 새까맣게 나옴
const PRESET_SLOTS = ['body', 'secondary', 'trim', 'light-head', 'light-tail'];
export function toonify(obj) {
  const source = obj.userData?.seoulislandVehicle;
  const nativePhoto = source?.contract === 'seoulisland-vehicle-v3' && source.generationMode === 'REALISTIC_PHOTO'
    && ['hunyuan-paint-albedo-v1', 'vertex-color-projection-v2'].includes(source.materialMode);
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = false;
    // 생성 GLB 엔 법선이 없을 때가 있다. 로더는 그때 flatShading 으로 버티지만 toonMat 은 그걸 빼서
    // 법선 없이 빛 계산 → 차 전체가 새까맣게 나옴. 법선을 직접 만들어 줌
    if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    if (nativePhoto) {
      const preserve = (material) => {
        if (material.userData.nativePhotoMaterial === true) return material;
        const copy = stylize(material.clone());
        // Keep PBR/UV/source linear colours and the world's horizon transform.
        // Skip synthetic warm/day/dusk colour grading for photo assets.
        copy.defines = { ...copy.defines, NO_GRADE: '' };
        copy.userData.nativePhotoMaterial = true;
        return copy;
      };
      o.material = Array.isArray(o.material) ? o.material.map(preserve) : preserve(o.material);
      return;
    }
    softenVertexColors(o.geometry);
    const conv = (m) => { const result = toonMat({
      color: m.color ?? '#ffffff', map: m.map ?? null, vertexColors: !!o.geometry.attributes.color,
      transparent: m.transparent, opacity: m.opacity, side: THREE.DoubleSide,
    });
      // 미리 만든 차 (1116): 재질 이름이 곧 부위 → 툰 재질에 부위 이름을 남겨 부위별로 칠한다
      if (source?.body === 'preset' && PRESET_SLOTS.includes(m.name)) {
        const copy = result.clone(); copy.userData = { ...m.userData, seoulislandSlot: m.name, seoulislandOwnedSourceMaterial: true }; return copy;
      }
      if (!editRole(m,'body')) return result;
      const copy=result.clone(); copy.userData={...m.userData,seoulislandOwnedSourceMaterial:true}; return copy;
    };
    o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
  });
  return obj;
}

// 내 차 GLB 를 자산 id 로 한 번만 받는다 (다른 주민 차의 remoteCars.ModelCache 와 같은 생각).
// signed URL 은 받을 때마다 서명이 달라져 브라우저 HTTP 캐시가 못 알아본다. 섬에 다시 들어오거나
// 차를 바꿨다 돌아올 때마다 같은 GLB 를 또 받고 다시 툰 재질로 바꾸지 않게, 바뀌지 않는 자산 id 를 열쇠로 쓴다.
// 구매한 GLB 는 내용이 바뀌지 않는다(같은 자산 = 같은 파일). 같은 순간 두 번 불러도 다운로드는 한 번(진행 중 Promise 공유).
// 캐시 모델은 손대지 않는 원본이다. 섬에 끼울 때는 instantiateVehicleModel 로 칠할 재질만 복제한 인스턴스를 쓴다 (색 바꾸기는 그 인스턴스만).
const GLB_CACHE_MAX = 4;
const glbCache = new Map(); // vehicleAssetId -> Promise<Object3D>
export function loadVehicleGlb(assetId, url, load = loadGlb) {
  const build = () => load(url).then((scene) => fitBody(toonify(scene)));
  if (!assetId) return build();
  let hit = glbCache.get(assetId);
  if (hit) { glbCache.delete(assetId); glbCache.set(assetId, hit); return hit; } // 최근에 쓴 것을 뒤로
  hit = build();
  hit.catch(() => glbCache.delete(assetId)); // 실패는 기억하지 않는다 (다음에 다시 받기)
  glbCache.set(assetId, hit);
  while (glbCache.size > GLB_CACHE_MAX) glbCache.delete(glbCache.keys().next().value);
  return hit;
}

// 차 크기를 기본 차(첫 번째 모델)에 맞춤. 생성 GLB 는 실제 차처럼 4m 넘게 오는데 기본 차는 2.7m 라
// 그대로 두면 캐릭터보다 훨씬 크다. 비율은 그대로 두고 한 배율로, 기본 차의 전장·전폭·전고 안에 꼭 맞게 줄임
export function fitBody(obj, look = DEFAULT_LOOK) {
  const box = new THREE.Box3().setFromObject(obj), size = new THREE.Vector3(), center = new THREE.Vector3();
  box.getSize(size); box.getCenter(center);
  const k = Math.min(look.length / (size.z || 1), look.width / (size.x || 1), look.height / (size.y || 1));
  // GLB 자체의 위치는 건드리지 않고 한 겹 감싸서 원점 기준으로 줄인 뒤 바닥·가운데로 옮김
  const inner = new THREE.Group(); inner.add(obj);
  inner.scale.setScalar(k);
  inner.position.set(-center.x * k, -box.min.y * k, -center.z * k);
  const g = new THREE.Group(); g.add(inner);
  return g;
}

// ---------- 바퀴 정책: GLB 바퀴와 템플릿 바퀴 중 한 벌만 보인다 ----------
//  Worker 는 GLB 기본 장면 extras 에 { seoulislandVehicle: { wheels } } 를 적는다 (GLTFLoader → scene.userData)
//    'embedded' → GLB 안에 바퀴 한 벌이 있음: 템플릿 바퀴를 숨김
//    'template' → GLB 는 차체만: 템플릿 바퀴를 보임
//  표시가 없는 예전 GLB(이 계약 전에 저장된 차)는 바퀴를 그려서 만든 차라 'embedded' 로 본다 (예전 동작 그대로)
//  미리보기·섬·다른 주민 차·거래소 차가 모두 이 함수 하나로 정한다
export function wheelPolicy(obj) {
  let declared = null;
  obj?.traverse?.((o) => { if (!declared) declared = o.userData?.seoulislandVehicle?.wheels ?? null; });
  return declared === 'template' ? 'template' : 'embedded';
}

// 템플릿 바퀴 보이기/숨기기 (policy 대로)
export function showTemplateWheels(wheels, policy) {
  for (const w of wheels) w.visible = policy === 'template';
}

// 미리보기용 템플릿 바퀴 한 벌 (섬에서 car.setTemplate 이 다는 것과 같은 자리·크기)
export function templateWheels(tpl = DEFAULT_TEMPLATE) {
  const g = new THREE.Group(), r = tpl.attachment.wheelRadius;
  for (const [x, z] of tpl.attachment.wheels) { const w = makeWheel(r); w.position.set(x, r, z); w.visible = !tpl.attachment.hideWheels; g.add(w); }
  return g;
}

/**
 * 내 차를 서버에서 받아 car 에 끼운다.
 *
 * 돌려주는 값: { applied, world, detail, reason }
 *   applied=false 면 기본 차 그대로다. reason 으로 왜인지 알 수 있다.
 * api · load · procedural 은 테스트에서 바꿔 끼우는 자리 (기본은 서버 API · GLTFLoader · 꾸미기 합성기)
 *
 * 절차형 기준 차(appearanceKind PROCEDURAL)는 GLB 가 없다: activeCustomization JSON 을 합성해 makeBody 모양에 입힌다.
 * 꾸미기 코드는 처음부터 같이 싣는다: 카트(kartVehicle)가 이미 정적으로 불러 따로 떼어지지 않고,
 * 동적 import 로 두면 재배포 뒤 예전 화면이 지워진 청크를 찾다 꾸민 차를 못 입힌다
 */
const loadProcedural = (detail) => loadProceduralBody(detail);
export const DEFAULT_BODY_COLOR = '#ff8fa3'; // Car 기본 색과 같음

export async function equipMyVehicle(car, { api = vehicleApi, load = loadGlb, procedural = loadProcedural } = {}) {
  let world = null;
  try {
    world = await api.findWorld();
    if (!world) return { applied: false, reason: 'no-world' };

    const detail = await api.activeVehicle(world.id);
    if (!detail) return { applied: false, world, reason: 'not-chosen' };

    // 성능부터 끼운다. 바퀴 위치·충돌 크기가 바뀌므로 모양보다 먼저여야 한다
    // 차종(성능 모델의 bodyClass · grade): 서버가 이 차에 인정한 모델만 온다 (없으면 OPEN 일반)
    const chassis = chassisOf(detail.vehicleTemplate?.model);
    const tpl = toTemplate(detail);

    if (detail.appearanceKind === 'PROCEDURAL') {
      // 시스템 기준 차: 차종 차체 + 차종 템플릿(크기·바퀴·좌석) + 서버 성능. 바퀴는 템플릿 바퀴 (차체만 그림)
      car.setTemplate(chassisTemplate(chassis.bodyClass, tpl, chassis.grade, chassis.realModel));
      try {
        // 레이싱 리그 F1(6b): 황금 리버리가 있으면 차체색만 금색 (racingF1.js)
        car.setBody(await withRewardF1Livery(await procedural(detail), chassis));
        showTemplateWheels(car.wheels, 'template');
        return { applied: true, world, detail, procedural: true, chassis };
      } catch (e) {
        // 꾸미기를 못 그려도 이 차는 같은 차종 기본 겉모습으로 탄다 (예전 GLB 몸체가 남지 않게 차체를 바꿈)
        car.setBody(makeChassisBody(chassis.bodyClass, DEFAULT_BODY_COLOR, { grade: chassis.grade, realModel: chassis.realModel }));
        showTemplateWheels(car.wheels, 'template');
        return { applied: false, world, detail, chassis, reason: e?.code || e?.message || 'procedural-error' };
      }
    }

    // GLB 차(AI 생성)는 고유 겉모습 그대로 · 바퀴 자리는 GLB 템플릿, 휠 색만 등급
    if (detail.vehicleTemplate?.model) tpl.attachment = { ...tpl.attachment, hub: hubStyle(chassis.grade) };
    car.setTemplate(tpl);
    // GLB 를 못 받으면(주소 없음 · 네트워크 · 깨진 파일) 같은 차종의 절차형 차로 탄다. 성능은 그대로
    const fallback = (reason) => {
      equipChassis(car, { bodyClass: chassis.bodyClass, grade: chassis.grade, realModel: chassis.realModel, color: DEFAULT_BODY_COLOR });
      return { applied: false, world, detail, chassis, fallback: true, reason };
    };
    if (!detail.glbUrl) return fallback('no-glb');
    let base;
    try { base = await loadVehicleGlb(detail.vehicleAssetId, detail.glbUrl, load); }
    catch (e) { return fallback(e?.code || e?.message || 'glb-error'); }
    const body = instantiateVehicleModel(base);
    applyVehicleAppearance(body, detail.appearance);
    releaseWheelChoice(car.body); // 이전 몸통의 기본 바퀴 · 잘라 낸 재질 복제
    disposeVehicleAppearance(car.body); // 이전 인스턴스가 가진 재질만 (캐시 원본 · 기본 차 재질은 그대로)
    car.setBody(body);
    body.userData.driverSeat = readSeat(detail.appearance?.seat);
    // 바퀴 방식(4단계): GLB 바퀴 · 기본 바퀴로 바꿔 끼움 · 차체만이면 템플릿 바퀴 — 어느 쪽이든 한 벌만 (두 벌 · 없음 방지)
    const wheels = applyWheelChoice(body, wheelsOf(detail.appearance));
    showTemplateWheels(car.wheels, wheels.templateWheels);
    solidObject(car.root);
    return { applied: true, world, detail, paint: vehiclePaintKind(body) };
  } catch (e) {
    // 로그인 안 함(401)·네트워크 전부 여기로. 지금 차 그대로 계속 탄다
    return { applied: false, world, reason: e?.code || e?.message || 'error' };
  }
}

// 저장한 외형을 지금 타는 차에 바로 입힘 (GLB 를 다시 받지 않음). 칠할 수 없는 차면 false
export function setMyVehicleAppearance(car, appearance, { isBorrowed = false, isRental = false, isDrawn = false } = {}) {
  if (isBorrowed || isRental || isDrawn) return false;
  if (car?.body) car.body.userData.driverSeat = readSeat(appearance?.seat);
  // 바퀴 방식도 같이 (외형 저장에 바퀴 선택이 실림). 바퀴 계약이 있는 GLB 차만 — 절차형 차 · 예전 GLB 의 바퀴는 그대로
  if (car?.body && !wheelInfo(car.body).legacy) showTemplateWheels(car.wheels, applyWheelChoice(car.body, wheelsOf(appearance)).templateWheels);
  solidObject(car?.root);
  return applyVehicleAppearance(car?.body, appearance);
}

// ---------- 그려서 내가 가진 차 (거래소 작품) ----------
//  작업실 3D 변환이 붙기 전까지의 자리 모델: 옆에서 본 그림을 테두리대로 오린 판을 차 폭만큼 겹겹이 세움
//  그림에서 칠한 곳만 잘라 쓰고(빈 곳은 버림) 비율 그대로 기본 차 길이·높이 안에 맞춤 · 그림 왼쪽이 차 앞(+z, AI 생성과 같음)
const LAYERS = 40;

// 칠한 곳(알파 > 0)을 감싸는 상자 [x0, y0, x1, y1] (픽셀) · 아무것도 없으면 null
export function paintedBox({ data, width, height }) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] < 8) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
}

export async function drawnCarBody(url, look = DEFAULT_LOOK) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const box = paintedBox(g.getImageData(0, 0, c.width, c.height));
  if (!box) throw new Error('빈 그림');
  const [x0, y0, x1, y1] = box, bw = x1 - x0, bh = y1 - y0;
  const len = Math.min(look.length, look.height * 1.6 * (bw / bh)), hgt = len * (bh / bw);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.offset.set(x0 / c.width, 1 - y1 / c.height); tex.repeat.set(bw / c.width, bh / c.height);
  const geo = new THREE.PlaneGeometry(len, hgt);
  geo.rotateY(Math.PI / 2); geo.translate(0, hgt / 2, 0); // 그림 왼쪽(-x) → 앞(+z)
  const mat = toonMat({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide });
  const out = new THREE.Group();
  for (let i = 0; i < LAYERS; i++) {
    const m = new THREE.Mesh(geo, mat);
    m.position.x = (i / (LAYERS - 1) - 0.5) * look.width * 0.8;
    m.castShadow = true;
    out.add(m);
  }
  return out;
}

// 그린 차를 car 에 끼움. 기본 성능 그대로, 그림에 바퀴가 있으니 기본 바퀴는 숨김
export async function equipDrawnCar(car, url, mayApply = () => true) {
  const body = await drawnCarBody(url);
  if (!mayApply()) throw new Error("로그인 상태가 바뀌었어요.");
  car.setBody(body);
  for (const w of car.wheels) w.visible = false;
}

// 테스트·디버그용: 지금 끼운 차의 크기를 재서 규약(바닥 y=0)이 지켜졌는지 확인
export function measure(obj) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  box.getSize(size);
  return { width: size.x, height: size.y, length: size.z, minY: box.min.y };
}
