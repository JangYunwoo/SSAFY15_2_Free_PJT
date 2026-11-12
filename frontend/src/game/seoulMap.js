// 서울 타일맵 생성 (순수 데이터 — DOM/three 없이 동작)
// 좌표: x = 동(+)/서(-), z = 남(+)/북(-). 1타일 = 1유닛 ≈ 147m
import { GU as GU0, ROWS } from './seoulData.js';
import { rng } from './rng.js';
import { NX, NZ, NX0, NZ0, HX, HZ, T, WK, ZN, EX, RC, geo, geoRaw, W, WXZ, WORLD_SCALE, warpZ, baseRow, RIVER_D } from './mapConst.js';
import { planTransport } from './transportPlan.js';
import { isRoadSpeedTile, surfaceKind } from './roadPlan.js';
import { LANDMARK_SITES, BUILDING_SCALE } from '../data/landmarkSites.js';
import { paintFarmIsland } from './farmIsland.js';
import { HAN_PARKS, HAN_ROAD_D, VIADUCT_MIN_D, hanParkAt, hanRoadDist, inParkFill } from './hanParks.js';
import { paintDowntown } from './gangnamCity.js';
import { paintIndustrial } from './gasanIndustrial.js';
import { paintYeouidoFloor } from './yeouidoFloor.js';
import { paintChangpowon } from './changpowonGarden.js';
import { paintLicenseYard } from './licenseYard.js';
import { paintPlateau } from './licenseHill.js';
import { paintBotanicPark } from './botanicPark.js';
import ROADS from '../data/roads.json' with { type: 'json' };
import { roseTunnelPlan, onRoseTunnel } from './roseTunnelPlan.js';
const ROSE_TUNNEL_CLEAR = 1.0; // 장미터널·둘레 돌길 둘레로 나무·길가 소품을 비우는 폭 (칸)

export { NX, NZ, GU, HX, HZ, T, WK, ZN, EX, RC, geo, W, WXZ, WORLD_SCALE };
// 맵 배율: 맵(칸·건물·나무)은 그대로 두고 섬 위의 사람·차·카메라를 1/MAP_SCALE 로 줄여서
// 맵 전체가 MAP_SCALE 배 커진 것처럼 보이게 함 (걷는 속도도 같이 줄어 이동 시간이 늘어남)
export const MAP_SCALE = 2;
export const ACTOR = 1 / MAP_SCALE;
// 섬 위 사람·동물 크기: ACTOR 보다 크게 (주민 키 1.7 × 0.8 = 1.36 · 1.0배 가게 문 1.85 의 3/4 쯤)
//  차·도로·걷는 속도(이동 시간)·카메라 거리 말고 몸 크기에 붙은 것만 (수상택시·트램 안에선 ACTOR 로 줄여 지붕 아래에)
export const PERSON = 0.8;
// 서울 본토 동쪽 외해. 교통 계획이 서울의 길·선로를 바꾸지 않도록 마지막에 그린다.
export const GANGDONG_PIER_TARGET = Object.freeze(WXZ([119.5, -10.5]));
// 강원 아일랜드는 출발지(강동 선착장)를 따라 한강 넓히기(RIVER_D)만큼 남쪽으로 — 항로 길이·방향은 그대로
export const GANGWON_ISLAND = Object.freeze({ x: W(170), z: W(-78) + RIVER_D, rx: W(27), rz: W(24) });
// 데크는 남쪽 해안에서 바다로 뻗고, 정박한 택시는 기존 자리에 둔다.
export const GANGWON_PIER = Object.freeze({
  id: 'gangwon', name: '강원 아일랜드', x: GANGWON_ISLAND.x,
  shore: GANGWON_ISLAND.z + GANGWON_ISLAND.rz - 0.5, dir: 1,
  mooredAt: [GANGWON_ISLAND.x + 1.35, GANGWON_ISLAND.z + GANGWON_ISLAND.rz + 0.9],
});
export function onGangwonIsland(x, z) {
  const { x: cx, z: cz, rx, rz } = GANGWON_ISLAND;
  return ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2 <= 1;
}
// 구 중심(c)도 넓힌 좌표로
const GU = GU0.map((g) => ({ ...g, c: WXZ(g.c) }));
const GI = Object.fromEntries(GU.map((g, i) => [g.name, i]));

// ---------- 하천 (경위도 폴리라인, 반폭 타일) ----------
const STREAMS = [
  { name: '중랑천', w: 0.9, pts: [[127.054, 37.692], [127.056, 37.678], [127.051, 37.672], [127.052, 37.665], [127.058, 37.645], [127.066, 37.625], [127.072, 37.607], [127.071, 37.592], [127.063, 37.578], [127.054, 37.566], [127.047, 37.557], [127.040, 37.548], [127.0405, 37.539]] }, // 하구는 곧게 남쪽으로 (성수대교 북단 진입로 동쪽에 붙지 않게)
  { name: '청계천', w: 1.05, xz: [[-3.9, -0.5], ...[[20, -0.2], [30, 0.1], [37, 0.4], [42.4, 0.8], [43.6, 0.6]].map(WXZ)] }, // 마지막 점: 넓힌 칸에서도 중랑천에 닿게 // 광화문광장 앞(x −5)에서 시작해 3칸 폭(z −2~1) 곧은 물길로 청계광장 남쪽을 지나 동쪽으로 (첫 점은 섬 좌표 · 광장 돌다리는 gwanghwamunPlaza.js 걷는 판)
  { name: '안양천', w: 0.9, pts: [[126.889, 37.432], [126.888, 37.455], [126.884, 37.478], [126.878, 37.497], [126.873, 37.515], [126.872, 37.530], [126.869, 37.545], [126.862, 37.558]] },
  // 탄천: 잠실야구장 북쪽에서 서쪽으로 꺾어 잠실한강공원 서쪽 끝(코엑스 동쪽)으로 한강에 들어감 — 공원을 가로지르지 않게 (실제보다 서쪽 · 섬 좌표 · 예전 경위도 [127.112, 37.468] [127.103, 37.483] [127.091, 37.497] [127.078, 37.509] [127.071, 37.520] [127.068, 37.530])
  { name: '탄천', w: 0.9, xz: [[122.6, 131.1], [114.5, 114], [103.7, 98.1], [95, 88.3], [87, 86.6], [84.2, 84.6], [83.6, 78], [83.2, 70], [82.9, 36.6]] },
  { name: '양재천', w: 0.6, pts: [[127.020, 37.469], [127.040, 37.476], [127.058, 37.484], [127.076, 37.493], [127.090, 37.497]] },
  // 샛강: 여의도를 넓히려고 가운데를 남쪽으로 6칸 (양 끝 한강 하구는 그대로 · 섬 좌표 · 예전 경위도 [126.951, 37.5185] [126.938, 37.5148] [126.927, 37.5178] [126.917, 37.5238] [126.906, 37.5325])
  { name: '샛강', w: 1.0, xz: [[-22.6, 63.1], [-27.5, 75], [-34.3, 83.8], [-44.2, 80.4], [-53.2, 73.6], [-60, 64], [-63.1, 57.7]] },
];

// 한강 다리 (이름, lon, 다리 중심 위도, 동서 타일 보정, 기울기°)
// 동글서울엔 간격을 넉넉히 두고 꼭 필요한 다리만 (서→동): 서쪽 · 여의도 · 노들섬 · 반포(무지개분수) · 성수 · 잠실
//  기울기: 남북선 기준 (+ 남쪽 끝이 동쪽) · 실제 방향(OSM, shared/seoul-han-bridges.src.json)을 강둑에 직각 ±15° 안으로 (src/game/bridgeAngles.js · tests/bridgeAngles.test.js)
//  가운데는 예전 남북 다리 자리 그대로 (동서 타일 보정 열 · 그 열의 강 가운데)
export const BRIDGES = [
  ['양화대교', 126.9033, 37.546, 0, -14.2], ['마포대교', 126.9345, 37.533, 0, -21.5],
  ['한강대교', 126.9595, 37.520, 4, -9.2], // 노들섬 텃밭 동쪽으로 진입 공간 확보 · 6칸 다리의 서쪽 인도가 섬 동쪽 끝에 바로 붙음 (섬에 걸치면 상판이 끊김)
  ['반포대교', 126.9963, 37.515, 0, 9.1],
  ['성수대교', 127.0345, 37.534, 0, 0], // 실제 −2.9° ≈ 남북 · 북단 동쪽 서울숲 출입구가 진입로 옆구리에 붙지 않게 남북 그대로 (강둑 직각 −14° 에서 15° 안)
  ['잠실대교', 127.0925, 37.526, 0, 10.3],
  // 서쪽 끝 · 동쪽 끝 (가운데를 바로: 하구처럼 넓은 서쪽 · 강이 남북으로 굽는 동쪽은 남북 칸 줄로 강둑을 못 찾음) · 기울기는 강둑 직각 ±15° 안 (bridgeAngles.js)
  ['가양대교', 126.8612, 37.5677, 0, -27.7, [-96, 10]],   // 하구처럼 넓은 서쪽 · 강둑이 북서 → 남동으로 비스듬함
  ['천호대교', 127.1163, 37.5425, 0, 50.2, [128, 31]],     // 잠실대교 동쪽에서 북동(바다 쪽)으로 흘러 나가는 한강을 직각으로 · 잠실철교(2호선) 자리에서 북동쪽으로 12칸 (철교 자리는 그대로) · 암사 부지 남서쪽
];

