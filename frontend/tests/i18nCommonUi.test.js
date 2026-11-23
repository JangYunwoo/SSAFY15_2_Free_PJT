import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';
import { localizeFloorNote, localizeFundName, localizeStation } from '../src/i18n/content.js';
import { createI18n } from '../src/i18n.js';

const HANGUL = /[가-힣]/;
const PREFIXES = ['title', 'residentsChip', 'residentsSheet', 'residentsMe', 'questBang', 'photo', 'tutorialHowto', 'tutorialStep', 'tutorialWalk', 'tutorialGotIt',
  'tutorialWellDone', 'tutorialGuide', 'tutorialQuit', 'tutorialFinish', 'tutorialDoneToast', 'coach', 'onboarding', 'storyReview', 'cityHall', 'appError', 'elevator',
  'subway', 'serverMaintenance', 'mini', 'music', 'creditsBgm', 'bgmPlace', 'casinoJackpot', 'casinoLounge', 'makeDefaultName', 'bagShow', 'hudDate', 'hudWeekday',
  'vehicleList', 'vehicleImage', 'vehiclePhoto', 'drawView', 'drawSlot', 'drawTarget', 'drawCoach', 'drawSmall'];
// 고정 문구를 전부 i18n 으로 돌린 화면 (주석 밖에 한국어가 남으면 실패)
const SCREENS = [
  'TitleScreen.jsx', 'ResidentsPanel.jsx', 'QuestBang.jsx', 'MapSearch.jsx', 'PhotoMode.jsx', 'TutorialCard.jsx', 'StoryReviewBar.jsx', 'CityHallDesk.jsx',
  'AppErrorBoundary.jsx', 'ElevatorPanel.jsx', 'SubwayPanel.jsx', 'CoachMarks.jsx', 'OnboardingCard.jsx', 'ServerStatus.jsx', 'MiniHud.jsx', 'MusicToggle.jsx',
  'Credits.jsx', 'Overlays.jsx', 'vehicleCustomization/VehicleList.jsx', 'vehicleCustomization/imageFiles.js', 'drawGuide.js', 'casinoLounge/pending.js',
];
const HELPERS = ['../src/game/tutorial.js', '../src/game/coachMarksScript.js', '../src/game/npcOnboarding.js', '../src/game/storyReview.js'];
const codeLines = (source) => source.split(/\r?\n/)
  .map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, ''))
  .filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line));

// Value: protects=공통 UI 번역 키가 ko/en 짝을 이루고 영어 값에 한글이 없음; fails_when=키를 한쪽에만 넣거나 영어에 한국어를 남김; why_new=공통 UI 영문화; seam=locales; no_claim=번역 품질
test('common UI translation keys stay paired and English contains no Hangul', () => {
  const keys = Object.keys(en).filter((key) => PREFIXES.some((prefix) => key.startsWith(prefix)));
  assert.ok(keys.length >= 220, `expected broad common UI coverage, got ${keys.length} keys`);
  for (const key of keys) {
    assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
  }
  for (const key of Object.keys(ko).filter((k) => PREFIXES.some((prefix) => k.startsWith(prefix)))) {
    assert.equal(typeof en[key], 'string', `missing English key: ${key}`);
  }
});

