// ============================================================
//  🚨 주민 신고 API (회원만) — backend admin/report/PlayerReportController
//  증거(최근 채팅)는 서버가 붙인다. 시간당 10번 (넘으면 429) · 10분 안 같은 사람은 앞 신고에 합쳐짐
// ============================================================
import { call } from './v1.js';

export const REASONS = [
  ['ABUSE', '🤬 욕설'], ['SPAM', '🔁 도배'], ['SCAM', '💸 사기'], ['INAPPROPRIATE', '🖼️ 부적절한 그림/이름'], ['OTHER', '❔ 기타'],
];
export const NOTE_MAX = 300;

/** 신고할 수 있는 상대: 섬 공개 번호가 m… (회원) 이고 내가 아님 */
export const canReport = (id, me) => typeof id === 'string' && id.startsWith('m') && id !== me;

export function reportBody({ id, reason, note }) {
  return { targetPublicId: id, reason, note: String(note || '').trim().slice(0, NOTE_MAX) };
}

export const playerReportApi = {
  send: (target) => call('POST', '/player-reports', reportBody(target)),
};
