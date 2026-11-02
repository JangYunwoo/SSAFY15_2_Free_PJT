// ============================================================
//  📢 게임 공지 API — backend notice/GameNoticeController
//  공지는 서버가 만듦 (로또 추첨 · 상점 새 물건). 섬에 있으면 { t:notice } 로 바로 오고, 없던 동안 온 건 pending 으로
// ============================================================
import { call } from './v1.js';

export const noticeApi = {
  // GET /notices?before= (손님도) → { items: [{ id, kind, title, body, data, at, read? }], more, unread? } (read · unread 는 회원만)
  list: (before) => call('GET', `/notices${before ? `?before=${before}` : ''}`),
  // 회원만: 아직 [확인] 안 한 공지 (오래된 것부터, 최대 20) → { items }
  pending: () => call('GET', '/me/notices/pending'),
  // 회원만: upTo 까지 [확인] 함 → { seenId }
  seen: (upTo) => call('POST', '/me/notices/seen', { upTo }),
  // 회원만: 폰 공지 앱 읽음 · 안 읽음 (메일처럼, 플레이 화면 [확인] 과는 따로) → { unread }
  unread: () => call('GET', '/me/notices/unread'),
  read: (id) => call('POST', `/me/notices/${encodeURIComponent(id)}/read`),
  readAll: () => call('POST', '/me/notices/read-all'),
};
