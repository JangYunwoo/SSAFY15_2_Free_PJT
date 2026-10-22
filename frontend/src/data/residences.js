// 주거 건물 (단독주택·아파트·오피스텔): 위치·종류·세대를 데이터로 둠 → 옮기거나 늘릴 때 이 파일만 고침
//  세대(unit) 하나 = 서버 필지(property_parcels) 하나 = 회원이 사서 들어가는 집 하나 (구매·입장·가구는 기존 집과 같음)
//  건물 좌표는 propertyLots.js 처럼 프런트가 정본 (서버엔 좌표 없음) · +z 가 건물 정면, rotY 는 Three.js Y축 회전
//  배치 규칙(풀밭·차도에서 띄움·출입구가 차도에 닿음·건물 간격)은 tests/residences.test.js

// 종류: 바닥 크기(w × d)·층 수·층당 세대 수·세대가 시작하는 층(그 아래는 로비)·외관 스타일
export const RESIDENCE_TYPES = Object.freeze({
  house: Object.freeze({ label: '단독주택', icon: '🏡', w: 3.0, d: 2.8, floors: 1, unitsPerFloor: 1, firstUnitFloor: 1, floorHeight: 2.6, style: 'HOUSE' }),
  apartment: Object.freeze({ label: '아파트', icon: '🏢', w: 4.6, d: 3.4, floors: 5, unitsPerFloor: 1, firstUnitFloor: 1, floorHeight: 1.5, style: 'APARTMENT' }),
  officetel: Object.freeze({ label: '오피스텔', icon: '🏙️', w: 3.4, d: 3.4, floors: 6, unitsPerFloor: 2, firstUnitFloor: 2, floorHeight: 1.6, style: 'OFFICETEL' }),
});

// 건물: 코드(세대 필지 코드의 앞부분)·이름·종류·자리 (송파구 남쪽 단지 길 양옆, 위치 시험용)
export const RESIDENCES = Object.freeze([
  Object.freeze({ code: 'SONGPA-APT1', name: '송파 햇살아파트', type: 'apartment', x: 126, z: 101.1, rotY: 0 }),
  Object.freeze({ code: 'SONGPA-OFT1', name: '송파 별빛오피스텔', type: 'officetel', x: 132, z: 101.1, rotY: 0 }),
  Object.freeze({ code: 'SONGPA-H1', name: '송파 단독주택 1', type: 'house', x: 118.5, z: 106.6, rotY: Math.PI }),
  Object.freeze({ code: 'SONGPA-H2', name: '송파 단독주택 2', type: 'house', x: 123.5, z: 106.6, rotY: Math.PI }),
  Object.freeze({ code: 'SONGPA-H3', name: '송파 단독주택 3', type: 'house', x: 128.5, z: 106.6, rotY: Math.PI }),
]);

// 주거 단지 안 길: 도로망(roads.json)에 같이 들어감 (roadSource.buildFromSource) · 끝은 건물 출입구 옆 종점
export const RESIDENCE_LANES = Object.freeze([
  Object.freeze({ name: '송파 주거단지 길', points: Object.freeze([[114.1, 104], [133.5, 104]]) }),
]);

export const residenceType = (b) => RESIDENCE_TYPES[b.type];

export function residencePoint(b, localX = 0, localZ = 0) {
  const c = Math.cos(b.rotY), s = Math.sin(b.rotY);
  return { x: b.x + localX * c + localZ * s, z: b.z - localX * s + localZ * c };
}

export function residenceBounds(b) {
  const { w, d } = residenceType(b), corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, z]) => residencePoint(b, x, z));
  return { x0: Math.min(...corners.map((p) => p.x)), x1: Math.max(...corners.map((p) => p.x)), z0: Math.min(...corners.map((p) => p.z)), z1: Math.max(...corners.map((p) => p.z)) };
}

// 출입구: 정면 가운데에서 gap 만큼 앞 (propertyLotDoor 와 같은 규칙)
export const residenceDoor = (b, gap = 0.9) => residencePoint(b, 0, residenceType(b).d / 2 + gap);

// 세대: firstUnitFloor 층부터 꼭대기까지 층당 unitsPerFloor 개 · 호수는 층 + 두 자리 순번 (301, 302 …)
export function residenceUnits(b) {
  const t = residenceType(b), units = [];
  for (let floor = t.firstUnitFloor; floor <= t.floors; floor++) for (let slot = 0; slot < t.unitsPerFloor; slot++) {
    const no = `${floor}${String(slot + 1).padStart(2, '0')}`;
    units.push({ parcelCode: `${b.code}-${no}`, building: b.code, floor, slot, no, name: t.unitsPerFloor * (t.floors - t.firstUnitFloor + 1) === 1 ? b.name : `${b.name} ${no}호` });
  }
  return units;
}

export const RESIDENCE_UNITS = Object.freeze(RESIDENCES.flatMap(residenceUnits));
export const RESIDENCE_UNIT_BY_CODE = new Map(RESIDENCE_UNITS.map((u) => [u.parcelCode, u]));
export const RESIDENCE_BY_CODE = new Map(RESIDENCES.map((b) => [b.code, b]));
