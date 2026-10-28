// NPC 머리 위 대화 중 표시 (실시간 동기화 S5): hold 동안 "💬 철수와 이야기 중" — 이름 받침에 따라 와 / 과
export function npcTalkLabel(name) {
  const n = String(name || '').trim();
  if (!n) return '💬 이야기 중';
  const code = n.charCodeAt(n.length - 1) - 0xac00;
  const hangul = code >= 0 && code <= 11171;
  return `💬 ${n}${hangul && code % 28 ? '과' : '와'} 이야기 중`;
}
