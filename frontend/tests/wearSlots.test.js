import test from 'node:test';
import assert from 'node:assert/strict';
import CATALOG from '../../shared/customization.json' with { type: 'json' };

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, outfitOf } = await import('../src/game/character.js');
const { soft } = await import('../src/game/toon.js');
const { WEAR_SLOTS, BARE, wearPatch, CUSTOM_ITEMS, iconBase } = await import('../src/data/customization.js');

const SLOTS = WEAR_SLOTS.map(([s]) => s);
const wearables = CATALOG.items.filter((it) => SLOTS.includes(it.slot));
const look = (patch) => ({ ...defaultLook(), ...patch });

test('옷 부위: 상의 · 하의 · 한벌옷 · 니트 · 아우터 · 목 소품 · 모자 · 얼굴 · 등 소품 (기존 옷은 새 부위로)', () => {
  assert.deepEqual(SLOTS, ['top', 'bottom', 'belt', 'onepiece', 'knit', 'outer', 'stocking', 'socks', 'shoes', 'hat', 'faceAcc', 'faceDeco', 'neckAcc', 'bag', 'backAcc', 'handAcc']);
  const slot = (id) => CUSTOM_ITEMS[id].slot;
  assert.equal(slot('hoodie_yellow'), 'top');
  assert.equal(slot('stripe_navy'), 'top');
  assert.equal(slot('jacket_brown'), 'outer');
  for (const id of ['dress_pink', 'racing_suit']) assert.equal(slot(id), 'onepiece');
  assert.equal(slot('overalls_denim'), 'bottom', '청멜빵은 상의와 같이 입는 하의');
  // 새 아이템 19개 · 가격 · 부위
  const added = { tank_white: ['top', 1300], blouse_pintuck: ['top', 1500], shirt_white: ['top', 1400], skirt_h_black: ['bottom', 1500], slacks_black: ['bottom', 1600],
    padding_brown: ['outer', 1500], zipup_white_crop: ['outer', 480], zipup_pink: ['outer', 480], jacket_tailored_black: ['outer', 1200], suit_jacket_black: ['outer', 1200],
    ssafy_hood_blue: ['outer', 500], ssafy_hood_white: ['outer', 500], ssafy_hood_black: ['outer', 500], beanie_cat_beige: ['hat', 900], beanie_cat_stripe: ['hat', 900],
    beanie_bunny_pink: ['hat', 900], earring_silver_ring: ['faceAcc', 220], necklace_gold_chain: ['neckAcc', 3000], tie_black: ['neckAcc', 250] };
  assert.equal(Object.keys(added).length, 19);
  for (const [id, [s, price]] of Object.entries(added)) assert.deepEqual([CUSTOM_ITEMS[id]?.slot, CUSTOM_ITEMS[id]?.price], [s, price], id);
  assert.equal(new Set(CATALOG.items.map((it) => it.id)).size, CATALOG.items.length, '아이템 id 는 겹치지 않음');
});

test('한벌옷을 입으면 상의 · 하의를 벗고, 상의나 하의를 입으면 한벌옷을 벗음 (서버 CustomizationService 와 같은 규칙)', () => {
  assert.deepEqual(wearPatch('onepiece', 'dress_pink'), { onepiece: 'dress_pink', top: 'tee', bottom: 'pants' });
  assert.deepEqual(wearPatch('top', 'tank_white'), { top: 'tank_white', onepiece: 'none' });
  assert.deepEqual(wearPatch('bottom', 'skirt_h_black'), { bottom: 'skirt_h_black', onepiece: 'none' });
  assert.deepEqual(wearPatch('outer', 'padding_brown'), { outer: 'padding_brown' });
  assert.deepEqual(wearPatch('top', BARE.top), { top: 'tee' }, '기본 티셔츠로 벗을 때는 그 부위만');
});

test('겹쳐 입기: 한벌옷이 상의 · 하의 자리를 차지 · 없으면 기본 티셔츠 · 기본 청바지', () => {
  const plain = outfitOf(look({}));
  assert.equal(plain.top.style, 'tee'); assert.equal(plain.bottom.style, 'pants'); assert.equal(plain.onepiece, null);
  const layered = outfitOf(look({ top: 'tank_white', bottom: 'slacks_black', outer: 'padding_brown', neckAcc: 'necklace_gold_chain' }));
  assert.deepEqual([layered.top.id, layered.bottom.id, layered.outer.id, layered.neck.id], ['tank_white', 'slacks_black', 'padding_brown', 'necklace_gold_chain']);
  const dress = outfitOf(look({ onepiece: 'dress_pink', top: 'tank_white', bottom: 'slacks_black' }));
  assert.equal(dress.onepiece.id, 'dress_pink'); assert.equal(dress.top, null); assert.equal(dress.bottom, null);
  // 옛 저장 · 손님 상점 옷: top 에 든 원피스 · 재킷도 제 부위로 (재킷 속은 기본 티셔츠)
  assert.equal(outfitOf(look({ top: 'dress_lilac' })).onepiece.id, 'dress_lilac');
  // 손님 상점 청멜빵 (옛 저장: top 에 들어 있음) → 하의 · 상의는 기본 티셔츠
  const guestOveralls = outfitOf(look({ top: 'overalls_denim' }));
  assert.deepEqual([guestOveralls.bottom.id, guestOveralls.top.style, guestOveralls.onepiece], ['overalls_denim', 'tee', null]);
  const jacket = outfitOf(look({ top: 'jacket_brown' }));
  assert.equal(jacket.outer.id, 'jacket_brown'); assert.equal(jacket.top.style, 'tee');
  // 레이싱 NPC: top 에 슈트 + 사람마다 색
  assert.deepEqual(outfitOf(look({ top: 'racing_suit', topColors: ['#ff0000', '#000000'] })).onepiece.colors, ['#ff0000', '#000000']);
});

