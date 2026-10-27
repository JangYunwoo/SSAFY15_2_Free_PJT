// ============================================================
//  🎥 건물 안 따라가기 카메라 계산 (three 없이 숫자만 → 테스트 가능)
//  - 월드 카메라와 같은 약속: 카메라 = 목표점 + (sin yaw·cos pitch, sin pitch, cos yaw·cos pitch) × 거리
//    앞(W) = (-sin yaw, -cos yaw) · 휠·1인칭은 firstPerson.js 그대로
//  - 거리·높이는 방 크기에 맞춰 자동으로 묶고, 카메라가 '허용 상자' 밖으로 나가려 하면 거리를 줄임
// ============================================================
export const FOLLOW = {
  pitch: 0.6, minPitch: 0.15, maxPitch: 1.2, // 처음 각도 · 위아래 범위 (+ 가 내려다봄)
  lift: 1.0,       // 목표점 = 발밑 + lift (실내 주민 키 1.7)
  minDist: 2.2,    // 가장 가까이
  margin: 1.6,     // 잘라 낸 벽 밖으로 카메라가 나가도 되는 거리
  front: 3.0,      // 앞(문 쪽 입구 벽 — 넘어가면 반투명)으로 나가도 되는 거리
  above: 2.6,      // 벽 위로 올라가도 되는 높이 (천장 없음)
  floor: 0.3,      // 바닥 위 최소 높이
  wheelStep: 0.006,
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 방 반폭·벽 높이 → 거리 범위·처음 거리·카메라 허용 상자
//  front: +z 쪽(문 쪽)은 벽이 없어 더 나가도 되는 거리 · above: 벽 위로 올라가도 되는 높이 (넓은 홀은 둘 다 크게)
//  margin: 옆·뒤 벽 밖으로 나가도 되는 거리 (야외 테라스는 크게) · blocks: 카메라가 뚫고 지나가면 안 되는 상자 (노량진 2층 바닥판처럼 반투명으로 못 만드는 것)
export function roomLimits({ halfX, halfZ, wallH, above = FOLLOW.above, front = FOLLOW.front, margin = FOLLOW.margin, blocks = [] }, o = FOLLOW) {
  const maxDist = clamp(Math.max(halfX, halfZ) * 0.9 + 2.5, o.minDist + 1, 24);
  return {
    minDist: o.minDist, maxDist,
    startDist: o.minDist + (maxDist - o.minDist) * 0.75,
    minPitch: o.minPitch, maxPitch: o.maxPitch,
    box: { x0: -halfX - margin, x1: halfX + margin, y0: o.floor, y1: wallH + above, z0: -halfZ - margin, z1: halfZ + front },
    blocks,
  };
}

// 카메라 쪽 방향 (길이 1)
export function orbitDir(yaw, pitch) {
  const cp = Math.cos(pitch);
  return { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: Math.cos(yaw) * cp };
}

// 상자 안의 점 o 에서 d 방향으로 상자 벽까지 거리 (o 가 상자 밖이면 Infinity → 줄이지 않음)
export function armLength(o, d, box) {
  if (o.x < box.x0 || o.x > box.x1 || o.y < box.y0 || o.y > box.y1 || o.z < box.z0 || o.z > box.z1) return Infinity;
  let t = Infinity;
  for (const [p, v, lo, hi] of [[o.x, d.x, box.x0, box.x1], [o.y, d.y, box.y0, box.y1], [o.z, d.z, box.z0, box.z1]]) {
    if (v > 1e-9) t = Math.min(t, (hi - p) / v);
    else if (v < -1e-9) t = Math.min(t, (lo - p) / v);
  }
  return t;
}

// 상자 밖의 점 o 에서 d 방향으로 가다 상자 b 에 처음 닿는 거리 (안 닿거나 o 가 안에 있으면 Infinity)
export function rayEnter(o, d, b) {
  let t0 = 0, t1 = Infinity;
  for (const [p, v, lo, hi] of [[o.x, d.x, b.x0, b.x1], [o.y, d.y, b.y0, b.y1], [o.z, d.z, b.z0, b.z1]]) {
    if (Math.abs(v) < 1e-9) { if (p < lo || p > hi) return Infinity; continue; }
    const ta = (lo - p) / v, tb = (hi - p) / v;
    t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
  }
  return t0 > 0 && t0 <= t1 ? t0 : Infinity;
}

// 따라가기 카메라 자리: { x, y, z, dist } (dist = 허용 상자·막는 상자에 맞춰 줄인 실제 거리)
export function followPose(target, { yaw, pitch, dist }, box, blocks = []) {
  const d = orbitDir(yaw, pitch);
  const reach = Math.min(armLength(target, d, box) - 0.05, ...blocks.map((b) => rayEnter(target, d, b) - 0.3));
  const real = Math.max(0.4, Math.min(dist, reach));
  return { x: target.x + d.x * real, y: target.y + d.y * real, z: target.z + d.z * real, dist: real };
}

// 캐릭터가 보는 쪽(몸 yaw, Math.atan2(이동 x, 이동 z) 기준) 뒤에 카메라 → 카메라 yaw
export const startYaw = (bodyYaw) => Math.atan2(-Math.sin(bodyYaw), -Math.cos(bodyYaw));

// 카메라 기준 이동 방향 (f 앞, r 오른쪽) — engine.js 월드 걷기와 같은 식
export function moveDir(yaw, f, r) {
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  return { x: -sy * f + cy * r, z: -cy * f - sy * r };
}

// 드래그 한 번 (3인칭): 옆으로 끌면 돌고, 아래로 끌면 내려다봄
export function dragOrbit({ yaw, pitch }, dx, dy, lim) {
  return { yaw: yaw - dx * 0.006, pitch: clamp(pitch + dy * 0.004, lim.minPitch, lim.maxPitch) };
}

// 잘라 낼(반투명) 벽. walls: [{ id, axis: 'x'|'z', at, out: ±1 } | { id, axis, at, inner: true }]
//  바깥 벽: 카메라가 벽 평면 밖으로 나가면 (at = 안쪽 면, out = 방 밖 방향, 예: 뒷벽 z = -3.8, out -1)
//  방 안 칸막이(inner): 카메라와 캐릭터가 벽의 서로 다른 쪽에 있으면
export const cutWalls = (cam, walls, player = null) => walls.filter((w) => (w.inner
  ? player && (cam[w.axis] - w.at) * (player[w.axis] - w.at) < 0
  : (cam[w.axis] - w.at) * w.out > 0)).map((w) => w.id);
