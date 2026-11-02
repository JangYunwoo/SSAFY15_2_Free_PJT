import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
const { ITEMS, shopItemsOf } = await import('../src/data/catalog.js');
const { WALL_REACH, layerOf, wallGap, seatsOf, surfaceUnder, placedLayer, clashes } = await import('../src/game/furnitureMount.js');
const { layoutError } = await import('../src/game/placementRules.js');
const { DEMO_FURNITURE, FLOOR_LIMITS, placementError } = await import('../src/game/propertyDemo.js');
const { homeRoom } = await import('../src/game/homeSites.js');

const WALL = '벽걸이 가구는 벽에 붙여 걸어 주세요';
const OLD = ['sofa_mint', 'table_round', 'chair_wood', 'bed_pink', 'lamp_floor', 'shelf_book', 'plant_pot', 'rug_round',
  'tv_retro', 'piano', 'fridge', 'cushion'];

test('층: mount 없으면 바닥 · 행잉 테라리움은 벽 · 마크라메 화분은 천장', () => {
  assert.equal(layerOf(ITEMS.cream_sofa), 'floor');
  assert.equal(layerOf(ITEMS.hanging_terrarium), 'wall');
  assert.equal(layerOf(ITEMS.hanging_macrame_planter), 'ceiling');
  assert.equal(WALL_REACH, 0.6);
  assert.equal(wallGap(ITEMS.cream_sofa, 0, 0, 0, FLOOR_LIMITS), 0, '벽걸이가 아니면 틈을 안 봄');
});

test('벽걸이는 등(rot 0 = -z · 1 = -x · 2 = +z · 3 = +x) 이 벽에 닿아야 함 · 방 가운데는 안 됨', () => {
  const at = (x, z, rot, room = null) => placementError('hanging_terrarium', x, z, rot, [], room);
  // 1단계 바닥 끝 ±4.8 / ±3.8 · 1×1 이라 등 두께 0.5
  assert.equal(at(2, -3.3, 0), null);
  assert.equal(at(2, -2.7, 0), null, '틈 0.6 까지');
  assert.equal(at(2, -2.6, 0), WALL);
  assert.equal(at(-4.3, 0, 1), null); assert.equal(at(4.3, 0, 1), WALL);
  assert.equal(at(2, 3.3, 2), null); assert.equal(at(2, -3.3, 2), WALL);
  assert.equal(at(4.3, 0, 3), null); assert.equal(at(-4.3, 0, 3), WALL);
  for (let rot = 0; rot < 4; rot++) assert.equal(at(0, 0, rot), WALL, `rot ${rot}`);
  // 서버 가운데 범위(homeRoom) 로 좁혀도 네 벽 다 걸 수 있음
  const one = homeRoom(1, 0);
  assert.equal(at(2, one.minZ, 0, one), null);
  assert.equal(at(one.minX, 0, 1, one), null);
  assert.equal(at(2, one.maxZ, 2, one), null);
  assert.equal(at(one.maxX, 0, 3, one), null);
  // 넓힌 방은 그 방 바닥 끝이 벽
  const two = homeRoom(2, 0);
  assert.equal(at(2, two.minZ, 0, two), null);
  assert.equal(at(2, -3.2, 0, two), WALL, '바닥 끝 -4.4 에서 0.7 떨어짐');
});

test('같은 층끼리만 겹침: 바닥 가구 위에 벽걸이 · 천장걸이 OK · 벽걸이끼리는 안 됨 · 옷장 · 문 앞은 모든 층을 막음', () => {
  const sofa = { itemId: 'cream_sofa', x: 2, z: -3.3, rot: 0 };
  const hang = { itemId: 'hanging_terrarium', x: 2, z: -3.3, rot: 0 };
  const planter = { itemId: 'hanging_macrame_planter', x: 2, z: -3.3, rot: 0 };
  assert.equal(placementError(hang.itemId, hang.x, hang.z, 0, [sofa]), null);
  assert.equal(placementError(sofa.itemId, sofa.x, sofa.z, 0, [hang, planter]), null);
  assert.equal(placementError(planter.itemId, planter.x, planter.z, 0, [sofa, hang]), null);
  assert.equal(placementError(hang.itemId, 2.5, -3.3, 0, [hang]), '다른 가구와 겹쳐요');
  assert.equal(placementError(planter.itemId, 2.5, -3.3, 0, [planter]), '다른 가구와 겹쳐요');
  assert.equal(placementError('cream_sofa', 2.5, -3.3, 0, [sofa]), '다른 가구와 겹쳐요');
  assert.equal(placementError('hanging_terrarium', -3.5, -3.3, 0), '옷장과 겹쳐요');
  assert.equal(placementError('hanging_macrame_planter', 0, 3.0, 0), '출입 통로를 막을 수 없어요');
});

