// ============================================================
//  땅 높이 (언덕) — 순수 데이터 (three 없이, node --test 로 검사)
//  - 서울섬은 평지(칸·부지·도로·길찾기는 전부 2D)이고, 높이는 이 층만 따로 얹음 → 칸 데이터·도로망·골든은 그대로
//  - 언덕: 남산(N서울타워 대지) · 북악산(팔각정 대지) — 꼭대기 대지는 평평, 둘레는 코사인 비탈로 0까지
//  - 평지로 지킬 곳(물·다리·2호선 선로·역·트램·다른 랜드마크 부지·부동산 필지·주거 건물): 높이 ≤ MAX_SLOPE × (거리 − FLAT_PAD)
//    → 지킬 곳 바로 옆은 0, 거기서 멀어질수록 비탈 기울기 이하로만 올라감 (깎인 자리도 절벽이 안 생김)
//  - 2칸 격자 꼭짓점 높이로 미리 구움 → heightAt 은 땅 그림(PlaneGeometry 2칸 분할)과 같은 삼각형으로 보간 (발이 그린 땅에 딱 붙음)
// ============================================================
import { NX, NZ, HX, HZ, T } from './mapConst.js';
import { PROPERTY_LOTS, propertyLotBounds } from '../data/propertyLots.js';
import { RESIDENCES, residenceLotBounds } from '../data/residences.js';

export const MAX_SLOPE = 0.55, FLAT_PAD = 0.25; // 지킬 곳에서 FLAT_PAD 칸까지 높이 0 · 그 뒤로 칸당 MAX_SLOPE 까지
// 언덕: 랜드마크 가운데에 꼭대기 대지(반폭 px·pz, 평평) · 대지 밖 ramp 칸 동안 코사인으로 0까지 · 높이 h (칸)
//  비탈 가장 가파른 곳 = π/2 · h / ramp (남산 0.56 · 북악산 0.38 — 걸어서·차로 오르내림) · 남산은 북서쪽 숭례문(평지) 때문에 3.4 가 기단이 평평한 한도 · 평지 지킴 쪽은 MAX_SLOPE
export const HILLS = [
  { id: 'namsan', h: 3.4, px: 2.8, pz: 2.8, ramp: 9.5 }, // N서울타워 · 자물쇠 울타리 · 자물쇠 찾기 입구가 대지 위
  { id: 'bugak', h: 1.1, px: null, pz: null, ramp: 4.5 }, // 팔각정 부지 전체가 대지 (px·pz = 부지 반폭 + 0.4) · 바로 남쪽 종로 201호 필지가 평지라 낮게
];

const bell = (H, d, ramp) => (d <= 0 ? H : d >= ramp ? 0 : H * 0.5 * (1 + Math.cos((Math.PI * d) / ramp)));

// 언덕 정의를 랜드마크 자리로 풀어 둠: [{ id, cx, cz, px, pz, ramp, h }]
export function hillSites(landmarks) {
  return HILLS.map((H) => {
    const l = landmarks.find((x) => x.id === H.id);
    if (!l) return null;
    return { ...H, cx: l.x, cz: l.z, px: H.px ?? l.hw + 0.4, pz: H.pz ?? l.hd + 0.4 };
  }).filter(Boolean);
}

// 언덕만 (평지 지킴 전): 가장 높은 언덕
export function rawHill(hills, x, z) {
  let h = 0;
  for (const s of hills) {
    const d = Math.hypot(Math.max(Math.abs(x - s.cx) - s.px, 0), Math.max(Math.abs(z - s.cz) - s.pz, 0));
    h = Math.max(h, bell(s.h, d, s.ramp));
  }
  return h;
}

// 평지로 지킬 칸 (1) — 언덕 자기 랜드마크 부지는 빼고
function flatTiles(map, landmarks, hills) {
  const keep = new Uint8Array(NX * NZ), own = new Set(hills.map((s) => s.id));
  const mark = (x0, x1, z0, z1) => {
    for (let tz = Math.max(0, Math.floor(z0 + HZ)); tz <= Math.min(NZ - 1, Math.floor(z1 + HZ)); tz++)
      for (let tx = Math.max(0, Math.floor(x0 + HX)); tx <= Math.min(NX - 1, Math.floor(x1 + HX)); tx++) keep[tz * NX + tx] = 1;
  };
  for (let k = 0; k < NX * NZ; k++) if (map.tile[k] === T.WATER || map.tile[k] === T.BRIDGE || map.railReserve?.[k]) keep[k] = 1;
  const tr = map.transport || {};
  for (const s of [...(tr.railSamples || []), ...(tr.tram?.samples || [])]) mark(s.x - 1.5, s.x + 1.5, s.z - 1.5, s.z + 1.5);
  for (const s of [...(tr.stationAnchors || []), ...(tr.tram?.stops || [])]) for (const [x, z] of [[s.x, s.z], [s.platformX, s.platformZ], [s.exitX, s.exitZ]]) if (Number.isFinite(x) && Number.isFinite(z)) mark(x - 2, x + 2, z - 2, z + 2);
  for (const l of landmarks) if (!own.has(l.id)) mark(l.x - l.hw, l.x + l.hw - 1e-6, l.z - l.hd, l.z + l.hd - 1e-6);
  for (const b of [...PROPERTY_LOTS.map(propertyLotBounds), ...RESIDENCES.map(residenceLotBounds)]) mark(b.x0, b.x1, b.z0, b.z1);
  return keep;
}

