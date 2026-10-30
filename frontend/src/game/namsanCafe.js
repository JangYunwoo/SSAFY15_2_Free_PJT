// ============================================================
//  남산 숲속 카페 (용산구 · 옛 국립중앙박물관 자리) — landmarks.js namsan_cafe
//  좌표: 부지 가운데 기준 칸 (배율 1.0) · 남쪽(+z)이 입구 · 부지 12×7칸 (x −6..6, z −3.5..3.5)
//  뒤쪽(북, 남산 쪽)·양옆은 키 큰 소나무 숲 (부지 밖 빈 잔디까지) · 앞(남, 카메라 쪽)은 비워 입구 · 디딤돌 길이 보이게
// ============================================================
import * as THREE from 'three';
import { LANDMARKS } from './seoulMap.js';
import { awning, archSign, lantern } from './shopFront.js';

// 흰 벽 · 베이지 기둥 · 짙은 회색 지붕 · 흰 줄무늬 차양 (참고: 숲속 북카페)
const C = { white: '#f6f2ea', beige: '#e3d6bd', beigeDk: '#cbbd9f', plinth: '#d9d2c4', roof: '#5a5f68', roofDk: '#474b53', glassBlock: '#dcefee', window: '#ffe9b8' };
// 건물: 가운데 주문 창구 (조금 들어감) + 양쪽 날개 · 정면이 남쪽(+z)
export const CAFE = { front: -1.3, back: -3.4, wingW: 1.5, midW: 1.4, wallH: 1.75, base: 0.15 };
CAFE.w = CAFE.midW + CAFE.wingW * 2; CAFE.zc = (CAFE.front + CAFE.back) / 2; CAFE.d = CAFE.front - CAFE.back;

// 0..1 고른 난수 (자리마다 같은 값 → 늘 같은 숲)
const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };

// ---------- 숲 ----------
//  띠마다 엇갈린 격자(간격 step) + 자리 흔들기 · 크기 섞기 (뒤쪽 줄일수록 크게) · 일부는 비움 (빈터 느낌)
//  나무는 world.treeList (city.js buildTrees 가 'pine' 을 24칸 구역마다 인스턴싱) · 차도 · 다리 옆 나무는 world.finishTrees 가 치움
const FOREST = [
  { x0: -10.5, x1: 10.5, z0: -12.5, z1: -4.0, step: 1.65, s0: 0.95, s1: 1.4, gap: 0.12 }, // 뒤 (남산 비탈 쪽)
  { x0: -13.0, x1: -6.6, z0: -3.6, z1: 2.4, step: 1.6, s0: 0.85, s1: 1.2, gap: 0.1 },     // 서쪽
  { x0: 6.6, x1: 10.8, z0: -3.6, z1: 2.4, step: 1.6, s0: 0.85, s1: 1.2, gap: 0.1 },       // 동쪽
];
// 부지 안 울타리 밖 띠 (x ±4.9..6 · 건물 옆 뒤쪽만): 작은 소나무가 울타리 너머로 숲을 이어 줌
const INNER_PINES = [[-5.45, -3.0, 0.72], [-5.55, -1.45, 0.62], [5.5, -3.05, 0.7], [5.45, -1.5, 0.64]];

function plantForest({ l, tree }) {
  // 다른 랜드마크 부지(남산 등) 안은 비움 (그 부지가 옮겨 와도 겹치지 않게)
  const others = LANDMARKS.filter((o) => o.id !== l.id);
  const free = (x, z) => others.every((o) => Math.abs(l.x + x - o.x) > o.hw + 0.6 || Math.abs(l.z + z - o.z) > o.hd + 0.6);
  let n = 0;
  for (const [bi, b] of FOREST.entries()) {
    for (let row = 0, z = b.z0; z <= b.z1; row++, z += b.step * 0.87) {
      for (let x = b.x0 + (row % 2 ? b.step / 2 : 0); x <= b.x1; x += b.step) {
        const r1 = hash(x + bi * 31, z), r2 = hash(z - bi * 17, x);
        if (r1 < b.gap) continue;
        const px = x + (r1 - 0.5) * b.step * 0.55, pz = z + (r2 - 0.5) * b.step * 0.5;
        if (!free(px, pz)) continue;
        const back = (b.z1 - pz) / Math.max(1, b.z1 - b.z0); // 0 = 빈터 쪽 · 1 = 숲 안쪽
        tree(px, pz, 'pine', b.s0 + (b.s1 - b.s0) * (0.45 * back + 0.55 * hash(px, pz + 3)));
        n++;
      }
    }
  }
  for (const [x, z, ts] of INNER_PINES) { tree(x, z, 'pine', ts); n++; }
  return n;
}

// ---------- 카페 건물 ----------
// 모임지붕 (밑면 1×1 · 높이 1 → geom 배율로 w·h·d)
let HIP;
const hipRoof = (M, w, h, d, col, x, y, z) => M.geom(HIP ||= new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).toNonIndexed(), col, x, y + h / 2, z, 0, w, h, d);

