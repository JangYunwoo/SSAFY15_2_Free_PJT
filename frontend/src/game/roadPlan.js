// ============================================================
//  시멘트 차도 판정 공통 (순수 데이터 — DOM/three 없이 동작, node --test 로 검사)
//  차도 칸은 roads.json(실제 서울 도로망) 중심선에서 칠함 (roadPaint.js). 여기는 단면 반폭 · 지천 보존 칸 · 깔 수 있는 땅 · 차 판정
//  선로 예약대(railReserve)는 포털 개구부 말고는 차가 지나가지 않음
// ============================================================
import { NX, NZ, NX0, HX, HZ, T, WK, ZN, EX, RC, W, WORLD_SCALE } from './mapConst.js';
import { DIRS, gridPath, labelRegions } from './gridSearch.js';

export { DIRS, gridPath, labelRegions };

const N = NX * NZ;
// 추가된 동쪽 외해에는 도로가 없고, 강원 섬도 교통 계획 이후에 칠한다.
const ROAD_NX = Math.round(NX0 * WORLD_SCALE);
// 차선 1개 = 1칸(차 폭 0.75 + 여유). 동네길(LOCAL) 2차선 = 2칸, 큰길(ARTERIAL) 4차선 = 4칸
export const HALF = [0, 0.95, 1.95];                                                  // roadClass → 반폭 (칸)
export const CAR_HALF = 0.5; // 차 한 대가 설 수 있는지 볼 때의 반폭 (차선 수와 무관)
const REUSE = 0.6;            // 강변 건널목·이미 깐 길 위
const COST = { grass: 1, sand: 4, path: 3, forest: 4, stream: 12, smallBridge: 2, hanBridge: 1 };
export const BIG_REGION = Math.round(300 * WORLD_SCALE ** 2);       // 이보다 작은 땅 조각(강가 자투리·선로와 해안 사이 틈)엔 역 출구를 두지 않음

const tx = (k) => k % NX, tz = (k) => (k / NX) | 0;

// ---------- 지천 다리 금지 칸: 기존 지형 계약 (scripts/check-terrain.mjs) ----------
//  청계천 흥인지문·광화문 구간, 왕십리 옆 청계천·중랑천 합류부, 창포원 옛 T자 다리 자리, 면허시험장 서쪽 물길은 물로 남겨야 함
const wideBox = ([x0, x1, z0, z1]) => [Math.floor(W(x0)), Math.ceil(W(x1)), Math.floor(W(z0)), Math.ceil(W(z1))]; // 넓히기 전 좌표 → 넓힌 칸
//  (2026-10-30 2차 지도: 왕십리로가 청계천을 건너는 섬 x 45 ~ 49.5 자리는 비움 → 작은 다리)
export const STREAM_KEEP = [[-4, 3, -1, 1], [3, 30, -1, 1], [33, 34, -1, 1], [35, 45, -1, 1], [46, 49, -93, -89], [44, 47, -84, -83], [45, 47, -78, -77]].map(wideBox);
// 메우면 안 되는 물길 칸 (물이거나 다리면 됨): 성수대교 북단 옆 물길 — 차도는 작은 다리로 건넘, 한쪽 둑 다리가 돼도 땅으로 메우지 않음
export const NO_FILL = [[37, 38, 12, 13]].map(wideBox);
export function noFillMask() {
  const out = new Uint8Array(N);
  for (const [x0, x1, z0, z1] of NO_FILL) for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) out[(z + HZ) * NX + (x + HX)] = 1;
  return out;
}
export function streamGuard() {
  const out = new Uint8Array(N);
  for (const [x0, x1, z0, z1] of STREAM_KEEP) {
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) out[(z + HZ) * NX + (x + HX)] = 1;
  }
  return out;
}

