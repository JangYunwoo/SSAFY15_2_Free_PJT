// 관리자 화면 한글 이름표 · 쉬운 용어 풀이 (tests/adminWords.test.js)
//  서버가 주는 영어 코드(상태 · 사유 · 장소 · 단계)를 사람이 읽는 말로. 모르는 코드는 코드 그대로 보여 준다 (숨기지 않음).
import { stepTitle } from '../src/game/mainStory.js';

/** 어려운 말 → 마우스를 올리면 보이는 풀이 (<Term k="DAU" />) */
export const GLOSSARY = {
  DAU: '하루 동안 한 번이라도 들어온 사람 수',
  D1: '처음 온 다음 날 다시 들어온 사람 비율 (다시 온 사람)',
  D7: '처음 온 7일 뒤에 다시 들어온 사람 비율',
  p10: '아래에서 10% — 100명을 줄 세우면 10번째 값',
  p25: '아래에서 25% — 100명을 줄 세우면 25번째 값',
  p50: '중간값 — 절반은 이보다 작고 절반은 커요',
  p75: '아래에서 75% — 100명을 줄 세우면 75번째 값',
  p90: '위에서 10% — 100명 중 90번째 값 (느린 · 큰 쪽)',
  p95: '위에서 5% — 100번 중 95번째 값 (거의 가장 느린 쪽)',
  p99: '위에서 1% — 100번 중 99번째 값 (가장 느린 쪽)',
  지니: '돈이 한쪽에 몰린 정도. 0 = 모두 같음, 1 = 한 명이 다 가짐',
  퍼널: '단계마다 몇 명이 남고 몇 명이 그만두는지',
  tick: '게임 서버가 모두의 위치를 한 번 갱신하는 것 (늦으면 캐릭터가 버벅여요)',
  LLM: 'AI 대화 모델 (주민이 직접 생각해서 말하는 것)',
  fallback: 'AI가 대답을 못 해서 미리 정해 둔 대답으로 대신한 것',
  timeout: '정해진 시간 안에 대답이 오지 않음',
  drain: '서버를 끄기 전에 새 방을 안 받고 남은 방이 끝나길 기다리는 중',
  KB: '데이터 양 (1KB = 글자 약 1,000개)',
};

/** 계정 · 진행 상태 */
export const STATUS_LABEL = {
  ACTIVE: '사용 중', SUSPENDED: '정지', DELETED: '삭제', BANNED: '정지',
  PAUSED: '멈춤', COMPLETED: '끝냄', PENDING: '기다림', RUNNING: '진행 중', DONE: '끝', CANCELLED: '취소', FAILED: '실패',
  OPEN: '열림', RESOLVED: '처리함', DISMISSED: '기각',
};
export const ROLE_LABEL = { ADMIN: '관리자', USER: '일반 유저' };
export const NOTICE_KIND = { TOAST: '한 번 알림', BANNER: '위 띠 배너' };

/** 냥 원장 사유 (CoinReasonType) */
export const REASON_TYPE_LABEL = {
  QUEST_REWARD: '의뢰 · 부탁 보상', GAME_REWARD: '게임 보상', SHOP_PURCHASE: '가게 구매', VEHICLE_SAVE: 'AI 차 저장', TAXI_FARE: '택시비',
  PROPERTY_BUY: '집 구매', PROPERTY_SELL: '집 판매', MARKET_BUY: '마켓 구매', MARKET_SELL: '마켓 판매', CREATOR_ROYALTY: '디자인 수익',
  REFUND: '환불', ADMIN_ADJUSTMENT: '관리자 지급 · 회수', MIGRATION_OPENING_BALANCE: '처음 잔액', VEHICLE_GENERATION: 'AI 차 만들기',
  LOTTERY_TICKET: '복권 구매', LOTTERY_PRIZE: '복권 당첨', LOAN_DISBURSE: '대출 받음', LOAN_REPAY: '대출 갚음', PROPERTY_INCOME: '부동산 수입',
  CASINO_BET: '카지노 걸기', CASINO_PRIZE: '카지노 당첨', VEHICLE_MODEL_PURCHASE: '차 구매', PROPERTY_BUILD: '건물 짓기',
  FARM_SEED_BUY: '씨앗 구매', FARM_CROP_SELL: '작물 판매', FARM_EXPAND: '밭 넓히기', FARM_FERTILIZER_BUY: '비료 구매',
  DESIGN_LICENSE_BUY: '디자인 사용권 구매', DESIGN_LICENSE_SELL: '디자인 사용권 판매', QA_REWARD: '버그 신고 보상', FISH_SALE: '물고기 판매',
  DRAWN_VEHICLE_SAVE: '그린 차 저장', MAIN_STORY_REWARD: '메인 스토리 보상', NICKNAME_CHANGE: '닉네임 변경', PROPERTY_MOVE: '이사',
  CASINO_CHIP_BUY: '카지노 칩 사기', CASINO_CHIP_SELL: '카지노 칩 팔기', UPKEEP_PAYMENT: '유지비', BUSINESS_REGISTRATION: '사업 등록',
  BUSINESS_SETTLEMENT: '사업 정산', CAFE_PURCHASE: '카페 구매', FISH_COLLECTION_REWARD: '도감 보상', FISHING_BOAT_FEE: '낚싯배 요금',
  SEASON_REWARD: '시즌 보상', BUSINESS_INVESTMENT: '사업 투자', VEHICLE_REPAIR: '차 수리',
  VEHICLE_REGISTRATION: '차 등록세', BUSINESS_PROMOTION: '사업 홍보',
  DEVELOPMENT_INCOME_BONUS: '개발 칭호 수익 보너스',
};

