import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { layoutMinimapLabels } from '../src/game/minimapLabels.js';

const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const draw = engine.slice(engine.indexOf('  function drawMinimap() {'), engine.indexOf('  // ---------- 시작 화면 카메라 장면 ----------'));
const discovery = { restricted: true, fogged: true, allows: () => false,
  revealed: () => [], explored: () => [{ x: 20, z: 20 }], showsMapReferenceLayers: () => false };

test('first map render shows the whole map even when the server enables discovery fog', () => {
  const calls = [], context = new Proxy({
    measureText: (text) => ({ width: text.length * 8 }),
    createRadialGradient: () => ({ addColorStop() {} }),
  }, {
    get: (target, key) => key in target ? target[key] : (...args) => calls.push([key, ...args]),
    set: (target, key, value) => { calls.push(['set', key, value]); target[key] = value; return true; },
  });
  const world = { minimap: { width: 1000, height: 1000 },
    mapRoads: [{ color: '#road', cap: 'round', width: 2, path: 'road-path' }],
    landmarkPins: [{ id: 'unvisited', name: 'Unvisited landmark', x: -300, z: -300 }],
    interactables: [{ kind: 'minigame', x: -100, z: -300 }],
    piers: [{ name: 'Pier', x: 100, z: -300 }],
    stations: [{ name: 'Station', x: 300, z: -300 }],
    guLabels: [{ name: 'District', x: -300, z: 0 }],
    railway: { n: 2, s: [{ x: -400, z: 400 }, { x: 400, z: 400 }] },
  };
  const mapPlaceVisible = () => false;
  runInNewContext(`${draw}\ndrawMinimap();`, {
    mm: { width: 1000, height: 1000, style: { width: '1000px' } }, world, mctx: context,
    mmView: () => ({ k: 1, cx: 0, cz: 0, zoom: 1, big: true }),
    minimapColors: () => ({ sea: '#sea' }), minimapHi: () => world.minimap,
    HX: 500, HZ: 500, MM_HI: 8, MAP_ROAD_MIN: 1.2, WORLD_SCALE: 1, LINE2: '#rail',
    ownedMapHomes: [], walkGuide: {}, carNav: {}, mmv: {}, mapFocus: null,
    story: { targets: () => [] }, others: { dots: () => [] },
    mapNpcDots: () => [{ code: 'npc', label: 'Unvisited resident', x: 300, z: 0 }],
    player: { position: { x: 0, z: 0 } }, yaw: 0,
    drawOwnedPropertyMapMarkers() {}, layoutMinimapLabels,
    placeDiscovery: discovery, LANDMARKS: [], mapPlaceVisible,
  });
  assert.equal(calls.filter(([method]) => method === 'drawImage').length, 1);
  assert.equal(calls.some(([method, key, value]) => method === 'set' && key === 'globalCompositeOperation' && value === 'destination-out'), false);
  assert.equal(calls.filter(([method]) => method === 'fillRect').length, 1, 'only the sea background covers the map');
  assert.ok(calls.some(([method, path]) => method === 'stroke' && path === 'road-path'));
  assert.ok(calls.some(([method, key, value]) => method === 'set' && key === 'strokeStyle' && value === '#3cb44a'), 'railway remains visible');
  const labels = calls.filter(([method]) => method === 'fillText').map(([, text]) => text);
  for (const label of ['Unvisited landmark', 'Pier 선착장', 'Station역', 'District', 'Unvisited resident']) {
    assert.ok(labels.includes(label), `${label} is visible before visiting`);
  }
});

test('map search and destination picking include places and residents before visiting', () => {
  const start = engine.includes('  const mapPlaceVisible =') ? engine.indexOf('  const mapPlaceVisible =') : engine.indexOf('  const currentMapPlaces=');
  const source = engine.slice(start, engine.indexOf('  let mapFocus =', start));
  const places = runInNewContext(`${source}\ncurrentMapPlaces();`, {
    searchablePlaces: [{ id: 'unvisited', x: 100, z: 100 }], ownedMapHomes: [],
    mapPlacesWithOwnedHomes: (places) => places, npcMapPlaces: (places) => places,
    mapNpcDots: () => [{ id: 'resident', x: -100, z: -100 }],
    placeDiscovery: discovery, LANDMARKS: [],
  });
  assert.deepEqual(Array.from(places, ({ id }) => id), ['unvisited', 'resident']);
});