test('racing reward suit is a red, white and black non-shop one-piece', () => {
  const suit = CATALOG.items.find((item) => item.id === 'racing_suit');
  assert.deepEqual(suit.colors, ['#d71920', '#f7f7f2', '#17191d']);
  assert.equal(suit.slot, 'onepiece');
  assert.equal(suit.reward, true);
  assert.equal(suit.price, 0);
});

test('racing prestige gear renders black leather, team panels and a dark full-face helmet', () => {
  const rendered = (color) => `#${soft(color).getHexString()}`;
  const colorsOf = (avatar, part) => avatar.meshes
    .filter((mesh) => mesh.userData.part === part && mesh.material?.color)
    .map((mesh) => `#${mesh.material.color.getHexString()}`);
  const suit = colorsOf(new Avatar(look({ top: 'racing_suit' })), 'onepiece');
  assert.ok(suit.includes(rendered('#17191d')), 'matte black leather body');
  assert.ok(suit.includes(rendered('#d71920')), 'red team panels');
  assert.ok(suit.includes(rendered('#f7f7f2')), 'white piping and patches');

  const helmet = colorsOf(new Avatar(look({ hat: 'racing_helmet_gold' })), 'hat');
  assert.ok(helmet.includes(rendered('#101217')), 'dark helmet shell');
  assert.ok(helmet.includes(rendered('#f2c14e')), 'tier-colour livery');
  assert.ok(helmet.includes(rendered('#070a10')), 'smoked visor');
});

test('모든 옷 · 소품이 사람 · 동물 몸에 그려지고, 상점 아이콘이 찍을 그 부위 메시가 있음', () => {
  for (const type of ['human', 'cat']) for (const it of wearables) {
    const av = new Avatar(look({ type, ...iconBase(it), ...wearPatch(it.slot, it.id) }));
    assert.ok(av.meshes.some((m) => m.userData.part === it.slot), `${type} ${it.id}`);
  }
});

test('아우터를 입으면 윗옷 소매는 숨고 아우터 소매 · 민소매는 팔이 맨살', () => {
  const armParts = (av) => new Set(['armL', 'armR'].flatMap((j) => { const s = []; av.joints[j].traverse((o) => o.isMesh && s.push(o.userData.part)); return s; }));
  const shirt = armParts(new Avatar(look({ top: 'shirt_white' })));
  assert.ok(shirt.has('top'));
  const suit = armParts(new Avatar(look({ top: 'shirt_white', outer: 'suit_jacket_black' })));
  assert.ok(suit.has('outer')); assert.ok(!suit.has('top'));
  // 민소매: 팔에는 소매도 어깨 덮개도 없이 맨살 (어깨 위는 몸통 쪽 천이 덮음)
  const tank = armParts(new Avatar(look({ top: 'tank_white' })));
  assert.ok(!tank.has('top'), '민소매는 팔에 옷이 없음');
});

test('머리를 덮는 모자를 쓰면 양쪽 번 머리는 모자 속으로', () => {
  const buns = (av) => av.joints.head.children.filter((m) => m.isMesh && m.userData.part === 'body' && m.geometry.parameters?.widthSegments === 16 && m.position.y > 0).length;
  const bare = new Avatar(look({ hairStyle: 'buns' })), hat = new Avatar(look({ hairStyle: 'buns', hat: 'beanie_cat_beige' }));
  assert.ok(buns(bare) > buns(hat));
});

test('기존 헤어 13종은 3D 표면 그리기에 사용할 연속 UV를 가진다', () => {
  for (const hairStyle of ['short', 'bob', 'long', 'ponytail', 'buns', 'curly', 'buzz', 'bubble', 'wavy', 'wavyFull', 'longStraight', 'rollcurl', 'bowlcut', 'twintail', 'braidtwin', 'pomade']) {
    const avatar = new Avatar(look({ hairStyle }));
    const surface = avatar.meshes.find((mesh) => mesh.userData.hairPaint);
    assert.ok(surface, `${hairStyle}: paint surface`);
    assert.equal(surface.geometry.attributes.uv?.count, surface.geometry.attributes.position.count, `${hairStyle}: uv`);
  }
});

