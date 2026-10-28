// 주거 건물 (단독주택·아파트·오피스텔): 위치·종류·세대를 데이터로 둠 → 옮기거나 늘릴 때 이 파일만 고침
//  세대(unit) 하나 = 서버 필지(property_parcels) 하나 = 회원이 사서 들어가는 집 하나 (구매·입장·가구는 기존 집과 같음)
//  건물 좌표는 propertyLots.js 처럼 프런트가 정본 (서버엔 좌표 없음) · +z 가 건물 정면, rotY 는 Three.js Y축 회전
//  배치 규칙(풀밭·차도에서 띄움·출입구가 차도에 닿음·건물 간격)은 tests/residences.test.js

import { BUILDING_SCALE } from './landmarkSites.js';

// 종류: 모델 바닥 크기(mw × md)·층 수·층당 세대 수·세대가 시작하는 층(그 아래는 로비)·층 높이·외관 스타일
//  섬 위 크기는 랜드마크와 같은 배율(RESIDENCE_SCALE, landmarkSites.js 의 건물형 배율) → w × d 는 배율을 곱한 실제 바닥 (충돌·배치 검사 기준)
//  층 높이는 모델 기준 (주민 키 1.7 보다 문·층이 높아 보이게, 주택은 벽 높이) · 섬 위에선 같이 커짐
//  yard: 단독주택 앞마당 깊이 (실제 칸) — 건물 정면과 출입구 사이 잔디 마당 + 낮은 울타리, 대문이 출입구
export const RESIDENCE_SCALE = BUILDING_SCALE;
const type = (o) => Object.freeze({ ...o, w: o.mw * RESIDENCE_SCALE, d: o.md * RESIDENCE_SCALE, yard: o.yard || 0 });
export const RESIDENCE_TYPES = Object.freeze({
  house: type({ label: '단독주택', icon: '🏡', mw: 3.0, md: 2.8, yard: 2.1, floors: 1, unitsPerFloor: 1, firstUnitFloor: 1, floorHeight: 2.4, style: 'HOUSE' }),
  apartment: type({ label: '아파트', icon: '🏢', mw: 4.6, md: 3.4, floors: 5, unitsPerFloor: 1, firstUnitFloor: 1, floorHeight: 1.9, style: 'APARTMENT' }),
  officetel: type({ label: '오피스텔', icon: '🏙️', mw: 4.2, md: 3.4, floors: 6, unitsPerFloor: 2, firstUnitFloor: 2, floorHeight: 1.8, style: 'OFFICETEL' }), // 예전 3.4 폭은 탑처럼 날씬해 보여서 넓힘
});

// 건물: 코드(세대 필지 코드의 앞부분)·이름·종류·자리 (송파구 남쪽 끝 단지 길 북쪽에 한 줄 · 석촌호수·롯데월드를 넓히면서 남쪽으로 옮김)
//  단독주택 3채(SONGPA-H1~H3)는 2026-10-26 철거 (마이그레이션 retire_songpa_houses · 산 값 환불) → 단독주택은 사서 빈 땅에 직접 놓음 (homeSites.js)
export const RESIDENCES = Object.freeze([
  Object.freeze({ code: 'SONGPA-APT1', name: '송파 햇살아파트', type: 'apartment', x: 124.5, z: 116.25, rotY: 0 }),
  Object.freeze({ code: 'SONGPA-OFT1', name: '송파 별빛오피스텔', type: 'officetel', x: 135, z: 116.25, rotY: 0 }),
]);
// 철거한 단독주택 자리: 도로망(roads.json)을 만든 입력이라 도로 계획에만 그대로 남김 (roadSource · roadQuality) — 빼면 도로 · 레이스 코스가 다시 만들어짐
//  섬 위에선 빈 잔디 (단지 길을 보고 집을 놓기 좋은 자리)
export const RETIRED_HOUSE_SITES = Object.freeze([
  Object.freeze({ code: 'SONGPA-H1', name: '송파 단독주택 1', type: 'house', x: 142.5, z: 114.6, rotY: 0 }),
  Object.freeze({ code: 'SONGPA-H2', name: '송파 단독주택 2', type: 'house', x: 148.9, z: 114.6, rotY: 0 }),
  Object.freeze({ code: 'SONGPA-H3', name: '송파 단독주택 3', type: 'house', x: 155.3, z: 114.6, rotY: 0 }),
]);
export const ROAD_PLAN_RESIDENCES = Object.freeze([...RESIDENCES, ...RETIRED_HOUSE_SITES]);

