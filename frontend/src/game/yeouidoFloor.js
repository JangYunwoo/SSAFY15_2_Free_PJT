// ============================================================
//  여의도 보도블록 바닥 (2026-11-05): 여의도 섬 땅 전체를 크림색 광장 보도블록 그림으로
//  - 그림만 바꿈: 칸(map.tile)은 그대로 → 집 짓기(homeSites.buildableMask · 잔디 칸) · 나무 · 꽃 · 서버 집터 지도는 그대로
//  - 섬 범위: 국회의사당 앞 잔디에서 땅 칸을 이어 채움 · 물 · 다리 상판 · 샛강 중심선 바깥(남쪽)에서 멈춤
//    샛강 양 끝 하구는 강변도로 칸이 덮고 있어 물만으로는 본토와 안 갈림 → 샛강 중심선(seoulMap STREAMS)으로 자름
//  - map.plazaFloor: 보도블록으로 그릴 칸 (원래 포장 칸은 빼고) · world.js 땅 그림 'plaza' · 미니맵
// ============================================================
import { NX, NZ, HX, HZ, T } from './mapConst.js';

// 여의도 테두리 (섬 좌표 [x, z]): 서쪽 하구 → 샛강 중심선(seoulMap STREAMS '샛강'을 거꾸로) → 동쪽 하구 → 한강 위로 닫음
export const YEOUIDO_OUTLINE = Object.freeze([
  [-66, 44], [-66, 55.5],
  [-63.1, 57.7], [-60, 64], [-53.2, 73.6], [-44.2, 80.4], [-34.3, 83.8], [-27.5, 75], [-22.6, 63.1],
  [-22.6, 44],
].map((p) => Object.freeze(p)));

// 채우기 시작점: 국회의사당 남쪽 큰 잔디밭
export const YEOUIDO_SEED = Object.freeze([-45, 66]);

export function inYeouidoOutline(x, z, outline = YEOUIDO_OUTLINE) {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, zi] = outline[i], [xj, zj] = outline[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// 여의도 땅 칸 → 1 (원래 포장 칸 T.PLAZA 는 0 · 이미 보도블록으로 그려짐)
export function paintYeouidoFloor(map, seed = YEOUIDO_SEED) {
  const mask = new Uint8Array(NX * NZ), seen = new Uint8Array(NX * NZ);
  const land = (k) => map.tile[k] !== T.WATER && map.tile[k] !== T.BRIDGE;
  const [sx, sz] = map.t(seed[0], seed[1]);
  if (!map.inb(sx, sz) || !land(map.i(sx, sz))) return mask;
  const start = map.i(sx, sz), queue = [start];
  seen[start] = 1;
  while (queue.length) {
    const k = queue.pop(), tx = k % NX, tz = (k / NX) | 0;
    if (map.tile[k] !== T.PLAZA) mask[k] = 1;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = tx + dx, nz = tz + dz;
      if (!map.inb(nx, nz)) continue;
      const n = map.i(nx, nz);
      if (seen[n] || !land(n) || !inYeouidoOutline(nx + 0.5 - HX, nz + 0.5 - HZ)) continue;
      seen[n] = 1;
      queue.push(n);
    }
  }
  return mask;
}
