export const MAX_CASINO_EXCHANGE_QUANTITY = 1_000_000;

export function casinoExchangeQuantity(raw) {
  const input = String(raw ?? '').trim();
  if (!input) return { count: null, previewCount: 1, error: '수량을 입력해 주세요.' };

  const count = Number(input);
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_CASINO_EXCHANGE_QUANTITY) {
    return {
      count: null,
      previewCount: count === 0 ? 1 : null,
      error: count > MAX_CASINO_EXCHANGE_QUANTITY
        ? '1,000,000 이하의 수량을 입력해 주세요.' : '1 이상의 수량을 입력해 주세요.',
    };
  }
  return { count, previewCount: count, error: '' };
}
