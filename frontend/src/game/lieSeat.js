// 선베드에 눕기 (하늘을 보고 반듯이 누운 자세) — 내 캐릭터(engine) · 다른 주민(others) 같은 계산
//  자리(x, z) = 선베드 가운데 · yaw = 선베드 앞(발 쪽) 방향 · 몸은 발끝을 축으로 뒤로 눕힘 (YXZ 순서로 x 를 −90°)
//  → 머리는 선베드 등받이(뒤) 쪽 · 얼굴은 하늘 · 발은 앞 쪽 · 몸 가운데가 선베드 가운데에 오게 발끝을 앞으로 키의 반만큼
export const LIE_BACK = 0.1; // 등 두께 (눕힌 몸 바닥이 판 위에 닿게 띄우는 만큼 · 배율 1 기준)
export function lieTransform({ x, z, yaw, seatH, groundY = 0 }, height, scale = 1) {
  const half = (height * scale) / 2;
  return { x: x + Math.sin(yaw) * half, y: groundY + seatH + LIE_BACK * scale, z: z + Math.cos(yaw) * half, pitch: -Math.PI / 2 };
}
// root(THREE.Object3D) 에 눕힘을 적용하거나 (on) 되돌림
export function applyLie(root, t) {
  if (root.rotation.order !== 'YXZ') root.rotation.order = 'YXZ';
  if (!t) { if (root.rotation.x) root.rotation.x = 0; return; }
  root.position.set(t.x, t.y, t.z);
  root.rotation.x = t.pitch;
}
