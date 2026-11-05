import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MainStory, GARAGE_LOCK_MESSAGE } from '../src/game/mainStory.js';
import koMessages from '../src/i18n/locales/ko.js';

const engineSource = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const phoneSource = readFileSync(new URL('../src/components/Phone.jsx', import.meta.url), 'utf8');
const story = (snapshot) => { const s = new MainStory({}); s.snapshot = snapshot; return s; };

const mapSearchSource = readFileSync(new URL('../src/components/MapSearch.jsx', import.meta.url), 'utf8');
const gatesSource = readFileSync(new URL('../src/components/useStoryGates.js', import.meta.url), 'utf8');

test('the garage follows the server unlock code; guests and non-enrolled players stay open', () => {
  const arriving = story({ enrolled: true, currentChapter: 1, unlockedContent: ['MAIN_STORY', 'MAP', 'AUTO_MOVE'] });
  assert.equal(arriving.garageUnlocked(), false);
  const firstCar = story({ enrolled: true, currentChapter: 2, currentStep: 'CREATE_STARTER_VEHICLE', unlockedContent: ['GARAGE', 'AI_CREATION'] });
  assert.equal(firstCar.garageUnlocked(), true);
  for (const open of [story(null), story({ enabled: false, enrolled: false })]) assert.equal(open.garageUnlocked(), true);
  assert.match(GARAGE_LOCK_MESSAGE, /1단계 '서울 상경'을 마치면 차고가 열려요/);
  assert.match(phoneSource, /t\('phoneCarGarageLocked'\)/);
  assert.match(koMessages.phoneCarGarageLocked, /2단계 '첫 자동차'에서 열려요/);
  assert.doesNotMatch(koMessages.phoneCarGarageLocked, /3단계 '첫 자동차'에서 열려요/);
});

// 자동 이동은 지도 기능이라 메인 스토리 진행과 상관없이 처음부터 (2026-11-05 · 예전엔 2단계 첫 자동차 뒤)
test('auto move is open from the very start: no story lock in the engine or on the buttons', () => {
  assert.equal(typeof new MainStory({}).autoMoveUnlocked, 'undefined');
  assert.doesNotMatch(engineSource, /autoMoveUnlocked|autoMoveLocked|AUTO_MOVE_LOCK_MESSAGE/);
  assert.doesNotMatch(gatesSource, /autoMove/);
  for (const name of ['MapSearch', 'NpcNotebook', 'QuestLog']) {
    const src = readFileSync(new URL(`../src/components/${name}.jsx`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /autoMoveLockedProps|gates\.autoMove/, name);
  }
  // 자동 운전 · 친구 옆으로도 잠금 없이 자동
  assert.doesNotMatch(engineSource, /automatic = automatic && /);
  assert.match(engineSource, /name: `\$\{nickname\}님 옆` \}, true\)/);
});

// 1장 레미 찾기: 지도에서 강조된 레미 자리로 길 안내 · 자동 이동 둘 다 고를 수 있음 (다른 곳은 막음)
test('the first map tutorial offers auto move to Remi as well as route guidance', () => {
  const place = engineSource.slice(engineSource.indexOf('function startPlaceNavigation('), engineSource.indexOf('function startAutoWalk('));
  assert.match(place, /storyTutorial && \(!storyTutorial\.ready \|\| storyTutorial\.placeId !== id\)\) return \{ ok: false, reason: 'storyLocked' \}/);
  assert.match(place, /if \(storyTutorial\) ui\.set\(\{ storyMapTutorial: null \}\)/);
  assert.match(engineSource, /function startNavigation\(id\) \{ return startPlaceNavigation\(id, false\); \}/);
  assert.match(engineSource, /function startAutoWalk\(id\) \{ return startPlaceNavigation\(id, true\); \}/);
  const selected = mapSearchSource.slice(mapSearchSource.indexOf('map-search-selected">'), mapSearchSource.indexOf('{mapPick &&'));
  assert.doesNotMatch(selected, /!storyTutorial && <button/, '튜토리얼 중에도 자동 이동 단추를 보여 줌');
  assert.equal((selected.match(/story-map-guide-button/g) || []).length, 2, '길 안내 · 자동 이동 둘 다 강조');
  const ko = readFileSync(new URL('../src/i18n/locales/ko.js', import.meta.url), 'utf8');
  assert.match(ko, /mapStoryInstruction: '[^']*길 안내나 자동 이동을 시작하세요/);
  assert.match(engineSource, /「여기로 길 안내」나 「여기로 자동 이동」을 눌러 레미를 찾아가세요/);
});

test('the engine enforces the garage lock itself, not only the buttons', () => {
  // G 키 · 폰 · 매장 · 안내 카드 모두 openGarage 하나로 들어온다
  const openGarage = engineSource.slice(engineSource.indexOf('function openGarage('));
  assert.ok(openGarage.slice(0, 300).includes('if (garageLocked()) return;'));
  assert.equal((engineSource.match(/ui\.set\(\{ garage: (?!null)/g) || []).length, 1);
});
