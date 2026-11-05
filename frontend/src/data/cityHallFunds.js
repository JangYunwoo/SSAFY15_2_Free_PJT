// 🏛️ 서울시청 민원실에서 받는 지원금 종류 (서버 MailService.CITY_HALL_KEYS · code = dedupe_key 의 "story:" 뒤)
//  민원실 창(CityHallDesk) 슬롯 · 받은 뒤 보상 카드(퀘스트 완료와 같은 팝업 · 동전 애니메이션)
export const CITY_HALL_FUNDS = Object.freeze({
  SEOUL_ARRIVAL_BONUS: Object.freeze({ icon: '🏛️', name: '서울 정착 지원금', note: '서울섬 첫날을 마친 주민에게' }),
  FARM_STARTER_FUND: Object.freeze({ icon: '🌱', name: '생활 정착 지원금', note: '텃밭 · 씨앗 마련용' }),
});

export const cityHallFundName = (code) => CITY_HALL_FUNDS[code]?.name || '정착 지원금';

/** 민원실에서 받은 뒤 띄우는 보상 카드 (ui.questCompleted 인자) · 남색 토스트 대신 (2026-11-05) */
export const cityHallFundCard = (code, coins) => ({
  icon: CITY_HALL_FUNDS[code]?.icon || '🏛️', kicker: 'CITY HALL', heading: '지원금 받기 완료!',
  title: `서울시청 민원실 · ${cityHallFundName(code)}`, coins: Number(coins) || 0,
});
