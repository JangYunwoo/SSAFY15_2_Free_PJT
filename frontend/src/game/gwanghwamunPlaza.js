// 광화문광장 (경복궁 정문 앞 · 큰길과 청계천 사이 부지 14×17칸 하나가 분수 정원 · 모델은 칸 단위 그대로 · 가운데 x = 광화문 홍예 가운데)
//  북 → 남: 둥근 생울타리 줄 + 양 끝 침엽수 (가운데 입구 2.4칸) → 양옆 생울타리 테두리 · 붉은 벽돌 바닥
//   → 양옆 긴 꽃 화단 (빨강·노랑·흰 꽃) · 가운데 돌 원형 분수 · 분수 양옆 마주 보는 벤치 (E로 앉기) · 가로등 넷
//   → 남쪽 끝 ㄱ자 생울타리 (가운데 3.6칸 길) → 부지 밖 남쪽 청계천 물길 (seoulMap STREAMS · 3칸 · 동쪽으로 곧게) 위 넓은 돌다리
//   → 남쪽 둑 벽돌 산책 띠 (청계광장 동쪽 끝까지) · 가로등 넷 · 배너 둘 · 철길 쪽 낮은 생울타리 줄 (다리 · 보행교 앞은 틈)
//  크기 기준: 사람 키 1.35 · 폭 0.79 (두 사람이 나란히 지나가는 통로 1.6칸 이상)
import * as THREE from 'three';
import { toonMat, rbox } from './toon.js';
import { vcMat, treeGeometry } from './city.js';
import { brickPaveTexture, signTexture } from './textures.js';
import { benchGeo, benchSpot } from './props.js';

const STONE = '#cfc6b6', STONE_DK = '#a9a091', WATER = '#7fcbec', HEDGE = '#3f8a3a', HEDGE_LT = '#5fae4c';
const FLOWERS = ['#e8413a', '#ffd23f', '#ffffff'];
const EDGE_X = 6.6;  // 양옆 생울타리 테두리 가운데 (부지 반폭 7 안쪽)
// 자리 (부지 가운데 기준 · hd = 부지 반깊이 · 남쪽 끝 hd 바로 밖이 청계천 물길 3칸)
//  bankEast: 남쪽 둑 산책 띠 동쪽 끝 (부지 가운데 기준 x · 청계광장 동쪽 끝까지) · gaps: 둑 생울타리 틈 (돌다리 · 청계 보행교)
export const plazaLayout = (hd) => {
  const N = -hd, fz = -1;
  return {
    fountain: [0, fz], fountainR: 1.4,                  // 분수 가운데 · 수반 반지름
    bed: { x: 4.9, z0: N + 2.0, z1: hd - 2.2, w: 1.6 }, // 화단 (양옆 대칭 · x 는 가운데에서 거리)
    bench: { x: 3.2, z: fz },                           // 벤치 (마주 봄)
    lamps: [[-2.4, fz - 3.2], [2.4, fz - 3.2], [-2.4, fz + 3.2], [2.4, fz + 3.2]],
    path: 1.8,                                          // 남쪽 끝 ㄱ자 생울타리 사이 길 · 돌다리 반폭
    bridge: { hw: 1.8, z0: hd - 0.2, z1: hd + 3.2 },    // 돌다리 (부지 남쪽 끝 → 물길 3칸 넘어 남쪽 둑)
    bank: { z0: hd + 3, z1: hd + 4, east: 16 },         // 남쪽 둑 산책 띠
    bankHedge: { z0: hd + 4, z1: hd + 4.4, gaps: [[-1.8, 1.8], [10.6, 12.4]] },
    bankLamps: [[-5.4, hd + 3.5], [-3.6, hd + 3.5], [3.6, hd + 3.5], [5.4, hd + 3.5]],
  };
};

