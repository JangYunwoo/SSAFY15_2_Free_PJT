import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SeoulMap, HX, HZ, NX, nearLandmark } from '../src/game/seoulMap.js';
import { buildableMask, encodeMask, decodeMask, homeRect, homeDoor, homeSpotError, HOME_RULES, isCustomColor, roofHex, wallHex } from '../src/game/homeSites.js';
import { PROPERTY_LOT_BY_CODE } from '../src/data/propertyLots.js';
import { RETIRED_HOUSE_SITES } from '../src/data/residences.js';

const map = new SeoulMap();
const mask = buildableMask(map);
const at = (x, z) => mask[Math.floor(z + HZ) * NX + Math.floor(x + HX)];

test('shared/home-buildable.json is the buildable map of the current island (re-run scripts/export-home-buildable.mjs)', () => {
  const file = JSON.parse(readFileSync(new URL('../../shared/home-buildable.json', import.meta.url), 'utf8'));
  assert.deepEqual(file, encodeMask(mask));
  assert.deepEqual(decodeMask(file), mask);
});

test('buildable land excludes spawn, roads, sold-out lots and keeps the retired Songpa house sites open', () => {
  const [sx, sz] = nearLandmark('gwanghwamun', 1.6, -1.4);
  assert.equal(at(sx, sz), 0, 'spawn');
  const lot = PROPERTY_LOT_BY_CODE.get('JONGNO-202');
  assert.equal(at(lot.x, lot.z), 0, 'property lot');
  let road = -1; for (let k = 0; k < mask.length && road < 0; k++) if (map.roadClass[k]) road = k;
  assert.equal(mask[road], 0, 'road tile');
  for (const h of RETIRED_HOUSE_SITES) assert.equal(at(h.x, h.z), 1, `${h.code} site is open land now`);
  assert.ok(mask.reduce((n, v) => n + v, 0) > 10000, 'plenty of room to build');
});

test('a house footprint turns with the door and the door spot sits in front', () => {
  const f = HOME_RULES.footprint, w = f.x1 - f.x0, d = f.z1 - f.z0;
  const r0 = homeRect(0, 0, 0), r1 = homeRect(0, 0, 1);
  assert.ok(Math.abs((r0.x1 - r0.x0) - w) < 1e-9 && Math.abs((r0.z1 - r0.z0) - d) < 1e-9);
  assert.ok(Math.abs((r1.x1 - r1.x0) - d) < 1e-9 && Math.abs((r1.z1 - r1.z0) - w) < 1e-9);
  assert.deepEqual([homeDoor(0, 0, 0).x, homeDoor(0, 0, 0).z], [0, HOME_RULES.door.z]);
  assert.deepEqual([Math.round(homeDoor(0, 0, 1).x * 10) / 10, Math.round(homeDoor(0, 0, 1).z * 10) / 10], [HOME_RULES.door.z, 0]);
});

// 옛 집터 근처(6칸 안)에서 문이 남쪽(단지 길)을 보는 자리 하나
function spotNear(h) {
  for (let r = 0; r <= 12; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
    const x = Math.round(h.x * 2) / 2 + dx / 2, z = Math.round(h.z * 2) / 2 + dz / 2;
    if (homeSpotError(mask, x, z, 0) === null) return { x, z };
  }
  return null;
}

test('spot rules: grid, buildable land and the gap to other houses (same rules as the server)', () => {
  for (const h of RETIRED_HOUSE_SITES) assert.ok(spotNear(h), `${h.code}: 근처에 집을 놓을 자리가 있음`);
  const { x, z } = spotNear(RETIRED_HOUSE_SITES[1]);
  assert.equal(homeSpotError(mask, x, z, 0), null);
  assert.equal(homeSpotError(mask, x + 0.3, z, 0), 'INVALID');
  assert.equal(homeSpotError(mask, x, z, 4), 'INVALID');
  assert.equal(homeSpotError(mask, x, z, 0, [{ propertyId: 'a', x: x + 6, z, rot: 0 }]), 'TAKEN');
  assert.equal(homeSpotError(mask, x, z, 0, [{ propertyId: 'a', x: x + 6, z, rot: 0 }], 'a'), null, '옮기는 내 집은 빼고 봄');
  assert.equal(homeSpotError(mask, x, z, 0, [{ propertyId: 'a', x: x + 8, z, rot: 0 }]), null, '간격 1.5 넘게 떨어지면 됨');
  const [sx, sz] = nearLandmark('gwanghwamun', 1.6, -1.4);
  assert.equal(homeSpotError(mask, Math.round(sx * 2) / 2, Math.round(sz * 2) / 2, 0), 'NOT_BUILDABLE');
  assert.equal(homeSpotError(mask, -500, 0, 0), 'OUTSIDE');
});

