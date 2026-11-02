import { call } from './v1.js';

// 이번 게임 시즌 (회원). 백엔드 game/season/GameSeasonController
export const gameSeasonApi = {
  current: () => call('GET', '/games/seasons/current'),
  rankings: (gameId, limit = 20) => call('GET', `/games/seasons/current/${encodeURIComponent(gameId)}/rankings?limit=${limit}`),
};
