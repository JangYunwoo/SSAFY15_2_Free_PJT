import assert from 'node:assert/strict';
import { test } from 'node:test';
import { itemInfo } from '../src/api/walletApi.js';
import { CROPS } from '../src/data/catalog.js';

// 서버 가방(/me/inventory)은 코드 · 수량만 줌 → 화면 카탈로그에서 이름 · 그림을 찾음
test('farm seeds and crops in the bag show their names and pictures, not the raw code', () => {
  const strawberry = CROPS.find((c) => c.seedItem === 'SEED_STRAWBERRY');
  assert.ok(strawberry, 'shared/crops.json 에 딸기 씨앗이 있어야 함');
  assert.deepEqual(itemInfo({ itemCode: 'SEED_STRAWBERRY', quantity: 1 }), { name: `${strawberry.name} 씨앗`, icon: '🌰' });
  assert.deepEqual(itemInfo({ itemCode: strawberry.cropItem, quantity: 1 }), { name: strawberry.name, icon: strawberry.icon });
});

test('clothes, furniture and clinic face parts get a picture by their style or part', () => {
  assert.deepEqual(itemInfo({ itemCode: 'overalls_denim', quantity: 1 }), { name: '청멜빵', icon: '👖' });
  assert.deepEqual(itemInfo({ itemCode: 'cream_sofa', quantity: 1 }), { name: '크림 2인 소파', icon: '🛋️' }); // 가구는 style 그림이 없으면 종류 그림
  assert.equal(itemInfo({ itemCode: 'racing_trophy', quantity: 1 }).icon, '🏆');
  assert.equal(itemInfo({ itemCode: 'nose_heart', quantity: 1 }).icon, '👃');
  assert.equal(itemInfo({ itemCode: 'hair_long', quantity: 1 }).icon, '💇');
});

test('unknown codes still show something and a server name wins', () => {
  assert.deepEqual(itemInfo({ itemCode: 'MYSTERY', quantity: 1 }), { name: 'MYSTERY', icon: '📦' });
  assert.equal(itemInfo({ itemCode: 'FRUIT', name: '사과', quantity: 1 }).name, '사과');
});

test('casino chips keep a deploy-safe image path in browser and Node tests', () => {
  assert.deepEqual(itemInfo({ itemCode: 'CASINO_CHIP', quantity: 1 }), {
    name: '카지노 칩',
    icon: '📦',
    image: '/assets/casino-chip-red-45deg.png',
  });
});