// 랜드마크 배치 (중심 x,z / 반폭 hw, hd) — 3D 모양은 landmarks.js
// zone: 1 랜드마크(건물·길 금지) 2 공원(나무 OK)
// door: 출입구(상대좌표) → 길이 이어지는 지점
// 좌표(x, z)는 넓히기 전(1배) 값 — 맨 끝 map 에서 W() 로 넓힘. 크기(hw, hd)·door(부지 기준 상대 좌표)는 그대로
export const LANDMARKS = [
  // 강북
  { id: 'gyeongbok', gu: '종로구', x: 0.5, z: -15, hw: 6.5, hd: 7.5, zone: 1, ground: 'plaza', door: [0, 8] },
  { id: 'gwanghwamun', gu: '종로구', x: 0.5, z: -4, hw: 7, hd: 8.5, zone: 1, door: [0, 8] },   // 바닥은 잔디 칸 그대로 (벽돌 마당 · 꽃밭은 gwanghwamunPlaza.js 모델) · 출입구(지도 핀·살펴보기)는 남쪽 돌다리 북쪽 끝 (부지 안 · 남쪽 밖은 청계천 물길)
  { id: 'cityhall', gu: '중구', x: 0.5, z: -4, hw: 5.5, hd: 8.5, zone: 1, door: [0.6, 1.275] },   // 서울시청 (광화문광장 서쪽 · 자리는 landmarkSites anchor) · 바닥은 잔디 칸 그대로 (벽돌 앞마당 · 건물은 cityHall.js 모델) · 출입구는 현관 앞 (건물이 동쪽 광장을 봄 · z 는 광장 분수와 같은 cityHall.js CITY_HALL.oz)
  { id: 'cheonggye', gu: '종로구', x: 8.7, z: -1.3, hw: 4, hd: 3, zone: 1, ground: 'plaza', door: [-4.5, 0] },   // 청계광장 (청계천 시작) — 광화문광장 동쪽 · 출입구는 광장 쪽 틈
  { id: 'ddp', gu: '중구', x: 20.5, z: 4.5, hw: 3.2, hd: 2.3, zone: 1, ground: 'grass', door: [-0.3, 1.3] }, // 설명 E · 길찾기 자리: 비스듬한 타원 건물 남쪽 (청계천 쪽) · 바닥은 보도블럭 없이 잔디
  { id: 'namsan', gu: '중구', x: 8, z: 12, hw: 6.5, hd: 6, zone: 2, door: [-6.5, 0] },
  { id: 'namsan_cafe', gu: '용산구', x: 2.5, z: 27.5, hw: 4, hd: 2.4, zone: 1, door: [0, 3] },   // 남산 숲속 카페 (옛 국립중앙박물관 자리 · 바닥은 잔디 그대로, 테라스 돌바닥은 모델이 깖) · 출입구는 남쪽 디딤돌 길
  { id: 'seoulforest', gu: '성동구', x: 36, z: 11, hw: 5, hd: 3.5, zone: 2, door: [-5, 0] },
  { id: 'seongsu', gu: '성동구', x: 47.5, z: 12.5, hw: 3, hd: 1.8, zone: 1, ground: 'plaza', door: [0, 2.1] },     // 성수동 카페거리 (스트리트 스냅)
  { id: 'childrenpark', gu: '광진구', x: 63.5, z: 8.5, hw: 4, hd: 3.5, zone: 2, door: [0, 3.5] },
  { id: 'gyeongdong', gu: '동대문구', x: 37.5, z: -13.5, hw: 3.4, hd: 2, zone: 1, ground: 'plaza', door: [0, 2.6] },
  { id: 'rosepark', gu: '중랑구', x: 60.5, z: -34, hw: 1.8, hd: 5, zone: 1, door: [1.8, 0] }, // 장미 정원 (roseGarden.js): 바닥은 잔디 그대로 · 돌길은 모델이 깖 · 크기·출입구는 landmarkSites.js
  { id: 'changpowon', gu: '도봉구', x: 42, z: -93, hw: 3.5, hd: 3, zone: 2, door: [0, 3] },
  // 창동·상계권 서울아레나 · 과거 잠실/중랑 공사장은 이 부지 하나로 통합한다.
  { id: 'coopsite', gu: '노원구', x: -7, z: 1.5, hw: 4.2, hd: 3.0, zone: 1, ground: 'plaza', door: [0, 3.1] },
  { id: 'itaewon', gu: '용산구', x: 11.5, z: 21, hw: 2.6, hd: 1.7, zone: 1, ground: 'plaza', door: [0, -2] },     // 이태원 지구촌 축제 (퍼레이드)
  { id: 'karaoke', gu: '마포구', x: -34.5, z: 6.8, hw: 1.7, hd: 1.4, zone: 1, ground: 'plaza', door: [0, 1.6] },      // 홍대 코인노래방 (리듬게임)
  { id: 'clawshop', gu: '마포구', x: -31.2, z: 6.6, hw: 1.7, hd: 1.4, zone: 1, ground: 'plaza', door: [0, 1.6] },     // 홍대 인형뽑기 가게 (코인노래방과 같은 크기 · 5×4칸)
  { id: 'hongdaePark', gu: '마포구', x: -24.5, z: 13, hw: 3.5, hd: 3, zone: 1, ground: 'plaza', door: [0, 3.2] },   // 홍대 놀이터 (홍대 거리 서쪽 끝 · 그래피티 벽 · 놀이 타워 · hongdaePlayground.js)
  { id: 'license', gu: '노원구', x: 54, z: -77, hw: 4.6, hd: 3.4, zone: 1, ground: 'plaza', door: [0, 3.6] },          // 도봉운전면허시험장 (카트 레이싱)
  { id: 'worldcup', gu: '마포구', x: -46, z: -4, hw: 4.8, hd: 4, zone: 1, ground: 'plaza', door: [0, 4.3] },
  // 상점 (가게 안으로 들어갈 수 있음 — interior.js)
  // 옷가게는 성수동 카페거리(스트리트 스냅) 바로 뒤에 있어서 가려졌음 → 같은 줄 동쪽 빈 땅으로 (어린이대공원 앞)
  { id: 'boutique', gu: '성동구', x: 55.5, z: 11.5, hw: 2.6, hd: 2.2, zone: 1, ground: 'plaza', door: [0, 2.6] },  // 성수동 옷가게
  { id: 'salon', gu: '마포구', x: -31.8, z: 2.2, hw: 2.6, hd: 2.2, zone: 1, ground: 'plaza', door: [0, 2.6] },     // 홍대 미용실 (2호선 철길 북쪽 · 자리는 landmarkSites.js)
  { id: 'cardealer', gu: '노원구', x: 60, z: -65, hw: 4.8, hd: 2.4, zone: 1, ground: 'plaza', door: [-1.615, 2.6] },   // VOVOL 자동차 매장 (기존 위치 · 모델 왼쪽 현관에 접근로 연결)
  { id: 'bank', gu: '영등포구', x: -29.2, z: 27.5, hw: 3.3, hd: 2.5, zone: 1, ground: 'plaza', door: [0, 3.0] },   // 동글서울 은행 (한국은행 구 본관 모델 · 여의도 국회의사당과 63빌딩 사이 · 로또 · 대출)
  // 강남
  { id: 'botanic', gu: '강서구', x: -84.7, z: -5.6, hw: 3, hd: 2.4, zone: 1, ground: 'plaza', door: [3.3, 0] },     // 마곡 서울식물원 (물 주기)
  { id: 'gimpo', gu: '강서구', x: -104, z: 4, hw: 7, hd: 3.5, zone: 1, ground: 'road', door: [7.5, 0] },
  { id: 'mokdong', gu: '양천구', x: -61, z: 25, hw: 3, hd: 2, zone: 1, ground: 'plaza', door: [0, 2.3] },
  { id: 'gocheok', gu: '구로구', x: -65, z: 48.5, hw: 3.2, hd: 3.2, zone: 1, ground: 'plaza', door: [0, 3.5] },
  { id: 'gasan', gu: '금천구', x: -55, z: 62, hw: 2.4, hd: 2.4, zone: 1, ground: 'plaza', door: [0, 2.6] },
  { id: 'assembly', gu: '영등포구', x: -36, z: 22.5, hw: 3, hd: 2.4, zone: 1, ground: 'plaza', door: [0, 2.6] },
  { id: 'b63', gu: '영등포구', x: -23.5, z: 29.5, hw: 1.8, hd: 1.8, zone: 1, ground: 'plaza', door: [-2, 0] },
  { id: 'noryangjin', gu: '동작구', x: -19, z: 38.5, hw: 4, hd: 2.1, zone: 1, ground: 'plaza', door: [0, 2] },
  { id: 'artscenter', gu: '서초구', x: 23, z: 63, hw: 3.4, hd: 2.6, zone: 1, ground: 'plaza', door: [0, -2.8] },
  { id: 'coex', gu: '강남구', x: 50, z: 41, hw: 3.6, hd: 4.4, zone: 1, ground: 'plaza', door: [0, -4.6] }, // 봉은사와 띄우고 사이를 앞마당으로 (선로가 끼어들지 않게)
  { id: 'bongeunsa', gu: '강남구', x: 50, z: 33.5, hw: 2.2, hd: 1.6, zone: 1, ground: 'plaza', door: [0, 1.8] },
  { id: 'gangnamstn', gu: '강남구', x: 31, z: 49, hw: 1.6, hd: 1.6, zone: 1, ground: 'plaza', door: [0, 1.8] },
  // 성형외과·가구점: 실제 자리는 landmarkSites.js (강남역 북쪽 한 줄에 나란히 · 가구점 서쪽 · 성형외과 동쪽)
  { id: 'clinic', gu: '강남구', x: 44, z: 53.5, hw: 2.6, hd: 2.2, zone: 1, ground: 'plaza', door: [0, 2.6] },     // 성형외과 (강남역 동쪽)
  { id: 'furniture', gu: '강남구', x: 55, z: 62, hw: 2.6, hd: 2.2, zone: 1, ground: 'plaza', door: [0, 2.6] },    // 가구거리 (코엑스 남쪽)
  { id: 'homedecor', gu: '강남구', x: 55, z: 62, hw: 2.6, hd: 2.2, zone: 1, ground: 'plaza', door: [0, 2.6] },    // 논현 홈데코 (가구점 서쪽 길 건너 · 자리는 landmarkSites anchor)
  { id: 'ballpark', gu: '송파구', x: 66.3, z: 40.5, hw: 2.5, hd: 2.9, zone: 1, ground: 'plaza', door: [0, 3.1] },  // 잠실야구장 (홈런 더비) — 자리는 landmarkSites.js (롯데월드 동쪽 잔디)
  { id: 'lotte', gu: '송파구', x: 74.5, z: 37.5, hw: 2.2, hd: 2.2, zone: 1, ground: 'plaza', door: [0, 2.4] },
  { id: 'seokchon', gu: '송파구', x: 75, z: 42.5, hw: 3.6, hd: 2.3, zone: 1, door: [0, -2.4] },
  { id: 'amsa', gu: '강동구', x: 93, z: 3, hw: 3.2, hd: 2.4, zone: 1, ground: 'path', door: [0, 2.6] },
  // 한강 위/섬
  { id: 'nodeul', gu: '용산구', x: -10.5, z: 33.5, hw: 2.4, hd: 1.0, zone: 1, island: true },
  { id: 'sebitseom', gu: '서초구', x: 10.5, z: 36.5, hw: 1.6, hd: 1.0, zone: 1, inRiver: true },
].map((L) => ({ ...L, x0: L.x, z0: L.z, x: W(L.x), z: warpZ(W(L.x), W(L.z)) })); // 한강 남쪽은 강을 넓힌 만큼 아래로 (mapConst warpZ)
// 랜드마크에 붙은 자리(NPC·과일·스폰 등): 넓히기 전 좌표를 그 랜드마크가 옮겨 간 만큼 같이 옮김
//  부지 크기는 그대로라 그냥 1.5배로 늘리면 부지 밖으로 나가 버림
export function nearLandmark(id, x, z) {
  const L = LANDMARKS.find((l) => l.id === id), s = L.scale || 1; // 랜드마크가 커진 만큼 붙은 자리도 가운데에서 멀어짐
  return [L.x + (x - L.x0) * s, L.z + (z - L.z0) * s];
}

// 숲(산이 있던 자리 → 평지 숲 · 남산·북악산은 그 위에 낮은 언덕 높이를 따로 얹음: terrainHeight.js)
export const FORESTS = [
  ['북한산', 126.985, 37.665, 13], ['도봉산', 127.018, 37.692, 7], ['수락산', 127.078, 37.688, 6], ['불암산', 127.093, 37.650, 5],
  ['관악산', 126.957, 37.447, 11], ['청계산', 127.040, 37.437, 7], ['우면산', 127.005, 37.468, 4], ['아차산', 127.104, 37.568, 4],
  ['인왕산', 126.958, 37.585, 3.5], ['북악산', 126.982, 37.597, 5.5], ['안산', 126.942, 37.578, 2.5], ['대모산', 127.080, 37.474, 4], ['봉산', 126.902, 37.613, 3], ['개화산', 126.808, 37.580, 3],
];
// 건물 스타일 강제 구역
export const STYLE_RECTS = [
  { style: 'hanok', x0: 8, x1: 15, z0: -21, z1: -10 },      // 북촌 한옥마을
  { style: 'apt', x0: -70, x1: -52, z0: 18, z1: 32 },       // 목동 아파트 단지
  { style: 'office', x0: -60, x1: -49, z0: 57, z1: 68 },    // 가산디지털단지
  { style: 'office', x0: -36, x1: -24, z0: 20, z1: 31 },    // 여의도
  { style: 'office', x0: 24, x1: 60, z0: 36, z1: 52 },      // 테헤란로
  { style: 'apt', x0: 62, x1: 82, z0: 26, z1: 36 },         // 잠실
].map((r) => { const cx = W((r.x0 + r.x1) / 2); return { ...r, x0: W(r.x0), x1: W(r.x1), z0: warpZ(cx, W(r.z0)), z1: warpZ(cx, W(r.z1)) }; });

