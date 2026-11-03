// ============================================================
//  📱 폰 메일함 API (회원만) — backend mail/MailController
//  메일은 서버가 만듦 (친구 신청 · 작품 판매 · 로또 결과 · 대출 압류 · 부동산 수익 · 작품 검수 · 스토리 보상). 여기서는 읽기 · 첨부 냥 받기만
// ============================================================
import { call } from './v1.js';

export const mailApi = {
  // GET /me/mail?before= → { items: [{ id, kind, title, body, data, at, read, attachment? }], more, unread }
  //  attachment = { coins, claimed } — 냥이 첨부된 메일만 (받기 전까지 지갑에 안 들어감)
  list: (before) => call('GET', `/me/mail${before ? `?before=${before}` : ''}`),
  unread: () => call('GET', '/me/mail/unread'),
  read: (id) => call('POST', `/me/mail/${encodeURIComponent(id)}/read`),
  readAll: () => call('POST', '/me/mail/read-all'),
  // 첨부 냥 받기 → { id, coins, coinBalance, unread } (이미 받음 409 MAIL_ALREADY_CLAIMED)
  claim: (id) => call('POST', `/me/mail/${encodeURIComponent(id)}/claim`),
  // 🏛️ 서울시청 민원실에서 받을 지원금 (안 받은 것만 · 온 순서) → { items: [{ id, code, title, coins, at }] }
  cityHall: () => call('GET', '/me/mail/city-hall'),
  // 🏛️ 민원실에서 지원금 받기 → { id, code, coins, coinBalance, unread } (mailId 없으면 가장 먼저 온 것 · 받을 것 없음 404 CITY_HALL_NOTHING)
  //  attachment.claimAt === 'cityhall' 인 메일은 claim 대신 이것으로만 받는다 (메일함 [받기] 는 409 CLAIM_AT_CITY_HALL)
  claimAtCityHall: (mailId) => call('POST', `/me/mail/city-hall/claim${mailId != null ? `?mailId=${encodeURIComponent(mailId)}` : ''}`),
};
