import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { cabPlaces, cabPlacesForProperties } from '../src/game/cabDestinations.js';
import { mapPlaces } from '../src/game/mapSearch.js';
import { GANGWON_ISLAND } from '../src/game/seoulMap.js';
import { FARM_ISLAND } from '../src/game/farmIsland.js';

const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const startCab = engine.slice(engine.indexOf('  function startCab() {'), engine.indexOf('  // 폰 앱을 떠날 때'));
// Bound the function by code rather than a removed comment; the old slice evaluated the rest of engine.js.
const renderCabStart = engine.indexOf('  function renderCab() {');
const renderCab = engine.slice(renderCabStart, engine.indexOf('\n  function ', renderCabStart + 1));
const world = {
  landmarkPins: [{ id: 'namsan', name: '남산타워', x: 100, z: 100 },
    { id: 'casino', name: '강원 아일랜드 카지노', x: GANGWON_ISLAND.x, z: GANGWON_ISLAND.z },
    { id: 'farm', name: '농장섬', x: FARM_ISLAND.x, z: FARM_ISLAND.z }],
  interactables: [{ kind: 'minigame', title: '축구', x: -30, z: -20, ret: [-35, -25] }],
  stations: [{ name: '강남', x: 40, z: 30, exit: [45, 35] }],
  piers: [{ name: '강원 아일랜드', x: 190, z: -100, land: [200, -110] }],
};
const expected = ['남산타워', '강원 아일랜드 카지노', '농장섬', '축구', '강남역', '강원 아일랜드 선착장'];

for (const restricted of [true, false]) for (const failProperties of [false, true]) {
  test(`all taxi destinations are available with discovery restricted=${restricted}, property load failure=${failProperties}`, async () => {
    const state = await runInNewContext(`(async () => {
      let cab = null;
      ${renderCab}
      ${startCab}
      assert.equal(startCab(), true);
      const initial = cab.all.map(place => place.name);
      await new Promise(resolve => setImmediate(resolve));
      const refreshed = cab.all.map(place => place.name);
      const propertyError = cab.propertyError;
      cab.query = '강원'; renderCab();
      return { initial, refreshed, propertyError, search: cab.list.map(place => place.name) };
    })()`, {
      assert, setImmediate, world, cabPlaces, cabPlacesForProperties,
      searchablePlaces: mapPlaces(world), mode: 'world', subway: null, tour: null,
      taxi: { riding: false }, car: { driving: false }, ride: { riding: false },
      save: { member: true, authenticated: true }, propertySession: () => 'session', isCurrentPropertySession: () => true,
      housing: { load: async () => { if (failProperties) throw new Error('offline'); return { mine: [], parcels: [] }; } },
      placeDiscovery: { restricted, allows: () => false }, toast() {}, ui: { set() {} },
      player: { position: { x: 0, z: 0 } }, S: { coins: 10000 }, WALK_SPEED: 4.2, ACTOR: 1.5,
      cabFare: distance => Math.max(5, Math.ceil(distance / 6.3)),
    });
    assert.deepEqual(Array.from(state.initial).sort(), [...expected].sort());
    assert.deepEqual(Array.from(state.refreshed).sort(), [...expected].sort());
    assert.deepEqual(Array.from(state.search).sort(), ['강원 아일랜드 카지노', '강원 아일랜드 선착장'].sort());
    assert.equal(!!state.propertyError, failProperties);
  });
}
