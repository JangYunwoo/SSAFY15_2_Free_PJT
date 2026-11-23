import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shop = readFileSync(new URL('../src/components/ShopPanel.jsx', import.meta.url), 'utf8');
const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const garage = readFileSync(new URL('../src/components/GaragePanel.jsx', import.meta.url), 'utf8');
const garageList = readFileSync(new URL('../src/components/GarageVehicleList.jsx', import.meta.url), 'utf8');

// Value: protects=drawing a car is optional (2번작업 3단계) while the dealership still opens the canvas on talk; fails_when=the story requires drawing again or the dealer door opens the canvas directly; why_new=story steps changed; seam=none; no_claim=live Three.js transition timing
test('그림 자동차는 선택 콘텐츠이고 자동차 매장에서는 부릉 사장에게 말을 걸면 그림판을 연다', () => {
  assert.doesNotMatch(engine, /main_story_create_vehicle|main_story_equip_vehicle/);
  assert.doesNotMatch(engine, /door\.shop === 'cardealer'\) openGarage\('draw', 'showroom'\)/);
  assert.match(engine, /interior\.info\.panel === 'cardealer'[\s\S]*openGarage\('draw', 'showroom'\)/);
  assert.match(engine, /const dealer = from === 'dealer' \|\| from === 'showroom'/);
  assert.match(engine, /directDraw: showroom/);
  assert.doesNotMatch(shop, /function CarDealer/);
  assert.doesNotMatch(shop, /새 차 만들기/);
});

// Value: protects=direct dealership entry skips the blocking tutorial while retaining an explicit help action; fails_when=the tutorial covers the canvas or help cannot be reopened; why_new=showroomTutorial tests do not cover GaragePanel directDraw wiring; seam=none; no_claim=browser focus management
test('매장 출처는 그림판을 먼저 보여 주고 안내는 필요할 때 다시 연다', () => {
  assert.match(garage, /const showroom = !!garage\?\.showroom/);
  assert.match(garage, /const first = garage\.directDraw \? 'draw' : firstGarageTab\(garage\.tab\)/);
  assert.match(garage, /!garage\?\.directDraw && shouldShowTutorial\(\{ showroom \}\)/);
  assert.match(garage, /showroom &&[^\n]+❔ \{t\('garageShowroomGuide'\)\}<\/button>/);
});

test('옷과 가구의 기존 작업실 진입점은 유지한다', () => {
  assert.match(shop, /const itemKind = kind === 'boutique' \? 'top' : kind === 'furniture' \? 'furniture'/);
  assert.match(shop, /kind=\{itemKind\} onNew=\{\(\) => openStudio\(itemKind\)\}/);
});

test('자동차 거래소는 매장에서 주민 매물을 열고 차고의 팔기는 내 작품으로 바로 이동한다', () => {
  assert.match(garage, /engine\.canTrade\('car'\) &&[^\n]+close\(\); engine\.openMarket\(\);/);
  assert.match(garageList, /engine\?\.openMarket\?\.\(undefined, 'mine'\)/);
  assert.match(engine, /openMarket\(shop = interior\?\.kind, tab\)[\s\S]*?shop: \{ kind: shop, market: true, tab \}/);
  assert.match(shop, /shop\.kind === 'cardealer'\) return shop\.market && account\?\.authenticated\s*\? <DealershipMarket[^\n]+startTab=\{shop\.tab\}/);
  assert.match(shop, /useState\(startTab \|\| 'market'\)/);
  assert.match(shop, /<VehicleMarket key=\{tab\} client=\{client\} tab=\{tab\}/);
});

// Value: protects=1101 #18 — 그리기 tab is canvas-first without a target picker (always car), the 5-step AI view only after 만들기, and no 꾸미기/성능 상점 UI; fails_when=an open job hijacks the canvas, removed tabs/buttons come back, or the car/ride picker returns; why_new=garage flow changed; seam=none; no_claim=browser rendering
test('차고 그리기 탭은 그림판 먼저 · 대상 고르기 · AI 진행은 만들기 뒤에만, 꾸미기 · 성능 상점 없음', () => {
  assert.match(garage, /const jobOn = showJob && phase !== 'idle'/);
  assert.match(garage, /setShowJob\(true\); \/\/ 만들기를 누른 뒤에만/);
  assert.doesNotMatch(garage, /RESUME_PHASES/);
  assert.doesNotMatch(garage, /aria-label="무엇을 그릴까요"/, '자동차 · 탈것 고르기 없음 (늘 자동차)');
  assert.match(garage, /subject=\{target\}/);
  assert.doesNotMatch(garage, />꾸미기<\/button>|>성능 상점<\/button>|색 바꾸기|VehicleModelShop|VehicleCustomizationPanel/);
  assert.match(garage, /<GarageVehicleList /);
  const list = readFileSync(new URL('../src/components/GarageVehicleList.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(list, /꾸미기<\/button>/);
  assert.match(list, /t\('vehicleSell'\)/);
  assert.match(list, /t\('vehicleDelete'\)/);
});

test('내 차: 팔 수 있는 차도 지우기 버튼이 같이 보인다 (팔기는 사본 판매라 원본이 남음)', () => {
  assert.match(garageList, /\{it\.deletable && <button[^>]*onClick=\{\(\) => remove\(it, name\)\}/);
  assert.doesNotMatch(garageList, /!it\.sellable && it\.deletable/);
});