// Value: protects=화면 · 안내 스크립트에 한국어 고정 문구가 다시 들어오지 않음; fails_when=t() 없이 한국어를 넣음; why_new=공통 UI 영문화; seam=소스; no_claim=서버가 주는 내용
test('common UI screens and guide scripts route fixed copy through i18n', async () => {
  for (const name of SCREENS) {
    const source = await readFile(new URL(`../src/components/${name}`, import.meta.url), 'utf8');
    if (name.endsWith('.jsx') && name !== 'AppErrorBoundary.jsx') assert.match(source, /useI18n\(\)/, `${name} uses useI18n`);
    assert.deepEqual(codeLines(source).filter((line) => HANGUL.test(line)), [], `${name} still has Korean outside comments`);
  }
  for (const path of HELPERS) {
    const source = await readFile(new URL(path, import.meta.url), 'utf8');
    assert.deepEqual(codeLines(source).filter((line) => HANGUL.test(line)), [], `${path} still has Korean outside comments`);
  }
  const hud = await readFile(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  assert.match(hud, /hud\.dateShort \|\| hud\.date/, 'the clock card shows the engine-built short date');
  const engine = await readFile(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /dateShort: i18n\.t\('hudDate', when\)/, 'engine builds the date through the catalog');
});

// Value: protects=동적 라벨(지하철 역 · 지원금 · 엘리베이터 메모)이 영어에서 읽히는 영어로 바뀌고 한국어는 그대로; fails_when=표가 빠져 한글이 새거나 한국어가 바뀜; why_new=공통 UI 영문화; seam=content.js; no_claim=번역 품질
test('station, grant and floor labels have English fallbacks and keep Korean untouched', () => {
  const jamsil = { id: 'jamsil', name: '잠실', near: '롯데월드타워·석촌호수' };
  assert.deepEqual(localizeStation(jamsil, 'ko'), jamsil);
  assert.equal(localizeStation(jamsil, 'en').name, 'Jamsil');
  assert.match(localizeStation(jamsil, 'en').near, /Lotte World Tower/);
  assert.equal(localizeStation({ id: 'newstop', name: '새역', near: '어딘가' }, 'en').name, 'Newstop');
  assert.equal(localizeFundName('서울 정착 지원금', 'SEOUL_ARRIVAL_BONUS', 'en'), 'Seoul Settlement Grant');
  assert.equal(localizeFundName('서울 정착 지원금', 'SEOUL_ARRIVAL_BONUS', 'ko'), '서울 정착 지원금');
  assert.equal(localizeFloorNote('🌱 내 텃밭', 'en'), '🌱 My plot');
  assert.equal(localizeFloorNote('🌱 내 텃밭', 'ko'), '🌱 내 텃밭');
  assert.equal(localizeFloorNote('', 'en'), '');
});

// Value: protects=브라우저 밖(node 테스트 · CI 리눅스 en-US)에서는 실행 환경 로캘과 상관없이 한국어로 시작; fails_when=navigator.language 를 다시 보게 바꿈; why_new=CI 영어 기본값으로 한국어 단언이 깨짐; seam=createI18n 기본값; no_claim=브라우저 동작
test('outside a browser the catalog starts in Korean regardless of the host locale', () => {
  const language = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(globalThis.navigator), 'language');
  Object.defineProperty(Object.getPrototypeOf(globalThis.navigator), 'language', { configurable: true, get: () => 'en-US' });
  try {
    assert.equal(globalThis.navigator.language, 'en-US');
    assert.equal(createI18n({ storage: null }).get(), 'ko');
    assert.equal(createI18n({ storage: null, browserLocale: 'en-US' }).get(), 'en', 'an explicit browser locale still wins');
  } finally { Object.defineProperty(Object.getPrototypeOf(globalThis.navigator), 'language', language); }
});

const noHangul = (html, label) => assert.doesNotMatch(html, HANGUL, label);

