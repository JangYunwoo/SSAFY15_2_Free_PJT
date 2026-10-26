// ============================================================
//  2호선 트램 경로 (순수 데이터 — DOM/three 없이 동작, node --test 로 검사)
//  실제 2호선 본선(shared/seoul-line2.src.json, OSM)을 남북으로 조금 넓혀(tramGeo) 섬 땅 위 트램 전용 궤도로:
//   - 잔디 궤도: 실제 경로를 크게 둥글린 선 · 도로와 구간을 같이 쓰지 않음 — 도로와 나란히 가면 도로 띠 밖으로 비키고, 가로지를 때만 평면으로 건넘 (건널목)
//       부지·주거 단지·한강 물에서도 옆으로 비킴
//   - 높이: 도로·길·광장을 만나면 고가로 넘어감 (PORTAL_H, 예전 초록 순환열차처럼 · 차와 평면으로 만나지 않음) · 개천 위 STREAM_H
//   - 한강 트램 다리: 당산철교·잠실철교 (한강 물 + 강가 BANK 칸은 다리 높이, 그 밖 RAMP 칸 비탈) · 한강 도로 다리와 BRIDGE_GAP 칸 띄움
//   - 정류장: 실제 역에서 가장 가까운 땅 높이 궤도 옆 승강장
//   - 교차로: 트램이 차도를 평면으로 건너는 곳 (지금은 모두 고가라 비어 있음 · 신호등용 tramJunctionAt · addLevelCrossings)
//  예약대·포털 없음 · 고가 밑 도로에는 기둥·충돌체 없음
// ============================================================
import { geo, NX, NZ, HX, HZ, T, WK, ZN, isMovingSurface } from './mapConst.js';
import { rasterizeRoad } from './roadData.js';
import { selfCrossings, surfacesNearSample, PORTAL_H, STREAM_H } from './railPlan.js';
import { BRIDGE_H, PIER_R, PIER_BANK_GAP } from './bridgePiers.js';
import { RESIDENCES, residenceLotBounds } from '../data/residences.js';
import { HAN_PARKS } from './hanParks.js';

export const TRAM_STEP = 0.5;      // 샘플 간격 (칸)
export const TRACK_OFFSET = 0.48;  // 경로 중심선 → 방향별 궤도 가운데
export const RAIL_GAUGE = 0.34;    // 궤도 한 줄의 레일 두 가닥 사이
const ROAD_CLEAR = 1.6;                 // 도로와 나란히 갈 때 도로 가장자리에서 궤도 중심선까지 (궤도 바닥 반폭 1.15 + 여유)
const ROAD_CROSS = 0.9;                // 도로와 이만큼(라디안, 약 50°) 넘게 엇갈리면 건너는 곳 (비키지 않음)
const BRIDGE_GAP = 3, TRAM_HALF = 1.2; // 한강 도로 다리 상판과 트램 다리 사이 · 트램 다리 반폭
const BANK = 10, RAMP = 10, FILL = 24;  // 한강 물 앞뒤로 다리 높이 유지 · 비탈 반길이 · 고가 사이 이을 골짜기 길이 (샘플 수)
const EASE = 24;                       // 비탈 밖 땅 위에서 트램 다리 자리(한강 도로 다리 옆으로 비킨 만큼)로 천천히 옮겨 가는 길이 (샘플 수)
const STOP_R = 14;                     // 정류장: 실제 역에서 이 안의 경로 옆
const STOP_CLEAR = 1.45;                // 승강장 판 가운데 선 ↔ 선로 중심선 최소 거리 (선로 바닥 반폭 1.1 + 승강장 반폭 0.4 - 틈)
const STOP_OFF = 1.6;                  // 궤도 중심선 → 승강장 가운데 (궤도 바닥 반폭 1.15 + 승강장 반폭 0.4 + 틈)
export const STAIR_RUN = 1.4;          // 고가 승강장 계단: 높이 1 당 바깥으로 나가는 길이
export const STOP_TOP = 0.14;          // 승강장 바닥 두께 (밟는 높이 = 승강장 높이 + 이만큼)
export const STOP_HALF_W = 0.4, STOP_HALF_L = 2.0; // 승강장 판 반폭 · 반길이
export const STAIR_Z = -1.2, STAIR_HALF_W = 0.4;   // 고가 계단: 승강장 긴 쪽 가운데에서의 자리 · 반폭
const STEP_UP = 0.5;                   // 걸어서 오르내릴 수 있는 높이 차 (넘으면 밑으로 지나가거나 막힘)
const STOP_BEND = 0.35;                // 정류장 자리: 앞뒤 3칸 사이 방향이 이보다 덜 꺾인 곳 (라디안, 약 20°)
const CURVE_STEP = 3;                  // 모서리를 둥글게 할 때 점 간격 (클수록 굽이가 완만 · 땅을 넓게 씀)
const FAIR = 6, FAIR_ITER = 10;         // 마지막 다듬기: 앞뒤 샘플 수 · 되풀이 횟수
const KINK = 3, KINK_ITER = 4;          // 잔잔한 꺾임 펴기: 앞뒤 샘플 수 · 되풀이 횟수
const STREAM_SIDE = 1.6;               // 개천 위 점의 양옆 이만큼도 개천이어야 함 (직각에 가깝게 건넘)
const FALLBACK = 100;                  // 비킬 자리 고를 때 도로 띠만 봐준 자리의 벌점
const GRASS_PUSH = 9;                  // 잔디 궤도가 부지·물·도로 띠에서 옆으로 비키는 최대 거리 (칸, 코엑스처럼 큰 부지도 돌아가게)

