// ============================================================
//  📱 폰 메일함 API (회원만) — backend mail/MailController
//  메일은 서버가 만듦 (친구 신청 · 작품 판매 · 로또 결과 · 대출 압류 · 부동산 수익 · 작품 검수). 여기서는 읽기만
// ============================================================
import { call } from './v1.js';

export const mailApi = {
  // GET /me/mail?before= → { items: [{ id, kind, title, body, data, at, read }], more, unread }
  list: (before) => call('GET', `/me/mail${before ? `?before=${before}` : ''}`),
  unread: () => call('GET', '/me/mail/unread'),
  read: (id) => call('POST', `/me/mail/${encodeURIComponent(id)}/read`),
  readAll: () => call('POST', '/me/mail/read-all'),
};
