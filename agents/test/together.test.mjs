import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Meetups, acceptLine, recruitLine } from '../together.mjs';

const cards = {
  loud: { talk: 90, speech: '반말, ㅋㅋ 많음' },
  quiet: { talk: 20, speech: '짧은 반말' },
  polite: { talk: 50, speech: '존댓말' },
};

function member(card, said, plans) {
  return {
    card, available: () => true, randomSpot: () => 'coex',
    say: (text) => said.push(text), invite: (plan) => { plans.push(plan); return true; },
  };
}

test('말투별 모집과 수락 문장이 다르다', () => {
  assert.match(recruitLine(cards.loud, '노래방'), /ㅋㅋ/);
  assert.equal(acceptLine(cards.quiet), 'ㄱㄱ');
  assert.match(acceptLine(cards.polite), /요/);
});

test('두세 명이 같은 미니게임 약속을 받고 모집 채팅을 나눈다', async () => {
  const said = [], plans = [];
  const board = new Meetups({ rng: () => 0, now: () => 1000, sleep: async () => {} });
  board.nextAt = 0;
  board.register('A', member(cards.loud, said, plans));
  board.register('B', member(cards.quiet, said, plans));
  board.register('C', member(cards.polite, said, plans));
  assert.equal(await board.tick('A'), true);
  assert.equal(plans.length, 3);
  assert.ok(plans.every((plan) => plan.gameId === plans[0].gameId && plan.spot === plans[0].spot));
  assert.deepEqual(plans[0].names, ['A', 'B', 'C']);
  assert.equal(said.length, 3);
});

test('15단계: 외국어권 에이전트는 모집 · 수락 · 거절도 자기 언어로 (한국어가 유창하면 한국어)', async () => {
  const { declineLine } = await import('../together.mjs');
  const ja = { primaryLanguage: 'ja', koreanLevel: 'basic', talk: 60 };
  assert.ok(!/[가-힣]/.test(recruitLine(ja, '노래방').replace('노래방', '')));
  assert.ok(!/[가-힣]/.test(acceptLine(ja)) && !/[가-힣]/.test(declineLine(ja)));
  assert.match(acceptLine({ ...ja, koreanLevel: 'fluent' }), /[가-힣]/);
});
