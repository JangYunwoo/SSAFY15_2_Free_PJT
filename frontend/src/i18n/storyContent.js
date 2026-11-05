import { englishContent, humanizeCode } from './content.js';

// 7막 이후(사업 · 최종 조건) 서버가 한국어로 주는 내용의 영어 모양. 한국어 화면에서는 서버 글을 그대로 쓴다.
//  - 사업 업종 (BusinessSector) · 이번 주 미션 (BusinessV2Rules) · 손님 주문 · 최종 조건 (FinaleService)
//  - 손님 주문 보기는 서버로 그대로 돌려보내야 하므로 보여 주는 글만 바꾼다.

const SECTOR_NAMES = Object.freeze({
  FISHERY: 'Seafood Distribution', AGRI: 'Produce Distribution', MOTORSPORT: 'Motorsport', REAL_ESTATE: 'Property Management',
});
const SECTOR_DESCRIPTIONS = Object.freeze({
  FISHERY: 'Sell fish you caught yourself, up to the contract amount',
  AGRI: 'Sell crops you harvested yourself, up to the contract amount',
  MOTORSPORT: 'Finish kart and race runs normally, up to the contract count',
  REAL_ESTATE: 'Pay upkeep on your properties and collect rent at settlement',
});
// 서버 업종 이름 → 코드 (피날레 기록의 사업 이름은 이름만 온다)
const SECTOR_BY_NAME = Object.freeze({ '수산 유통': 'FISHERY', '농산 유통': 'AGRI', '모터스포츠': 'MOTORSPORT', '부동산 운영': 'REAL_ESTATE' });

export function localizeSector(sector, language) {
  if (!sector || language !== 'en') return sector;
  return {
    ...sector,
    label: englishContent(sector.label, { language, code: sector.code, fallback: 'Business', overrides: SECTOR_NAMES }),
    description: englishContent(sector.description, { language, code: sector.code, fallback: 'Business', overrides: SECTOR_DESCRIPTIONS }),
  };
}

/** 사업 이름 (피날레 기록) */
export const localizeBusinessName = (name, language) => englishContent(name, { language, code: SECTOR_BY_NAME[name], fallback: 'My business', overrides: SECTOR_NAMES });

const MISSIONS = Object.freeze({
  DELIVER_FISHERY: (m) => `Deliver ${m.target} fish you caught yourself`,
  DELIVER_AGRI: (m) => `Deliver ${m.target} crops you harvested yourself`,
  DELIVER: (m) => `Deliver ${m.target} items`,
  SPONSOR_RACES: (m) => `Finish ${m.target} races with a sponsor logo`,
  UPKEEP: () => 'Pay this week\'s home upkeep',
  CUSTOMER: () => 'Fill a shop customer\'s order once',
  FLYER: (m) => `Hand out flyers (visit ${m.target} landmark guide spots)`,
});

/** 이번 주 미션 이름 */
export function localizeMissionLabel(mission, sector, language) {
  if (language !== 'en' || !mission) return mission?.label;
  const make = MISSIONS[`${mission.code}_${sector}`] || MISSIONS[mission.code];
  return englishContent(mission.label, { language, fallback: make ? make(mission) : humanizeCode(mission.code, 'Mission') });
}

const SITE_LABELS = Object.freeze({ '노점': 'Street stall' });
export const localizeSiteLabel = (site, language) => englishContent(site?.label, { language, code: site?.label, fallback: 'Business site', overrides: SITE_LABELS });