test('바가지 단발: 미용실 300벨 헤어 (다른 헤어와 같은 가격) · 서버 머리 모양 목록에 있음 · 광택 결 그림이 머리색을 따라감', async () => {
  const { default: SHARED } = await import('../../shared/items.json', { with: { type: 'json' } });
  const item = CUSTOM_ITEMS.hair_bowlcut;
  assert.deepEqual([item?.slot, item?.price, item?.patch], ['hairItem', 300, { hairStyle: 'bowlcut' }]);
  assert.deepEqual([...new Set(CATALOG.items.filter((it) => it.kind === 'hair').map((it) => it.price))], [300], '헤어살롱 헤어는 모두 같은 가격');
  assert.equal(wearPatch('hairItem', 'hair_bowlcut').hairStyle, 'bowlcut');
  assert.ok(SHARED.hairStyles.some((s) => s.id === 'bowlcut'), '서버 validHairStyle 목록');
  assert.ok(SHARED.hairColors.includes('#1c1c21'), '블랙 머리색');
  const shell = (patch) => new Avatar(look({ hair: '#1c1c21', ...patch })).meshes.find((m) => m.userData.hairPaint).material;
  const black = shell({ hairStyle: 'bowlcut' });
  assert.ok(black.map, '결 그림');
  assert.notEqual(black, shell({ hairStyle: 'bowlcut', hair: '#e3b456' }), '머리색마다 다시 그림');
  assert.notEqual(black, shell({ hairStyle: 'bubble' }), '곧은 결과 다른 광택 결');
});

test('피팅룸: 다른 부위는 겹쳐 입고 같은 부위는 바꿔 입음 · 한벌옷을 벗으면 벗겨졌던 상의가 돌아옴', async () => {
  const { fittingOutfit } = await import('../src/data/customization.js');
  const five = fittingOutfit(['tank_white', 'slacks_black', 'padding_brown', 'beanie_cat_beige', 'necklace_gold_chain']);
  assert.deepEqual(five, { top: 'tank_white', bottom: 'slacks_black', outer: 'padding_brown', hat: 'beanie_cat_beige', neckAcc: 'necklace_gold_chain', onepiece: 'none' });
  assert.equal(fittingOutfit(['tank_white', 'shirt_white']).top, 'shirt_white', '같은 부위는 나중 것');
  const dress = fittingOutfit(['tank_white', 'skirt_h_black', 'dress_pink']);
  assert.deepEqual([dress.onepiece, dress.top, dress.bottom], ['dress_pink', 'tee', 'pants'], '한벌옷이 상의 · 하의를 벗김');
  assert.deepEqual([fittingOutfit(['tank_white', 'skirt_h_black']).top, fittingOutfit(['tank_white', 'skirt_h_black']).onepiece], ['tank_white', 'none']);
});

test('거울 보며 끌면 캐릭터가 돌고, 놓으면 부드럽게 멈추고, 정면 버튼은 가장 가까운 앞으로', async () => {
  const { spinMirror, releaseMirror, faceFront, stepMirror } = await import('../src/game/mirrorSpin.js');
  const m = { yaw: 0, spin: 0, held: false };
  spinMirror(m, 100, 0.05);
  assert.ok(m.yaw > 1 && m.held && m.spin > 0);
  const held = m.yaw; stepMirror(m, 0.1); assert.equal(m.yaw, held, '끄는 동안은 손만 따라감');
  releaseMirror(m, false); stepMirror(m, 0.1); assert.ok(m.yaw > held, '휙 밀고 놓으면 조금 더 돎');
  for (let i = 0; i < 300; i++) stepMirror(m, 1 / 60);
  assert.equal(m.spin, 0, '부드럽게 멈춤');
  spinMirror(m, -50, 0.05); releaseMirror(m, true); assert.equal(m.spin, 0, '멈췄다 놓으면 그 자리');
  m.yaw = Math.PI * 2 * 3 + 0.4; faceFront(m); assert.equal(m.yaw, Math.PI * 2 * 3);
});

test('모자를 쓰면 모자 아랫선 위 머리카락은 모자 안쪽에 들어가 밴드를 뚫지 않음 (모든 모자 × 모든 머리 모양)', async () => {
  const THREE = await import('three');
  const { HAT_FIT } = await import('../src/game/character.js');
  const { ITEMS } = await import('../src/data/catalog.js');
  const hats = [...new Set([...Object.values(CUSTOM_ITEMS), ...Object.values(ITEMS)].filter((it) => HAT_FIT[it.style]).map((it) => it.id))];
  assert.ok(hats.length >= 7);
  const v = new THREE.Vector3();
  for (const hat of hats) for (const hairStyle of ['short', 'bob', 'long', 'ponytail', 'buns', 'curly', 'buzz', 'bubble', 'wavy', 'wavyFull', 'longStraight', 'rollcurl', 'bowlcut', 'twintail', 'braidtwin', 'pomade']) {
    const av = new Avatar(look({ hat, hairStyle }));
    av.root.updateMatrixWorld(true);
    const fit = HAT_FIT[(CUSTOM_ITEMS[hat] || ITEMS[hat]).style], inv = av.hatRoot.matrixWorld.clone().invert();
    let worst = -Infinity;
    for (const m of av.joints.head.children) {
      if (!m.isMesh || m.userData.part !== 'body' || m.geometry.attributes.position.count < 500) continue; // 머리카락 껍질
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
        if (v.y >= fit.cut) worst = Math.max(worst, Math.hypot(v.x, v.z - fit.cz) - fit.r(v.y));
      }
    }
    assert.ok(worst <= 0.01, `${hat} + ${hairStyle}: 모자 밖으로 ${worst.toFixed(2)}`);
  }
});

