import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DEFAULT_TEMPLATE, DEFAULT_LOOK } from './car.js';
import { soft, toonMat } from './toon.js';
import { findWorld, activeVehicle } from '../api/vehicleApi.js';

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
export function toonify(obj) {
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = false;
    // 생성 GLB 엔 법선이 없을 때가 있다. 로더는 그때 flatShading 으로 버티지만 toonMat 은 그걸 빼서
    // 법선 없이 빛 계산 → 차 전체가 새까맣게 나옴. 법선을 직접 만들어 줌
    if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    softenVertexColors(o.geometry);
    const conv = (m) => toonMat({
      color: m.color ?? '#ffffff', map: m.map ?? null, vertexColors: !!o.geometry.attributes.color,
      transparent: m.transparent, opacity: m.opacity, side: THREE.DoubleSide,
    });
    o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
  });
  return obj;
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

/**
 * 내 차를 서버에서 받아 car 에 끼운다.
 *
 * 돌려주는 값: { applied, world, detail, reason }
 *   applied=false 면 기본 차 그대로다. reason 으로 왜인지 알 수 있다.
 */
export async function equipMyVehicle(car) {
  let world = null;
  try {
    world = await findWorld();
    if (!world) return { applied: false, reason: 'no-world' };

    const detail = await activeVehicle(world.id);
    if (!detail) return { applied: false, world, reason: 'not-chosen' };

    // 성능부터 끼운다. 바퀴 위치·충돌 크기가 바뀌므로 모양보다 먼저여야 한다
    const tpl = toTemplate(detail);
    car.setTemplate(tpl);

    if (!detail.glbUrl) return { applied: false, world, detail, reason: 'no-glb' };
    car.setBody(fitBody(toonify(await loadGlb(detail.glbUrl))));
    // 그린 차에는 바퀴가 이미 그려져 있다. 기본 바퀴까지 달면 바퀴가 두 벌이 됨
    for (const w of car.wheels) w.visible = false;
    return { applied: true, world, detail };
  } catch (e) {
    // 로그인 안 함(401)·네트워크·GLB 깨짐 전부 여기로. 기본 차로 계속 탄다
    return { applied: false, world, reason: e?.code || e?.message || 'error' };
  }
}

// 테스트·디버그용: 지금 끼운 차의 크기를 재서 규약(바닥 y=0)이 지켜졌는지 확인
export function measure(obj) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  box.getSize(size);
  return { width: size.x, height: size.y, length: size.z, minY: box.min.y };
}