// 도로를 깔 수 있는 칸의 비용 (Infinity = 금지) — 역 출구가 놓일 큰 땅 조각을 나눌 때 씀 (transportPlan)
export function roadBaseCost(m, reserve, guard = streamGuard()) {
  const c = new Float32Array(N);
  c.fill(Infinity);
  for (let z0 = 0; z0 < NZ; z0++) for (let x0 = 0; x0 < ROAD_NX; x0++) {
    const k = z0 * NX + x0;
    const t = m.tile[k], z = m.zone[k], ex = m.express[k];
    let v;
    if (reserve[k]) v = Infinity;
    else if (t === T.WATER) v = m.wk[k] === WK.STREAM && !guard[k] ? COST.stream : Infinity;
    else if (t === T.BRIDGE) v = m.bkind[k] === 1 ? COST.hanBridge : ex === EX.ROAD ? Infinity : COST.smallBridge;
    else if (z === ZN.LANDMARK || (z === ZN.PARK && t !== T.ROAD)) v = Infinity; // 공원 안은 다리 진입로만
    else if (ex === EX.ROAD) v = Infinity;
    else if (ex === EX.CROSS || t === T.ROAD) v = REUSE;
    else if (t === T.SAND) v = COST.sand;
    else if (t === T.PATH) v = COST.path;
    else if (z === ZN.FOREST) v = COST.forest;
    else v = COST.grass;
    c[k] = v;
  }
  return c;
}

// ---------- 차량 판정 (렌더와 무관) ----------
// 차 정상 속도 칸: 시멘트 도로(roadClass) · 광장 · 다리 · 강변도로. 황토 보행로(T.PATH)는 비포장 속도
export function isRoadSpeedTile(m, k) {
  if (k < 0 || k >= N) return false;
  const t = m.tile[k];
  return (m.roadClass?.[k] ?? 0) > RC.NONE || t === T.PLAZA || t === T.BRIDGE || m.express[k] !== EX.NONE || !!m.viaduct?.[k]; // 고가 진입로 위 상판
}
// 차 노면 3종 (성능 스펙 §4): 'road' 차도·다리·강변도로 · 'plaza' 차도가 아닌 광장 · 'offroad' 그 밖. road + plaza = isRoadSpeedTile
export function surfaceKind(m, k) {
  if (!isRoadSpeedTile(m, k)) return 'offroad';
  return m.tile[k] === T.PLAZA && !((m.roadClass?.[k] ?? 0) > RC.NONE) && m.express[k] === EX.NONE ? 'plaza' : 'road';
}
// 차가 칸 k 에 반폭 halfWidth 로 설 수 있는지: 물·랜드마크·선로 예약(포털 개구부·강변도로 띠 제외)을 반폭+0.25 안에서 검사
export function isDrivableTile(m, plan, k, halfWidth = CAR_HALF) {
  const r = halfWidth + 0.25, x0 = tx(k), z0 = tz(k), R = Math.ceil(r);
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    if (Math.hypot(dx, dz) > r) continue;
    const x = x0 + dx, z = z0 + dz;
    if (x < 0 || z < 0 || x >= NX || z >= NZ) return false;
    const j = z * NX + x, t = m.tile[j];
    if (t === T.WATER) return false;
    if (m.zone[j] === ZN.LANDMARK || (m.zone[j] === ZN.PARK && t !== T.ROAD && !m.viaduct?.[j])) return false; // 공원 위 고가 진입로는 지나감
    if (plan.railReserve[j] && !plan.portalMask[j] && m.express[j] === EX.NONE) return false; // 강변도로 띠는 한강 철교 고가 밑으로 지나감
  }
  return true;
}
// 같은 8방향/대각선 규칙으로 연결성만 검사 → 칸 경로 또는 null. roadsOnly 면 시멘트 도로 칸만
export function findDriveRoute(m, plan, startK, goalK, { roadsOnly = false, halfWidth = CAR_HALF } = {}) {
  const valid = (k) => (k === startK || k === goalK || !roadsOnly || plan.roadClass[k] > RC.NONE) && isDrivableTile(m, plan, k, halfWidth);
  return gridPath(valid, () => 1, startK, goalK);
}
