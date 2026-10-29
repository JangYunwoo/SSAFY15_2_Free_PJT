// 누적 플레이 시간 (서버 players.play_seconds · GET /me player.playSeconds) → 시작 화면 '이어하기' 카드 글자
//  0 이하 · 없음: null (화면에서 아이콘까지 숨김) · 1분 미만 · 34분 · 12시간 34분 · 100시간부터는 123시간 (분 생략)
export function formatPlayTime(seconds) {
  const s = Math.floor(Number(seconds) || 0);
  if (s <= 0) return null;
  if (s < 60) return '1분 미만';
  const minutes = Math.floor(s / 60), hours = Math.floor(minutes / 60);
  if (hours < 1) return `${minutes}분`;
  if (hours < 100) return `${hours}시간 ${minutes % 60}분`;
  return `${hours}시간`;
}
