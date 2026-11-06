// 자동차 매장 안내. 본 기록은 계정이 아닌 이 브라우저에 한 번만 남긴다.
// 안내 내용이 크게 바뀌면 버전을 올려 모든 브라우저에 새 안내를 한 번 보여 준다.
import ko from '../i18n/locales/ko.js';

export const TUTORIAL_VERSION = 2; // 2: 꾸미기 · 성능 상점 탭을 없앤 차고 (1101 #18)
const PREFIX = 'seoulisland.carShowroomTutorial';

export function tutorialKey(version = TUTORIAL_VERSION) {
  return `${PREFIX}.v${version}`;
}

const store = (storage) => storage?.localStorage ?? storage;

export function hasSeenTutorial(storage = globalThis) {
  try { return store(storage).getItem(tutorialKey()) === 'done'; }
  catch { return false; }
}

export function markTutorialSeen(storage = globalThis) {
  try { store(storage).setItem(tutorialKey(), 'done'); return true; }
  catch { return false; }
}

// 저장소를 읽을 수 없으면 자동 반복 노출을 막기 위해 안내를 띄우지 않는다.
export function shouldShowTutorial({ showroom }, storage = globalThis) {
  if (!showroom) return false;
  try { return store(storage).getItem(tutorialKey()) !== 'done'; }
  catch { return false; }
}

export function tutorialSteps(t = (key) => ko[key] ?? key) {
  return [
    {
      id: 'garage', icon: '🚗', title: t('vehicleTutorialGarageTitle'),
      lines: [
        t('vehicleTutorialGarageLine1'),
        t('vehicleTutorialGarageLine2'),
      ],
    },
    {
      id: 'choose', icon: '🔑', title: t('vehicleTutorialChooseTitle'),
      lines: [
        t('vehicleTutorialChooseLine1'),
        t('vehicleTutorialChooseLine2'),
        t('vehicleTutorialChooseLine3'),
      ],
    },
  ];
}
