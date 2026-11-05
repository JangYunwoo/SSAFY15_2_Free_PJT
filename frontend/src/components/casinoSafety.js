import { i18n, localizedErrorMessage } from '../i18n.js';

export const casinoRtpNotice = () => i18n.t('casinoRtpNotice');
export const BLACKJACK_MIN_WAGER = 1;

const n = (value) => i18n.formatNumber(Number(value));

/** 슬롯 결과 제목: 7-7-7 만 "777 당첨", 건 칩 그대로면 "본전". */
export function slotResultTitle(result, jackpot) {
  if (!result) return '';
  const payout = Number(result.payout) || 0;
  const wager = Number(result.wager) || 0;
  if (jackpot && payout >= jackpot) return i18n.t('slotJackpotTitle');
  if (payout > wager) return i18n.t('slotWinTitle');
  if (payout > 0 && payout === wager) return i18n.t('slotPushTitle');
  return i18n.t('slotLossTitle');
}

export function blackjackBetError(text, balance, min = BLACKJACK_MIN_WAGER) {
  const value = Number(text);
  if (String(text ?? '').trim() === '' || !Number.isSafeInteger(value)) return i18n.t('blackjackBetWhole');
  if (value < min) return i18n.t('blackjackBetMin', { min: n(min) });
  if (value > balance) return i18n.t('blackjackBetShort');
  return '';
}

/** 카지노 화면 오류 문구: 서버 오류는 언어에 맞게, 화면이 만든 오류(이미 번역됨)는 그대로. */
export function casinoErrorText(error, t = i18n.t, fallbackKey = 'errorGeneric') {
  if (error?.status || error?.code) return localizedErrorMessage(error, t, fallbackKey);
  return error?.message || t(fallbackKey);
}