test('placed home shows on the map and in the free taxi at its door; an unplaced one has no location', async () => {
  const { ownedPropertyMapPlaces } = await import('../src/game/ownedPropertyMap.js');
  const { propertyCabPlaces } = await import('../src/game/cabDestinations.js');
  const placed = { propertyId: 'p1', parcelCode: 'HOMESITE-abc', name: '나현의 집', propertyClass: 'HOME', status: 'ACTIVE', homeSite: true, placement: { x: 10, z: 20, rot: 1, roof: 'pink', wall: 'cream', revision: 1 } };
  const door = homeDoor(10, 20, 1);
  const [badge] = ownedPropertyMapPlaces([], [placed]);
  assert.deepEqual([badge.placed, badge.x, badge.z, badge.cat], [true, door.retX, door.retZ, '내 집']);
  const [cab] = propertyCabPlaces([placed]);
  assert.deepEqual([cab.free, cab.unplaced, cab.x, cab.z], [true, false, door.retX, door.retZ]);
  const unplaced = { ...placed, placement: null };
  assert.equal(ownedPropertyMapPlaces([], [unplaced])[0].placed, false);
  assert.equal(propertyCabPlaces([unplaced])[0].unplaced, true);
  assert.deepEqual(ownedPropertyMapPlaces([], [{ ...placed, homeSite: false }]), []);
});

test('hundreds of placed homes draw as one instanced mesh per colour pair, far ones drop out and their doors are skipped', async () => {
  const THREE = await import('three');
  const { PlacedHomes } = await import('../src/game/placedHomes.js');
  const colliders = [];
  const world = { scene: new THREE.Scene(), interactables: [], treeSlots: [], colliders, groundY: () => 0,
    addCollider: (c) => colliders.push(c), removeCollider: (c) => colliders.splice(colliders.indexOf(c), 1) };
  const homes = new PlacedHomes(world);
  const list = Array.from({ length: 300 }, (_, i) => ({ propertyId: `h${i}`, ownerName: `주민${i}`, x: (i % 30) * 10, z: Math.floor(i / 30) * 10,
    rot: i % 4, roof: i % 2 ? 'pink' : 'sky', wall: 'cream', revision: 1 }));
  homes.setAll(list);
  const meshes = () => world.scene.children.filter((o) => o.isInstancedMesh);
  assert.equal(meshes().length, 2, '색 조합 두 개 → 그리기 두 번');
  assert.deepEqual(meshes().map((m) => m.count).sort(), [150, 150]);
  assert.equal(world.interactables.length, 600, '집마다 문 + 우체통');
  homes.update(1, -100, 45); // 왼쪽 끝 바깥 (간판 거리 밖)
  const shown = meshes().reduce((n, m) => n + m.count, 0);
  assert.ok(shown > 0 && shown < 300, `먼 집은 빠짐 (${shown})`);
  assert.ok(world.interactables.every((it) => it.hidden), '30m 밖 문 · 우체통은 E 탐색에서 숨김');
  homes.setAll(list.slice(0, 10));
  assert.equal(world.interactables.length, 20);
  assert.equal(colliders.length, 10);
  homes.setAll([]);
  assert.deepEqual(meshes().map((m) => m.count), [0, 0]);
});

