// ============================================================
//  섬 미니게임 판 티켓 · 결과 (회원) — backend minigame/MinigameController (S9)
//  POST /games/{id}/start { inputMode? } → { ticketId, gameId, seed, startedAt }
//  POST /games/{id}/results { ticketId, score } → { accepted, reason, message, score, best, newBest, coins, capped, coinBalance }
//  GET  /games/{id}/rankings?size= → { gameId, items: [{ rank, nickname, score }], me } (손님도 · me 는 로그인했을 때만)
//  벨은 서버가 점수로 계산한다 (화면이 정하지 않음). 검증에 걸린 판도 200 · accepted=false
// ============================================================
import { call } from './v1.js';

export const gameApi = {
  start: (gameId, inputMode = null) => call('POST', `/games/${encodeURIComponent(gameId)}/start`, inputMode ? { inputMode } : null, null, 5000),
  submit: (gameId, ticketId, score) => call('POST', `/games/${encodeURIComponent(gameId)}/results`, { ticketId, score }, null, 8000),
  ranking: (gameId, size = 10) => call('GET', `/games/${encodeURIComponent(gameId)}/rankings?size=${size}`, null, null, 5000),
};
