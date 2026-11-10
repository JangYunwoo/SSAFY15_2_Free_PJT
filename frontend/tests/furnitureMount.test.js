import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
const { ITEMS, shopItemsOf, soldAt } = await import('../src/data/catalog.js');
const { WALL_REACH, layerOf, wallGap, seatsOf, surfaceUnder, placedLayer, clashes, levelsOf } = await import('../src/game/furnitureMount.js');
const { layoutError } = await import('../src/game/placementRules.js');
const { DEMO_FURNITURE, FLOOR_LIMITS, placementError, fitShelf, findFreePlacement, movePlacement } = await import('../src/game/propertyDemo.js');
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
  assert.deepEqual(sittable, ['beige_fabric_sofa_1', 'beige_fabric_sofa_2', 'birch_stump_stool', 'cream_mushroom_stool', 'cream_round_l_sofa', 'cream_sofa', 'gingham_bar_stool',
    'gingham_cushion', 'gingham_cushion_stack', 'green_button_stool', 'iron_wood_bench', 'log_armchair', 'pink_shell_chair', 'sunflower_floor_cushion',
    'white_button_bench', 'white_corner_sofa', 'white_dining_chair', 'white_single_sofa', 'white_windsor_chair', 'wood_iron_side_stool',
    'wood_round_stool']);
  const low = { sunflower_floor_cushion: 0.15, gingham_cushion: 0.15, gingham_cushion_stack: 0.38 }; // 방석은 바닥에 낮게 · 방석 탑은 세 장 높이
  for (const id of sittable) assert.equal(ITEMS[id].seatH, low[id] ?? 0.4, id);
  assert.equal(seatsOf(ITEMS.cream_round_l_sofa, 0, 0, 0).length, 4); // L자 소파: 긴 쪽 셋 + 꺾인 쪽 하나
});

test('가구 목록: 가구점 191종 (수족관 3 · 1차 25 · 2차 40 · 3차 29 · 4차 23 · 러그 4종 · 5차 33 · 6차 23 · 통나무 침대 이불 무늬 11) · 창문 5종은 홈데코 · 예전 가구 없음 · 바닥에 깔리는(flat) 건 흩어진 종이 · 가죽 슬리퍼 · 털 슬리퍼', () => {
  const ids = DEMO_FURNITURE.map((f) => f.id);
  assert.equal(ids.length, 191);
  // 창문은 논현 홈데코에서 팖: 가구점 목록에는 없고 벽걸이 가구 그대로 (보관함 · 배치는 다른 가구와 같음)
  assert.deepEqual(soldAt('homedecor').map((f) => f.id), ['sage_gingham_window', 'red_gingham_window', 'lace_cafe_window', 'white_frame_window', 'cream_curtain_rail_window']);
  for (const f of soldAt('homedecor')) { assert.ok(!ids.includes(f.id), f.id); assert.equal(f.kind, 'furniture'); assert.equal(f.mount, 'wall'); }
  assert.deepEqual(ids, shopItemsOf('furniture').map((f) => f.id));
  for (const id of OLD) { assert.ok(!ids.includes(id), id); assert.equal(ITEMS[id], undefined, id); }
  assert.deepEqual(shopItemsOf('furniture').filter((f) => f.flat).map((f) => f.id), ['scattered_papers', 'leather_slippers', 'white_fur_slippers']);
  const twoByOne = shopItemsOf('furniture').filter((f) => f.size[0] === 2 && f.size[1] === 1).map((f) => f.id).sort();
  assert.deepEqual(twoByOne, ['antique_chest', 'aquarium_medium', 'beige_fabric_sofa_2', 'bonsai_display_table', 'cream_sofa', 'darkwood_wardrobe', 'dried_flower_clip_garland', 'iron_wood_bench',
    'log_wall_shelf', 'pink_brick_fireplace', 'pink_gas_range', 'pink_kitchen_island', 'pink_panel_dining_table', 'side_by_side_fridge', 'star_garland',
    'white_cloth_tv_stand', 'white_coffee_table', 'white_dining_table', 'white_office_desk', 'white_pink_kitchen_cabinet', 'white_range_hood',
    'white_system_kitchen', 'whitewash_oval_table', 'wood_iron_low_table', 'wood_iron_tv_stand', 'wood_oval_low_table', 'wood_sunbed', 'wood_wall_hutch',
    'wood_white_dining_table', 'wood_white_kitchen_island', 'wood_white_sink', 'wood_writing_desk']);
  assert.deepEqual(ITEMS.cream_round_l_sofa.size, [3, 2]); assert.deepEqual(ITEMS.wood_long_console.size, [3, 1]);
  assert.deepEqual(ITEMS.log_bed_sage_floral.size, [2, 3]); // 통나무 침대: 가로 2 · 깊이 3
  const mounted = (m) => shopItemsOf('furniture').filter((f) => f.mount === m).map((f) => f.id).sort();
  assert.deepEqual(mounted('rug'), ['autumn_leaf_rug', 'beige_doily_rug', 'cream_crochet_rug', 'cream_plain_rug', 'olive_knit_round_rug', 'smile_green_round_rug', 'white_lace_rug']);
  assert.deepEqual(mounted('ceiling'), ['hanging_macrame_planter', 'silver_pendant_lamp', 'white_crescent_lamp', 'wood_bird_mobile', 'wood_ring_pendant', 'yellow_crescent_lamp']);
  assert.deepEqual(mounted('wall'), ['color_poster_frame', 'cuckoo_clock', 'dried_flower_clip_garland', 'dried_flower_swag', 'hanging_terrarium', 'kitchen_wall_rail', 'macrame_tapestry',
    'pinecone_garland', 'star_garland', 'towel_rack', 'wall_cleaning_rack', 'wall_sconce_frill', 'wall_shower', 'wall_straw_hat', 'watercolor_frame',
    'white_radiator', 'white_range_hood', 'white_rose_swag', 'white_wall_switch', 'white_wire_wall_shelf', 'wood_book_wall_shelf']);
});

