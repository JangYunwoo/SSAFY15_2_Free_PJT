// 광화문광장 (경복궁 정문 앞 분수 광장 · 부지 14×9칸 · 모델은 칸 단위 그대로 · 가운데 x = 광화문 홍예 가운데)
//  북 → 남: 둥근 생울타리 줄 + 양 끝 침엽수 (가운데 입구 2.4칸) → 붉은 벽돌 바닥 · 가운데 돌 원형 분수
//   → 분수 양옆 마주 보는 벤치 (E로 앉기) · 가로등 넷 · 바깥쪽 긴 꽃 화단 (빨강·노랑·흰 꽃 · ㄷ자 낮은 생울타리)
//   → 앞 모서리 낮은 생울타리 → 부지 밖 남쪽 청계천 물길 (seoulMap STREAMS · 3칸) 위 돌다리 → 남쪽 둑 벽돌 산책 띠 · 가로등 넷 · 배너 둘
//  크기 기준: 사람 키 1.35 · 폭 0.79 (두 사람이 나란히 지나가는 통로 1.6칸 이상)
import * as THREE from 'three';
import { toonMat, rbox } from './toon.js';
import { vcMat, treeGeometry } from './city.js';
import { brickPaveTexture, signTexture } from './textures.js';
import { benchGeo, benchSpot } from './props.js';

const STONE = '#cfc6b6', STONE_DK = '#a9a091', WATER = '#7fcbec', HEDGE = '#3f8a3a', HEDGE_LT = '#5fae4c';
const FLOWERS = ['#e8413a', '#ffd23f', '#ffffff'];
export const PLAZA = Object.freeze({
  fountain: [0, 0.5], fountainR: 1.2,       // 분수 가운데 · 수반 반지름 (부지 가운데 기준)
  bed: { x: 5.1, z: 0.5, w: 1.6, d: 5 },    // 화단 (양옆 대칭 · x 는 가운데에서 거리)
  bench: { x: 3.4, z: 0.5 },                // 벤치 (마주 봄)
  lamps: [[-2.2, -1.7], [2.2, -1.7], [-2.2, 2.7], [2.2, 2.7]],
  bridge: { hw: 1, z0: 4.3, z1: 7.7 },      // 돌다리 (부지 남쪽 끝 4.5 → 물길 z 0~3 넘어 남쪽 둑)
  bank: { z0: 7.5, z1: 8.5 },               // 남쪽 둑 산책 띠
  bankLamps: [[-5.4, 8], [-3.6, 8], [3.6, 8], [5.4, 8]],
});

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