const EXPRESS_MIN = Math.round(W(24)); // 이보다 짧게 끊긴 강변도로 조각(작은 섬 둘레 등)은 만들지 않음
const HAN_WIDEN = 1;
// 한강공원 고가 진입로: 공원 위를 높게 건너 비탈(BRIDGE_RAMP 3칸)로 내려와 옮긴 강변도로(공원 깊이 칸)에서 땅에 닿음 · 그 너머 땅 위 진입로
const VIADUCT_OVER = 1, VIADUCT_LAND = 2;
export const BRIDGE_W = 6; // 한강 다리 폭 (칸): 인도 1 · 차도 4(4차선) · 인도 1
// 실제 위치로 옮김 (src/data/landmarkSites.js): 경위도 → geo · 다리 동쪽 규칙 · 개별 보정 dx·dz · 게임 전용은 anchor 옆
//  x0·z0(넓히기 전 좌표)는 그대로 → nearLandmark 로 붙인 자리(NPC·과일·스폰)도 랜드마크가 옮겨 간 만큼 같이 옮겨짐
{
  const bridgeEastEdge = (name) => { const [bn, lon, lat, offsetX = 0] = BRIDGES.find((b) => b[0] === name); const [bx] = geoRaw(lon, lat); return Math.floor(bx + HX) + Math.round(W(offsetX)) - 2 + BRIDGE_W - HX; };
  const moved = new Map();
  // 크기 배율: 부지 반폭·출입구 오프셋 (3D 모델·충돌체는 landmarks.js 가 같은 배율로)
  //  반폭은 0.5칸 단위(부지가 칸을 꽉 채움) · 출입구는 부지 끝에서 바깥으로 떨어진 거리를 그대로 (그 칸이 길과 이어짐)
  const half = (v) => Math.max(0.5, Math.round(v * 2) / 2);
  for (const L of LANDMARKS) {
    if (LANDMARK_SITES[L.id]?.door) L.door = LANDMARK_SITES[L.id].door.slice(); // 출입구를 다른 쪽으로 (배율 전 단위)
    const sc = LANDMARK_SITES[L.id]?.scale ?? BUILDING_SCALE, size = LANDMARK_SITES[L.id]?.size, hw = size ? size[0] : half(L.hw * sc), hd = size ? size[1] : half(L.hd * sc);
    if (L.door) L.door = L.door.map((v, i) => { const h = i ? L.hd : L.hw, nh = i ? hd : hw; return Math.abs(v) >= h ? Math.sign(v) * (nh + Math.abs(v) - h) : v * sc; });
    L.scale = sc; L.hw = hw; L.hd = hd;
  }
  const place = (L) => {
    const s = LANDMARK_SITES[L.id];
    if (!s || s.anchor) return null;
    let [x, z] = geo(s.lon, s.lat);
    if (s.westOfBridge) x = bridgeEastEdge(s.westOfBridge) + (s.gap ?? 1) + L.hw;
    return [x + (s.dx || 0), z + (s.dz || 0)];
  };
  for (const L of LANDMARKS) { const p = place(L); if (p) moved.set(L.id, p); }
  for (const L of LANDMARKS) {
    const s = LANDMARK_SITES[L.id];
    if (s?.southOf) { const A = LANDMARKS.find((a) => a.id === s.southOf), [ax, az] = moved.get(A.id); moved.set(L.id, [ax + (s.dx || 0), az + A.hd + (s.gap ?? 1) + L.hd]); }
    if (s?.anchor) { const A = LANDMARKS.find((a) => a.id === s.anchor), [ax, az] = moved.get(A.id); moved.set(L.id, [ax + (L.x - A.x) + (s.dx || 0), az + (L.z - A.z) + (s.dz || 0)]); }
  }
  // 부지 서쪽·북쪽 끝을 칸 경계에 맞춤 (끝이 칸 중간이면 그 칸까지 부지로 칠해져 바로 밖의 출입구가 부지 안에 들어감)
  const snap = (c, h) => Math.round(c - h) + h;
  for (const L of LANDMARKS) { const p = moved.get(L.id); if (p) { L.x = L.island ? p[0] : snap(p[0], L.hw); L.z = L.island ? p[1] : snap(p[1], L.hd); } } // 물 위 랜드마크(세빛섬)도 칸에 맞춤 (보행 다리·출입구가 칸 가운데)
}
// 노들섬 수상택시 선착장 (보행교 없음 · 섬 북쪽 가운데에서 강북 쪽으로 · islandPier.js 배치 · watertaxi.js 가 놓음)
export const NODEUL_PIER = (() => { const L = LANDMARKS.find((l) => l.id === 'nodeul'); return Object.freeze({ id: 'nodeul', name: '노들섬', x: L.x, shore: L.z - L.hd + 0.5, dir: -1 }); })();
// 물가가 안쪽으로 파여 그 옆 차도가 물 위로 끊겨 보이던 곳 (섬 좌표 타원): 땅 그림·물가 절벽·걷기 판정만 땅으로 (terrainSurface.visibleTerrain)
//  칸(tile)은 그대로 둠 — 칸을 바꾸면 도로 원본을 섬에 맞춰 자르는 결과가 달라져 먼 곳 도로까지 바뀜 · 지천 물은 그대로
//  고척돔 북동쪽 서해 물가: 안양천로 서쪽 가장자리가 물 위로 나가던 홈
export const LAND_FILLS = [{ x: -89.7, z: 112, rx: 2.7, rz: 2.4 }];
export const inLandFill = (x, z) => LAND_FILLS.some((f) => ((x - f.x) / f.rx) ** 2 + ((z - f.z) / f.rz) ** 2 <= 1);
export const B63_STREAM_CUT = [[-26, 74], [-27, 75], [-26, 75], [-27, 76], [-26, 76], [-25, 76], [-28, 77], [-27, 77], [-28, 78]];
// 샛강 서쪽 하구 (국회의사당 서쪽): 막혀 있던 샛강 끝을 북쪽 한강까지 3칸 폭으로 열어 여의도 서쪽 끝이 하천을 따라가게 (칸 왼쪽 위 [x, z]) · 옛 강변도로 띠 · 잔디 칸만
export const YEOUIDO_WEST_STREAM_CUT = [[-64, 53], [-63, 53], [-62, 53], [-64, 54], [-63, 54], [-62, 54], [-64, 55], [-63, 55], [-62, 55], [-64, 56], [-63, 56], [-62, 56]];
// 석촌호수 물 (부지 가운데 기준 칸): 서호·동호 — 살짝 기운 타원에 물결 진 둘레 (불규칙한 둥근 호수) · 1 이하면 물, SEOKCHON_WALK 이하면 둘레 산책로
//  (seoulMap.paintSeokchon · landmarks.js seokchon 도 같은 모양) · 서호 = 매직아일랜드(롯데월드 성) · 동호 = 러버덕 · 동호 북쪽 끝은 롯데월드몰 바로 아래
//  rot: 기운 각 (라디안) · w: 둘레 물결 [진폭, 위상] 셋
export const SEOKCHON_LAKES = [
  { x: -5.6, z: 0.7, rx: 4.0, rz: 6.6, rot: -0.14, w: [[0.07, 0.4], [0.05, 2.2], [0.03, 1.1]] },
  { x: 5.6, z: -0.5, rx: 4.0, rz: 6.9, rot: 0.16, w: [[0.06, 1.7], [0.05, 0.3], [0.035, 2.6]] },
];
export const SEOKCHON_WALK = 1.12;
export const SEOKCHON_ISLAND = [-5.6, 0.9]; // 서호 매직아일랜드 (성 · 자이로드롭) 가운데 · 북쪽 산책로에서 나무다리로 건너감
// 호수 하나의 정규 거리 (1 = 물가) · 둘레 물결 · 기운 좌표
const lakeEdge = (e, a) => 1 + e.w[0][0] * Math.sin(3 * a + e.w[0][1]) + e.w[1][0] * Math.sin(5 * a + e.w[1][1]) + e.w[2][0] * Math.sin(2 * a + e.w[2][1]);
const lakeLocal = (e, lx, lz) => { const dx = lx - e.x, dz = lz - e.z, c = Math.cos(e.rot), s = Math.sin(e.rot); return [(dx * c + dz * s) / e.rx, (-dx * s + dz * c) / e.rz]; };
export const seokchonLakeD = (e, lx, lz) => { const [u, v] = lakeLocal(e, lx, lz); return Math.hypot(u, v) / lakeEdge(e, Math.atan2(v, u)); };
// 호수 e 둘레(각 a)를 k 배 한 자리 [x, z] (부지 가운데 기준 칸) · 바깥쪽 법선 [nx, nz]
export function seokchonLakePoint(e, a, k = 1) {
  const r = lakeEdge(e, a) * k, u = Math.cos(a) * e.rx * r, v = Math.sin(a) * e.rz * r, c = Math.cos(e.rot), s = Math.sin(e.rot);
  const x = e.x + u * c - v * s, z = e.z + u * s + v * c, n = Math.hypot(x - e.x, z - e.z) || 1;
  return [x, z, (x - e.x) / n, (z - e.z) / n];
}
// 석촌호수 물가를 칸 대신 타원 그대로 (terrainSurface.visibleTerrain · 땅 그림·물가 절벽·걷기 판정이 같은 모양): 부지 밖이면 null
//  칸(tile)은 칸 가운데로 칠한 그대로 (길찾기·미니맵)
let seokchonSite = null;
export function seokchonWaterAt(x, z) {
  const L = seokchonSite ??= LANDMARKS.find((l) => l.id === 'seokchon'); // 자리는 모듈을 읽을 때 칸에 맞춰 둔 뒤라 그대로
  const lx = x - L.x, lz = z - L.z;
  if (Math.abs(lx) >= L.hw || Math.abs(lz) >= L.hd) return null;
  const [ix, iz] = SEOKCHON_ISLAND, island = ((lx - ix) / 1.3) ** 2 + ((lz - iz) / 3.2) ** 2 <= 1, walkway = Math.abs(lx - ix) < 0.6 && lz < iz;
  return seokchonLake(lx, lz) <= 1 && !island && !walkway;
}
export const seokchonLake = (lx, lz) => Math.min(...SEOKCHON_LAKES.map((e) => seokchonLakeD(e, lx, lz)));
// 중랑천 보행 다리 자리 (섬 좌표 · 물길 가운데): 동대문구 · 중랑구 사이 건널 곳이 없던 구간 (seoulMap.streamFootbridges)
export const STREAM_FOOTBRIDGES = [[86, -36], [61, 8], [12.5, -0.5]]; // 동대문구·중랑구 사이 하나 (2026-10-31: [77, -17] 은 바로 북쪽 차도 다리와 겹쳐 보여 뺌) · 서울숲 서쪽 하나 (강변북로 바로 북쪽 [58, 15.5] 는 뺌) (예전 동부간선도로·잇는 길이 건너던 자리 · 차도는 roadCuts.js 로 뺌) · 청계광장 남쪽 (광장 안내소 ↔ 시청) · DDP 앞 청계천 다리 [37, 0.2] 는 2026-10-30 2차 지도에서 뺌 (동쪽은 왕십리로 다리로 건넘)
// 북악스카이웨이 길 (x, z) — 북악산 숲 속 고갯길 (팔각정은 잘 보이게 경복궁 동쪽으로 옮김)
export const SKYWAY = [[-5.6, -23.2], [-4.2, -25.6], [-2.0, -26.2], [-0.8, -27.6], [1.0, -27.5], [5.8, -27.5], [7.2, -28.8], [9.0, -29.2], [10.6, -27.4], [12.6, -26.6], [14.6, -28.0], [16.8, -27.6]].map(WXZ);      // 한강을 양쪽으로 이만큼(칸) 넓힘

