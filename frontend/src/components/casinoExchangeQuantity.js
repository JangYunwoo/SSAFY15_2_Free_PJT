export function casinoExchangeQuantity(raw) {
  const input = String(raw ?? '').trim();
  if (!input) return { count: null, previewCount: 1, error: '수량을 입력해 주세요.' };

  const count = Number(input);
  if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(count * 100)) {
    return {
      count: null,
      previewCount: count === 0 ? 1 : null,
      error: count >= 1 ? '정확히 계산할 수 있는 정수 수량을 입력해 주세요.' : '1 이상의 수량을 입력해 주세요.',
    };
  }
  return { count, previewCount: count, error: '' };
}

export function clampCasinoExchangeInput(raw, maximum) {
  const input = String(raw ?? '');
  if (input.trim() === '') return input;
  const count = Number(input);
  return Number.isInteger(count) && count > maximum ? String(maximum) : input;
}
