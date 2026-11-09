// ============================================================
//  강원 아일랜드 리조트 수영장 (카지노 서쪽 · 앞(+z)이 서쪽 바다 · 해안과 나란히)
//  - 따뜻한 나무 판자 데크 위 직사각형 수영장: 베이지 사각 타일 테두리 · 맑은 물 (흰 줄 없이 은은한 물빛만)
//    한쪽 끝 물속 계단 (물 폭 전체에 걸친 밝은 띠 세 단) · 밤엔 물속 조명
//  - 뒤(카지노 쪽) 줄: 흰 기둥에 덩굴 · 노란 꽃이 얹힌 퍼걸러 둘 아래 줄무늬 선베드 넷 + 등나무 협탁 (과일 · 음료)
//  - 앞(바다 쪽) 줄: 선베드 둘 + 통나무 협탁 (코코넛 · 칵테일) · 비치볼 · 낮은 흰 울타리 (가운데 트임)
//  - 물엔 플라밍고 튜브 · 분홍 튜브 · 물에 뜬 플루메리아 꽃이 둥둥
//  - 물 둘레 충돌(pool: true)은 수영복을 입은 내 캐릭터만 지나감 (engine.js) · 물가에서 E → 수영복이면 물속으로
//    수영복이 있는데 안 입었으면 자동으로 갈아입고 들어감 (수영장 데크를 벗어나면 원래 옷) · 없으면 "수영복이 필요해요"
//  - 물속에선 허리까지 잠김 (poolSink · 보내는 높이라 다른 주민 화면도 같음) · 천천히 걸음
// ============================================================
import * as THREE from 'three';
import { toonMat, U } from './toon.js';
import { GANGWON_ISLAND } from './seoulMap.js';
import { zone, lounger, LOUNGER_STRIPE, tikiTorch, plant, coconutDrink } from './gangwonBeach.js';

const { x: IX, z: IZ } = GANGWON_ISLAND;
// 데크 가운데 · 크기 / 물 (데크 안 · 그룹 좌표 기준 반폭)
export const GANGWON_POOL = { x: IX - 26, z: IZ - 5, deckW: 19, deckD: 14, water: { hw: 6.5, hd: 3.2, dz: 0.8 } };
export const POOL_WATER_Y = 0.2;      // 수면 높이 (테두리 윗면 0.28 바로 아래)
export const POOL_NEED_SWIMSUIT = '수영복이 필요해요. 성수 옷가게 수영복 칸에서 살 수 있어요';
export const POOL_DEPTH = 0.25;        // 물 한가운데서 잠기는 깊이 (다리 · 엉덩이가 물속 · 배부터 위는 물 위 · 머리가 큰 캐릭터라 얕게)
export const POOL_SWIM_SPEED = 0.6;   // 물속 걷기 빠르기
export const POOL_AREA_R = 13;        // 수영장 데크 (이 밖으로 나가면 자동으로 입은 수영복을 되돌림)
// 수영장은 앞(+z)이 서쪽 바다를 보게 돌려 놓음 (POOL_RY) → 물의 긴 변(hw)이 남북 · 짧은 변(hd)이 동서
export const POOL_RY = -Math.PI / 2;
export const inPoolWater = (x, z) => {
  const { x: cx, z: cz, water: w } = GANGWON_POOL;
  return Math.abs(z - cz) < w.hw && Math.abs(x - (cx - w.dz)) < w.hd;
};
// 물 안쪽으로 들어온 거리 (물 밖 = 0 이하) → 잠기는 높이: 가장자리 0.8 동안 서서히 · 그 안은 POOL_DEPTH
export function poolSink(x, z) {
  const { x: cx, z: cz, water: w } = GANGWON_POOL;
  const d = Math.min(w.hw - Math.abs(z - cz), w.hd - Math.abs(x - (cx - w.dz)));
  return d <= 0 ? 0 : -POOL_DEPTH * Math.min(1, d / 0.8);
}
// 물 + 테두리 안쪽 (pool 충돌 범위와 같음): 여기 서 있으면 수영복을 벗었어도 걸어 나갈 수 있게
export const inPoolEdge = (x, z) => {
  const { x: cx, z: cz, water: w } = GANGWON_POOL;
  return Math.abs(z - cz) < w.hw + 0.2 && Math.abs(x - (cx - w.dz)) < w.hd + 0.2;
};
export const nearPool = (x, z) => Math.hypot(x - GANGWON_POOL.x, z - GANGWON_POOL.z) < POOL_AREA_R;
// 물가 (x, z) 에서 들어갈 자리: 물 안쪽으로 1.2 들어온 가장 가까운 점
export function poolEntrySpot(x, z) {
  const { x: cx, z: cz, water: w } = GANGWON_POOL, mx = cx - w.dz;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  return { x: clamp(x, mx - w.hd + 1.2, mx + w.hd - 1.2), z: clamp(z, cz - w.hw + 1.2, cz + w.hw - 1.2) };
}

