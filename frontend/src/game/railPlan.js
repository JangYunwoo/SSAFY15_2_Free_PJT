// ============================================================
//  초록 순환열차 선로 계획 (순수 데이터 — DOM/three 없이 동작, node --test 로 검사)
//  역 → 다음 역을 칸 단위로 길찾기 해서 이은 뒤, 구간끼리 겹치거나 역에서 꼬인 고리를 지움
//  선로는 기반 지형만 보고 깔고, 지상 이동면(차도·보행로·광장·다리·강변도로) 근처는 아예 못 지나감
//  → 도로는 선로를 다 깐 뒤 예약 구역(railReserve)을 피해서 그리고, 교차는 입체교차 포털에서만
// ============================================================
import { NX, NZ, HX, HZ, T, WK, ZN, EX, isMovingSurface, W } from './mapConst.js';
import { gridPath } from './gridSearch.js';
import { PIER_PITCH, PIER_ROWS_MAX, PIER_R, PIER_BANK_GAP } from './bridgePiers.js';

// 한강을 건너는 곳 (등록 철도 수교): 그 다리 바깥 끝에서 몇 칸 옆 [시작, 끝]. 양화는 북쪽 둑에 월드컵경기장, 잠실은 북쪽 둑이 바다로 끊기고 남쪽엔 롯데월드타워가 있어서 비스듬히 건넘
const CROSS = { 양화대교: [-9, -3], 잠실대교: [1, 7] };
for (const k in CROSS) CROSS[k] = CROSS[k].map((v) => Math.round(W(v))); // 둑의 경기장·타워까지 거리가 넓힌 만큼 멀어짐
const REUSE = 6;           // 앞 구간 선로 옆 칸은 이만큼 비싸게 (구간끼리 겹치거나 엇갈리지 않게)
const LOOP_WINDOW = Math.round(W(40)); // 이 칸 수 안에서 되돌아와 붙는 짧은 고리(역에서 들어갔다 바로 나오는 꼬임)는 잘라냄
export const RESERVE_R = 2;      // 선로 예약대: 선로 칸에서 체비쇼프 거리 2칸
export const RAIL_STEP = 0.5;    // 선로 샘플 간격 (1 tile = 1 world unit)
export const RAMP_SAMPLES = 10;  // 고가 비탈 반길이 (샘플 수) = 5 tiles
export const HAN_H = 1.8;        // 한강 위·강변 고가 높이 (수상택시·강변도로가 밑으로 지나감)
export const STREAM_H = 0.7;     // 지천 위 높이
export const DECK = 0.36;        // 철도 상판 두께 (윗면 h+0.04 · 아랫면 h-0.32)
export const VEHICLE_H = 0.65;   // 실제 차 높이 (DEFAULT_LOOK.height × ACTOR = 0.643, tests/roadPlan.test.js 가 확인)
export const PORTAL_H = Math.max(1.4, VEHICLE_H + 0.75); // 입체교차 철도 높이
export const CLEARANCE = 0.35;   // 상판 아래와 차 사이 최소 여유
export const FLAT_XZ = 1.9;      // 이 거리 안의 지상 이동면은 선로와 같은 땅을 쓰는 것으로 봄
export const WALK_HEAD = 1.7 * 0.8 + 0.05; // Avatar 기본 키 × PERSON + 머리 위 여유 (배율 0.8 자체가 키는 아님)
export const PILLAR_R = 0.3;     // 고가 기둥 배치 간격 반지름 (플레이 중 통과 가능)
// 2호선 고가 높이 (2026-10-30 2차 지도): 상판 아래(h - 0.32)가 보행자 머리(WALK_HEAD) 위로 0.12 넘게 → 모든 고가 밑을 걸어서 지나감
//  도로 위 입체교차 · 한강 철교 땅 위 구간 모두 (PORTAL_H 는 도로 원본 정리(roadSource 역 겹침)에서 그대로 씀)
export const TRAM_OVER_H = WALK_HEAD + 0.32 + 0.12;
const ROOM = 3, ROOM_COST = 2;   // 선로가 지상 이동면·랜드마크에서 이만큼 떨어지도록 (비용 배수)
const CORRIDOR_DIST = 6;         // 철교 양쪽으로 이만큼(칸)은 강변 띠(모래·자전거길·강변도로)를 건너도 됨
const BANK_DIST = 5;             // 이 안의 강변은 한강 높이 그대로 고가 (강변도로 위를 지나감)
const D8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]]; // E W S N SE NE SW NW

