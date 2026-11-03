export const CASINO_RTP_NOTICE = '카지노는 평균적으로 돈을 잃는 오락이에요 (100냥 걸면 평균 92냥이 돌아와요).';
export const BLACKJACK_MIN_WAGER = 10;

const n = (value) => Number(value).toLocaleString('ko-KR');

/** 슬롯 결과 제목: 7-7-7 만 "777 당첨", 건 칩 그대로면 "본전". */
export function slotResultTitle(result, jackpot) {
  if (!result) return '';
  const payout = Number(result.payout) || 0;
  const wager = Number(result.wager) || 0;
  if (jackpot && payout >= jackpot) return '777 당첨!';
  if (payout > wager) return '당첨!';
  if (payout > 0 && payout === wager) return '본전이에요';
  return '다음 행운을 기다려요';
}

export function blackjackBetError(text, balance, min = BLACKJACK_MIN_WAGER) {
  const value = Number(text);
  if (String(text ?? '').trim() === '' || !Number.isSafeInteger(value)) return '베팅 금액을 정수로 입력해 주세요.';
  if (value < min) return `베팅은 ${n(min)} 이상으로 해 주세요.`;
  if (value > balance) return '보유 칩이 모자라요.';
  return '';
}