export function buildGwanghwamunPlaza(ctx) {
  const { M, col, colC, sign, add, world, l } = ctx;
  const { hw, hd } = l;
  // 붉은 벽돌 바닥 (부지 전체) · 남쪽 둑 산책 띠
  const tex = brickPaveTexture(); tex.repeat.set(hw * 2, hd * 2);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, hd * 2), toonMat({ map: tex }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.02; floor.receiveShadow = true; add(floor);
  const bankTex = brickPaveTexture(); bankTex.repeat.set(hw * 2, 1);
  const { bank } = PLAZA, bankFloor = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, bank.z1 - bank.z0), toonMat({ map: bankTex }));
  bankFloor.rotation.x = -Math.PI / 2; bankFloor.position.set(0, 0.02, (bank.z0 + bank.z1) / 2); bankFloor.receiveShadow = true; add(bankFloor);
  M.box(hw * 2, 0.06, 0.12, STONE_DK, 0, 0.03, -hd + 0.06); // 북쪽 끝 돌 턱 (율곡로 쪽)

  // 북쪽: 둥근 생울타리 줄 (가운데 입구 2.4칸) · 양 끝 침엽수
  for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) hedgeBall(M, sx * (1.2 + i * 0.8), -hd + 0.5);
  col(-5.6, -0.8, -hd + 0.1, -hd + 0.9); col(0.8, 5.6, -hd + 0.1, -hd + 0.9);
  // 침엽수는 섬 나무(treeList)가 아니라 광장 모델로: 시작 지점 둘레 10칸(world SPAWN_CLEAR)은 섬 나무를 치우는데 광장 모서리가 그 안
  for (const sx of [-1, 1]) {
    const t = new THREE.Mesh(treeGeometry('pine'), vcMat()); t.scale.setScalar(0.45); t.position.set(sx * 6.2, 0, -hd + 0.6); t.rotation.y = sx; add(t);
    colC(sx * 6.2, -hd + 0.6, 0.3);
  }

  // 분수: 돌 수반 (테 높이 0.35) · 물 · 가운데 2단 그릇 · 물줄기
  const [fx, fz] = PLAZA.fountain, R = PLAZA.fountainR;
  M.cyl(R, R + 0.05, 0.35, STONE, fx, 0.175, fz, 28);
  M.cyl(R - 0.16, R - 0.16, 0.02, WATER, fx, 0.33, fz, 28);
  M.cyl(0.18, 0.26, 0.55, STONE, fx, 0.6, fz, 12); M.cyl(0.6, 0.32, 0.14, STONE, fx, 0.9, fz, 20); M.cyl(0.52, 0.52, 0.02, WATER, fx, 0.97, fz, 20);
  M.cyl(0.08, 0.12, 0.3, STONE, fx, 1.12, fz, 10); M.cyl(0.3, 0.16, 0.08, STONE, fx, 1.3, fz, 14);
  M.cyl(0.03, 0.05, 0.3, '#d9f2ff', fx, 1.48, fz, 8); M.sphere(0.07, '#e8f8ff', fx, 1.64, fz);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; M.box(0.03, 0.42, 0.03, '#d9f2ff', fx + Math.cos(a) * 0.56, 0.72, fz + Math.sin(a) * 0.56, Math.PI / 2 - a, 0, -0.3); } // 위 그릇에서 떨어지는 물줄기
  colC(fx, fz, R + 0.05);

  // 화단 (양옆 대칭 · 바깥쪽은 ㄷ자 낮은 생울타리 · 분수 쪽은 열림)
  const B = PLAZA.bed;
  for (const sx of [-1, 1]) {
    const cx = sx * B.x, x0 = cx - B.w / 2, x1 = cx + B.w / 2, z0 = B.z - B.d / 2, z1 = B.z + B.d / 2;
    M.box(B.w, 0.2, B.d, '#9a7a5a', cx, 0.1, B.z); M.box(B.w - 0.16, 0.04, B.d - 0.16, '#6b4a33', cx, 0.2, B.z);
    for (let r = 0; r < 9; r++) for (let c = 0; c < 3; c++) {
      const x = x0 + 0.3 + c * 0.5, z = z0 + 0.32 + r * 0.545, k = (r + c) % 3;
      M.cyl(0.015, 0.015, 0.16, '#4f8f3a', x, 0.3, z, 4); M.sphere(0.1, FLOWERS[k], x, 0.4, z); M.sphere(0.035, k === 2 ? '#ffd23f' : '#fff1c4', x, 0.47, z);
    }
    col(x0, x1, z0, z1);
    const out = sx * (B.x + B.w / 2 + 0.7), inn = sx * (B.x - B.w / 2); // 바깥 생울타리 가운데 · 화단 안쪽 끝
    lowHedge(M, col, Math.min(out - 0.2, out + 0.2), Math.max(out - 0.2, out + 0.2), z0 - 0.4, z1 + 0.4);
    for (const z of [z0 - 0.4, z1]) lowHedge(M, col, Math.min(out, inn), Math.max(out, inn), z, z + 0.4);
  }

  // 벤치 둘 (분수를 사이에 두고 마주 봄 · 비어 있음 → E로 앉기)
  const bg = benchGeo();
  for (const sx of [-1, 1]) {
    const x = sx * PLAZA.bench.x, z = PLAZA.bench.z, ry = -sx * Math.PI / 2; // 앞(+z)이 분수 쪽
    const bm = new THREE.Mesh(bg, vcMat()); bm.position.set(x, 0, z); bm.rotation.y = ry; add(bm);
    world.interactables.push(benchSpot(l.x + x, l.z + z, ry));
    col(x - 0.25, x + 0.25, z - 0.85, z + 0.85);
  }

  // 앞 모서리 낮은 생울타리 (돌다리 양옆)
  lowHedge(M, col, -6.6, -1.4, hd - 0.6, hd - 0.2); lowHedge(M, col, 1.4, 6.6, hd - 0.6, hd - 0.2);

  // 물길 둑 돌 턱 (부지 남쪽 끝 · 남쪽 둑 · 서쪽 끝) — 물은 지도 칸 (청계천)
  const W0 = -6.05;
  for (const [x0, x1] of [[W0, -PLAZA.bridge.hw], [PLAZA.bridge.hw, hw]]) for (const z of [hd + 0.06, bank.z0 - 0.06]) M.box(x1 - x0, 0.16, 0.16, STONE, (x0 + x1) / 2, 0.08, z);
  M.box(0.16, 0.16, bank.z0 - hd, STONE, W0, 0.08, (hd + bank.z0) / 2);

  // 돌다리 (물길 위 · 걷는 판 walkRects · 낮은 아치 없이 평평한 판 + 돌 난간 + 기둥 넷)
  const { bridge: BR } = PLAZA, bz = (BR.z0 + BR.z1) / 2, blen = BR.z1 - BR.z0;
  M.box(BR.hw * 2, 0.16, blen, '#e3c9a4', 0, 0.08, bz);
  for (let z = BR.z0 + 0.25; z < BR.z1; z += 0.5) M.box(BR.hw * 2 - 0.3, 0.005, 0.03, '#c9ad86', 0, 0.165, z);
  for (const sx of [-1, 1]) {
    const x = sx * (BR.hw - 0.08);
    M.box(0.16, 0.32, blen, STONE, x, 0.32, bz); M.box(0.2, 0.06, blen + 0.04, STONE_DK, x, 0.5, bz);
    for (const z of [BR.z0 + 0.1, BR.z1 - 0.1]) { M.box(0.28, 0.6, 0.28, STONE_DK, x, 0.3, z); M.box(0.34, 0.08, 0.34, STONE, x, 0.64, z); }
    col(x - 0.08, x + 0.08, BR.z0, BR.z1);
  }
  world.walkRects.push({ x0: l.x - BR.hw + 0.16, x1: l.x + BR.hw - 0.16, z0: l.z + BR.z0 - 0.3, z1: l.z + BR.z1 + 0.3 });

  // 가로등 (분수 둘레 넷 · 남쪽 둑 넷): 섬 가로등 (world.buildLamps 가 그림 · 밤에 켜짐 · 기둥 부딪힘)
  world.gardenLamps ||= [];
  for (const [x, z] of [...PLAZA.lamps, ...PLAZA.bankLamps]) world.gardenLamps.push({ x: l.x + x, z: l.z + z, ry: 0, kind: 'garden' });
  // 둑 가로등 사이 배너 (남쪽 = 카메라 쪽을 봄)
  for (const [i, sx] of [-1, 1].entries()) {
    const a = PLAZA.bankLamps[i * 2], b = PLAZA.bankLamps[i * 2 + 1], cx = (a[0] + b[0]) / 2, len = Math.abs(b[0] - a[0]) - 0.36;
    M.box(len + 0.1, 0.04, 0.04, '#3b3f45', cx, 1.95, a[1]);
    const ban = new THREE.Mesh(rbox(len - 0.3, 0.7, 0.04), toonMat({ map: signTexture(sx < 0 ? '광화문광장' : '청계천', { w: 96, h: 48, size: 15, bg: '#2f5a8a', fg: '#fff6dc' }) }));
    ban.position.set(cx, 1.55, a[1]); add(ban);
  }
  // 둑 띠에 나무·덤불·꽃이 흩뿌려지지 않게
  for (let x = -hw; x <= hw + 1e-6; x += 1.4) (world.propClear ||= []).push({ x: l.x + x, z: l.z + (bank.z0 + bank.z1) / 2, r: 1.0 });

  sign('광화문광장', '광화문광장', ['경복궁 정문 광화문 앞, 분수가 있는 광장이에요.\n벤치에 앉아 쉬어 가도 좋아요.', '광장 앞 물길은 청계천이 시작되는 곳이에요.\n돌다리를 건너면 시청 정류장이에요.', '동쪽 청계광장엔 길을 알려 주는 광장 안내소가 있어요.'], 0, hd - 0.5);
}
