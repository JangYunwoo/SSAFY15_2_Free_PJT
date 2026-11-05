// 1장 걸어서 홍대 · 2장 지하철로 보리에게 (docs/1101todo리스트.md #5 #6) — 순수 모듈.
//  서버 StoryProgressionService.HONGDAE_* · BORI_STATION 과 자리 · 코드가 같다
//  (서버 반경은 위치 저장 지연만큼 조금 넓다: 홍대 거리 화면 13.5 · 서버 14).
//  홍대 거리 = 놀이터 · 코인노래방 · 인형뽑기가 한 줄 (z 12~15), 앞 잔디 z 16~17 · 홍대입구역 출구 (-39.5, 4.3).

export const HONGDAE = Object.freeze({ x: -38, z: 12, radius: 13.5 });
/** 걸어서 홍대: 길 안내 목적지 (코인노래방 앞 잔디) */
export const HONGDAE_WALK_TARGET = Object.freeze({ x: -37.5, z: 17.2 });
export const HONGDAE_WALK_NAME = '홍대 거리 (코인노래방 앞)';

/**
 * 걸어서 홍대 길 안내를 저절로 (다시) 켤까 (QA story1.hongdae-walk): 단계에 들어올 때 · 새로고침 뒤 · 탈것 등으로 안내가 꺼진 뒤.
 * 다른 안내가 켜져 있거나, 지도 · 대화 · 탈것 중이거나, 직접 「안내 종료」를 눌렀으면 켜지 않는다.
 */
export function shouldAutoGuideHongdae({ step, inside, declined, guiding, busy }) {
  return step === 'WALK_TO_HONGDAE' && !inside && !declined && !guiding && !busy;
}

/** 2장 보리(경동시장 농부의마켓)와 가장 가까운 2호선 역 */
export const BORI_STATION = 'wangsimni';

export const inHongdae = (x, z) => Math.hypot(x - HONGDAE.x, z - HONGDAE.z) <= HONGDAE.radius;

/** 지하철로 보리에게: 지금 자리에서 가장 가까운 역 (보리 역이 가장 가까우면 그 역 · 이미 다 왔다는 뜻) */
export function nearestStation(stations = [], from) {
  if (!from || !stations.length) return null;
  const at = (s) => ({ x: s.exit?.[0] ?? s.x, z: s.exit?.[1] ?? s.z });
  return [...stations].sort((a, b) => Math.hypot(at(a).x - from.x, at(a).z - from.z) - Math.hypot(at(b).x - from.x, at(b).z - from.z))[0];
}