test('러그: 바닥 가구 아래로 들어가고 러그끼리도 겹쳐 깔 수 있음 · 창문은 벽걸이', () => {
  assert.equal(layerOf(ITEMS.cream_crochet_rug), 'rug');
  assert.equal(layerOf(ITEMS.white_lace_rug), 'rug');
  assert.equal(layerOf(ITEMS.sage_gingham_window), 'wall');
  assert.equal(clashes('rug', 'rug'), false);
  assert.equal(clashes('floor', 'floor'), true);
  assert.equal(clashes('rug', 'floor'), false);
  const round = { itemId: 'cream_crochet_rug', x: 0.5, z: -0.5, rot: 0 }, lace = { itemId: 'white_lace_rug', x: 1.5, z: 0, rot: 0 };
  const sofa = { itemId: 'cream_sofa', x: 0.5, z: -0.5, rot: 0 };
  assert.equal(placementError(sofa.itemId, sofa.x, sofa.z, 0, [round, lace]), null, '소파를 러그 위에');
  assert.equal(placementError(lace.itemId, lace.x, lace.z, 0, [round, sofa]), null, '러그 위에 러그');
  assert.equal(placementError(round.itemId, 0, 2.0, 0, []), '출입 통로를 막을 수 없어요', '문 앞은 러그도 막음');
  // 예전 방 판정(placementRules)도 같은 규칙
  assert.equal(layoutError([round, lace, sofa]), null);
  assert.equal(layoutError([sofa, { ...sofa, x: 1 }]), '다른 가구나 옷장·출입구와 겹쳐요.');
  // 창문 두 개를 같은 벽 자리에 겹쳐 걸 수는 없음
  const win = { itemId: 'sage_gingham_window', x: 0, z: -3.1, rot: 0 };
  assert.equal(placementError(win.itemId, win.x, win.z, 0, [sofa]), null);
  assert.equal(placementError(win.itemId, 1, -3.1, 0, [win]), '다른 가구와 겹쳐요');
});

test('앉는 자리: 크림 소파 두 자리는 rot 만큼 같이 돌아감', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
  const r0 = seatsOf(ITEMS.cream_sofa, 1, 2, 0);
  assert.equal(r0.length, 2);
  near(r0[0].x, 0.58); near(r0[0].z, 2.06); near(r0[1].x, 1.42); near(r0[1].z, 2.06);
  assert.equal(r0[0].yaw, 0); assert.equal(r0[0].seatH, 0.4);
  const r1 = seatsOf(ITEMS.cream_sofa, 1, 2, 1); // 돌리면 소파가 z 로 길어짐 → 두 자리도 z 로 벌어짐
  near(r1[0].x, 1.06); near(r1[0].z, 2.42); near(r1[1].x, 1.06); near(r1[1].z, 1.58);
  near(r1[0].yaw, Math.PI / 2);
  assert.deepEqual(seatsOf(ITEMS.white_toilet, 0, 0, 0), []);
  // 1차 5종 + 2차 원목 철제 사이드 스툴 · 원목 동그라미 스툴 · 화이트 코너 · 1인 소파
  const sittable = shopItemsOf('furniture').filter((f) => seatsOf(f, 0, 0, 0).length).map((f) => f.id).sort();
  assert.deepEqual(sittable, ['birch_stump_stool', 'cream_round_l_sofa', 'cream_sofa', 'iron_wood_bench', 'log_armchair', 'pink_shell_chair',
    'sunflower_floor_cushion', 'white_button_bench', 'white_corner_sofa', 'white_single_sofa', 'wood_iron_side_stool', 'wood_round_stool']);
  for (const id of sittable) assert.equal(ITEMS[id].seatH, id === 'sunflower_floor_cushion' ? 0.15 : 0.4, id); // 해바라기 방석만 바닥에 낮게
  assert.equal(seatsOf(ITEMS.cream_round_l_sofa, 0, 0, 0).length, 4); // L자 소파: 긴 쪽 셋 + 꺾인 쪽 하나
});

