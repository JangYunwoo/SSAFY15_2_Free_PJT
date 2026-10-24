// 차도를 내지 않는 구역 (섬 좌표 직사각형 [x0, x1, z0, z1]) — 실제 도로 원본(roads.json 의 바탕)에 있어도 이 안은 지움
//  roadSource.siteAt 이 랜드마크 부지처럼 다룸: 노선은 잘리고, 잇는 길·연결로도 지나가지 않음 → 끊긴 끝은 막다른 길 정리(fixDeadEnds)가 걷어냄
//  사람은 그대로 걸어 다님 (칸·충돌 판정은 바꾸지 않음)
export const ROAD_CUTS = Object.freeze([
  // 서울숲 서쪽 중랑천 둘레: 성수대교 북단에서 서울숲으로 들어가던 동부간선도로·잇는 길 (강변북로만 남김 · 하천 위쪽은 보행 다리)
  Object.freeze({ id: 'seoulforest', rect: Object.freeze([54, 67, 3, 18.5]) }),
  // 서울숲 동쪽 · 어린이대공원 서북쪽: 천호대로에서 내려와 어린이대공원 모서리를 돌던 하위 도로·연결로 (동부간선도로 끝 → 동일로는 곧게)
  Object.freeze({ id: 'childrenpark-nw', rect: Object.freeze([83.6, 92, 6.5, 15]) }),
  // 서울숲 남동쪽: 곧은 동일로(FIXED_ROADS)와 겹쳐 비스듬히 강변북로로 내려가던 옛 동일로
  Object.freeze({ id: 'seoulforest-se', rect: Object.freeze([70, 82, 15, 30]) }),
  // 숭례문 남쪽 · 남산 북쪽: 한강대로 끝에서 갈고리처럼 꺾여 숭례문 쪽으로 들어가던 짧은 길들 (남산을 돌아 내려가는 길로 바꿈)
  Object.freeze({ id: 'sungnyemun-hook', rect: Object.freeze([-2.4, 10, 6.5, 13.2]) }),
  // 강남역: 남부순환로 북쪽으로 ㄱ자로 튀어나왔던 강남대로 끝 · 경부고속도로로 꺾이던 잇는 길 (처음부터 잘라 트램 고가·승강장 높이가 같은 길로 정해지게)
  Object.freeze({ id: 'gangnamstn-north', rect: Object.freeze([48, 55, 100, 111]) }),
]);

// 직접 놓는 차도 (섬 좌표 꺾은선): 잘라 낸 자리를 곧게 다시 잇는 길 · 끝은 정리 때 옮기지 않음 (roadSource snapNodes)
export const FIXED_ROADS = Object.freeze([
  // 잠실역 사거리: 양재대로에서 잠실역 옆 · 롯데월드 남쪽(석촌호수 북쪽)을 지나 잠실대교 남단 길까지 (롯데·올림픽공원 출입구 연결로가 없어져 역 둘레에 차도가 없던 곳)
  Object.freeze({ name: '올림픽로', points: Object.freeze([[138, 79.5], [129.5, 84.5], [124, 86.6], [107.4, 86.5]]) }),
  // 잠실대교 남단: 다리 방향 그대로 내려와 롯데월드몰 쪽으로 꺾이지 않고 서쪽(남부순환로)으로 부드럽게 휨 (예전 다리 끝 연결로 대신)
  Object.freeze({ name: '잠실로', points: Object.freeze([[109.978, 77.891], [110.6, 82], [109.6, 84.8], [107.4, 86.5], [103, 89.8], [97, 95], [93.5, 98.2]]) }),
  // 천호대로: 어린이대공원 북동쪽 모서리를 스치던 길을 2호선 철길 바깥(북동쪽)으로 크게 돌려 천호대교 북단까지
  Object.freeze({ name: '천호대로', points: Object.freeze([[85.8, 1.9], [92, -2.4], [100, -3.4], [108, -0.6], [113.5, 5], [114.2, 11], [112.442, 18.038]]) }),
  // 가양대교 북단: 다리에서 나온 길은 강변북로 하나로 · 북쪽 내부순환로는 난지한강공원 북동쪽에서 강변북로에 삼거리로
  Object.freeze({ name: '내부순환로', points: Object.freeze([[-61.3, -4.9], [-63.6, -4.6], [-66, -4.7]]) }),
  // 양화대교 남단: 서부간선도로 끝을 다리 끝 옆구리가 아닌 서쪽에서 올림픽대로에 T자로
  Object.freeze({ name: '서부간선도로', points: Object.freeze([[-80.2, 63.9], [-81.4, 57.2]]) }),
  // 언주로: 코엑스 남서쪽에서 끊겼던 토막을 남부순환로까지 곧게 (한 줄로)
  Object.freeze({ name: '언주로', points: Object.freeze([[64.5, 103.6], [65, 109.1]]) }),
  // 성북구 내부순환로·북부간선도로 갈림목: 도봉로를 남쪽에서 곧게 올려 한 점에서 만나는 사거리로 (비스듬히 잇던 짧은 길 대신)
  Object.freeze({ name: '도봉로', points: Object.freeze([[49, -53.1], [56.5, -51], [57.8, -44.3]]) }),
  // 광화문: 경복궁 남쪽 담을 따라 통일로에서 동쪽으로 가로지르는 길 (광장은 그 남쪽 · 흥인지문·DDP 북쪽을 지나 동쪽 하위 도로까지)
  Object.freeze({ name: '율곡로', points: Object.freeze([[-13.4, -10.5], [-8, -10.8], [40, -10.8], [48, -11.7], [55.5, -13.8]]) }), // 동쪽 끝은 경동시장 앞 내부순환로에 완만하게 (뾰족하게 되접히지 않게)
  // 숭례문 남쪽 한강대로 끝에서 남산 북쪽 · 동쪽을 돌아 녹사평대로까지 (숭례문으로 들어가던 짧은 길 대신)
  Object.freeze({ name: '소월로', points: Object.freeze([[-3.2, 11.2], [3, 11.5], [9.5, 11.6], [12.7, 13.4], [13, 22], [11.6, 28], [10.1, 31.1]]) }),
  // 서울숲 동쪽 곧은 길: 천호대로(동부간선도로 끝)에서 숲 동쪽 가장자리를 따라 곧게 남쪽 강변북로까지 (끝은 강변북로에 이어 붙음 · 길 동쪽은 어린이대공원 · 성수동)
  Object.freeze({ name: '동일로', points: Object.freeze([[85.8, 1.9], [83, 6.5], [83, 24.6], [83, 32.6]]) }),
  // 어린이대공원과 성수동(카페거리·편집샵) 사이: 동일로에서 동쪽 강변북로까지 곧게
  Object.freeze({ name: '아차산로', points: Object.freeze([[83, 24.6], [109.58, 24.6]]) }),
]);

