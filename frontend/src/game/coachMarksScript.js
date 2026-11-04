// ============================================================
//  첫 화면 HUD 짚어 주기 (CoachMarks.jsx)
//  - 첫 튜토리얼이 끝나고 월드 화면에 들어오면 미션 카드 → 미니맵 → 휴대폰을 하나씩 밝게 짚는다
//  - 브라우저에서 계정마다 한 번만
// ============================================================

export const COACH_STEPS = [
  { id: 'mission', target: '[data-coach="mission"]', title: '지금 할 일', line: '지금 해야 할 일은 항상 여기 떠. 막히면 [자세히]를 눌러 봐.' },
  { id: 'minimap', target: '[data-coach="minimap"] canvas', round: true, title: '지도', line: '파란 화살표가 나야. 지도를 누르거나 M 키로 큰 지도를 열 수 있어.', touch: '파란 화살표가 나야. 지도를 누르면 큰 지도가 열려.' },
  { id: 'phone', target: '#phoneBtn', title: '휴대폰', line: '택시 · 사진 · 친구 · 메일은 다 휴대폰에 있어. P 키로도 열려.', touch: '택시 · 사진 · 친구 · 메일은 다 휴대폰에 있어. 눌러서 열어 봐.' },
];

// 김싸피가 다가와 말을 거는 중(1장 첫 두 단계)에는 기다렸다가, 미션 카드가 "걷기"를 시킬 때 짚는다
const STORY_WAIT_STEPS = new Set(['ARRIVE_GWANGHWAMUN', 'REUNION_TALK']);

export function coachReady(ui, story) {
  if (!ui || ui.mode !== 'world') return false;
  if (ui.firstTutorial || ui.touring || ui.dialog || ui.reunion || ui.tutorialDialogOpen) return false;
  if (ui.mapBig || ui.phone || ui.photo || ui.exitConfirm || ui.chatOpen) return false;
  if (story?.enabled && story.enrolled && story.status === 'ACTIVE' && STORY_WAIT_STEPS.has(story.currentStep)) return false;
  return true;
}

export const coachSeenKey = (accountId) => `coachmarks:v1:${accountId || 'guest'}`;
const seenThisSession = new Set();

export function coachSeen(accountId, storage) {
  const key = coachSeenKey(accountId);
  if (seenThisSession.has(key)) return true;
  try { return (storage ?? globalThis.localStorage)?.getItem(key) === '1'; } catch { return false; }
}

export function markCoachSeen(accountId, storage) {
  const key = coachSeenKey(accountId);
  seenThisSession.add(key);
  try { (storage ?? globalThis.localStorage)?.setItem(key, '1'); } catch { /* 저장할 수 없어도 현재 세션에서 한 번만 */ }
}

// 말풍선 자리: 대상 아래가 넉넉하면 아래, 아니면 위 · 화면 밖으로 나가지 않게
export function bubblePlace(rect, view, bubble = { w: 300, h: 120 }, gap = 14) {
  const below = view.h - rect.bottom >= bubble.h + gap;
  const top = below ? rect.bottom + gap : Math.max(8, rect.top - gap - bubble.h);
  const center = rect.left + rect.width / 2 - bubble.w / 2;
  const left = Math.min(Math.max(8, center), Math.max(8, view.w - bubble.w - 8));
  return { top, left, below };
}