// 2차 사진에도 있던 1차 가구 6종 · 4차 사진의 수건 라탄 바구니(1차 라탄 바구니) · 5차 사진의 알람시계 · 벽등 · 별 가랜드 · 6차 사진의 베이지 2인 소파 · 커피잔 · 깅엄 방석 탑 · 청소도구 걸이 · 드럼 세탁기는 다시 등록하지 않음
//  두 목록에 한 번씩만 · 이름도 겹치지 않음 · 5차 베이지 책 더미는 책 더미 모형에 색만 바꿈
test('재사용 가구는 중복 등록되지 않음', () => {
  const custom = JSON.parse(readFileSync(new URL('../../shared/customization.json', import.meta.url), 'utf8')).items.filter((it) => it.slot === 'furniture');
  const shop = shopItemsOf('furniture');
  for (const list of [shop, custom]) {
    assert.equal(new Set(list.map((f) => f.id)).size, list.length);
    assert.equal(new Set(list.map((f) => f.name)).size, list.length);
  }
  for (const id of ['lily_flower_stand', 'hanging_terrarium', 'cherry_blossom_vase', 'iron_wood_bench', 'wood_iron_wagon', 'wood_iron_drawers', 'rattan_basket',
    'classic_alarm_clock', 'wall_sconce_frill', 'star_garland',
    'beige_fabric_sofa_2', 'coffee_cup', 'gingham_cushion_stack', 'wall_cleaning_rack', 'drum_washer']) {
    assert.equal(shop.filter((f) => f.id === id).length, 1, id);
    assert.equal(custom.filter((f) => f.id === id).length, 1, id);
  }
  assert.equal(ITEMS.beige_book_pile.style, 'book_pile');
  assert.notDeepEqual(ITEMS.beige_book_pile.colors, ITEMS.book_pile.colors);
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
  assert.deepEqual(surfaces, ['antique_chest', 'drum_washer', 'gingham_cushion_stack', 'green_button_stool', 'pink_brick_fireplace', 'pink_kitchen_island',
    'pink_panel_dining_table', 'rattan_round_side_table', 'white_cloth_tv_stand', 'white_coffee_table', 'white_country_cupboard', 'white_deco_cupboard',
    'white_dining_table', 'white_dish_shelf', 'white_drawer_nightstand', 'white_mini_fridge', 'white_office_desk', 'white_pink_kitchen_cabinet',
    'white_system_kitchen', 'whitewash_oval_table', 'wood_iron_drawers', 'wood_iron_low_table', 'wood_iron_wagon', 'wood_long_console',
    'wood_oval_low_table', 'wood_round_side_table', 'wood_wall_hutch', 'wood_white_dining_table', 'wood_white_kitchen_island', 'wood_white_sink',
    'wood_writing_desk']);
  const tabletop = shopItemsOf('furniture').filter((f) => f.tabletop).map((f) => f.id).sort();
  assert.deepEqual(tabletop, ['beige_book_pile', 'carrot_cake', 'classic_alarm_clock', 'coffee_cup', 'cookie_bowl', 'daisy_mini_vase', 'flower_enamel_pot', 'frog_cake',
    'glass_storage_jar', 'ink_and_letter', 'lily_vase', 'milk_tea_glass', 'mini_wood_trees', 'olive_folded_clothes', 'open_picture_book',
    'pattern_paper_shopping_bag', 'photo_frame', 'picnic_basket', 'pink_electric_kettle', 'pink_microwave', 'pink_rice_cooker', 'pressed_flower_frame',
    'pudding_cake_stand', 'rattan_handbag', 'reed_diffuser', 'sage_dial_phone', 'sage_storage_canisters', 'scrapbook', 'sheep_mood_lamp',
    'strawberry_tart_stand', 'tea_tray_set', 'wheat_bouquet', 'white_bird_figurine', 'white_flat_tv', 'white_toaster', 'wood_lantern', 'wood_table_lamp',
    'yellow_flower_branch_vase']);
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

// 선반장 (shelves): 윗면 + 위 선반 단마다 층이 따로 · 단은 받침에 있는 단까지 · 단이 하나뿐인 받침은 늘 윗면
test('여러 단 올려놓기: 선반장 단마다 따로 겹침을 봄 · 빈 단 고르기 · 고른 단 지키며 옮기기', () => {
  assert.deepEqual(levelsOf(ITEMS.wood_wall_hutch), [0.75, 1.3, 1.8]);
  assert.deepEqual(levelsOf(ITEMS.wood_long_console), [0.72]);
  assert.deepEqual(shopItemsOf('furniture').filter((f) => f.shelves).map((f) => f.id), ['wood_wall_hutch']);
  const itemOf = (id) => ITEMS[id], room = homeRoom(1, 0);
  const hutch = { itemId: 'wood_wall_hutch', x: 0, z: -2.6, rot: 0 }; // 칸 -1..1 × -3.1..-2.1
  const on = surfaceUnder(ITEMS.classic_alarm_clock, 0.5, -2.6, 0, [hutch], itemOf, 2);
  assert.deepEqual([on.shelf, on.y, on.shelves], [2, 1.8, 3]);
  assert.equal(surfaceUnder(ITEMS.classic_alarm_clock, 0.5, -2.6, 0, [hutch], itemOf, 7).shelf, 2, '없는 단 → 가장 위 단');
  assert.equal(surfaceUnder(ITEMS.coffee_cup, 0, -2.6, 0, [{ itemId: 'wood_long_console', x: 0, z: -2.6, rot: 0 }], itemOf, 2).y, 0.72, '선반 없는 받침은 윗면');
  assert.equal(placedLayer(ITEMS.classic_alarm_clock, 0.5, -2.6, 0, [hutch], itemOf), 'top');
  assert.equal(placedLayer(ITEMS.classic_alarm_clock, 0.5, -2.6, 0, [hutch], itemOf, 1), 'top1');
  // 같은 자리라도 다른 단이면 겹쳐도 됨 · 같은 단이면 겹침
  const clock = { itemId: 'classic_alarm_clock', x: 0.5, z: -2.6, rot: 0 }, bird = { itemId: 'white_bird_figurine', x: 0.5, z: -2.6, rot: 0, shelf: 1 };
  assert.equal(placementError('coffee_cup', 0.5, -2.6, 0, [hutch, clock], room, 2), null);
  assert.equal(placementError('coffee_cup', 0.5, -2.6, 0, [hutch, clock], room, 0), '다른 가구와 겹쳐요');
  assert.equal(placementError('coffee_cup', 0.5, -2.6, 0, [hutch, clock, bird], room, 1), '다른 가구와 겹쳐요');
  // 예전 내 집 (반 칸 격자 · layoutError) 도 단마다 따로
  const old = [hutch, clock, bird].map((h) => ({ ...h, z: -2.5 }));
  assert.equal(layoutError(old), null);
  assert.equal(layoutError([...old, { ...bird, z: -2.5, itemId: 'coffee_cup' }]), '다른 가구나 옷장·출입구와 겹쳐요.');
  // 빈 단 고르기: 고른 단이 차 있으면 가장 낮은 빈 단 · 다 차면 -1
  assert.equal(fitShelf('coffee_cup', 0.5, -2.6, 0, [hutch, clock], room, 0), 1);
  assert.equal(fitShelf('coffee_cup', 0.5, -2.6, 0, [hutch, clock], room, 2), 2);
  assert.equal(fitShelf('coffee_cup', 0.5, -2.6, 0, [hutch, clock, bird, { ...bird, shelf: 2 }], room, 0), -1);
  assert.deepEqual(findFreePlacement('coffee_cup', 0.5, -2.6, 0, [hutch, clock], room), { x: 0.5, z: -2.6, shelf: 1 });
  // 옮기기: 선반 위에서는 고른 단 그대로
  assert.deepEqual(movePlacement('coffee_cup', -0.5, -2.6, 0, 0.5, 0, [hutch], room, 2), { x: 0, z: -2.6, shelf: 2 });
});

// 한 걸음씩 옮기면 반쯤 걸친 자리는 받침과 겹침 → 받침 가장자리에서 건너뜀 (WASD 로도 올리고 내릴 수 있음)
test('올려놓기: WASD 로 받침 위로 올라가고 받침 밖으로 내려옴', () => {
  const room = homeRoom(1, 0), c = [{ itemId: 'wood_long_console', x: 0, z: -2.6, rot: 0 }]; // 칸 -1.5..1.5
  const walk = (x, dx, n, id = 'sheep_mood_lamp') => { let p = { x, z: -2.6 }; for (let i = 0; i < n; i++) p = movePlacement(id, p.x, p.z, 0, dx, 0, c, room); return p.x; };
  assert.ok(walk(2.5, -0.06, 12) <= 1.0 + 1e-9, '바닥 → 콘솔 위');
  assert.ok(walk(0, 0.06, 20) >= 1.95 - 1e-9, '콘솔 위 → 바닥');
  assert.ok(walk(2.5, -0.06, 30, 'oak_barrel') >= 1.95 - 1e-9, '소품이 아니면 그대로 막힘');
});

// 통나무 침대 이불 무늬 11종: 같은 모형 (bedroom.js 가 QUILT_PATTERNS 마다 log_bed_<무늬> 를 등록) · 크기 · 값 · 나무색 · 시트색 · 무늬 (log_bed_<무늬>) 와 이불 색만 다름
test('통나무 침대 무늬 시안 11종: 스트라이프 · 핀스트라이프 · 도트 · 깅엄 · 단색', async () => {
  const { QUILT_PATTERNS } = await import('../src/game/furnitureModels/quiltPatterns.js');
  const base = ITEMS.log_bed_sage_floral;
  const beds = shopItemsOf('furniture').filter((f) => f.id.startsWith('log_bed_') && f.id !== base.id);
  assert.equal(beds.length, 11);
  const styles = new Set();
  for (const f of beds) {
    const pattern = f.style.slice('log_bed_'.length);
    assert.ok(QUILT_PATTERNS.includes(pattern), f.id);
    assert.ok(f.id.startsWith(`${f.style}_`), f.id);
    assert.equal(f.category, 'bed'); assert.equal(f.price, base.price); assert.deepEqual(f.size, base.size);
    assert.deepEqual(f.colors.slice(0, 4), base.colors.slice(0, 4), `${f.id} 나무색`);
    assert.equal(f.colors[9], base.colors[9], `${f.id} 시트색`);
    assert.notDeepEqual(f.colors.slice(4, 9), base.colors.slice(4, 9), `${f.id} 이불색`);
    styles.add(f.style);
  }
  assert.deepEqual([...styles].sort(), QUILT_PATTERNS.map((p) => `log_bed_${p}`).sort());
});