export class SeoulMap {
  // roads: 시멘트 도로 중심선 (기본 src/data/roads.json). null 이면 도로 없이 선로·정류장까지만 (roads.json 을 만들 때)
  // tramRoads: 2호선 순환열차 경로·정류장을 정할 때 비켜 갈 큰 도로 (기본 roads.json trunk · 도로 없는 지도에서도 정류장 출구가 같게)
  constructor(seed = 2026, { roads = ROADS.roads, tramRoads = ROADS.trunk } = {}) {
    this.r = rng(seed);
    const n = NX * NZ;
    this.tile = new Uint8Array(n);
    this.gu = new Int8Array(n).fill(-1);
    this.wk = new Uint8Array(n);
    this.zone = new Uint8Array(n);
    this.bkind = new Uint8Array(n); // 1 한강다리 2 작은 다리
    this.footOnly = new Uint8Array(n); // 사람만 건너는 다리 칸 (중랑천 보행 다리 · 잇는 길·연결로가 지나가지 않음)
    this.viaduct = new Uint8Array(n); // 한강공원 고가 진입로 밑 땅 (공원 그대로 · 차도 칸 아님 · 위 상판은 차도 속도)
    this.bridgeInfo = [];
    // 1) 기반 지형: 해안·한강·지천·숲·랜드마크·한강 다리·강변도로 (교통망 없음)
    this.decode();
    this.widenHan();
    this.addIslands();
    this.paintStreams();
    this.fillNodeul();
    this.paintZones();
    this.riverside();
    this.hanBridges();
    this.skyway();
    this.ensureChangpowonCrossing();
    this.openHeunginjimunStream();
    this.protectLandmarkGround();
    this.pruneDeadEndBridges();
    this.expressways();
    this.reclaimHanParks();
    this.paintHanParks();
    // 교통 계획 입력: 구 중심 · 건물·부지 출입구까지 들어가는 짧은 차도는 내지 않음 (걸어서 들어감) · 레이스 출발 깃발이 출입구 앞인 곳(carDoor · 운전면허시험장)만
    this.doors = LANDMARKS.filter((L) => L.door && LANDMARK_SITES[L.id]?.carDoor).map((L) => ({ id: L.id, x: L.x + L.door[0], z: L.z + L.door[1] }));
    this.guCenters = GU.map((g) => g.c); // 이미 넓힌 좌표
    // 2) 교통 계획: 역 → 선로 → 예약대 → 시멘트 도로(roads.json)·입체교차 (transportPlan.js, 실패하면 오류를 던짐)
    this.transport = planTransport(this, roads, tramRoads);
    this.roadClass = this.transport.roadClass;
    this.railReserve = this.transport.railReserve;
    if (roads) this.paintRoseTunnel(roads);
    this.streamFootbridges();
    if (roads) paintDowntown(this); // 강남 도심 블록 바닥 (gangnamCity.js · 도로를 깐 뒤)
    if (roads) paintIndustrial(this); // 가산디지털단지 산업단지 바닥 (gasanIndustrial.js · 도로를 깐 뒤)
    if (roads) paintChangpowon(this, LANDMARKS.find((l) => l.id === 'changpowon'));
    if (roads) paintBotanicPark(this, LANDMARKS.find((l) => l.id === 'botanic')); // 서울식물원 정원 (botanicPark.js · 도로를 깐 뒤)
    if (roads) paintLicenseYard(this); // 운전면허시험장 연습 코스 마당 (licenseYard.js · 창포원 정원 다음 · 도로를 깐 뒤) // 서울창포원 정원을 남서쪽 빈 잔디까지 (changpowonGarden.js · 도로를 깐 뒤)
    if (roads) paintPlateau(this); // 창포원 · 시험장 뒤 고지대 칸 (licenseHill.js · 정원 · 마당 다음)
    if (roads) this.dropStrayStreamBridges();
    if (roads) this.clearStrayApron();
    if (roads) this.finishHanParkPave(roads); // 도로를 깐 뒤 잔디로 돌아온 다리 끝 칸 (한강공원 pave)
    this.paintGangwonIsland();
    paintFarmIsland(this);
    this.grassEmptySand();
    this.trimB63StreamBank();
    this.openYeouidoStreamMouth();
    this.plazaFloor = paintYeouidoFloor(this); // 여의도 섬 땅 전체를 보도블록 그림으로 (yeouidoFloor.js · 칸은 그대로 · 샛강 둑을 다듬은 뒤)
  }

  // 63빌딩 동쪽 올림픽대로 다리 옆의 뾰족한 둑을 샛강으로 연결한다.
  trimB63StreamBank() {
    for (const [x, z] of B63_STREAM_CUT) {
      const k = this.i(...this.t(x + 0.5, z + 0.5));
      if (this.roadClass[k] || this.railReserve[k]) continue;
      // 둑을 자르며 고립된 차도 옆 나무 발판도 물로 되돌린다.
      const strayDeck = this.tile[k] === T.BRIDGE && this.bkind[k] === 2 && this.wk[k] === WK.STREAM && !this.footOnly[k];
      if (this.tile[k] !== T.GRASS && !strayDeck) continue;
      this.tile[k] = T.WATER;
      this.wk[k] = WK.STREAM;
      this.bkind[k] = 0;
    }
  }

  // 샛강 서쪽 하구를 한강까지 연다: 끝이 막혀 옛 강변도로 띠 땅이 여의도 서쪽 끝에서 본토까지 튀어나와 있었음
  //  차도 · 선로 예약 칸은 건드리지 않음 · 옛 강변도로 띠(express, 그리지 않는 칸)와 잔디만 물로
  //  express 표시는 남김: 올림픽대로 경로(roads.json)가 그 띠를 따라 계산돼서 지우면 서쪽 도로 모양이 바뀜
  openYeouidoStreamMouth() {
    for (const [x, z] of YEOUIDO_WEST_STREAM_CUT) {
      const k = this.i(...this.t(x + 0.5, z + 0.5));
      if (this.roadClass[k] || this.railReserve[k] || this.zone[k] !== ZN.NONE) continue;
      const oldStrip = this.tile[k] === T.ROAD && this.express[k] !== EX.NONE;
      if (this.tile[k] !== T.GRASS && this.tile[k] !== T.SAND && !oldStrip) continue;
      this.tile[k] = T.WATER;
      this.wk[k] = WK.STREAM;
    }
  }

  // 빈 땅(공원 · 숲 · 랜드마크 · 섬 밖 · 구역 없는 땅)의 모래 칸(한강 · 지천 강둑 모래 띠)을 잔디로 (2026-11-01)
  //  주민이 집을 지을 수 있는 땅은 잔디만 (homeSites.buildableMask) → 강가 빈 땅에 모래 띠가 남아 집을 못 짓던 것
  //  공원(한강공원 모래사장) · 숲 · 랜드마크 · 강원 · 농장 섬(gu < 0) 모래는 그대로
  grassEmptySand() {
    for (let k = 0; k < NX * NZ; k++) if (this.tile[k] === T.SAND && this.zone[k] === ZN.NONE && this.gu[k] >= 0) this.tile[k] = T.GRASS;
  }

