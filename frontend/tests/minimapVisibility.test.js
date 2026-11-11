import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { layoutMinimapLabels, nudgeOffRoads } from '../src/game/minimapLabels.js';
import { mapPlaces, searchMapPlaces } from '../src/game/mapSearch.js';
import { mapPlacesWithOwnedHomes } from '../src/game/ownedPropertyMap.js';
import { npcMapPlaces } from '../src/game/mapNpcs.js';
import { friendMapPlaces, refreshFriendTarget, friendBlink } from '../src/game/friendMap.js';
import { minimapEdgeArrow } from '../src/game/minimapMarkers.js';

const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const draw = engine.slice(engine.indexOf('  function drawMinimap() {'), engine.indexOf('  // ---------- 시작 화면 카메라 장면 ----------'));
const discovery = { restricted: true, fogged: true, allows: () => false,
  revealed: () => [], explored: () => [], showsMapReferenceLayers: () => false };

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
    HX: 500, HZ: 500, MM_HI: 8, FONT: 'Jua, "Gowun Dodum", sans-serif', MAP_ROAD_MIN: 1.2, WORLD_SCALE: 1, LINE2: '#rail',
    ownedMapHomes: [], walkGuide: {}, carNav: {}, mmv: {}, mapFocus: null, boatGuide: null, navigation: null,
    story: { targets: () => [] }, playedGames: { has: () => false }, mapStarPulse: 0, starPath: () => {}, isCameraGame: () => true, CAMERA_BONUS: 4, others: { dots: () => [] },
    mapNpcDots: () => [{ code: 'npc', label: 'Unvisited resident', x: 300, z: 0 }],
    player: { position: { x: 0, z: 0 } }, yaw: 0,
    drawOwnedPropertyMapMarkers() {}, layoutMinimapLabels, nudgeOffRoads, refreshFriendTarget, friendBlink,
    placeDiscovery: discovery, LANDMARKS: [], mapPlaceVisible,
    mapHover: { setMarkers(markers) { calls.push(['hover', markers]); } }, S: { name: '나' },
    letterMapGoal: () => null, minimapEdgeArrow, VIEW_CONE: 1.2,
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
    mapPlacesWithOwnedHomes: (places) => places, npcMapPlaces: (places) => places, friendMapPlaces,
    mapNpcDots: () => [{ id: 'resident', x: -100, z: -100 }],
    others: { dots: () => [{ name: '민지', x: 5, z: 5, friend: true }, { name: '준호', x: 6, z: 6, friend: false }] },
    placeDiscovery: discovery, LANDMARKS: [],
  });
  assert.deepEqual(Array.from(places, ({ id }) => id), ['unvisited', 'resident', 'friend:민지'], '친구는 검색 대상, 다른 주민은 아님');
});

// A new account has no visited areas; use the real indexes and search, including offset entrances.
test('a fresh account can search every map category and focus an unvisited result', () => {
  const world = {
    landmarkPins: [{ id: 'namsan', name: '남산타워', x: 100, z: 100 }],
    interactables: [{ kind: 'shop', label: '미용실 들어가기', x: -100, z: 80 },
      { kind: 'minigame', title: '축구', x: -40, z: -60 }],
    stations: [{ name: '강남', x: 40, z: 30 }], piers: [{ name: '강원 아일랜드', x: 200, z: -100 }],
    guLabels: [{ name: '종로구', x: 10, z: 10 }],
  };
  const source = engine.slice(engine.indexOf('  const currentMapPlaces='), engine.indexOf('  let mapFocus ='));
  const places = runInNewContext(`${source}\ncurrentMapPlaces();`, {
    searchablePlaces: mapPlaces(world), ownedMapHomes: [], mapPlacesWithOwnedHomes, npcMapPlaces, friendMapPlaces,
    mapNpcDots: () => [{ code: 'kim', label: '김싸피', name: '김싸피', x: 25, z: 50 }],
    others: { dots: () => [{ name: '민지', member: '민지', x: -20, z: 15, friend: true }] },
    placeDiscovery: discovery, LANDMARKS: [],
  });
  assert.equal(places.length, 8);
  for (const query of ['남산타워', '미용실', '축구', '강남역', '강원 아일랜드', '종로구', '김싸피', '민지']) {
    const results = searchMapPlaces(places, query);
    assert.equal(results.length, 1, query);
    assert.ok(places.find(place => place.id === results[0].id), 'search result remains selectable');
  }
});