const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
// 한강 도로 다리(기울어진 띠, seoulMap bridgeInfo) 둘레: (x, z) 가 다리 띠에서 옆으로 BRIDGE_GAP + TRAM_HALF 안이면 near
//  eastNear: 다리 동쪽 가장자리 바로 바깥(옆으로 hw - 1 ~ 한계) · pushX: 동쪽 바깥 한계까지 x 로 옮길 양 (옆 방향 v 의 x 성분으로 나눔)
//  길이 방향은 상판 앞뒤 2칸까지만 (다리 끝 진입로 너머는 상관없음)
function bridgeFrame(b, x, z) {
  const dx = x - b.cx, dz = z - b.cz, s = dx * b.ux + dz * b.uz, a = dx * b.vx + dz * b.vz, lim = b.hw + BRIDGE_GAP + TRAM_HALF;
  const inS = s > b.s0 - 2 && s < b.s1 + 2;
  return { near: inS && a > -lim && a < lim, eastNear: inS && a > b.hw - 1 && a < lim, pushX: Math.max(0, (lim - a) / Math.max(0.3, b.vx)) };
}

// 닫힌 선을 step 간격으로 (점마다 종류 kind 를 따라감)
function resample(pts, step, closed = true) {
  const src = closed ? [...pts, pts[0]] : pts, out = [];
  let carry = 0;
  for (let i = 1; i < src.length; i++) {
    const a = src[i - 1], b = src[i], L = len(a, b);
    let d = carry;
    while (d < L) { const u = d / L; out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, b[2]]); d += step; }
    carry = d - L;
  }
  return out;
}
// 닫힌 선 Chaikin (모서리를 둥글게 · 종류는 가까운 쪽)
function chaikin(pts, iter) {
  let p = pts;
  for (let n = 0; n < iter; n++) {
    const q = [];
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2]], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, b[2]]); }
    p = q;
  }
  return p;
}
// 스스로 엇갈리는 짧은 고리(비키며 생긴 갈고리) 잘라내기: 선분 i 와 j(i 뒤 window 안)가 엇갈리면 그 사이를 버림
function cutLoops(pts, window = 160) {
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let pass = 0; pass < 20; pass++) {
    let cut = false;
    for (let i = 0; i < pts.length - 3 && !cut; i++) for (let j = i + 2; j < Math.min(pts.length - 1, i + window); j++) {
      const a = pts[i], b = pts[i + 1], c = pts[j], d = pts[j + 1];
      if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) { pts.splice(i + 1, j - i); cut = true; break; }
    }
    if (!cut) break;
  }
  return pts;
}

// 선분 위 가장 가까운 점까지 거리²
function segD2(s, x, z) { const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (z - s.a[1]) * dz) / l2)), ex = s.a[0] + dx * u - x, ez = s.a[1] + dz * u - z; return ex * ex + ez * ez; }

// 트램 경로 계획: roads = roads.json 의 roads · src = seoul-line2.src.json · stops = TRAM_STOPS
// 순환선 남북 넓히기: 섬에 지하철이 2호선 하나뿐이라 실제보다 조금 크게 · 한강 가운데(STRETCH_Z)에서 북쪽은 북쪽 끝이 NORTH 칸, 남쪽은 남쪽 끝이 SOUTH 칸 더 바깥으로 (그 사이는 비례)
//  실제 경로 북쪽 끝 z≈-5 (시청~동대문) · 남쪽 끝 z≈123 (사당~강남) · 동서는 그대로
export const LOOP_STRETCH = Object.freeze({ center: 40, north: 3, south: 8, zNorth: -5, zSouth: 123 });
export function tramGeo(lon, lat) {
  const [x, z] = geo(lon, lat), { center: c, north, south, zNorth, zSouth } = LOOP_STRETCH;
  return [x, z < c ? c + (z - c) * (1 + north / (c - zNorth)) : c + (z - c) * (1 + south / (zSouth - c))];
}

