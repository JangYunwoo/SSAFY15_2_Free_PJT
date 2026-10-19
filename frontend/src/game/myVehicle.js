import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DEFAULT_TEMPLATE } from './car.js';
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

// 그림자가 지도록. GLTF 는 기본적으로 그림자를 안 던짐
function castShadows(obj) {
  obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  return obj;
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
    car.setTemplate(toTemplate(detail));

    if (!detail.glbUrl) return { applied: false, world, detail, reason: 'no-glb' };
    car.setBody(castShadows(await loadGlb(detail.glbUrl)));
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