const DECK = ['#e9c995', '#e2bf88', '#edd1a2', '#dcb67e'], TILE = '#efe0bf', TILE_DK = '#e2cfa8', PILLAR = '#f6f1e6';
const RNG = (i, k = 0) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };

// 맑은 물: 하늘색 바탕에 부드러운 밝은 물빛 얼룩만 (줄 · 그물 없음) — 천천히 흐르게 offset
function poolTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 256, 256); gr.addColorStop(0, '#5cc9ee'); gr.addColorStop(1, '#3fb3e3');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  for (let k = 0; k < 40; k++) {
    const x = RNG(k, 1) * 256, y = RNG(k, 2) * 256, r = 10 + RNG(k, 3) * 26;
    for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {
      const rg = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      rg.addColorStop(0, 'rgba(210,245,255,0.35)'); rg.addColorStop(1, 'rgba(210,245,255,0)');
      g.fillStyle = rg; g.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r);
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// 따뜻한 나무 판자 데크 (긴 판자가 x 방향 · 이음매가 엇갈림)
function woodDeck(M, w, d) {
  const n = Math.round(d / 0.36);
  for (let i = 0; i < n; i++) {
    const lz = -d / 2 + (i + 0.5) * (d / n), cut = -w / 2 + (0.25 + 0.5 * RNG(i, 4)) * w;
    M.box(cut + w / 2 - 0.03, 0.07, d / n - 0.04, DECK[i % 4], (-w / 2 + cut) / 2, 0.035, lz);
    M.box(w / 2 - cut - 0.03, 0.07, d / n - 0.04, DECK[(i + 2) % 4], (cut + w / 2) / 2, 0.035, lz);
  }
}
// 흰 기둥 퍼걸러 + 덩굴 지붕 (노란 꽃 · 늘어진 잎 · 매달린 작은 등)
function pergola(Z, x, z, w, d) {
  const M = Z.M, H = 2.7;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const px = x + sx * w / 2, pz = z + sz * d / 2;
    M.box(0.26, H, 0.26, PILLAR, px, H / 2, pz); M.box(0.34, 0.14, 0.34, '#e8e1d2', px, 0.07, pz); M.box(0.34, 0.12, 0.34, '#e8e1d2', px, H - 0.06, pz);
    Z.col(px, pz, 0.2);
  }
  for (const sz of [-1, 1]) M.box(w + 0.5, 0.16, 0.16, PILLAR, x, H + 0.08, z + sz * d / 2);
  for (let i = 0; i <= 5; i++) M.box(0.1, 0.1, d + 0.4, '#efe8da', x - w / 2 + (i / 5) * w, H + 0.2, z);
  for (let k = 0; k < 46; k++) { // 덩굴
    const lx = x + (RNG(k, 7) - 0.5) * (w + 0.4), lz = z + (RNG(k, 8) - 0.5) * (d + 0.3), r = 0.22 + RNG(k, 9) * 0.16;
    M.sphere(r, ['#6a9a4a', '#7aa858', '#5d8d42'][k % 3], lx, H + 0.32 + RNG(k, 10) * 0.14, lz, 1.3, 0.7, 1.3);
    if (k % 3 === 0) M.sphere(0.06, '#f4d35a', lx + 0.08, H + 0.52, lz);
  }
  for (let k = 0; k < 10; k++) { // 늘어진 잎
    const lx = x + (RNG(k, 11) - 0.5) * w, lz = z + (k % 2 ? 1 : -1) * (d / 2 + 0.05);
    M.sphere(0.14, '#6a9a4a', lx, H - 0.15 - RNG(k, 12) * 0.35, lz, 0.8, 1.6, 0.6);
  }
  for (const sx of [-0.25, 0.25]) { const lx = x + sx * w; M.cyl(0.006, 0.006, 0.4, '#ffffff', lx, H - 0.15, z, 4); M.cyl(0.06, 0.05, 0.14, '#fff6dc', lx, H - 0.4, z, 8); Z.bulb(lx, H - 0.4, z, '#fff1c4'); }
}
// 등나무 협탁 (둥근 상판 · 아래 바구니) — 위에 물건
function wickerTable(M, x, z) { M.cyl(0.32, 0.3, 0.06, '#d8b07a', x, 0.55, z, 14); M.cyl(0.26, 0.24, 0.5, '#c79a62', x, 0.26, z, 12); for (let i = 0; i < 4; i++) M.cyl(0.265, 0.265, 0.02, '#a87a48', x, 0.1 + i * 0.12, z, 12); }
const stumpTable = (M, x, z) => { M.cyl(0.24, 0.26, 0.42, '#e8d3a8', x, 0.21, z, 14); M.cyl(0.23, 0.23, 0.02, '#f2e3c2', x, 0.425, z, 14); };
const cocktail = (M, x, y, z) => { M.cyl(0.06, 0.03, 0.16, '#ff9a7a', x, y + 0.08, z, 10); M.sphere(0.04, '#ffd166', x - 0.05, y + 0.17, z); M.cyl(0.006, 0.006, 0.16, '#3fbf6a', x + 0.03, y + 0.2, z, 4); };
const fruits = (M, x, y, z) => { M.cyl(0.18, 0.12, 0.08, '#c99a63', x, y + 0.04, z, 12); for (const [dx, dz, c] of [[-0.06, 0, '#9fd04a'], [0.06, 0.03, '#f2a85a'], [0, -0.06, '#e2453b'], [0.02, 0.07, '#f7d24a']]) M.sphere(0.07, c, x + dx, y + 0.12, z + dz); };
function beachBall(M, x, z) { const cols = ['#e94d4d', '#ffffff', '#e94d4d', '#ffffff', '#3f8fe0', '#ffffff']; cols.forEach((c, i) => M.geom(new THREE.SphereGeometry(0.28, 12, 8, (i / 6) * Math.PI * 2, Math.PI / 3).toNonIndexed(), c, x, 0.28, z)); }
function picket(Z, x0, x1, z) {
  const M = Z.M;
  for (let x = x0; x <= x1 + 1e-6; x += 0.22) { M.box(0.14, 0.62, 0.05, '#f7f3ea', x, 0.31, z); M.geom(new THREE.ConeGeometry(0.1, 0.12, 4).rotateY(Math.PI / 4).toNonIndexed(), '#f7f3ea', x, 0.68, z, 0, 1, 1, 0.35); }
  for (const y of [0.2, 0.48]) M.box(x1 - x0 + 0.1, 0.06, 0.04, '#ebe5d8', (x0 + x1) / 2, y, z - 0.04);
  const a = Z.at(x0, z), b = Z.at(x1, z);
  Z.world.addCollider({ type: 'r', x0: Math.min(a[0], b[0]) - 0.1, x1: Math.max(a[0], b[0]) + 0.1, z0: Math.min(a[1], b[1]) - 0.1, z1: Math.max(a[1], b[1]) + 0.1 });
}