// 닫힌 선 부드럽게 (Chaikin)
function chaikin(pts, iter) {
  let p = pts;
  for (let n = 0; n < iter; n++) {
    const q = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    p = q;
  }
  return p;
}

// 짧은 고리 지우기: 지금 칸이 조금 전(LOOP_WINDOW 안)에 지난 칸과 붙으면 그 사이를 버림
export function eraseLoops(tiles) {
  const out = [];
  for (const k of tiles) {
    const x = k % NX, z = (k / NX) | 0;
    for (let p = Math.max(0, out.length - LOOP_WINDOW); p < out.length - 2; p++) {
      const q = out[p];
      if (Math.abs(q % NX - x) <= 1 && Math.abs(((q / NX) | 0) - z) <= 1) { out.length = p + 1; break; }
    }
    if (out[out.length - 1] !== k) out.push(k);
  }
  return out;
}

// 칸 → 한강까지 거리 (8방향, limit 칸까지만)
function hanDistance(m, limit) {
  const n = NX * NZ, d = new Uint8Array(n).fill(255), q = [];
  for (let k = 0; k < n; k++) if (m.wk[k] === WK.HAN) { d[k] = 0; q.push(k); }
  for (let h = 0; h < q.length; h++) {
    const k = q[h], x = k % NX, z = (k / NX) | 0;
    if (d[k] >= limit) continue;
    for (const [dx, dz] of D8) {
      const nx = x + dx, nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= NX || nz >= NZ) continue;
      const j = nz * NX + nx;
      if (d[j] > d[k] + 1) { d[j] = d[k] + 1; q.push(j); }
    }
  }
  return d;
}

// 등록 철도 수교: 한강을 건너는 열(crossCols)과 그 양옆 강변 띠. 여기서만 선로가 강변도로·자전거길 위를 (고가로) 지나감
export function riverCorridor(m) {
  const cols = new Set(), spans = [];
  for (const b of m.bridgeInfo) {
    if (!(b.name in CROSS)) continue;
    const [o0, o1] = CROSS[b.name], edge = Math.floor((o0 < 0 ? b.x0 : b.x1) + HX);
    for (let o = o0; o <= o1; o++) cols.add(edge + o);
    spans.push({ c0: edge + o0 - 1, c1: edge + o1 + 1 });
  }
  // 한강 다리·진입로에서 예약대 폭 안은 빼기 (다리가 선로 예약대에 들어가지 않게)
  const nearBridge = new Uint8Array(NX * NZ);
  for (const b of m.bridgeInfo) for (const k of b.tiles) for (let dz = -RESERVE_R - 1; dz <= RESERVE_R + 1; dz++) for (let dx = -RESERVE_R - 1; dx <= RESERVE_R + 1; dx++) {
    const x = k % NX + dx, z = ((k / NX) | 0) + dz;
    if (x >= 0 && z >= 0 && x < NX && z < NZ) nearBridge[z * NX + x] = 1;
  }
  const dHan = hanDistance(m, CORRIDOR_DIST + 1), mask = new Uint8Array(NX * NZ);
  for (let k = 0; k < mask.length; k++) {
    const x = k % NX;
    if (dHan[k] > CORRIDOR_DIST || m.zone[k] === ZN.LANDMARK || m.tile[k] === T.BRIDGE || nearBridge[k]) continue;
    for (const sp of spans) if (x >= sp.c0 && x <= sp.c1) mask[k] = 1;
  }
  return { cols, mask, dHan };
}

