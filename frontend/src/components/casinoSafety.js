// 카지노 안전 안내 (13번 6장). 숫자는 서버(/casino/chips 의 dailyLoss)가 정하고 화면은 보여 주기만 한다.

export const CASINO_RTP_NOTICE = '카지노는 평균적으로 돈을 잃는 오락이에요 (100냥 걸면 평균 92냥이 돌아와요).';
export const BLACKJACK_MIN_WAGER = 10;
export const BLACKJACK_MAX_WAGER = 500;

const n = (value) => Number(value).toLocaleString('ko-KR');

/** 오늘 순손익 · 하루 손실 한도 안내. dailyLoss 가 없으면(예전 서버) 기본 안내만. */
export function casinoLossSummary(dailyLoss) {
  if (!dailyLoss || !Number.isFinite(Number(dailyLoss.netLossToday))) {
    return { notice: CASINO_RTP_NOTICE, today: '', alert: '', reached: false };
  }
  const loss = Number(dailyLoss.netLossToday);
  const today = loss > 0 ? `오늘 순손실 ${n(loss)}냥` : loss < 0 ? `오늘 순이익 ${n(-loss)}냥` : '오늘 순손익 0냥';
  if (!dailyLoss.enabled) return { notice: CASINO_RTP_NOTICE, today, alert: '', reached: false };
  const cap = Number(dailyLoss.cap);
  const reached = Boolean(dailyLoss.reached);
  let alert = '';
  if (reached) alert = `오늘은 여기까지! 하루 손실 한도 ${n(cap)}냥에 닿아 칩을 더 살 수 없어요. 칩 되팔기는 할 수 있어요. 내일 오전 5시에 다시 열려요.`;
  else if (loss >= 2000) alert = `오늘 ${n(loss)}냥을 잃었어요. 잠깐 쉬어 갈까요? (한도까지 ${n(dailyLoss.remaining)}냥)`;
  else if (loss >= 1000) alert = `오늘 ${n(loss)}냥을 잃었어요. 하루 한도는 ${n(cap)}냥이에요.`;
  return { notice: CASINO_RTP_NOTICE, today: `${today} · 하루 한도 ${n(cap)}냥`, alert, reached };
}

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

/** 블랙잭 베팅 입력 검사 (서버도 같은 10~500 범위로 다시 검사한다). 문제없으면 ''. */
export function blackjackBetError(text, balance, min = BLACKJACK_MIN_WAGER, max = BLACKJACK_MAX_WAGER) {
  const value = Number(text);
  if (String(text ?? '').trim() === '' || !Number.isSafeInteger(value)) return '베팅 금액을 정수로 입력해 주세요.';
  if (value < min || value > max) return `베팅은 한 판 ${n(min)}~${n(max)} 사이로 해 주세요.`;
  if (value > balance) return '보유 칩이 모자라요.';
  return '';
}
