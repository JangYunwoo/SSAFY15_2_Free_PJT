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
]);

// 직접 놓는 차도 (섬 좌표 꺾은선): 잘라 낸 자리를 곧게 다시 잇는 길 · 끝은 정리 때 옮기지 않음 (roadSource snapNodes)
export const FIXED_ROADS = Object.freeze([
  // 잠실역 사거리: 양재대로에서 잠실역 옆 · 롯데월드 남쪽(석촌호수 북쪽)을 지나 잠실대교 남단 길까지 (롯데·올림픽공원 출입구 연결로가 없어져 역 둘레에 차도가 없던 곳)
  Object.freeze({ name: '올림픽로', points: Object.freeze([[138, 79.5], [129.5, 84.5], [124, 86.6], [107.5, 86.5]]) }),
  // 광화문: 경복궁 남쪽 담을 따라 통일로에서 동쪽으로 가로지르는 길 (광장은 그 남쪽 · 흥인지문·DDP 북쪽을 지나 동쪽 하위 도로까지)
  Object.freeze({ name: '율곡로', points: Object.freeze([[-13.4, -10.5], [-8, -10.8], [40, -10.8], [53.2, -15.5]]) }),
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
]);

export const inRoadCut = (x, z) => ROAD_CUTS.some(({ rect: [x0, x1, z0, z1] }) => x >= x0 && x < x1 && z >= z0 && z < z1);

// 옮긴 지천을 차도가 건너는 자리 (섬 좌표 꺾은선): 실제 하위 도로처럼 잇는 길이 이 위로만 지천을 짧은 다리로 건넘
//  실제 다리 자리는 경위도 원본(shared/seoul-roads-minor.src.json)에 있지만, 지천을 옮긴 곳은 그 자리가 물 밖이 되어 따로 둠
export const STREAM_ROAD_CROSSINGS = Object.freeze([
  // 샛강을 남쪽으로 옮김 (seoulMap STREAMS): 여의대로 자리 — 마포대교 남단에서 여의도를 지나 은행·노량진수산시장 사이로 남쪽 동네
  Object.freeze([[-45.6, 74], [-45.6, 90]]),
]);