// 지상 이동면(또는 pred 칸)에서 체비쇼프 r칸 안 → 선로 금지 (등록 수교 제외)
export function surfaceNear(m, r = RESERVE_R, pred = (k) => isMovingSurface(m, k)) {
  const n = NX * NZ, row = new Uint8Array(n), out = new Uint8Array(n);
  if (!(r >= 0)) return out;
  const reach = Math.min(Math.floor(r), Math.max(NX, NZ) - 1);
  // 반경만큼 먼저 읽으면 마지막 표면 칸 하나로 대칭 구간 안의 표면 유무를 알 수 있다.
  // 수평·수직 각 한 번만 훑고 pred도 칸당 한 번만 평가한다.
  for (let z = 0; z < NZ; z++) {
    const offset = z * NX;
    let last = -Infinity;
    for (let x = 0; x < NX + reach; x++) {
      if (x < NX && pred(offset + x)) last = x;
      const center = x - reach;
      if (center >= 0 && center - last <= reach) row[offset + center] = 1;
    }
  }
  for (let x = 0; x < NX; x++) {
    let last = -Infinity;
    for (let z = 0; z < NZ + reach; z++) {
      if (z < NZ && row[z * NX + x]) last = z;
      const center = z - reach;
      if (center >= 0 && center - last <= reach) out[center * NX + x] = 1;
    }
  }
  return out;
}

// 랜드마크·공원 부지: 선로·역이 서지 않음 · 예약대가 부지에 걸치는 칸은 transportPlan 이 뺌 (도로는 원래 부지를 안 지나감)
//  부지 둘레를 더 띄우면(1~2칸) 시청→왕십리 사이 경복궁·광화문·숭례문·남산 틈이 막혀 선로가 남산 남쪽으로 돌다 꼬임
export const isSite = (m, k) => m.zone[k] === ZN.LANDMARK || m.zone[k] === ZN.PARK;

// 선로가 놓일 수 있는 칸: 한강은 등록 수교 열의 물 위만, 지천은 물 위(작은 다리·이동면 근처 제외),
//  랜드마크·공원 부지 금지, 지상 이동면에서 예약대 폭(near) 안은 등록 수교 띠 말고 금지
export function railPassable(m, corridor = riverCorridor(m), near = surfaceNear(m)) {
  const ok = new Uint8Array(NX * NZ);
  for (let k = 0; k < ok.length; k++) {
    const t = m.tile[k];
    if (t === T.WATER || t === T.BRIDGE) {
      if (m.wk[k] === WK.HAN) ok[k] = corridor.cols.has(k % NX) && t === T.WATER ? 1 : 0;
      else if (m.wk[k] === WK.STREAM) ok[k] = t === T.WATER && !near[k] ? 1 : 0;
      continue;
    }
    if (isSite(m, k)) continue; // 랜드마크·공원 부지는 지나가지 않음
    if (near[k] && !corridor.mask[k]) continue;
    ok[k] = 1;
  }
  return ok;
}

// 자기와 8이웃이 다 선로 가능 칸 → 직선으로 당긴 선을 둥글게 깎아도 1칸 여유가 남음
export function railCoreMask(ok) {
  const core = new Uint8Array(NX * NZ);
  for (let z = 1; z < NZ - 1; z++) for (let x = 1; x < NX - 1; x++) {
    let all = 1;
    for (let dz = -1; dz <= 1 && all; dz++) for (let dx = -1; dx <= 1; dx++) if (!ok[(z + dz) * NX + x + dx]) { all = 0; break; }
    core[z * NX + x] = all;
  }
  return core;
}

const center = (k) => [(k % NX) + 0.5, ((k / NX) | 0) + 0.5];
function sightClear(a, b, core) {
  const [ax, az] = center(a), [bx, bz] = center(b), steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2);
  for (let j = 0; j <= steps; j++) {
    const u = j / steps, k = Math.floor(az + (bz - az) * u) * NX + Math.floor(ax + (bx - ax) * u);
    if (!core[k]) return false;
  }
  return true;
}
// 줄 당기기: A* 칸 길(8방향 꺾임)을 시야가 트인 긴 직선 꼭짓점들로. 역 칸은 꼭짓점으로 고정
//  core 를 못 지나는 좁은 곳은 원래 칸 길을 그대로 씀
export function straightenRail(tiles, fixedTiles, core) {
  const n = tiles.length, s0 = Math.max(0, tiles.findIndex((k) => fixedTiles.has(k)));
  const rot = [...tiles.slice(s0), ...tiles.slice(0, s0)];
  const fixed = (i) => i >= n || fixedTiles.has(rot[i]);
  const out = [];
  for (let i = 0; i < n;) {
    out.push(rot[i]);
    let lim = i + 1;
    while (!fixed(lim)) lim++;
    let best = i + 1;
    for (let c = i + 2; c <= lim; c++) if (sightClear(rot[i], rot[c % n], core)) best = c;
    i = best;
  }
  return out;
}

