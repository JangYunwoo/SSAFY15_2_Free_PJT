import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// 2026-11-06: 옷가게(boutique)에서 직접 그려서 만들기 제거 · 미용실 · 가구점 · 집 꾸미기 그리기와 옷 사고팔기는 그대로
test('boutique has no draw-your-own entry; salon, furniture and home edit keep theirs', () => {
  const shop = readFileSync(new URL('../src/components/ShopPanel.jsx', import.meta.url), 'utf8');
  assert.match(shop, /\{\['salon', 'furniture', 'homeEdit'\]\.includes\(shop\.kind\) && <button className="btn" onClick=\{\(\) => setDrawing\(shop\.kind === 'salon' \? 'hair' : 'furniture'\)\}>\{t\('shopDrawOwn'\)\}<\/button>\}/);
  assert.doesNotMatch(shop, /setDrawing\(shop\.kind === 'boutique'/);
  // 회원 장터 '내 작품' 의 새로 그리기: 옷(top)만 없음
  assert.match(shop, /onNew=\{itemKind === 'top' \? undefined : \(\) => openStudio\(itemKind\)\}/);
  const tabs = readFileSync(new URL('../src/components/MarketTabs.jsx', import.meta.url), 'utf8');
  assert.match(tabs, /\{onNew && <button type="button" className="btn green" onClick=\{onNew\}>/);
  const server = readFileSync(new URL('../src/components/ServerMarket.jsx', import.meta.url), 'utf8');
  assert.match(server, /\{onNew && <button type="button" className="btn" disabled=\{blocked\} onClick=\{onNew\}>/, 'server market hides the button without onNew');
});