// 주거 단지 안 길: 도로망(roads.json)에 같이 들어감 (roadSource.buildFromSource) · 끝은 건물 출입구 옆 종점
export const RESIDENCE_LANES = Object.freeze([
  Object.freeze({ name: '송파 주거단지 길', points: Object.freeze([[123.3, 120], [156.5, 120]]) }),
]);

// 단지 길 가로등: 비워 둘 자리(건물 바닥·출입구 앞마당) 밖, 단지 길 가장자리에서 0.6칸 (tests/residences.test.js)
//  자동 배치(world.buildLamps)는 앞마당을 피하느라 단지 길에 하나만 남아서 직접 놓음 · 건물이 모두 북쪽이라 길 남쪽에
export const RESIDENCE_LAMPS = Object.freeze([
  Object.freeze({ x: 129.5, z: 121.6 }),  // 아파트·오피스텔 사이
  Object.freeze({ x: 138.8, z: 121.6 }),  // 오피스텔·단독주택 1 사이
  Object.freeze({ x: 152.1, z: 121.6 }),  // 단독주택 2·3 사이
]);

// 층 수: 종류의 기본 층(floors) + 서버가 더 푼 층 — 아파트 · 오피스텔 세대가 다 팔리면 서버가 바로 윗층부터 3개 층을 더 분양
//  (PropertyService.releaseFloorsIfSoldOut) · 매물 목록의 가장 높은 층으로 setResidenceFloors 가 맞춤 (줄지는 않음)
const grownFloors = new Map(); // 건물 코드 → 층 수 (기본보다 높을 때만)
export const residenceType = (b) => {
  const t = RESIDENCE_TYPES[b.type], floors = grownFloors.get(b.code);
  return floors > t.floors ? { ...t, floors } : t;
};

export function residencePoint(b, localX = 0, localZ = 0) {
  const c = Math.cos(b.rotY), s = Math.sin(b.rotY);
  return { x: b.x + localX * c + localZ * s, z: b.z - localX * s + localZ * c };
}

export function residenceBounds(b) {
  const { w, d } = residenceType(b), corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, z]) => residencePoint(b, x, z));
  return { x0: Math.min(...corners.map((p) => p.x)), x1: Math.max(...corners.map((p) => p.x)), z0: Math.min(...corners.map((p) => p.z)), z1: Math.max(...corners.map((p) => p.z)) };
}

// 출입구: 정면 가운데에서 (앞마당 +) gap 만큼 앞 (propertyLotDoor 와 같은 규칙) · 주택은 앞마당 대문 앞
export const residenceDoor = (b, gap = 0.9) => residencePoint(b, 0, residenceType(b).d / 2 + residenceType(b).yard + gap);

// 앞마당까지 포함한 땅 (주택만 건물보다 큼) — 풀밭·차도 간격·건물 간격 검사 기준
export function residenceLotBounds(b) {
  const { w, d, yard } = residenceType(b), corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2 + yard], [-w / 2, d / 2 + yard]].map(([x, z]) => residencePoint(b, x, z));
  return { x0: Math.min(...corners.map((p) => p.x)), x1: Math.max(...corners.map((p) => p.x)), z0: Math.min(...corners.map((p) => p.z)), z1: Math.max(...corners.map((p) => p.z)) };
}

// 세대: firstUnitFloor 층부터 꼭대기까지 층당 unitsPerFloor 개 · 호수는 층 + 두 자리 순번 (301, 302 … 1001)
const unitOf = (b, floor, slot) => {
  const t = RESIDENCE_TYPES[b.type], no = `${floor}${String(slot + 1).padStart(2, '0')}`;
  return { parcelCode: `${b.code}-${no}`, building: b.code, floor, slot, no, name: t.floors === 1 && t.unitsPerFloor === 1 ? b.name : `${b.name} ${no}호` };
};
export function residenceUnits(b) {
  const t = residenceType(b), units = [];
  for (let floor = t.firstUnitFloor; floor <= t.floors; floor++) for (let slot = 0; slot < t.unitsPerFloor; slot++) units.push(unitOf(b, floor, slot));
  return units;
}

