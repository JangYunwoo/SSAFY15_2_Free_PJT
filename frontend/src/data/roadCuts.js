// 차도를 내지 않는 구역 (섬 좌표 직사각형 [x0, x1, z0, z1]) — 실제 도로 원본(roads.json 의 바탕)에 있어도 이 안은 지움
//  roadSource.siteAt 이 랜드마크 부지처럼 다룸: 노선은 잘리고, 잇는 길·연결로도 지나가지 않음 → 끊긴 끝은 막다른 길 정리(fixDeadEnds)가 걷어냄
//  사람은 그대로 걸어 다님 (칸·충돌 판정은 바꾸지 않음)
export const ROAD_CUTS = Object.freeze([
  // 서울숲 서쪽 중랑천 둘레: 성수대교 북단에서 서울숲으로 들어가던 동부간선도로·잇는 길 (강변북로만 남김 · 하천 위쪽은 보행 다리)
  Object.freeze({ id: 'seoulforest', rect: Object.freeze([54, 67, 3, 18.5]) }),
]);

export const inRoadCut = (x, z) => ROAD_CUTS.some(({ rect: [x0, x1, z0, z1] }) => x >= x0 && x < x1 && z >= z0 && z < z1);

// 옮긴 지천을 차도가 건너는 자리 (섬 좌표 꺾은선): 실제 하위 도로처럼 잇는 길이 이 위로만 지천을 짧은 다리로 건넘
//  실제 다리 자리는 경위도 원본(shared/seoul-roads-minor.src.json)에 있지만, 지천을 옮긴 곳은 그 자리가 물 밖이 되어 따로 둠
export const STREAM_ROAD_CROSSINGS = Object.freeze([
  // 샛강을 남쪽으로 옮김 (seoulMap STREAMS): 여의대로 자리 — 마포대교 남단에서 여의도를 지나 은행·노량진수산시장 사이로 남쪽 동네
  Object.freeze([[-45.6, 74], [-45.6, 90]]),
]);