test('새 부위(스타킹 · 양말 · 신발 · 가방)와 새 아이템 17개 · 가격', () => {
  const added = { tee_egennam: ['top', 1400], tee_404: ['top', 1400], halter_ultramarine: ['top', 1500], cami_ivory_red: ['top', 1400], halter_pinkstripe: ['top', 1400],
    tee_mint_layered: ['top', 1600], jeans_light: ['bottom', 1500], skirt_denim_flare: ['bottom', 1600], stocking_red: ['stocking', 200], stocking_dot: ['stocking', 200],
    socks_dot_red: ['socks', 180], shoes_white_mary: ['shoes', 380], shoes_black_mary: ['shoes', 450], beanie_bear_pink: ['hat', 900], glasses_red_square: ['faceAcc', 250],
    bag_apple: ['bag', 1000], costume_shrimp: ['onepiece', 3500] };
  for (const [id, [s, price]] of Object.entries(added)) assert.deepEqual([CUSTOM_ITEMS[id]?.slot, CUSTOM_ITEMS[id]?.price], [s, price], id);
  assert.equal(CUSTOM_ITEMS.costume_shrimp.costume, true);
  for (const s of ['stocking', 'socks', 'shoes', 'bag']) assert.equal(BARE[s], 'none');
});

test('전신 코스튬: 입으면 상의 · 하의 · 아우터 · 모자 · 양말 · 신발을 벗고, 그중 하나를 입으면 코스튬을 벗음', async () => {
  const { COSTUME_CLEARS, fittingOutfit } = await import('../src/data/customization.js');
  const on = wearPatch('onepiece', 'costume_shrimp');
  for (const s of COSTUME_CLEARS) assert.equal(on[s], BARE[s], s);
  assert.equal(on.stocking, undefined, '스타킹 · 가방 · 소품은 그대로 (코스튬 속이라 안 보일 뿐)');
  assert.equal(wearPatch('hat', 'beanie_bear_pink', { onepiece: 'costume_shrimp' }).onepiece, 'none');
  assert.equal(wearPatch('shoes', 'shoes_white_mary', { onepiece: 'dress_pink' }).onepiece, undefined, '보통 한벌옷은 신발과 같이 입음');
  assert.equal(wearPatch('bag', 'bag_apple', { onepiece: 'costume_shrimp' }).onepiece, undefined);
  // 피팅룸: 코스튬을 입어 본 뒤 모자를 입어 보면 코스튬이 빠짐 · 들어오기 전 코스튬도
  assert.equal(fittingOutfit(['costume_shrimp', 'beanie_bear_pink']).onepiece, 'none');
  assert.equal(fittingOutfit(['shoes_black_mary'], { onepiece: 'costume_shrimp' }).onepiece, 'none');
  // 그림: 코스튬이면 머리카락 · 모자 · 신발 · 가방 · 스타킹 없이 꼬리 · 후드, 벗으면 기본 모습
  const parts = (l) => new Set(new Avatar(look(l)).meshes.map((m) => m.userData.part));
  const suit = parts({ onepiece: 'costume_shrimp', stocking: 'stocking_red', bag: 'bag_apple', faceAcc: 'glasses_red_square' });
  assert.ok(suit.has('onepiece') && suit.has('faceAcc'));
  for (const p of ['stocking', 'bag', 'shoes', 'hat', 'top', 'bottom']) assert.ok(!suit.has(p), p);
  const plain = parts({});
  assert.ok(plain.has('top') && plain.has('bottom') && !plain.has('onepiece'));
});

test('겹침: 스타킹 → 양말 → 하의 → 신발 · 치마면 스타킹이 보이고 · 크로스백은 등 소품과 같이', async () => {
  const fs = await import('node:fs');
  const of = (l) => new Avatar(look(l)).meshes;
  const skirt = of({ bottom: 'skirt_denim_flare', stocking: 'stocking_dot', socks: 'socks_dot_red', shoes: 'shoes_black_mary', bag: 'bag_apple', backAcc: 'backpack_yellow' });
  for (const p of ['stocking', 'socks', 'shoes', 'bag', 'backAcc', 'bottom']) assert.ok(skirt.some((m) => m.userData.part === p), p);
  // 신발을 안 신으면 기본 신발(몸 부위)만 · 신으면 신발 부위
  assert.ok(!of({}).some((m) => m.userData.part === 'shoes'));
  // 글자 티셔츠: 궁서체 그림 파일이 저장소에 있음 (기기 글꼴과 상관없이 같은 모양)
  assert.ok(fs.existsSync(new URL('../public/textures/tee-egennam.png', import.meta.url)));
});