test('every house style draws inside its plot, sky walls stay walls, and a style change is its own instanced mesh', async () => {
  const THREE = await import('three');
  const { PlacedHomes } = await import('../src/game/placedHomes.js');
  const { HOUSE_STYLES, houseStyle } = await import('../src/game/homeSites.js');
  assert.deepEqual(HOUSE_STYLES.map((s) => s.id), ['gable', 'round', 'scallop']);
  assert.equal(houseStyle(undefined), 'gable', '모양 없는 옛 응답은 기본 모양');
  const world = { scene: new THREE.Scene(), interactables: [], treeSlots: [], colliders: [], groundY: () => 0, addCollider() {}, removeCollider() {} };
  const homes = new PlacedHomes(world);
  homes.setAll(HOUSE_STYLES.map((s, i) => ({ propertyId: s.id, ownerName: '주민', x: 0, z: i * 20, rot: 0, style: s.id, roof: 'coral', wall: 'sky', revision: 1 })));
  const meshes = world.scene.children.filter((o) => o.isInstancedMesh);
  assert.equal(meshes.length, 3);
  const f = HOME_RULES.footprint;
  for (const m of meshes) {
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox;
    assert.ok(b.min.x >= f.x0 && b.max.x <= f.x1 && b.min.z >= f.z0 && b.max.z <= f.z1, `차지 영역 안 (${b.min.x.toFixed(2)}~${b.max.x.toFixed(2)}, ${b.min.z.toFixed(2)}~${b.max.z.toFixed(2)})`);
    assert.ok(b.max.y > 4 && b.max.y < 6, `지붕 높이 ${b.max.y.toFixed(2)}`);
    const lit = m.geometry.getAttribute('lit').array.filter((v) => v).length, all = m.geometry.getAttribute('position').count;
    assert.ok(lit / all < 0.2, `밤에 불 켜지는 창은 일부만 (${lit}/${all})`);
  }
});

test('집 색: 정해 둔 색 id 또는 직접 고른 아무 색 (#rrggbb 소문자 — 서버 HomeSiteRules.validLook 과 같음)', () => {
  assert.equal(roofHex('pink'), '#ff8fa3');
  assert.equal(roofHex('#3a7bd5'), '#3a7bd5');
  assert.equal(wallHex('#000000'), '#000000');
  for (const bad of ['#3A7BD5', '#fff', '3a7bd5', 'gold', null]) assert.equal(isCustomColor(bad), false, String(bad));
  assert.equal(roofHex('gold'), HOME_RULES.roofColors[0].hex, '모르는 id 는 첫 색');
});

test('anyone can visit a placed home through its space, and the front-yard mailbox opens the guestbook', async () => {
  const THREE = await import('three');
  const { PlacedHomes } = await import('../src/game/placedHomes.js');
  const world = { scene: new THREE.Scene(), interactables: [], treeSlots: [], colliders: [], groundY: () => 0, addCollider() {}, removeCollider() {} };
  const homes = new PlacedHomes(world);
  homes.setAll([{ propertyId: 'p1', spaceId: 's1', ownerName: '나현', x: 10, z: 20, rot: 1, roof: 'pink', wall: 'cream', revision: 1 },
    { propertyId: 'p2', spaceId: 's2', ownerName: '도윤', x: 40, z: 20, rot: 0, roof: 'sky', wall: 'mint', revision: 1 }]);
  homes.setMine([{ propertyId: 'p2', spaceId: 's2', homeSite: true }]);
  const door = (id) => world.interactables.find((it) => it.kind === 'placedHome' && it.propertyId === id);
  const post = (id) => world.interactables.find((it) => it.kind === 'homeMailbox' && it.propertyId === id);
  assert.equal(homes.spaceOf('p1'), 's1', '남의 집도 공간 번호로 들어감');
  assert.equal(door('p1').label, '나현님의 집 구경하기');
  assert.equal(door('p2').label, '내 집 들어가기');
  assert.match(post('p1').label, /나현님 우체통/);
  assert.equal(post('p2').mine, true);
  // 우체통은 문 옆 앞마당 (차지 영역 안 · 문과 겹치지 않게)
  const rect = homeRect(10, 20, 1);
  assert.ok(post('p1').x > rect.x0 && post('p1').x < rect.x1 && post('p1').z > rect.z0 && post('p1').z < rect.z1);
  assert.ok(Math.hypot(post('p1').x - door('p1').x, post('p1').z - door('p1').z) > 1.8);
  // 옮길 때 내 우체통은 걸리지 않음
  assert.equal(homes.placementError(40, 20, 0, 'p2') === 'BLOCKED', false);
  homes.remove('p1');
  assert.equal(world.interactables.filter((it) => it.propertyId === 'p1').length, 0);
});