// 순환 선로 칸 순서 (역 자리 = anchors). 순수 데이터라 node --test 로 검사함
//  지상 이동면 근처(예약대 폭)는 하드 금지, 한강은 등록 수교 열에서만, 지천은 물 위로 (작은 다리 칸은 금지)
export function planRailTiles(m, anchors, { corridor = riverCorridor(m), near = surfaceNear(m), passable = railPassable(m, corridor, near) } = {}) {
  // 지상 이동면·랜드마크에서 ROOM 칸 안은 비싸게 → 선로 옆에 도로가 지나갈 틈과 입체교차 진입로 자리를 남김
  const roomy = surfaceNear(m, ROOM, (k) => isMovingSurface(m, k) || m.zone[k] === ZN.LANDMARK || m.zone[k] === ZN.PARK);
  const tileOf = (x, z) => { const [tx, tz] = m.t(x, z); return m.inb(tx, tz) ? m.i(tx, tz) : -1; };
  const used = new Uint8Array(NX * NZ), ok = passable;
  const cost = (k) => {
    if (!ok[k]) return Infinity;
    const t = m.tile[k];
    if (t === T.WATER) return m.wk[k] === WK.HAN ? 3 : 6;
    const reuse = (used[k] ? REUSE : 1) * (roomy[k] && !corridor.mask[k] ? ROOM_COST : 1) * (m.express[k] === EX.ROAD ? 6 : 1); // 강변도로는 짧게 건너기만
    if (t === T.SAND) return 2.2 * reuse;
    if (m.zone[k] === ZN.FOREST) return 8 * reuse;
    return 1 * reuse;
  };
  // 역 → 다음 역 길찾기 (순환) · 깐 구간 옆은 다음 구간이 피해 감
  let tiles = [];
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i], b = anchors[(i + 1) % anchors.length];
    const seg = gridPath((k) => !!ok[k], cost, tileOf(a.x, a.z), tileOf(b.x, b.z));
    if (!seg) throw new Error(`선로 계획 실패: ${a.name} → ${b.name} 사이에 지상 이동면을 피하는 길이 없음`);
    for (const k of seg) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const x = k % NX + dx, z = ((k / NX) | 0) + dz;
      if (m.inb(x, z)) used[m.i(x, z)] = 1;
    }
    tiles = tiles.concat(i ? seg.slice(1) : seg);
  }
  tiles.pop(); // 처음 역과 겹침
  // 고리 지우기: 이어 붙인 자리(처음 역)도 지우려고 반 바퀴 돌려서 한 번 더
  tiles = eraseLoops(tiles);
  const h = tiles.length >> 1;
  return eraseLoops([...tiles.slice(h), ...tiles.slice(0, h)]);
}

// 꼭짓점 칸 → 부드러운 닫힌 선 (x, z): 1칸 간격으로 촘촘히 한 뒤 Chaikin → 모서리만 1칸 남짓 둥글게
export function railLine(vertexTiles) {
  const pts = [], n = vertexTiles.length;
  for (let i = 0; i < n; i++) {
    const [ax, az] = center(vertexTiles[i]), [bx, bz] = center(vertexTiles[(i + 1) % n]), steps = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az)));
    for (let j = 0; j < steps; j++) pts.push([ax + ((bx - ax) * j) / steps - HX, az + ((bz - az) * j) / steps - HZ]);
  }
  return chaikin(pts, 3);
}

