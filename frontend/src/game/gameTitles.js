// 마이페이지 "게임 숙련 · 칭호" (메인스토리.MD "게임별 경험치·랭킹·칭호 설계")
//  서버 GET /api/v1/me/titles 응답을 화면 줄로 바꾼다. 칭호 문구 · 순위는 서버가 정한다.
const TIER_ICON = { BRONZE: '🥉', SILVER: '🥈', GOLD: '🥇', PLATINUM: '💠', DIAMOND: '💎' };
const fmt = (n) => Number(n || 0).toLocaleString('ko-KR');

/** 게임 한 줄: { icon, name, line: '실버 Lv 12 · 숙련 3위 · 시즌 2위 · 내 기록 1,240점', steps: '✅ 한강 낚시꾼 · ⬜ 월척 사냥꾼 · ⬜ 낚시왕' } */
export function gameSummaryLine(g) {
  if (!g) return null;
  const games = `${fmt(g.plays)}판${g.wins > 0 ? ` ${fmt(g.wins)}승` : ''}`;
  const record = g.best != null ? `내 기록 ${fmt(g.best)}점 · ${games}` : games;
  const line = [`${g.tierLabel || ''} Lv ${g.level}`.trim(), g.rank ? `숙련 ${fmt(g.rank)}위` : null, g.seasonRank ? `시즌 ${fmt(g.seasonRank)}위` : null, record].filter(Boolean).join(' · ');
  const steps = (g.steps || []).map((s) => `${s.earned ? '✅' : '⬜'} ${s.label}`).join(' · ');
  return { icon: TIER_ICON[g.tier] || '🎮', name: g.title || g.gameId, line, steps };
}

/** 대표 칭호 고르기 목록 이름: 시즌 칭호는 시즌 번호, 숙련 칭호는 게임 이름을 붙임 */
export function titleOptionLabel(t) {
  if (!t) return '';
  if (t.kind === 'SEASON') return `🏆 ${t.label}${t.season != null && !String(t.label).includes(`S${t.season}`) ? ` (S${t.season})` : ''}`;
  return `${t.label}${t.gameTitle ? ` · ${t.gameTitle}` : ''}`;
}
