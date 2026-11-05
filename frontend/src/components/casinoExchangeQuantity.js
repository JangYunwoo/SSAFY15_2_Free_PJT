import { i18n } from '../i18n.js';

export function casinoExchangeQuantity(raw) {
  const input = String(raw ?? '').trim();
  if (!input) return { count: null, previewCount: 1, error: i18n.t('casinoExchangeQtyEmpty') };

  const count = Number(input);
  if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(count * 100)) {
    return {
      count: null,
      previewCount: count === 0 ? 1 : null,
      error: count >= 1 ? i18n.t('casinoExchangeQtyExact') : i18n.t('casinoExchangeQtyMin'),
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
