import test from 'node:test';
// @covers frontend/src/game/engine.js
import assert from 'node:assert/strict';
import { renameActiveHome } from '../src/game/renameHome.js';
import { cabPlacesForProperties } from '../src/game/cabDestinations.js';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('renaming updates an active owned home and leaves other rooms unchanged', () => {
  const housing = { canEdit: true, space: { name: '옛 이름의 집' } };
  const room = { kind: 'home', propertyId: 'p1', homeInfo: { name: '옛 이름의 집' }, info: { title: '옛 이름의 집' } };
  let state = { place: '옛 이름의 집', home: { name: '옛 이름의 집', floor: 1 } };
  const ui = { get: () => state, set: patch => { state = { ...state, ...patch }; } };
  const homes = { mine: new Map([['p1', 's1']]) };
  renameActiveHome('새이름', housing, room, ui, homes);
  assert.equal(state.place, '새이름의 집');
  assert.deepEqual(state.home, { name: '새이름의 집', floor: 1 });
  assert.equal(housing.space.name, '새이름의 집');
  assert.equal(room.homeInfo.name, '새이름의 집');
  assert.equal(room.info.title, '새이름의 집');
  room.propertyId = 'other';
  renameActiveHome('다른이름', housing, room, ui, homes);
  assert.equal(state.place, '새이름의 집');
});

test('nickname change refreshes the taxi destination only for the current session', async () => {
  const source = await readFile(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const method = source.slice(source.indexOf('    async renameNickname(nickname) {'), source.indexOf('    // gift:', source.indexOf('    async renameNickname(nickname) {'))).trim().replace(/,\s*$/, '');
  const world = { landmarkPins: [], interactables: [] };
  const home = { propertyId: 'p1', homeSite: true, status: 'ACTIVE', propertyClass: 'HOME', name: '옛이름의 집', placement: { x: 10, z: 20, rot: 0 } };
  let mine = [home], current = true, result = { ok: true, nickname: '새이름' };
  const context = { save: { renameNickname: async () => result }, propertySession: () => ({}), isCurrentPropertySession: () => current,
    others: { rename() {} }, net: { me: 'me', renamed() {} }, housing: {}, interior: null, ui: {},
    renameActiveHome() {}, placedHomes: { renameMine() {} }, refreshPropertyBuildings: async () => { mine = [{ ...home, name: '새이름의 집' }]; } };
  const api = vm.runInNewContext(`({ ${method} })`, context);
  await api.renameNickname('새이름');
  assert.equal(cabPlacesForProperties(world, { mine }).at(-1).name, '새이름의 집');
  mine = [home]; result = { ok: false }; await api.renameNickname('새이름');
  assert.equal(cabPlacesForProperties(world, { mine }).at(-1).name, '옛이름의 집');
  result = { ok: true, nickname: '새이름' }; current = false; await api.renameNickname('새이름');
  assert.equal(cabPlacesForProperties(world, { mine }).at(-1).name, '옛이름의 집');
});

test('a delayed home list cannot restore the old owner name after renaming', async () => {
  const source = await readFile(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const refresh = source.slice(source.indexOf('  const refreshHomeSites ='), source.indexOf('  const dayNight ='));
  const THREE = await import('three');
  const { PlacedHomes } = await import('../src/game/placedHomes.js');
  const world = { scene: new THREE.Scene(), interactables: [], treeSlots: [], colliders: [], groundY: () => 0, addCollider() {}, removeCollider() {} };
  const homes = new PlacedHomes(world);
  homes.setMine([{ propertyId: 'p1', spaceId: 's1', homeSite: true }]);
  const identity = { name: '옛이름' };
  let respond;
  const pending = new Promise(resolve => { respond = resolve; });
  const loading = vm.runInNewContext(`let homeSitesPending = false, homeSitesAt = 0; ${refresh}; refreshHomeSites();`, {
    housing: { homeSites: () => pending }, placedHomes: homes, S: identity, performance, console,
  });
  identity.name = '새이름';
  respond({ items: [{ propertyId: 'p1', spaceId: 's1', ownerName: '옛이름', x: 10, z: 20, rot: 0, roof: 'pink', wall: 'cream', revision: 1 }] });
  await loading;
  assert.equal(homes.list()[0].ownerName, '새이름');
});
