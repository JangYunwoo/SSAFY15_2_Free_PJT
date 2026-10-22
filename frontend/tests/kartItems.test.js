import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { applyItemEvent, ITEM_LABEL, ITEM_KEY } from '../src/game/minigames/kartItems.js';
import { createRace } from '../src/game/minigames/kartRace.js';
import { PHASE, speedOf } from '../src/game/minigames/kartPhysics.js';
import { getTrack } from '../src/game/minigames/kartTracks.js';
import { KartMultiSession } from '../src/game/minigames/kartMultiSession.js';
import { ROOM_KINDS } from '../src/game/minigames/kartMulti.js';

const kart = () => { const r = createRace({ seed: 1, track: getTrack('rookie'), kartCount: 1 }); const k = r.karts[0]; k.velocity.x = 0; k.velocity.z = 10; return k; };

test('item effects come only from server events: boost speeds me up, a hit slows and spins me, others see a message', () => {
  const k = kart();
  assert.match(applyItemEvent(k, { type: 'got', who: 'me', item: 'MISSILE' }, 'me'), /미사일 획득/);
  assert.equal(applyItemEvent(k, { type: 'got', who: 'b', item: 'BOOST' }, 'me'), null);
  applyItemEvent(k, { type: 'boost', who: 'me', seconds: 1.2 }, 'me');
  assert.equal(k.boost.remaining, 1.2);
  const k2 = kart();
  assert.match(applyItemEvent(k2, { type: 'hit', who: 'b', target: 'me', seconds: 1.2 }, 'me', { b: '친구' }), /친구의 미사일/);
  assert.ok(speedOf(k2) < 3.1); assert.equal(k2.drift.phase, PHASE.SPIN); assert.equal(k2.boost.remaining, 0);
  const k3 = kart();
  assert.match(applyItemEvent(k3, { type: 'hit', who: 'me', target: 'b', seconds: 1.2 }, 'me', { b: '친구' }), /친구을\(를\) 맞혔어요/);
  assert.equal(speedOf(k3), 10, '내가 쏜 미사일은 내 카트에 영향 없음');
  assert.match(applyItemEvent(k3, { type: 'blocked', who: 'b', target: 'me' }, 'me'), /방패로 막았어요/);
  assert.equal(Object.keys(ITEM_LABEL).length, 3); assert.equal(ITEM_KEY, 'KeyQ');
  // 클라이언트는 아이템 확률을 정하지 않음 (난수 없음)
  assert.ok(!/Math\.random/.test(readFileSync(new URL('../src/game/minigames/kartItems.js', import.meta.url), 'utf8')));
});

test('the multi session applies each server item event once, only uses an item in an item room while holding one', async () => {
  const applied = [], used = [];
  const game = { race: { track: { id: 'rookie' } }, multiItem: (e) => applied.push(e.id), multiPlace() {} };
  let cbs = null;
  const s = new KartMultiSession(game, { member: () => true, clientFactory: (c) => { cbs = c; return { mine: async () => null, list: async () => [], useItem: () => used.push(1), position() {}, close() {} }; } });
  await s.reset();
  const room = (events, item = null, kind = 'ITEM') => ({ id: 'r1', kind, track: 'rookie', phase: 'racing', me: 'a', serverTime: Date.now(),
    players: [{ id: 'a', nickname: '나', spectator: false, item, slot: 0, x: 0, z: 0, h: 0, v: 0, rank: 1 }], events });
  cbs.onRoom(room([{ id: 1, type: 'got', who: 'a' }])); // 들어오기 전 이벤트는 건너뜀
  cbs.onRoom(room([{ id: 1, type: 'got', who: 'a' }, { id: 2, type: 'boost', who: 'a' }]));
  cbs.onRoom(room([{ id: 2, type: 'boost', who: 'a' }, { id: 3, type: 'hit', who: 'b', target: 'a' }], 'MISSILE'));
  assert.deepEqual(applied, [2, 3]);
  assert.match(s.hud().rankText, /미사일 \(Q\)/);
  s.useItem(); assert.equal(used.length, 1);
  cbs.onRoom(room([], null)); s.useItem(); assert.equal(used.length, 1, '아이템 없으면 안 보냄');
  cbs.onRoom(room([], 'BOOST', 'RANKED')); s.useItem(); assert.equal(used.length, 1, '기록전 방에서는 안 보냄');
  assert.match(ROOM_KINDS.ITEM, /랭킹 제외/);
});
