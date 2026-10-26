// ============================================================
//  자동차 만들기 튜토리얼 (자동차 매장에서 처음 만들기 화면을 열 때 한 번 · "사용법" 단추로 다시 보기)
//  - 본 기록은 브라우저(localStorage)에 계정별로 둔다. 서버 DB 는 쓰지 않는다 (계정 설정 저장소가 없음)
//  - 화면 · 규칙이 바뀌면 TUTORIAL_VERSION 을 올린다 → 모두 새 안내를 한 번 더 본다
//  - 비용 · 예상 시간은 서버 설정(GET /vehicle-creation/options)에서 받은 값으로 채운다
//  - 내부 이름(AI 모델 · 파일 형식 · 작업 서버 · 검사)은 보여 주지 않는다
// ============================================================
import { formatDuration } from './creationFlow.js';
import { PER_GRADE } from './ownership.js';
import { DRAWN_SAVE_COST } from '../api/drawnVehicleApi.js';

export const TUTORIAL_VERSION = 1;
const PREFIX = 'seoulisland.vehicleCreationTutorial';

/** 저장 키: 버전 · 계정(회원 id 또는 손님) */
export function tutorialKey(account, version = TUTORIAL_VERSION) {
  return `${PREFIX}.v${version}:${account ? `member:${account}` : 'guest'}`;
}

const store = (s) => s?.localStorage ?? s;

export function hasSeenTutorial(account, storage = globalThis) {
  try { return store(storage).getItem(tutorialKey(account)) === 'done'; }
  catch { return false; }
}

export function markTutorialSeen(account, storage = globalThis) {
  try { store(storage).setItem(tutorialKey(account), 'done'); return true; }
  catch { return false; } // 저장소를 못 써도 이번 판은 닫힌다 (다음에 또 보일 수 있음)
}

/**
 * 처음 열 때 자동으로 보여 줄지: 새 만들기 화면이 켜져 있고(flow) 매장에서 열었고(dealer) 아직 안 봤을 때.
 * 저장소를 읽지 못하면 보여 주지 않는다 (닫아도 기록이 안 남아 열 때마다 뜨는 것을 막음 · 사용법 단추로는 볼 수 있음)
 */
export function shouldShowTutorial({ flow, dealer, account }, storage = globalThis) {
  if (!flow || !dealer) return false;
  try { return store(storage).getItem(tutorialKey(account)) !== 'done'; }
  catch { return false; }
}

const bell = (n) => `${Number(n).toLocaleString()}벨`;

/** 안내 단계 [{ id, icon, title, lines[] }] — opts: 진입 화면 설정 (비용 · 시간 · AI 를 쓸 수 있는지) */
export function tutorialSteps(opts) {
  const cost = opts?.ai?.costCoins;
  const time = formatDuration(opts?.ai?.estimatedSeconds);
  const aiCost = cost == null ? '벨이 들어요' : cost === 0 ? '지금은 무료예요' : `${bell(cost)}이 들어요`;
  return [
    {
      id: 'ways', icon: '🚗', title: '새 차를 만드는 세 가지 방법',
      lines: [
        `✨ AI로 새 자동차 만들기: 자동차 그림이나 사진 한 장으로 3D 자동차를 만들어요. ${aiCost}${time ? ` · ${time} 걸려요` : ''}.`,
        `✏️ 그린 탈것: 판에 그리거나 그림을 올리면 바로 3D 탈것이 돼요. 저장할 때 ${bell(DRAWN_SAVE_COST)}이 들어요.`,
        '🎨 기존 자동차 꾸미기: 가진 차의 색과 스티커를 바꿔요. 무료예요.',
      ],
    },
    {
      id: 'draw', icon: '🖍️', title: '이렇게 그리면 잘 나와요',
      lines: [
        '자동차 한 대를 옆에서 본 모습으로 크게 그려 주세요. 바퀴 두 개가 보이면 좋아요.',
        '배경은 비우거나 단순하게, 사진이라면 밝고 흐리지 않은 사진이 좋아요.',
        '실제 자동차 회사의 로고나 상표는 넣지 말고 나만의 디자인으로 만들어요.',
      ],
    },
    {
      id: 'result', icon: '🔍', title: '결과 확인하고 바퀴 고르기',
      lines: [
        '다 만들어지면 원래 그림과 나란히 놓고 돌려 볼 수 있어요. 마음에 안 들면 다시 만들어도 돼요.',
        '바퀴는 자동 선택 · 생성된 바퀴 유지 · 안정적인 기본 바퀴 중에서 골라요. 잘 모르겠으면 자동 선택이 알아서 골라요.',
        cost > 0 ? '만들기에 실패하거나 도중에 취소하면 쓴 벨을 모두 돌려드려요.' : '실패하면 같은 그림으로 바로 그린 탈것을 만들 수 있어요.',
      ],
    },
    {
      id: 'look', icon: '⚙️', title: '겉모습과 성능은 따로예요',
      lines: [
        '그림은 차의 겉모습만 바꿔요. 속도 · 가속 · 조향 같은 성능은 바뀌지 않아요.',
        '더 빠른 차를 원하면 성능 상점에서 성능 모델을 사서 내 차에 적용해요.',
      ],
    },
    {
      id: 'own', icon: '🔑', title: '내 차 관리',
      lines: [
        `등급마다 ${PER_GRADE}대까지 가질 수 있어요 (차 + 그린 탈것을 합쳐서).`,
        '내 차는 어디서든 G 키로 골라요. V 로 불러서 E 로 타요.',
        '안 타는 차는 내 차 목록에서 지울 수 있어요. 지우면 낸 벨은 돌려받지 못해요.',
      ],
    },
  ];
}
