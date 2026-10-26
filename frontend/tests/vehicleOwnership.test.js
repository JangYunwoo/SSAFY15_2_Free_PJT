import test from 'node:test';
import assert from 'node:assert/strict';
import { canDeleteVehicle, deleteConfirmText, firstGarageTab, garageTabs, gradeSummary, hasRoom, PER_GRADE } from '../src/vehicle/ownership.js';

test('등급별 보유 줄: 네 등급 · 5대면 가득', () => {
  const rows = gradeSummary({ COMMON: 5, ELITE: 2 });
  assert.deepEqual(rows.map((r) => r.code), ['COMMON', 'PREMIUM', 'RARE', 'ELITE']);
  assert.equal(rows[0].name, '일반');
  assert.equal(rows[0].full, true);
  assert.equal(rows[3].count, 2);
  assert.equal(rows[3].full, false);
  assert.equal(rows[1].count, 0);
  assert.equal(PER_GRADE, 5);
  assert.deepEqual(gradeSummary(null).map((r) => r.count), [0, 0, 0, 0]);
});

test('자리: 모르면 막지 않음 · 한도에서 막음', () => {
  assert.equal(hasRoom(null), true);
  assert.equal(hasRoom({ COMMON: 4 }), true);
  assert.equal(hasRoom({ COMMON: 5 }), false);
  assert.equal(hasRoom({ COMMON: 5 }, 'ELITE'), true);
});

test('기본 차(절차형)는 지우기 없음', () => {
  assert.equal(canDeleteVehicle({ appearanceKind: 'PROCEDURAL' }), false);
  assert.equal(canDeleteVehicle({ appearanceKind: 'GLB' }), true);
  assert.equal(canDeleteVehicle(null), false);
  assert.match(deleteConfirmText('번개'), /돌려받지 못해요/);
});

test('그리기 · 만드는 방식은 자동차 매장에서만, 맡긴 AI 작업은 어디서든 이어 보기', () => {
  assert.deepEqual(garageTabs({ dealer: false, flow: true }), ['mine', 'custom', 'shop']);
  assert.deepEqual(garageTabs({ dealer: true, flow: true }), ['home', 'draw', 'mine', 'custom', 'shop']);
  assert.deepEqual(garageTabs({ dealer: true, flow: false }), ['draw', 'mine', 'custom', 'shop']);
  assert.deepEqual(garageTabs({ dealer: false, busy: true }), ['draw', 'mine', 'custom', 'shop']);
  assert.equal(firstGarageTab('draw'), 'mine');
  assert.equal(firstGarageTab('home'), 'mine');
  assert.equal(firstGarageTab(undefined), 'mine');
  assert.equal(firstGarageTab('shop'), 'shop');
  assert.equal(firstGarageTab('draw', { dealer: true }), 'draw');
});