// 검색으로 찾은 친구: 지금 자리를 따라가며 반짝이는 고리와 「이름 · 친구」 이름표를 그린다.
test('a searched friend blinks on the map at the current friend position', () => {
  const calls = [], context = new Proxy({
    measureText: (text) => ({ width: text.length * 8 }),
    createRadialGradient: () => ({ addColorStop() {} }),
  }, {
    get: (target, key) => key in target ? target[key] : (...args) => calls.push([key, ...args]),
    set: (target, key, value) => { calls.push(['set', key, value]); target[key] = value; return true; },
  });
  const world = { minimap: { width: 1000, height: 1000 }, mapRoads: [], landmarkPins: [], interactables: [], piers: [], stations: [], guLabels: [] };
  const target = friendMapPlaces([{ name: '민지', x: 0, z: 0, friend: true }])[0];
  const mmv = { target };
  runInNewContext(`${draw}
drawMinimap();`, {
    mm: { width: 1000, height: 1000, style: { width: '1000px' } }, world, mctx: context,
    mmView: () => ({ k: 1, cx: 0, cz: 0, zoom: 1, big: true }),
    minimapColors: () => ({ sea: '#sea' }), minimapHi: () => world.minimap,
    HX: 500, HZ: 500, MM_HI: 8, FONT: 'Jua, "Gowun Dodum", sans-serif', MAP_ROAD_MIN: 1.2, WORLD_SCALE: 1, LINE2: '#rail',
    ownedMapHomes: [], walkGuide: {}, carNav: {}, mmv, mapFocus: null, boatGuide: null, navigation: null,
    story: { targets: () => [] }, playedGames: { has: () => false }, mapStarPulse: 0, starPath: () => {}, isCameraGame: () => true, CAMERA_BONUS: 4,
    others: { dots: () => [{ name: '민지', x: 120, z: -80, friend: true }, { name: '수아', x: -200, z: 50, friend: true }] },
    mapNpcDots: () => [], player: { position: { x: 0, z: 0 } }, yaw: 0,
    drawOwnedPropertyMapMarkers() {}, layoutMinimapLabels, nudgeOffRoads, refreshFriendTarget, friendBlink,
    performance: { now: () => 225 }, // 가장 밝은 순간
    placeDiscovery: discovery, LANDMARKS: [], mapPlaceVisible: () => true,
    mapHover: { setMarkers(markers) { calls.push(['hover', markers]); } }, S: { name: '나' },
    letterMapGoal: () => null, minimapEdgeArrow, VIEW_CONE: 1.2,
  });
  assert.deepEqual([target.x, target.z], [120, -80], 'the marker follows the friend');
  const ring = calls.find(([method, x, y, r]) => method === 'arc' && x === 620 && y === 420 && r === 20);
  assert.ok(ring, 'the blinking ring is drawn at the current friend spot at its widest');
  assert.ok(calls.some(([method, key, value]) => method === 'set' && key === 'strokeStyle' && value === 'rgba(20,184,166,0.300)'), 'the ring fades as it grows');
  assert.ok(!calls.some(([method, key, value]) => method === 'set' && key === 'strokeStyle' && value === '#e14e57'), 'no red place marker for a friend');
  const labels = calls.filter(([method]) => method === 'fillText').map(([, text]) => text);
  assert.equal(labels.filter((text) => text === '민지 · 친구').length, 1, 'the friend label is written once');
  assert.ok(labels.includes('수아 · 친구'), 'other friends keep their normal label');
});

