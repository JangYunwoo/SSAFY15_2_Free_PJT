// 농부의마켓 분수 꽃 화단 배치 (부지 모델 단위 · 배율 1.5 전 · 분수 가운데 = 원점)
//  모양은 gyeongdongFlowerbed.js · 여기는 자리 · 높이 · 색만 (테스트가 같은 값을 봄)
//  구역 = 링(rIn ~ rOut) 중 십자 통로(|x|, |z| < path)를 뺀 네 조각 · 바깥부터 돌 경계석 → 잔디 테두리 → 봉긋한 흙
import { rng } from './rng.js';
import { WARE_SIZE as Z } from './gyeongdongWareSizes.js';
import { GYEONGDONG_MARKET_PLAN as P } from './gyeongdongMarketPlan.js';

const B = P.flowerbed;
export const BED_Y = Object.freeze({ paving: 0.03, grass: 0.084, soil: 0.088, mound: 0.09 }); // 흙 가장자리 → 가운데로 mound 만큼 봉긋
export const SOIL = Object.freeze({ rIn: B.rIn + 0.08, rOut: B.rOut - B.curb - B.grass, side: B.path + B.curb + B.grass }); // 분수 쪽은 잔디만 얇게
// 구역: 네 대각선 (qx, qz) · 시계 반대 방향 북동부터
export const QUADS = Object.freeze([[1, -1], [-1, -1], [-1, 1], [1, 1]]);

// 꽃: 송이 배율 k (노점 모델 크기 × k) · 줄기 길이 L (덤불 옆 가장 긴 쪽은 × 1.15, 통로 쪽은 × 0.6)
export const BED_FLOWERS = Object.freeze({
  tulip: { k: 2.0, L: 0.27 }, cosmos: { k: 1.8, L: 0.33 }, daisy: { k: 1.75, L: 0.24 }, hyacinth: { k: 1.35, L: 0.18 }, pompom: { k: 1.85, L: 0.24 },
});
// 색 무리 (같은 꽃 · 같은 색끼리): 섬 파스텔에 맞게 채도를 조금 낮춘 색 · 흰 꽃은 툰 그늘에서도 하얗게 보이게 밝기를 조금 올림 (세 번째 값)
export const BED_COMBOS = Object.freeze([
  ['tulip', '#ee8b52'], ['cosmos', '#d9574f'], ['cosmos', '#efc95a'], ['daisy', '#fbf8f1', 1.06],
  ['hyacinth', '#fbfaf8', 1.14], ['hyacinth', '#f7ecd2', 1.1], ['pompom', '#cc4a4c'],
]);

/** 구역 q 의 바깥 테두리까지 거리 (안 = +): 링 안 · 바깥 · 두 통로 쪽 중 가장 가까운 쪽. */
export function edgeDist(x, z, [qx, qz], rIn, rOut, side) {
  const r = Math.hypot(x, z);
  return Math.min(r - rIn, rOut - r, qx * x - side, qz * z - side);
}
export const soilDist = (x, z, q) => edgeDist(x, z, q, SOIL.rIn, SOIL.rOut, SOIL.side);
/** 이 자리가 들어 있는 구역 (통로 · 화단 밖이면 null). */
export function quadOf(x, z) { return QUADS.find((q) => edgeDist(x, z, q, B.rIn, B.rOut, B.path) > 0) || null; }
/** 화단 땅 높이: 흙 가운데로 봉긋 · 흙 밖(잔디 테두리)은 평평. */
export function bedGroundY(x, z) {
  const q = quadOf(x, z);
  if (!q) return BED_Y.paving;
  const d = soilDist(x, z, q);
  if (d <= 0) return BED_Y.grass;
  const t = Math.min(1, d / 0.42);
  return BED_Y.soil + BED_Y.mound * (1 - (1 - t) * (1 - t));
}

