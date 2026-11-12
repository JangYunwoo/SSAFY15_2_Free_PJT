import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, outfitOf, PNG_SIZE } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, SWIM_TAB, tabItems, tabSlot, isSwim, wearingSwim, wearPatch, fittingOutfit, SWIM_KEEPS, WEAR_SLOTS, BARE } = await import('../src/data/customization.js');

const TRUNKS = ['swim_trunks_stripe_navy', 'swim_trunks_palm_teal', 'swim_trunks_hibiscus_coral', 'swim_trunks_sideline_red',
  'swim_trunks_gingham_mint', 'swim_trunks_duck_yellow', 'swim_trunks_wave_blue', 'swim_trunks_sunset'];
const DRESSES = ['swim_gingham_tail_green', 'swim_dot_bunny_tail_black', 'swim_sailor_duck_tail_blue'];
const man = (patch) => ({ ...defaultLook(), gender: 'm', ...patch });
const woman = (patch) => ({ ...defaultLook(), gender: 'f', ...patch });
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };

test('수영 반바지 8종: 하의 부위 · 수영복 · 2000냥 · 성별 상관없이 누구나 · 그림 PNG 1024×1024 RGBA', () => {
  for (const id of TRUNKS) {
    const it = CUSTOM_ITEMS[id];
    assert.deepEqual([it?.slot, it?.kind, it?.category, it?.style, it?.price, it?.gender], ['bottom', 'bottom', 'swim', 'swimtrunks', 2000, undefined], id);
    assert.ok(it.png && !it.reward && isSwim(id), id);
    const file = new URL(`../public/textures/${it.png}.png`, import.meta.url);
    assert.ok(existsSync(file), it.png);
    assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6], it.png);
  }
});

test('수영복 칸: 성별 상관없이 수영 반바지 · 크롭 수영복 모두 · 벗는 부위는 입은 수영복 부위 · 하의 칸에는 안 섞임', () => {
  assert.deepEqual(tabItems(SWIM_TAB).map((it) => it.id).sort(), [...TRUNKS, ...DRESSES].sort());
  assert.equal(tabSlot(SWIM_TAB, man({ bottom: 'swim_trunks_sunset' })), 'bottom', '수영 반바지를 입었으면 하의를 벗음');
  assert.equal(tabSlot(SWIM_TAB, woman({ onepiece: 'swim_gingham_tail_green' })), 'onepiece');
  assert.equal(tabSlot(SWIM_TAB, man({})), 'onepiece');
  assert.ok(!tabItems('bottom').some((it) => it.category === 'swim'));
  assert.ok(tabItems('bottom').some((it) => it.id === 'jeans_light'));
  assert.ok(!Object.values(CUSTOM_ITEMS).some((it) => it.gender), '성별 전용 옷 없음');
});

test('수영복이면 무엇이든 (수영 반바지 · 크롭 수영복) 수영장 · 온탕에 들어감 · 일상복은 못 들어감', () => {
  assert.ok(wearingSwim(man({ bottom: 'swim_trunks_palm_teal' })));
  assert.ok(wearingSwim(woman({ bottom: 'swim_trunks_palm_teal', top: 'hoodie_yellow' })));
  assert.ok(wearingSwim(man({ onepiece: 'swim_dot_bunny_tail_black' })));
  assert.ok(!wearingSwim(woman({ bottom: 'jeans_light' })));
  assert.ok(!wearingSwim(man({ onepiece: 'dress_pink' })));
});

test('수영복을 입으면 모자 · 얼굴 소품 · 얼굴 꾸밈만 두고 상의 · 하의 · 아우터 · 양말 · 신발 · 가방 … 은 모두 벗음 · 그다음 입는 옷은 그대로', () => {
  assert.deepEqual(SWIM_KEEPS, ['hat', 'faceAcc', 'faceDeco']);
  const body = WEAR_SLOTS.map(([s]) => s).filter((s) => !SWIM_KEEPS.includes(s));
  for (const [slot, id] of [['bottom', 'swim_trunks_sunset'], ['onepiece', 'swim_gingham_tail_green']]) {
    const patch = wearPatch(slot, id);
    assert.equal(patch[slot], id);
    for (const s of body) if (s !== slot) assert.equal(patch[s], BARE[s], `${id}: ${s} 벗음`);
    for (const s of SWIM_KEEPS) assert.ok(!(s in patch), `${id}: ${s} 그대로`);
  }
  const before = { top: 'hoodie_yellow', outer: 'shirt_flannel_check', shoes: 'shoes_white_mary', socks: 'socks_white', hat: 'cap_red', faceAcc: 'glasses_round' };
  const fit = { ...before, ...fittingOutfit(['swim_trunks_palm_teal'], before) };
  assert.deepEqual([fit.top, fit.outer, fit.shoes, fit.socks, fit.hat, fit.faceAcc, fit.bottom], ['tee', 'none', 'none', 'none', 'cap_red', 'glasses_round', 'swim_trunks_palm_teal']);
  assert.equal(fittingOutfit(['swim_trunks_palm_teal', 'shoes_white_mary']).shoes, 'shoes_white_mary', '수영복 다음에 신은 신발은 그대로');
  assert.equal(wearPatch('top', 'hoodie_yellow').shoes, undefined, '일상복은 다른 부위를 안 벗김');
});

test('수영 반바지: 기본 티(= 상의 안 입음) 면 남자는 맨 상체 · 여자는 브라탑 · 다른 상의를 입으면 그대로 · 짧은 무늬 반바지 메시', () => {
  assert.equal(outfitOf(man({ bottom: 'swim_trunks_palm_teal' })).top.style, 'bare');
  assert.equal(outfitOf(woman({ bottom: 'swim_trunks_palm_teal' })).top.style, 'bratop', '여자 캐릭터는 브라탑');
  assert.equal(outfitOf(woman({ top: 'hoodie_yellow', bottom: 'swim_trunks_palm_teal' })).top.style, 'hoodie', '여자도 다른 상의는 그대로');
  assert.ok(new Avatar(woman({ bottom: 'swim_trunks_sunset' })).meshes.some((m) => m.userData.part === 'bottom'), '여자도 반바지 메시');
  assert.equal(outfitOf(man({ top: 'hoodie_yellow', bottom: 'swim_trunks_palm_teal' })).top.style, 'hoodie');
  assert.equal(outfitOf(man({ bottom: 'jeans_light' })).top.style, 'tee', '다른 하의는 기본 티 그대로');
  const av = new Avatar(man({ bottom: 'swim_trunks_wave_blue' }));
  assert.ok(av.meshes.some((m) => m.userData.part === 'bottom'), '반바지 메시');
});