// 꼭짓점을 잇는 8방향 칸 줄 (순환 순서) = 선로 칸 (A* 칸 길처럼 한 걸음에 한 칸)
export function vertexTiles(vertices) {
  const out = [], n = vertices.length;
  for (let i = 0; i < n; i++) {
    const a = vertices[i], b = vertices[(i + 1) % n], ax = a % NX, az = (a / NX) | 0, dx = (b % NX) - ax, dz = ((b / NX) | 0) - az;
    const steps = Math.max(Math.abs(dx), Math.abs(dz));
    for (let j = 0; j < steps; j++) {
      const k = Math.round(az + (dz * j) / steps) * NX + Math.round(ax + (dx * j) / steps);
      if (out.at(-1) !== k) out.push(k);
    }
  }
  return out;
}

// 선로 샘플이 지나는 칸 (순환 순서, 겹치는 칸 하나로)
export function sampleTiles(samples) {
  const out = [];
  for (const s of samples) {
    const k = Math.floor(s.z + HZ) * NX + Math.floor(s.x + HX);
    if (out.at(-1) !== k) out.push(k);
  }
  while (out.length > 1 && out.at(-1) === out[0]) out.pop();
  return out;
}

// 닫힌 선이 스스로 엇갈리는 곳 (이웃 선분 제외) · 2칸 격자에 선분을 나눠 담아 가까운 것끼리만 비교
export function selfCrossings(pts) {
  const n = pts.length, out = [], cells = new Map();
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    for (let cz = Math.floor(Math.min(a[1], b[1]) / 2); cz <= Math.floor(Math.max(a[1], b[1]) / 2); cz++) for (let cx = Math.floor(Math.min(a[0], b[0]) / 2); cx <= Math.floor(Math.max(a[0], b[0]) / 2); cx++) {
      const key = cx * 100003 + cz;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(i);
    }
  }
  const hit = new Set();
  for (const list of cells.values()) for (let p = 0; p < list.length; p++) for (let q = p + 1; q < list.length; q++) {
    const i = Math.min(list[p], list[q]), j = Math.max(list[p], list[q]);
    if (j - i < 2 || (i === 0 && j === n - 1) || hit.has(i * n + j)) continue;
    const a = pts[i], b = pts[(i + 1) % n], c = pts[j], d = pts[(j + 1) % n];
    if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) { hit.add(i * n + j); out.push(a); }
  }
  return out;
}

// 예약대: 선로 칸에서 체비쇼프 RESERVE_R 칸 안
export function railReserveMask(tiles, r = RESERVE_R) {
  const out = new Uint8Array(NX * NZ);
  for (const k of tiles) {
    const x = k % NX, z = (k / NX) | 0;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx, nz = z + dz;
      if (nx >= 0 && nz >= 0 && nx < NX && nz < NZ) out[nz * NX + nx] = 1;
    }
  }
  return out;
}

// 닫힌 선을 RAIL_STEP 간격으로 다시 나눔 → [{ x, z, tx, tz }] (tx, tz = 진행 방향 단위벡터)
export function resampleLoop(pts, step = RAIL_STEP) {
  const n = pts.length, cum = [0];
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const L = cum[n], N = Math.round(L / step), out = [];
  let seg = 0;
  for (let s = 0; s < N; s++) {
    const d = (s / N) * L;
    while (cum[seg + 1] < d) seg++;
    const a = pts[seg], b = pts[(seg + 1) % n], u = (d - cum[seg]) / (cum[seg + 1] - cum[seg] || 1);
    out.push({ x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u });
  }
  for (let i = 0; i < N; i++) {
    const p = out[(i - 1 + N) % N], q = out[(i + 1) % N], l = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    out[i].tx = (q.x - p.x) / l; out[i].tz = (q.z - p.z) / l;
  }
  return out;
}

const smooth01 = (u) => { const t = Math.min(1, Math.max(0, u)); return t * t * (3 - 2 * t); };