// 둥근 생울타리 한 덩이 (지름 약 0.8 · 높이 0.8): 짙은 속 공 + 밝은 겉 공 셋
function hedgeBall(M, x, z, r = 0.4) {
  M.sphere(r, HEDGE, x, r, z, 1, 1, 1);
  for (const [dx, dz, k] of [[-0.35, 0.1, 0.7], [0.3, -0.15, 0.65], [0.05, 0.3, 0.6]]) M.sphere(r * k, HEDGE_LT, x + dx * r, r * 1.15, z + dz * r);
}
// 낮은 생울타리 (폭 0.4 · 높이 0.5): 네모 몸통 + 위를 덮은 둥근 잎
function lowHedge(M, col, x0, x1, z0, z1) {
  const w = x1 - x0, d = z1 - z0;
  M.box(w, 0.42, d, HEDGE, (x0 + x1) / 2, 0.21, (z0 + z1) / 2);
  const along = w > d, n = Math.max(1, Math.round((along ? w : d) / 0.4));
  for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; M.sphere(0.22, i % 2 ? HEDGE_LT : HEDGE, along ? x0 + w * t : (x0 + x1) / 2, 0.42, along ? (z0 + z1) / 2 : z0 + d * t, along ? 1.1 : 0.9, 0.5, along ? 0.9 : 1.1); }
  col(x0, x1, z0, z1);
}
// 벽돌 바닥 판 (x0~x1 · z0~z1 · 한 장 = 1칸)
function brickFloor(add, x0, x1, z0, z1) {
  const tex = brickPaveTexture(); tex.repeat.set(x1 - x0, z1 - z0);
  // 칸마다 꼭짓점 (먼 곳이 가라앉는 휘는 지평선 셰이더를 땅과 같이 따라가게 · 큰 판 하나면 가운데가 땅 밑으로 묻힘)
  const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.ceil(x1 - x0), Math.ceil(z1 - z0)), toonMat({ map: tex }));
  m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, 0.03, (z0 + z1) / 2); m.receiveShadow = true; add(m);
}

