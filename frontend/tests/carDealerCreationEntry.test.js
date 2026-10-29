import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shop = readFileSync(new URL('../src/components/ShopPanel.jsx', import.meta.url), 'utf8');
const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const garage = readFileSync(new URL('../src/components/GaragePanel.jsx', import.meta.url), 'utf8');
const storyCard = readFileSync(new URL('../src/components/MainStoryCard.jsx', import.meta.url), 'utf8');
const story = readFileSync(new URL('../src/game/mainStory.js', import.meta.url), 'utf8');

// Value: protects=both the phase-three CTA and dealership door lead to the immediate drawing entry; fails_when=either route opens a remote garage or non-drawing tab; why_new=entryTab tests cover tab choice but not the story and world wiring; seam=none; no_claim=live Three.js transition timing
test('자동차 매장에 들어가도 그림판은 바로 열지 않고 부릉 사장에게 말을 걸면 연다', () => {
  assert.match(storyCard, /currentStep === 'CREATE_FIRST_VEHICLE'\) return engine\?\.guideMainStoryJob\?\.\('car_dealer'\)/);
  assert.match(engine, /b\.action === 'main_story_create_vehicle'[\s\S]*await guideMainStoryJob\('car_dealer'\)/);
  assert.match(story, /CREATE_FIRST_VEHICLE: '자동차 매장에 들어가 부릉 사장에게 말을 걸면 그림판이 열려/);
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
  assert.match(garage, /direct: !!garage\.directDraw/);
  assert.match(garage, /!garage\?\.directDraw && shouldShowTutorial\(\{ showroom \}\)/);
  assert.match(garage, /showroom &&[^\n]+❔ 매장 안내<\/button>/);
});

test('옷과 가구의 기존 작업실 진입점은 유지한다', () => {
  assert.match(shop, /const itemKind = kind === 'boutique' \? 'top' : kind === 'furniture' \? 'furniture'/);
  assert.match(shop, /kind=\{itemKind\} onNew=\{\(\) => openStudio\(itemKind\)\}/);
});
