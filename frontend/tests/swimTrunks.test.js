import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, outfitOf, PNG_SIZE } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, SWIM_TAB, tabItems, tabSlot, wearableBy, isSwim } = await import('../src/data/customization.js');

const TRUNKS = ['swim_trunks_stripe_navy', 'swim_trunks_palm_teal', 'swim_trunks_hibiscus_coral', 'swim_trunks_sideline_red',
  'swim_trunks_gingham_mint', 'swim_trunks_duck_yellow', 'swim_trunks_wave_blue', 'swim_trunks_sunset'];
const DRESSES = ['swim_gingham_tail_green', 'swim_dot_bunny_tail_black', 'swim_sailor_duck_tail_blue'];
const man = (patch) => ({ ...defaultLook(), gender: 'm', ...patch });
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };

test('남자 수영 반바지 8종: 하의 부위 · 수영복 · 2000냥 · 남자만 · 그림 PNG 1024×1024 RGBA', () => {
  for (const id of TRUNKS) {
    const it = CUSTOM_ITEMS[id];
    assert.deepEqual([it?.slot, it?.kind, it?.category, it?.style, it?.price, it?.gender], ['bottom', 'bottom', 'swim', 'swimtrunks', 2000, 'm'], id);
    assert.ok(it.png && !it.reward && isSwim(id), id);
    const file = new URL(`../public/textures/${it.png}.png`, import.meta.url);
    assert.ok(existsSync(file), it.png);
    assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6], it.png);
  }
});

test('수영복 칸: 남자는 수영 반바지만 · 여자는 크롭 수영복만 · 벗는 부위는 남자 하의 · 여자 한벌옷 · 하의 칸에는 안 섞임', () => {
  assert.deepEqual(tabItems(SWIM_TAB, 'm').map((it) => it.id).sort(), [...TRUNKS].sort());
  assert.deepEqual(tabItems(SWIM_TAB, 'f').map((it) => it.id).sort(), [...DRESSES].sort());
  assert.equal(tabSlot(SWIM_TAB, 'm'), 'bottom');
  assert.equal(tabSlot(SWIM_TAB, 'f'), 'onepiece');
  assert.ok(!tabItems('bottom', 'm').some((it) => it.category === 'swim'));
  assert.ok(tabItems('bottom', 'f').some((it) => it.id === 'jeans_light'), '성별이 없는 옷은 누구나');
  assert.equal(wearableBy(CUSTOM_ITEMS.swim_trunks_sunset, 'f'), false);
  assert.equal(wearableBy(CUSTOM_ITEMS.swim_gingham_tail_green, 'm'), false);
  assert.equal(wearableBy(CUSTOM_ITEMS.jeans_light, 'm'), true);
});

test('수영 반바지: 기본 티(= 상의 안 입음) 면 맨 상체 · 다른 상의를 입으면 그대로 · 짧은 무늬 반바지 메시', () => {
  assert.equal(outfitOf(man({ bottom: 'swim_trunks_palm_teal' })).top.style, 'bare');
  assert.equal(outfitOf(man({ top: 'hoodie_yellow', bottom: 'swim_trunks_palm_teal' })).top.style, 'hoodie');
  assert.equal(outfitOf(man({ bottom: 'jeans_light' })).top.style, 'tee', '다른 하의는 기본 티 그대로');
  const av = new Avatar(man({ bottom: 'swim_trunks_wave_blue' }));
  assert.ok(av.meshes.some((m) => m.userData.part === 'bottom'), '반바지 메시');
});