export function buildGangwonPool(world, lights) {
  const P = GANGWON_POOL, W = P.water, Z = zone(world, P.x, P.z, POOL_RY, lights), M = Z.M;
  Z.world = world;
  world.swimSink = poolSink; // 걷는 높이에 더함 (engine.js · 물속이면 허리까지 잠김)
  woodDeck(M, P.deckW, P.deckD);
  // 수영장: 베이지 사각 타일 테두리 (두 줄) + 안쪽 벽
  const wz = W.dz, T = 0.5;
  for (let ring = 0; ring < 2; ring++) {
    const hx = W.hw + T * (ring + 0.5), hz = W.hd + T * (ring + 0.5);
    for (let x = -hx; x <= hx + 1e-6; x += T) for (const sz of [-1, 1]) M.box(T - 0.04, 0.28 - ring * 0.18, T - 0.04, (Math.round((x + hx) / T) + ring) % 2 ? TILE : TILE_DK, x, (0.28 - ring * 0.18) / 2, wz + sz * hz);
    for (let z = -hz + T; z <= hz - T + 1e-6; z += T) for (const sx of [-1, 1]) M.box(T - 0.04, 0.28 - ring * 0.18, T - 0.04, (Math.round((z + hz) / T) + ring) % 2 ? TILE : TILE_DK, sx * hx, (0.28 - ring * 0.18) / 2, wz + z);
  }
  M.box(2 * W.hw, 0.02, 2 * W.hd, '#3aa6d6', 0, 0.09, wz); // 물 밑 (짙은 하늘색)
  // 물속 계단: 북쪽 끝 (+x) 물 폭 전체에 걸친 밝은 띠 세 단 (참고 이미지처럼)
  for (let k = 0; k < 3; k++) { M.box(0.55, 0.04, 2 * W.hd - 0.02, ['#bfeaf7', '#a6e0f3', '#8fd5ef'][k], W.hw - 0.3 - k * 0.6, POOL_WATER_Y - 0.03 - k * 0.04, wz); M.box(0.04, 0.041, 2 * W.hd - 0.02, '#e6f8ff', W.hw - 0.56 - k * 0.6, POOL_WATER_Y - 0.02 - k * 0.04, wz); }
  // 물: 잘게 나눈 판 (지평선 휨에 처지지 않게) · 은은한 물빛이 천천히 흐름 · 밤엔 물속 조명
  const tex = poolTexture(); tex.repeat.set(W.hw / 3, W.hd / 3);
  const waterMat = toonMat({ map: tex, transparent: true, opacity: 0.86, emissive: '#3fd6ff', emissiveIntensity: 0 });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(2 * W.hw, 2 * W.hd, 26, 13).rotateX(-Math.PI / 2), waterMat);
  { const [x, z] = Z.at(0, wz); water.position.set(x, POOL_WATER_Y, z); } water.rotation.y = POOL_RY; water.receiveShadow = true; world.scene.add(water);
  for (const lx of [-4.5, -1.5, 1.5, 4.5]) { const [x, z] = Z.at(lx, wz); world.glowSpots?.push([x, 0.25, z, 2.4, '#7fe3ff', [x, z]]); }
  // 물에 못 들어가게 (물 + 테두리 안쪽 절반) — 수영복을 입은 내 캐릭터만 지나감 (collision.js swimmer)
  { const [x, z] = Z.at(0, wz); world.addCollider({ type: 'r', x0: x - W.hd - 0.2, x1: x + W.hd + 0.2, z0: z - W.hw - 0.2, z1: z + W.hw + 0.2, pool: true }); }
  for (const [lx, lz] of [[0, wz - W.hd - 0.8], [0, wz + W.hd + 0.8], [-W.hw - 0.8, wz], [W.hw + 0.8, wz]]) {
    const [x, z] = Z.at(lx, lz);
    world.interactables.push({ x, z, r: 1.6, label: '🏊 수영장 들어가기', kind: 'pool' });
  }
  // 뒤(카지노 쪽) 줄: 퍼걸러 둘 아래 줄무늬 선베드 넷 (수영장을 봄) + 등나무 협탁
  const BZ = -4.9;
  for (const [cx, k] of [[-4.6, 0], [4.6, 1]]) {
    pergola(Z, cx, BZ, 3.4, 2.6);
    for (const lx of [cx - 0.85, cx + 0.85]) {
      lounger(M, lx, BZ, 0, LOUNGER_STRIPE); Z.col(lx, BZ - 0.45, 0.36); Z.col(lx, BZ + 0.25, 0.36);
      Z.seat(lx, BZ + 0.1, 0, 0.37, [0], { label: '선베드에 눕기', lie: true });
    }
    const tx = cx + (k ? 2.6 : -2.6); wickerTable(M, tx, BZ); Z.col(tx, BZ, 0.35);
    if (k) cocktail(M, tx, 0.58, BZ); else fruits(M, tx, 0.58, BZ);
  }
  plant(M, 0, BZ - 0.6); plant(M, -0.8, BZ - 0.4); Z.col(-0.4, BZ - 0.5, 0.45);
  // 앞(바다 쪽) 줄: 선베드 둘 + 통나무 협탁 · 비치볼 · 낮은 흰 울타리 (가운데 트임)
  const FZ = 5.9;
  for (const lx of [-3.2, 3.2]) {
    lounger(M, lx, FZ, Math.PI, LOUNGER_STRIPE); Z.col(lx, FZ + 0.45, 0.36); Z.col(lx, FZ - 0.25, 0.36);
    Z.seat(lx, FZ - 0.1, Math.PI, 0.37, [0], { label: '선베드에 눕기', lie: true });
  }
  stumpTable(M, -4.6, FZ); coconutDrink(M, -4.6, 0.43, FZ); Z.col(-4.6, FZ, 0.3);
  stumpTable(M, 4.6, FZ); cocktail(M, 4.6, 0.43, FZ); Z.col(4.6, FZ, 0.3);
  beachBall(M, 7.6, 4.4); Z.col(7.6, 4.4, 0.3);
  picket(Z, -P.deckW / 2 + 0.2, -1.6, P.deckD / 2 - 0.1); picket(Z, 1.6, P.deckW / 2 - 0.2, P.deckD / 2 - 0.1);
  for (const [lx, lz] of [[-P.deckW / 2 + 0.4, -P.deckD / 2 + 0.4], [P.deckW / 2 - 0.4, -P.deckD / 2 + 0.4]]) { tikiTorch(Z, lx, lz); Z.col(lx, lz, 0.15); }
  Z.done();

  // 물에 뜬 튜브 · 플라밍고 · 플루메리아 (천천히 둥둥 · 흔들림)
  const flamMat = toonMat('#ffa3b8'), beak = toonMat('#3a3030');
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.15, 10, 20).rotateX(Math.PI / 2), toonMat('#ff8fb1'));
  const flamingo = new THREE.Group();
  flamingo.add(new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.18, 10, 22).rotateX(Math.PI / 2), flamMat));
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.75, 8), flamMat); neck.position.set(0.42, 0.42, 0); neck.rotation.z = -0.15; flamingo.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), flamMat); head.position.set(0.5, 0.82, 0); flamingo.add(head);
  const bill = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.17, 6).rotateZ(-Math.PI / 2), beak); bill.position.set(0.66, 0.78, 0); flamingo.add(bill);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.3, 6).rotateZ(Math.PI / 2.4), flamMat); tail.position.set(-0.5, 0.18, 0); flamingo.add(tail);
  const plumeria = () => { const g = new THREE.Group(); for (let i = 0; i < 5; i++) { const p = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), toonMat('#fffaf0')); p.scale.set(1, 0.25, 0.55); const a = (i / 5) * Math.PI * 2; p.position.set(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08); p.rotation.y = -a; g.add(p); } const c = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), toonMat('#ffd84a')); c.position.y = 0.02; g.add(c); return g; };
  const floats = [[ring, -3.2, -0.8, 0], [flamingo, 1.6, 0.6, 1.7], [plumeria(), 3.8, 1.8, 3.1], [plumeria(), 4.4, 1.2, 4.2], [plumeria(), -1.0, 2.0, 5.3]];
  for (const [m] of floats) world.scene.add(m);
  world.landmarkTicks ||= [];
  world.landmarkTicks.push((dt, t, player) => {
    if (player && Math.hypot(player.x - P.x, player.z - P.z) > 70) return;
    tex.offset.set((t * 0.012) % 1, (t * 0.008) % 1);
    const k = THREE.MathUtils.smoothstep(U.uDusk.value, 0.25, 0.75);
    waterMat.emissiveIntensity = 0.55 * k;
    for (const [m, ox, oz, ph] of floats) {
      const [x, z] = Z.at(ox + 0.6 * Math.sin(t * 0.13 + ph), wz + oz + 0.4 * Math.cos(t * 0.11 + ph));
      m.position.set(x, POOL_WATER_Y + 0.05 + 0.03 * Math.sin(t * 1.4 + ph), z);
      m.rotation.set(0.06 * Math.sin(t * 1.2 + ph), t * 0.08 + ph, 0.06 * Math.cos(t * 1.1 + ph));
    }
  });
}
