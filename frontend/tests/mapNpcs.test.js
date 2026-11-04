import assert from 'node:assert/strict';
import { test } from 'node:test';
import { npcMapDots, npcMapPlaces, npcPlaceId, questNpcMapPlace } from '../src/game/mapNpcs.js';
import { mapPlaces, searchMapPlaces } from '../src/game/mapSearch.js';

const residents = new Map([
  ['rangi', { def: { name: '김싸피' }, npc: { x: 3, z: -4 } }],
  ['mongsil', { def: { name: '몽실 사장' }, npc: { x: -2, z: 1 } }],
  ['fish', { def: { name: '첨벙' }, npc: { x: 9, z: 9, walker: { riding: true } } }], // 내 차에 같이 탐
  ['ghost', { def: { name: '유령' }, npc: { x: NaN, z: 0 } }],
  ['empty', {}],
]);
const nicks = { rangi: '콩이' };
const dots = npcMapDots(residents, (code) => nicks[code]);

test('residents become map dots with live position, name and nickname', () => {
  assert.deepEqual(dots.map((d) => d.code), ['rangi', 'mongsil']);
  assert.deepEqual(dots[0], { code: 'rangi', x: 3, z: -4, name: '김싸피', nick: '콩이', label: '콩이 (김싸피)' });
  assert.equal(dots[1].label, '몽실 사장');
  assert.equal(dots[1].nick, null);
});

test('dots follow walking residents', () => {
  const walking = new Map([['rangi', { def: { name: '김싸피' }, npc: { x: 0, z: 0 } }]]);
  walking.get('rangi').npc.x = 12;
  assert.equal(npcMapDots(walking)[0].x, 12);
});

test('map search finds residents by name and nickname', () => {
  const places = [...mapPlaces({ landmarkPins: [{ name: '광화문', x: 0, z: 0 }] }), ...npcMapPlaces(dots)];
  for (const q of ['김싸피', '콩이', '김 싸피', '주민 몽실']) {
    const found = searchMapPlaces(places, q);
    assert.equal(found.length, 1, q);
    assert.equal(found[0].cat, '주민');
  }
  const kim = searchMapPlaces(places, '콩이')[0];
  assert.equal(kim.id, npcPlaceId('rangi'));
  assert.deepEqual([kim.x, kim.z, kim.npc], [3, -4, 'rangi']);
  assert.equal(searchMapPlaces(places, '첨벙').length, 0);
});

test('quest givers are searchable by status while retaining their navigation identity', () => {
  const [resident] = npcMapPlaces(dots);
  const start = questNpcMapPlace(resident, '!');
  const complete = questNpcMapPlace({ id: 'quest-giver:fruit', name: '청과상', x: 1, z: 2 }, '?');
  assert.deepEqual(searchMapPlaces([start, complete], '퀘스트 시작'), [start]);
  assert.deepEqual(searchMapPlaces([start, complete], '퀘스트 완료'), [complete]);
  assert.deepEqual(searchMapPlaces([start, complete], '주민 콩이'), [start]);
  assert.equal(start.id, resident.id);
  assert.equal(start.npc, resident.npc);
  assert.deepEqual([start.x, start.z], [resident.x, resident.z]);
  assert.equal(questNpcMapPlace(resident, null), null);
  assert.equal(questNpcMapPlace({ ...resident, x: NaN }, '!'), null);
});
