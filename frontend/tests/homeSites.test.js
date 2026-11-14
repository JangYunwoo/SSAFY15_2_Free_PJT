import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { SeoulMap, HX, HZ, NX, NZ, nearLandmark } from '../src/game/seoulMap.js';
import { buildableMask, homeBlockers, railNearMask, HOME_RAIL_CLEAR, encodeMask, decodeMask, homeRect, homeDoor, homeSpotError, HOME_RULES, isCustomColor, roofHex, wallHex, moveHomePlacementFocus } from '../src/game/homeSites.js';
import { RETIRED_HOUSE_SITES } from '../src/data/residences.js';

const map = new SeoulMap();
const mask = buildableMask(map);
const at = (x, z) => mask[Math.floor(z + HZ) * NX + Math.floor(x + HX)];

test('world placement camera imports the map dimensions used on its first frame', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const mapImport = engine.match(/import \{([^}]+)\} from '\.\/seoulMap\.js'/)?.[1];
  for (const name of ['HX', 'HZ', 'NX', 'NZ']) {
    assert.ok(mapImport?.split(',').some((item) => item.trim() === name), name);
  }
});

test('distant home placement renders around the preview and returns to the player after leaving', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const start = engine.indexOf('    const focus = focusOverride || homePlacing?.focus || player?.position;');
  const source = engine.slice(start, engine.indexOf('    try { renderer.render(world.scene, camera); }', start));
  const player = { position: { x: 0, z: 0 } }, preview = { x: 300, z: 120 };
  const cull = [], centers = [];
  const context = {
    homePlacing: { focus: preview }, player, focusOverride: null, horizonEnabled: true, horizonCandidates: [], WORLD_RENDER_DISTANCE: 80,
    refreshHorizonCandidates: (focus) => cull.push(focus), revealBentMeshes: () => {},
    U: { uRenderCenter: { value: { set: (...xy) => centers.push(xy) } }, uRenderRadius: {} },
  };
  runInNewContext(`{ ${source} }`, context);
  context.homePlacing = null;
  runInNewContext(`{ ${source} }`, context);
  context.focusOverride = { x: 185, z: 32 };
  runInNewContext(`{ ${source} }`, context);
  assert.deepEqual(cull, [preview, player.position, context.focusOverride]);
  assert.deepEqual(centers, [[300, 120], [0, 0], [185, 32]]);
  assert.match(engine, /function refreshHorizonCandidates\(focus\)/);
  assert.match(engine, /world\.followSun\([^\n]+homePlacing\?\.focus \|\| freeCam\?\.position \|\| player\.position\)/);
});

test('only cancelling placement reopens the previous property screen', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const source = engine.slice(engine.indexOf('  function cancelHomePlacement('), engine.indexOf('  function rotateHomePlacement('));
  for (const say of [false, true]) {
    const room = {}, door = {}, shop = { kind: 'realty', tab: 'mine' }, calls = [];
    const context = {
      homePlacing: { view: { yaw: 1 }, returnView: { room, door, shop } }, cam: {}, keys: new Set(), stick: null,
      ui: { get: () => ({ mapBig: true }), set: (state) => calls.push(state.shop) },
      toggleMap: () => calls.push('map'), placedHomes: { hideGhost() {}, land: () => null }, pushHomePlacing() {},
      player: { position: {} }, snapCamera() {}, transition: (fn) => fn(), interior: null, shopDoor: null,
      setMode: (mode) => calls.push(mode), SHOP_INFO: { realty: { title: '부동산' } },
    };
    runInNewContext(`${source}\ncancelHomePlacement(${say});`, context);
    assert.equal(context.cam.yaw, 1);
    assert.deepEqual(calls, say ? ['map', 'interior', shop] : ['map']);
    if (say) assert.equal(context.interior, room);
  }
});

