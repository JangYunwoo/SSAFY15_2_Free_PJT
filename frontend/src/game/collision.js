// ============================================================
//  걷기·운전 판정 (땅 + 충돌체) — World.passable 과 테스트가 같은 규칙을 씀
//  - 나무·덤불·꽃 화분·벤치 같은 장식 충돌체(decor: true)는 지나감
//  - 사람도 강변도로(자동차 전용)를 걸음 (carOnly 는 안내판 자리·경로 계획 용도로만 남음)
//  - 차만 막는 충돌체(vehicle: true · 계단 발치처럼 사람은 지나가는 곳)는 운전할 때만 봄
//  - 단, 섬을 짓는 동안(placing)엔 예전 규칙 그대로 → 장식끼리 안 겹치고 같은 시드 배치도 그대로
// ============================================================
import { surfacePassable } from './terrainSurface.js';

// 건물·가로등 같은 충돌체만 본다 (땅/물 판정은 surfacePassable) · withDecor 면 장식도 막음 · vehicle 이면 차만 막는 충돌체도
//  swimmer: 수영복을 입은 내 캐릭터 (수영장 물 둘레 충돌 pool: true 를 지나감)
export function clearOfColliders(cgrid, x, z, rad = 0.3, withDecor = false, vehicle = false, swimmer = false) {
  const seen = new Set();
  for (const [qx, qz] of [[x - rad, z - rad], [x + rad, z - rad], [x - rad, z + rad], [x + rad, z + rad]]) {
    const key = Math.floor(qx / 4) * 1000 + Math.floor(qz / 4);
    if (seen.has(key)) continue;
    seen.add(key);
    const cell = cgrid.get(key);
    if (!cell) continue;
    for (const c of cell) {
      if ((c.decor && !withDecor) || (c.vehicle && !vehicle) || (c.pool && swimmer && !vehicle)) continue;
      if (c.type === 'c') { if (Math.hypot(x - c.x, z - c.z) < c.r + rad) return false; }
      else if (x > c.x0 - rad && x < c.x1 + rad && z > c.z0 - rad && z < c.z1 + rad) return false;
    }
  }
  return true;
}

// w: { map, landField, streamField, walkRects, cgrid, placing, swimmer }
export function passableAt(w, x, z, rad, vehicle) {
  return surfacePassable(w.map, w.landField, w.streamField, x, z, rad, vehicle || !w.placing, w.walkRects)
    && clearOfColliders(w.cgrid, x, z, rad, !!w.placing, vehicle, !!w.swimmer);
}

// 길 안내용: 나무 · 덤불 · 벤치 · 화분 같은 장식 "물체"(원 충돌체) 가까이인지 (사각 장식 구역 = 소품 안 심는 자리는 제외)
export function nearDecorProp(cgrid, x, z, rad = 0.35) {
  const seen = new Set();
  for (const [qx, qz] of [[x - rad, z - rad], [x + rad, z - rad], [x - rad, z + rad], [x + rad, z + rad]]) {
    const key = Math.floor(qx / 4) * 1000 + Math.floor(qz / 4);
    if (seen.has(key)) continue;
    seen.add(key);
    for (const c of cgrid.get(key) ?? []) if (c.decor && c.type === 'c' && Math.hypot(x - c.x, z - c.z) < c.r + rad) return true;
  }
  return false;
}
