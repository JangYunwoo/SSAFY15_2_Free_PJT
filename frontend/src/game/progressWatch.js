// 판 전 · 판 뒤 성장 비교 (3번 작업 6단계 "경기 종료 화면"): 게임 입구에서 지금 값을 기억해 두고,
//  섬으로 돌아오면 다시 받아 얻은 경험치 · 근거 · 레벨 상승 · 새 칭호 · 개인 기록 · 시즌 순위 변화를 한 번 알린다.
//  모든 판정은 서버 값 그대로 (화면은 비교만). 실패하면 조용히 넘어간다.
import { resultSummary } from './gameProgress.js';

export function createProgressWatch({ progress, season, notify, now = () => Date.now(), maxAgeMs = 60 * 60 * 1000 }) {
  let armed = null;
  return {
    /** 입구에서 본 값 기억 (gameId = 서버 게임 id) */
    arm(gameId, before, seasonRank = null) {
      if (!gameId) return;
      armed = { gameId, before: before || null, seasonRank, at: now() };
    },
    get armed() { return armed; },
    /** 섬으로 돌아왔을 때 한 번 비교. 알린 요약을 돌려준다 (없으면 null) */
    async settle() {
      const a = armed;
      armed = null;
      if (!a || now() - a.at > maxAgeMs) return null;
      try {
        const [after, s] = await Promise.all([progress(a.gameId), season ? season().catch(() => null) : Promise.resolve(null)]);
        const summary = resultSummary(a.before, after, a.seasonRank, s?.mine?.[a.gameId] || null);
        if (summary) notify(summary);
        return summary;
      } catch {
        return null;
      }
    },
  };
}
