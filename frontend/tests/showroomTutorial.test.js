import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasSeenTutorial,
  markTutorialSeen,
  shouldShowTutorial,
  TUTORIAL_VERSION,
  tutorialKey,
  tutorialSteps,
} from '../src/vehicle/showroomTutorial.js';

const memory = () => {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    values,
  };
};
const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };

test('안내 기록은 버전별 브라우저 공통 키를 쓴다', () => {
  assert.equal(tutorialKey(), `seoulisland.carShowroomTutorial.v${TUTORIAL_VERSION}`);
  assert.notEqual(tutorialKey(1), tutorialKey(2));
  assert.doesNotMatch(tutorialKey(), /member|guest/);
});

test('매장 대화로 처음 열 때만 자동 표시하고 본 뒤에는 숨긴다', () => {
  const storage = memory();
  assert.equal(shouldShowTutorial({ showroom: true }, storage), true);
  assert.equal(shouldShowTutorial({ showroom: false }, storage), false, 'G 키로 직접 연 차고에서는 안 뜬다');
  assert.equal(markTutorialSeen(storage), true);
  assert.equal(hasSeenTutorial(storage), true);
  assert.equal(shouldShowTutorial({ showroom: true }, storage), false);

  storage.values.clear();
  storage.setItem(tutorialKey(TUTORIAL_VERSION - 1 || 0), 'done');
  assert.equal(shouldShowTutorial({ showroom: true }, storage), true, '버전이 오르면 다시 안내한다');
});

test('저장소를 못 쓰면 자동 반복 노출 없이 실패한다', () => {
  assert.equal(shouldShowTutorial({ showroom: true }, broken), false);
  assert.equal(hasSeenTutorial(broken), false);
  assert.equal(markTutorialSeen(broken), false);
});

// Value: protects=1101 #18 — the tutorial only names the two remaining garage tabs; fails_when=it still points players at removed 꾸미기/성능 상점 tabs; why_new=tabs removed; seam=none; no_claim=modal focus
test('안내는 그리기 · 내 차 두 탭과 등급별 5대 · 다시 보기를 설명한다', () => {
  const steps = tutorialSteps();
  assert.deepEqual(steps.map((step) => step.id), ['garage', 'choose']);
  const content = steps.flatMap((step) => [step.title, ...step.lines]).join(' ');
  for (const phrase of ['그리기', '내 차', '자동차', '탈것', '5대', 'G 키', 'V 키', 'E 키', '매장 안내']) assert.match(content, new RegExp(phrase));
  for (const removed of ['꾸미기', '성능 상점', 'AI로 새 자동차']) assert.doesNotMatch(content, new RegExp(removed));
});
