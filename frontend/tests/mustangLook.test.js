import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, HAT_FIT, PNG_SIZE } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, wearPatch } = await import('../src/data/customization.js');

const look = (patch) => ({ ...defaultLook(), gender: 'm', hairStyle: 'short', ...patch });
// 참고 사진 코디 (모자 · 재킷 · 바지 · 양말 · 신발)
const LOOK = { hat: 'earflap_knit_brown', outer: 'mustang_brown', bottom: 'pants_check_cropped_beige', socks: 'socks_rib_crew_white', shoes: 'shoes_penny_loafer_beige' };
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };
const boxOf = (av, pred) => { av.root.updateMatrixWorld(true); const b = new THREE.Box3(); for (const m of av.meshes) if (pred(m)) b.expandByObject(m); return b; };
const under = (m, joint) => { for (let o = m.parent; o; o = o.parent) if (o === joint) return true; return false; };

test('새 아이템 5종 · 부위 · 개별 판매 (세트 · 희귀도 없음) · 기존 모양 재사용 · 그림 PNG 1024×1024 RGBA', () => {
  const want = { earflap_knit_brown: ['hat', 340], mustang_brown: ['outer', 650], pants_check_cropped_beige: ['bottom', 1700], socks_rib_crew_white: ['socks', 180], shoes_penny_loafer_beige: ['shoes', 420] };
  for (const [id, [slot, price]] of Object.entries(want)) {
    const it = CUSTOM_ITEMS[id];
    assert.deepEqual([it?.slot, it?.price], [slot, price], id);
    assert.ok(it.png && !it.reward && !('rarity' in it) && !('set' in it), id);
    const file = new URL(`../public/textures/${it.png}.png`, import.meta.url);
    assert.ok(existsSync(file), it.png);
    assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6], `${it.png}: 1024×1024 RGBA`);
    assert.deepEqual(wearPatch(slot, id), slot === 'bottom' ? { bottom: id, onepiece: 'none' } : { [slot]: id });
  }
  assert.equal(CUSTOM_ITEMS.mustang_brown.style, CUSTOM_ITEMS.bomber_green.style);
  assert.equal(CUSTOM_ITEMS.socks_rib_crew_white.style, CUSTOM_ITEMS.socks_line_color.style);
  assert.equal(CUSTOM_ITEMS.shoes_penny_loafer_beige.style, CUSTOM_ITEMS.shoes_brown_loafer.style);
  assert.equal(CUSTOM_ITEMS.pants_check_cropped_beige.style, CUSTOM_ITEMS.wide_jeans_light.style);
});

test('코디를 입으면 다섯 부위가 다 보임 · 사람 · 동물 모두', () => {
  for (const type of ['human', 'cat']) {
    const parts = new Set(new Avatar(look({ ...LOOK, type })).meshes.map((m) => m.userData.part));
    for (const p of ['hat', 'outer', 'bottom', 'socks', 'shoes']) assert.ok(parts.has(p), `${type}: ${p}`);
  }
});

test('무스탕: 지퍼를 잠가 앞섶이 기존 봄버보다 좁음 (속 상의 앞이 덜 보임) · 기존 봄버는 그대로', () => {
  // 처음 그리는 아우터 메시 = 겉 껍질 · 정면 쪽 꼭짓점 중 가운데에 가장 가까운 각도 = 앞섶 반각
  const front = (outer) => { const av = new Avatar(look({ outer })); const shell = av.meshes.find((m) => m.userData.part === 'outer'); return shell?.geometry; };
  const gapOf = (geo) => { const p = geo.attributes.position; let best = Infinity; for (let i = 0; i < p.count; i++) { if (p.getZ(i) <= 0) continue; best = Math.min(best, Math.abs(Math.atan2(p.getX(i), p.getZ(i)))); } return best; };
  const closed = front('mustang_brown'), open = front('bomber_green');
  assert.ok(closed && open);
  assert.ok(gapOf(closed) < gapOf(open) * 0.3, '앞섶 반각');
});

test('7부 바지: 기본 와이드보다 짧아 밑단 아래로 크루 양말이 보임', () => {
  const low = (bottom) => { const av = new Avatar(look({ bottom, socks: 'socks_rib_crew_white' })); return boxOf(av, (m) => m.userData.part === 'bottom' && under(m, av.joints.kneeL)); };
  const crop = low('pants_check_cropped_beige'), full = low('wide_jeans_light');
  assert.ok(crop.min.y > full.min.y + 0.03, '종아리에서 끝남');
  const av = new Avatar(look({ bottom: 'pants_check_cropped_beige', socks: 'socks_rib_crew_white' }));
  assert.ok(boxOf(av, (m) => m.userData.part === 'socks' && under(m, av.joints.kneeL)).max.y > crop.min.y, '양말 윗단이 밑단 위까지 (밑단 아래로 보임)');
});

test('귀달이 니트캡: 비니 머리 규칙 (머리카락을 모자 속으로) · 귀덮개가 양옆 아래로 · 블랙 니트 비니는 귀덮개 없음', () => {
  assert.equal(HAT_FIT.earflapknit, HAT_FIT.knitbeanie);
  const hair = (hat) => new Avatar(look({ hat })).meshes.find((m) => m.userData.hairPaint).geometry;
  assert.notEqual(hair('earflap_knit_brown'), hair('none'));
  const hatMeshes = (hat) => new Avatar(look({ hat })).meshes.filter((m) => m.userData.part === 'hat').length;
  assert.ok(hatMeshes('earflap_knit_brown') > hatMeshes('beanie_black') + 6);
  const av = new Avatar(look({ hat: 'earflap_knit_brown' }));
  const hatBox = boxOf(av, (m) => m.userData.part === 'hat'), beanie = new Avatar(look({ hat: 'beanie_black' }));
  assert.ok(hatBox.min.y < boxOf(beanie, (m) => m.userData.part === 'hat').min.y - 0.05, '귀덮개가 밴드 아래로 내려옴');
});
