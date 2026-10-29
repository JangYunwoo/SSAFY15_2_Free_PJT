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

/**
 * 열린 채팅창의 이 줄에 [신고] 버튼을 달까 → { id, name, messageAt } | null.
 * 창이 열렸고 · 내가 회원이고 · 남(회원 m…)의 줄일 때만. 손님 · 시스템 줄 · 닫힌 HUD 는 null
 */
export function chatLineReport(line, { open, member, me } = {}) {
  if (!open || !member || !line || line.mine || !canReport(line.id, me)) return null;
  return { id: line.id, name: line.name, messageAt: Number.isSafeInteger(line.at) ? line.at : undefined };
}

// messageAt: 고른 채팅 줄의 서버 시각만 보낸다 (글은 안 보냄 — 서버가 자기 기록과 맞춰 본다)
export function reportBody({ id, reason, note, messageAt }) {
  const body = { targetPublicId: id, reason, note: String(note || '').trim().slice(0, NOTE_MAX) };
  if (Number.isSafeInteger(messageAt) && messageAt > 0) body.messageAt = messageAt;
  return body;
}

export const playerReportApi = {
  send: (target) => call('POST', '/player-reports', reportBody(target)),
};
