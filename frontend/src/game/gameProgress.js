// 게임 입구에 보이는 내 기록 · 경험치 · 다음 칭호 조건 (메인스토리.MD "게임별 경험치·랭킹·칭호 설계")
//  서버 GET /api/v1/me/games/{id}/progress 응답을 짧은 두 줄로 바꾼다. 레벨 곡선 · 등급은 서버(GameMastery)가 정한다.

/** 화면 놀이 id → 경험치가 쌓이는 서버 게임 id (멀티 방도 같은 게임으로 쌓임). 경험치가 없는 놀이는 null */
const XP_GAME = { racing: 'kart', duckboatmulti: 'duckboat', soccermulti: 'soccer' };
const NO_XP = new Set(['battleroyale']);
export function xpGameId(game) {
  if (!game || NO_XP.has(game)) return null;
  return XP_GAME[game] || game;
}

const TIER_ICON = { BRONZE: '🥉', SILVER: '🥈', GOLD: '🥇', PLATINUM: '💠', DIAMOND: '💎' };
const fmt = (n) => Number(n || 0).toLocaleString('ko-KR');

/** { head: '🥉 브론즈 Lv 3 · 내 기록 1,240점', xp: '경험치 120 / 145', next: "Lv10 '과일 줍줍이' 칭호까지 240 XP" } */
export function progressLines(p) {
  if (!p) return null;
  const record = p.best != null ? `내 기록 ${fmt(p.best)}점` : p.wins > 0 ? `우승 ${fmt(p.wins)}번` : p.plays > 0 ? `${fmt(p.plays)}판 완주` : '아직 기록 없음';
  const head = `${TIER_ICON[p.tier] || ''} ${p.tierLabel || ''} Lv ${p.level} · ${record}`.trim();
  const xp = p.nextLevelXp != null ? `경험치 ${fmt(p.xp)} / ${fmt(p.nextLevelXp)}` : `경험치 ${fmt(p.xp)} (최고 레벨)`;
  const m = p.nextMilestone;
  const next = m ? `Lv${m.level} ${m.title ? `'${m.title}' ` : '숙련 '}칭호까지 ${fmt(m.xpRemaining)} XP` : '숙련 칭호를 모두 모았어요';
  return { head, xp, next };
}
