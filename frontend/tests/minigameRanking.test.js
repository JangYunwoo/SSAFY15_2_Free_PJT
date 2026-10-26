import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location = { search: '' };
const { Save } = await import('../src/game/save.js');
const { gameApi } = await import('../src/api/gameApi.js');

// 랭킹은 회원 · 손님 모두 서버(GET /games/{id}/rankings)에서 받음 — 예전엔 늘 null 이라 "회원용 랭킹은 아직 준비 중" 만 보였음
test('ranking comes from the server for everyone, with my rank when logged in', async () => {
  const asked = [];
  gameApi.ranking = async (id) => { asked.push(id); return { gameId: id, items: [{ rank: 1, nickname: '하나', score: 90 }], me: { rank: 1, nickname: '하나', score: 90 } }; };
  const r = await new Save().ranking('fruit');
  assert.deepEqual(asked, ['fruit']);
  assert.deepEqual(r.list, [{ rank: 1, nickname: '하나', score: 90 }]);
  assert.equal(r.me.rank, 1);
});

test('a server failure gives null so the screen can say it could not connect', async () => {
  gameApi.ranking = async () => { throw new Error('down'); };
  assert.equal(await new Save().ranking('fruit'), null);
});
