// 도감 그림 카메라 — 3D 모델(caughtFishMesh.js)을 도감 그림(frontend/public/fish/…webp)으로 찍을 때 쓴다.
//  옆모습: 몸 옆(+Z)에서 똑바로 (직교 카메라 · 머리 = 오른쪽, 2D 옆모습 그림과 같은 방향)
//  앞모습: 머리 쪽에서 비스듬히 위 · 옆으로 돌아 본 원근 시점 — 납작한 정면 그림이 아니라 몸 옆 모양 · 두께가 함께 보이는 입체
//   물고기 · 새우 · 게: 머리(+X) 쪽에서. 오징어 · 문어: 눈과 팔이 있는 쪽(-X)에서.
import * as THREE from 'three';

export const FISH_ART_SIZE = {
  side: { width: 640, height: 0, pad: 6 },    // 높이는 그림 비율대로 (기존 손그림 640px 너비와 같게)
  front: { width: 480, height: 480, pad: 18 },
};
const ARMS_FIRST = new Set(['squid', 'octopus']);

/** 앞모습 카메라 방향 (모델 중심에서 카메라 쪽, 단위 벡터) */
export function frontDirection(shape) {
  if (shape === 'crab') return new THREE.Vector3(0.8, 0.62, 0.3).normalize(); // 게: 앞 위에서 (넓은 등딱지 · 집게가 보이게)
  if (ARMS_FIRST.has(shape)) return new THREE.Vector3(-0.62, 0.34, 0.71).normalize();
  if (shape === 'shrimp') return new THREE.Vector3(0.72, 0.3, 0.62).normalize();
  // 몸 옆을 넓게 보여 주고 머리가 과장되는 원근감을 줄인다.
  return new THREE.Vector3(0.48, 0.18, 0.86).normalize();
}

// 게는 옆에서 보면 다리만 보여 등딱지가 보이게 비스듬히 위에서 (도감 옆모습 칸)
export function sideDirection(shape) {
  return shape === 'crab' ? new THREE.Vector3(0.18, 0.78, 0.6).normalize() : new THREE.Vector3(0, 0, 1);
}

/** box(모델 경계) 를 꽉 채우는 카메라 { camera, width, height } */
export function fishArtCamera(shape, view, box) {
  const center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  if (view === 'side') {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
    camera.position.copy(center).addScaledVector(sideDirection(shape), Math.max(size.length(), 1) * 4);
    if (shape === 'crab') camera.up.set(0, 0, -1); // 위에서 볼 때도 앞(+X) = 오른쪽
    camera.lookAt(center);
    camera.updateMatrixWorld();
    // 경계 상자 여덟 꼭짓점을 카메라 화면으로 옮겨 꽉 채운다
    let hw = 0, hh = 0;
    const inv = camera.matrixWorldInverse, c0 = center.clone().applyMatrix4(inv);
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const p = new THREE.Vector3(x, y, z).applyMatrix4(inv);
      hw = Math.max(hw, Math.abs(p.x - c0.x)); hh = Math.max(hh, Math.abs(p.y - c0.y));
    }
    hw *= 1.06; hh = Math.max(hh * 1.06, hw * 0.12);
    Object.assign(camera, { left: -hw, right: hw, top: hh, bottom: -hh });
    camera.updateProjectionMatrix();
    return { camera, width: 1280, height: Math.max(160, Math.round(1280 * hh / hw)) };
  }
  const radius = size.length() / 2;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  const dist = radius / Math.sin(THREE.MathUtils.degToRad(15)) * 1.02;
  camera.position.copy(center).addScaledVector(frontDirection(shape), dist);
  camera.lookAt(center);
  camera.updateProjectionMatrix();
  return { camera, width: 960, height: 960 };
}
