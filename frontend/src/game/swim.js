// ============================================================
//  수영장 · 온탕 헤엄치기 — 내 캐릭터(engine) · 다른 주민(others) 이 같은 계산을 씀
//  - 물에 들어가면 (물가에서 E · 수영복) 물속 자리에 몸을 담금 → WASD 로 물 안을 헤엄쳐 다님 (물 밖으로는 못 나감 · E 로 나옴)
//  - 물 영역: interactables kind 'pool' 의 water = { seats, seatH, ry, surfaceY, inside(x, z) }
//  - 헤엄칠 때 몸은 발끝을 축으로 앞으로 엎드림 (SWIM_PITCH) · 몸 가운데가 수면 바로 아래 · 팔은 자유형 · 다리는 물장구 (character.js swimPose)
//  - 다른 주민 화면: 서버 자세 이름은 8개가 꽉 차 있어 새로 못 붙임 → 물 안에서 'walk' · 'run' 이면 헤엄 · 'bench' 면 물에 담가 앉음
// ============================================================
export const SWIM_SPEED = 0.6;   // 걷는 속도에 곱함 (물속은 느리게)
export const SWIM_PITCH = 1.2;   // 헤엄칠 때 앞으로 엎드리는 각 (라디안 · 90° 보다 조금 덜 → 얼굴이 물 위)
export const SWIM_DEPTH = 0.1;   // 몸 가운데가 수면 아래로 이만큼 (배율 1 기준)
export const SWIM_MARGIN = 0.45; // 물 가장자리에서 이만큼은 떨어져 헤엄침 (몸이 테두리를 뚫지 않게)
export const SWIM_EYE = 0.3;     // 1인칭 헤엄: 눈을 수면에서 이만큼 위 (ACTOR 곱하기 전 · 몸은 숨기고 헤엄치는 자리 가운데에 고정)

// 물 안에서 한 걸음 (dx, dz): 막히면 축마다 미끄러짐 → [x, z]
export function swimStep(inside, x, z, dx, dz) {
  let nx = x, nz = z;
  if (inside(x + dx, z)) nx = x + dx;
  if (inside(nx, z + dz)) nz = z + dz;
  return [nx, nz];
}

// 점 (x, z) 가 다각형 [[x, z], …] 안인가 (짝홀 규칙)
export function insidePolygon(pts, x, z) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// (x, z) 가 들어 있는 물 (수영장 · 온탕) 의 water · 없으면 null
export function waterAt(interactables, x, z) {
  for (const it of interactables || []) if (it.kind === 'pool' && it.water?.inside?.(x, z)) return it.water;
  return null;
}

// 헤엄치는 몸 놓기: 발끝을 축으로 앞(yaw)으로 pitch 만큼 엎드림 → 몸 가운데가 (x, z) · 수면 바로 아래
//  seatY: 물에 담가 앉은 높이 (w = 0 일 때) · w: 헤엄 자세 무게 (0 → 1)
//  height: 키 (배율 1 기준 · sizeOf(avatar).top) → { x, y, z, pitch } (root 에 YXZ 순서로)
export function swimTransform({ x, z, yaw, surfaceY, seatY }, height, scale = 1, w = 1) {
  const pitch = SWIM_PITCH * w, half = (height * scale) / 2;
  const swimY = surfaceY - SWIM_DEPTH * scale - half * Math.cos(SWIM_PITCH);
  const fwd = half * Math.sin(pitch);
  return { x: x - Math.sin(yaw) * fwd, y: seatY + (swimY - seatY) * w, z: z - Math.cos(yaw) * fwd, pitch };
}

// root(THREE.Object3D) 에 헤엄 자세 적용 (applyLie 와 같은 방식 · 끌 때는 applyLie(root, null))
export function applySwim(root, t) {
  if (root.rotation.order !== 'YXZ') root.rotation.order = 'YXZ';
  root.position.set(t.x, t.y, t.z);
  root.rotation.x = t.pitch;
}

// 물에서 나올 곳: 지금 자리에서 가까운 순으로 둘레를 넓혀 가며 처음 걸을 수 있는 곳 (free) · 없으면 null
export function swimExit(x, z, free, maxR = 9) {
  for (let r = 0.5; r <= maxR; r += 0.25) for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
    if (free(px, pz)) return [px, pz];
  }
  return null;
}