export function planTram(m, roads, src, stops, detours = []) {
  const tileOf = (x, z) => { const tx = Math.floor(x + HX), tz = Math.floor(z + HZ); return tx < 0 || tz < 0 || tx >= NX || tz >= NZ ? -1 : tz * NX + tx; };
  const hanAt = (x, z) => { const k = tileOf(x, z); return k >= 0 && (m.tile[k] === T.WATER || m.tile[k] === T.BRIDGE) && m.wk[k] === WK.HAN; };
  // 큰 도로만 (roads = roads.json trunk · 연결로·잇는 길이 섞여 오면 뺌 — 정류장 출구에 맞춰 생겨서 보면 정류장 자리와 맞물림)
  const trunk = roads.filter((r) => r.kind !== 'connector' && r.kind !== 'link');
  // 도로 선분 (한강 다리 상판 빼고 · 다리 옆은 nearRoadBridge) → 칸마다 근처 선분 목록 (도로 띠 + ROAD_CLEAR 안)
  const segs = [];
  for (const r of trunk) if (r.kind !== 'bridge' && r.kind !== 'skyway') for (let i = 0; i < r.points.length - 1; i++) segs.push({ a: r.points[i], b: r.points[i + 1], hw: r.halfWidth });
  const segNear = new Map();
  for (const sg of segs) { const R = sg.hw + ROAD_CLEAR + 1; for (let tz = Math.floor(Math.min(sg.a[1], sg.b[1]) - R + HZ); tz <= Math.floor(Math.max(sg.a[1], sg.b[1]) + R + HZ); tz++) for (let tx = Math.floor(Math.min(sg.a[0], sg.b[0]) - R + HX); tx <= Math.floor(Math.max(sg.a[0], sg.b[0]) + R + HX); tx++) if (tx >= 0 && tz >= 0 && tx < NX && tz < NZ) { const k = tz * NX + tx; if (!segNear.has(k)) segNear.set(k, []); segNear.get(k).push(sg); } }
  // 1) 실제 경로 0.5칸 샘플 + 구간 종류
  let base = src.line.map(([lon, lat]) => { const [x, z] = tramGeo(lon, lat); return [x, z, 'real']; });
  for (const d of detours) { // 실제 경로 대신 지나는 길: 첫 점·끝 점에서 가장 가까운 실제 점 사이를 바꿈
    const near = (p) => base.reduce((b, q, i) => (len(q, p) < len(base[b], p) ? i : b), 0), a = near(d.via[0]), e = near(d.via.at(-1));
    const via = d.via.map(([x, z]) => [x, z, 'real']);
    base = a <= e ? [...base.slice(0, a), ...via, ...base.slice(e + 1)] : [...via, ...base.slice(e + 1, a)];
  }
  const real = resample(base, TRAM_STEP);
  const n = real.length;
  const cls = real.map(([x, z]) => (hanAt(x, z) ? 'han' : 'grass'));
  const runsOf = () => { const out = []; let s = 0; while (s < n && cls[s] === cls[(s - 1 + n) % n]) s++; if (s === n) return [{ c: cls[0], i: 0, len: n }]; for (let k = 0; k < n;) { const i = (s + k) % n; let L = 1; while (L < n - k && cls[(i + L) % n] === cls[i]) L++; out.push({ c: cls[i], i, len: L }); k += L; } return out; };
  // 한강 앞뒤 BANK+RAMP 는 트램 다리 (강가·비탈) · 그 밖 EASE 는 높이 0 이음
  const bridgeCore = new Uint8Array(n);
  for (const r of runsOf()) if (r.c === 'han') for (let k = -BANK; k < r.len + BANK; k++) bridgeCore[(r.i + k + n) % n] = 1;
  for (let i = 0; i < n; i++) if (bridgeCore[i]) cls[i] = 'bridge';
  for (const r of runsOf()) if (r.c === 'bridge') for (const [a, b] of [[r.i - RAMP, r.i], [r.i + r.len, r.i + r.len + RAMP]]) for (let k = a; k < b; k++) cls[(k + n) % n] = 'bridge';
  for (const r of runsOf()) if (r.c === 'bridge') for (const [a, b] of [[r.i - EASE, r.i], [r.i + r.len, r.i + r.len + EASE]]) for (let k = a; k < b; k++) cls[(k + n) % n] = 'bridge';

  // 2) 구간마다 모양
  const report = { shifted: 0 };
  const pieces = [];
  for (const r of runsOf()) {
    const idx = Array.from({ length: r.len }, (_, k) => (r.i + k) % n), pts = idx.map((i) => real[i]);
    if (r.c === 'grass') {
      pieces.push(pts.map((p) => [p[0], p[1], 'grass']));
    } else {
      // 한강 트램 다리: 한강 도로 다리 상판과 BRIDGE_GAP 칸 넘게 (동쪽으로) · 비키는 양은 구간 끝으로 갈수록 줄여 이어지게
      const need = pts.map(([x, z]) => {
        let dx = 0;
        for (const b of m.bridgeInfo) { const f = bridgeFrame(b, x, z); if (f.near) dx = Math.max(dx, f.pushX); }
        return dx;
      });
      // 한강 물 구간(앞뒤 BANK 샘플까지)은 가장 많이 비켜야 하는 만큼 통째로 · 그 밖 땅 위 비탈에서만 줄여 이어지게
      const wetAt = pts.map(([x, z]) => hanAt(x, z)), b0 = Math.max(0, wetAt.indexOf(true) - BANK), b1 = Math.min(r.len - 1, wetAt.lastIndexOf(true) + BANK);
      const shift = Math.max(0, ...need.slice(b0, b1 + 1));
      const ease = (k) => { const e = k < b0 ? (k / Math.max(1, b0)) : k > b1 ? ((r.len - 1 - k) / Math.max(1, r.len - 1 - b1)) : 1; return e * e * (3 - 2 * e); };
      const moved = pts.map((p, k) => { const dx = shift * ease(k); if (dx) report.shifted++; return [p[0] + dx, p[1], 'bridge']; });
      // 물 위는 곧은 다리: 한강 물 구간의 처음·끝을 곧게 이음 (비킨 자리가 물결치지 않게)
      const wet = moved.map(([x, z]) => hanAt(x, z)), w0 = wet.indexOf(true), w1 = wet.lastIndexOf(true);
      if (w0 >= 0 && w1 > w0) { const A = moved[Math.max(0, w0 - 2)], B = moved[Math.min(moved.length - 1, w1 + 2)], a0 = Math.max(0, w0 - 2), a1 = Math.min(moved.length - 1, w1 + 2); for (let k = a0; k <= a1; k++) { const u = (k - a0) / (a1 - a0 || 1); moved[k][0] = A[0] + (B[0] - A[0]) * u; moved[k][1] = A[1] + (B[1] - A[1]) * u; } }
      pieces.push(moved);
    }
  }
  // 3) 잔디 궤도: 도로 띠(나란히 갈 때) 밖으로 · 부지·주거 단지·한강 물에서 비킴 (진행 방향 옆으로 가까운 빈자리)
  const site = (k) => m.zone[k] === ZN.LANDMARK || (m.zone[k] === ZN.PARK && !HAN_PARKS[m.hanParkOf?.[k]]?.open); // 탁 트인 한강공원(광나루) 잔디는 궤도가 지나감
  const lots = RESIDENCES.map(residenceLotBounds), inLot = (x, z) => lots.some((b) => x > b.x0 - 0.5 && x < b.x1 + 0.5 && z > b.z0 - 0.5 && z < b.z1 + 0.5);
  const nearRoadBridge = (x, z) => m.bridgeInfo.some((b) => bridgeFrame(b, x, z).near);
  // 칸 단위로 미리: 막힌 칸(부지·한강 물) · 주거 단지 근처 칸 (근처일 때만 정확히 잼)
  const blocked = new Uint8Array(NX * NZ), lotNear = new Uint8Array(NX * NZ);
  for (let k = 0; k < NX * NZ; k++) blocked[k] = site(k) || (m.tile[k] === T.WATER && m.wk[k] !== WK.STREAM) ? 1 : 0; // 개천(탄천 등)은 둑처럼 건넘
  for (const b of lots) for (let tz = Math.floor(b.z0 - 0.5 + HZ); tz <= Math.floor(b.z1 + 0.5 + HZ); tz++) for (let tx = Math.floor(b.x0 - 0.5 + HX); tx <= Math.floor(b.x1 + 0.5 + HX); tx++) if (tx >= 0 && tz >= 0 && tx < NX && tz < NZ) lotNear[tz * NX + tx] = 1;
  // 궤도 바닥(진행 방향 옆으로 ±1.15, nx·nz = 진행 방향 옆) 아래 부지·주거 단지·한강 물
  // 개천은 직각에 가깝게 건너기만: 앞뒤(진행 방향 ±1.5)도 개천 물이면 개천을 따라 그 위를 가는 것 · 양옆(±STREAM_SIDE)이 개천이 아니면 비스듬히 건너는 것 → 안 됨
  const stream = (x, z) => { const k = tileOf(x, z); return k >= 0 && m.tile[k] === T.WATER && m.wk[k] === WK.STREAM; };
  const groundBad = (x, z, nx = 1, nz = 0) => {
    for (const o of [0, 0.65, -0.65, 1.15, -1.15]) { const X = x + nx * o, Z = z + nz * o, k = tileOf(X, Z); if (k < 0 || blocked[k] || (lotNear[k] && inLot(X, Z))) return true; }
    if (!stream(x, z)) return false;
    if (stream(x + nz * 1.5, z - nx * 1.5) && stream(x - nz * 1.5, z + nx * 1.5)) return true; // 개천을 따라 그 위를 감
    return !(stream(x + nx * STREAM_SIDE, z + nz * STREAM_SIDE) && stream(x - nx * STREAM_SIDE, z - nz * STREAM_SIDE)); // 비스듬히 건넘 (직각에 가까우면 양옆도 개천)
  };
  // 도로 띠: 도로 가장자리에서 clear 안인데 도로와 나란히 감 (진행 방향 (nz, -nx) 이 도로와 ROAD_CROSS 덜 엇갈림) · 가로지르면 괜찮음 (평면 건널목)
  const roadBad = (x, z, nx, nz, clear) => {
    const near = segNear.get(tileOf(x, z));
    if (!near) return false;
    for (const sg of near) {
      const r = sg.hw + clear;
      if (segD2(sg, x, z) >= r * r) continue;
      const dx = sg.b[0] - sg.a[0], dz = sg.b[1] - sg.a[1], L = Math.hypot(dx, dz) || 1;
      if (Math.abs((nz * dx - nx * dz) / L) > Math.cos(ROAD_CROSS)) return true;
    }
    return false;
  };
  // 트램 다리 앞뒤 땅 위(비탈·이음)는 한강 도로 다리와 나란히 놓여 그 진입로를 비스듬히 건널 수밖에 없어서 도로 띠는 안 봄
  const grassBad = (x, z, nx = 1, nz = 0, kind = 'grass') => groundBad(x, z, nx, nz) || (kind !== 'bridge' && roadBad(x, z, nx, nz, ROAD_CLEAR)) || nearRoadBridge(x, z);
  let line = pieces.flat();
  // 4) 다듬기: 0.5칸 간격 → 모서리 둥글게 → 다시 0.5칸 · 접선
  line = resample(chaikin(resample(cutLoops(resample(line, TRAM_STEP)), CURVE_STEP), 3), TRAM_STEP); // 듬성하게 찍은 뒤 둥글게 → 굽이 반지름이 1칸보다 넉넉
  // 다듬은 뒤 잔디 구간마다 (둥글게 깎으며 부지로 다시 들어가지 않게): 비켜야 하는 곳마다 덜 비키는 쪽으로 필요한 만큼 옆으로 · 비키는 양은 앞뒤로 넓히고 고르게 (들쭉날쭉하지 않게)
  const pushGrass = (line, movable) => {
    const nrm = (i) => { const a = line[(i - 3 + line.length) % line.length], b = line[(i + 3) % line.length], L = len(a, b) || 1; return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; };
    for (let i = 0; i < line.length;) {
      if (!movable(line[i])) { i++; continue; }
      let j = i; while (j < line.length && movable(line[j])) j++;
      const idx = Array.from({ length: j - i }, (_, k) => i + k), normals = idx.map(nrm);
      // 비킬 거리: 다 피하는 자리 · 없으면 도로 띠는 봐주고 부지·물만 피하는 자리 (+FALLBACK 으로 덜 좋은 쪽 표시) · 그것도 없으면 Infinity (고르지 않음)
      const need = (sg) => idx.map((q, k) => {
        const at = (o) => [line[q][0] + normals[k][0] * o * sg, line[q][1] + normals[k][1] * o * sg];
        for (let o = 0; o <= GRASS_PUSH; o += 0.25) { const [x, z] = at(o); if (!grassBad(x, z, normals[k][0], normals[k][1], line[q][2])) return o; }
        for (let o = 0; o <= GRASS_PUSH; o += 0.25) { const [x, z] = at(o); if (!groundBad(x, z, normals[k][0], normals[k][1]) && !nearRoadBridge(x, z)) return o + FALLBACK; }
        return Infinity;
      });
      // 비켜야 하는 점끼리 묶음(앞뒤 8점 안이면 같은 묶음)마다 덜 비키는 쪽을 고름 → 부호 있는 비킴 양을 넓히고 고르게
      const plus = need(1), minus = need(-1), signed = new Array(idx.length).fill(0);
      for (let k = 0; k < idx.length;) {
        if (!plus[k] && !minus[k]) { k++; continue; }
        let e = k, gap = 0; while (e + 1 < idx.length && gap < 8) { e++; gap = plus[e] || minus[e] ? 0 : gap + 1; }
        const cap = (v) => Math.min(v, FALLBACK * 2), sum = (arr) => arr.slice(k, e + 1).reduce((a, b) => a + cap(b), 0), sg = sum(plus) <= sum(minus) ? 1 : -1;
        for (let q = k; q <= e; q++) { const v = sg > 0 ? plus[q] : minus[q], w = sg > 0 ? minus[q] : plus[q], o = (d) => (d >= FALLBACK ? d - FALLBACK : d); signed[q] = Number.isFinite(v) ? o(v) * sg : Number.isFinite(w) ? -o(w) * sg : 0; } // 고른 쪽이 안 되면 반대쪽 · 둘 다 안 되면 그대로
        k = e + 1;
      }
      const wide = signed.map((_, k) => { const w = signed.slice(Math.max(0, k - 8), k + 9); const hi = Math.max(...w), lo = Math.min(...w); return Math.abs(hi) >= Math.abs(lo) ? hi : lo; });
      const soft = wide.map((_, k) => { const w = wide.slice(Math.max(0, k - 6), k + 7); return w.reduce((a, b) => a + b, 0) / w.length; });
      idx.forEach((q, k) => { if (soft[k]) { line[q][0] += normals[k][0] * soft[k]; line[q][1] += normals[k][1] * soft[k]; report.shifted++; } });
      i = j;
    }
  };
  pushGrass(line, (p) => p[2] === 'grass' || (p[2] === 'bridge' && !hanAt(p[0], p[1]))); // 잔디 궤도 + 트램 다리의 땅 위 비탈
  // 한강 위 트램 다리: 둥글게 깎으며 한강 도로 다리 쪽으로 붙은 점은 다시 BRIDGE_GAP 밖으로 (동쪽)
  for (const p of line) if (hanAt(p[0], p[1])) for (const b of m.bridgeInfo) { const f = bridgeFrame(b, p[0], p[1]); if (f.eastNear) p[0] += f.pushX; }
  let smooth = cutLoops(resample(line, TRAM_STEP));
  // 마지막 다듬기: 잔디 궤도의 급한 꺾임(비킨 토막 끝 등)을 앞뒤 FAIR 샘플 평균으로 펴기 · 트램 다리는 그대로
  //  편 자리가 부지 등에 닿거나 도로와 나란히 붙으면 그 점은 그대로 둠
  // 개천을 건너는 곳 앞뒤(±FAIR×2 샘플)는 펴지 않음 (직각으로 건너게 놓은 자리가 비스듬해지지 않게)
  const nearStream = new Set();
  smooth.forEach((p, i) => { if (stream(p[0], p[1])) for (let d = -FAIR * 2; d <= FAIR * 2; d++) nearStream.add((i + d + smooth.length) % smooth.length); });
  const fairable = (p, i) => p[2] === 'grass' && !nearStream.has(i);
  const fairBad = (x, z, nx, nz) => groundBad(x, z, nx, nz) || roadBad(x, z, nx, nz, ROAD_CLEAR - 0.4) || nearRoadBridge(x, z);
  for (let it = 0; it < FAIR_ITER; it++) {
    const M = smooth.length, next = smooth.map((p) => p.slice());
    for (let i = 0; i < M; i++) {
      if (!fairable(smooth[i], i)) continue;
      let sx = 0, sz = 0, c = 0;
      for (let d = -FAIR; d <= FAIR; d++) { const q = smooth[(i + d + M) % M]; sx += q[0]; sz += q[1]; c++; }
      const x = sx / c, z = sz / c, a = smooth[(i - 3 + M) % M], b = smooth[(i + 3) % M], L = len(a, b) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
      if (!fairBad(x, z, nx, nz) || fairBad(smooth[i][0], smooth[i][1], nx, nz)) { next[i][0] = x; next[i][1] = z; }
    }
    smooth = next;
  }
  // 잔잔한 꺾임 펴기: 앞뒤 KINK 샘플 평균 (비켜 놓은 자리를 크게 바꾸지 않을 만큼 짧게 · 지그재그 레일이 남지 않게)
  for (let it = 0; it < KINK_ITER; it++) {
    const M = smooth.length;
    smooth = smooth.map((p, i) => {
      let sx = 0, sz = 0;
      for (let d = -KINK; d <= KINK; d++) { const q = smooth[(i + d + M) % M]; sx += q[0]; sz += q[1]; }
      return [sx / (2 * KINK + 1), sz / (2 * KINK + 1), p[2]];
    });
  }
  // 한강 위 트램 다리가 한강 도로 다리 쪽으로 붙었으면 다리 구간을 통째로 동쪽으로 (점마다 옮기면 계단이 생김) · 앞뒤 EASE 샘플에서 줄여 이음
  { const M = smooth.length, wet = smooth.map((p) => hanAt(p[0], p[1]));
    const s0 = wet.findIndex((w) => !w);
    if (s0 >= 0) for (let n = 0; n < M;) {
      const a = (s0 + n) % M; if (!wet[a]) { n++; continue; }
      let L = 0; while (L < M && wet[(a + L) % M]) L++; n += L;
      let need = 0;
      for (let k = 0; k < L; k++) { const p = smooth[(a + k) % M]; for (const b of m.bridgeInfo) { const f = bridgeFrame(b, p[0], p[1]); if (f.eastNear) need = Math.max(need, f.pushX); } }
      if (need) for (let k = -EASE; k < L + EASE; k++) { const u = k < 0 ? 1 + k / EASE : k >= L ? 1 - (k - L + 1) / EASE : 1; smooth[(a + k + M) % M][0] += need * u * u * (3 - 2 * u); }
    } }
  smooth = cutLoops(resample(smooth, TRAM_STEP));
  const N = smooth.length;
  const roadMask = new Uint8Array(NX * NZ); for (const r of trunk) for (const k of rasterizeRoad(r)) roadMask[k] = 1;
  const samples = smooth.map((p, i) => {
    const a = smooth[(i - 1 + N) % N], b = smooth[(i + 1) % N], L = len(a, b) || 1;
    return { x: p[0], z: p[1], tx: (b[0] - a[0]) / L, tz: (b[1] - a[1]) / L, kind: p[2], h: 0, han: hanAt(p[0], p[1]) };
  });
  // 5) 높이: 큰 도로·길·광장을 넘는 고가 (연결로까지 칠한 뒤 transportPlan 이 실제 차도 칸으로 한 번 더)
  tramHeights(m, samples, (k) => roadMask[k] || isMovingSurface(m, k));
  for (const s of samples) s.over = s.h > 0.5 && surfacesNearSample(m, s, 2.2).length > 0; // 다리 밑 길(강변도로 등)에는 기둥 없음
  // 한강 위 교각을 세워도 되는 자리: 둘레 PIER_BANK_GAP + PIER_R 안이 모두 물 (강가가 비스듬해도 강가에 붙지 않게 · railSupports 가 봄)
  const wetTile = (x, z) => { const k = tileOf(x, z); return k >= 0 && (m.tile[k] === T.WATER || m.tile[k] === T.BRIDGE); };
  for (const s of samples) if (s.han) s.pierOk = Array.from({ length: 16 }, (_, a) => (a / 16) * Math.PI * 2).every((g) => wetTile(s.x + Math.cos(g) * (PIER_BANK_GAP + PIER_R), s.z + Math.sin(g) * (PIER_BANK_GAP + PIER_R)));
  // 6) 정류장: 실제 역에서 가장 가까운 땅 높이 샘플 옆 길가 (도로 칸·부지·물·주거 단지가 아닌 쪽)
  const free = (x, z) => { const k = tileOf(x, z); return k >= 0 && !roadMask[k] && !site(k) && m.tile[k] !== T.WATER && m.tile[k] !== T.BRIDGE && !inLot(x, z); };
  const stopAnchors = stops.map((st) => {
    const [cx, cz] = st.at || tramGeo(st.lon, st.lat);
    // 승강장 앞뒤 4칸이 같은 높이인 곳: 땅 높이(고가 비탈 옆 말고)부터 · 없으면 고가 위 (고가 승강장, 도로가 촘촘한 시청 등)
    const level = (i, lo, hi) => [-8, -4, 0, 4, 8].every((k) => { const h = samples[(i + k + N) % N].h; return h >= lo && h < hi; });
    const near = samples.map((s, i) => [Math.hypot(s.x - cx, s.z - cz), i]).filter(([d]) => d <= STOP_R).sort((p, q) => p[0] - q[0]);
    const order = [...near.filter(([, i]) => level(i, 0, 0.1)), ...near.filter(([, i]) => level(i, PORTAL_H - 0.01, PORTAL_H + 0.01)), ...near.filter(([, i]) => samples[i].h < 0.1)]; // 마지막: 샘플만 땅 높이
    for (const [, i] of order) {
      const s = samples[i], nx = -s.tz, nz = s.tx, off = STOP_OFF;
      const a = samples[(i - 6 + N) % N], b = samples[(i + 6) % N];
      if (a.tx * b.tx + a.tz * b.tz < Math.cos(STOP_BEND)) continue; // 굽은 곳 말고 곧은 곳에 (승강장이 선로에 걸치지 않게)
      // 승강장을 붙일 쪽: prefer [dx, dz] 가 있으면 그쪽 · 없으면 큰 도로가 가까운 쪽 (출구에서 도로로 가는 연결로가 선로를 건너지 않게)
      const pref = st.prefer, roadDist = (side) => { const x = s.x + nx * (off + 2) * side, z = s.z + nz * (off + 2) * side; let d = Infinity; for (const sg of segs) d = Math.min(d, Math.sqrt(segD2(sg, x, z)) - sg.hw); return d; };
      const sides = pref ? [1, -1].sort((p, q) => nx * q * pref[0] + nz * q * pref[1] - (nx * p * pref[0] + nz * p * pref[1])) : [1, -1].sort((p, q) => roadDist(p) - roadDist(q));
      for (const side of sides) {
        const px = s.x + nx * off * side, pz = s.z + nz * off * side;
        const ok = s.h < 0.1 ? free : (x, z) => { const k = tileOf(x, z); return k >= 0 && !site(k) && m.tile[k] !== T.WATER && !inLot(x, z); }; // 고가 승강장 밑은 길이어도 됨
        if (![-2, -1, 0, 1, 2].every((t) => ok(px + s.tx * t, pz + s.tz * t) && ok(px + s.tx * t + nx * side * 0.4, pz + s.tz * t + nz * side * 0.4))) continue;
        if (![-2, 0, 2].every((t) => { for (let d = -14; d <= 14; d++) { const q = samples[(i + d + N) % N]; if (Math.hypot(q.x - px - s.tx * t, q.z - pz - s.tz * t) < STOP_CLEAR) return false; } return true; })) continue; // 승강장이 옆 선로에 걸치지 않음
        const ph = s.h < 0.1 ? 0 : s.h, out = 0.7 + ph * STAIR_RUN; // 고가 승강장은 바깥쪽 계단 끝이 출구
        return { ...st, x: cx, z: cz, sample: i, side, platformX: px, platformZ: pz, platformH: ph, exitX: px + nx * side * out, exitZ: pz + nz * side * out };
      }
    }
    throw new Error(`트램 계획 실패: ${st.name} 정류장 승강장 자리가 없음`);
  });
  // 7) 교차로: 트램이 차도를 평면으로 건너는 곳 (차도 칸은 도로를 칠한 뒤 정해져서 transportPlan 이 addLevelCrossings 로 채움)
  const junctions = [];
  const lenOf = (k) => samples.filter((s) => s.kind === k).length * TRAM_STEP;
  return {
    samples, stops: stopAnchors, junctions,
    metrics: { length: N * TRAM_STEP, grass: lenOf('grass'), bridge: lenOf('bridge'), junctions: junctions.length, selfCrossings: selfCrossings(samples.map((s) => [s.x, s.z])).length, ...report },
  };
}