test('성수 옷가게 새 아이템 22개 · 부위 · 가격 · 청멜빵은 하의', () => {
  const added = {
    hoodie_ivory_pocket: ['top', 1600], shirt_white_over: ['top', 1500], tee_charcoal: ['top', 1300], tee_raglan_blue: ['top', 1400], tee_stripe_ringer: ['top', 1400],
    sweat_henley_ivory: ['top', 1500], shirt_gingham_blue: ['top', 1500], knit_white_over: ['knit', 800], jacket_beige_shirt: ['outer', 1000],
    zipup_black_over: ['outer', 800], shirt_flannel_check: ['outer', 420], bermuda_cargo_navy: ['bottom', 1700], bermuda_cargo_khaki: ['bottom', 1700],
    wide_jeans_light: ['bottom', 1700], wide_jeans_black: ['bottom', 1700], wide_pants_brown: ['bottom', 1600], wide_pinstripe_navy: ['bottom', 1800],
    tie_red: ['neckAcc', 250], shoes_hightop_yellow: ['shoes', 420], shoes_sneaker_white: ['shoes', 380], sunglasses_star: ['faceAcc', 300], bag_mackerel: ['bag', 0],
  };
  assert.equal(Object.keys(added).length, 22);
  for (const [id, [s, price]] of Object.entries(added)) assert.deepEqual([CUSTOM_ITEMS[id]?.slot, CUSTOM_ITEMS[id]?.price], [s, price], id);
  assert.deepEqual([CUSTOM_ITEMS.overalls_denim.slot, CUSTOM_ITEMS.overalls_denim.price], ['bottom', 1800]);
  assert.equal(BARE.knit, 'none');
  // 오버핏 셔츠가 베이지 자켓보다 길어 밑단이 자켓 아래로 · 잔체크 셔츠가 니트보다 길어 밑단이 니트 아래로
  assert.ok(CUSTOM_ITEMS.shirt_white_over.len < CUSTOM_ITEMS.jacket_beige_shirt.len);
  assert.ok(CUSTOM_ITEMS.shirt_gingham_blue.len < CUSTOM_ITEMS.knit_white_over.len);
});

test('니트는 상의 · 하의와 같이 입고, 청멜빵은 상의와 같이 입음 (한벌옷만 벗김) · 전신 코스튬은 니트도 벗김', async () => {
  const { COSTUME_CLEARS, fittingOutfit } = await import('../src/data/customization.js');
  assert.deepEqual(wearPatch('knit', 'knit_white_over'), { knit: 'knit_white_over' });
  assert.deepEqual(wearPatch('bottom', 'overalls_denim'), { bottom: 'overalls_denim', onepiece: 'none' });
  assert.ok(COSTUME_CLEARS.includes('knit'));
  const fit = fittingOutfit(['shirt_gingham_blue', 'knit_white_over', 'wide_pinstripe_navy']);
  assert.deepEqual([fit.top, fit.knit, fit.bottom], ['shirt_gingham_blue', 'knit_white_over', 'wide_pinstripe_navy']);
  const o = outfitOf(look({ top: 'tee_stripe_ringer', bottom: 'overalls_denim' }));
  assert.deepEqual([o.top.id, o.bottom.id, o.onepiece], ['tee_stripe_ringer', 'overalls_denim', null]);
  assert.equal(outfitOf(look({ onepiece: 'costume_shrimp', knit: 'knit_white_over' })).knit, null);
});

test('겹쳐 입기 그림: 니트 속 셔츠 깃 · 소맷단 · 밑단이 보이고, 열린 아우터 아래로 긴 셔츠 밑단 · 멜빵끈은 상의 위', async () => {
  const THREE = await import('three');
  const box = (av, part) => { const b = new THREE.Box3(); av.root.updateMatrixWorld(true); for (const m of av.meshes) if (m.userData.part === part && m.visible) b.expandByObject(m); return b; };
  const armParts = (av) => new Set(['armL', 'armR'].flatMap((j) => { const s = []; av.joints[j].traverse((o) => o.isMesh && s.push(o.userData.part)); return s; }));
  // 잔체크 셔츠 + 니트: 팔에 니트 소매와 셔츠 소맷단 · 셔츠 밑단이 니트 밑단보다 아래 · 깃은 니트 겉 (상의 부위로 그려짐)
  const knit = new Avatar(look({ top: 'shirt_gingham_blue', knit: 'knit_white_over', bottom: 'wide_pinstripe_navy' }));
  const arms = armParts(knit);
  assert.ok(arms.has('knit') && arms.has('top'), '니트 소매 + 셔츠 소맷단');
  assert.ok(box(knit, 'top').min.y < box(knit, 'knit').min.y - 0.01, '셔츠 밑단이 니트 아래로');
  // 오버핏 셔츠 + 베이지 자켓: 셔츠 밑단이 자켓 밑단보다 아래 · 자켓은 셔츠보다 바깥 둘레
  const jacket = new Avatar(look({ top: 'shirt_white_over', outer: 'jacket_beige_shirt', neckAcc: 'tie_red' }));
  const top = box(jacket, 'top'), out = box(jacket, 'outer');
  assert.ok(top.min.y < out.min.y - 0.01, '셔츠 밑단이 자켓 아래로');
  assert.ok(jacket.meshes.some((m) => m.userData.part === 'neckAcc'), '열린 자켓 사이로 넥타이');
  // 청멜빵 + 스트라이프 티: 상의는 그대로 그려지고 멜빵(하의)이 몸통 위까지 올라옴
  const ov = new Avatar(look({ top: 'tee_stripe_ringer', bottom: 'overalls_denim' }));
  assert.ok(ov.meshes.some((m) => m.userData.part === 'top'));
  assert.ok(box(ov, 'bottom').max.y > box(ov, 'top').max.y * 0.8, '가슴판 · 멜빵끈이 상의 위로');
});

