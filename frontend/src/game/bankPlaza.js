// ============================================================
//  🏦 동글서울 은행 앞 "여의도 금융가 광장" (단정 · 대칭 · 고전풍)
//   문 앞 돌 포장 광장 + 가운데 산책길 · 길 양옆 대칭 화단(둥근 토피어리 · 꽃) · 검은 철제 가로등 두 줄
//   산책길 끝 포토 스팟: 받침 위 큰 엽전(냥) 조형물 · 문 양옆 은행 깃발
//   생활 소품: ATM 부스 · 빨간 우체통 · 줄 서기 로프 스탠드 · 광장 서쪽 끝에 세운 현금 수송차
//   둘레 덤불 울타리: 서 · 동 · 남쪽 + 건물 양옆 북쪽 모서리 (남쪽 가운데 입구만 비움) · 광장과 잔디 경계를 가림
//  자리는 은행 문(world.shopDoors.bank) 기준 · 앞(+z) = 남쪽. 소품은 Merger 한 덩어리 (gangwonBeach.js zone) · 충돌체만 따로
//  가로등은 world.gardenLamps (world.js 가로등과 같은 메시 · 밤에 켜짐)
// ============================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { zone } from './gangwonBeach.js';
import { leafBushGeometry, vcMat } from './city.js';
import { bloom, leafTuft, rng } from './flowerKit.js';

// 문 기준 칸 (앞 = +z 남쪽 · 건물 앞면은 z ≈ -1.8)
export const BANK_PLAZA = Object.freeze({
  //  노량진수산시장 골목(noryangjinStreet.js)과 앞 · 뒤 끝이 같은 줄 · 너비도 같음 (15.9) · 은행 문이 수산시장 문보다 1칸 남쪽
  pave: Object.freeze({ x0: -7.95, x1: 7.95, z0: -1.6, z1: 7.4 }), // 돌 포장 광장
  walk: 1.1,                                                  // 가운데 산책길 반폭
  statue: Object.freeze({ x: 0, z: 5.9, r: 0.95 }),           // 엽전 조형물 받침
  beds: Object.freeze([[-3.5, 1.6], [3.5, 1.6], [-3.5, 4.4], [3.5, 4.4]]), // 화단 가운데 (2.0 × 1.8)
  lamps: Object.freeze([[-1.7, 1.1], [1.7, 1.1], [-1.7, 3.9], [1.7, 3.9], [-7.2, 6.8], [7.2, 6.8]]),
  atm: Object.freeze({ x: 5.2, z: 3.0 }),
  mailbox: Object.freeze({ x: -5.2, z: 3.0 }),
  truck: Object.freeze({ x: -6.8, z: 3.6 }),                   // 넓힌 광장 서쪽 끝 · 우체통 옆에 세운 현금 수송차 (남쪽을 봄 · 덤불 울타리 안)
  //  덤불 울타리: 광장 테두리 바로 바깥에 줄지어 (덤불 가운데가 테두리에서 out 만큼 밖 · 잎이 테두리를 덮음)
  hedge: Object.freeze({ out: 0.3, step: 0.9, scale: 1.15, gate: 2.6, north: 5.9 }), // gate: 남쪽 입구 반폭 · north: 북쪽 모서리 덤불이 건물 쪽으로 들어오는 끝 (|x|)
});

/** 덤불 자리 [x, z, 줄 방향 ry] (문 기준) — 서 · 동쪽 줄 · 남쪽 줄(입구 비움) · 건물 양옆 북쪽 모서리 */
export function bankHedgeSpots() {
  const { x0, x1, z0, z1 } = BANK_PLAZA.pave, { out, step, gate, north } = BANK_PLAZA.hedge;
  const W = x0 - out, E = x1 + out, N = z0 - out + 0.15, S = z1 + out, spots = [];
  const line = (ax, az, bx, bz, ry) => {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step));
    for (let i = 0; i <= n; i++) spots.push([ax + (bx - ax) * i / n, az + (bz - az) * i / n, ry]);
  };
  line(W, N, W, S, Math.PI / 2); line(E, N, E, S, Math.PI / 2); // 서 · 동 (모서리 포함)
  for (const sx of [-1, 1]) {
    line(sx * (gate + step / 2), S, sx * (x1 + out - step), S, 0); // 남쪽 (모서리는 서 · 동 줄이 채움)
    line(sx * north, N, sx * (x1 + out - step), N, 0); // 북쪽 모서리 (건물 양옆)
  }
  return spots;
}

