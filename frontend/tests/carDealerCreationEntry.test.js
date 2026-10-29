import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shop = readFileSync(new URL('../src/components/ShopPanel.jsx', import.meta.url), 'utf8');
const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const garage = readFileSync(new URL('../src/components/GaragePanel.jsx', import.meta.url), 'utf8');

test('자동차 매장 직원 대화는 기존 상점 대신 G 키 차고를 연다', () => {
  assert.match(engine, /interior\.info\.panel === 'cardealer'[\s\S]*openGarage\('mine', 'showroom'\)/);
  assert.match(engine, /const showroom = from === 'showroom'/);
  assert.doesNotMatch(shop, /function CarDealer/);
  assert.doesNotMatch(shop, /새 차 만들기/);
});

test('매장 출처는 제작 탭 없이 안내와 재보기만 더한다', () => {
  assert.match(garage, /const showroom = !!garage\?\.showroom/);
  assert.match(garage, /shouldShowTutorial\(\{ showroom \}\)/);
  assert.match(garage, /showroom &&[^\n]+❔ 매장 안내<\/button>/);
});

test('옷과 가구의 기존 작업실 진입점은 유지한다', () => {
  assert.match(shop, /const itemKind = kind === 'boutique' \? 'top' : kind === 'furniture' \? 'furniture'/);
  assert.match(shop, /kind=\{itemKind\} onNew=\{\(\) => openStudio\(itemKind\)\}/);
});