  // 한강공원 pave 마무리 (도로를 깐 뒤): 반포대교 · 동작대교 다리 끝 귀퉁이처럼 공원을 칠할 때는 차도 칸이었다가
  //  도로망(roads.json)이 지나지 않아 잔디로 돌아온 칸 → 보도블록 칸과 맞닿은(상하좌우) 물가 쪽 땅만 같은 보도블록으로 (차도를 건너 퍼지지 않음)
  finishHanParkPave(roads) {
    for (const p of HAN_PARKS) {
      if (!p.pave || !this.paved) continue;
      const [x0, x1] = p.pave;
      // 공원 둘레 차도 중심선 토막 (groundOverrides 의 같은 쪽 판정 · nearRoadPoint)
      const segs = [];
      for (const r of roads) for (let i = 0; i < r.points.length - 1; i++) {
        const [ax, az] = r.points[i], [bx, bz] = r.points[i + 1];
        if (Math.max(ax, bx) >= x0 - 3 && Math.min(ax, bx) <= x1 + 3 && Math.max(az, bz) >= p.z - 15 && Math.min(az, bz) <= p.z + 15) segs.push([ax, az, bx, bz]);
      }
      (this.parkRoadSegs ||= {})[p.id] = segs;
      for (let pass = 0; pass < 3; pass++) { // 귀퉁이가 두세 칸 이어진 곳까지 (범위 · 물가 3칸 · 차도에서 멈춤)
        const grow = [];
        this.each(x0, x1, p.z - 12, p.z + 12, (k, x, z, tx, tz) => {
          if (!this.isLand(k) || this.zone[k] !== ZN.NONE || this.express[k] || this.paved[k] || this.roadClass?.[k]) return;
          if (this.tile[k] !== T.GRASS && this.tile[k] !== T.SAND && this.tile[k] !== T.PATH) return;
          if (this.dHan[k] < 1 || this.dHan[k] > 3) return;
          if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => this.inb(tx + dx, tz + dz) && this.paved[this.i(tx + dx, tz + dz)])) grow.push(k);
        });
        if (!grow.length) break;
        for (const k of grow) { this.tile[k] = T.PLAZA; this.paved[k] = 1; }
      }
    }
  }

  // 공원(id) 둘레 차도 중심선에서 (x, z) 에 가장 가까운 점 [x, z] (없으면 null)
  nearRoadPoint(id, x, z) {
    let best = null, bd = Infinity;
    for (const [ax, az, bx, bz] of this.parkRoadSegs?.[id] || []) {
      const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz, u = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0;
      const cx = ax + dx * u, cz = az + dz * u, d = (x - cx) ** 2 + (z - cz) ** 2;
      if (d < bd) { bd = d; best = [cx, cz]; }
    }
    return best;
  }

  // 지천 보행 다리 (STREAM_FOOTBRIDGES): 건널 곳이 60칸 넘게 없던 구간(중랑천)·청계광장 남쪽 청계천에 사람만 건너는 나무 다리 · 도로를 다 깐 뒤 (차도가 이 다리로 오지 않게)
  //  자리에서 동서로 물 칸을 이어 깔고 양쪽 강둑에 닿으면 놓음 (모양·걷는 띠는 footBridges.js)
  streamFootbridges() {
    for (const [x, z] of STREAM_FOOTBRIDGES) {
      const [tx0, tz0] = this.t(x, z);
      if (this.tile[this.i(tx0, tz0)] !== T.WATER || this.wk[this.i(tx0, tz0)] !== WK.STREAM) continue;
      // 동서로 건너는 짧은 물 칸 줄 · 너무 길면(동서로 흐르는 청계천) 남북으로
      const span = (dx, dz) => {
        const wet = (n) => { const X = tx0 + dx * n, Z = tz0 + dz * n; return this.inb(X, Z) && this.tile[this.i(X, Z)] === T.WATER && this.wk[this.i(X, Z)] === WK.STREAM; };
        let a = 0, b = 0; while (a > -8 && wet(a - 1)) a--; while (b < 8 && wet(b + 1)) b++;
        if (b - a > 6 || !this.isLand(this.i(tx0 + dx * (a - 1), tz0 + dz * (a - 1))) || !this.isLand(this.i(tx0 + dx * (b + 1), tz0 + dz * (b + 1)))) return null;
        const out = []; for (let n = a; n <= b; n++) out.push(this.i(tx0 + dx * n, tz0 + dz * n)); return out;
      };
      const run = span(1, 0) || span(0, 1);
      if (!run) continue;
      for (const k of run) { this.tile[k] = T.BRIDGE; this.bkind[k] = 2; this.footOnly[k] = 1; }
    }
  }

  // 판정 차도가 아닌데 차도로 남은 칸 (부지 밖 · 예전 출입구 연결로·다리 진입로 자리): 그림에서 둥근 네모 조각으로 튀어나와 잔디로 되돌림
  clearStrayApron() {
    for (let k = 0; k < NX * NZ; k++) if (this.tile[k] === T.ROAD && this.zone[k] === ZN.NONE && !this.roadClass[k] && this.express[k] === EX.NONE && !this.viaduct[k]) this.tile[k] = T.GRASS;
  }

  // 차도가 지나지 않는 작은 다리 칸이 차도 다리 바로 옆에 남으면 (차도 곡선이 비켜 간 칸) 물로 되돌림 → 차도 다리 밑에 나무 보행 다리 토막이 삐져나오지 않게 (중랑천 하구)
  dropStrayStreamBridges() {
    for (let k = 0; k < NX * NZ; k++) {
      if (this.tile[k] !== T.BRIDGE || this.bkind[k] !== 2 || this.roadClass[k] || this.footOnly[k]) continue;
      const tx = k % NX, tz = (k / NX) | 0;
      if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => this.inb(tx + dx, tz + dz) && this.tile[this.i(tx + dx, tz + dz)] === T.BRIDGE && this.bkind[this.i(tx + dx, tz + dz)] === 2 && this.roadClass[this.i(tx + dx, tz + dz)])) continue;
      this.tile[k] = T.WATER; this.wk[k] = WK.STREAM; this.bkind[k] = 0;
    }
  }

  // 중랑 장미터널 (roseTunnelPlan.js): 도로가 정해진 뒤 터널 자리 잔디 칸을 랜드마크 구역으로 → 나무·꽃·길가 소품·가로등이 안 들어옴
  //  도로를 만들 때(roads = null)는 칠하지 않음 (터널 자리가 도로를 따라 정해지므로)
  paintRoseTunnel(roads) {
    const L = LANDMARKS.find((l) => l.id === 'rosepark');
    const plan = (this.roseTunnel = roseTunnelPlan(roads, LANDMARKS.filter((l) => !l.inRiver && !l.island), [L.x + L.door[0], L.z + L.door[1]]));
    const pts = [...plan.spine, ...plan.spur].map((p) => [p.x, p.z]).concat(...(plan.walks || []).map((w) => w.pts)), xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    this.each(Math.min(...xs) - 2, Math.max(...xs) + 2, Math.min(...zs) - 2, Math.max(...zs) + 2, (k, x, z) => {
      if (this.tile[k] === T.GRASS && !this.roadClass[k] && this.zone[k] === ZN.NONE && onRoseTunnel(plan, x, z, ROSE_TUNNEL_CLEAR)) this.zone[k] = ZN.LANDMARK; // 둘레 여유까지 (나무 그늘이 터널·돌길을 덮지 않게)
    });
  }

  paintGangwonIsland() {
    const { x, z, rx, rz } = GANGWON_ISLAND;
    this.each(x - rx - 1, x + rx + 1, z - rz - 1, z + rz + 1, (k, cx, cz) => {
      if (!onGangwonIsland(cx, cz) || this.tile[k] !== T.WATER || this.wk[k] !== WK.OUT) return;
      const edge = Math.hypot((cx - x) / rx, (cz - z) / rz);
      this.tile[k] = T.SAND; // 잔디 없는 모래섬 (나무는 야자수만 · gangwonCasino.js gangwonPalms)
      this.wk[k] = WK.NONE;
      this.gu[k] = -1;
      // 중앙 카지노와 남쪽 선착장 사이에는 나무·꽃을 생성하지 않는다.
      //  카지노 앞 산책로 · 분수쇼 호수(gangwonFountainShow.js) · 호수 양옆 길 · 선착장 앞 도착 광장까지 한 장의 광장
      if (Math.abs(cx - x) < 18 && cz > z - 12 && edge <= 0.95) {
        this.zone[k] = ZN.LANDMARK;
        this.tile[k] = T.PLAZA;
      }
    });
  }

  i(tx, tz) { return tz * NX + tx; }
  inb(tx, tz) { return tx >= 0 && tz >= 0 && tx < NX && tz < NZ; }
  t(x, z) { return [Math.floor(x + HX), Math.floor(z + HZ)]; }
  tileAt(x, z) { const [tx, tz] = this.t(x, z); return this.inb(tx, tz) ? this.tile[this.i(tx, tz)] : T.WATER; }
  guAt(x, z) { const [tx, tz] = this.t(x, z); return this.inb(tx, tz) ? this.gu[this.i(tx, tz)] : -1; }
  isLand(k) { return this.tile[k] !== T.WATER && this.tile[k] !== T.BRIDGE; }
  expressAt(x, z) { const [tx, tz] = this.t(x, z); return this.inb(tx, tz) ? this.express[this.i(tx, tz)] : EX.NONE; }
  // 차 정상 속도 땅: 시멘트 차도(roadClass) · 광장 · 다리 · 강변도로 (황토 보행로는 비포장)
  roadSpeedAt(x, z) { const [tx, tz] = this.t(x, z); return this.inb(tx, tz) && isRoadSpeedTile(this, this.i(tx, tz)); }
  // 차 노면 'road' | 'plaza' | 'offroad' (차종별 광장·비포장 배율). roadSpeedAt 과 같은 판정에서 광장만 나눔
  surfaceAt(x, z) { const [tx, tz] = this.t(x, z); return this.inb(tx, tz) ? surfaceKind(this, this.i(tx, tz)) : 'offroad'; }
  // 사람이 못 들어가는 자동차 전용 칸 (건널목 제외)
  carOnly(x, z) { return this.expressAt(x, z) === EX.ROAD; }
  // 건널목 열기: (x, z) 반경 r 안의 강변도로 칸을 사람도 건널 수 있게
  openCrossing(x, z, r) {
    this.each(x - r, x + r, z - r, z + r, (k, cx, cz) => { if (this.express[k] === EX.ROAD && Math.hypot(cx - x, cz - z) <= r + 0.5) this.express[k] = EX.CROSS; });
  }
  north(k) { return this.gu[k] >= 0 && GU[this.gu[k]].north; }
  south(k) { return this.gu[k] >= 0 && !GU[this.gu[k]].north; }

  decode() {
    // 원본 래스터(NX0×NZ0)를 풀어 두고, 넓힌 칸마다 칸 중심이 떨어지는 원본 칸을 읽음 (WORLD_SCALE 배 확대)
    const src = new Uint8Array(NX0 * NZ0);
    for (let tz = 0; tz < NZ0; tz++) {
      const row = ROWS[tz];
      let tx = 0, num = '';
      for (const ch of row) {
        if (ch >= '0' && ch <= '9') { num += ch; continue; }
        const cnt = num ? +num : 1; num = '';
        for (let k = 0; k < cnt; k++, tx++) src[tz * NX0 + tx] = ch.charCodeAt(0);
      }
    }
    for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
      // 한강을 넓힌 만큼: 넓힌 줄 → 넓히기 전 줄 (mapConst baseRow) → 원본 칸 · 원본 영역 동쪽은 외해
      const sx = Math.floor((tx + 0.5) / WORLD_SCALE), sz = Math.min(NZ0 - 1, Math.floor((baseRow(tx, tz) + 0.5) / WORLD_SCALE));
      if (sx >= NX0) { const id = this.i(tx, tz); this.tile[id] = T.WATER; this.wk[id] = WK.OUT; continue; }
      const ch = String.fromCharCode(src[sz * NX0 + sx]), id = this.i(tx, tz);
      if (ch === '~') { this.tile[id] = T.WATER; this.wk[id] = WK.HAN; }
      else if (ch === '.') { this.tile[id] = T.WATER; this.wk[id] = WK.OUT; }
      else { this.tile[id] = T.GRASS; this.gu[id] = ch.charCodeAt(0) - 97; }
    }
    // 한강 타일에도 가까운 강변 구를 기억(표시용 X) — 지도는 '한강'
  }

  // 한강을 양쪽으로 HAN_WIDEN칸씩 넓힘 (강가 랜드마크 자리는 그대로 둠)
  // hanOrig: 넓히기 전 한강 — 다리 교각 개수를 예전과 같게 맞출 때 씀
  widenHan() {
    this.hanOrig = Uint8Array.from(this.wk, (w) => (w === WK.HAN ? 1 : 0));
    const keep = LANDMARKS.filter((L) => !L.island && !L.inRiver);
    const protectedAt = (x, z) => keep.some((L) => Math.abs(x - L.x) < L.hw + 1.5 && Math.abs(z - L.z) < L.hd + 1.5);
    for (let pass = 0; pass < HAN_WIDEN; pass++) {
      const add = [];
      for (let tz = 1; tz < NZ - 1; tz++) for (let tx = 1; tx < NX - 1; tx++) {
        const k = this.i(tx, tz);
        if (this.gu[k] < 0) continue;
        if (![k - 1, k + 1, k - NX, k + NX].some((j) => this.wk[j] === WK.HAN)) continue;
        if (protectedAt(tx + 0.5 - HX, tz + 0.5 - HZ)) continue;
        add.push(k);
      }
      for (const k of add) { this.tile[k] = T.WATER; this.wk[k] = WK.HAN; this.gu[k] = -1; }
    }
  }

  // 원/타원/사각 칠하기 도우미
  each(x0, x1, z0, z1, fn) {
    const a = Math.max(0, Math.floor(x0 + HX)), b = Math.min(NX - 1, Math.floor(x1 + HX));
    const c = Math.max(0, Math.floor(z0 + HZ)), d = Math.min(NZ - 1, Math.floor(z1 + HZ));
    for (let tz = c; tz <= d; tz++) for (let tx = a; tx <= b; tx++) fn(this.i(tx, tz), tx + 0.5 - HX, tz + 0.5 - HZ, tx, tz);
  }

  // 노들섬: 넓힌 한강 가운데 동서로 긴 타원 섬 (landmarkSites.js size 반지름)
  fillNodeul() {
    const L = LANDMARKS.find((l) => l.id === 'nodeul');
    this.each(L.x - L.hw - 1, L.x + L.hw + 1, L.z - L.hd - 1, L.z + L.hd + 1, (k, x, z) => {
      if (((x - L.x) / L.hw) ** 2 + ((z - L.z) / L.hd) ** 2 <= 1) { this.tile[k] = T.GRASS; this.wk[k] = 0; this.gu[k] = GI['용산구']; }
    });
  }

  addIslands() {
    const isl = (lmId, rx, rz, guName) => {
      const L = LANDMARKS.find((l) => l.id === lmId);
      this.each(L.x - rx - 1, L.x + rx + 1, L.z - rz - 1, L.z + rz + 1, (k, x, z) => {
        if (((x - L.x) / rx) ** 2 + ((z - L.z) / rz) ** 2 <= 1) { this.tile[k] = T.GRASS; this.wk[k] = 0; this.gu[k] = GI[guName]; }
      });
    };
    this.fillNodeul(); // 크기는 landmarkSites.js size (동서로 긴 타원) · 지천을 그린 뒤 한 번 더 (섬 위로 지천 물길이 지나가도 섬은 땅)
    // 밤섬(새들의 섬, 출입 불가) · 선유도
    const [bx, bz] = geo(126.9265, 37.5395);
    this.each(bx - W(3), bx + W(3), bz - W(2), bz + W(2), (k, x, z) => { if (((x - bx) / W(2.6)) ** 2 + ((z - bz) / W(0.9)) ** 2 <= 1 && this.wk[k] === WK.HAN) { this.tile[k] = T.GRASS; this.wk[k] = 0; this.gu[k] = GI['영등포구']; this.zone[k] = ZN.FOREST; } });
    this.bamseom = [bx, bz];
  }

  paintStreams() {
    const r = this.r;
    for (const s of STREAMS) {
      const pts = s.xz || s.pts.map(([lo, la]) => geo(lo, la));
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const len = Math.hypot(bx - ax, bz - az), steps = Math.ceil(len / 0.25);
        for (let j = 0; j <= steps; j++) {
          const u = j / steps, x = ax + (bx - ax) * u, z = az + (bz - az) * u;
          const w = s.w;
          this.each(x - w - 1, x + w + 1, z - w - 1, z + w + 1, (k, cx, cz) => {
            if (Math.hypot(cx - x, cz - z) <= w + 0.15 && this.tile[k] !== T.WATER) { this.tile[k] = T.WATER; this.wk[k] = WK.STREAM; }
          });
        }
      }
    }
    this.paintSeokchon();
    void r;
  }

  // 석촌호수: 부지(16×12칸)를 꽉 채운 서호·동호 + 둘레 산책로(황토 길) · 두 호수 사이 남북 산책로 (북쪽 출입구 · 롯데월드 쪽)
  //  서호 매직아일랜드·나무다리 칸은 땅 (걸어서 건너감) · 산책로 밖 네 모서리는 잔디 (벚나무 · landmarks.js seokchon)
  paintSeokchon() {
    const L = LANDMARKS.find((l) => l.id === 'seokchon');
    this.each(L.x - L.hw, L.x + L.hw - 0.01, L.z - L.hd, L.z + L.hd - 0.01, (k, x, z) => {
      const lx = x - L.x, lz = z - L.z, d = seokchonLake(lx, lz);
      if (this.tile[k] === T.WATER) return;
      const [ix, iz] = SEOKCHON_ISLAND, island = ((lx - ix) / 1.3) ** 2 + ((lz - iz) / 3.2) ** 2 <= 1, walkway = Math.abs(lx - ix) < 0.6 && lz < iz;
      if (d <= 1 && !island && !walkway) { this.tile[k] = T.WATER; this.wk[k] = WK.STREAM; }
      else if (d <= SEOKCHON_WALK || Math.abs(lx) < 1.2) this.tile[k] = T.PATH;
    });
  }

  paintZones() {
    for (const [, lo, la, rad0] of FORESTS) {
      const [fx, fz] = geo(lo, la), rad = W(rad0);
      this.each(fx - rad - 1, fx + rad + 1, fz - rad - 1, fz + rad + 1, (k, x, z) => {
        const a = Math.atan2(z - fz, x - fx);
        const R = rad * (1 + 0.18 * Math.sin(3 * a + lo) + 0.1 * Math.sin(5 * a));
        if (Math.hypot(x - fx, z - fz) < R && this.isLand(k)) this.zone[k] = ZN.FOREST;
      });
    }
    for (const L of LANDMARKS) {
      if (L.inRiver) continue;
      const tileType = { plaza: T.PLAZA, path: T.PATH, road: T.ROAD, grass: T.GRASS }[L.ground];
      this.each(L.x - L.hw, L.x + L.hw - 0.01, L.z - L.hd, L.z + L.hd - 0.01, (k) => {
        if (this.tile[k] === T.WATER) { if (this.wk[k] === WK.STREAM) this.zone[k] = L.zone; return; }
        this.zone[k] = L.zone;
        if (tileType) this.tile[k] = tileType;
        this.gu[k] = GI[L.gu];
      });
    }
  }

  // 한강공원: 물가 모래 + 자전거길, 바깥 바다 쪽 모래사장
  riverside() {
    const n = NX * NZ, dH = new Uint8Array(n).fill(99), dO = new Uint8Array(n).fill(99);
    const q = [];
    for (let k = 0; k < n; k++) if (this.wk[k] === WK.HAN) { dH[k] = 0; q.push(k); }
    const bfs = (d, q) => {
      for (let h = 0; h < q.length; h++) {
        const k = q[h], tx = k % NX, tz = (k / NX) | 0;
        if (d[k] >= 12) continue; // 한강공원 깊이(hanParks.js)까지
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
          const nx = tx + dx, nz = tz + dz;
          if (!this.inb(nx, nz)) continue;
          const m = this.i(nx, nz);
          if (d[m] > d[k] + 1) { d[m] = d[k] + 1; q.push(m); }
        }
      }
    };
    bfs(dH, q);
    const q2 = [];
    for (let k = 0; k < n; k++) if (this.wk[k] === WK.OUT) { dO[k] = 0; q2.push(k); }
    bfs(dO, q2);
    for (let k = 0; k < n; k++) {
      if (this.tile[k] !== T.GRASS || this.zone[k] === ZN.LANDMARK) continue;
      if (dH[k] === 1) this.tile[k] = T.SAND;
      else if (dH[k] === 2 && dO[k] > 1) this.tile[k] = T.PATH; // 한강 자전거길
      else if (dO[k] === 1) this.tile[k] = T.SAND;
    }
    this.dHan = dH;
  }

  // 한강 다리: 가운데(지금 자리)에서 기울기 방향 u 로 강을 건너는 폭 BRIDGE_W 띠 (임의 방향)
  //  상판 = 띠 안 한강 물 칸 (조금이라도 걸치면 다리 칸 · 실제로 걸을 수 있는지는 onHanDeck 이 정확한 띠로)
  //  진입로 = 강둑 너머 APPROACH 칸 (땅은 차도 칸, 바로 앞 지천은 작은 다리) · 줄(차로 폭 0.5칸마다)마다 강둑까지 재서 끝이 물에 걸치지 않게
  //  bridgeInfo: 틀(cx, cz, ux, uz, vx, vz, hw) · 상판 곡면 구간 s0..s1 (모든 줄이 함께 물 위) · 진입로 끝 sA..sB · 북·남 끝 · 묶음 상자 x0..z1 · 칸
  hanBridges() {
    const APPROACH = 4, BANK_RUN = 6; // 강 가운데 섬(노들섬)은 BANK_RUN 칸 안 땅이라 건너뜀
    const wet = (k) => (this.tile[k] === T.WATER && this.wk[k] === WK.HAN) || (this.tile[k] === T.BRIDGE && this.bkind[k] === 1);
    for (const [name, lon, lat, offsetX = 0, tilt = 0, at = null] of BRIDGES) {
      const [bx, bz0] = geoRaw(lon, lat);
      const tx0 = Math.floor(bx + HX) + Math.round(W(offsetX)), bz = warpZ(tx0 + 0.5 - HX, bz0); // 다리가 놓이는 열 기준으로 한강 넓히기
      const tc = Math.floor(bz + HZ), reach = Math.round(W(25)) + RIVER_D; // 강을 넓힌 만큼 강변을 더 멀리까지 찾음
      let cx, cz;
      if (at) [cx, cz] = at; // 가운데 자리를 바로 (강이 남북으로 흐르거나 하구처럼 넓어 남북 칸 줄로는 강둑을 못 찾는 다리 · 가양·천호대교)
      else {
        let zN = -1, zS = -1;
        for (let tz = tc; tz >= Math.max(0, tc - reach); tz--) { const k = this.i(tx0, tz); if (this.isLand(k) && this.north(k) && this.zone[k] !== ZN.FOREST) { zN = tz; break; } }
        for (let tz = tc; tz < Math.min(NZ, tc + reach); tz++) { const k = this.i(tx0, tz); if (this.isLand(k) && this.south(k)) { zS = tz; break; } }
        if (zN < 0 || zS < 0) continue;
        cx = tx0 + 1 - HX; cz = (zN + 1 + zS) / 2 - HZ;
      }
      const t = (tilt * Math.PI) / 180, ux = Math.sin(t), uz = Math.cos(t), vx = uz, vz = -ux, hw = BRIDGE_W / 2;
      const P = (s, a) => [cx + ux * s + vx * a, cz + uz * s + vz * a];
      const tileAt = (s, a) => { const [x, z] = P(s, a), tx = Math.floor(x + HX), tz = Math.floor(z + HZ); return this.inb(tx, tz) ? this.i(tx, tz) : -1; };
      const bank = (s, a, dir) => { for (let d = 0; d < BANK_RUN; d += 0.5) { const k = tileAt(s + dir * d, a); if (k < 0 || wet(k)) return false; } return true; };
      // 줄마다 강둑까지 (가운데에서 바깥으로 · 강 가운데 섬은 건너뜀)
      const lines = [];
      for (let a = -hw + 0.25; a < hw; a += 0.5) {
        let sN = 0, sS = 0;
        while (sN > -reach && !bank(sN - 0.25, a, -1)) sN -= 0.25;
        while (sS < reach && !bank(sS + 0.25, a, 1)) sS += 0.25;
        lines.push({ a, sN, sS });
      }
      const s0 = Math.max(...lines.map((l) => l.sN)), s1 = Math.min(...lines.map((l) => l.sS)); // 상판 곡면: 모든 줄이 물 위
      // 한강공원(hanParks.js)에 닿는 끝: 공원 위를 고가로 건너 옮긴 강변도로 자리에서 땅에 닿음 (높은 상판 구간 h0..h1 · 비탈 BRIDGE_RAMP 칸)
      const sNmin = Math.min(...lines.map((l) => l.sN)), sSmax = Math.max(...lines.map((l) => l.sS));
      const dN = hanRoadDist(...P(sNmin - 1, 0)), dS = hanRoadDist(...P(sSmax + 1, 0));
      const vN = dN >= VIADUCT_MIN_D ? dN + VIADUCT_OVER : 0, vS = dS >= VIADUCT_MIN_D ? dS + VIADUCT_OVER : 0;
      const h0 = vN ? sNmin - vN : s0, h1 = vS ? sSmax + vS : s1;
      const sA = vN ? h0 - VIADUCT_LAND : sNmin - APPROACH, sB = vS ? h1 + VIADUCT_LAND : sSmax + APPROACH;
      const lineOf = (a) => lines[Math.max(0, Math.min(lines.length - 1, Math.floor((a + hw) / 0.5)))];
      // 칸: 띠 안 점(칸마다 4×4)이 하나라도 있으면 · 그 점이 강 위면 상판, 강둑 너머면 진입로
      const tiles = [], kind = new Map(); // k → 'deck' | 'approach'
      const xs = [P(sA, -hw), P(sA, hw), P(sB, -hw), P(sB, hw)];
      const tx0b = Math.floor(Math.min(...xs.map((p) => p[0])) + HX), tx1b = Math.floor(Math.max(...xs.map((p) => p[0])) + HX);
      const tz0b = Math.floor(Math.min(...xs.map((p) => p[1])) + HZ), tz1b = Math.floor(Math.max(...xs.map((p) => p[1])) + HZ);
      for (let tz = tz0b; tz <= tz1b; tz++) for (let tx = tx0b; tx <= tx1b; tx++) {
        if (!this.inb(tx, tz)) continue;
        let deck = false, appr = false;
        for (let j = 0; j < 4 && !deck; j++) for (let i = 0; i < 4; i++) {
          const dx = tx + (i + 0.5) / 4 - HX - cx, dz = tz + (j + 0.5) / 4 - HZ - cz, s = dx * ux + dz * uz, a = dx * vx + dz * vz;
          if (Math.abs(a) > hw || s < sA || s > sB) continue;
          const l = lineOf(a);
          if (s >= l.sN && s <= l.sS) { deck = true; break; }
          if (s >= (vN ? sA : l.sN - APPROACH) && s <= (vS ? sB : l.sS + APPROACH)) appr = true;
        }
        const k = this.i(tx, tz);
        if (deck && wet(k)) kind.set(k, 'deck');
        else if ((deck || appr) && this.tile[k] !== T.BRIDGE) kind.set(k, 'approach');
      }
      for (const [k, kd] of kind) {
        if (kd === 'deck') { this.tile[k] = T.BRIDGE; this.bkind[k] = 1; this.wk[k] = WK.HAN; tiles.push(k); continue; }
        // 진입로 밑 물(강둑이 비스듬해 남은 한강 물 · 바로 앞 지천, 공원(서울숲) 안이어도)은 이 다리 칸 (땅 높이 · 곡면 밖은 높이 0 · 진입로 상판이 덮음)
        //  작은 다리(2)로 두면 지천 양쪽 땅이 바로 옆에서 이어진 곳은 막다른 다리로 지워짐 (pruneDeadEndBridges) · 예전 남북 다리도 줄을 늘려 덮었음
        if (this.tile[k] === T.WATER && this.wk[k] !== WK.OUT) { this.tile[k] = T.BRIDGE; this.bkind[k] = 1; this.wk[k] = WK.HAN; tiles.push(k); continue; }
        if (this.tile[k] === T.WATER || this.zone[k] === ZN.LANDMARK) continue;
        // 고가(높은 상판·비탈 위쪽) 밑 땅은 차도로 깔지 않고 그대로 (공원이 이어짐) · 비탈이 땅에 닿는 끝만 땅 위 차도
        const kx = (k % NX) + 0.5 - HX - cx, kz = ((k / NX) | 0) + 0.5 - HZ - cz, ks = kx * ux + kz * uz;
        if ((vS && ks > s1 && ks < h1 - 1.5) || (vN && ks < s0 && ks > h0 + 1.5)) { this.viaduct[k] = 1; tiles.push(k); continue; }
        this.tile[k] = T.ROAD; tiles.push(k);
      }
      // 양 끝 (간선도로 앵커): 가운데 줄 진입로 끝 칸
      const nEnd = tileAt(sA + 0.5, 0), sEnd = tileAt(sB - 1.5, 0);
      const box = [P(s0, -hw), P(s0, hw), P(s1, -hw), P(s1, hw)];
      this.bridgeInfo.push({
        name, tilt, cx, cz, ux, uz, vx, vz, hw, s0, s1, h0, h1, sA, sB, lines, north: P(s0, 0), south: P(s1, 0),
        x0: Math.min(...box.map((p) => p[0])), x1: Math.max(...box.map((p) => p[0])), z0: Math.min(...box.map((p) => p[1])), z1: Math.max(...box.map((p) => p[1])),
        tiles, nEnd, sEnd,
      });
    }
  }

  // 한강 다리 상판 위인지 (다리 칸 안에서도 기울어진 띠 밖이면 물 위) · 다리 띠 좌표 (s 길이 방향, a 옆 방향)
  hanDeckAt(x, z) {
    for (const b of this.bridgeInfo) {
      const dx = x - b.cx, dz = z - b.cz, s = dx * b.ux + dz * b.uz, a = dx * b.vx + dz * b.vz;
      if (Math.abs(a) <= b.hw && s >= b.sA && s <= b.sB) return { b, s, a };
    }
    return null;
  }

  // 북악스카이웨이: 창의문 → 북악산 숲 속 구불구불한 고갯길 → 아리랑고개
  skyway() {
    const pts = SKYWAY, laid = new Set();
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25);
      for (let j = 0; j <= steps; j++) {
        const u = j / steps, x = ax + (bx - ax) * u, z = az + (bz - az) * u;
        this.each(x - 1.5, x + 1.5, z - 1.5, z + 1.5, (k, cx, cz) => {
          if (Math.hypot(cx - x, cz - z) <= 0.75 && this.isLand(k) && this.zone[k] !== ZN.LANDMARK) { this.tile[k] = T.ROAD; laid.add(k); }
        });
      }
    }
    this.skywayTiles = [...laid].sort((p, q) => p - q);
  }

  // 창포원 앞 남쪽 접근로는 다른 랜드마크의 출입구 위치에 영향받지 않게 고정한다.
  ensureChangpowonCrossing() {
    // 자동 길 잇기가 만든 T자형 중복 다리는 아래의 직선 건널목으로 통일한다.
    for (let z = Math.floor(W(-93)); z <= Math.ceil(W(-90)); z++) for (let x = Math.floor(W(46)); x <= Math.ceil(W(48)); x++) {
      const k = this.i(...this.t(x + 0.5, z + 0.5));
      if (this.tile[k] !== T.BRIDGE || this.bkind[k] !== 2 || this.wk[k] !== WK.STREAM) continue;
      this.tile[k] = T.WATER;
      this.bkind[k] = 0;
    }
    for (let z = Math.floor(W(-89)); z <= Math.ceil(W(-88)); z++) for (let x = Math.floor(W(47)); x <= Math.ceil(W(48)); x++) {
      const k = this.i(...this.t(x + 0.5, z + 0.5));
      if (this.tile[k] !== T.WATER || this.wk[k] !== WK.STREAM) continue;
      this.tile[k] = T.BRIDGE;
      this.bkind[k] = 2;
    }
  }

  // 양쪽 끝이 같은 둑으로 이어지는 장식성/막다른 다리 조각은 물길로 되돌린다.
  // hanShore: 한강 다리 상판 칸도 둑으로 셈 (교통 계획이 깐 작은 다리는 false → scripts/check-terrain.mjs 와 같은 규칙)
  pruneDeadEndBridges({ hanShore = true } = {}) {
    const seen = new Uint8Array(NX * NZ);
    for (let start = 0; start < seen.length; start++) {
      if (seen[start] || this.tile[start] !== T.BRIDGE || this.bkind[start] !== 2) continue;
      const component = [start], shore = new Set();
      let minX = NX, maxX = 0, minZ = NZ, maxZ = 0;
      seen[start] = 1;
      for (let head = 0; head < component.length; head++) {
        const k = component[head], tx = k % NX, tz = (k / NX) | 0;
        minX = Math.min(minX, tx); maxX = Math.max(maxX, tx);
        minZ = Math.min(minZ, tz); maxZ = Math.max(maxZ, tz);
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = tx + dx, z = tz + dz;
          if (!this.inb(x, z)) continue;
          const next = this.i(x, z), t = this.tile[next];
          if (t === T.BRIDGE && this.bkind[next] === 2 && !seen[next]) { seen[next] = 1; component.push(next); }
          else if (t !== T.WATER && !(t === T.BRIDGE && (this.bkind[next] === 2 || !hanShore))) shore.add(next);
        }
      }
      // 해안 타일이 여러 개여도 같은 둑에서 굽어 나온 조각일 수 있다.
      // 다리 주위 3칸에서 다리를 제외한 육지 연결 성분을 센다.
      const visited = new Set();
      const within = (x, z) => x >= minX - 3 && x <= maxX + 3 && z >= minZ - 3 && z <= maxZ + 3;
      let banks = 0;
      for (const first of shore) {
        if (visited.has(first)) continue;
        banks++;
        if (banks >= 2) break;
        const queue = [first]; visited.add(first);
        for (let head = 0; head < queue.length; head++) {
          const k = queue[head], tx = k % NX, tz = (k / NX) | 0;
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const x = tx + dx, z = tz + dz;
            if (!this.inb(x, z) || !within(x, z)) continue;
            const next = this.i(x, z);
            if (visited.has(next) || this.tile[next] === T.WATER || this.tile[next] === T.BRIDGE) continue;
            visited.add(next); queue.push(next);
          }
        }
      }
      if (banks < 2) for (const k of component) { this.tile[k] = T.WATER; this.bkind[k] = 0; }
    }
  }

  // 흥인지문 남쪽 청계천: 다리와 그 옆에 남은 길 띠를 물로 돌려 한 줄로 연결한다.
  openHeunginjimunStream() {
    for (let z = -1; z <= 0; z++) for (let x = Math.floor(W(17)); x <= Math.ceil(W(23)); x++) {
      const [tx, tz] = this.t(x + 0.5, z + 0.5);
      const k = this.i(tx, tz);
      if (this.tile[k] !== T.BRIDGE || this.bkind[k] !== 2 || this.wk[k] !== WK.STREAM) continue;
      this.tile[k] = T.WATER;
      this.bkind[k] = 0;
    }
    // 넓힌 칸에서는 물길이 비스듬히 두 줄로 지나가서 흥인지문 동쪽까지 z=0 줄을 물로 채움 (둑 사이 풀밭 띠가 남지 않게)
    for (let x = Math.floor(W(11.75)); x <= Math.ceil(W(33)); x++) { // 청계광장 동쪽 끝(물길 시작)부터
      const [tx, tz] = this.t(x + 0.5, 0.5);
      const k = this.i(tx, tz);
      this.tile[k] = T.WATER;
      this.wk[k] = WK.STREAM;
      this.bkind[k] = 0;
    }
  }

  nextToHanBridge(k) {
    const tx = k % NX, tz = (k / NX) | 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (this.inb(tx + dx, tz + dz) && this.tile[this.i(tx + dx, tz + dz)] === T.BRIDGE && this.bkind[this.i(tx + dx, tz + dz)] === 1) return true;
    }
    return false;
  }
  // 한강 강변도로 (강변북로·올림픽대로처럼): 한강에서 2~3칸 떨어진 띠(예전 자전거길 자리)
  //  사람은 못 걷고 차는 빨리 달림. 지천을 만나면 작은 다리로 건너고, 한강 다리 진입로는 건널목으로 남김
  expressways() {
    const n = NX * NZ, band = new Uint8Array(n);
    this.express = new Uint8Array(n);
    // 강변도로 거리(hanRoadDist)는 칸마다 한 번만 재 둠 (이웃 다섯 칸이 같이 씀) · 늘 [dLo, dHi] 안이라 그 밖 칸은 재지 않고 건너뜀
    const dLo = Math.min(HAN_ROAD_D, ...HAN_PARKS.map((p) => p.depth)), dHi = Math.max(HAN_ROAD_D, ...HAN_PARKS.map((p) => p.depth));
    const roadD = new Float64Array(n).fill(NaN);
    const roadDist = (tx, tz) => {
      if (tx < 0 || tz < 0 || tx >= NX || tz >= NZ) return hanRoadDist(tx + 0.5 - HX, tz + 0.5 - HZ);
      const k = tz * NX + tx;
      if (Number.isNaN(roadD[k])) roadD[k] = hanRoadDist(tx + 0.5 - HX, tz + 0.5 - HZ);
      return roadD[k];
    };
    for (let k = 0; k < n; k++) {
      const d = this.dHan[k], t = this.tile[k];
      if (d < dLo || d > dHi + 1) continue;
      // 한강공원 자리는 공원 너머로 (hanParks.js) · 깊이가 바뀌는 곳은 이웃 칸 깊이까지 띠를 두껍게 (네 방향으로 끊기지 않게)
      const tx = k % NX, tz = (k / NX) | 0, Ds = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => roadDist(tx + dx, tz + dz));
      if (d < Math.min(...Ds) || d > Math.max(...Ds) + 1 || this.wk[k] === WK.HAN || this.wk[k] === WK.OUT || this.zone[k] === ZN.LANDMARK) continue;
      if (t === T.WATER && (this.wk[k] !== WK.STREAM || this.nextToHanBridge(k))) continue;
      band[k] = 1;
    }
    // 짧은 조각은 빼고 이어진 띠만
    const seen = new Uint8Array(n);
    for (let start = 0; start < n; start++) {
      if (!band[start] || seen[start]) continue;
      const part = [start]; seen[start] = 1;
      for (let h = 0; h < part.length; h++) {
        const k = part[h], tx = k % NX, tz = (k / NX) | 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (!this.inb(tx + dx, tz + dz)) continue;
          const j = this.i(tx + dx, tz + dz);
          if (band[j] && !seen[j]) { seen[j] = 1; part.push(j); }
        }
      }
      if (part.length < EXPRESS_MIN) continue;
      for (const k of part) {
        this.express[k] = EX.ROAD;
        if (this.tile[k] === T.WATER) { this.tile[k] = T.BRIDGE; this.bkind[k] = 2; } // 지천 위는 작은 다리
        else if (this.tile[k] !== T.BRIDGE) this.tile[k] = T.ROAD;
      }
    }
    // 지천 하구처럼 한쪽 둑에만 닿는 다리는 다시 물로 (그 칸은 강변도로에서도 뺌)
    this.pruneDeadEndBridges();
    for (let k = 0; k < n; k++) if (this.tile[k] === T.WATER) this.express[k] = EX.NONE;
    // 한강 다리 진입로 = 건널목 (다리로 걸어서 건너갈 수 있게) · 다리 폭(인도 포함 6칸)에 딱 맞게
    //  기울어진 다리 방향 그대로: 띠(옆으로 hw 안) 안 강둑 너머 6칸까지
    for (const b of this.bridgeInfo) {
      const ends = [b.sA - 6, b.sB + 6].map((s) => [b.cx + b.ux * s, b.cz + b.uz * s]);
      this.each(Math.min(...ends.map((e) => e[0])) - 4, Math.max(...ends.map((e) => e[0])) + 4, Math.min(...ends.map((e) => e[1])) - 4, Math.max(...ends.map((e) => e[1])) + 4, (k, x, z) => {
        const dx = x - b.cx, dz = z - b.cz, s = dx * b.ux + dz * b.uz, a = dx * b.vx + dz * b.vz;
        if (Math.abs(a) < b.hw && s >= b.sA - 6 && s <= b.sB + 6 && this.express[k] === EX.ROAD) this.express[k] = EX.CROSS;
      });
    }
  }

  // 강을 메운 한강공원 (hanParks.js fill · 뚝섬): 강변도로를 깐 뒤 그 남쪽 한강 물 칸을 땅으로 (강변도로는 옛 강둑 그대로)
  //  옛 강둑 모래도 잔디로 · 메운 땅의 한강까지 거리(dHan)는 새 물가에서 다시 · 새 물가 한 칸은 모래
  reclaimHanParks() {
    this.reclaimed = new Uint8Array(NX * NZ);
    for (const p of HAN_PARKS) {
      if (!p.fill) continue;
      const f = p.fill, xs = [f.x - f.rx, f.x + f.rx, ...(f.rects || []).flatMap((r) => [r[0], r[1]])], zs = [f.z - f.rz, f.z + f.rz, ...(f.rects || []).flatMap((r) => [r[2], r[3]])];
      this.each(Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs), (k, x, z, tx, tz) => {
        if (!inParkFill(p, x, z)) return;
        if (this.tile[k] === T.WATER && (this.wk[k] === WK.HAN || this.wk[k] === WK.STREAM)) { // 메운 땅 안에 남은 지천 끝 물 칸도 (뚝섬: 강변북로 밑에서 끝나는 세모 웅덩이)
          let n = tz; while (n > 0 && this.gu[this.i(tx, n)] < 0) n--; // 북쪽 강둑 구
          this.tile[k] = T.GRASS; this.wk[k] = WK.NONE; this.gu[k] = this.gu[this.i(tx, n)]; this.reclaimed[k] = 1;
        } else if (this.tile[k] === T.SAND && !this.express[k] && this.zone[k] === ZN.NONE) { this.tile[k] = T.GRASS; this.reclaimed[k] = 1; }
      });
    }
    const q = [];
    for (let k = 0; k < NX * NZ; k++) {
      if (!this.reclaimed[k]) continue;
      const tx = k % NX, tz = (k / NX) | 0;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]].some(([dx, dz]) => this.inb(tx + dx, tz + dz) && this.wk[this.i(tx + dx, tz + dz)] === WK.HAN)) { this.dHan[k] = 1; this.tile[k] = T.SAND; q.push(k); }
      else this.dHan[k] = 99;
    }
    for (let h = 0; h < q.length; h++) {
      const k = q[h], tx = k % NX, tz = (k / NX) | 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        if (!this.inb(tx + dx, tz + dz)) continue;
        const m = this.i(tx + dx, tz + dz);
        if (this.reclaimed[m] && this.dHan[m] > this.dHan[k] + 1) { this.dHan[m] = this.dHan[k] + 1; q.push(m); }
      }
    }
  }

  // 한강공원 (hanParks.js): 물가 → 옮긴 강변도로 앞까지 땅을 공원 구역으로 (차도·랜드마크·다리 진입로는 그대로 · 공원 안으로 들어오는 차도는 없음, 걸어서)
  //  물가 모래·자전거길(riverside)은 그대로 · 나머지는 잔디 · hanParkOf: 칸 → 공원 번호 (모양은 hanParkScene.js)
  paintHanParks() {
    this.hanParkOf = new Int8Array(NX * NZ).fill(-1);
    // 한강 다리 땅 위 진입로 둘레 2칸도 비움 (다리 끝 갈림길 차도가 공원 칸을 덮지 않게 · 고가 구간 밑은 공원)
    const nearApproach = (x, z) => this.bridgeInfo.some((b) => {
      const dx = x - b.cx, dz = z - b.cz, s = dx * b.ux + dz * b.uz, a = dx * b.vx + dz * b.vz;
      return Math.abs(a) <= b.hw + 2 && ((s >= b.sA - 3 && s <= Math.min(b.s0, b.h0 + 3)) || (s >= Math.max(b.s1, b.h1 - 3) && s <= b.sB + 3));
    });
    for (let k = 0; k < NX * NZ; k++) {
      if (!this.isLand(k) || this.zone[k] !== ZN.NONE || this.express[k] || this.tile[k] === T.ROAD) continue;
      if (nearApproach((k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ)) continue;
      const d = this.dHan[k], x = (k % NX) + 0.5 - HX, z = ((k / NX) | 0) + 0.5 - HZ;
      const filled = this.reclaimed[k] ? HAN_PARKS.findIndex((p) => inParkFill(p, x, z)) : -1;
      if (filled >= 0) { this.zone[k] = ZN.PARK; this.hanParkOf[k] = filled; continue; } // 메운 땅은 다 공원
      if (d < 1 || d >= hanRoadDist(x, z)) continue;
      const hit = hanParkAt(x, z);
      if (!hit) continue;
      this.zone[k] = ZN.PARK;
      this.hanParkOf[k] = HAN_PARKS.indexOf(hit.park);
    }
    // 공원마다 틀: 가운데 · 강둑을 따라 u · 강 쪽 n (물가 칸 무게중심 - 안쪽 칸 무게중심) → 모양대로 길·광장 칸 (hanParkScene.js 가 같은 틀로 그림)
    this.hanParkFrames = HAN_PARKS.map((p, i) => {
      const ks = []; for (let k = 0; k < NX * NZ; k++) if (this.hanParkOf[k] === i) ks.push(k);
      if (!ks.length) return null;
      const P = (k) => [(k % NX) + 0.5 - HX, ((k / NX) | 0) + 0.5 - HZ], mean = (l) => l.reduce((a, k) => [a[0] + P(k)[0] / l.length, a[1] + P(k)[1] / l.length], [0, 0]);
      const D = Math.max(...ks.map((k) => this.dHan[k])), wet = mean(ks.filter((k) => this.dHan[k] === 1)), dry = mean(ks.filter((k) => this.dHan[k] >= D - 1));
      let nx = wet[0] - dry[0], nz = wet[1] - dry[1]; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
      const [cx, cz] = mean(ks), ux = -nz, uz = nx;
      const us = ks.map((k) => (P(k)[0] - cx) * ux + (P(k)[1] - cz) * uz);
      const nIn = Math.min(...ks.map((k) => (P(k)[0] - cx) * nx + (P(k)[1] - cz) * nz)); // 가장 안쪽 (강변도로 쪽)
      return { id: p.id, name: p.name, style: p.style, cx, cz, ux, uz, nx, nz, D, nIn, u0: Math.min(...us), u1: Math.max(...us), tiles: ks };
    });
    // pave (hanParks.js): 공원 둘레 강변 띠 (강변도로 ~ 물가 · 공원 밖 잔디 · 모래 · 자전거길) 도 보도블럭 — 공원 가운데에서 남북 12칸 안 · x 범위 안
    HAN_PARKS.forEach((p) => {
      if (!p.pave) return;
      const [x0, x1] = p.pave;
      this.each(x0, x1, p.z - 12, p.z + 12, (k, x, z) => {
        if (!this.isLand(k) || this.zone[k] !== ZN.NONE || this.express[k] || this.tile[k] === T.ROAD) return; // 차도 등급(roadClass)은 이 뒤에 정해짐
        if (this.tile[k] !== T.GRASS && this.tile[k] !== T.SAND && this.tile[k] !== T.PATH) return;
        const d = this.dHan[k];
        if (d >= 1 && d < hanRoadDist(x, z)) { this.tile[k] = T.PLAZA; this.paved ||= new Uint8Array(NX * NZ); this.paved[k] = 1; }
      });
      // 강변 띠는 1칸 폭이라 땅 그림의 부드러운 섞기에 묻힘 → 칸 그대로 보도블록으로 덮어 칠함 (world.buildGround groundOverrides)
      //  범위 안 공원 보도블록 칸(좁은 끝이 잔디로 섞이던 곳) · 다리 고가 밑 칸(차도 칸이라 밑이 잔디로 그려지던 곳)도 같이
      const PK = p.paveKind || 'plaza'; // 반포: 밝은 회색 벽돌
      (this.groundOverrides ||= []).push({ x0, x1: x1 + 1, z0: p.z - 12, z1: p.z + 13, kind: (x, z, orig) => {
        const [tx, tz] = this.t(x, z);
        if (!this.inb(tx, tz)) return orig;
        const k = this.i(tx, tz), paveAt = (q) => this.paved?.[q] || (this.zone[q] === ZN.PARK && this.tile[q] === T.PLAZA);
        if (paveAt(k) || (this.viaduct?.[k] && this.dHan[k] >= 1 && this.dHan[k] < hanRoadDist(x, z))) return PK;
        // 보도블록에서 두 칸 안 차도 칸 (강 쪽 절반만 · 건너편 잔디 쪽은 그대로): 곡선 차도가 덮지 않는 칸 귀퉁이가 잔디 계단으로 남지 않게 밑바닥도 보도블록 (차도는 그 위에 그대로 그림)
        if (this.tile[k] === T.ROAD && this.dHan[k] <= hanRoadDist(x, z)) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (this.inb(tx + dx, tz + dz) && paveAt(this.i(tx + dx, tz + dz))) return PK;
        // 옛 강변도로 띠(express · 땅에는 차도를 안 그림) 중 보도블록에서 두 칸 안 · 강 쪽 절반만 (건너편 잔디 쪽은 그대로): 반포대교 남단 곡선 차도가 덮지 않는 귀퉁이가 잔디로 남지 않게 (차도는 그 위에 그대로)
        //  같은 쪽 판정: 가장 가까운 차도 중심선 점에서 볼 때 이 점과 그 보도블록 칸이 같은 쪽 (칸 단위 거리로는 굽은 차도 건너편과 구분이 안 됨)
        if (this.express?.[k]) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
          if (!this.inb(tx + dx, tz + dz) || !paveAt(this.i(tx + dx, tz + dz))) continue;
          const c = this.nearRoadPoint(p.id, x, z), qx = tx + dx + 0.5 - HX, qz = tz + dz + 0.5 - HZ;
          if (c && (x - c[0]) * (qx - c[0]) + (z - c[1]) * (qz - c[1]) > 0) return PK;
        }
        return orig === 'plaza' ? PK : orig; // 공원 가장자리 섞인 보도블록 픽셀도 같은 바닥으로
      } });
    });
    // 뚝섬: 공원 둘레 5칸 안 옛 강둑 모래(공원 밖 · 강변북로 옆)도 잔디로 (정리 안 된 흙 띠가 정원 옆에 남지 않게)
    for (const f of this.hanParkFrames) {
      if (f?.style !== 'ttukseom') continue;
      const near = new Set();
      for (const k of f.tiles) { const tx = k % NX, tz = (k / NX) | 0; for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) if (this.inb(tx + dx, tz + dz)) near.add(this.i(tx + dx, tz + dz)); }
      for (const k of near) if (this.tile[k] === T.SAND && !this.express[k]) this.tile[k] = T.GRASS;
    }
    for (const f of this.hanParkFrames) {
      if (!f) continue;
      for (const k of f.tiles) {
        const d = this.dHan[k], x = (k % NX) + 0.5 - HX, z = ((k / NX) | 0) + 0.5 - HZ, u = (x - f.cx) * f.ux + (z - f.cz) * f.uz;
        if (this.tile[k] !== T.GRASS && this.tile[k] !== T.SAND && this.tile[k] !== T.PATH) continue;
        if (f.style === 'terrace') { if (d <= 3) this.tile[k] = T.PLAZA; continue; }           // 물가 곡선 계단 · 산책 광장
        if (f.style === 'amphi') { this.tile[k] = T.PLAZA; continue; } // 반원 계단 광장 · 강변도로 앞까지 모두 보도블럭 (잔디 없음)
        if (f.style === 'ttukseom') { if (this.tile[k] === T.SAND) this.tile[k] = T.GRASS; continue; } // 잔디 띠 정원 (뚝섬 · 옛 강둑 모래도 잔디 · 모양은 hanParkScene)
        if (f.style === 'poplar') { if (this.tile[k] === T.PATH) this.tile[k] = T.GRASS; continue; } // 탁 트인 잔디밭 (자전거길·산책로 포장 없음)
        if (f.style === 'nanji' || f.style === 'meadow') { if (this.tile[k] === T.PATH || this.tile[k] === T.SAND) this.tile[k] = T.GRASS; continue; } // 난지(물놀이장·풀밭·흙길) · 강서(긴 풀밭) 바닥은 다 잔디 (보도블록·모래 없음 · 모양은 hanParkScene)
        if (f.style === 'willow') { if (this.tile[k] === T.PATH || this.tile[k] === T.SAND) this.tile[k] = T.GRASS; continue; } // 바닥은 다 잔디 (물가 돌 강둑 · 연회색 산책로는 hanParkScene 이 그림)
        if (f.style === 'pool') { if (d >= 3 && d <= f.D - 1 && Math.abs(u) <= 6) this.tile[k] = T.PLAZA; continue; } // 야외 수영장 마당
        // 잔디밭 사이 굽은 산책로 (자전거길과 나란히 물결치며 · 10칸마다 자전거길로 이어지는 샛길)
        const mid = 2.5 + (f.D - 3) * 0.5 + 1.2 * Math.sin(u * 0.33);
        if (d >= 3 && (Math.abs(d - mid) < 0.6 || Math.abs(((u % 10) + 10) % 10 - 5) < 0.5)) this.tile[k] = T.PATH;
      }
    }
  }

  // 도로를 만든 뒤, 기존 시설 부지에만 남은 물 칸을 땅으로 복구한다.
  // 물길 전체나 랜드마크 좌표를 움직이지 않으므로 주변 동선에 미치는 영향을 줄인다.
  protectLandmarkGround() {
    for (const L of LANDMARKS) {
      if (!L.ground || L.inRiver || L.island) continue;
      const ground = { plaza: T.PLAZA, path: T.PATH, road: T.ROAD, grass: T.GRASS }[L.ground];
      this.each(L.x - L.hw, L.x + L.hw - 0.01, L.z - L.hd, L.z + L.hd - 0.01, (k) => {
        if (this.tile[k] !== T.WATER && !(this.tile[k] === T.BRIDGE && this.bkind[k] === 2)) return;
        this.tile[k] = ground;
        this.wk[k] = WK.NONE;
        this.bkind[k] = 0;
        this.zone[k] = L.zone;
        this.gu[k] = GI[L.gu];
      });
    }
  }

}
