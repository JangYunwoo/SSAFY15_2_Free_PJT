// ============================================================
//  배치형 단독주택 — 자리 계산 (순수: three · DOM 없음, node 테스트 · 칸 지도 생성 스크립트도 씀)
//  규칙은 shared/home-sites.json (서버 HomeSiteRules 와 같은 파일)
//  - 집 한 채 = 로컬 사각형(footprint, 문 = +z) 을 90° 단위(rot 0~3)로 돌려 세움 → 차지 영역은 늘 축에 맞는 사각형
//  - "지을 수 있는 칸" 지도(buildableMask): 빈 잔디 · 차도에서 1칸 띄움 · 문 · 역 출구 · 매물 부지 · 주거 단지 · 섬(농장 · 강원) 제외
//    → scripts/export-home-buildable.mjs 가 shared/home-buildable.json 으로 굽고, 서버가 같은 칸 지도로 다시 확인한다
//  - spotError: 칸 지도 + 다른 집과의 간격 (서버 HomeSiteService 와 같은 규칙). 나무 · 벤치 · 건물 충돌체는 화면이 따로 봄
// ============================================================
import RULES from '../../../shared/home-sites.json' with { type: 'json' };
import { NX, NZ, HX, HZ, T, ZN, EX, LANDMARKS, onGangwonIsland, nearLandmark } from './seoulMap.js';
import { onFarmIsland } from './farmIsland.js';
import { PROPERTY_CLEAR } from '../data/propertyLots.js';
import { RESIDENCE_CLEAR } from '../data/residences.js';
import { REALTY_OFFICE, REALTY_DOOR } from './realtyOfficeSite.js';

export const HOME_RULES = RULES;

export function moveHomePlacementFocus(focus, x, z, distance, bounds) {
  const scale = distance / Math.max(1, Math.hypot(x, z));
  focus.x = Math.max(bounds.minX, Math.min(bounds.maxX, focus.x + x * scale));
  focus.z = Math.max(bounds.minZ, Math.min(bounds.maxZ, focus.z + z * scale));
}
export const ROOF_COLORS = RULES.roofColors, WALL_COLORS = RULES.wallColors;
export const HOUSE_STYLES = RULES.styles; // 집 모양 (박공집 · 둥근 오두막 · 비늘 지붕집) — 첫째가 기본 (서버 house_style 기본값과 같음)
export const houseStyle = (id) => (HOUSE_STYLES.find((s) => s.id === id) || HOUSE_STYLES[0]).id;
// 색은 정해 둔 id(pink …) 이거나 주인이 직접 고른 아무 색 '#rrggbb' (소문자 — 서버 HomeSiteRules.validLook 과 같음)
export const isCustomColor = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c);
export const roofHex = (id) => (isCustomColor(id) ? id : (ROOF_COLORS.find((c) => c.id === id) || ROOF_COLORS[0]).hex);
export const wallHex = (id) => (isCustomColor(id) ? id : (WALL_COLORS.find((c) => c.id === id) || WALL_COLORS[0]).hex);
export const homeYaw = (rot) => (((rot % 4) + 4) % 4) * Math.PI / 2;

// ---------- 집 넓히기 (levels · 서버 HomeSiteRules.level · room 과 같은 식) ----------
//  1단계 = 처음 산 집 (예전 고정 방) · 한 단계씩 넓힘 (price) · 4단계부터 2층집 (floors 2)
export const HOME_LEVELS = RULES.levels;
export const MAX_HOME_LEVEL = HOME_LEVELS.length;
/** 단계 정보 (범위 밖이면 가장 가까운 단계 — 단계가 없는 다른 집은 1단계) */
export const homeLevel = (n) => HOME_LEVELS[Math.max(1, Math.min(MAX_HOME_LEVEL, Math.round(n) || 1)) - 1];
const cm = (v) => Math.round(v * 100) / 100;
/** 계단 (2층집 1층 뒷벽 오른쪽 · 2층은 같은 자리가 계단 구멍) */
export const stairsRect = (hx, hz) => ({ x0: cm(hx - 1.5), x1: cm(hx), z0: cm(-hz), z1: cm(-hz + 3.2) });
/**
 * 그 단계 · 층의 가구 바닥 (propertyDemo 배치 판정이 받는 모양): 가구 가운데 범위(min/max) · 가구 끝 범위(floor) · 못 놓는 칸(blocks)
 *  1단계 1층 = 예전 고정 값 (가운데 |x| ≤ 4.1, -3.1 ≤ z ≤ 3.0 · 끝 ±4.8 × ±3.8 · 옷장 · 문 앞)
 */