// 높이 (예전 초록 순환열차처럼): 한강 물 앞뒤 BANK 샘플은 BRIDGE_H · 길(surface(k): 차도·보행로·광장 칸)에 궤도 바닥 ±1.1 이 닿으면 PORTAL_H 로 넘어감 · 개천 위 STREAM_H
//  그 밖은 앞뒤 RAMP 샘플 비탈 · 고가 사이 짧은 골짜기(FILL 샘플 이하)는 고가로 이음 (도로가 촘촘한 곳에서 오르내리지 않게)
export function tramHeights(m, samples, surface) {
  const N = samples.length, tileOf = (x, z) => { const tx = Math.floor(x + HX), tz = Math.floor(z + HZ); return tx < 0 || tz < 0 || tx >= NX || tz >= NZ ? -1 : tz * NX + tx; };
  const on = (x, z) => { const k = tileOf(x, z); return k >= 0 && surface(k); };
  const stream = (x, z) => { const k = tileOf(x, z); return k >= 0 && m.tile[k] === T.WATER && m.wk[k] === WK.STREAM; };
  const top = samples.map((s) => {
    if (s.han) return BRIDGE_H;
    const nx = -s.tz, nz = s.tx;
    if ([0, 0.55, -0.55, 1.1, -1.1].some((o) => on(s.x + nx * o, s.z + nz * o))) return PORTAL_H;
    return stream(s.x, s.z) ? STREAM_H : 0;
  });
  for (let i = 0; i < N; i++) if (samples[i].han) for (let d = -BANK; d <= BANK; d++) top[(i + d + N) % N] = Math.max(top[(i + d + N) % N], BRIDGE_H);
  for (let i = 0; i < N; i++) {
    let h = 0;
    for (let d = -RAMP; d <= RAMP; d++) { const v = top[(i + d + N) % N]; if (v) { const u = 1 - Math.abs(d) / (RAMP + 1); h = Math.max(h, v * u * u * (3 - 2 * u)); } }
    samples[i].h = h;
  }
  const high = (i) => samples[(i + N) % N].h >= PORTAL_H - 0.01;
  const h0 = samples.findIndex((_, i) => high(i));
  if (h0 >= 0) for (let n = 0; n < N;) {
    const a = (h0 + n) % N; n++;
    if (!high(a) || high(a + 1)) continue;
    let L = 1; while (L <= FILL && !high(a + L)) L++;
    if (L > FILL || L === 1) continue;
    const ha = samples[a].h, hb = samples[(a + L) % N].h;
    for (let k = 1; k < L; k++) samples[(a + k) % N].h = ha + (hb - ha) * (k / L);
  }
}