test('가구 목록: 가구점 94종 (1차 25 · 2차 40 · 3차 29) + 창문 · 러그 3종 · 예전 가구 없음 · 바닥에 깔리는(flat) 건 흩어진 종이뿐', () => {
  const ids = DEMO_FURNITURE.map((f) => f.id);
  assert.equal(ids.length, 97);
  assert.deepEqual(ids, shopItemsOf('furniture').map((f) => f.id));
  for (const id of OLD) { assert.ok(!ids.includes(id), id); assert.equal(ITEMS[id], undefined, id); }
  assert.deepEqual(shopItemsOf('furniture').filter((f) => f.flat).map((f) => f.id), ['scattered_papers']);
  const twoByOne = shopItemsOf('furniture').filter((f) => f.size[0] === 2 && f.size[1] === 1).map((f) => f.id).sort();
  assert.deepEqual(twoByOne, ['bonsai_display_table', 'cream_sofa', 'darkwood_wardrobe', 'iron_wood_bench', 'log_wall_shelf', 'pink_gas_range',
    'pink_kitchen_island', 'pink_panel_dining_table', 'sage_gingham_window', 'side_by_side_fridge', 'star_garland', 'white_office_desk', 'white_pink_kitchen_cabinet',
    'white_range_hood', 'white_system_kitchen', 'wood_iron_low_table', 'wood_iron_tv_stand', 'wood_oval_low_table', 'wood_sunbed']);
  assert.deepEqual(ITEMS.cream_round_l_sofa.size, [3, 2]); assert.deepEqual(ITEMS.wood_long_console.size, [3, 1]);
  const mounted = (m) => shopItemsOf('furniture').filter((f) => f.mount === m).map((f) => f.id).sort();
  assert.deepEqual(mounted('ceiling'), ['hanging_macrame_planter', 'white_crescent_lamp', 'yellow_crescent_lamp']);
  assert.deepEqual(mounted('wall'), ['dried_flower_swag', 'hanging_terrarium', 'kitchen_wall_rail', 'sage_gingham_window', 'star_garland', 'towel_rack', 'wall_shower',
    'white_range_hood', 'white_wire_wall_shelf', 'wood_book_wall_shelf']);
});

// 2차 사진에도 있던 1차 가구 6종은 다시 등록하지 않음: 두 목록에 한 번씩만 · 이름도 겹치지 않음
test('재사용 가구 6종은 중복 등록되지 않음', () => {
  const custom = JSON.parse(readFileSync(new URL('../../shared/customization.json', import.meta.url), 'utf8')).items.filter((it) => it.slot === 'furniture');
  const shop = shopItemsOf('furniture');
  for (const list of [shop, custom]) {
    assert.equal(new Set(list.map((f) => f.id)).size, list.length);
    assert.equal(new Set(list.map((f) => f.name)).size, list.length);
  }
  for (const id of ['lily_flower_stand', 'hanging_terrarium', 'cherry_blossom_vase', 'iron_wood_bench', 'wood_iron_wagon', 'wood_iron_drawers']) {
    assert.equal(shop.filter((f) => f.id === id).length, 1, id);
    assert.equal(custom.filter((f) => f.id === id).length, 1, id);
  }
});

test('png 가 있는 가구는 public/textures/furniture/<png>.png 그림이 있음', () => {
  const custom = JSON.parse(readFileSync(new URL('../../shared/customization.json', import.meta.url), 'utf8'));
  const sameInCustomization = new Map((custom.items || []).filter((it) => it.slot === 'furniture').map((it) => [it.id, it.png]));
  const missing = [];
  for (const f of Object.values(ITEMS).filter((it) => it.kind === 'furniture' && it.png)) {
    if (!existsSync(new URL(`../public/textures/furniture/${f.png}.png`, import.meta.url))) missing.push(f.png);
    if (sameInCustomization.size) assert.equal(sameInCustomization.get(f.id), f.png, `customization.json ${f.id}`);
  }
  assert.deepEqual(missing, []);
});

