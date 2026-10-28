import { call } from './v1.js';

// 내 게임 칭호 · 대표 칭호 · 게임별 숙련 요약 (회원). 백엔드 game/title/PlayerTitleController
export const titlesApi = {
  mine: () => call('GET', '/me/titles'),
  /** code = null 이면 대표 칭호를 내림 (예전처럼 레이싱 칭호가 보임) */
  choose: (code) => call('PUT', '/me/titles/representative', { code: code || null }),
};