// 엘리베이터 버튼판 층 목록 (꼭대기부터): 1층은 로비, 층마다 그 층 호수
export function elevatorFloors(b) {
  const units = residenceUnits(b), out = [];
  for (let floor = residenceType(b).floors; floor >= 1; floor--) {
    const nos = units.filter((u) => u.floor === floor).map((u) => u.no).join('·');
    out.push({ floor, note: floor === 1 ? (nos ? `로비 · ${nos}호` : '로비') : `${nos}호` });
  }
  return out;
}

export const RESIDENCE_UNITS = Object.freeze(RESIDENCES.flatMap(residenceUnits)); // 처음 지은 세대 (기본 층까지)
export const RESIDENCE_BY_CODE = new Map(RESIDENCES.map((b) => [b.code, b]));
// 필지 코드 → 세대: 건물 코드 + '-' + 호수 (SONGPA-APT1-501) · 서버가 더 푼 윗층 세대(601 …)도 알아봄
function residenceUnitOf(code) {
  const b = typeof code === 'string' && RESIDENCES.find((r) => code.startsWith(`${r.code}-`));
  const m = b && /^(\d{1,2})(\d{2})$/.exec(code.slice(b.code.length + 1));
  if (!m) return null;
  const t = RESIDENCE_TYPES[b.type], floor = +m[1], slot = +m[2] - 1;
  return floor >= t.firstUnitFloor && slot >= 0 && slot < t.unitsPerFloor ? unitOf(b, floor, slot) : null;
}
export const RESIDENCE_UNIT_BY_CODE = Object.freeze({ has: (code) => !!residenceUnitOf(code), get: (code) => residenceUnitOf(code) || undefined });

// 서버 매물 목록의 가장 높은 층으로 건물 층 수를 맞춤 → 층이 늘어난 건물 코드 목록 (건물 다시 그리기 · residenceBuildings.update)
export function setResidenceFloors(parcels = []) {
  const top = new Map();
  for (const p of parcels) { const u = residenceUnitOf(p?.parcelCode); if (u) top.set(u.building, Math.max(top.get(u.building) || 0, u.floor)); }
  const grown = [];
  for (const [code, floors] of top) {
    if (floors > residenceType(RESIDENCE_BY_CODE.get(code)).floors) { grownFloors.set(code, floors); grown.push(code); }
  }
  return grown;
}

// 비워 둘 자리: 건물 바닥(CLEAR_PAD 만큼 넓게) + 출입구 앞마당(정면에서 출입구 너머 APRON_BEYOND 까지, 폭 APRON_W)
//  가로등·나무·꽃·벤치·덤불이 이 안에 놓이지 않음 · (world.buildLamps·scatter·buildFlowers, props.buildProps)
export const CLEAR_PAD = 0.4, APRON_W = 1.8, APRON_BEYOND = 2.2; // 앞마당은 단지 길 건너편까지 (출입구 맞은편 가로등·벤치가 입구를 가리지 않게)
const rectOf = (pts) => ({ x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), z0: Math.min(...pts.map((p) => p.z)), z1: Math.max(...pts.map((p) => p.z)) });
export function residenceClearRects(b) {
  const { d, yard } = residenceType(b), r = residenceLotBounds(b), front = d / 2 + yard, reach = front + 0.9 + APRON_BEYOND;
  return [
    { x0: r.x0 - CLEAR_PAD, x1: r.x1 + CLEAR_PAD, z0: r.z0 - CLEAR_PAD, z1: r.z1 + CLEAR_PAD },
    rectOf([[-APRON_W / 2, front], [APRON_W / 2, front], [APRON_W / 2, reach], [-APRON_W / 2, reach]].map(([x, z]) => residencePoint(b, x, z))),
  ];
}
export const RESIDENCE_CLEAR = Object.freeze(RESIDENCES.flatMap(residenceClearRects));
// (x, z) 가 비워 둘 자리에서 pad 넘게 떨어져 있는지
export const clearOfResidences = (x, z, pad = 0, rects = RESIDENCE_CLEAR) => !rects.some((r) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad);
