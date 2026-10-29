import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapPlaces, searchMapPlaces } from '../src/game/mapSearch.js';

const world = {
  landmarkPins: [{ name: '동대문디자인플라자', x: 20, z: 4 }, { name: '서울대학교', x: -10, z: 70 }],
  interactables: [
    { kind: 'minigame', title: '3:3 축구 시작', x: -32, z: -10 },
    { kind: 'shop', label: '미용실 들어가기', x: 2, z: 5 },
    { kind: 'dialog', label: '안내판', x: 1, z: 1 },
  ],
  stations: [{ name: '강남', x: 25, z: 60, exit: [26, 61] }],
  piers: [{ name: '여의도', x: -20, z: 26, land: [-21, 25] }],
  guLabels: [{ name: '마포구', x: -30, z: 3 }],
};
const places = mapPlaces(world);
test('indexes map elements using their displayed positions', () => {
  assert.equal(places.length, 7);
  assert.deepEqual([...new Set(places.map((p) => p.cat))].sort(), ['명소', '미니게임', '상점', '선착장', '지역', '지하철'].sort());
  assert.equal(places.find((p) => p.name === '미용실').x, 2);
  assert.equal(places.find((p) => p.name === '강남역').x, 25);
});
test('search handles Korean spacing, English case and full-width letters', () => {
  for (const query of ['동대문 디자인', 'ddp', 'ＤＤＰ', ' DdP ', '디디피', 'Dongdaemun Design Plaza', '명소 DDP']) {
    const found = searchMapPlaces(places, query)[0];
    assert.equal(found.name, '동대문디자인플라자');
    assert.equal(found.id, places[0].id);
    assert.deepEqual([found.x, found.z], [20, 4]);
  }
});
test('search supports partial names, categories and combined keywords', () => {
  assert.equal(searchMapPlaces(places, '서울대')[0].name, '서울대학교');
  assert.equal(searchMapPlaces(places, '미니게임 축구')[0].name, '3:3 축구 시작');
  assert.equal(searchMapPlaces(places, '지하철 강남')[0].name, '강남역');
  assert.equal(searchMapPlaces(places, '선착장 여의도')[0].name, '여의도 선착장');
});
test('empty and unknown searches return no results', () => {
  for (const query of ['', '   ', '없는 장소']) assert.deepEqual(searchMapPlaces(places, query), []);
});
test('invalid coordinates and duplicate entries are omitted', () => {
  assert.deepEqual(mapPlaces({}), []);
  assert.equal(mapPlaces({ landmarkPins: [{ name: 'DDP', x: NaN, z: 4 }] }).length, 0);
  assert.equal(mapPlaces({ landmarkPins: [world.landmarkPins[0], world.landmarkPins[0]] }).length, 1);
});
test('exact names appear before partial matches', () => {
  const entries = [{ name: '서울역 공원', cat: '명소' }, { name: '서울역', cat: '지하철' }];
  assert.equal(searchMapPlaces(entries, '서울역')[0].name, '서울역');
});

test('서울아레나 공사장은 변경되는 안내 문구 대신 고정 이름으로 검색·안내한다', () => {
  const entries = mapPlaces({interactables:[{kind:'coop',title:'서울아레나 건설 현장',label:'공사 진행 중',x:83,z:-104.8}]});
  const found = searchMapPlaces(entries,'서울아레나')[0];
  assert.equal(found.cat,'미니게임');assert.deepEqual([found.x,found.z],[83,-104.8]);
});

test('노량진 수산시장 중복 검색은 명소만 표시한다', () => {
  const marketDoor = { kind: 'shop', shop: 'noryangjin', label: '노량진 수산시장 들어가기', x: -19, z: 40, mapSearch: false };
  const entries = mapPlaces({
    landmarkPins: [{ id: 'noryangjin', name: '노량진수산시장', x: -19, z: 40 }],
    interactables: [marketDoor, { kind: 'shop', label: '미용실 들어가기', x: 2, z: 5 }],
  });
  assert.deepEqual(searchMapPlaces(entries, '노량진 수산시장').map(({ cat, name }) => ({ cat, name })), [
    { cat: '명소', name: '노량진수산시장' },
  ]);
  assert.equal(searchMapPlaces(entries, '미용실')[0].cat, '상점');
});
