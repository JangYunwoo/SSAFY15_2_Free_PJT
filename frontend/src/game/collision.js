// ============================================================
//  걷기·운전 판정 (땅 + 충돌체) — World.passable 과 테스트가 같은 규칙을 씀
//  - 나무·덤불·꽃 화분·벤치 같은 장식 충돌체(decor: true)는 지나감
//  - 사람도 강변도로(자동차 전용)를 걸음 (carOnly 는 안내판 자리·경로 계획 용도로만 남음)
//  - 단, 섬을 짓는 동안(placing)엔 예전 규칙 그대로 → 장식끼리 안 겹치고 같은 시드 배치도 그대로
// ============================================================
import { surfacePassable } from './terrainSurface.js';

// 바다 물 평면 (World.buildWater): 원점 가운데 SEA_SIZE × SEA_SIZE, 높이 SEA_Y · 무한하지 않아서 가장자리 SEA_EDGE 안쪽까지만 헤엄침
export const SEA_SIZE = 900, SEA_Y = -0.55, SEA_EDGE = 4;
export const inSea = (x, z, rad = 0) => Math.max(Math.abs(x), Math.abs(z)) + rad <= SEA_SIZE / 2 - SEA_EDGE;

// 건물·가로등 같은 충돌체만 본다 (땅/물 판정은 surfacePassable) · withDecor 면 장식도 막음
export function clearOfColliders(cgrid, x, z, rad = 0.3, withDecor = false) {
  const seen = new Set();
  for (const [qx, qz] of [[x - rad, z - rad], [x + rad, z - rad], [x - rad, z + rad], [x + rad, z + rad]]) {
    const key = Math.floor(qx / 4) * 1000 + Math.floor(qz / 4);
    if (seen.has(key)) continue;
    seen.add(key);
    const cell = cgrid.get(key);
    if (!cell) continue;
    for (const c of cell) {
      if (c.decor && !withDecor) continue;
      if (c.type === 'c') { if (Math.hypot(x - c.x, z - c.z) < c.r + rad) return false; }
      else if (x > c.x0 - rad && x < c.x1 + rad && z > c.z0 - rad && z < c.z1 + rad) return false;
    }
  }
  return true;
}

// w: { map, landField, streamField, walkRects, cgrid, placing }
export function passableAt(w, x, z, rad, vehicle) {
  return surfacePassable(w.map, w.landField, w.streamField, x, z, rad, vehicle || !w.placing, w.walkRects)
    && clearOfColliders(w.cgrid, x, z, rad, !!w.placing);
}

// 플레이어 이동: 땅·다리 위는 canWalk 그대로, 그 밖(한강·바다)은 물 평면 안이면 헤엄쳐 지나감 (건물·교각 같은 충돌체는 그대로 막음)
//  NPC·동물·차·경로 안내는 여전히 canWalk/canDrive 만 씀
export function swimmableAt(w, x, z, rad) {
  return inSea(x, z, rad) && clearOfColliders(w.cgrid, x, z, rad, !!w.placing);
}

// 발밑이 물인지 (땅·다리·부두 판이 아님) — 헤엄칠 때 몸을 물에 담그는 데 씀
export function onWaterAt(w, x, z) {
  return !surfacePassable(w.map, w.landField, w.streamField, x, z, 0, true, w.walkRects);
}
