// ============================================================
//  집 꾸미기 · 가구점 놓아 보기의 비스듬한 시점 (앞 위 angle 각도): 방(바닥 네 귀 + 벽 위 끝)이 화면에 꽉 차는 카메라 거리
//  예전엔 위에서 볼 때 높이에 넉넉한 배수를 곱해 방 둘레에 빈 곳이 많았음
//  카메라: (0, d·sin a, aim + d·cos a) 에서 (0, 0, aim) 을 봄 · 방 가운데가 x 0
// ============================================================
import * as THREE from 'three';

const _cam = new THREE.PerspectiveCamera(40, 1, 0.1, 400), _pt = new THREE.Vector3();
export const EDIT_FIT = { x: 0.9, y: 0.86 }; // 화면 가로 · 세로 중 방이 차지할 몫 (왼쪽 위 HUD · 아래 놓기 막대 자리를 조금 남김)

// 방 둘레 점: 바닥 네 귀 · 뒷벽 위 · 옆벽 앞 끝 위 (앞 벽은 꾸미는 동안 숨김)
export function roomPoints(halfX, halfZ, wallH) {
  const pts = [];
  for (const sx of [-1, 1]) pts.push([sx * halfX, 0, -halfZ], [sx * halfX, 0, halfZ], [sx * (halfX + 0.5), wallH, -halfZ - 0.5], [sx * (halfX + 0.5), wallH, halfZ + 0.3]);
  return pts;
}

// 이 카메라에서 점들이 차지하는 화면 범위 (NDC -1..1)
export function screenSpan({ aspect, fov, angle, d, aim }, pts) {
  _cam.fov = fov; _cam.aspect = aspect; _cam.updateProjectionMatrix();
  _cam.position.set(0, d * Math.sin(angle), aim + d * Math.cos(angle)); _cam.lookAt(0, 0, aim); _cam.updateMatrixWorld();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y, z] of pts) {
    _pt.set(x, y, z).project(_cam);
    x0 = Math.min(x0, _pt.x); x1 = Math.max(x1, _pt.x); y0 = Math.min(y0, _pt.y); y1 = Math.max(y1, _pt.y);
  }
  return { x0, x1, y0, y1 };
}

// inset: 화면 왼쪽을 가린 판의 몫 (0..1) → 남은 가로에 맞춤 (가운데로 미는 건 부르는 쪽)
//  → { d: 카메라 거리, aim: 바라보는 곳 z (방이 화면 위아래 가운데에 오게) }
export function angledEditFit({ aspect, fov, angle, halfX, halfZ, wallH, inset = 0 }) {
  const pts = roomPoints(halfX, halfZ, wallH), limX = EDIT_FIT.x * (1 - inset), limY = EDIT_FIT.y;
  const halfTan = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  let d = 20, aim = -halfZ * 0.15;
  for (let round = 0; round < 4; round++) {
    let lo = 1, hi = 200;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2, r = screenSpan({ aspect, fov, angle, d: mid, aim }, pts);
      if (Math.max(-r.x0, r.x1) <= limX && (r.y1 - r.y0) / 2 <= limY) hi = mid; else lo = mid;
    }
    d = hi;
    const r = screenSpan({ aspect, fov, angle, d, aim }, pts);
    aim -= ((r.y0 + r.y1) / 2) * d * halfTan / Math.sin(angle); // 화면 위로 치우쳤으면 바라보는 곳을 뒤로
  }
  return { d, aim };
}
