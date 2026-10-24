// ============================================================
//  섬 미니게임 판 티켓 · 결과 (회원) — backend minigame/MinigameController (S9)
//  POST /games/{id}/start → { ticketId, gameId, seed, startedAt }
//  POST /games/{id}/results { ticketId, score } → { accepted, reason, message, score, best, newBest, coins, capped, coinBalance }
//  벨은 서버가 점수로 계산한다 (화면이 정하지 않음). 검증에 걸린 판도 200 · accepted=false
// ============================================================
import { call } from './v1.js';

export const gameApi = {
  start: (gameId) => call('POST', `/games/${encodeURIComponent(gameId)}/start`, null, null, 5000),
  submit: (gameId, ticketId, score) => call('POST', `/games/${encodeURIComponent(gameId)}/results`, { ticketId, score }, null, 8000),
};