const STONE = '#efe4cc', STONE_DK = '#d8c9a8', STONE_LT = '#f8f1e1', CURB = '#cdbd9a';
const GOLD = '#e9b949', GOLD_DK = '#c08d2a', GOLD_LT = '#f6d77c', NAVY = '#2c3e77', NAVY_DK = '#22305e';
const HEDGE_DK = '#4c8545', SOIL = '#8a6346';
const RED = '#d9483b', RED_DK = '#b23a30', METAL = '#7b828c', BLACK = '#2b2b33', GLASS = '#a9d7ef';

const hash = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };

// 돌 포장: 바탕 판 · 테두리 · 가운데 산책길(밝은 돌) · 산책길 가로 줄눈
function paving(M) {
  const { x0, x1, z0, z1 } = BANK_PLAZA.pave, w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  M.box(w, 0.04, d, STONE, cx, 0.02, cz);
  for (const [bw, bd, bx, bz] of [[w, 0.22, cx, z1 - 0.11], [0.22, d, x0 + 0.11, cz], [0.22, d, x1 - 0.11, cz]]) M.box(bw, 0.06, bd, CURB, bx, 0.03, bz);
  const k = BANK_PLAZA.walk;
  M.box(k * 2, 0.05, d - 0.22, STONE_LT, 0, 0.025, cz - 0.11);
  for (let z = z0 + 0.6; z < z1 - 0.3; z += 0.6) M.box(k * 2, 0.055, 0.03, STONE_DK, 0, 0.028, z);
  for (const sx of [-k, k]) M.box(0.06, 0.06, d - 0.22, STONE_DK, sx, 0.03, cz - 0.11);
}

// 대칭 화단 (2.0 × 1.8): 돌 턱 · 흙 · 낮은 생울타리 · 가운데 작은 섬 나무(BED_TREE · world.treeList) · 둘레 꽃 (광화문광장 꽃밭과 같은 flowerKit 꽃)
//  화단마다 꽃 두 종류를 번갈아 (튤립 · 장미 · 히아신스 · 아네모네) · 사이사이 잎 무더기
export const BED_TREE = Object.freeze({ kind: 'pine', s: 0.3 });
const BED_FLOWERS = [['tulip', 'hyacinth'], ['rose', 'anemone'], ['rose', 'anemone'], ['tulip', 'hyacinth']];
function bed(M, x, z, i) {
  const w = 2.0, d = 1.8, soil = 0.24;
  M.box(w, 0.2, d, CURB, x, 0.1, z);
  M.box(w - 0.2, 0.06, d - 0.2, SOIL, x, 0.21, z);
  for (const [bw, bd, bx, bz] of [[w - 0.22, 0.22, x, z - d / 2 + 0.22], [w - 0.22, 0.22, x, z + d / 2 - 0.22], [0.22, d - 0.66, x - w / 2 + 0.22, z], [0.22, d - 0.66, x + w / 2 - 0.22, z]]) {
    M.box(bw, 0.26, bd, HEDGE_DK, bx, 0.36, bz);
  }
  const r = rng(31 + i * 7), kinds = BED_FLOWERS[i % BED_FLOWERS.length];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + i * 0.4, rx = Math.cos(a) * 0.56, rz = Math.sin(a) * 0.43;
    bloom(M, kinds[k % 2], x + rx, z + rz, 0.95 + r() * 0.15, r, soil, 0.7 + r() * 0.2);
    leafTuft(M, x + Math.cos(a + 0.3) * 0.36, soil, z + Math.sin(a + 0.3) * 0.26, 1.1, r, 4);
  }
}

