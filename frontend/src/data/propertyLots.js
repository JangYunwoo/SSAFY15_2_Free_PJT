// 서버 필지에는 맵 좌표가 없다. 동글스울 외부 배치는 이 표 하나를 정본으로 쓴다.
// +z가 건물 정면이며 rotY는 Three.js Y축 회전값이다. 좌표는 1.5배 넓힌 동글스울(WORLD_SCALE) 기준이다.
// 실제 서울 도로망(roads.json)으로 바꾸면서 정면이 차도 칸에 닿도록 다시 놓음 · 건물 배율(PROPERTY_SCALE)로 커진 뒤 다시 맞춤 (tests/propertyLots.test.js)

import { RESIDENCE_UNIT_BY_CODE } from './residences.js';
import { BUILDING_SCALE } from './landmarkSites.js';

// 크기: width·depth·height 는 모델 단위, 섬 위에선 랜드마크와 같은 배율(PROPERTY_SCALE)로 키움 (바닥·출입구·충돌체 모두)
export const PROPERTY_SCALE = BUILDING_SCALE;

export const PROPERTY_CLASS_LAYOUTS = Object.freeze({
  SMALL_GARAGE: Object.freeze({ label: '작은 차고', icon: '🅿️', width: 3.8, depth: 2.8, height: 2.8 }),
  WORKSHOP: Object.freeze({ label: '정비소', icon: '🔧', width: 5.0, depth: 3.4, height: 3.3 }),
  APARTMENT: Object.freeze({ label: '아파트', icon: '🏢', width: 4.7, depth: 2.9, height: 5.9 }), // 5층 (매물 미리보기 APT_301 과 같은 모양)
});

// 이름은 서버 필지 이름과 같게 (V20261026010834: 처음 주택으로 만든 이름을 차고 · 정비소 등급에 맞춤)
// retired: 새로 팔지 않는 매물 (V20261026041813 차고 · 정비소 판매 중지) — 건물은 섬 풍경으로 남기고 "매물 상세 보기" · 지도 핀은 내림
export const PROPERTY_LOTS = Object.freeze([
  // 101·301: 광화문광장 동쪽을 비우려고 경복궁 북쪽 102·202호 뒤 잔디로 (정면은 북쪽 빈 잔디) · 북쪽엔 문 앞 찻길 자리가 없어 걸어서 들어감 (walkIn · 택시는 문 앞으로 순간 이동)
  Object.freeze({ parcelCode: 'JONGNO-101', name: '종로 차고 101호', propertyClass: 'SMALL_GARAGE', x: -5, z: -62.75, rotY: Math.PI, walkIn: true , retired: true }),
  Object.freeze({ parcelCode: 'JONGNO-102', name: '종로 차고 102호', propertyClass: 'SMALL_GARAGE', x: -18, z: -42, rotY: 0 , retired: true }), // 내부순환로를 2차선으로 줄이며 북악 팔각정 북쪽 자리에선 입구가 차도에 안 닿아 통일로 쪽으로 (팔각정 언덕과 떨어지게)
  // 201 (정비소): 종로 큰길가에서 강동구 동쪽 빈 땅으로 (암사동 유적 남동쪽 · 정면은 서쪽 동네 길 · 이름·필지 코드는 그대로, 서버 district 는 마이그레이션으로 강동구)
  Object.freeze({ parcelCode: 'JONGNO-201', name: '강동 정비소 201호', propertyClass: 'WORKSHOP', x: 154, z: 44.5, rotY: -Math.PI / 2, gu: '강동구' , retired: true }),
  Object.freeze({ parcelCode: 'JONGNO-202', name: '종로 정비소 202호', propertyClass: 'WORKSHOP', x: 6.25, z: -57.25, rotY: 0 , retired: true }), // 내부순환로를 2차선으로 줄이며 입구가 차도 칸에 닿게 한 칸 남쪽으로
  Object.freeze({ parcelCode: 'JONGNO-301', name: '종로 하늘아파트 301호', propertyClass: 'APARTMENT', x: 3, z: -64.5, rotY: Math.PI, walkIn: true }),
]);

