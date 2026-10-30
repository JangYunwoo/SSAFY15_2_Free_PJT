// NPC 대화와 첫 튜토리얼 컷신이 같은 글자 표시 속도를 쓴다.
export const DIALOG_CHARS_PER_SECOND = 40;

export function advanceDialogChars(shown, dt, limit, rate = DIALOG_CHARS_PER_SECOND) {
  return Math.min(limit, shown + dt * rate);
}

export function shouldPlayDialogTick(before, after) {
  return Math.floor(after) !== Math.floor(before) && Math.floor(before) % 3 === 0;
}