/**
 * 화단을 막는 충돌 상자 [x0, x1, z0, z1] (경계석까지 · 통로는 비움 · 분수 쪽 안은 분수 충돌이 막음).
 *  바깥 원이 완만한 쪽만 띠로 자름: 45° 안쪽은 z 띠(가로로 긴 상자), 바깥쪽은 x 띠 → 띠 가운데에서 잰 원 끝 오차 ≤ 띠 폭 / 2
 */
export function bedColliderRects(rows = 9) {
  const out = [], hp = B.path, R = B.rOut, top = R / Math.SQRT2;
  for (let i = 0; i < rows; i++) {
    const a = hp + ((top - hp) * i) / rows, b = hp + ((top - hp) * (i + 1)) / rows, o = Math.sqrt(R * R - ((a + b) / 2) ** 2);
    for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
      const [lo, hi] = s1 < 0 ? [-b, -a] : [a, b], [o0, o1] = s2 < 0 ? [-o, -hp] : [hp, o];
      out.push([o0, o1, lo, hi], [lo, hi, o0, o1]); // z 띠 · x 띠
    }
  }
  return out;
}

/** 분수 가장자리 앉는 자리 여덟: 통로 끝마다 둘 (통로 축에서 ±0.15 rad) · 밖(통로 쪽)을 봄. */
export function fountainSeatAngles() {
  const out = [];
  for (let k = 0; k < 4; k++) for (const s of [-1, 1]) out.push((k * Math.PI) / 2 + s * 0.15);
  return out;
}
/** 가로등 넷: 구역마다 바깥 대각선. */
export const bedLamps = () => QUADS.map(([qx, qz]) => [(qx * B.lampR) / Math.SQRT2, (qz * B.lampR) / Math.SQRT2]);

// 덤불 씨앗: 잎 덩어리만 (꽃 점이 달린 덤불은 뺌 · city.leafBushGeometry 와 같은 뽑기)
export const BUSH_SEEDS = Object.freeze(Array.from({ length: 40 }, (_, i) => i + 11).filter((s) => rng(s * 17 + 3)() >= 0.5).slice(0, 4));

/**
 * 화단 배치 (같은 씨앗이면 늘 같음).
 *  bushes: { q, x, z, r, y, seed, ry }
 *  flowers: { q, kind, color: [r, g, b], a: 줄기 아래 끝(흙 속), u: 줄기 방향, len, k: 송이 배율, ry, leaves: [{ t, yaw, s }] }
 */
