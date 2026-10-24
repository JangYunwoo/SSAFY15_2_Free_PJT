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
]);

// 직접 놓는 차도 (섬 좌표 꺾은선): 잘라 낸 자리를 곧게 다시 잇는 길 · 끝은 정리 때 옮기지 않음 (roadSource snapNodes)
export const FIXED_ROADS = Object.freeze([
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
]);

export const inRoadCut = (x, z) => ROAD_CUTS.some(({ rect: [x0, x1, z0, z1] }) => x >= x0 && x < x1 && z >= z0 && z < z1);

// 옮긴 지천을 차도가 건너는 자리 (섬 좌표 꺾은선): 실제 하위 도로처럼 잇는 길이 이 위로만 지천을 짧은 다리로 건넘
//  실제 다리 자리는 경위도 원본(shared/seoul-roads-minor.src.json)에 있지만, 지천을 옮긴 곳은 그 자리가 물 밖이 되어 따로 둠
export const STREAM_ROAD_CROSSINGS = Object.freeze([
  // 샛강을 남쪽으로 옮김 (seoulMap STREAMS): 여의대로 자리 — 마포대교 남단에서 여의도를 지나 은행·노량진수산시장 사이로 남쪽 동네
  Object.freeze([[-45.6, 74], [-45.6, 90]]),
]);
