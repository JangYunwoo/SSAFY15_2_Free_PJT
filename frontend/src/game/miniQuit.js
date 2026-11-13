// 미니게임 '✕ 나가기' 버튼 · Esc 를 어떻게 처리할지
//  'abandon' : 하는 중 (설명 · 카운트다운 · 플레이 · 연습 끝) → 이번 판 보상 없이 그만두고 섬으로
//  'leave'   : 판은 이미 끝남 (결과 창이 떠 있거나, 점수 제출 · 랭킹을 기다리느라 아직 안 뜸) → 그냥 섬으로
//              보상은 이미 제출했거나 제출 중이라 그대로 반영된다
//  null      : 미니게임이 아니거나 이미 나가는 중
export function miniQuitAction({ mode, state, leaving = false }) {
  if (mode !== 'mini' || leaving) return null;
  return state === 'done' ? 'leave' : 'abandon';
}
