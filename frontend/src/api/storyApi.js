import { call, newKey } from './v1.js';

export const storyApi = {
  discoveries: () => call('GET', '/me/place-discoveries'),
  discoverVisit: (placeCode) => call('POST', '/me/place-discoveries/visit', { placeCode }),
  exploreCurrentArea: () => call('POST', '/me/place-discoveries/explore'),
  progress: () => call('GET', '/me/main-story'),
  optIn: () => call('POST', '/me/main-story/opt-in'),
  pause: () => call('POST', '/me/main-story/pause'),
  resume: () => call('POST', '/me/main-story/resume'),
  meetKimssafy: () => call('POST', '/me/main-story/events/kimssafy-met'),
  completeGwanghwamunTour: () => call('POST', '/me/main-story/events/gwanghwamun-tour-complete'),
  gyeongbokLap: (checkpoint) => call('POST', '/me/main-story/events/gyeongbok-lap', { checkpoint }),
  mapOpened: () => call('POST', '/me/main-story/events/map-opened'),
  localNpcTalked: () => call('POST', '/me/main-story/events/local-npc-talked'),
  subwayRide: (from, to) => call('POST', '/me/main-story/events/subway-ride', { from, to }),
  // 1101 #5 #6 #7: 걸어서 홍대 · 홍대 둘러보기 한 자리 · 보리 · 유나와 이야기 (이동 단계는 방법을 따지지 않음)
  hongdaeArrived: () => call('POST', '/me/main-story/events/hongdae-arrived'),
  hongdaeSpot: (checkpoint) => call('POST', '/me/main-story/events/hongdae-spot', { checkpoint }),
  boriMet: () => call('POST', '/me/main-story/events/bori-met'),
  yunaMet: () => call('POST', '/me/main-story/events/yuna-met'),
  tutorialComplete: () => call('POST', '/me/main-story/events/tutorial-complete'),
  failure: () => call('POST', '/me/main-story/events/failure'),
  licenseTest: () => call('POST', '/me/main-story/license/test'),
  license: (attemptId) => call('POST', '/me/main-story/license', { attemptId }),
  combineClues: () => call('POST', '/me/main-story/events/combine-clues'),
  rubberDuckViewed: () => call('POST', '/me/main-story/events/rubber-duck-viewed'),
  acknowledgeCompletion: (chapter) => call('POST', `/me/main-story/completions/${chapter}/ack`),
  walkingChallenge: () => call('POST', '/me/main-story/events/walking-challenge'),
  receiveFirstVehicle: () => call('POST', '/me/main-story/events/first-vehicle-received'),
  // 막 구조 + 콘텐츠 스탬프 (서버 원장으로 소급 채움)
  passport: () => call('GET', '/me/main-story/passport'),
  // 장기 목표: 프리미엄 아파트 · 레이싱 영구 숙련 · 순자산 (2번작업 5단계)
  longGoals: () => call('GET', '/me/main-story/long-goals'),
  // 집 · 차 주간 유지비 (금액은 서버가 정함, 한국시간 주마다 한 번)
  upkeep: () => call('GET', '/me/upkeep'),
  settleUpkeep: (key = newKey()) => call('POST', '/me/upkeep/settle', null, key),
  // 4막 사업 운영 (업종 · 등록비 · 정산 금액은 서버가 정함, 사업당 한국시간 주마다 한 번)
  business: () => call('GET', '/me/business'),
  registerBusiness: (sector, key = newKey()) => call('POST', '/me/business/register', { sector }, key),
  settleBusiness: (key = newKey()) => call('POST', '/me/business/settle', null, key),
  // 사업 v2 (13번 #8): 설비 투자 · 납품 · 손님 응대. 값 · 금액 · 평판은 서버가 정하고 화면은 고른 것만 보낸다
  upgradeBusinessEquipment: (level, key = newKey()) => call('POST', '/me/business/equipment', { level }, key),
  deliverBusinessStock: ({ fishIds = [], crops = [] } = {}, key = newKey()) => call('POST', '/me/business/stock', { fishIds, crops }, key),
  serveBusinessCustomer: (choice, key = newKey()) => call('POST', '/me/business/missions/customer', { choice }, key),
  // 홍보 전단 인쇄 (13번 5장): 본문 없음 — 가격 100 · 평판 +2 · 주 3번은 서버 값
  printBusinessFlyer: (key = newKey()) => call('POST', '/me/business/flyer', null, key),
  // 5막 최종 자격 · 본편 완료(보상 한 번) · 엔딩 확인 상태 (2번작업 8단계)
  finale: () => call('GET', '/me/main-story/finale'),
  finaleRecap: () => call('GET', '/me/main-story/finale/recap'),
  completeFinale: (key = newKey()) => call('POST', '/me/main-story/finale/complete', null, key),
  finaleEnding: (status) => call('POST', '/me/main-story/finale/ending', { status }),
  // 스토리 검토 모드 (관리자가 켠 관리자 · QA 계정만, 서버가 확인 · 보상 없음)
  reviewMode: () => call('GET', '/me/main-story/review-mode'),
  reviewStep: (direction, from) => call('POST', '/me/main-story/review-step', { direction, from }),
  // 고향 친구 개인화 프로필 (player_profiles.story) · 재회 대화 (REUNION_TALK)
  storyProfile: () => call('GET', '/me/story-profile'),
  updateStoryProfile: (fields) => call('PUT', '/me/story-profile', fields),
  deleteStoryProfileField: (field) => call('DELETE', `/me/story-profile/${encodeURIComponent(field)}`),
  reunion: (body) => call('POST', '/story/reunion', body),
  remiConversation: (body) => call('POST', '/story/remi-conversation', body),
  consultRealtor: (body) => call('POST', '/story/realtor-consultation', body),
};
