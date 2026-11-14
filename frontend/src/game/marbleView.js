// 동글마블 화면 계산 (순수 함수). 금액 · 제한값은 서버가 내려준 것만 쓰고 여기서 다시 정하지 않는다.

export const PLAYER_COLORS = ['#ff6b6b', '#5aa9e6', '#ffb703', '#6ad28a'];
export const PHASE_LABEL = { roll: '주사위 굴리는 중', choice: '선택 시간', defense: '방어 시간', result: '라운드 결과', finished: '경기 종료' };
export const LEVEL_NAME = ['빈 땅', '주택', '빌딩'];

export const currencyUnit = (currency) => currency === 'LOUNGE_CHIP' ? '칩' : '냥';
export const won = (n, currency) => `${Number(n ?? 0).toLocaleString('ko-KR')}${currencyUnit(currency)}`;
export const roomBalance = (room) => room.currency === 'LOUNGE_CHIP' ? room.chipBalance : room.coinBalance;

/** 16칸을 5×5 테두리에 놓는다: 칸 번호 → [가로, 세로] (-2 ~ 2) */
export function gridOf(i) {
  const k = i % 4;
  return [[2 - k, 2], [-2, 2 - k], [-2 + k, -2], [2, -2 + k]][Math.floor(i / 4) % 4];
}

/** from 에서 steps 칸 앞으로 갈 때 밟는 칸들 (한 바퀴를 넘어도 이어서) */
export function walkPath(from, steps, tiles = 16) {
  return Array.from({ length: Math.max(0, steps) }, (_, k) => (from + k + 1) % tiles);
}

/** 서버 마감까지 남은 초. 서버 시계와 내 시계가 달라도 되게 "받은 뒤 흐른 시간"만 뺀다 */
export function secondsLeft(deadline, serverNow, receivedAt, now = Date.now()) {
  return Math.max(0, Math.ceil((deadline - serverNow - (now - receivedAt)) / 1000));
}

export function estimateText(rounds, secondsPerRound) {
  return `약 ${Math.max(1, Math.round((rounds * secondsPerRound) / 60))}분`;
}

/** 방 설정이 서버 제한 안인지 (서버도 같은 검사를 한다) */
export function settingsError(config, { capacity, rounds, stake, currency }) {
  if (currency != null && !['COIN', 'LOUNGE_CHIP'].includes(currency)) return '베팅 재화를 선택해 주세요';
  if (!config) return '설정을 불러오는 중이에요';
  if (!Number.isInteger(capacity) || capacity < config.minPlayers || capacity > config.maxPlayers) return `정원은 ${config.minPlayers}~${config.maxPlayers}명이에요`;
  if (!Number.isInteger(rounds) || rounds < config.minRounds || rounds > config.maxRounds) return `라운드는 ${config.minRounds}~${config.maxRounds} 사이로 정해 주세요`;
  if (!Number.isInteger(stake) || stake < config.minStake || stake > config.maxStake || stake % config.stakeStep) {
    return `베팅액은 ${won(config.stakeStep, currency)} 단위로 ${won(config.minStake, currency)}~${won(config.maxStake, currency)}이에요`;
  }
  return '';
}

/** 통행료에 붙은 배수 설명 (화면에 그대로 보여 줌) */
export function tollNote({ level = 0, monopoly = false, fever = false }) {
  return [LEVEL_NAME[level] + (level ? ` ×${2 ** level}` : ''), monopoly && '독점 ×1.5', fever && '피버 ×2'].filter(Boolean).join(' · ');
}

/** 식보 주사위 진행도 0~1: 굴리기 시작한 뒤 지난 시간 → 식보와 같은 길이 (빠른 연출 700ms · 모션 줄이기는 바로 끝) */
export function diceProgress(elapsedMs, rollMs, { fast = false, reduced = false } = {}) {
  if (reduced) return 1;
  return Math.max(0, Math.min(1, elapsedMs / (fast ? 700 : rollMs)));
}