test('성수 옷가게 새 아이템 17개 · 부위 · 가격 (롱부츠는 550) · 벨트 부위', () => {
  const added = {
    crop_tee_white: ['top', 1300], blouse_babydoll_white: ['top', 1600], tube_black: ['top', 1300], cami_stripe_lilac: ['top', 1400],
    shorts_denim_light: ['bottom', 1500], shorts_denim_dark: ['bottom', 1500], skirt_pleat_pinkcheck: ['bottom', 1700], skirt_pleat_navy: ['bottom', 1600],
    dress_collar_puff_white: ['onepiece', 2400], zipup_hotpink_half: ['outer', 550], belt_brown_gold: ['belt', 280], boots_brown_long: ['shoes', 550],
    socks_knee_white: ['socks', 200], headband_black: ['hat', 180], sunglasses_brown: ['faceAcc', 320], bag_shoulder_red: ['bag', 520], bag_shoulder_black: ['bag', 480],
  };
  assert.equal(Object.keys(added).length, 17);
  for (const [id, [s, price]] of Object.entries(added)) assert.deepEqual([CUSTOM_ITEMS[id]?.slot, CUSTOM_ITEMS[id]?.price], [s, price], id);
  assert.equal(BARE.belt, 'none');
  assert.ok(CUSTOM_ITEMS.shorts_denim_light.lowrise, '연청 쇼츠는 로우라이즈');
});

test('벨트: 하의 · 치마 위 (크롭 상의 아래로 보임) · 긴 상의면 그 속 · 한벌옷 · 코스튬 · 청멜빵이면 숨김 (장착은 그대로)', async () => {
  const { fittingOutfit } = await import('../src/data/customization.js');
  const belt = (l) => new Avatar(look({ belt: 'belt_brown_gold', ...l })).meshes.some((m) => m.userData.part === 'belt');
  assert.ok(belt({ top: 'crop_tee_white' }), '기본 청바지 + 크롭 티');
  assert.ok(belt({ top: 'tube_black', bottom: 'shorts_denim_light' }), '로우라이즈 쇼츠');
  assert.ok(belt({ top: 'crop_tee_white', bottom: 'skirt_pleat_pinkcheck' }), '플리츠 치마');
  assert.ok(!belt({}), '기본 티셔츠가 허리를 덮음');
  assert.ok(!belt({ top: 'blouse_babydoll_white', bottom: 'shorts_denim_dark' }), '베이비돌이 허리를 덮음');
  assert.ok(!belt({ top: 'crop_tee_white', bottom: 'overalls_denim' }), '청멜빵');
  assert.equal(outfitOf(look({ belt: 'belt_brown_gold', onepiece: 'dress_collar_puff_white', top: 'tee', bottom: 'pants' })).belt, null, '한벌옷');
  assert.equal(outfitOf(look({ belt: 'belt_brown_gold', onepiece: 'costume_shrimp' })).belt, null, '코스튬');
  // 피팅룸: 한벌옷 · 코스튬을 입어도 벨트는 벗기지 않음 (숨김만)
  assert.equal(fittingOutfit(['belt_brown_gold', 'dress_collar_puff_white']).belt, 'belt_brown_gold');
  assert.equal(fittingOutfit(['belt_brown_gold', 'costume_shrimp']).belt, 'belt_brown_gold');
});

