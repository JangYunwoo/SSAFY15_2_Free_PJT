const STORAGE_PREFIX = 'seoulisland.casinoTutorial.v2';

export const CASINO_TUTORIAL_STEPS = Object.freeze([
  Object.freeze({
    id: 'slot', title: '777 슬롯', icon: '🎰',
    lines: Object.freeze([
      '슬롯머신 앞에서 E를 눌러 게임창을 열어요. 한 번 돌릴 때 카지노 칩 10개가 필요해요.',
      '돌리기를 누르면 서버가 확정한 숫자에서 첫째, 둘째, 셋째 릴이 차례로 멈춰요. 7·7·7이면 1,000칩(100배)을 받아 순이익은 990칩이에요.',
      '결과를 받지 못했을 때는 결과 확인을 눌러요. 같은 스핀을 확인하므로 칩을 중복 차감하지 않아요. 애니메이션 끄기를 선택하면 움직임 없이 숫자를 확인할 수 있어요.',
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
  Object.freeze({
    id: 'roulette-floor', title: '크림슨 룰렛', icon: '🎡',
    lines: Object.freeze([
      '룰렛 앞 9개 의자 중 빈 의자에 다가가 E를 누르면 앉아서 나만의 베팅창을 열어요.',
      '카지노에 주민이 있으면 15초마다 원판이 자동으로 돌아요. 모든 주민이 같은 원판과 결과를 함께 봐요. 베팅하지 않고 구경해도 좋아요.',
      '칩 버튼으로 입력 금액에 더하거나 직접 입력해 보유 칩 안에서 금액을 정하고 마감 전에 베팅해요. 확정한 베팅은 취소되지 않으며, 자리에서 일어나도 결과에 따라 칩이 지급돼요.',
      '꽝 또는 ×1·×3·×5·×10·×20 배율에 따라 지급 칩이 정해져요. ×1은 베팅한 칩만 돌려받아요. Esc를 누르면 자리에서 일어나요.',
    ]),
  }),
]);

export function casinoTutorialKey(player, game) {
  return `${STORAGE_PREFIX}:${player?.member && player.id ? `member:${player.id}` : 'guest'}:${game === 'slot' ? 'slot-chips-v1' : game}`;
}

export function hasSeenCasinoTutorial(player, game, storage = globalThis) {
  try { return (storage.localStorage ?? storage).getItem(casinoTutorialKey(player, game)) === 'done'; }
  catch { return false; }
}

export function markCasinoTutorialSeen(player, game, storage = globalThis) {
  try { (storage.localStorage ?? storage).setItem(casinoTutorialKey(player, game), 'done'); }
  catch { /* 저장소를 못 써도 현재 플레이는 계속한다. */ }
}