export const PROPERTY_LOT_BY_CODE = new Map(PROPERTY_LOTS.map((lot) => [lot.parcelCode, lot]));

export function propertyLotPoint(lot, localX = 0, localZ = 0) {
  const c = Math.cos(lot.rotY), s = Math.sin(lot.rotY);
  return { x: lot.x + localX * c + localZ * s, z: lot.z - localX * s + localZ * c };
}

export function propertyLotBounds(lot) {
  const layout = PROPERTY_CLASS_LAYOUTS[lot.propertyClass];
  const hw = layout.width * PROPERTY_SCALE / 2, hd = layout.depth * PROPERTY_SCALE / 2;
  const corners = [propertyLotPoint(lot, -hw, -hd), propertyLotPoint(lot, hw, -hd), propertyLotPoint(lot, hw, hd), propertyLotPoint(lot, -hw, hd)];
  return {
    x0: Math.min(...corners.map((p) => p.x)), x1: Math.max(...corners.map((p) => p.x)),
    z0: Math.min(...corners.map((p) => p.z)), z1: Math.max(...corners.map((p) => p.z)),
  };
}

export function propertyLotDoor(lot, gap = 0.9) {
  const layout = PROPERTY_CLASS_LAYOUTS[lot.propertyClass];
  return propertyLotPoint(lot, 0, layout.depth * PROPERTY_SCALE / 2 + gap);
}

// 길가 장식(가로등·나무·꽃·벤치·화분)을 비워 둘 자리: 필지 바닥 + 0.3 · 정면에서 출입구까지 앞마당 (폭 2.4)
//  (주거 건물은 residences.js clearOfResidences — 필지를 옮기면 그 자리 장식이 건물 안에 박히지 않게)
const rectOf = (pts) => ({ x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), z0: Math.min(...pts.map((p) => p.z)), z1: Math.max(...pts.map((p) => p.z)) });
export const PROPERTY_CLEAR = Object.freeze(PROPERTY_LOTS.flatMap((lot) => {
  const b = propertyLotBounds(lot), d = PROPERTY_CLASS_LAYOUTS[lot.propertyClass].depth * PROPERTY_SCALE / 2;
  return [{ x0: b.x0 - 0.3, x1: b.x1 + 0.3, z0: b.z0 - 0.3, z1: b.z1 + 0.3 }, rectOf([propertyLotPoint(lot, -1.2, d), propertyLotPoint(lot, 1.2, d), propertyLotPoint(lot, 1.2, d + 1.2), propertyLotPoint(lot, -1.2, d + 1.2)])];
}));
export const clearOfLots = (x, z, pad = 0) => !PROPERTY_CLEAR.some((r) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad);

export function mapParcelsToLots(parcels, warn = console.warn) {
  const mapped = [];
  for (const parcel of parcels || []) {
    const lot = PROPERTY_LOT_BY_CODE.get(parcel.parcelCode);
    if (!lot && RESIDENCE_UNIT_BY_CODE.has(parcel.parcelCode)) continue; // 주거 건물 세대: 자리는 residences.js (residenceBuildings 가 표시)
    if (!lot) {
      warn?.(`부동산 필지 ${parcel.parcelCode || '(코드 없음)'}의 동글스울 좌표가 없어 맵 표시를 건너뜁니다.`);
      continue;
    }
    mapped.push({ lot, parcel });
  }
  return mapped;
}

export function propertyStatusDisplay(status, price) {
  if (status === 'AVAILABLE') return { kind: 'available', title: '분양 중', subtitle: `${Number(price || 0).toLocaleString('ko-KR')}냥` };
  if (status === 'MINE') return { kind: 'mine', title: '내 집', subtitle: '' };
  return null;
}
