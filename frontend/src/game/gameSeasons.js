// 게임 시즌 (메인스토리.MD "게임별 경험치·랭킹·칭호 설계")
//  4주마다 새 시즌. 시즌 랭킹은 서버가 인정한 기록만 센다. 시즌이 끝나면 게임마다 참가 5명 이상일 때
//  1위 금색 챔피언 칭호 · 상위 10% 시즌 한정 칭호 (시즌 번호 S3 처럼). 영구 숙련 경험치 · 칭호는 그대로.
export const SEASON_RULE = '시즌이 끝나면 1위는 금색 챔피언 칭호, 상위 10%는 시즌 칭호를 받아요 (참가 5명 이상).';

const pad = (n) => String(n).padStart(2, '0');

/** "S3 시즌 · 11월 25일 09:00 까지" (한국 시간). season 이 없으면 null. */
export function seasonCaption(season, endsAt) {
  if (season == null) return null;
  const end = endsAt ? new Date(endsAt) : null;
  if (!end || Number.isNaN(end.getTime())) return `S${season} 시즌`;
  const kst = new Date(end.getTime() + 9 * 3600_000);
  return `S${season} 시즌 · ${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일 ${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())} 까지`;
}
