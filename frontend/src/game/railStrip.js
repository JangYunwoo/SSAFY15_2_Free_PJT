// ============================================================
//  2호선 선로 녹지 띠: 포장 바닥(강남 도심 · 가산 단지 · 광장)을 지나는 선로 밑을 일정한 폭의 잔디 띠로
//  - 칸이 아니라 선로 중심선(샘플)까지 거리로 정해서 경계가 선로 곡선을 따라 매끈함
//  - 띠와 보도블록 사이엔 차도와 같은 크림색 연석 (roadSurface.js rCurb)
//  - 땅 그림 픽셀마다 거리를 구워 둠 → world.buildGround 가 포장 바닥 위에만 칠함 (잔디 · 길 · 차도는 그대로)
//  - 포장 칸 칠하기(paintDowntown · paintIndustrial)는 선로 밑도 포장으로 채우고, 빌딩 자리만 띠에서 띄움
// ============================================================
import { HX, HZ } from './mapConst.js';

export const STRIP_HW = 1.6;    // 녹지 띠 반폭 (칸) · 선로 바닥(±1.1) · 고가 기둥(±0.7)과 그 옆 덤불이 띠 안
export const STRIP_CURB = 0.2;  // 연석 폭 (칸) · 차도 연석(0.16)은 셰이더로 그리지만 이건 땅 그림(칸당 8픽셀)이라 조금 넓힘
export const STRIP_OUTER = STRIP_HW + STRIP_CURB; // 연석 바깥선
const Q = 64;                   // 구운 거리 단위: 1/Q 칸 (Uint8 → 4칸 남짓까지)

// 샘플 i → i+1 (닫힌 선) 마디들 · 한강 물 위 마디는 뺌
function segments(samples) {
  const out = [], n = samples.length;
  for (let i = 0; i < n; i++) { const a = samples[i], b = samples[(i + 1) % n]; if (!(a.han && b.han)) out.push([a, b]); }
  return out;
}
function segDist(x, z, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz;
  const t = L ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L)) : 0;
  return Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
}

// 땅 그림 픽셀(칸당 P개, W×H)마다 선로 중심선까지 거리 (1/Q 칸 · reach 밖은 255)
export function bakeTrackDistance(samples, W, H, P, reach = STRIP_OUTER + 0.25) {
  const out = new Uint8Array(W * H).fill(255);
  for (const [a, b] of segments(samples)) {
    const px0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach + HX) * P)), px1 = Math.min(W - 1, Math.ceil((Math.max(a.x, b.x) + reach + HX) * P));
    const py0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - reach + HZ) * P)), py1 = Math.min(H - 1, Math.ceil((Math.max(a.z, b.z) + reach + HZ) * P));
    for (let py = py0; py <= py1; py++) {
      const z = (py + 0.5) / P - HZ;
      for (let px = px0; px <= px1; px++) {
        const d = segDist((px + 0.5) / P - HX, z, a, b);
        if (d >= reach) continue;
        const q = Math.round(d * Q), i = py * W + px;
        if (q < out[i]) out[i] = q;
      }
    }
  }
  return { d: out, at: (i) => out[i] / Q };
}

// (x, z) 가 선로 중심선에서 r 칸 안인지 (3칸 묶음으로 가까운 마디만 봄)
export function stripNear(samples) {
  const B = 3, grid = new Map(), key = (i, j) => i * 100003 + j;
  for (const s of segments(samples)) {
    const [a, b] = s;
    for (const p of [a, b]) { const k = key(Math.floor(p.x / B), Math.floor(p.z / B)); if (!grid.has(k)) grid.set(k, new Set()); grid.get(k).add(s); }
  }
  return (x, z, r) => {
    const i0 = Math.floor(x / B), j0 = Math.floor(z / B), n = Math.ceil(r / B) + 1;
    for (let i = i0 - n; i <= i0 + n; i++) for (let j = j0 - n; j <= j0 + n; j++) for (const [a, b] of grid.get(key(i, j)) || []) if (segDist(x, z, a, b) < r) return true;
    return false;
  };
}

// 빌딩 바닥(가운데 x, z · 폭 w × 깊이 d)이 녹지 띠 · 연석에 걸치는지 (여유 gap)
export function lotOnStrip(near, x, z, w, d, gap = 0.2) {
  const r = STRIP_OUTER + gap;
  for (let dz = -d / 2; dz <= d / 2 + 1e-6; dz += Math.max(0.25, d / 4)) for (let dx = -w / 2; dx <= w / 2 + 1e-6; dx += Math.max(0.25, w / 4)) if (near(x + dx, z + dz, r)) return true;
  return false;
}
