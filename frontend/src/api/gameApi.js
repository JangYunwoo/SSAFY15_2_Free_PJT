// ============================================================
//  섬 미니게임 판 티켓 · 결과 (회원) — backend minigame/MinigameController (S9)
//  POST /games/{id}/start { inputMode? } → { ticketId, gameId, seed, startedAt }
//  POST /games/{id}/results { ticketId, score } → { accepted, reason, message, score, best, newBest, coins, capped, coinBalance }
//  GET  /games/played → { games: ['kpop', ...] } (끝까지 해 본 게임 · 메인 스토리 미니게임 추천 · 지도 별)
//  GET  /games/{id}/rankings?size=&period=all|season → { gameId, items: [{ rank, nickname, score }], me, period, season, seasonEndsAt }
//       (손님도 · me 는 로그인했을 때만 · season = 이번 게임 시즌 서버 인정 기록만)
//  냥은 서버가 점수로 계산한다 (화면이 정하지 않음). 검증에 걸린 판도 200 · accepted=false
// ============================================================
import { call } from './v1.js';

export const gameApi = {
  start: (gameId, inputMode = null, taste = false) => {
    const body = { ...(inputMode ? { inputMode } : {}), ...(taste ? { taste: true } : {}) };
    return call('POST', `/games/${encodeURIComponent(gameId)}/start`, Object.keys(body).length ? body : null, null, 5000);
  },
  submit: (gameId, ticketId, score, construction = null) => call('POST', `/games/${encodeURIComponent(gameId)}/results`, { ticketId, score, ...(construction?{construction}:{}) }, null, 8000),
  played: () => call('GET', '/games/played', null, null, 5000),
  ranking: (gameId, size = 10, period = 'all') =>
    call('GET', `/games/${encodeURIComponent(gameId)}/rankings?size=${size}${period === 'season' ? '&period=season' : ''}`, null, null, 5000),
};
