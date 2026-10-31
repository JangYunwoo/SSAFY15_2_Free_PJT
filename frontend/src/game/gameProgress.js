// 게임 입구에 보이는 내 기록 · 경험치 · 다음 칭호 조건 · 시즌 순위 (메인스토리.MD "게임별 경험치·랭킹·칭호 설계", 3번 작업 6단계)
//  서버 GET /api/v1/me/games/{id}/progress · GET /api/v1/games/seasons/current 응답을 짧은 줄로 바꾼다.
//  레벨 곡선 · 등급 · 경험치 근거는 서버(GameMastery · GameXpService)가 정한다. 화면은 받은 값만 보여 준다.

/** 화면 놀이 id → 경험치가 쌓이는 서버 게임 id (멀티 방도 같은 게임으로 쌓임). 경험치가 없는 놀이는 null */
const XP_GAME = { racing: 'kart', duckboatmulti: 'duckboat', soccermulti: 'soccer', COOP_BUILD: 'coopbuild' };
export function xpGameId(game) {
  if (!game) return null;
  return XP_GAME[game] || game;
}

const TIER_ICON = { BRONZE: '🥉', SILVER: '🥈', GOLD: '🥇', PLATINUM: '💠', DIAMOND: '💎' };
const fmt = (n) => Number(n || 0).toLocaleString('ko-KR');

/** { head: '🥉 브론즈 Lv 3 · 내 기록 1,240점', xp: '경험치 120 / 145 (다음 레벨까지 25)', next: "Lv10 '과일 줍줍이' 칭호까지 240 XP" } */
export function progressLines(p) {
  if (!p) return null;
  const record = p.best != null ? `내 기록 ${fmt(p.best)}점` : p.wins > 0 ? `우승 ${fmt(p.wins)}번` : p.plays > 0 ? `${fmt(p.plays)}판 완주` : '아직 기록 없음';
  const head = `${TIER_ICON[p.tier] || ''} ${p.tierLabel || ''} Lv ${p.level} · ${record}`.trim();
  const xp = p.nextLevelXp != null
    ? `경험치 ${fmt(p.xp)} / ${fmt(p.nextLevelXp)} (다음 레벨까지 ${fmt(Math.max(0, p.nextLevelXp - p.xp))})`
    : `경험치 ${fmt(p.xp)} (최고 레벨)`;
  const m = p.nextMilestone;
  const next = m ? `Lv${m.level} ${m.title ? `'${m.title}' ` : '숙련 '}칭호까지 ${fmt(m.xpRemaining)} XP` : '숙련 칭호를 모두 모았어요';
  return { head, xp, next };
}

/** 남은 시간: '5일 3시간' · '3시간 20분' · '12분' · '곧 끝나요' */
export function remaining(endsAt, now = Date.now()) {
  const ms = new Date(endsAt).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 60_000) return '곧 끝나요';
  const min = Math.floor(ms / 60_000), h = Math.floor(min / 60), d = Math.floor(h / 24);
  if (d > 0) return `${d}일 ${h % 24}시간`;
  if (h > 0) return `${h}시간 ${min % 60}분`;
  return `${min}분`;
}

/** 입구 시즌 줄: '🏆 S3 시즌 12위 / 340명 · 종료까지 5일 3시간' · 기록 전이면 '🏆 S3 시즌 아직 기록 없음 · …' */
export function seasonLine(season, gameId, now = Date.now()) {
  if (!season?.season || !gameId) return null;
  const mine = season.mine?.[gameId];
  const left = `종료까지 ${remaining(season.endsAt, now)}`;
  const rank = mine ? `${fmt(mine.rank)}위 / ${fmt(mine.total)}명` : '아직 기록 없음';
  return `🏆 S${season.season} 시즌 ${rank} · ${left}`;
}

/** 축구 입구 둘째 시즌 줄 (3:3 방 경기 시즌 id soccer_match, 기록이 있을 때만): '⚽ 3:3 경기 시즌 4위 / 52명' */
export function soccerMatchSeasonLine(season) {
  const mine = season?.mine?.soccer_match;
  return mine ? `⚽ 3:3 경기 시즌 ${fmt(mine.rank)}위 / ${fmt(mine.total)}명` : null;
}

/** 서버 경험치 근거 코드 → 쉬운 말 */
export const REASON_TEXT = {
  too_short: '너무 짧은 판이라 경험치가 없어요',
  repeat_loss: '짧은 시간에 연속 패배라 경험치가 없어요',
  inactive: '참여가 부족해서 경험치가 없어요',
  left: '중간에 나가서 경험치가 없어요',
  time_cap: '플레이 시간만큼만 받았어요',
  daily_soft_cap: '오늘 많이 해서 절반만 받았어요',
  disabled: '지금은 경험치를 쉬고 있어요',
};
const OUTCOME_TEXT = { WIN: '승리', COMPLETE: '완료', LOSS: '참여' };

/**
 * 판이 끝나고 돌아왔을 때 보여 줄 요약. before · after = progress 응답, seasonBefore · seasonAfter = 시즌 내 순위 한 줄(없으면 null).
 * 새 지급이 없으면 null. { lines: [...], levelUp, newTitle }
 */
export function resultSummary(before, after, seasonBefore = null, seasonAfter = null) {
  if (!after) return null;
  const lastBefore = before?.lastGrant?.id || null;
  const g = after.lastGrant;
  if (!g || g.id === lastBefore) return null;
  const lines = [];
  const why = g.reason && REASON_TEXT[g.reason];
  lines.push(g.xp > 0 ? `+${fmt(g.xp)} XP (${OUTCOME_TEXT[g.outcome] || '완료'})${why ? ` · ${why}` : ''}` : (why || '이번 판은 경험치가 없어요'));
  const levelUp = !!before && after.level > before.level;
  if (levelUp) lines.push(`🎉 Lv ${before.level} → Lv ${after.level}${after.tier !== before.tier ? ` · ${after.tierLabel} 등급!` : ''}`);
  let newTitle = null;
  const m = before?.nextMilestone;
  if (m && after.level >= m.level) {
    newTitle = m.title || `Lv${m.level} 숙련 칭호`;
    lines.push(`🎖️ 새 칭호 '${newTitle}'`);
  }
  if (after.best != null && before && (before.best == null || after.best > before.best)) lines.push(`⭐ 개인 최고 기록 ${fmt(after.best)}점`);
  if (seasonAfter && (!seasonBefore || seasonAfter.rank !== seasonBefore.rank)) {
    lines.push(seasonBefore ? `🏆 시즌 순위 ${fmt(seasonBefore.rank)}위 → ${fmt(seasonAfter.rank)}위` : `🏆 시즌 순위 ${fmt(seasonAfter.rank)}위 진입`);
  }
  return { lines, levelUp, newTitle };
}