const CUSTOMER_HINTS = Object.freeze({
  '잔칫상에 올릴 붉은 생선을 찾아요.': 'They want a red fish for a feast table.',
  '국물 내기 좋은 작은 생선을 찾아요.': 'They want a small fish that makes good broth.',
  '매운탕 끓일 검은 생선을 찾아요.': 'They want a dark fish for spicy fish stew.',
  '샐러드에 넣을 잎채소를 찾아요.': 'They want a leafy vegetable for a salad.',
  '케이크 위에 올릴 빨간 과일을 찾아요.': 'They want a red fruit to put on a cake.',
  '파스타 소스로 쓸 채소를 찾아요.': 'They want a vegetable for pasta sauce.',
  '스폰서가 로고를 붙일 자리를 물어요 — 가장 잘 보이는 곳은?': 'A sponsor asks where to put their logo — where is it most visible?',
  '관중이 다음 레이스 시간을 물어요 — 어디서 확인하나요?': 'A fan asks when the next race is — where can they check?',
  '팬이 사인을 받고 싶대요 — 무엇에 해 줄까요?': 'A fan wants an autograph — what should you sign?',
  '세입자가 물이 샌대요 — 누구를 부를까요?': 'A tenant has a leak — who should you call?',
  '손님이 조용한 집을 찾아요 — 어디를 보여 줄까요?': 'A client wants a quiet home — which one do you show?',
  '계약 전에 꼭 보여 줄 서류는?': 'Which document must you show before signing?',
});
const CUSTOMER_OPTIONS = Object.freeze({
  '참돔': 'Red sea bream', '멸치': 'Anchovy', '고등어': 'Mackerel', '우럭': 'Rockfish', '전갱이': 'Horse mackerel',
  '딸기': 'Strawberry', '상추': 'Lettuce', '토마토': 'Tomato',
  '트렁크 안': 'Inside the trunk', '차 지붕 · 옆면': 'Roof and sides', '바퀴 안쪽': 'Inside the wheels',
  '레이싱 센터 일정판': 'Racing Center schedule board', '수산시장': 'Fish market', '카페 메뉴판': 'Cafe menu board',
  '헬멧 · 모자': 'Helmet or cap', '엔진 오일': 'Engine oil', '타이어 안쪽': 'Inside a tire',
  '배관 수리공': 'Plumber', '요리사': 'Chef', '택시 기사': 'Taxi driver',
  '공사장 옆': 'Next to a construction site', '공원 옆 높은 층': 'High floor by the park', '기찻길 옆': 'Next to the railway',
  '등기부 등본': 'Property registry', '영화표': 'Movie ticket', '메뉴판': 'Menu',
});
export const localizeCustomerHint = (hint, language) => englishContent(hint, { language, code: hint, fallback: 'A customer is waiting for an order.', overrides: CUSTOMER_HINTS });
export const localizeCustomerOption = (option, index, language) => englishContent(option, { language, code: option, fallback: `Option ${index + 1}`, overrides: CUSTOMER_OPTIONS });

// --- 7막 최종 조건 (FinaleService.evaluate) ---------------------------------

const CONDITION_TITLES = Object.freeze({
  PREMIUM_APARTMENT: 'Premium apartment', RACING_MASTERY: 'Racing mastery', GAME_MASTERY: 'All game mastery',
  BUSINESS: '3 business settlements · 2 profitable', PASSPORT: 'Content stamps', BATTLE_ROYALE: 'Battle royale finishes · top ranks',
  ACTIVE_DAYS: 'Active days',
});
const APARTMENT_BLOCKERS = Object.freeze({
  '펜트하우스(APARTMENT · PENTHOUSE) 매물을 사 주세요.': 'Buy a penthouse (APARTMENT · PENTHOUSE) listing.',
  '만기가 지난 대출을 먼저 갚아 주세요.': 'Pay off your overdue loan first.',
  '아파트를 가진 채로 이번 주 유지비를 한 번 내 주세요.': 'Pay this week\'s upkeep once while you own the apartment.',
  '펜트하우스에 걸린 대출을 다 갚아 주세요.': 'Pay off the loan on your penthouse.',
});
const BLOCKERS = Object.freeze({
  PREMIUM_APARTMENT: () => 'Buy a premium apartment and pay it off.',
  RACING_MASTERY: (c) => `Finish races normally to raise racing mastery to Lv ${c.target}.`,
  GAME_MASTERY: (c) => `Raise every game's mastery to the top level (${c.current}/${c.target}).`,
  BUSINESS: (c) => `Finish 3 weekly settlements in one sector (at least 2 profitable). Now: ${c.current}.`,
  PASSPORT: () => 'Fill the empty slots in your content stamps.',
  BATTLE_ROYALE: (c) => (Number(c.current) < Number(c.target) ? `Play ${c.target} battle royale matches to the end without going idle.`
    : 'Finish in the top half of players once in battle royale.'),
  ACTIVE_DAYS: () => 'Earn money or play a match on different days. Once a day is enough.',
});

export function localizeCondition(condition, language) {
  if (!condition || language !== 'en') return condition;
  const blocker = condition.blocker && (APARTMENT_BLOCKERS[condition.blocker] || englishContent(condition.blocker, {
    language, fallback: BLOCKERS[condition.code]?.(condition) || 'Complete this condition.',
  }));
  return {
    ...condition,
    title: englishContent(condition.title, { language, code: condition.code, fallback: humanizeCode(condition.code, 'Condition'), overrides: CONDITION_TITLES }),
    unit: condition.unit === 'Lv' ? 'Lv' : '',
    blocker,
  };
}

export const localizeMastery = (game, language) => (language !== 'en' || !game ? game
  : { ...game, title: englishContent(game.title, { language, code: game.gameId, fallback: humanizeCode(game.gameId, 'Game') }) });

/** GET /finale 결과의 조건 · 게임별 숙련 이름 */
export function localizeFinale(data, language) {
  const q = data?.qualification;
  if (!q || language !== 'en') return data;
  return {
    ...data,
    qualification: {
      ...q,
      conditions: (q.conditions || []).map((c) => localizeCondition(c, language)),
      masteries: q.masteries && q.masteries.map((g) => localizeMastery(g, language)),
    },
  };
}
