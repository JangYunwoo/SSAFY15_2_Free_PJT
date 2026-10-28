import { call } from './v1.js';

export const survivalApi = {
  rankings: ({ mode = 'solo', participants = 2, period = 'weekly' } = {}) => call('GET', `/survival/rankings?mode=${mode}&participants=${participants}&period=${period}`),
};

export function survivalRewardRows(receipt) {
  return [
    ['보상 인정 활동 시간', `${receipt.activeSeconds}초`],
    ['활동 보상', `${receipt.timeCoins}벨`],
    ['보스 기여 보상', `${receipt.bossCoins}벨`],
    ['오늘 첫 완료 보너스', `${receipt.dailyBonus}벨`],
    ['이번 판 지급', `${receipt.grantedCoins} / ${receipt.requestedCoins}벨`],
    ['오늘 게임 보상', `${receipt.dailyEarned} / ${receipt.dailyCap}벨`],
    ['랭킹 기록', receipt.ranked ? '저장 완료' : '미등록 · 전원 30초 이상 활동 및 전투 기여 필요'],
  ];
}
