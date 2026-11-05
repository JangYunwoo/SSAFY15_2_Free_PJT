import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MainStory, AUTO_MOVE_LOCK_MESSAGE, GARAGE_LOCK_MESSAGE } from '../src/game/mainStory.js';

const engineSource = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const phoneSource = readFileSync(new URL('../src/components/Phone.jsx', import.meta.url), 'utf8');
const story = (snapshot) => { const s = new MainStory({}); s.snapshot = snapshot; return s; };

test('auto move and the garage follow the server unlock codes; guests and non-enrolled players stay open', () => {
  const arriving = story({ enrolled: true, currentChapter: 1, unlockedContent: ['MAIN_STORY', 'MAP'] });
  assert.equal(arriving.autoMoveUnlocked(), false);
  assert.equal(arriving.garageUnlocked(), false);

  const walking = story({ enrolled: true, currentChapter: 2, currentStep: 'WALKING_CHALLENGE', unlockedContent: ['AI_CREATION'] });
  assert.equal(walking.autoMoveUnlocked(), false);
  assert.equal(walking.garageUnlocked(), false);

  const firstCar = story({ enrolled: true, currentChapter: 2, currentStep: 'CREATE_STARTER_VEHICLE', unlockedContent: ['GARAGE', 'AI_CREATION'] });
  assert.equal(firstCar.autoMoveUnlocked(), false);
  assert.equal(firstCar.garageUnlocked(), true);

  const living = story({ enrolled: true, currentChapter: 3, currentStep: 'RIDE_TO_BORI', unlockedContent: ['AUTO_MOVE', 'GARAGE'] });
  assert.equal(living.autoMoveUnlocked(), true);
  assert.equal(living.garageUnlocked(), true);

  for (const open of [story(null), story({ enabled: false, enrolled: false })]) {
    assert.equal(open.autoMoveUnlocked(), true);
    assert.equal(open.garageUnlocked(), true);
  }
  assert.match(AUTO_MOVE_LOCK_MESSAGE, /2단계.*첫 자동차.*자동 길안내/);
  assert.match(GARAGE_LOCK_MESSAGE, /1단계 '서울 상경'을 마치면 차고가 열려요/);
  assert.match(phoneSource, /2단계 '첫 자동차'에서 열려요/);
  assert.doesNotMatch(phoneSource, /3단계 '첫 자동차'에서 열려요/);
});

test('the engine enforces both locks itself, not only the buttons', () => {
  // 모든 자동 이동 입구(지도 · 수첩 · 퀘스트)는 startNavigationTo(…, true) 를 지나고, 자동 운전도 잠금을 따른다
  assert.match(engineSource, /if \(automatic && autoMoveLocked\(\)\) return \{ ok: false, reason: 'storyLocked' \};/);
  assert.match(engineSource, /automatic = automatic && mainStory\.autoMoveUnlocked\(\);/);
  // G 키 · 폰 · 매장 · 안내 카드 모두 openGarage 하나로 들어온다
  const openGarage = engineSource.slice(engineSource.indexOf('function openGarage('));
  assert.ok(openGarage.slice(0, 300).includes('if (garageLocked()) return;'));
  assert.equal((engineSource.match(/ui\.set\(\{ garage: (?!null)/g) || []).length, 1);
});