// 잔디 궤도가 차도 칸을 평면으로 지나는 곳(건널목)도 교차로: 차도 칸(paved(k)) 위 땅 높이 샘플이 이어진 토막마다 가운데 한 곳 (다리 위는 뺌)
//  차도를 따라 길게 지나는 곳은 들고 나는 두 끝과 그 사이 6칸마다 · 차도 칸은 도로를 칠한 뒤에 정해져서 transportPlan 이 부름
export function addLevelCrossings(plan, tileOf, paved) {
  const S = plan.samples, N = S.length, J = plan.junctions;
  const on = (s) => s.h <= 0.1 && paved(tileOf(s.x, s.z));
  const first = S.findIndex((s) => !on(s));
  if (first >= 0) for (let n = 0; n < N;) {
    const a = (first + n) % N;
    if (!on(S[a])) { n++; continue; }
    let L = 0; while (L < N && on(S[(a + L) % N])) L++;
    n += L;
    // 짧은 건널목은 가운데 한 곳 · 차도를 따라 길게 지나면 들고 나는 두 끝과 그 사이 6칸마다
    const picks = L * TRAM_STEP <= 4 ? [L >> 1] : [0, ...Array.from({ length: Math.floor(L * TRAM_STEP / 6) }, (_, q) => Math.round((q + 1) * 6 / TRAM_STEP)).filter((d) => d < L - 1), L - 1];
    for (const d of picks) {
      const i = (a + d) % N, c = S[i];
      if (!J.some((j) => Math.hypot(j.x - c.x, j.z - c.z) < 2)) J.push({ x: c.x, z: c.z, sample: i, s: i * TRAM_STEP, legs: 2, crossing: true });
    }
  }
  J.sort((a, b) => a.sample - b.sample);
  plan.metrics.junctions = J.length;
}