export function homeRoom(level, floor = 0) {
  const l = homeLevel(level), hx = l.halfX, hz = l.halfZ, blocks = [];
  if (floor === 0) {
    blocks.push({ x0: cm(-hx + 0.35), x1: cm(-hx + 1.85), z0: cm(-hz), z1: cm(-hz + 0.9), why: '옷장과 겹쳐요' });
    blocks.push({ x0: -0.8, x1: 0.8, z0: cm(hz - 1.3), z1: cm(hz + 0.3), why: '출입 통로를 막을 수 없어요' });
  }
  if (l.floors > 1) blocks.push({ ...stairsRect(hx, hz), why: floor ? '계단 구멍 위에는 놓을 수 없어요' : '계단을 막을 수 없어요' });
  return { level: l.level, halfX: hx, halfZ: hz, floors: l.floors, maxFurniture: l.maxFurniture,
    minX: cm(-hx + 0.5), maxX: cm(hx - 0.5), minZ: cm(-hz + 0.5), maxZ: cm(hz - 0.6),
    floor: { minX: cm(-hx - 0.2), maxX: cm(hx + 0.2), minZ: cm(-hz - 0.2), maxZ: cm(hz + 0.2) }, blocks };
}

// three.js Y 회전과 같은 식: 로컬 (lx, lz) → 월드 (rot 1 이면 문(+z)이 +x 를 봄)
export function homePoint(x, z, rot, lx, lz) {
  const a = homeYaw(rot), c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
  return { x: x + lx * c + lz * s, z: z - lx * s + lz * c };
}

/** 차지 영역 (축 정렬 사각형). pad: 사방으로 넓힐 만큼 (다른 집과의 간격은 gap / 2 씩) */
export function homeRect(x, z, rot, pad = 0) {
  const f = RULES.footprint, s = RULES.scale;
  const ps = [[f.x0, f.z0], [f.x1, f.z0], [f.x1, f.z1], [f.x0, f.z1]].map(([lx, lz]) => homePoint(x, z, rot, lx * s, lz * s));
  return { x0: Math.min(...ps.map((p) => p.x)) - pad, x1: Math.max(...ps.map((p) => p.x)) + pad,
    z0: Math.min(...ps.map((p) => p.z)) - pad, z1: Math.max(...ps.map((p) => p.z)) + pad };
}
/** 문 앞 E 자리 · 나올 자리 · 나와서 바라볼 방향 */
export function homeDoor(x, z, rot) {
  const s = RULES.scale, e = homePoint(x, z, rot, 0, RULES.door.z * s), r = homePoint(x, z, rot, 0, RULES.door.retZ * s);
  return { x: e.x, z: e.z, retX: r.x, retZ: r.z, retYaw: homeYaw(rot) };
}
const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;

// ---------- 지을 수 있는 칸 지도 ----------
const SPAWN = (() => { const [x, z] = nearLandmark('gwanghwamun', 0.5, 1); return { x, z }; })();
/** 칸 지도에서 뺄 곳 (사각형 · 원) — 지도(map)의 문 · 역 출구와 데이터 표의 부지 */
export function homeBlockers(map) {
  const hall = LANDMARKS.find((l) => l.id === 'cityhall');
  const rects = [...PROPERTY_CLEAR, ...RESIDENCE_CLEAR,
    // 서울시청 남쪽 보도블럭 · 선로 옆 미니 정원 (부지 남쪽 끝 ~ 2호선 선로 · 부지 밖이라 따로 · cityHall.js railEdge)
    ...(hall ? [{ x0: hall.x - hall.hw, x1: hall.x + hall.hw, z0: hall.z + hall.hd, z1: hall.z + hall.hd + 6 }] : []),
    { x0: REALTY_OFFICE.x - REALTY_OFFICE.w / 2 - 1.5, x1: REALTY_OFFICE.x + REALTY_OFFICE.w / 2 + 1.5, z0: REALTY_OFFICE.z - REALTY_OFFICE.d / 2 - 1.5, z1: REALTY_DOOR.retZ + 1.5 }];
  const circles = [{ x: SPAWN.x, z: SPAWN.z, r: 8 },
    ...(map.doors || []).map((d) => ({ x: d.x, z: d.z, r: 3 })),
    ...(map.transport?.stationAnchors || []).map((s) => ({ x: s.exitX, z: s.exitZ, r: 3 }))];
  return { rects, circles };
}
/** 칸마다 1 = 집을 지을 수 있음 */
export function buildableMask(map, blockers = homeBlockers(map)) {
  const n = NX * NZ, mask = new Uint8Array(n);
  const open = (k) => map.tile[k] === T.GRASS && map.zone[k] === ZN.NONE && !map.roadClass[k] && map.express[k] === EX.NONE && !map.railReserve[k] && map.gu[k] >= 0;
  for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
    const k = tz * NX + tx;
    if (!open(k)) continue;
    const x0 = tx - HX, z0 = tz - HZ, cx = x0 + 0.5, cz = z0 + 0.5;
    if (onGangwonIsland(cx, cz) || onFarmIsland(cx, cz)) continue;
    let nearRoad = false; // 차도 칸에서 한 칸 띄움 (가로등 · 차가 지나는 자리)
    for (let dz = -1; dz <= 1 && !nearRoad; dz++) for (let dx = -1; dx <= 1; dx++) {
      const ax = tx + dx, az = tz + dz;
      if (ax >= 0 && ax < NX && az >= 0 && az < NZ && map.roadClass[az * NX + ax]) { nearRoad = true; break; }
    }
    if (nearRoad) continue;
    const cell = { x0, x1: x0 + 1, z0, z1: z0 + 1 };
    if (blockers.rects.some((r) => overlaps(cell, r))) continue;
    if (blockers.circles.some((c) => Math.hypot(Math.max(x0 - c.x, 0, c.x - (x0 + 1)), Math.max(z0 - c.z, 0, c.z - (z0 + 1))) < c.r)) continue;
    mask[k] = 1;
  }
  return mask;
}

