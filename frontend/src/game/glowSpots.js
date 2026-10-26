// 노을·밤 불빛 자리 (world.glowSpots): [x, y, z, 크기, 색, 실물 자리 [x, z]]
//  빛은 실물(가로등 유리·분수 물줄기·다리 난간 등·역 전구)을 놓은 그 자리에서만 만들고, 실물 자리를 같이 적어 둠
//  → 실물 없이 빛만 남은 자리(strayGlows)는 그리지 않고 테스트에서 0개인지 봄
import * as THREE from 'three';
import { T } from './mapConst.js';

export const GLOW_OBJECT_R = 2; // 빛과 실물 사이 최대 거리 (칸)

// 실물 자리가 없거나 GLOW_OBJECT_R 보다 먼 빛
export const strayGlows = (spots, r = GLOW_OBJECT_R) => spots.filter((s) => !s[5] || Math.hypot(s[0] - s[5][0], s[2] - s[5][1]) > r);

// 반포대교 달빛무지개분수 물줄기: 다리 양옆 난간에서 강 쪽으로 (다리 방향 그대로) · 물 위에만 · 빛도 물 위
export const FOUNTAIN_RAINBOW = ['#ff8fa3', '#ffc86b', '#ffe07a', '#9ee0a8', '#8fd3ff', '#b8a6ff'];
export function fountainJets(map, b) {
  // 다리 방향 그대로 (기울어진 다리: 상판 양옆 난간에서 다리를 가로질러 강 쪽으로) · s = 길이 방향, a = 옆 방향
  //  물줄기는 떨어지는 곳·꼭대기 아래가 모두 강(물 칸)인 자리에만 · 빛도 그 물 위에
  const P = (a, s) => [b.cx + b.vx * a + b.ux * s, b.cz + b.vz * a + b.uz * s], hw = b.hw;
  const s0 = b.s0 + 3.5, s1 = b.s1 - 3.5, n = Math.max(4, Math.floor((s1 - s0) / 1.6));
  const water = ([x, z]) => { const [tx, tz] = map.t(x, z); return map.inb(tx, tz) && map.tile[map.i(tx, tz)] === T.WATER; };
  const out = [];
  let ci = 0;
  for (const side of [-1, 1]) for (let k = 0; k <= n; k++) {
    const s = s0 + ((s1 - s0) * k) / n, col = FOUNTAIN_RAINBOW[ci++ % FOUNTAIN_RAINBOW.length];
    const ps = P(side * (hw + 0.05), s), pc = P(side * (hw + 2.2), s + 0.5), pe = P(side * (hw + 3.8), s + 1.1);
    if (!water(pc) || !water(pe)) continue;
    const start = [ps[0], 1.45, ps[1]], ctrl = [pc[0], 3.0, pc[1]], end = [pe[0], -0.4, pe[1]];
    const mid = [0, 2].map((i) => 0.25 * start[i] + 0.5 * ctrl[i] + 0.25 * end[i]); // 물줄기 가운데 (2차 베지어 t = 0.5) [x, z]
    out.push({ side, k, col, start, ctrl, end, glow: [ctrl[0], 2.4, ctrl[2], 2.4, col, mid] });
  }
  return out;
}

// 빛 고임 그림 (캔버스 위쪽 = 북쪽 z = -HZ) → 텍스처 · 셰이더가 (z + HZ) / NZ 를 그대로 v 로 읽으므로 뒤집지 않음
//  (CanvasTexture 기본 flipY = true 이면 빛이 남북으로 뒤집힌 풀밭에 깔림)
export function lampMapTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
  return tex;
}