export function flowerbedLayout(seed = 7) {
  const r = rng(seed), bushes = [], flowers = [];
  const rm = (SOIL.rIn + SOIL.rOut) / 2;
  QUADS.forEach((q, qi) => {
    const [qx, qz] = q, mid = Math.atan2(qz, qx);
    // 덤불 둘: 가운데 대각선 양옆 (하나는 조금 안쪽 · 하나는 조금 바깥쪽 · 크기도 조금 다르게)
    const qb = [[-0.26, -0.02, 0.33], [0.27, 0.03, 0.29]].map(([da, dr, br], j) => {
      const a = mid + (qi % 2 ? -da : da) + (r() - 0.5) * 0.06, rr = rm + dr, x = Math.cos(a) * rr, z = Math.sin(a) * rr, rad = br * (0.94 + r() * 0.12);
      return { q, x, z, r: rad, y: bedGroundY(x, z) - 0.03, seed: BUSH_SEEDS[(qi * 2 + j) % BUSH_SEEDS.length], ry: r() * Math.PI * 2 };
    });
    bushes.push(...qb);
    // 꽃 자리: 엇갈린 격자 (간격 SP) + 조금 흔듦 · 흙 안 · 덤불 밖
    const SP = 0.118, pts = [];
    for (let j = 0, zz = SP / 2; zz < SOIL.rOut; zz += SP * 0.866, j++) for (let xx = SP / 2 + (j % 2 ? SP / 2 : 0); xx < SOIL.rOut; xx += SP) {
      const x = qx * (xx + (r() - 0.5) * 0.05), z = qz * (zz + (r() - 0.5) * 0.05), d = soilDist(x, z, q);
      if (d < 0.035) continue;
      const db = Math.min(...qb.map((b) => Math.hypot(x - b.x, z - b.z) - b.r));
      if (db < 0.02) continue;
      pts.push({ x, z, d, db });
    }
    // 색 무리: 무리 씨앗 여덟 (가장 먼 점부터) → 가까운 씨앗 무리 (경계는 조금 흔들어 덩어리처럼)
    const seeds = [pts[(r() * pts.length) | 0]];
    while (seeds.length < 8) {
      let best = null, bd = -1;
      for (const p of pts) { const dd = Math.min(...seeds.map((s) => Math.hypot(p.x - s.x, p.z - s.z))); if (dd > bd) { bd = dd; best = p; } }
      seeds.push(best);
    }
    // 무리 색: 분수 둘레 각도 순서로 돌며 이웃 무리(가까운 두 씨앗)와 겹치지 않게
    seeds.sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));
    const pick = [];
    seeds.forEach((s, i) => {
      const near = seeds.map((o, j) => [j, Math.hypot(o.x - s.x, o.z - s.z)]).filter(([j]) => j !== i && j < i).sort((a, b) => a[1] - b[1]).slice(0, 3).map(([j]) => pick[j]);
      let c = (qi * 3 + i * 3) % BED_COMBOS.length;
      for (let n = 0; n < BED_COMBOS.length && (near.includes(c) || pick.filter((p) => p === c).length >= 2); n++) c = (c + 1) % BED_COMBOS.length;
      pick.push(c);
    });
    for (const p of pts) {
      let gi = 0, gd = Infinity;
      seeds.forEach((s, i) => { const dd = Math.hypot(p.x - s.x, p.z - s.z) + (r() - 0.5) * 0.08; if (dd < gd) { gd = dd; gi = i; } });
      const [kind, hex, gain = 1] = BED_COMBOS[pick[gi]], spec = BED_FLOWERS[kind];
      // 키: 덤불 쪽(가운데)은 크고 통로 · 테두리 쪽은 낮게
      const t = p.d / (p.d + Math.max(0, p.db) + 1e-3);
      const len = spec.L * (0.6 + 0.55 * t) * (0.9 + r() * 0.2);
      const tilt = 0.02 + r() * 0.08, ph = r() * Math.PI * 2;
      const u = [Math.sin(tilt) * Math.cos(ph), Math.cos(tilt), Math.sin(tilt) * Math.sin(ph)];
      const g = bedGroundY(p.x, p.z), sink = 0.03; // 줄기 아래 끝은 흙 속
      const n = parseInt(hex.slice(1), 16), j = (0.95 + r() * 0.08) * gain;
      const color = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map((v) => v * j);
      const leaves = [{ t: 0.1 + r() * 0.12, yaw: r() * Math.PI * 2, s: 0.85 + r() * 0.3 }];
      if (r() < 0.6) leaves.push({ t: 0.22 + r() * 0.16, yaw: leaves[0].yaw + Math.PI * (0.7 + r() * 0.6), s: 0.7 + r() * 0.3 });
      flowers.push({ q, kind, color, a: [p.x, g - sink, p.z], u, len: len + sink, k: spec.k * (0.9 + r() * 0.2), ry: r() * Math.PI * 2, leaves });
    }
  });
  return { bushes, flowers };
}

/** 송이 가운데: 줄기 끝에서 줄기 방향으로 송이 반지름 × lift (노점 꽃과 같은 약속). */
export function bloomCenter(f) {
  const R = Z.bloom[f.kind].r * f.k, L = f.len + R * Z.bloom[f.kind].lift;
  return [f.a[0] + f.u[0] * L, f.a[1] + f.u[1] * L, f.a[2] + f.u[2] * L];
}
