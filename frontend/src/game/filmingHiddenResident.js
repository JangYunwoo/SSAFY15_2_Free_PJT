// 이 촬영 브랜치에서만 화면에서 제외할 주민. 서버의 주민 데이터는 그대로 둔다.
export const FILMING_HIDDEN_NPC_CODES = new Set(['seohyun']); // 화면 정의의 이름: 민서현

export function isFilmingHiddenResident(name, enabled) {
  return enabled && name === '민서연';
}