// 다 만든 뒤 빼는 길 (섬 좌표 직사각형): 강변도로를 이은 뒤 이 안에만 있는 일반 길(강변도로·한강 다리·직접 놓는 길 빼고)을 뺌
//  처음부터 자르면 끊긴 다리 끝에 연결로가 새로 나며 정리 순서가 바뀌어 먼 곳 길까지 달라짐 → 마지막에
export const LATE_CUTS = Object.freeze([
  // 잠실대교 북단 ~ 천호대교 북단: 강변북로와 나란히 두 갈래로 가던 하위 도로 (강변북로 하나로)
  Object.freeze({ id: 'jamsil-cheonho-n', rect: Object.freeze([101, 113, 17.5, 34]) }),
  // 잠실야구장 옆 2호선 밑: 남부순환로·영동대로 사이에 세모로 돌던 잇는 길 둘 (한 길로)
  Object.freeze({ id: 'ballpark-triangle', rect: Object.freeze([75.5, 84, 94.5, 102.3]) }),
  // 잠실대교 남쪽 끝 연결로 (잠실로로 바꿈) · 천호대교 북단 옆 짧은 잇는 길 (천호대로를 돌림)
  Object.freeze({ id: 'jamsil-s-connector', rect: Object.freeze([93, 112, 77.5, 99]) }),
  Object.freeze({ id: 'cheonho-n-link', rect: Object.freeze([107.5, 113, 15.5, 18.5]) }),
  // 성수대교 북쪽 끝 연결로: 강변북로 바로 북쪽에 나란히 두 겹으로 가던 길
  Object.freeze({ id: 'seongsu-n-connector', rect: Object.freeze([12.5, 54, 18, 22]) }),
  // 가양대교 북쪽 끝 연결로 (내부순환로를 강변북로에 삼거리로) · 양화대교 남단 지그재그 잇는 길 (서부간선도로 끝은 올림픽대로에 T자로 저절로 붙음)
  Object.freeze({ id: 'gayang-n-connector', rect: Object.freeze([-85, -61, -16, -4.5]) }),
  Object.freeze({ id: 'yanghwa-s-link', rect: Object.freeze([-78.5, -75, 59, 63]) }),
  // 성북구 갈림목 옆 비스듬한 잇는 길
  Object.freeze({ id: 'seongbuk-diagonal', rect: Object.freeze([48.5, 60.5, -53.6, -45.5]) }),
]);

// 다 만든 뒤 길의 일부만 잘라 냄 (이름이 names 인 일반 길에서 rect 안 구간) · 잘린 끝이 직접 놓는 길 꼭짓점 1.5칸 안이면 그 점에 붙임
export const LATE_CLIPS = Object.freeze([
  // 서울숲 동쪽: 천호대로·동일로 갈림목을 비스듬히 가로질러 숲 쪽으로 갈고리처럼 꺾이던 동부간선도로 끝
  Object.freeze({ id: 'forest-east-hook', names: Object.freeze(['동부간선도로']), rect: Object.freeze([78, 85.6, 1.95, 12]) }),
  // 어린이대공원 북동쪽: 공원 모서리를 스치던 옛 천호대로 (철길 바깥으로 돌린 천호대로가 대신)
  Object.freeze({ id: 'childrenpark-ne', names: Object.freeze(['천호대로']), rect: Object.freeze([85.9, 111, 1.0, 17]) }),
  // 양화대교 남단: 다리 끝 서쪽으로 둥글게 튀어나왔다 돌아오는 잇는 길 (서부간선도로 끝은 올림픽대로에 T자)
  Object.freeze({ id: 'yanghwa-s-bulge', names: Object.freeze(['실제 하위 도로', '서부간선도로']), rect: Object.freeze([-80, -74.5, 58.5, 64]) }),
]);

export const inRoadCut = (x, z) => ROAD_CUTS.some(({ rect: [x0, x1, z0, z1] }) => x >= x0 && x < x1 && z >= z0 && z < z1);

// 옮긴 지천을 차도가 건너는 자리 (섬 좌표 꺾은선): 실제 하위 도로처럼 잇는 길이 이 위로만 지천을 짧은 다리로 건넘
//  실제 다리 자리는 경위도 원본(shared/seoul-roads-minor.src.json)에 있지만, 지천을 옮긴 곳은 그 자리가 물 밖이 되어 따로 둠
export const STREAM_ROAD_CROSSINGS = Object.freeze([
  // 샛강을 남쪽으로 옮김 (seoulMap STREAMS): 여의대로 자리 — 마포대교 남단에서 여의도를 지나 은행·노량진수산시장 사이로 남쪽 동네
  Object.freeze([[-45.6, 74], [-45.6, 90]]),
]);