// 칸 거리장 (평지로 지킬 칸에서 · 8방향 챔퍼, 칸)
function distanceField(keep) {
  const INF = 1e9, d = new Float32Array(NX * NZ).fill(INF), D2 = Math.SQRT2;
  for (let k = 0; k < NX * NZ; k++) if (keep[k]) d[k] = 0;
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    const k = z * NX + x; let v = d[k];
    if (x > 0) v = Math.min(v, d[k - 1] + 1);
    if (z > 0) { v = Math.min(v, d[k - NX] + 1); if (x > 0) v = Math.min(v, d[k - NX - 1] + D2); if (x < NX - 1) v = Math.min(v, d[k - NX + 1] + D2); }
    d[k] = v;
  }
  for (let z = NZ - 1; z >= 0; z--) for (let x = NX - 1; x >= 0; x--) {
    const k = z * NX + x; let v = d[k];
    if (x < NX - 1) v = Math.min(v, d[k + 1] + 1);
    if (z < NZ - 1) { v = Math.min(v, d[k + NX] + 1); if (x < NX - 1) v = Math.min(v, d[k + NX + 1] + D2); if (x > 0) v = Math.min(v, d[k + NX - 1] + D2); }
    d[k] = v;
  }
  return d;
}

// { hills, grid: 꼭짓점 높이 (GW × GH) · 꼭짓점 (i, j) = 세계 (i·STEP − HX, j·STEP − HZ), heightAt(x, z), vertexAt(i, j), maxH }
//  STEP: 땅·차도 판(PlaneGeometry(NX, NZ, NX / STEP, NZ / STEP))과 같은 2칸 격자 → 삼각형 수는 평지 때와 같음 (언덕 반경 ~10칸이라 충분히 매끈)
export const STEP = 2;
export const GW = NX / STEP + 1, GH = NZ / STEP + 1;
export function terrain(map, landmarks) {
  if (map._terrain) return map._terrain;
  const hills = hillSites(landmarks), grid = new Float32Array(GW * GH);
  let maxH = 0;
  if (hills.length) {
    const dist = distanceField(flatTiles(map, landmarks, hills));
    // 꼭짓점이 0이어야 하는지: 둘레 네 격자 칸(STEP×STEP 칸씩) 안에 지킬 칸이 하나라도 있으면 (그 격자 칸 전체가 평지가 되게)
    //  높이 상한: 꼭짓점에 닿은 네 칸까지의 거리(칸 가운데 기준이라 0.5 빼서 칸 가장자리 기준) × MAX_SLOPE
    const zeroAt = (i, j) => {
      for (let b = j * STEP - STEP; b < j * STEP + STEP; b++) for (let a = i * STEP - STEP; a < i * STEP + STEP; a++)
        if (a >= 0 && b >= 0 && a < NX && b < NZ && dist[b * NX + a] === 0) return true;
      return false;
    };
    const dAt = (i, j) => {
      let v = 1e9;
      for (let b = j * STEP - 1; b <= j * STEP; b++) for (let a = i * STEP - 1; a <= i * STEP; a++)
        if (a >= 0 && b >= 0 && a < NX && b < NZ) v = Math.min(v, dist[b * NX + a] - 0.5);
      return v;
    };
    for (const s of hills) {
      const R = Math.max(s.px, s.pz) + s.ramp + STEP;
      for (let j = Math.max(0, Math.floor((s.cz - R + HZ) / STEP)); j <= Math.min(GH - 1, Math.ceil((s.cz + R + HZ) / STEP)); j++)
        for (let i = Math.max(0, Math.floor((s.cx - R + HX) / STEP)); i <= Math.min(GW - 1, Math.ceil((s.cx + R + HX) / STEP)); i++) {
          const h = zeroAt(i, j) ? 0 : Math.min(rawHill(hills, i * STEP - HX, j * STEP - HZ), MAX_SLOPE * Math.max(0, dAt(i, j) - FLAT_PAD));
          grid[j * GW + i] = h; maxH = Math.max(maxH, h);
        }
    }
  }
  const vertexAt = (i, j) => (i < 0 || j < 0 || i >= GW || j >= GH ? 0 : grid[j * GW + i]);
  // PlaneGeometry 를 눕힌 땅과 같은 삼각형: 격자 칸마다 (0,0)-(0,1)-(1,0) · (0,1)-(1,1)-(1,0)
  const heightAt = (x, z) => {
    if (!maxH) return 0;
    const gx = (x + HX) / STEP, gz = (z + HZ) / STEP, i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    if (i < 0 || j < 0 || i >= GW - 1 || j >= GH - 1) return 0;
    const a = grid[j * GW + i], b = grid[(j + 1) * GW + i], d = grid[j * GW + i + 1], c = grid[(j + 1) * GW + i + 1];
    if (!a && !b && !c && !d) return 0;
    return fx + fz <= 1 ? a + (d - a) * fx + (b - a) * fz : c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
  };
  return (map._terrain = { hills, grid, heightAt, vertexAt, maxH });
}
