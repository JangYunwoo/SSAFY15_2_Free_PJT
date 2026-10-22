// 노을·밤 불빛 자리 (world.glowSpots): [x, y, z, 크기, 색, 실물 자리 [x, z]]
//  빛은 실물(가로등 유리·분수 물줄기·다리 난간 등·역 전구)을 놓은 그 자리에서만 만들고, 실물 자리를 같이 적어 둠
//  → 실물 없이 빛만 남은 자리(strayGlows)는 그리지 않고 테스트에서 0개인지 봄
import * as THREE from 'three';
import { T } from './mapConst.js';

export const GLOW_OBJECT_R = 2; // 빛과 실물 사이 최대 거리 (칸)

// 실물 자리가 없거나 GLOW_OBJECT_R 보다 먼 빛
export const strayGlows = (spots, r = GLOW_OBJECT_R) => spots.filter((s) => !s[5] || Math.hypot(s[0] - s[5][0], s[2] - s[5][1]) > r);

// 반포대교 달빛무지개분수 물줄기: 다리 양옆 난간에서 강 쪽으로 · 빛은 물줄기 꼭대기 아래가 강(물 칸)일 때만
export const FOUNTAIN_RAINBOW = ['#ff8fa3', '#ffc86b', '#ffe07a', '#9ee0a8', '#8fd3ff', '#b8a6ff'];
export function fountainJets(map, b) {
  const cx = (b.x0 + b.x1) / 2, half = (b.x1 - b.x0) / 2;
  const z0 = b.z0 + 3.5, z1 = b.z1 - 3.5, n = Math.max(4, Math.floor((z1 - z0) / 1.6));
  const out = [];
  let ci = 0;
  for (const side of [-1, 1]) for (let k = 0; k <= n; k++) {
    const z = z0 + ((z1 - z0) * k) / n, col = FOUNTAIN_RAINBOW[ci++ % FOUNTAIN_RAINBOW.length];
    const start = [cx + side * (half + 0.05), 1.45, z], ctrl = [cx + side * (half + 2.2), 3.0, z + 0.5], end = [cx + side * (half + 3.8), -0.4, z + 1.1];
    const mid = [0, 2].map((i) => 0.25 * start[i] + 0.5 * ctrl[i] + 0.25 * end[i]); // 물줄기 가운데 (2차 베지어 t = 0.5) [x, z]
    const [tx, tz] = map.t(ctrl[0], ctrl[2]);
    const onWater = map.inb(tx, tz) && map.tile[map.i(tx, tz)] === T.WATER;
    out.push({ side, k, col, start, ctrl, end, glow: onWater ? [ctrl[0], 2.4, ctrl[2], 2.4, col, mid] : null });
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