test('크롭 · 튜브탑: 몸통은 맨살 · 밑단 아래 배와 하의 허리가 이어짐 (빈 틈 없이) · 튜브탑 · 나시는 어깨도 맨살', async () => {
  const THREE = await import('three');
  const box = (av, part, root = av.joints.body) => { const b = new THREE.Box3(); av.root.updateMatrixWorld(true); root.traverse((m) => m.isMesh && m.userData.part === part && b.expandByObject(m)); return b; };
  for (const top of ['crop_tee_white', 'tube_black']) for (const bottom of ['pants', 'shorts_denim_light', 'skirt_pleat_navy']) {
    const av = new Avatar(look({ top, bottom }));
    const t = box(av, 'top'), b = box(av, 'bottom');
    assert.ok(b.max.y < t.min.y && b.max.y > t.min.y - 0.4, `${top} + ${bottom}: 하의 허리 윗선이 크롭 밑단 아래 (배가 보임)`);
    // 맨살 몸통이 크롭 밑단 ~ 하의 허리 사이를 채움 (뚫린 곳 없이)
    const skin = box(av, 'body');
    assert.ok(skin.min.y < b.max.y && skin.max.y > t.min.y, `${top} + ${bottom}: 맨살 몸통`);
  }
  const armParts = (av) => new Set(['armL', 'armR'].flatMap((j) => { const s = []; av.joints[j].traverse((o) => o.isMesh && s.push(o.userData.part)); return s; }));
  assert.ok(!armParts(new Avatar(look({ top: 'tube_black' }))).has('top'), '튜브탑: 소매 없음');
  assert.ok(!armParts(new Avatar(look({ top: 'cami_stripe_lilac' }))).has('top'), '나시: 소매 없음');
  assert.ok(armParts(new Avatar(look({ top: 'crop_tee_white' }))).has('top'), '크롭 티: 7부 소매');
  // 쇼츠 · 미니스커트: 맨다리 (무릎 아래는 하의가 없음)
  for (const bottom of ['shorts_denim_dark', 'skirt_pleat_pinkcheck']) {
    const av = new Avatar(look({ bottom })), legs = [];
    av.joints.kneeL.traverse((o) => o.isMesh && legs.push(o.userData.part));
    assert.ok(!legs.includes('bottom'), `${bottom}: 무릎 아래는 하의가 없음`);
  }
});

test('롱부츠: 무릎 아래까지 · 양말 끝이 부츠 위로 · 스타킹은 부츠 속 · 긴바지 · 와이드 팬츠는 부츠를 덮음', async () => {
  const THREE = await import('three');
  // 무릎 관절 기준 높이 (칸)
  const top = (av, part) => { av.root.updateMatrixWorld(true); const b = new THREE.Box3(); av.joints.kneeL.traverse((o) => o.isMesh && o.userData.part === part && b.expandByObject(o)); return (b.max.y - av.joints.kneeL.getWorldPosition(new THREE.Vector3()).y) / av.s; };
  const bare = new Avatar(look({ shoes: 'boots_brown_long', bottom: 'shorts_denim_light' })), sneaker = new Avatar(look({ shoes: 'shoes_sneaker_white', bottom: 'shorts_denim_light' }));
  assert.ok(top(bare, 'shoes') > -0.3 && top(sneaker, 'shoes') < -0.8, '부츠 목이 무릎 바로 아래까지 (운동화는 발목)');
  for (const socks of ['socks_knee_white', 'socks_dot_red']) {
    const av = new Avatar(look({ shoes: 'boots_brown_long', socks, bottom: 'skirt_pleat_navy' }));
    const s = top(av, 'socks'), b = top(av, 'shoes');
    assert.ok(s > b + 0.05 && s < b + 0.4, `${socks}: 양말 끝이 부츠 위로 살짝 (${(s - b).toFixed(3)})`);
  }
  const st = new Avatar(look({ shoes: 'boots_brown_long', stocking: 'stocking_red', bottom: 'skirt_pleat_navy' }));
  assert.ok(st.meshes.some((m) => m.userData.part === 'stocking'));
  for (const bottom of ['pants', 'wide_jeans_light', 'slacks_black']) {
    const av = new Avatar(look({ shoes: 'boots_brown_long', bottom }));
    assert.ok(top(av, 'shoes') < top(bare, 'shoes') - 0.5, `${bottom}: 부츠 목이 바지 밑단 속`);
  }
});