// 엽전 조형물: 둥근 돌 받침 2단 · 세운 금화(가운데 네모 구멍 · 테두리 · 둘레 점 무늬) · 앞 동판
function coinStatue(M) {
  const { x, z, r } = BANK_PLAZA.statue;
  M.cyl(r, r + 0.05, 0.3, STONE_DK, x, 0.15, z, 24);
  M.cyl(r - 0.2, r - 0.15, 0.22, STONE, x, 0.41, z, 24);
  const cy = 1.32, R = 0.78;
  M.geom(new THREE.CylinderGeometry(R, R, 0.18, 36), GOLD, x, cy, z, 0, 1, 1, 1, Math.PI / 2);
  M.geom(new THREE.TorusGeometry(R - 0.03, 0.06, 8, 40), GOLD_DK, x, cy, z + 0.09);
  M.geom(new THREE.TorusGeometry(R - 0.03, 0.06, 8, 40), GOLD_DK, x, cy, z - 0.09);
  M.box(0.36, 0.36, 0.2, NAVY_DK, x, cy, z); // 가운데 네모 구멍 (짙은 남색 · 엽전처럼)
  for (const side of [0.1, -0.1]) {
    M.box(0.5, 0.06, 0.03, GOLD_DK, x, cy + 0.23, z + side); M.box(0.5, 0.06, 0.03, GOLD_DK, x, cy - 0.23, z + side);
    M.box(0.06, 0.5, 0.03, GOLD_DK, x + 0.23, cy, z + side); M.box(0.06, 0.5, 0.03, GOLD_DK, x - 0.23, cy, z + side);
    for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + (k / 4) * Math.PI * 2; M.sphere(0.06, GOLD_LT, x + Math.cos(a) * 0.5, cy + Math.sin(a) * 0.5, z + side * 1.05); } // 네 글자 자리 점
  }
  M.cyl(0.12, 0.16, 0.42, GOLD_DK, x, 0.72, z, 10); // 금화를 받치는 짧은 기둥
  M.box(0.62, 0.22, 0.04, '#8d6a3a', x, 0.42, z + r - 0.16); // 앞 동판
  M.box(0.46, 0.04, 0.045, GOLD_LT, x, 0.45, z + r - 0.15);
}

// 은행 깃발: 흰 깃대 · 금색 꼭지 · 바깥쪽으로 뻗은 팔에 남색 세로 깃발(정면 = 남쪽) · 금화 무늬
function flag(M, x, z, out) {
  M.cyl(0.05, 0.06, 3.3, '#f4efe4', x, 1.65, z, 8);
  M.sphere(0.09, GOLD, x, 3.35, z);
  M.box(0.9, 0.05, 0.05, METAL, x + out * 0.45, 3.05, z);
  M.box(0.82, 1.4, 0.04, NAVY, x + out * 0.47, 2.33, z);
  M.box(0.82, 0.08, 0.045, GOLD, x + out * 0.47, 1.66, z);
  M.geom(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 20), GOLD, x + out * 0.47, 2.5, z, 0, 1, 1, 1, Math.PI / 2);
  M.box(0.08, 0.08, 0.06, NAVY_DK, x + out * 0.47, 2.5, z);
}

// ATM 부스 (앞 = -x · 산책길 쪽): 남색 몸통 · 금색 띠 · 밝은 화면 · 키패드 · 카드 투입구 · 지붕 차양
function atm(M) {
  const { x, z } = BANK_PLAZA.atm;
  M.box(0.8, 1.7, 0.95, NAVY, x, 0.85, z);
  M.box(0.82, 0.12, 0.97, GOLD, x, 1.55, z);
  M.box(0.9, 0.06, 1.05, NAVY_DK, x - 0.05, 1.74, z);
  M.box(0.04, 0.42, 0.56, '#bfe8f7', x - 0.41, 1.15, z);
  M.box(0.06, 0.03, 0.6, '#ffffff', x - 0.42, 1.37, z);
  M.box(0.18, 0.05, 0.5, '#3d4d84', x - 0.48, 0.86, z);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M.box(0.04, 0.025, 0.08, '#dfe4f0', x - 0.44 - i * 0.05, 0.89, z - 0.12 + j * 0.12);
  M.box(0.03, 0.05, 0.22, GOLD_DK, x - 0.42, 1.02, z + 0.18);
}