// 높이: 한강·강변 띠·지천 위는 고가, 입체교차 포털(portalTops: 샘플 번호 → 높이)은 PORTAL_H, 양옆은 RAMP_SAMPLES 샘플 비탈
export function railHeights(m, samples, corridor, portalTops = new Map()) {
  const N = samples.length, top = new Float32Array(N);
  samples.forEach((s, i) => {
    const [tx, tz] = m.t(s.x, s.z);
    if (!m.inb(tx, tz)) return;
    const k = m.i(tx, tz), t = m.tile[k];
    if ((t === T.WATER || t === T.BRIDGE) && m.wk[k] === WK.HAN) top[i] = HAN_H;
    else if (corridor.mask[k] && corridor.dHan[k] <= BANK_DIST) top[i] = HAN_H;
    else if (t === T.WATER || t === T.BRIDGE) top[i] = STREAM_H;
  });
  for (const [i, h] of portalTops) top[i] = Math.max(top[i], h);
  const H = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let best = 0;
    for (let d = -RAMP_SAMPLES; d <= RAMP_SAMPLES; d++) {
      const v = top[(i + d + N) % N];
      if (v) best = Math.max(best, v * smooth01(1 - Math.abs(d) / (RAMP_SAMPLES + 1)));
    }
    H[i] = Math.max(0.06, top[i] || best);
  }
  return { top, H };
}

// 선로 샘플에서 FLAT_XZ 안에 있는 지상 이동면 칸들
export function surfacesNearSample(m, s, reach = FLAT_XZ) {
  const out = [], [tx, tz] = m.t(s.x, s.z), r = Math.ceil(reach) + 1;
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    const x = tx + dx, z = tz + dz;
    if (!m.inb(x, z)) continue;
    const k = m.i(x, z);
    if (!isMovingSurface(m, k)) continue;
    if (Math.hypot(x + 0.5 - HX - s.x, z + 0.5 - HZ - s.z) < reach) out.push(k);
  }
  return out;
}

// 평면 공유 칸 수: 선로 상판 아래와 지상 이동면의 수직 간격이 CLEARANCE 미만이고 XZ 거리가 FLAT_XZ 미만
export function flatOverlapTiles(m, samples) {
  const hit = new Set();
  for (const s of samples) {
    if (s.h - DECK >= CLEARANCE) continue;
    for (const k of surfacesNearSample(m, s)) hit.add(k);
  }
  return [...hit].sort((a, b) => a - b);
}

// 보행자의 몸 반경까지 포함한 선로 하단 높이. 도로 위(over)도 검사하며 차량 충돌체와는 별개다.
// 닫힌 선분을 격자에 미리 담아 매 이동·점프마다 가까운 상판만 검사한다.
export function railWalkCeiling(samples) {
  const B = 4, reach = 1.1 + 0.3, grid = new Map(), key = (x, z) => `${x},${z}`;
  const bottom = (s) => s.h > 0.3 ? s.h - 0.32 : s.h - 0.02; // railway.buildTrackMeshes와 같은 하단
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i], b = samples[(i + 1) % samples.length];
    if (Math.max(a.h, b.h) <= 0.1) continue; // 지상 궤도의 얇은 바닥은 걸어서 건넘
    const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
    const seg = { a, b, dx, dz, len2, bottomA: bottom(a), bottomB: bottom(b) };
    for (let x = Math.floor((Math.min(a.x, b.x) - reach) / B); x <= Math.floor((Math.max(a.x, b.x) + reach) / B); x++) {
      for (let z = Math.floor((Math.min(a.z, b.z) - reach) / B); z <= Math.floor((Math.max(a.z, b.z) + reach) / B); z++) {
        const k = key(x, z);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(seg);
      }
    }
  }
  return (x, z) => {
    let ceiling = Infinity;
    for (const s of grid.get(key(Math.floor(x / B), Math.floor(z / B))) || []) {
      const u = s.len2 ? Math.max(0, Math.min(1, ((x - s.a.x) * s.dx + (z - s.a.z) * s.dz) / s.len2)) : 0;
      if (Math.hypot(x - s.a.x - s.dx * u, z - s.a.z - s.dz * u) >= reach) continue;
      if (s.a.h + (s.b.h - s.a.h) * u <= 0.1) continue;
      // 발 중심뿐 아니라 몸이 닿는 앞뒤 부분 중 낮은 하단을 사용한다.
      const du = s.len2 ? 0.3 / Math.sqrt(s.len2) : 0;
      const t = s.bottomB < s.bottomA ? Math.min(1, u + du) : Math.max(0, u - du);
      ceiling = Math.min(ceiling, s.bottomA + (s.bottomB - s.bottomA) * t);
    }
    return ceiling;
  };
}

