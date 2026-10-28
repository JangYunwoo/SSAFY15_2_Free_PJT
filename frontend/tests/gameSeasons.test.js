import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location = { search: '' };
const { seasonCaption, SEASON_RULE } = await import('../src/game/gameSeasons.js');
const { Save } = await import('../src/game/save.js');
const { gameApi } = await import('../src/api/gameApi.js');

test('season caption names the season number and when it ends in Korean time', () => {
  assert.equal(seasonCaption(3, '2026-11-23T15:00:00Z'), 'S3 시즌 · 11월 24일 00:00 까지');
  assert.equal(seasonCaption(2, null), 'S2 시즌');
  assert.equal(seasonCaption(null, '2026-11-23T15:00:00Z'), null);
  assert.match(SEASON_RULE, /상위 10%/);
});

test('season ranking asks the server for period=season and keeps the season number', async () => {
  const asked = [];
  gameApi.ranking = async (id, size, period) => {
    asked.push([id, period]);
    return { gameId: id, items: [{ rank: 1, nickname: '하나', score: 50 }], me: null, period: 'season', season: 4, seasonEndsAt: '2026-11-23T15:00:00Z' };
  };
  const r = await new Save().ranking('fish', 'season');
  assert.deepEqual(asked, [['fish', 'season']]);
  assert.equal(r.season, 4);
  assert.equal(r.seasonEndsAt, '2026-11-23T15:00:00Z');
  assert.equal(r.list.length, 1);
});