const PLACE_KIND = { world: '섬 바깥', boat: '배', train: '기차', tour: '관광', shop: '가게', space: '집 안', mini: '미니게임', race: '레이스', other: '기타' };
const PLACE_REF = {
  casino: '카지노', home: '집', racing: '레이싱', kart: '카트', battle: '배틀', soccer: '축구', duckboat: '오리배', survival: '서바이벌',
  cafe: '카페', salon: '미용실', boutique: '옷가게', market: '마켓', garage: '차고', realty: '부동산',
};
const ID_LIKE = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

/** 장소 코드 → 한글: world → 섬 바깥, shop:casino → 가게 · 카지노, space:<id> → 집 안 (id 는 숨김) */
export function placeName(place) {
  if (!place) return '-';
  const [kind, ...rest] = String(place).split(':');
  const k = kind.toLowerCase();
  const ref = rest.join(':');
  const head = PLACE_KIND[k] || kind;
  if (!ref || ID_LIKE.test(ref)) return head;
  return `${head} · ${PLACE_REF[ref.toLowerCase()] || ref}`;
}

export const statusLabel = (s) => (s == null ? '-' : STATUS_LABEL[s] || s);
export const roleLabel = (r) => ROLE_LABEL[r] || r;
export const reasonTypeLabel = (r) => REASON_TYPE_LABEL[r] || r;
export const noticeKind = (k) => NOTICE_KIND[k] || k;
/** 메인 스토리 단계 코드 → 단계 이름 (모르면 코드) */
export const storyStep = (code) => (code ? stepTitle(code) || code : '-');

/** 화면마다 숫자가 언제 것인지: live = 실시간, daily = 하루 한 번 집계 */
export const FRESHNESS = {
  dashboard: ['live', '실시간 + 어제까지 집계'],
  players: ['live', '실시간 (10초마다)'],
  heatmap: ['live', '10초마다 기록'],
  story: ['live', '지금까지 반영'],
  economy: ['daily', '어제까지 집계 (하루 한 번)'],
  retention: ['daily', '어제까지 집계 (매일 00:05)'],
  ops: ['live', '실시간'],
  battle: ['live', '실시간'],
  npc: ['live', '실시간 (서버를 다시 켜면 0부터)'],
  switches: ['live', '실시간'],
  generation: ['live', '실시간'],
  reports: ['live', '실시간'],
  'chat-history': ['live', '실시간'],
};

const PAYLOAD_KEY = {
  amount: '금액', reason: '사유', publicReason: '유저에게 보인 사유', title: '제목', body: '내용', coin: '첨부 냥', mail: '메일 알림',
  nickname: '닉네임', before: '바꾸기 전', after: '바꾼 뒤', type: '종류', durationMinutes: '기간(분)', message: '안내 문구',
  chapter: '장', step: '단계', act: '막', mode: '모드', enabled: '켜짐', code: '코드', kind: '종류', startsAt: '시작', endsAt: '끝',
  balanceAfter: '처리 뒤 잔액', changed: '바뀜', count: '수', target: '대상', status: '상태', sql: 'SQL',
};

/** 감사 로그 내용(JSON) → [[이름, 값]] 줄. 값은 짧은 글로 */
export function payloadLines(payload) {
  if (payload == null || typeof payload !== 'object') return payload == null ? [] : [['내용', String(payload)]];
  return Object.entries(payload).map(([k, v]) => {
    let text;
    if (v == null) text = '-';
    else if (typeof v === 'boolean') text = v ? '예' : '아니요';
    else if (typeof v === 'object') text = JSON.stringify(v);
    else text = String(v);
    if (k === 'status') text = statusLabel(v);
    if (k === 'kind') text = noticeKind(v);
    return [PAYLOAD_KEY[k] || k, text.length > 120 ? `${text.slice(0, 117)}…` : text];
  });
}
