// 🏛️ 서울시청 민원실에서 받는 지원금 종류 (서버 MailService.CITY_HALL_KEYS · code = dedupe_key 의 "story:" 뒤)
//  민원실 창(CityHallDesk) 슬롯 · 받은 뒤 토스트 이름
export const CITY_HALL_FUNDS = Object.freeze({
  SEOUL_ARRIVAL_BONUS: Object.freeze({ icon: '🏛️', name: '서울 정착 지원금', note: '서울섬 첫날을 마친 주민에게' }),
  FARM_STARTER_FUND: Object.freeze({ icon: '🌱', name: '생활 정착 지원금', note: '텃밭 · 씨앗 마련용' }),
});

export const cityHallFundName = (code) => CITY_HALL_FUNDS[code]?.name || '정착 지원금';
