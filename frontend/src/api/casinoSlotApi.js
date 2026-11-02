import { call } from './v1.js';

const quantity = (value) => Number.isSafeInteger(value) && value >= 0;
const invalid = () => Object.assign(new Error('서버의 슬롯 응답을 확인하지 못했어요. 같은 요청으로 결과를 다시 확인해 주세요.'), { code: 'INVALID_SLOT_RESPONSE', status: 0 });

export function parseSlotResult(value) {
  if (value?.currency !== 'CASINO_CHIP' || typeof value.spinId !== 'string' || typeof value.idempotencyKey !== 'string'
    || !Array.isArray(value.reels) || value.reels.length !== 3 || !value.reels.every((digit) => Number.isInteger(digit) && digit >= 0 && digit <= 9)
    || !quantity(value.wager) || value.wager < 1 || !quantity(value.payout) || !quantity(value.chipBalance)) throw invalid();
  return value;
}

export function parseSlotRules(value) {
  if (value?.currency !== 'CASINO_CHIP' || !quantity(value.wager) || value.wager < 1 || !quantity(value.jackpot)
    || value.symbolCount !== 10 || !quantity(value.chipBalance)) throw invalid();
  if (value.lastSpin != null) parseSlotResult(value.lastSpin);
  return value;
}

export const casinoSlotApi = {
  status: () => call('GET', '/casino/slots').then(parseSlotRules),
  spin: (key) => call('POST', '/casino/slots/spins', null, key).then(parseSlotResult),
};