test('home placement stays locked until the first island frame renders successfully', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const start = engine.indexOf('  function renderWorldFrame()');
  const source = engine.slice(start, engine.indexOf('  // 🐞', start));
  const placement = { preparing: true }, calls = [];
  const context = {
    homePlacing: placement, freeCam: null, keys: new Set(['KeyW']), stick: {},
    renderIsland() { throw new Error('render failed'); },
    pushHomePlacing() { calls.push('ready'); },
  };
  const renderFrame = runInNewContext(`${source}\nrenderWorldFrame;`, context);
  assert.throws(renderFrame, /render failed/);
  assert.equal(placement.preparing, true);
  context.renderIsland = () => calls.push('render');
  renderFrame();
  renderFrame();
  assert.deepEqual(calls, ['render', 'ready', 'render']);
  assert.equal(placement.preparing, false);
  assert.equal(context.keys.size, 0);
  assert.equal(context.stick, null);
});

test('placement camera pans independently, normalizes diagonals and stays inside island map bounds', () => {
  const player = { x: 0, z: 0 }, focus = { ...player };
  const bounds = { minX: -4, maxX: 8, minZ: -3, maxZ: 6 };
  moveHomePlacementFocus(focus, 1, 1, 4, bounds);
  assert.ok(Math.abs(Math.hypot(focus.x, focus.z) - 4) < 1e-8);
  moveHomePlacementFocus(focus, 1, -1, 100, bounds);
  assert.deepEqual(focus, { x: 8, z: -3 });
  assert.deepEqual(player, { x: 0, z: 0 });
  moveHomePlacementFocus(focus, 0, 0, 4, bounds);
  assert.deepEqual(focus, { x: 8, z: -3 });
});

test('shared/home-buildable.json is the buildable map of the current island (re-run scripts/export-home-buildable.mjs)', () => {
  const file = JSON.parse(readFileSync(new URL('../../shared/home-buildable.json', import.meta.url), 'utf8'));
  assert.deepEqual(file, encodeMask(mask));
  assert.deepEqual(decodeMask(file), mask);
});