// 줄마다 run-length: "빈칸수,지을수있는칸수,빈칸수,…" (0 부터 시작) — 서버 HomeBuildableMask 가 같은 식으로 읽음
export function encodeMask(mask) {
  const rows = [];
  for (let tz = 0; tz < NZ; tz++) {
    const runs = []; let cur = 0, len = 0;
    for (let tx = 0; tx < NX; tx++) { const v = mask[tz * NX + tx]; if (v === cur) len++; else { runs.push(len); cur = v; len = 1; } }
    runs.push(len); rows.push(runs.join(','));
  }
  return { nx: NX, nz: NZ, originX: -HX, originZ: -HZ, rows };
}
export function decodeMask(json) {
  const mask = new Uint8Array(json.nx * json.nz);
  json.rows.forEach((row, tz) => { let tx = 0, v = 0; for (const len of row.split(',').map(Number)) { if (v) mask.fill(1, tz * json.nx + tx, tz * json.nx + tx + len); tx += len; v ^= 1; } });
  return mask;
}

/**
 * 집을 (x, z, rot) 에 지을 수 없으면 이유, 지을 수 있으면 null.
 *  others: 이미 선 집들 [{ x, z, rot, propertyId }] · ignore: 옮기는 내 집 id
 *  INVALID 격자 · 방향 | OUTSIDE 섬 밖 | NOT_BUILDABLE 빈 땅 아님 | TAKEN 다른 집과 너무 가까움
 */
export function homeSpotError(mask, x, z, rot, others = [], ignore = null) {
  const g = RULES.grid;
  if (![x, z].every((v) => Number.isFinite(v) && Math.abs(v / g - Math.round(v / g)) < 1e-6) || !Number.isInteger(rot) || rot < 0 || rot > 3) return 'INVALID';
  const r = homeRect(x, z, rot);
  const tx0 = Math.floor(r.x0 + HX), tx1 = Math.ceil(r.x1 + HX) - 1, tz0 = Math.floor(r.z0 + HZ), tz1 = Math.ceil(r.z1 + HZ) - 1;
  if (tx0 < 0 || tz0 < 0 || tx1 >= NX || tz1 >= NZ) return 'OUTSIDE';
  for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) if (!mask[tz * NX + tx]) return 'NOT_BUILDABLE';
  const mine = homeRect(x, z, rot, RULES.gap / 2);
  if (others.some((o) => o.propertyId !== ignore && overlaps(mine, homeRect(o.x, o.z, o.rot, RULES.gap / 2)))) return 'TAKEN';
  return null;
}

export const HOME_SPOT_REASONS = {
  INVALID: '자리를 다시 골라 주세요',
  OUTSIDE: '섬 밖에는 지을 수 없어요',
  NOT_BUILDABLE: '빈 잔디에만 지을 수 있어요 (차도 · 물 · 명소 · 다른 건물 근처 안 돼요)',
  TAKEN: '다른 집과 너무 가까워요',
  BLOCKED: '나무 말고 다른 것(건물 · 가로등 · 벤치)이 걸려요',
  FAR: '집을 놓을 자리 가까이 가 주세요',
};