// 고가 기둥·비탈 충돌 자리 (railway.js 가 그대로 씀). 지상 이동면 위(over)에는 기둥·충돌을 두지 않음 → 교각은 길 양옆에만
// 고가 기둥: 땅·지천 위는 3칸마다 선로 양옆 한 쌍 · 한강 물 위는 한강 다리 교각과 같은 규칙 (bridgePiers.js)
//  물 위 구간마다 강가에서 PIER_BANK_GAP 칸 넘게 · 기둥끼리 빈 물 PIER_CLEAR 칸 이상, 굵은 기둥 하나 (han: true)
//  지상 충돌체는 기존 차량 통과 여유를 유지 · 보행자 키·점프는 railWalkCeiling에서 따로 검사
//  pierRows: 예전엔 옆 한강 다리 교각 줄과 같은 z 에 세웠음 · 다리가 강둑에 직각으로 기울어진 뒤로는 철교 길이를 고르게 나눔 (인자는 호환용)
export function railSupports(samples, pierRows = []) { // eslint-disable-line no-unused-vars
  const pillars = [], colliders = [];
  const N = samples.length;
  for (let i = 0; i < N; i += 6) {
    const s = samples[i];
    if (s.h <= 0.5 || s.han || (s.over && !s.pillarClear)) continue;
    for (const [j, off] of [[0, -0.7], [1, 0.7]]) if (!s.pillarClear || s.pillarClear[j]) pillars.push({ x: s.x - s.tz * off, z: s.z + s.tx * off, h: s.h, i }); // pillarClear: 기둥 자리마다 밑에 길이 없는지 (있으면 그 기둥만 뺌)
  }
  // 한강 물 위 구간 (닫힌 선이라 처음·끝이 이어질 수 있음 → 물 아닌 샘플에서 시작해 한 바퀴)
  const start = samples.findIndex((s) => !s.han);
  if (start >= 0) for (let n = 0; n < N;) {
    const a = (start + n) % N;
    if (!samples[a].han) { n++; continue; }
    let len = 0; while (len < N && samples[(a + len) % N].han) len++;
    n += len;
    const run = Array.from({ length: len }, (_, j) => (a + j) % N);
    // 철교 길이를 고르게 나눈 자리 (한강 도로 다리는 강둑에 직각으로 기울어져 교각 줄을 맞추지 않음 · 줄 사이 빈 물은 PIER_PITCH 로 8칸 넘게)
    const rows = Math.max(1, Math.min(PIER_ROWS_MAX, Math.floor((len * RAIL_STEP) / PIER_PITCH) - 1)), picks = Array.from({ length: rows }, (_, r) => run[Math.round(((r + 1) * len) / (rows + 1))]);
    for (let i of picks) {
      // 샘플에 pierOk(둘레가 다 물인지)가 있으면 강가에 붙은 자리는 물 가운데 쪽 가장 가까운 괜찮은 샘플로 옮김
      if (samples[i].pierOk === false) { const k0 = run.indexOf(i), dir = k0 < len / 2 ? 1 : -1; let k1 = k0; while (k1 >= 0 && k1 < len && samples[run[k1]].pierOk === false) k1 += dir; if (k1 < 0 || k1 >= len) continue; i = run[k1]; }
      const s = samples[i], k = run.indexOf(i);
      if (s.h <= 0.5 || s.over || Math.min(k, len - 1 - k) * RAIL_STEP < PIER_BANK_GAP + PIER_R) continue; // 강가에 붙으면 세우지 않음
      if (pillars.some((p) => p.han && Math.hypot(p.x - s.x, p.z - s.z) < PIER_PITCH)) continue;    // 앞 구간 기둥과 너무 가까움
      pillars.push({ x: s.x, z: s.z, h: s.h, i, han: true, r: PIER_R });
    }
  }
  for (let i = 0; i < N; i += 2) { const s = samples[i]; if (s.h > 0.6 && s.h - DECK < VEHICLE_H + 0.2 && !s.over) colliders.push({ x: s.x, z: s.z, r: 1.0, i, decor: true }); }
  for (const p of pillars) if (!p.han) colliders.push({ x: p.x, z: p.z, r: PILLAR_R, i: p.i, decor: true });
  return { pillars, colliders };
}
