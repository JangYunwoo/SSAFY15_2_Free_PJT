import test from 'node:test';
import assert from 'node:assert/strict';
import { unclaimedText, verifySeed } from '../src/game/lottery.js';
import { mergeNotices } from '../src/game/gameNotices.js';

test('안 받은 당첨금 축하 알림: 한 회차면 등수, 여러 회차면 회차 수 · 없으면 null', () => {
  assert.equal(unclaimedText({ total: 4000, tickets: [{ roundNo: 12, rank: 1, prize: 4000 }] }), '🎉 로또 12회 1등 당첨! 동글서울 은행에 가서 4,000냥을 받아 가세요');
  assert.equal(unclaimedText({ total: 4030, tickets: [{ roundNo: 12, rank: 3, prize: 30 }, { roundNo: 13, rank: 1, prize: 4000 }] }), '🎉 로또 2개 회차 당첨! 동글서울 은행에 가서 4,030냥을 받아 가세요');
  assert.equal(unclaimedText({ total: 0, tickets: [] }), null);
  assert.equal(unclaimedText(undefined), null);
});

test('화면이 만든 축하 알림(local)은 서버 공지와 섞여도 남고 맨 앞', () => {
  const queue = [{ id: 'lotto-win:a', local: true, title: '🎉' }];
  const merged = mergeNotices(queue, [{ id: 7, title: '공지' }, { id: 3, title: '앞 공지' }]);
  assert.deepEqual(merged.map((n) => n.id), ['lotto-win:a', 3, 7]);
});

test('seed 검증: 표가 팔린 회차는 1등 표 순번, 안 팔린 회차는 번호', async () => {
  const seed = 'c'.repeat(64);
  const a = await verifySeed(seed, 4, 20, 5);
  assert.ok(a.pickedIndex >= 0 && a.pickedIndex < 5);
  assert.equal((await verifySeed(seed, 4, 20, 5)).pickedIndex, a.pickedIndex);
  const b = await verifySeed(seed, 4, 20, 0);
  assert.equal(b.numbers.length, 4);
  assert.equal(a.hash, b.hash);
});