// 작은 지도: 주요 장소 및 주민 표식 · 이름은 마우스 안내 · 편지는 원 밖이면 가장자리 화살표
function drawSmall({ zoom = 1, big = false, goal = null } = {}) {
  const calls = [], context = new Proxy({
    measureText: (text) => ({ width: text.length * 8 }),
    createRadialGradient: () => ({ addColorStop() {} }),
  }, {
    get: (target, key) => key in target ? target[key] : (...args) => calls.push([key, ...args]),
    set: (target, key, value) => { calls.push(['set', key, value]); target[key] = value; return true; },
  });
  const world = { minimap: { width: 1000, height: 1000 }, mapRoads: null,
    landmarkPins: [{ id: 'plain', name: 'Plain', x: 5, z: 5 }, { id: 'license', name: 'License', x: -5, z: 5, mapPriority: 3 }, { id: 'namsan', name: 'Namsan', x: 6, z: -6, major: true }],
    interactables: [{ kind: 'minigame', game: 'g', x: 0, z: 8 }],
    piers: [{ name: 'Pier', x: 10, z: 0 }], stations: [], guLabels: [], railway: null,
  };
  runInNewContext(`${draw}
drawMinimap();`, {
    mm: { width: 200, height: 200, style: { width: '200px' } }, world, mctx: context,
    mmView: () => ({ k: 1, cx: 0, cz: 0, zoom, big }),
    minimapColors: () => ({ sea: '#sea' }), minimapHi: () => world.minimap,
    HX: 500, HZ: 500, MM_HI: 8, FONT: 'Jua', MAP_ROAD_MIN: 1.2, WORLD_SCALE: 1, LINE2: '#rail',
    ownedMapHomes: [], walkGuide: {}, carNav: {}, mmv: {}, mapFocus: null, boatGuide: null, navigation: null,
    story: { targets: () => [] }, playedGames: { has: () => false }, mapStarPulse: 0, starPath: () => {}, isCameraGame: () => false, CAMERA_BONUS: 4,
    others: { dots: () => [{ name: 'Stranger', x: 3, z: 3 }, { name: 'Pal', friend: true, x: -3, z: -3 }] },
    mapNpcDots: () => [{ code: 'npc', label: 'Resident', x: 2, z: -2 }],
    player: { position: { x: 0, z: 0 } }, yaw: 0,
    drawOwnedPropertyMapMarkers() {}, layoutMinimapLabels, nudgeOffRoads, refreshFriendTarget, friendBlink, performance: { now: () => 0 },
    mapHover: { setMarkers(markers) { calls.push(['hover', markers]); } }, S: { name: '나' },
    letterMapGoal: () => goal, minimapEdgeArrow, VIEW_CONE: 1.2,
  });
  const fills = calls.filter(([m, key]) => m === 'set' && key === 'fillStyle').map(([, , v]) => v);
  return { calls, fills, count: (color) => fills.filter((c) => c === color).length };
}

test('small minimap keeps priority landmarks and shows resident markers for hover without permanent NPC names', () => {
  const small = drawSmall();
  assert.equal(small.count('#ff8fa3'), 2, 'big landmark (major) and mapPriority dots only — plain pins (homes · shops) hidden');
  assert.equal(small.count('#ffd166'), 1, 'minigame star stays');
  assert.equal(small.count('#B57EDC'), 1, 'players remain visible for hover');
  assert.equal(small.count('#14B8A6'), 1, 'friends always shown');
  assert.equal(small.count('#2E9E5B'), 1, 'NPCs remain visible for hover');
  const hover = small.calls.find(([method]) => method === 'hover')[1];
  for (const kind of ['NPC', '플레이어', '친구', '구조물']) assert.ok(hover.some(marker => marker.kind === kind), kind);
  assert.ok(!small.calls.some(([method,text]) => method === 'fillText' && text === 'Resident'), 'NPC name is reserved for hover at small zoom');
  assert.equal(small.count('#2f7fd8'), 1, 'pier drawn as a blue anchor badge');
  assert.ok(small.calls.some(([m, key, v]) => m === 'set' && key === 'fillStyle' && typeof v === 'object'), 'view cone gradient behind my marker');
  const big = drawSmall({ big: true });
  assert.equal(big.count('#ff8fa3'), 3, 'big map shows every landmark');
  assert.equal(big.count('#B57EDC'), 1);
  assert.equal(big.count('#2E9E5B'), 1);
});

test('letter goal: red ! inside the small map, edge arrow when outside the circle', () => {
  const inside = drawSmall({ goal: { x: 20, z: 0 } });
  assert.ok(inside.count('#e14e57') >= 1);
  assert.ok(inside.calls.some(([m, txt]) => m === 'fillText' && txt === '!'));
  const outside = drawSmall({ goal: { x: 900, z: 0 } });
  assert.ok(outside.count('#e14e57') >= 1);
  assert.equal(outside.calls.some(([m, txt]) => m === 'fillText' && txt === '!'), false);
  assert.ok(outside.calls.some(([m, a]) => m === 'rotate' && a === 0), 'arrow rotated toward the east goal');
  assert.equal(drawSmall().count('#e14e57'), 0, 'no open letter → no marker');
});