// 빨간 우체통 (둥근 머리 · 투입구 · 다리)
function mailbox(M) {
  const { x, z } = BANK_PLAZA.mailbox;
  M.box(0.12, 0.35, 0.12, BLACK, x, 0.18, z);
  M.box(0.5, 0.62, 0.42, RED, x, 0.66, z);
  M.sphere(0.25, RED_DK, x, 0.97, z, 1, 0.5, 0.85);
  M.box(0.04, 0.04, 0.26, BLACK, x + 0.26, 0.82, z);
  M.box(0.03, 0.14, 0.2, '#ffffff', x + 0.255, 0.58, z);
}

// 줄 서기 로프 스탠드: 금색 기둥 셋 · 늘어진 빨간 로프 (문 서쪽)
function stanchions(M) {
  const posts = [[-1.55, 0.35], [-2.3, 0.35], [-3.05, 0.35]];
  for (const [x, z] of posts) { M.cyl(0.16, 0.18, 0.05, GOLD_DK, x, 0.03, z, 12); M.cyl(0.035, 0.035, 0.8, GOLD, x, 0.43, z, 8); M.sphere(0.06, GOLD_LT, x, 0.86, z); }
  for (let i = 0; i < posts.length - 1; i++) {
    const [ax, az] = posts[i], [bx] = posts[i + 1];
    for (let k = 0; k < 6; k++) { const t = (k + 0.5) / 6, y = 0.74 - Math.sin(Math.PI * t) * 0.1; M.box(0.14, 0.04, 0.04, '#b5233a', ax + (bx - ax) * t, y, az); }
  }
  return posts;
}

// 현금 수송차 (앞 = +z): 남색 상자 몸통 · 금색 띠 · 운전석 · 창 · 바퀴 · 경광등
function cashTruck(M) {
  const { x, z } = BANK_PLAZA.truck;
  M.box(1.5, 1.35, 2.2, NAVY, x, 1.0, z - 0.4);
  M.box(1.52, 0.14, 2.22, GOLD, x, 1.25, z - 0.4);
  M.box(1.46, 1.0, 1.0, '#34497f', x, 0.82, z + 1.15);
  M.box(1.3, 0.42, 0.04, GLASS, x, 1.05, z + 1.66);
  for (const sx of [-0.74, 0.74]) M.box(0.04, 0.36, 0.6, GLASS, x + sx, 1.05, z + 1.15);
  M.box(1.5, 0.3, 3.3, '#3a3a44', x, 0.3, z + 0.13);
  for (const sx of [-0.72, 0.72]) for (const dz of [-1.1, 1.15]) M.geom(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 14), BLACK, x + sx, 0.3, z + dz, 0, 1, 1, 1, 0, Math.PI / 2);
  M.box(0.3, 0.12, 0.2, '#ffcf5a', x, 1.74, z - 1.2);
  for (const sx of [-0.5, 0.5]) M.box(0.22, 0.12, 0.04, '#fff6d6', x + sx, 0.62, z + 1.66);
  M.geom(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 20), GOLD, x + 0.76, 1.0, z - 0.4, 0, 1, 1, 1, 0, Math.PI / 2);
}