test('buildable land excludes spawn, roads, sold-out lots and keeps the retired Songpa house sites open', () => {
  const [sx, sz] = nearLandmark('gwanghwamun', 0.5, 1);
  assert.equal(at(sx, sz), 0, 'spawn');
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
  const [sx, sz] = nearLandmark('gwanghwamun', 0.5, 1);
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

test('넓힌 집: 단계마다 곁채 · 2층(4단계~) · 발코니가 생겨도 차지 영역 안이고, 2층은 한 층만큼 높고, 몸통 충돌체도 곁채만큼 넓어짐', async () => {
  const THREE = await import('three');
  const { PlacedHomes } = await import('../src/game/placedHomes.js');
  const { HOUSE_STYLES, MAX_HOME_LEVEL } = await import('../src/game/homeSites.js');
  const colliders = [];
  const world = { scene: new THREE.Scene(), interactables: [], treeSlots: [], colliders, groundY: () => 0, addCollider(c) { colliders.push(c); }, removeCollider() {} };
  const homes = new PlacedHomes(world), list = [];
  for (const s of HOUSE_STYLES) for (let level = 1; level <= MAX_HOME_LEVEL; level++)
    list.push({ propertyId: `${s.id}-${level}`, ownerName: '주민', x: level * 20, z: list.length * 20, rot: 0, style: s.id, roof: 'pink', wall: 'cream', revision: 1, level });
  homes.setAll(list);
  const meshes = world.scene.children.filter((o) => o.isInstancedMesh);
  assert.equal(meshes.length, HOUSE_STYLES.length * MAX_HOME_LEVEL, '모양 · 단계마다 따로');
  const f = HOME_RULES.footprint, height = {};
  for (const [key, { mesh: m }] of homes.batches) {
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox, [style, , , level] = key.split('|');
    assert.ok(b.min.x >= f.x0 && b.max.x <= f.x1 && b.min.z >= f.z0 && b.max.z <= f.z1, `차지 영역 안 (${b.min.x.toFixed(2)}~${b.max.x.toFixed(2)}, ${b.min.z.toFixed(2)}~${b.max.z.toFixed(2)})`);
    height[`${style}|${level}`] = b.max.y;
  }
  const width = (id) => { const c = homes.items.get(id).collider; return c.x1 - c.x0; };
  for (const s of HOUSE_STYLES) {
    assert.ok(width(`${s.id}-2`) > width(`${s.id}-1`) && width(`${s.id}-3`) > width(`${s.id}-2`), `${s.id} 곁채만큼 충돌체가 넓어짐`);
    assert.ok(height[`${s.id}|4`] > height[`${s.id}|3`] + 1.5, `${s.id} 4단계는 2층 (${height[`${s.id}|3`]?.toFixed(2)} → ${height[`${s.id}|4`]?.toFixed(2)})`);
  }
});

test('넓히기 단계: 1단계 방은 예전 서버 좌표 제한 그대로 · 단계마다 넓어지고 비싸짐 · 4단계부터 2층 · 계단 칸은 두 층 다 막힘', async () => {
  const { HOME_LEVELS, homeRoom, homeLevel } = await import('../src/game/homeSites.js');
  const { SERVER_CENTER_LIMITS, FLOOR_LIMITS, placementError } = await import('../src/game/propertyDemo.js');
  const one = homeRoom(1, 0);
  assert.deepEqual({ minX: one.minX, maxX: one.maxX, minZ: one.minZ, maxZ: one.maxZ }, SERVER_CENTER_LIMITS);
  assert.deepEqual(one.floor, FLOOR_LIMITS);
  assert.equal(HOME_LEVELS.length, 5);
  assert.equal(HOME_LEVELS[0].price, 0);
  for (let i = 1; i < HOME_LEVELS.length; i++) {
    const a = HOME_LEVELS[i - 1], b = HOME_LEVELS[i];
    assert.ok(b.price > a.price && b.halfX * b.halfZ * b.floors > a.halfX * a.halfZ * a.floors && b.maxFurniture > a.maxFurniture, `${b.level}단계`);
    assert.equal(b.floors, b.level >= 4 ? 2 : 1);
  }
  assert.equal(homeLevel(0).level, 1); assert.equal(homeLevel(9).level, 5);
  assert.equal(placementError('birch_stump_stool', 4.5, 0, 0, [], homeRoom(1, 0)), '집 밖에는 놓을 수 없어요');
  assert.equal(placementError('birch_stump_stool', 4.5, 0, 0, [], homeRoom(2, 0)), null, '넓힌 방');
  assert.equal(placementError('birch_stump_stool', 5.4, -4.0, 0, [], homeRoom(4, 0)), '계단을 막을 수 없어요');
  assert.equal(placementError('birch_stump_stool', 5.4, -4.0, 0, [], homeRoom(4, 1)), '계단 구멍 위에는 놓을 수 없어요');
  assert.equal(placementError('birch_stump_stool', 0, 4.0, 0, [], homeRoom(4, 1)), null, '2층은 문 앞 통로가 없음');
  assert.equal(placementError('birch_stump_stool', 0, 4.0, 0, [], homeRoom(4, 0)), '출입 통로를 막을 수 없어요');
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
  homes.renameMine('새이름');
  assert.equal(door('p2').ownerName, '새이름');
  assert.equal(post('p2').ownerName, '새이름');
  assert.equal(homes.list().find((h) => h.propertyId === 'p2').ownerName, '새이름');
  assert.equal(door('p1').ownerName, '나현');
  // 우체통은 문 옆 앞마당 (차지 영역 안 · 문과 겹치지 않게)
  const rect = homeRect(10, 20, 1);
  assert.ok(post('p1').x > rect.x0 && post('p1').x < rect.x1 && post('p1').z > rect.z0 && post('p1').z < rect.z1);
  assert.ok(Math.hypot(post('p1').x - door('p1').x, post('p1').z - door('p1').z) > 1.8);
  // 옮길 때 내 우체통은 걸리지 않음
  assert.equal(homes.placementError(40, 20, 0, 'p2') === 'BLOCKED', false);
  homes.remove('p1');
  assert.equal(world.interactables.filter((it) => it.propertyId === 'p1').length, 0);
});

test('moving my home lifts the old one: its body no longer blocks walking or the new spot, and cancelling puts it back', async () => {
  const THREE = await import('three');
  const { PlacedHomes } = await import('../src/game/placedHomes.js');
  const world = { scene: new THREE.Scene(), interactables: [], treeSlots: [], colliders: [], cgrid: new Map(), groundY: () => 0,
    addCollider(c) { this.colliders.push(c); }, removeCollider(c) { this.colliders = this.colliders.filter((it) => it !== c); } };
  const homes = new PlacedHomes(world);
  homes.setAll([{ propertyId: 'p1', ownerName: '나현', x: 10, z: 20, rot: 0, roof: 'pink', wall: 'cream', revision: 1 }]);
  const body = world.colliders[0], door = homes.doorOf('p1');
  homes.lift('p1');
  assert.equal(world.colliders.includes(body), false, '옮기는 동안 옛 집 몸통은 걸어서 지나감');
  assert.equal(door.hidden, true, '옛 문 앞 E 도 숨김');
  homes.update(1, 10, 25);
  assert.equal(door.hidden, true, '가까이 가도 옛 문은 그대로 숨김');
  assert.equal(homes.land(), body);
  assert.equal(world.colliders.filter((c) => c === body).length, 1, '그만두면 옛 자리 몸통이 한 번만 돌아옴');
  assert.equal(homes.land(), null);
  // 옮기는 중 새 자리로 put 되면 몸통은 내려놓을 때 새 자리에 생김
  homes.lift('p1');
  homes.put({ propertyId: 'p1', ownerName: '나현', x: 12, z: 20, rot: 0, roof: 'pink', wall: 'cream', revision: 2 });
  assert.equal(world.colliders.length, 0);
  const moved = homes.land();
  assert.deepEqual(world.colliders, [moved]);
  assert.ok(moved.x0 > body.x0);
});

// ---------- 2026-11-13 선로 · 장애물 (에이전트 집이 2호선 선로 위에 섰음) ----------
const rails = map.transport.railSamples;
const noRail = buildableMask(map, { ...homeBlockers(map), rail: null });
const near = railNearMask(rails);
const snap = (v) => Math.round(v / HOME_RULES.grid) * HOME_RULES.grid;
const cellsOf = (r) => { const out = []; for (let tz = Math.floor(r.z0 + HZ); tz <= Math.ceil(r.z1 + HZ) - 1; tz++) for (let tx = Math.floor(r.x0 + HX); tx <= Math.ceil(r.x1 + HX) - 1; tx++) out.push(tz * NX + tx); return out; };

test('the tram line is in the buildable map: no home on any rail sample, in any rotation', () => {
  assert.ok(rails.length > 500, 'tram samples');
  for (const s of rails.filter((_, i) => i % 5 === 0)) for (let rot = 0; rot < 4; rot++)
    assert.ok(homeSpotError(mask, snap(s.x), snap(s.z), rot), `(${s.x}, ${s.z}) rot ${rot}`);
  for (const s of rails) assert.equal(at(s.x, s.z), 0, 'rail cell');
});

test('a home whose centre is clear but whose footprint only partly reaches the rail is refused', () => {
  let found = null;
  for (let i = 0; i < rails.length && !found; i += 3) for (let d = 3; d <= 7 && !found; d += 0.5) for (const side of [-1, 1]) {
    const s = rails[i], x = snap(s.x - s.tz * d * side), z = snap(s.z + s.tx * d * side);
    for (let rot = 0; rot < 4 && !found; rot++) {
      if (homeSpotError(noRail, x, z, rot)) continue; // 선로 말고도 막힌 곳은 빼고
      const cells = cellsOf(homeRect(x, z, rot)), centre = Math.floor(z + HZ) * NX + Math.floor(x + HX);
      if (!near[centre] && cells.some((k) => near[k])) found = { x, z, rot };
    }
  }
  assert.ok(found, 'a partial-overlap spot next to the rail exists');
  assert.equal(homeSpotError(mask, found.x, found.z, found.rot), 'NOT_BUILDABLE');
});

test('rotation matters: the same centre can be fine facing one way and on the rail facing another', () => {
  let found = null;
  for (let i = 0; i < rails.length && !found; i += 2) for (let d = 2; d <= 6 && !found; d += 0.5) for (const side of [-1, 1]) {
    const s = rails[i], x = snap(s.x - s.tz * d * side), z = snap(s.z + s.tx * d * side);
    const errs = [0, 1, 2, 3].map((rot) => homeSpotError(mask, x, z, rot));
    const plain = [0, 1, 2, 3].map((rot) => homeSpotError(noRail, x, z, rot));
    if (errs.some((e) => e === null) && errs.some((e, rot) => e && !plain[rot])) found = { x, z, errs };
  }
  assert.ok(found, 'a spot whose rotations differ because of the rail');
});

test('rail clearance is measured from the cell edge (HOME_RAIL_CLEAR) and clear land beside it stays buildable', () => {
  const s = rails[Math.floor(rails.length / 3)];
  const k = Math.floor(s.z + HZ) * NX + Math.floor(s.x + HX);
  assert.equal(near[k], 1);
  assert.ok(HOME_RAIL_CLEAR >= 2.4, 'track bed half width 1.1 + prop margin');
  let ok = 0; for (const v of mask) ok += v;
  let before = 0; for (const v of noRail) before += v;
  assert.ok(ok > 20000 && ok < before, `still plenty of land (${ok} of ${before})`);
});

test('obstacles people are blocked by (shared/home-obstacles.json) are in the server map too', () => {
  const obs = JSON.parse(readFileSync(new URL('../../shared/home-obstacles.json', import.meta.url), 'utf8'));
  assert.ok(obs.colliders.length > 50 && obs.points.length > 10, 're-bake with scripts/bake-home-obstacles.mjs');
  for (const o of [...obs.colliders, ...obs.points]) {
    const x = o[0] === 'r' ? (o[1] + o[3]) / 2 : o[1], z = o[0] === 'r' ? (o[2] + o[4]) / 2 : o[2];
    for (let rot = 0; rot < 4; rot++) assert.ok(homeSpotError(mask, snap(x), snap(z), rot), `${o.join(',')} rot ${rot}`);
  }
  const withoutObstacles = buildableMask(map, { ...homeBlockers(map), obstacles: { colliders: [], points: [] } });
  let diff = 0; for (let k = 0; k < mask.length; k++) diff += withoutObstacles[k] - mask[k];
  assert.ok(diff > 0, 'obstacles remove land');
});

test('map edge: a home hanging over the island edge is OUTSIDE in every rotation', () => {
  for (let rot = 0; rot < 4; rot++) {
    assert.equal(homeSpotError(mask, -HX + 1, 0, rot), 'OUTSIDE');
    assert.equal(homeSpotError(mask, 0, NZ - HZ - 1, rot), 'OUTSIDE');
  }
});

test('every baked agent home spot passes the same check people get (agents/data/homespots.json)', () => {
  const spots = JSON.parse(readFileSync(new URL('../../agents/data/homespots.json', import.meta.url), 'utf8')).spots;
  assert.ok(spots.length > 50, 're-bake with node agents/tools/bake-homespots.mjs');
  for (const sp of spots) assert.equal(homeSpotError(mask, sp.x, sp.z, sp.rot), null, `${sp.x},${sp.z},${sp.rot}`);
});