test('머리띠: 모자 부위 (모자와 같이 못 씀) · 머리카락을 누르지 않고 겉면 바로 위에 얹힘 (헤어 16종 모두)', async () => {
  const THREE = await import('three');
  const { HAT_FIT } = await import('../src/game/character.js');
  assert.equal(HAT_FIT.headband, undefined, '머리카락을 모자 속으로 누르지 않음');
  assert.equal(wearPatch('hat', 'headband_black').hat, 'headband_black');
  const v = new THREE.Vector3(), c = new THREE.Vector3();
  const hairOf = (av) => av.joints.head.children.filter((m) => m.isMesh && m.userData.part === 'body' && m.geometry.attributes.position.count > 500);
  for (const hairStyle of ['short', 'bob', 'long', 'ponytail', 'buns', 'curly', 'buzz', 'bubble', 'rollcurl', 'wavy', 'wavyFull', 'longStraight', 'bowlcut', 'twintail', 'braidtwin', 'pomade']) {
    const plain = new Avatar(look({ hairStyle })), band = new Avatar(look({ hairStyle, hat: 'headband_black' }));
    assert.deepEqual(hairOf(band).map((m) => m.geometry.uuid), hairOf(plain).map((m) => m.geometry.uuid), `${hairStyle}: 머리카락 모양 그대로`);
    // 띠 안쪽 면 꼭짓점이 그 방향 머리카락 가장 바깥보다 크게 낮지도(묻힘) 높지도(뜸) 않음 · 머리 관절 기준 머리 가운데에서
    const hb = band.meshes.find((m) => m.userData.part === 'hat'), s = band.s, hc = band.P.hc;
    const hp = [];
    for (const m of hairOf(band)) { const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) hp.push(v.fromBufferAttribute(p, i).clone()); }
    const dirs = hp.map((h) => h.clone().normalize()), lens = hp.map((h) => h.length());
    const p = hb.geometry.attributes.position, N = p.count / 4;
    let buried = 0, floating = 0;
    for (let i = 3; i < N - 3; i++) for (const k of [2, 3]) {
      c.fromBufferAttribute(p, i * 4 + k); const d = c.clone().normalize(); let r = 0;
      for (let j = 0; j < dirs.length; j++) if (lens[j] > r && dirs[j].dot(d) > Math.cos(0.06)) r = lens[j];
      if (r && c.length() < r - 0.3) buried++;
      if (r && c.length() > r + 0.8) floating++;
    }
    assert.ok(buried <= 3, `${hairStyle}: 머리카락에 묻힌 곳 ${buried}`);
    assert.ok(floating <= 3, `${hairStyle}: 뜬 곳 ${floating}`);
    assert.ok(s > 0 && hc > 0);
  }
});

test('숄더백: 가방 부위 · 끈(검정은 손잡이 둘)을 입은 사람 왼쪽 어깨에 · 가방은 옆구리 · 아우터를 입으면 그 위에', async () => {
  const THREE = await import('three');
  const bagBox = (l) => { const av = new Avatar(look(l)); av.root.updateMatrixWorld(true); const b = new THREE.Box3(); for (const m of av.meshes) if (m.userData.part === 'bag') b.expandByObject(m); return { av, b }; };
  for (const bag of ['bag_shoulder_red', 'bag_shoulder_black']) {
    const { av, b } = bagBox({ bag });
    assert.ok(b.min.x > -0.02, `${bag}: 한쪽(+x) 어깨 · 옆구리에만 (${b.min.x.toFixed(3)})`);
    const neck = av.joints.head.getWorldPosition(new THREE.Vector3()).y;
    assert.ok(b.max.y > neck - 0.15, `${bag}: 끈이 어깨 위까지`);
    const coat = bagBox({ bag, outer: 'zipup_hotpink_half' }).b;
    assert.ok(coat.max.x > b.max.x, `${bag}: 아우터 위로 메면 더 바깥`);
  }
});

test('피팅룸 속옷 차림: 여자 브라탑 + 반바지 · 남자 반바지만 · 입던 옷은 비우고 입어 본 옷만 위에', async () => {
  const { underwearBase, underwearPreview, UNDERWEAR, fittingOutfit } = await import('../src/data/customization.js');
  for (const id of Object.keys(UNDERWEAR)) assert.equal(CUSTOM_ITEMS[id], undefined, `${id} 는 상점에 없음`);
  assert.deepEqual([underwearBase('f').top, underwearBase('f').bottom], ['underwear_bratop', 'underwear_shorts']);
  assert.deepEqual([underwearBase('m').top, underwearBase('m').bottom], ['underwear_bare', 'underwear_shorts']);
  for (const slot of ['outer', 'knit', 'onepiece', 'hat', 'shoes', 'bag']) assert.equal(underwearBase('m')[slot], 'none', slot);
  // 상의만 입어 보면 하의는 속옷 반바지 · 한벌옷을 벗기며 생긴 기본 티 · 청바지 자리도 속옷
  assert.deepEqual([underwearPreview(fittingOutfit(['tank_white']), 'f').top, underwearPreview(fittingOutfit(['tank_white']), 'f').bottom], ['tank_white', 'underwear_shorts']);
  const afterDress = underwearPreview(fittingOutfit(['dress_pink', 'tank_white']), 'm');
  assert.deepEqual([afterDress.top, afterDress.bottom, afterDress.onepiece], ['tank_white', 'underwear_shorts', 'none']);
  // 그리기: 브라탑은 상의 메시가 있고 몸통은 맨살 · 남자 맨 상체는 상의 메시 없음 · 반바지는 하의
  const parts = (av) => new Set(av.meshes.map((m) => m.userData.part));
  const her = new Avatar(look({ gender: 'f', ...underwearBase('f') })), him = new Avatar(look({ gender: 'm', ...underwearBase('m') }));
  assert.equal(outfitOf(look({ gender: 'f', ...underwearBase('f') })).top.style, 'bratop');
  assert.ok(parts(her).has('top'), '브라탑');
  assert.ok(!parts(him).has('top'), '남자는 상의 없음');
  for (const av of [her, him]) assert.ok(parts(av).has('bottom'), '반바지');
});
