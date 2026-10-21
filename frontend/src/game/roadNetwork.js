// ============================================================
//  차도 중심선 곡선화 + 거리장 굽기 (순수 데이터 — DOM/three 없이 동작, node --test 로 검사)
//   1) 곡선화: roads.json 꺾은선의 사이 꼭짓점마다 원호로 모서리를 둥글림 (양 끝 앵커는 그대로)
//      - 원호 반경은 R_MAX 까지 크게 → 완만한 꺾임은 넓게 휘는 커브
//      - 꼭짓점에서 원호 가운데까지 거리(모서리를 깎는 양)는 DEV_MAX 이하 → 직각 교차로·급커브 모서리가 과하게 깎이지 않음
//      - 원호가 이웃 선분의 절반을 넘지 않음 → 짧은 지그재그가 서로 먹지 않음
//      곧은 구간은 단순화(RDP)에서 이미 한 선분이라 진짜 직선으로 남음
//   2) 거리장: 땅 그림 픽셀(1칸 = P px)마다 가장 가까운 차도 경계까지 거리 (칸, 차도 안쪽 음수)
//      여러 길의 합집합이라 교차로·합류는 저절로 하나의 둥근 판이 됨
// ============================================================
import { NX, HX, HZ } from './mapConst.js';

export const CURVE = { R_MAX: 6, DEV_MAX: 0.3, ARC_STEP: 0.5 };

// 꺾은선(세계 좌표) → 모서리를 원호로 둥글린 꺾은선
export function smoothPoints(points, { R_MAX, DEV_MAX, ARC_STEP } = CURVE) {
  if (points.length < 3) return points.map((p) => p.slice());
  const out = [points[0].slice()];
  for (let i = 1; i < points.length - 1; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], [cx, cz] = points[i + 1];
    const l1 = Math.hypot(bx - ax, bz - az), l2 = Math.hypot(cx - bx, cz - bz);
    if (l1 < 1e-6 || l2 < 1e-6) continue;
    const u1 = [(bx - ax) / l1, (bz - az) / l1], u2 = [(cx - bx) / l2, (cz - bz) / l2];
    const cos = Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])), turn = Math.acos(cos);
    if (turn < 1e-3) { out.push([bx, bz]); continue; }
    const half = turn / 2, tanH = Math.tan(half), sec = 1 / Math.cos(half);
    // 반경: 크게 휘되, 모서리를 깎는 양(r·(sec-1))과 이웃 선분 절반(접점까지 r·tan)을 넘지 않게
    let r = R_MAX;
    if (sec - 1 > 1e-9) r = Math.min(r, DEV_MAX / (sec - 1));
    r = Math.min(r, (0.5 * Math.min(l1, l2)) / tanH);
    const t = r * tanH;
    const p1 = [bx - u1[0] * t, bz - u1[1] * t], p2 = [bx + u2[0] * t, bz + u2[1] * t];
    // 원호 가운데: 꼭짓점에서 안쪽 이등분선 방향
    const side = u1[0] * u2[1] - u1[1] * u2[0] > 0 ? 1 : -1; // 왼쪽(+)으로 꺾이면 원 가운데는 진행 방향 왼쪽
    const n1 = [-u1[1] * side, u1[0] * side], ox = p1[0] + n1[0] * r, oz = p1[1] + n1[1] * r;
    const a0 = Math.atan2(p1[1] - oz, p1[0] - ox), steps = Math.max(1, Math.ceil((turn * r) / ARC_STEP));
    out.push(p1);
    for (let s = 1; s < steps; s++) { const a = a0 + side * turn * (s / steps); out.push([ox + Math.cos(a) * r, oz + Math.sin(a) * r]); }
    out.push(p2);
  }
  out.push(points[points.length - 1].slice());
  return out;
}

// roads.json 도로마다 곡선(curve)과 누적 길이(arc) 를 붙임
export function smoothRoads(roads) {
  return roads.map((r) => {
    const curve = smoothPoints(r.points), arc = [0];
    for (let i = 1; i < curve.length; i++) arc.push(arc[i - 1] + Math.hypot(curve[i][0] - curve[i - 1][0], curve[i][1] - curve[i - 1][1]));
    return { ...r, curve, arc };
  });
}

// 거리장: W×H 픽셀 (1칸 = P px), 값 = 가장 가까운 차도 경계까지 거리 (칸, 안쪽 음수), 차도에서 margin 칸 넘게 먼 곳은 margin
//  셰이더는 경계 근처(연석·안티에일리어싱)만 거리가 필요해서 margin 은 작게 · 긴 선분은 짧게 쪼개 감싸는 네모를 줄임 (굽는 시간)
//  extraTiles: 판정 길(roadClass)은 아니지만 차도로 칠해진 칸 (랜드마크 앞마당 등) → 칸 네모 그대로 차도
export function bakeRoadEdges(roads, W, H, P, { margin = 0.6, extraTiles = [], piece = 2 } = {}) {
  const e = new Float32Array(W * H).fill(margin);
  for (const road of roads) {
    const hw = road.halfWidth, pts = road.curve.map(([x, z]) => [(x + HX) * P, (z + HZ) * P]), flat = road.caps === 'flat';
    const last = pts.length - 2, R = (hw + margin) * P;
    for (let i = 0; i <= last; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], cutA = flat && i === 0, cutB = flat && i === last;
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (piece * P)));
      for (let j = 0; j < n; j++) { // 선분 조각마다 감싸는 네모 (거리는 늘 원래 선분 전체에 대해 잼)
        const px0 = ax + ((bx - ax) * j) / n, pz0 = az + ((bz - az) * j) / n, px1 = ax + ((bx - ax) * (j + 1)) / n, pz1 = az + ((bz - az) * (j + 1)) / n;
        const x0 = Math.max(0, Math.floor(Math.min(px0, px1) - R)), x1 = Math.min(W - 1, Math.ceil(Math.max(px0, px1) + R));
        const y0 = Math.max(0, Math.floor(Math.min(pz0, pz1) - R)), y1 = Math.min(H - 1, Math.ceil(Math.max(pz0, pz1) + R));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const k = y * W + x, lim = (e[k] + hw) * P; // 이보다 가까울 때만 고침 (제곱으로 먼저 비교해 제곱근을 아낌)
          if (lim <= 0) continue;
          const qx = x + 0.5 - ax, qz = y + 0.5 - az;
          let u = l2 ? (qx * dx + qz * dz) / l2 : 0;
          if ((cutA && u < 0) || (cutB && u > 1)) continue;
          u = u < 0 ? 0 : u > 1 ? 1 : u;
          const rx = qx - dx * u, rz = qz - dz * u, d2 = rx * rx + rz * rz;
          if (d2 < lim * lim) e[k] = Math.sqrt(d2) / P - hw;
        }
      }
    }
  }
  for (const k of extraTiles) { // 칸 네모까지 거리 (안쪽 음수)
    const tx = k % NX, tz = (k / NX) | 0, R = margin * P;
    const x0 = Math.max(0, Math.floor(tx * P - R)), x1 = Math.min(W - 1, Math.ceil((tx + 1) * P + R));
    const y0 = Math.max(0, Math.floor(tz * P - R)), y1 = Math.min(H - 1, Math.ceil((tz + 1) * P + R));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = (x + 0.5) / P, pz = (y + 0.5) / P;
      const dx = Math.abs(px - (tx + 0.5)) - 0.5, dz = Math.abs(pz - (tz + 0.5)) - 0.5;
      const d = Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0), i = y * W + x;
      if (d < e[i]) e[i] = d;
    }
  }
  return e;
}