/** 은행 앞 광장 (shops.js bank 가 문을 등록한 뒤 부름) · 돌려줌: { colliders, lamps } (테스트용) */
export function buildBankPlaza(world) {
  const door = world.shopDoors?.bank;
  if (!door) return null;
  const ox = door.x, oz = door.z;
  const Z = zone(world, ox, oz, 0, { bulbs: [], flames: [] });
  const M = Z.M, B = BANK_PLAZA;
  paving(M);
  B.beds.forEach(([x, z], i) => bed(M, x, z, i));
  // 화단 가운데 작은 섬 나무 (길가 나무와 같은 모델 · 자리를 정해 심어 garden: 광장 비움에 안 지워짐 · 충돌은 화단 상자가 막음)
  const trees = B.beds.map(([x, z], i) => ({ x: ox + x, z: oz + z, kind: BED_TREE.kind, s: BED_TREE.s, ry: i * 1.3, garden: true }));
  (world.treeList ||= []).push(...trees);
  coinStatue(M);
  for (const sx of [-1, 1]) flag(M, sx * 4.9, -1.15, sx);
  atm(M); mailbox(M);
  const posts = stanchions(M);
  cashTruck(M);
  Z.done();
  // 덤불 울타리 (city.js 잎 덤불 · 씨앗 셋을 번갈아 · 줄 방향으로 돌림)
  const hedge = bankHedgeSpots(), hs = B.hedge.scale, seeds = [3, 11, 21];
  const geos = hedge.map(([x, z, ry], i) => leafBushGeometry(seeds[i % 3]).clone().scale(hs, hs * (0.95 + hash(i, 2) * 0.15), hs).rotateY(ry + (hash(i, 5) - 0.5) * 0.6).translate(ox + x, 0, oz + z));
  const bush = new THREE.Mesh(mergeGeometries(geos), vcMat());
  bush.castShadow = true; bush.receiveShadow = true;
  world.scene.add(bush);
  geos.forEach((g) => g.dispose());

  const cols = [];
  const rect = (x0, x1, z0, z1) => { const c = { type: 'r', x0: ox + x0, x1: ox + x1, z0: oz + z0, z1: oz + z1 }; world.addCollider(c); cols.push(c); };
  const circ = (x, z, r) => { const c = { type: 'c', x: ox + x, z: oz + z, r }; world.addCollider(c); cols.push(c); };
  for (const [x, z] of B.beds) rect(x - 1.0, x + 1.0, z - 0.9, z + 0.9);
  circ(B.statue.x, B.statue.z, B.statue.r);
  for (const sx of [-1, 1]) circ(sx * 4.9, -1.15, 0.12);
  rect(B.atm.x - 0.45, B.atm.x + 0.45, B.atm.z - 0.5, B.atm.z + 0.5);
  rect(B.mailbox.x - 0.27, B.mailbox.x + 0.27, B.mailbox.z - 0.23, B.mailbox.z + 0.23);
  for (const [x, z] of posts) circ(x, z, 0.12);
  rect(B.truck.x - 0.8, B.truck.x + 0.8, B.truck.z - 1.55, B.truck.z + 1.8);
  // 덤불 울타리 (줄마다 한 상자 · 입구는 비움)
  {
    const { x0, x1, z0, z1 } = B.pave, { out, gate, north, step } = B.hedge, t = 0.45, N = z0 - out + 0.15, S = z1 + out;
    rect(x0 - out - t, x0 - out + t, N - t, S + t); rect(x1 + out - t, x1 + out + t, N - t, S + t);
    for (const sx of [-1, 1]) {
      const [a, b] = [sx * (gate + step / 2 - t), sx * (x1 + out)].sort((p, q) => p - q);
      rect(a, b, S - t, S + t);
      const [c, d] = [sx * (north - t), sx * (x1 + out)].sort((p, q) => p - q);
      rect(c, d, N - t, N + t);
    }
  }

  // 검은 철제 가로등 (world.js 가 다른 가로등과 같이 그림 · 밤에 켜짐)
  const lamps = B.lamps.map(([x, z]) => ({ x: ox + x, z: oz + z, kind: 'black', ry: 0 }));
  (world.gardenLamps ||= []).push(...lamps);

  // 광장 · 수송차 자리에 섬 나무 · 덤불 · 꽃이 흩뿌려지지 않게
  const { x0, x1, z0, z1 } = B.pave;
  for (let x = x0 - 0.5; x <= x1 + 1; x += 1) for (let z = z0 + 0.5; z <= z1 + 1.5; z += 1) { // 덤불 울타리 띠까지
    const c = { x: ox + x, z: oz + z, r: 1.0 };
    (world.propClear ||= []).push(c); (world.flowerClear ||= []).push(c); (world.viewClear ||= []).push(c);
  }
  return { origin: [ox, oz], colliders: cols, lamps, hedge, trees };
}
