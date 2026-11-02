import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const shop = await readFile(new URL('../src/components/CustomizationShop.jsx', import.meta.url), 'utf8');

test('성형외과에서 입어 보던 부위는 해제 버튼이 원래 끼던 부위로만 되돌리고 서버에 장착 해제를 보내지 않는다', () => {
  const revert = shop.match(/\{face && trial\[slot\] \? <button[\s\S]*?<\/button>/)?.[0];
  assert.ok(revert, '입어 보는 중일 때의 버튼이 따로 있어야 한다');
  assert.match(revert, /tryOn\(rest\)/);
  assert.doesNotMatch(revert, /changeLook/);
  assert.match(revert, />원래대로 · \{CUSTOM_ITEMS\[player\.look\[slot\]\]\?\.name \|\| RESET_NAME\[slot\]\}<\/button>/);
});

test('입어 보는 중이 아닐 때는 그대로 기본 모습으로 장착 해제한다', () => {
  assert.match(shop, /: slot !== 'furniture' && <button[\s\S]*?engine\.changeLook\(\{ \[slot\]: reset \}, 'wear'\)[\s\S]*?>장착 해제 · /);
});
