/** 순위표 · 결과에 보일 내 이름: 섬 닉네임 (비었으면 '나'). 'YOU' 대신 */
export const playerLabel = (name?: string | null): string => (typeof name === 'string' && name.trim() ? name.trim() : '나');
