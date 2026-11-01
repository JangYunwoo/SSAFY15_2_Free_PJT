// 레이싱에 들어가면 섬에서 숨김 (docs/1101todo리스트.md #13): 장소 mini:racing 은 섬에 안 그려지고 동승 · 보이스에서도 빠진다
import test from 'node:test';
import assert from 'node:assert/strict';
import { modePlace, RACING_PLACE, seenOnIsland } from '../src/game/islandPresence.js';
import { friendCarNear } from '../src/game/rideAlong.js';
import { remotePlan } from '../src/game/voiceRules.js';

test('레이싱 모드 장소 = mini:racing · 미니게임 · 건설 · 섬 모드는 그대로', () => {
  assert.equal(modePlace('racing'), RACING_PLACE);
  assert.equal(modePlace('mini', 'duckboat'), 'mini:duckboat');
  assert.equal(modePlace('mini'), 'mini:game');
  assert.equal(modePlace('constructionSolo'), 'mini:construction');
  assert.equal(modePlace('world'), null);
  assert.equal(modePlace('interior'), null);
});

test('섬에 그려지는 장소: world · tour · boat 만 — 레이싱 · 미니게임은 숨김', () => {
  for (const p of ['world', 'tour', 'boat']) assert.equal(seenOnIsland(p), true, p);
  for (const p of [RACING_PLACE, 'mini:duckboat', 'shop:cafe', undefined]) assert.equal(seenOnIsland(p), false, String(p));
});

test('레이싱 중인 친구 차는 동승 대상이 아님 · 돌아오면(world) 다시 대상', () => {
  const friends = new Set(['친구']);
  const me = { x: 0, z: 0 };
  const racer = { id: 'm1', name: '친구', member: '친구', place: RACING_PLACE, riding: false, car: { x: 1, z: 1, d: true } };
  assert.equal(friendCarNear([racer], me, friends), null);
  assert.equal(friendCarNear([{ ...racer, place: 'world' }], me, friends)?.id, 'm1');
});

test('레이싱 중인 사람과는 근처 보이스를 잇지 않음', () => {
  const local = { x: 0, z: 0, place: 'world' };
  assert.equal(remotePlan(local, { x: 1, z: 1, place: RACING_PLACE }, false, false).subscribe, false);
  assert.equal(remotePlan(local, { x: 1, z: 1, place: 'world' }, false, false).subscribe, true);
});