// 올려놓기: 소품(tabletop)의 칸이 받침 가구(surface) 칸 안에 다 들어가면 받침 위 층 · 같은 받침 위 소품끼리만 겹침을 봄
test('올려놓기: 받침 위 소품은 받침과 겹쳐도 되고 소품끼리는 안 됨 · 받침 밖으로 걸치면 바닥 가구', () => {
  const surfaces = shopItemsOf('furniture').filter((f) => f.surface).map((f) => f.id).sort();
  assert.deepEqual(surfaces, ['pink_kitchen_island', 'pink_panel_dining_table', 'white_dish_shelf', 'white_office_desk', 'white_pink_kitchen_cabinet',
    'white_system_kitchen', 'wood_iron_drawers', 'wood_iron_low_table', 'wood_iron_wagon', 'wood_long_console', 'wood_oval_low_table', 'wood_round_side_table']);
  const tabletop = shopItemsOf('furniture').filter((f) => f.tabletop).map((f) => f.id).sort();
  assert.deepEqual(tabletop, ['carrot_cake', 'pink_electric_kettle', 'pink_microwave', 'pink_rice_cooker', 'pressed_flower_frame', 'reed_diffuser',
    'sheep_mood_lamp', 'strawberry_tart_stand', 'tea_tray_set', 'wood_lantern', 'yellow_flower_branch_vase']);
  for (const id of tabletop) assert.ok(!ITEMS[id].surface && !ITEMS[id].mount, id);
  const itemOf = (id) => ITEMS[id], room = homeRoom(1, 0);
  const console3 = { itemId: 'wood_long_console', x: 0, z: -3.1, rot: 0 }; // 칸 -1.5..1.5 × -3.6..-2.6
  assert.equal(surfaceUnder(ITEMS.sheep_mood_lamp, 0, -3.1, 0, [console3], itemOf).it.id, 'wood_long_console');
  assert.equal(placedLayer(ITEMS.sheep_mood_lamp, 1, -3.1, 0, [console3], itemOf), 'top');
  assert.equal(placedLayer(ITEMS.sheep_mood_lamp, 1.5, -3.1, 0, [console3], itemOf), 'floor'); // 반 칸 걸침 → 바닥
  assert.equal(placedLayer(ITEMS.oak_barrel, 0, -3.1, 0, [console3], itemOf), 'floor'); // 소품이 아니면 못 올림
  assert.equal(surfaceUnder(ITEMS.sheep_mood_lamp, 0, -3.1, 0, [{ ...console3, itemId: 'cream_sofa' }], itemOf), null); // 받침이 아님
  // 서버와 같은 판정 (propertyDemo.placementError)
  assert.equal(placementError('sheep_mood_lamp', 0, -3.1, 0, [console3], room), null);
  assert.equal(placementError('reed_diffuser', 1, -3.1, 0, [console3, { itemId: 'sheep_mood_lamp', x: 0, z: -3.1, rot: 0 }], room), null);
  assert.equal(placementError('reed_diffuser', 0, -3.1, 0, [console3, { itemId: 'sheep_mood_lamp', x: 0, z: -3.1, rot: 0 }], room), '다른 가구와 겹쳐요');
  assert.equal(placementError('sheep_mood_lamp', 1.5, -3.1, 0, [console3], room), '다른 가구와 겹쳐요');
  assert.equal(placementError('oak_barrel', 0, -3.1, 0, [console3], room), '다른 가구와 겹쳐요');
  // 놓는 순서와 상관없음: 소품을 먼저 놓고 받침을 그 자리에 놓아도 됨 · 소품이 바닥에 있던 자리에 받침 아닌 가구는 안 됨
  assert.equal(placementError('wood_long_console', 0, -3.1, 0, [{ itemId: 'sheep_mood_lamp', x: 0, z: -3.1, rot: 0 }], room), null);
  assert.equal(placementError('cream_sofa', 0, -3.1, 0, [{ itemId: 'sheep_mood_lamp', x: 0, z: -3.1, rot: 0 }], room), '다른 가구와 겹쳐요');
  // 예전 내 집 (반 칸 격자 · layoutError): 받침 위 소품 둘은 다른 칸 · 같은 칸이면 겹침
  const c = { itemId: 'wood_long_console', x: 0, z: -3, rot: 0 }, lamp = { itemId: 'sheep_mood_lamp', x: -1, z: -3, rot: 0 };
  assert.equal(layoutError([lamp, c, { itemId: 'tea_tray_set', x: 0, z: -3, rot: 0 }]), null);
  assert.equal(layoutError([lamp, c, { ...lamp, itemId: 'tea_tray_set' }]), '다른 가구나 옷장·출입구와 겹쳐요.');
  // 돌린 받침: 콘솔을 세로(rot 1)로 두면 칸도 세로 · 소품은 그 안이어야 함
  const side = { itemId: 'wood_long_console', x: 0, z: 0, rot: 1 };
  assert.equal(placedLayer(ITEMS.carrot_cake, 0, 1, 0, [side], itemOf), 'top');
  assert.equal(placedLayer(ITEMS.carrot_cake, 1, 0, 0, [side], itemOf), 'floor');
});
