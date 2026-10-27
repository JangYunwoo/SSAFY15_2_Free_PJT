// 자동차 매장 안내. 본 기록은 계정이 아닌 이 브라우저에 한 번만 남긴다.
// 안내 내용이 크게 바뀌면 버전을 올려 모든 브라우저에 새 안내를 한 번 보여 준다.
export const TUTORIAL_VERSION = 1;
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
        '직원과 대화하면 G 키로 열던 차고와 같은 화면이 열려요.',
        '내 차 고르기, 꾸미기, 성능 상점을 한곳에서 이용할 수 있어요.',
      ],
    },
    {
      id: 'choose', icon: '🔑', title: '탈 차를 골라요',
      lines: [
        '내 차에서 원하는 자동차를 누르면 다음에 부를 차로 정해져요.',
        '밖에서 V 키로 차를 부르고 E 키로 타요. 어디서든 G 키로 차고를 다시 열 수 있어요.',
      ],
    },
    {
      id: 'customize', icon: '🎨', title: '겉모습을 꾸며요',
      lines: [
        '꾸미기에서 가진 차의 색과 스티커를 바꿀 수 있어요.',
        '저장하지 않고 다른 화면으로 가면 확인창이 나와요. 마음에 들면 저장해 주세요.',
      ],
    },
    {
      id: 'performance', icon: '⚙️', title: '성능을 바꿔요',
      lines: [
        '성능 상점에서 속도, 가속, 조향이 다른 모델을 고를 수 있어요.',
        '안내를 다시 보고 싶으면 자동차 매장에서 오른쪽 위 매장 안내를 누르세요.',
      ],
    },
  ];
}