// 선로 둘레 비우기 (가로등·벤치·덤불 등 길가 소품): 선로 중심선에서 r 칸 안인지 · 3칸 묶음으로 가까운 샘플만 봄
export const TRACK_PROP_CLEAR = 2.4; // 선로 바닥 반폭 1.1 + 소품 여유
export function trackNear(samples) {
  const B = 3, grid = new Map(), key = (i, j) => i * 100003 + j;
  for (const s of samples) { const k = key(Math.floor(s.x / B), Math.floor(s.z / B)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(s); }
  return (x, z, r = TRACK_PROP_CLEAR) => {
    const i0 = Math.floor(x / B), j0 = Math.floor(z / B), n = Math.ceil(r / B);
    for (let i = i0 - n; i <= i0 + n; i++) for (let j = j0 - n; j <= j0 + n; j++) for (const s of grid.get(key(i, j)) || []) if (Math.hypot(s.x - x, s.z - z) < r) return true;
    return false;
  };
}

// 신호등용: 트램 맨 앞이 경로 거리 head 에 있고 길이 trainLen 일 때 막고 있는 교차로 (경로 거리는 닫힌 선 길이로 감음)
export function tramJunctionAt(plan, head, trainLen, margin = 1.5) {
  const L = plan.samples.length * TRAM_STEP, wrap = (d) => ((d % L) + L) % L;
  return plan.junctions.filter((j) => { const back = wrap(head - j.s + margin); return back <= trainLen + 2 * margin; });
}

// 고가 승강장 밟는 높이: stop = { x, z, h, side, tx, tz } (tx, tz = 선로 방향) · 승강장 위면 { h, stair: false } · 계단 위면 비탈 높이 · 밖이면 null
//  승강장 로컬: 긴 쪽 lz = 선로 방향 · lx 는 +side 쪽이 선로 · 계단은 바깥(-side)으로 h * STAIR_RUN 만큼 내려감 (tramLook.makeStop 과 같은 자리)
export function stopSurfaceAt(stop, x, z) {
  if (!(stop.h > 0)) return null;
  const dx = x - stop.x, dz = z - stop.z, lx = dx * stop.tz - dz * stop.tx, lz = dx * stop.tx + dz * stop.tz, top = stop.h + STOP_TOP;
  if (Math.abs(lx) <= STOP_HALF_W && Math.abs(lz) <= STOP_HALF_L) return { h: top, stair: false };
  const run = stop.h * STAIR_RUN, u = -stop.side * lx - STOP_HALF_W;
  if (u >= 0 && u <= run && Math.abs(lz - STAIR_Z) <= STAIR_HALF_W) return { h: top * (1 - u / run), stair: true };
  return null;
}
// 걷는 높이: 지금 높이 y 에서 걸어 올라설 수 있는 가장 높은 면 (없으면 땅 ground) · 승강장 밑 길은 그대로 땅 높이로 지나감
export function stopWalkY(stops, x, z, y, ground) {
  let best = ground;
  for (const st of stops) { const s = stopSurfaceAt(st, x, z); if (s && s.h > best && s.h <= y + STEP_UP) best = s.h; }
  return best;
}
// (x, z) → (nx, nz) 로 걸어도 되는지: 승강장 가장자리에서 뛰어내리지 않음 · 땅에서 계단 옆면을 뚫고 들어가지 않음 (승강장 밑은 지나감)
export function stopStepOk(stops, x, z, nx, nz, y, groundAt) {
  const cur = stopWalkY(stops, x, z, y, groundAt(x, z)), next = stopWalkY(stops, nx, nz, cur, groundAt(nx, nz));
  if (cur - next > STEP_UP) return false;
  for (const st of stops) { const s = stopSurfaceAt(st, nx, nz); if (s?.stair && s.h > next + STEP_UP) return false; }
  return true;
}

// 레이스 중 트램 멈춤 판정 (railway.js Railway.update 가 씀): 지금 앞·뒤가 코스 밖인데 look 칸 앞이 코스 위면 멈춤
//  at(d) = 거리 d 의 궤도 위 자리 {x, z, h} · onCourse(x, z, h) = 코스 위인지 (높이로 고가는 뺄 수 있음) · 코스 위에 있으면 빠져나가게 그대로 감
export function tramHeldByRace(at, head, dir, trainLen, onCourse, step, look = 8) {
  const on = (d) => { const p = at(d); return onCourse(p.x, p.z, p.h ?? 0); };
  if (on(head) || on(head - trainLen * dir)) return false;
  for (let k = 0; k <= look; k += 0.5) if (on(head + (k + step) * dir)) return true;
  return false;
}
