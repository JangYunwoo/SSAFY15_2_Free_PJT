// 자동차 매장 안내. 본 기록은 계정이 아닌 이 브라우저에 한 번만 남긴다.
// 안내 내용이 크게 바뀌면 버전을 올려 모든 브라우저에 새 안내를 한 번 보여 준다.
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

export function tutorialSteps() {
  return [
    {
      id: 'garage', icon: '🚗', title: '자동차 매장은 내 차고예요',
      lines: [
        '직원과 대화하면 G 키로 열던 차고와 같은 화면이 열려요. 탭은 그리기 · 내 차 두 개예요.',
        '그리기에서 먼저 🚗 자동차 / 🐴 탈것 중 그릴 것을 고르고, 점선 상자를 채우게 크게 그려요.',
      ],
    },
    {
      id: 'choose', icon: '🔑', title: '내 차에서 골라 타요',
      lines: [
        '내 차에는 산 차와 그린 탈것이 한 목록으로 모여요. 등급마다 5대까지 가질 수 있어요.',
        '타기를 누르거나 밖에서 V 키로 부르고 E 키로 타요. 속도는 차 등급에 따라 정해져요.',
        '안내를 다시 보고 싶으면 자동차 매장에서 오른쪽 위 매장 안내를 누르세요.',
      ],
    },
  ];
}
