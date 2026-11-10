import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ko from '../src/i18n/locales/ko.js';

const shop = await readFile(new URL('../src/components/CustomizationShop.jsx', import.meta.url), 'utf8');

test('성형외과에서 입어 보던 부위는 해제 버튼이 원래 끼던 부위로만 되돌리고 서버에 장착 해제를 보내지 않는다', () => {
  const revert = shop.match(/\{face && trial\[slot\] \? <button[\s\S]*?<\/button>/)?.[0];
  assert.ok(revert, '입어 보는 중일 때의 버튼이 따로 있어야 한다');
  assert.match(revert, /tryOn\(rest\)/);
  assert.doesNotMatch(revert, /changeLook/);
  assert.match(revert, />\{t\('shopItemRestore', \{ name: CUSTOM_ITEMS\[player\.look\[slot\]\] \? nameOf\(CUSTOM_ITEMS\[player\.look\[slot\]\]\) : t\(RESET_NAME\[slot\]\) \}\)\}<\/button>/);
  assert.equal(ko.shopItemRestore, '원래대로 · {name}');
});

test('입어 보는 중이 아닐 때는 그대로 기본 모습으로 장착 해제한다', () => {
  // 수영복 칸은 입은 수영복 부위로 벗음 (wearSlot = tabSlot(slot, look) · 다른 칸은 slot 그대로)
  assert.match(shop, /: slot !== 'furniture' && <button[\s\S]*?engine\.changeLook\(\{ \[wearSlot\]: reset \}, 'wear'\)[\s\S]*?>\{t\('shopItemUnequip', /);
  assert.equal(ko.shopItemUnequip, '장착 해제 · {name}');
});
