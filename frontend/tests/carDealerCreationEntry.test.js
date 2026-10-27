import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/components/ShopPanel.jsx', import.meta.url), 'utf8');

test('자동차 매장의 제작 진입점은 모두 차고 그리기로 통일한다', () => {
  const carDealer = source.match(/function CarDealer[\s\S]*?const num =/)?.[0] ?? '';

  assert.match(carDealer, /const openVehicleCreation = \(\) => engine\.openGarage\('draw', 'dealer'\)/);
  assert.match(carDealer, /onClick=\{openVehicleCreation\}/);
  assert.match(carDealer, /kind="car" onNew=\{openVehicleCreation\}/);
  assert.doesNotMatch(carDealer, /openStudio\('car'\)/);
});

test('옷과 가구의 기존 작업실 진입점은 유지한다', () => {
  assert.match(source, /kind="top" onNew=\{\(\) => openStudio\('top'\)\}/);
  assert.match(source, /kind="furniture" onNew=\{\(\) => openStudio\('furniture'\)\}/);
});
