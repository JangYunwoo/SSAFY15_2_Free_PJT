import test from 'node:test';
import assert from 'node:assert/strict';
import { canCallCar, NO_CAR_MESSAGE, filterByGrade, isFreeBaseCar, toggleGradeFilter, canDeleteVehicle, canSellVehicle, countByGrade, deleteConfirmText, firstGarageTab, garageItems, garageTabs, gradeSummary, hasRoom, PER_GRADE, tierSpeed } from '../src/vehicle/ownership.js';

test('등급별 보유 줄: 세 등급 · 5대면 가득', () => {
  const rows = gradeSummary({ COMMON: 5, ELITE: 2 });
  assert.deepEqual(rows.map((r) => r.code), ['COMMON', 'PREMIUM', 'ELITE']);
  assert.equal(rows[0].name, '기본');
  assert.equal(rows[0].full, true);
  assert.equal(rows[2].count, 2);
  assert.equal(rows[2].limit, 1, 'F1 보상은 1대');
  assert.equal(rows[2].full, true);
  assert.equal(rows[2].locked, false);
  assert.equal(rows[1].count, 0);
  assert.equal(PER_GRADE, 5);
  assert.deepEqual(gradeSummary(null).map((r) => r.count), [0, 0, 0]);
  assert.equal(gradeSummary(null)[2].locked, true, 'F1 보상을 아직 못 받으면 회색');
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

// Value: protects=1101 #18 — garage has only 그리기 / 내 차 and drawing works outside the dealer; fails_when=꾸미기/성능 상점 tabs return or old links open a removed tab; why_new=tab set changed; seam=none; no_claim=rendered layout
test('차고 탭은 그리기 · 내 차 두 개, 매장 밖에서도 그리기를 연다', () => {
  assert.deepEqual(garageTabs(), ['draw', 'mine', 'boats']);
  assert.equal(firstGarageTab('boats'), 'boats');
  assert.equal(firstGarageTab('draw'), 'draw');
  assert.equal(firstGarageTab('home'), 'draw');
  assert.equal(firstGarageTab('create'), 'draw');
  assert.equal(firstGarageTab(undefined), 'mine');
  assert.equal(firstGarageTab('shop'), 'mine', '예전 성능 상점 링크는 내 차로');
  assert.equal(firstGarageTab('custom'), 'mine', '예전 꾸미기 링크는 내 차로');
});

// Value: protects=1101 #18 — one merged list (cars + drawn rides) ordered by tier, sell only for AI cars; fails_when=drawn rides are listed separately, sorting ignores tier, or reward/base/drawn items offer 팔기; why_new=new merge helper; seam=none; no_claim=server limit enforcement
test('내 차 한 목록: 높은 등급 먼저 · 같은 등급은 최근 것 먼저 · 팔기는 AI 차만', () => {
  const cars = [
    { assetId: 'a', grade: 'COMMON', appearanceKind: 'GLB', createdAt: '2026-10-01T00:00:00Z' },
    { assetId: 'base', grade: 'COMMON', appearanceKind: 'PROCEDURAL', modelCode: 'open-common', createdAt: '2026-10-01T00:00:00Z' },
    { assetId: 'base2', grade: 'PREMIUM', appearanceKind: 'PROCEDURAL', modelCode: 'x', createdAt: '2026-10-01T00:00:00Z' },
    { assetId: 'b', grade: 'PREMIUM', appearanceKind: 'GLB', createdAt: '2026-10-02T00:00:00Z' },
    { assetId: 'f1', grade: 'ELITE', appearanceKind: 'PROCEDURAL', modelCode: 'racing-f1', createdAt: '2026-10-03T00:00:00Z' },
  ];
  const drawn = [{ id: 'd', grade: 'COMMON', active: true, createdAt: '2026-10-05T00:00:00Z' }, { id: 'x', grade: 'WEIRD', createdAt: '2026-09-01T00:00:00Z' }];
  const items = garageItems(cars, drawn);
  assert.deepEqual(items.map((i) => i.key), ['car:f1', 'car:b', 'drawn:d', 'car:a', 'drawn:x']);
  assert.equal(items.find((i) => i.id === 'x').grade, 'COMMON', '모르는 등급은 기본으로 센다');
  assert.equal(items.find((i) => i.id === 'd').active, true);
  assert.deepEqual(items.filter((i) => i.sellable).map((i) => i.id), ['b', 'a']);
  assert.equal(items.some((i) => i.id === 'base' || i.id === 'base2'), false, '무료 기본 차는 목록에 없음');
  assert.equal(isFreeBaseCar(cars[3]), false, 'F1 보상은 남김');
  assert.deepEqual(countByGrade(items), { ELITE: 1, PREMIUM: 1, COMMON: 3 });
  assert.equal(canSellVehicle({ appearanceKind: 'GLB', grade: 'ELITE' }), false);
  assert.equal(canSellVehicle(null), false);
});

// Value: protects=1101 #18 — card speed comes from the tier only (old performance-shop bonuses ignored); fails_when=a higher tier shows a lower speed or unknown tiers crash; why_new=new helper; seam=none; no_claim=in-world physics
test('카드 속도는 등급에서만: 기본 100, 높은 등급일수록 빠름', () => {
  assert.equal(tierSpeed('COMMON'), 100);
  assert.ok(tierSpeed('PREMIUM') > tierSpeed('COMMON'));
  assert.ok(tierSpeed('ELITE') > tierSpeed('PREMIUM'));
  assert.equal(tierSpeed('NOPE'), tierSpeed('COMMON'));
});

// Value: protects=garage grade chips filter the list; fails_when=clicking a chip doesn't narrow or can't return to all; why_new=new helper; seam=none; no_claim=rendering
test('등급 칩을 누르면 그 등급만, 다시 누르면 전체', () => {
  const items = [{ grade: 'COMMON' }, { grade: 'ELITE' }];
  assert.equal(toggleGradeFilter(null, 'ELITE'), 'ELITE');
  assert.equal(toggleGradeFilter('ELITE', 'ELITE'), null);
  assert.deepEqual(filterByGrade(items, 'ELITE'), [{ grade: 'ELITE' }]);
  assert.equal(filterByGrade(items, null), items);
});

test('기본 차는 없다: 산 차 · 그린 탈것 · 면허 연습차가 있어야 내 차를 부른다', () => {
  assert.equal(canCallCar({}), false, '차 없음 (손님 · 예전 무료 기본 차만 있는 회원)');
  assert.equal(canCallCar({ ownCarId: null, drawnRide: false, licenseRental: false }), false);
  assert.equal(canCallCar({ ownCarId: 'a1' }), true, '매장에서 산 차');
  assert.equal(canCallCar({ drawnRide: true }), true, '저장해 소환한 그린 탈것');
  assert.equal(canCallCar({ licenseRental: true }), true, '면허 시험장 노란 연습차');
  assert.match(NO_CAR_MESSAGE, /자동차 매장/);
});
