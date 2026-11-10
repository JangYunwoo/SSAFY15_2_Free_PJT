import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('실제 왼쪽 패널이 열려 있는 동안 겹치는 HUD 버튼을 숨기고 오른쪽 옷장은 제외한다',async()=>{
  const css=await readFile(new URL('../src/styles/style.css',import.meta.url),'utf8');
  const shop=await readFile(new URL('../src/components/ShopPanel.jsx',import.meta.url),'utf8');
  const property=await readFile(new URL('../src/components/PropertyPanel.jsx',import.meta.url),'utf8');
  const hud=await readFile(new URL('../src/components/WorldHud.jsx',import.meta.url),'utf8');
  assert.match(shop,/id="shopPanel"/);assert.match(property,/id="propertyPanel"/);
  assert.match(hud,/<ShopPanel /);assert.match(hud,/<PropertyPanel /);
  assert.match(css,/#hud:has\(> #shopPanel:not\(\.wardrobe\), > #propertyPanel\) > :is\(\.hud-tl, \.language-selector, #chatBox, #pad\)\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css,/#hud:has\(> #shopPanel, > #propertyPanel\) > :is\(\.hud-tl, \.language-selector, #chatBox, #pad, \.hud-map-column, \.beta-feedback-button\)\s*\{\s*display:\s*none;\s*\}/);
  // 패널 존재 여부에 종속된 선택자이므로 마지막 창을 닫으면 별도 복구 플래그 없이 원래 메뉴를 표시한다.
  assert.doesNotMatch(css,/(?:^|\n)\.hud-menu\s*\{[^}]*display:\s*none/);
});