function buildCafeHouse({ M, add, col }) {
  const { front: F, back: Bk, wingW, midW, wallH, base, w, zc, d } = CAFE, top = base + wallH, mid = F - 0.15; // 가운데 칸 정면 (날개보다 들어감)
  M.box(w + 0.3, base, d + 0.3, C.plinth, 0, base / 2, zc); // 기단
  // 양쪽 날개: 흰 벽 · 베이지 기둥 · 유리 블록 창 (3×3, 밤에 불) · 아래 벽판
  for (const sx of [-1, 1]) {
    const cx = sx * (midW + wingW) / 2;
    M.box(wingW, wallH, d, C.white, cx, base + wallH / 2, zc);
    M.box(wingW + 0.04, 0.45, d + 0.04, C.beige, cx, base + 0.225, zc); // 아래 벽판
    for (const ex of [-1, 1]) M.box(0.14, wallH, 0.14, C.beige, cx + ex * (wingW / 2 - 0.05), base + wallH / 2, F + 0.02); // 정면 모서리 기둥
    M.box(wingW + 0.1, 0.12, 0.14, C.beige, cx, top - 0.06, F + 0.03); // 위 테
    M.box(1.0, 0.86, 0.06, C.beige, cx, base + 1.08, F + 0.02); // 창틀
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M.pane(0.26, 0.22, 0.04, C.glassBlock, cx + (i - 1) * 0.3, base + 0.82 + j * 0.26, F + 0.05);
    M.box(1.08, 0.06, 0.16, C.beige, cx, base + 0.62, F + 0.08); // 창턱
    for (let j = 0; j < 2; j++) M.pane(0.5, 0.5, 0.04, C.glassBlock, sx * (w / 2 + 0.01), base + 1.05, zc + (j - 0.5) * 0.9, Math.PI / 2); // 옆 창
    hipRoof(M, wingW + 0.3, 0.75, d + 0.3, C.roof, cx, top, zc);
    M.box(wingW + 0.34, 0.08, d + 0.34, C.roofDk, cx, top + 0.02, zc); // 처마 테
    lantern(M, { x: cx - sx * (wingW / 2 - 0.05), y: base + 1.35, z: F + 0.2 }); // 창구 양옆 벽등 (밤에 불)
  }
  // 가운데 주문 창구: 베이지 벽 · 큰 창(밤에 불) · 창턱 선반 · 흰 줄무늬 차양 · 위에 '카페' 간판
  M.box(midW, wallH, d - 0.15, C.beige, 0, base + wallH / 2, zc - 0.075);
  M.box(midW - 0.1, 0.5, 0.05, C.beigeDk, 0, base + 0.3, mid + 0.01); // 아래 벽판
  M.box(1.18, 0.78, 0.06, C.white, 0, base + 1.12, mid + 0.02); // 창틀
  M.pane(1.04, 0.64, 0.04, C.window, 0, base + 1.12, mid + 0.05);
  M.box(1.3, 0.06, 0.34, C.white, 0, base + 0.74, mid + 0.17); // 창턱 선반 (주문 받는 곳)
  for (const ex of [-0.35, 0.35]) M.box(0.06, 0.2, 0.06, C.beigeDk, ex, base + 0.62, mid + 0.28); // 선반 받침
  M.cyl(0.05, 0.04, 0.08, '#ffffff', -0.3, base + 0.81, mid + 0.2, 10); M.cyl(0.05, 0.04, 0.08, '#ffffff', -0.16, base + 0.81, mid + 0.2, 10); // 컵 둘
  M.box(0.16, 0.12, 0.12, '#55504a', 0.32, base + 0.83, mid + 0.18); // 계산대 단말기
  awning(M, add, { x: 0, top: top - 0.05, zWall: mid + 0.03, w: midW + 0.1, depth: 0.62, colors: ['#ffffff', '#e2dacb'] });
  hipRoof(M, midW + 0.4, 1.05, d + 0.1, C.roof, 0, top, zc - 0.2);
  M.box(midW + 0.2, 0.08, 0.2, C.roofDk, 0, top + 0.02, mid + 0.05);
  archSign(add, '카페', { w: 0.95, h: 0.46, x: 0, y: top + 0.08, z: mid + 0.22, bg: '#fbf8f1', fg: '#4a4f58', rim: '#8a8f96' });
  col(-w / 2 - 0.15, w / 2 + 0.15, Bk - 0.15, F + 0.12);
}

export function buildNamsanCafe(ctx) {
  const { sign, world, l } = ctx;
  // 입구 앞 잔디 띠 (부지 남쪽 끝 ~ 차도): 흩어 심는 나무 · 길가 벤치 · 덤불을 비워 테라스 입구가 보이게
  for (let x = -5; x <= 5; x += 1.25) { const c = { x: l.x + x, z: l.z + 4.0, r: 1.0 }; (world.viewClear ||= []).push(c); (world.propClear ||= []).push(c); }
  plantForest(ctx);
  buildCafeHouse(ctx);
  sign('남산 카페', '남산 카페 (용산구)', ['남산 아래 소나무 숲속의 작은 카페예요.\n테라스에 앉아 쉬어 가요.'], 0, 3.4);
}
