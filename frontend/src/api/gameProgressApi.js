import { call } from './v1.js';

// 내 게임별 경험치 · 숙련 레벨 (회원). 백엔드 game/xp/GameProgressController
export const gameProgressApi = {
  all: () => call('GET', '/me/games/progress'),
  one: (gameId) => call('GET', `/me/games/${encodeURIComponent(gameId)}/progress`),
};
