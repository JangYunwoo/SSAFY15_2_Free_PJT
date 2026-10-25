// ============================================================
//  🐞 버그 · 의견 보내기 API (회원만) — backend admin/feedback/FeedbackController
//  스크린샷: presign → 스토리지에 바로 PUT → 10분 안에 티켓에 붙임 (안 붙으면 서버가 지움)
//  보내는 건수 제한 없음. 스크린샷만 시간당 60장 (넘으면 429 FEEDBACK_RATE_LIMITED)
// ============================================================
import { call } from './v1.js';
import { recentErrors } from '../lib/consoleRing.js';

// 보내기 화면의 종류 (이의 신청은 뺌, 1025 TODO 12번)
export const CATEGORIES = [
  ['BUG', '🐞 버그'], ['IDEA', '💡 아이디어'], ['QUESTION', '❓ 질문'],
];
// [내 문의] 이름표: 예전에 보낸 이의 신청도 보이게
export const CATEGORY_LABEL = { ...Object.fromEntries(CATEGORIES), APPEAL: '⚖️ 이의 신청' };
export const STATUS_LABEL = {
  NEW: '접수됨', TRIAGED: '확인함', IN_PROGRESS: '고치는 중', RESOLVED: '해결됨', WONTFIX: '그대로 두기로 함', DUPLICATE: '같은 문의가 있어요',
};
export const SHOT_MAX = 2 * 1024 * 1024;

export const buildVersion = () => import.meta.env?.VITE_BUILD_VERSION || 'dev';

/** 사용자에게 먼저 보여 주고 같이 보낼 자동 첨부 */
export function collectContext(engine, { nav = globalThis.navigator, scr = globalThis.screen } = {}) {
  const game = engine?.feedbackContext?.() || {};
  return {
    build: buildVersion(),
    browser: String(nav?.userAgent || '').slice(0, 200),
    screen: scr ? `${scr.width}x${scr.height}` : undefined,
    ...game,
    errors: recentErrors(),
  };
}

/** 캔버스 PNG dataURL → 2MB 이하 JPEG Blob (긴 변 1280px) */
export async function shotBlob(dataUrl, maxSide = 1280) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const k = Math.min(1, maxSide / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  for (const q of [0.85, 0.7, 0.5]) {
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
    if (blob && blob.size <= SHOT_MAX) return blob;
  }
  throw new Error('스크린샷이 너무 커요');
}

async function uploadShot(blob) {
  const ticket = await call('POST', '/feedback/screenshots', { contentType: blob.type, sizeBytes: blob.size });
  const put = await fetch(ticket.uploadUrl, { method: ticket.method, headers: ticket.requiredHeaders, body: blob });
  if (!put.ok) throw new Error(`스크린샷을 올리지 못했어요 (${put.status})`);
  return ticket.screenshotId;
}

export const feedbackApi = {
  /** { category, title, body, context, shot?: Blob } */
  async send({ shot, ...body }) {
    const screenshotId = shot ? await uploadShot(shot) : null;
    return call('POST', '/feedback', { ...body, screenshotId }, null, 15000);
  },
  // GET /me/feedback → { items: [{ id, category, title, body, status, createdAt, replies: [{ body, at }] }] }
  mine: () => call('GET', '/me/feedback'),
};