export function buildGwanghwamunPlaza(ctx) {
  const { M, col, colC, sign, add, world, l } = ctx;
  const { hw, hd } = l, P = plazaLayout(hd), { bank } = P;
  // 붉은 벽돌 바닥 (부지 전체) · 남쪽 둑 산책 띠
  brickFloor(add, -hw, hw, -hd, hd);
  brickFloor(add, -hw, bank.east, bank.z0, bank.z1);
  M.box(hw * 2, 0.06, 0.12, STONE_DK, 0, 0.03, -hd + 0.06); // 북쪽 끝 돌 턱 (율곡로 쪽)

  // 북쪽: 둥근 생울타리 줄 (가운데 입구 2.4칸) · 양 끝 침엽수
  for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) hedgeBall(M, sx * (1.2 + i * 0.8), -hd + 0.5);
  col(-5.6, -0.8, -hd + 0.1, -hd + 0.9); col(0.8, 5.6, -hd + 0.1, -hd + 0.9);
  // 침엽수는 섬 나무(treeList)가 아니라 광장 모델로: 시작 지점 둘레 10칸(world SPAWN_CLEAR)은 섬 나무를 치우는데 광장 모서리가 그 안
  for (const sx of [-1, 1]) {
    const t = new THREE.Mesh(treeGeometry('pine'), vcMat()); t.scale.setScalar(0.45); t.position.set(sx * 6.2, 0, -hd + 0.6); t.rotation.y = sx; add(t);
    colC(sx * 6.2, -hd + 0.6, 0.3);
  }

  // 양옆 생울타리 테두리 (침엽수 밑에서 남쪽 끝까지) · 남쪽 끝 ㄱ자 (가운데 길 · 돌다리 폭)
  for (const sx of [-1, 1]) {
    const e = sx * EDGE_X;
    lowHedge(M, col, e - 0.2, e + 0.2, -hd + 1.2, hd - 0.2);
    lowHedge(M, col, Math.min(e, sx * P.path), Math.max(e, sx * P.path), hd - 0.6, hd - 0.2);
  }

  // 분수: 돌 수반 (테 높이 0.35) · 물 · 가운데 2단 그릇 · 물줄기
  const [fx, fz] = P.fountain, R = P.fountainR;
  M.cyl(R, R + 0.05, 0.35, STONE, fx, 0.175, fz, 28);
  M.cyl(R - 0.16, R - 0.16, 0.02, WATER, fx, 0.33, fz, 28);
  M.cyl(0.18, 0.26, 0.55, STONE, fx, 0.6, fz, 12); M.cyl(0.6, 0.32, 0.14, STONE, fx, 0.9, fz, 20); M.cyl(0.52, 0.52, 0.02, WATER, fx, 0.97, fz, 20);
  M.cyl(0.08, 0.12, 0.3, STONE, fx, 1.12, fz, 10); M.cyl(0.3, 0.16, 0.08, STONE, fx, 1.3, fz, 14);
  M.cyl(0.03, 0.05, 0.3, '#d9f2ff', fx, 1.48, fz, 8); M.sphere(0.07, '#e8f8ff', fx, 1.64, fz);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; M.box(0.03, 0.42, 0.03, '#d9f2ff', fx + Math.cos(a) * 0.56, 0.72, fz + Math.sin(a) * 0.56, Math.PI / 2 - a, 0, -0.3); } // 위 그릇에서 떨어지는 물줄기
  colC(fx, fz, R + 0.05);

  // 화단 (양옆 대칭 · 테두리 생울타리 안쪽 · 남북으로 긴 꽃밭)
  const B = P.bed, rows = Math.floor((B.z1 - B.z0 - 0.3) / 0.545);
  for (const sx of [-1, 1]) {
    const cx = sx * B.x, x0 = cx - B.w / 2, x1 = cx + B.w / 2, bz = (B.z0 + B.z1) / 2, bd = B.z1 - B.z0;
    M.box(B.w, 0.2, bd, '#9a7a5a', cx, 0.1, bz); M.box(B.w - 0.16, 0.04, bd - 0.16, '#6b4a33', cx, 0.2, bz);
    for (let r = 0; r < rows; r++) for (let c = 0; c < 3; c++) {
      const x = x0 + 0.3 + c * 0.5, z = B.z0 + 0.32 + r * 0.545, k = (r + c) % 3;
      M.cyl(0.015, 0.015, 0.16, '#4f8f3a', x, 0.3, z, 4); M.sphere(0.1, FLOWERS[k], x, 0.4, z); M.sphere(0.035, k === 2 ? '#ffd23f' : '#fff1c4', x, 0.47, z);
    }
    col(x0, x1, B.z0, B.z1);
  }

  // 벤치 둘 (분수를 사이에 두고 마주 봄 · 비어 있음 → E로 앉기)
  const bg = benchGeo();
  for (const sx of [-1, 1]) {
    const x = sx * P.bench.x, z = P.bench.z, ry = -sx * Math.PI / 2; // 앞(+z)이 분수 쪽
    const bm = new THREE.Mesh(bg, vcMat()); bm.position.set(x, 0, z); bm.rotation.y = ry; add(bm);
    world.interactables.push(benchSpot(l.x + x, l.z + z, ry));
    col(x - 0.25, x + 0.25, z - 0.85, z + 0.85);
  }

  // 물길 둑 돌 턱 (부지 남쪽 끝 · 남쪽 둑 · 서쪽 끝) — 물은 지도 칸 (청계천)
  const W0 = -hw + 0.95, BR = P.bridge;
  for (const [x0, x1] of [[W0, -BR.hw], [BR.hw, hw]]) M.box(x1 - x0, 0.16, 0.16, STONE, (x0 + x1) / 2, 0.08, hd + 0.06);
  for (const [x0, x1] of [[W0, -BR.hw], [BR.hw, bank.east]]) M.box(x1 - x0, 0.16, 0.16, STONE, (x0 + x1) / 2, 0.08, bank.z0 - 0.06);
  M.box(0.16, 0.16, bank.z0 - hd, STONE, W0, 0.08, (hd + bank.z0) / 2);

  // 넓은 돌다리 (가운데 길 그대로 물길 위 · 걷는 판 walkRects · 평평한 판 + 돌 난간 + 기둥 넷)
  const bz = (BR.z0 + BR.z1) / 2, blen = BR.z1 - BR.z0;
  M.box(BR.hw * 2, 0.16, blen, '#e3c9a4', 0, 0.08, bz);
  for (let z = BR.z0 + 0.25; z < BR.z1; z += 0.5) M.box(BR.hw * 2 - 0.3, 0.005, 0.03, '#c9ad86', 0, 0.165, z);
  for (const sx of [-1, 1]) {
    const x = sx * (BR.hw - 0.08);
    M.box(0.16, 0.32, blen, STONE, x, 0.32, bz); M.box(0.2, 0.06, blen + 0.04, STONE_DK, x, 0.5, bz);
    for (const z of [BR.z0 + 0.1, BR.z1 - 0.1]) { M.box(0.28, 0.6, 0.28, STONE_DK, x, 0.3, z); M.box(0.34, 0.08, 0.34, STONE, x, 0.64, z); }
    col(x - 0.08, x + 0.08, BR.z0, BR.z1);
  }
  world.walkRects.push({ x0: l.x - BR.hw + 0.16, x1: l.x + BR.hw - 0.16, z0: l.z + BR.z0 - 0.3, z1: l.z + BR.z1 + 0.3 });

  // 철길 쪽 낮은 생울타리 줄 (둑 띠 남쪽 끝 · 돌다리 · 청계 보행교 앞은 틈)
  const H = P.bankHedge, cuts = [[-hw, -hw], ...H.gaps, [bank.east, bank.east]];
  for (let i = 0; i < cuts.length - 1; i++) { const x0 = cuts[i][1], x1 = cuts[i + 1][0]; if (x1 - x0 > 0.4) lowHedge(M, col, x0, x1, H.z0, H.z1); }

  // 가로등 (분수 둘레 넷 · 남쪽 둑 넷): 섬 가로등 (world.buildLamps 가 그림 · 밤에 켜짐 · 기둥 부딪힘)
  world.gardenLamps ||= [];
  for (const [x, z] of [...P.lamps, ...P.bankLamps]) world.gardenLamps.push({ x: l.x + x, z: l.z + z, ry: 0, kind: 'garden' });
  // 둑 가로등 사이 배너 (남쪽 = 카메라 쪽을 봄)
  for (const [i, sx] of [-1, 1].entries()) {
    const a = P.bankLamps[i * 2], b = P.bankLamps[i * 2 + 1], cx = (a[0] + b[0]) / 2, len = Math.abs(b[0] - a[0]) - 0.36;
    M.box(len + 0.1, 0.04, 0.04, '#3b3f45', cx, 1.95, a[1]);
    const ban = new THREE.Mesh(rbox(len - 0.3, 0.7, 0.04), toonMat({ map: signTexture(sx < 0 ? '광화문광장' : '청계천', { w: 96, h: 48, size: 15, bg: '#2f5a8a', fg: '#fff6dc' }) }));
    ban.position.set(cx, 1.55, a[1]); add(ban);
  }
  // 둑 띠에 나무·덤불·꽃이 흩뿌려지지 않게
  for (let x = -hw; x <= bank.east + 1e-6; x += 1.4) (world.propClear ||= []).push({ x: l.x + x, z: l.z + (bank.z0 + H.z1) / 2, r: 1.0 });

  sign('광화문광장', '광화문광장', ['경복궁 정문 광화문 앞, 분수와 꽃 화단이 있는 광장이에요.\n벤치에 앉아 쉬어 가도 좋아요.', '광장 남쪽 물길은 청계천이 시작되는 곳이에요.\n돌다리를 건너면 시청 정류장이에요.', '동쪽 청계광장엔 길을 알려 주는 광장 안내소가 있어요.'], 0, hd - 0.5);
}
