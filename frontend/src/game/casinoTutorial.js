const STORAGE_PREFIX = 'seoulisland.casinoTutorial.v2';

export const CASINO_TUTORIAL_STEPS = Object.freeze([
  Object.freeze({
    id: 'slot', title: '777 슬롯', icon: '🎰',
    lines: Object.freeze([
      '슬롯머신 앞에서 E를 눌러 게임창을 열고, 빨간 버튼을 눌러 숫자 세 개를 돌려요.',
      '숫자는 차례로 멈춰요. 세 개가 모두 7이면 잭팟이에요.',
      '한 판의 비용과 당첨금은 게임창 아래에서 확인해 주세요.',
    ]),
  }),
  Object.freeze({
    id: 'roulette', title: '크림슨 룰렛', icon: '🎡',
    lines: Object.freeze([
      '룰렛 앞에서 E를 눌러 방을 만들거나 입장해요. 한 방에 최대 8명까지 함께할 수 있어요.',
      '처음 들어온 사람이 방장이에요. 다른 참가자가 준비완료를 누르면 방장이 게임을 시작해요.',
      '베팅 단계는 1분이에요. 금액을 입력해 베팅하고, 참가자는 베팅 완료를 눌러요. 모두 완료하면 방장이 시간을 기다리지 않고 원판을 돌릴 수 있어요.',
      '화살표에 멈춘 결과에 따라 꽝 또는 ×1·×3·×5·×10·×20 배율이 적용돼요. 베팅하지 않고 원판이 돌면 경고를 받아요.',
    ]),
  }),
]);

export function casinoTutorialKey(player, game) {
  return `${STORAGE_PREFIX}:${player?.member && player.id ? `member:${player.id}` : 'guest'}:${game}`;
}

export function hasSeenCasinoTutorial(player, game, storage = globalThis) {
  try { return (storage.localStorage ?? storage).getItem(casinoTutorialKey(player, game)) === 'done'; }
  catch { return false; }
}

export function markCasinoTutorialSeen(player, game, storage = globalThis) {
  try { (storage.localStorage ?? storage).setItem(casinoTutorialKey(player, game), 'done'); }
  catch { /* 저장소를 못 써도 현재 플레이는 계속한다. */ }
}
