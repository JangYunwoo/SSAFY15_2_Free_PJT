// 트램(2호선 본선 순환선) 정류장: 이름·실제 역 위치(경위도, shared/seoul-line2.src.json 의 OSM 역 노드)·근처 · 역 이동 메뉴 그림 자리
//  순서는 실제 2호선 순환(외선) 방향 = 트램 경로(src/game/tramPlan.js) 방향 · 정류장을 늘리려면 여기 한 줄만 (예: 건대입구 127.0703, 37.5404)
//  승강장은 tramPlan 이 실제 역에서 가장 가까운 트램 경로 옆 길가(연석 쪽)에 놓음
//  menu: 역 이동 창(SubwayPanel)의 순환선 그림에서 자리 [왼쪽 %, 위 %]
export const TRAM_STOPS = Object.freeze([
  Object.freeze({ id: 'cityhall', name: '시청', lon: 126.973964, lat: 37.563091, near: '덕수궁·광화문', menu: [50, 22] }),
  Object.freeze({ id: 'hongdae', name: '홍대입구', lon: 126.923464, lat: 37.556676, near: '홍대 거리·연남동', menu: [18, 22] }),
  Object.freeze({ id: 'sindorim', name: '신도림', lon: 126.891191, lat: 37.508951, near: '구로·영등포', menu: [18, 78] }),
  Object.freeze({ id: 'sadang', name: '사당', lon: 126.982546, lat: 37.476478, near: '사당역 사거리·관악산 입구', menu: [38, 78] }),
  Object.freeze({ id: 'gangnam', name: '강남', lon: 127.027608, lat: 37.4979, near: '강남대로·테헤란로', menu: [62, 78] }),
  Object.freeze({ id: 'jamsil', name: '잠실', lon: 127.101667, lat: 37.513691, near: '롯데월드타워·석촌호수', menu: [82, 78] }),
  Object.freeze({ id: 'wangsimni', name: '왕십리', lon: 127.037136, lat: 37.561222, near: '성동구청·서울숲', menu: [82, 22] }),
]);

// 실제 경로 대신 지나는 길 (섬 좌표 [x, z], tramGeo 로 남북을 넓힌 뒤 기준 · 순환 방향 순서)
//  첫 점·끝 점에서 가장 가까운 실제 경로 점 사이를 이 점들로 바꿈 → tramPlan 이 도로에 붙이거나 잔디 궤도로 깔고 둥글게 다듬음
//  gangnam: 서초에서 강남역 빌딩 위(북쪽)를 스치지 않고 빌딩과 예술의전당 사이 큰길(남부순환로)로 → 잠실까지 곧게 (삼성·종합운동장 쪽으로 올라가지 않음)
export const TRAM_DETOURS = Object.freeze([
  Object.freeze({ id: 'gangnam', via: [[26, 113], [32, 114.5], [45, 113.6], [52, 112.3], [62, 110.4], [78, 105], [92, 99], [99, 92], [103, 84.5]] }),
]);