// Value: protects=영어를 고르면 공통 UI 화면이 영어로 그려지고 한국어는 예전 문구 그대로; fails_when=고정 문구가 한국어로 남음; why_new=공통 UI 영문화; seam=SSR render; no_claim=클릭 흐름
test('common UI screens render English without Korean leakage and Korean copy stays the same', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const [{ i18n }, { ui }, tutorialMod, subway, elevator, music, mini, photo, cityHall, residents, coach, onboarding, credits, overlays, vehicleList, drawGuide, imageFiles] = await Promise.all([
      '/src/i18n.js', '/src/game/ui.js', '/src/game/tutorial.js', '/src/components/SubwayPanel.jsx', '/src/components/ElevatorPanel.jsx', '/src/components/MusicToggle.jsx',
      '/src/components/MiniHud.jsx', '/src/components/PhotoMode.jsx', '/src/components/CityHallDesk.jsx', '/src/components/ResidentsPanel.jsx', '/src/game/coachMarksScript.js',
      '/src/game/npcOnboarding.js', '/src/components/Credits.jsx', '/src/components/Overlays.jsx', '/src/components/vehicleCustomization/VehicleList.jsx',
      '/src/components/drawGuide.js', '/src/components/vehicleCustomization/imageFiles.js',
    ].map((path) => vite.ssrLoadModule(path)));
    const before = i18n.get();
    const engine = { rideTo() {}, closeSubway() {}, pickFloor() {}, closeElevator() {}, setMusicVolume() {}, quitMini() {}, closePhoto() {}, snapPhoto() {}, retakePhoto() {}, closeShop() {} };
    const render = (Comp, props = {}) => renderToStaticMarkup(React.createElement(Comp.default, { engine, ...props }));
    const state = {
      subway: { here: '잠실', stops: [{ id: 'jamsil', name: '잠실', near: '롯데월드타워·석촌호수', here: true, left: 10, top: 10 }, { id: 'gangnam', name: '강남', near: '강남대로·테헤란로', key: '2', minutes: 3, left: 30, top: 10 }] },
      elevator: { name: '농장 빌딩', current: 1, sel: 2, floors: [{ floor: 2, note: '🌱 내 텃밭' }, { floor: 1, note: '입구' }] },
      music: { on: true }, mini: { title: 'Game', score: 3, combo: '' }, miniTime: '', countdown: null,
      photo: { shot: null }, net: { status: 'offline', count: 0 }, residents: [], player: null,
      casinoAnnouncement: { id: 1, name: 'Tester', payout: 777 }, travel: null, toast: null, questDone: null,
    };
    const was = ui.get();
    ui.set(state);
    i18n.set('en');
    try {
      const html = [
        render(subway), render(elevator), render(music), render(mini), render(photo), render(residents), render(credits), render(overlays),
        render(cityHall, { items: [{ id: 'm1', code: 'SEOUL_ARRIVAL_BONUS', title: '서울 정착 지원금', coins: 1000 }] }),
        render(vehicleList, { vehicles: [{ assetId: 'a', appearanceKind: 'PROCEDURAL', customizable: true, activeCustomizationId: 'c' }], equippedId: 'a', onSelect() {}, onGrant() {} }),
      ].join('\n');
      noHangul(html, 'common UI leaked Korean in English');
      assert.match(html, /Line 2/); assert.match(html, /Jamsil Station/); assert.match(html, /Farm Building/); assert.match(html, /🌱 My plot/);
      assert.match(html, /Music volume/); assert.match(html, /Score/); assert.match(html, /Take photo/); assert.match(html, /Solo/);
      assert.match(html, /Seoul Settlement Grant/); assert.match(html, /777 jackpot/); assert.match(html, /Currently driving/); assert.match(html, /Town · Seoul Island outdoors/);

      const tutorial = new tutorialMod.Tutorial({ touch: () => true, member: () => false });
      tutorial.restart();
      const card = ui.get().tutorial;
      assert.equal(card.title, 'Take a walk'); assert.equal(card.key, 'Joystick');
      noHangul(JSON.stringify(card), 'tutorial card');
      tutorial.stop();
      assert.equal(tutorialMod.HOWTOS.fishing.lines(true).some((line) => HANGUL.test(line)), false);
      assert.match(tutorialMod.HOWTOS.farm.lines(false, false)[0], /signed-in/);
      noHangul(JSON.stringify(onboarding.onboardingPresentation({ status: 'IN_PROGRESS', currentStep: 'COMPLETE_RACE' })), 'onboarding');
      noHangul(JSON.stringify(coach.COACH_STEPS.map((s) => [i18n.t(s.title), i18n.t(s.line), i18n.t(s.touch)])), 'coach marks');
      assert.equal(drawGuide.guideText('ride', 'side'), en.drawGuideRide);
      assert.match(imageFiles.photoProblem({ type: 'image/gif', name: 'x.gif', size: 10 }).text, /Only JPG, PNG or WebP/);
    } finally {
      i18n.set(before);
      ui.set(was);
    }
    // 한국어는 그대로
    const koTutorial = new tutorialMod.Tutorial({ touch: () => false, member: () => true });
    koTutorial.restart();
    assert.equal(ui.get().tutorial.title, '걸어 보기');
    koTutorial.stop();
    assert.equal(onboarding.onboardingPresentation({ status: 'IN_PROGRESS', currentStep: 'MEET_KIMSSAFY' }).buttons[0].label, '자동차 만들기 시작');
  } finally { await vite.close(); }
});
