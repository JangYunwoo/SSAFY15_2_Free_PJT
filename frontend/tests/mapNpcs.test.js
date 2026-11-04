import assert from 'node:assert/strict';
import { test } from 'node:test';
import { npcMapDots, npcMapPlaces, npcPlaceId } from '../src/game/mapNpcs.js';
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

// Value: protects=걸어 다니지 않는 미니 놀이 주인 · 퀘스트 주민(보리) · 농부 · 고정 주민도 지도에 표시되고 걸어 다니는 주민과 겹치지 않음; fails_when=서 있는 주민이 지도에서 빠지거나 같은 주민이 두 번 찍힘; why_new=1104 지도에 보리 등 고정 주민 표시 요청; seam=pure function; no_claim=캔버스 그림
test('제자리 주민: 미니 놀이 주인 · 퀘스트 주민 · 농부 · 말 걸 수 있는 고정 주민이 지도 점이 됨', async () => {
  const { stationaryMapDots } = await import('../src/game/mapNpcs.js');
  const its = [
    { kind: 'minigame', game: 'fruit', x: 10, z: 10, host: { name: '오복순' }, villager: {}, hostSpot: { x: 11, z: 12 } },
    { kind: 'minigame', game: 'karaoke', x: 50, z: 50, host: { name: '레미' }, villager: {}, resident: 'karaoke' }, // 이미 걸어 다님
    { kind: 'minigame', game: 'duckboat', x: 0, z: 0 }, // 주인 없는 놀이
    { kind: 'quest', x: 30, z: -5, giver: '청과상 보리', questCode: 'FRUIT', label: '청과상 보리에게 말 걸기 · 과일 심부름' },
    { kind: 'quest', x: 70, z: 70, giver: '루루', npcCode: 'lulu', label: '루루에게 말 걸기 · 이야기 퀘스트' }, // 걸어 다니는 주민
    { kind: 'farmNpc', x: -80, z: 40, label: '농부 보리에게 말 걸기' },
    { kind: 'dialog', x: 5, z: 90, tag: '#000', name: '시험관', label: '도봉 시험관에게 말 걸기' },
    { kind: 'dialog', x: 5, z: 95, name: '분수', label: '달빛무지개분수 살펴보기' }, // 사람이 아님
    { kind: 'dialog', x: 1, z: 1, tag: '#000', label: '김싸피에게 말 걸기', llm: 'rangi' }, // 걸어 다니는 주민
    { kind: 'dialog', x: 9, z: 9, tag: '#000', label: '숨은이에게 말 걸기', hidden: true },
  ];
  const dots = stationaryMapDots(its, { skip: new Set(['lulu']), nickOf: (c) => (c === 'host:fruit' ? '복순이' : null) });
  assert.deepEqual(dots.map((d) => d.name), ['오복순', '청과상 보리', '농부 보리', '도봉 시험관']);
  assert.deepEqual([dots[0].x, dots[0].z], [11, 12], '주인은 서 있는 자리에');
  assert.equal(dots[0].label, '복순이 (오복순)');
  assert.ok(dots.every((d) => d.still));
});
