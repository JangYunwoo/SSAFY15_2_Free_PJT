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
