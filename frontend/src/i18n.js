import { useSyncExternalStore } from 'react';
import { DEFAULT_LOCALE, LANGUAGES, LOCALES, normalizeLocale, resolveLocale } from './i18n/catalog.js';

export { BROWSER_FALLBACK_LOCALE, DEFAULT_LOCALE, LANGUAGES, LOCALES, normalizeLocale, resolveLocale, auditCatalogs } from './i18n/catalog.js';

const interpolate = (message, values) => String(message).replace(/\{([\w.-]+)\}/g, (match, key) => (
  Object.hasOwn(values, key) ? String(values[key]) : match
));

const readStorage = (storage, key) => {
  try { return storage?.getItem(key); } catch { return null; }
};

const writeStorage = (storage, key, value) => {
  try { storage?.setItem(key, value); } catch { /* private mode or blocked storage */ }
};

const browserStorage = () => {
  try { return globalThis.localStorage; } catch { return null; }
};

export function createI18n({
  storage = browserStorage(),
  // 브라우저 밖(node 테스트 · SSR)에서는 navigator.language(실행 환경의 로캘)를 보지 않고 기본 언어로 시작한다
  browserLocale = globalThis.document ? globalThis.navigator?.language : undefined,
  documentElement = globalThis.document?.documentElement,
  storageKey = 'language',
} = {}) {
  let language = resolveLocale(readStorage(storage, storageKey), browserLocale);
  const listeners = new Set();
  const applyLanguage = () => {
    if (!documentElement) return;
    documentElement.lang = LOCALES[language].tag;
    documentElement.dir = LOCALES[language].dir;
  };
  const hasMessage = (key) => Object.hasOwn(LOCALES[language].messages, key) || Object.hasOwn(LOCALES[DEFAULT_LOCALE].messages, key);
  const translate = (key, values = {}) => {
    const message = LOCALES[language].messages[key] ?? LOCALES[DEFAULT_LOCALE].messages[key] ?? key;
    return interpolate(message, values);
  };
  applyLanguage();

  return Object.freeze({
    get: () => language,
    set(next) {
      const normalized = normalizeLocale(next);
      if (!normalized || normalized === language) return false;
      language = normalized;
      writeStorage(storage, storageKey, language);
      applyLanguage();
      for (const listener of listeners) listener();
      return true;
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    t: translate,
    tn(key, count, values = {}) {
      const category = new Intl.PluralRules(LOCALES[language].tag).select(count);
      const selected = [`${key}.${category}`, `${key}.other`, key].find(hasMessage) || `${key}.${category}`;
      return translate(selected, { ...values, count });
    },
    formatNumber(value, options) { return new Intl.NumberFormat(LOCALES[language].tag, options).format(value); },
    formatDate(value, options) { return new Intl.DateTimeFormat(LOCALES[language].tag, options).format(value); },
  });
}

export const i18n = createI18n();

const ERROR_KEYS = Object.freeze({
  NETWORK: 'errorNetwork',
  INVALID_RESPONSE: 'errorInvalidResponse',
  OUTSTANDING_LOAN: 'errorOutstandingLoan',
  INVALID_CURRENT_PASSWORD: 'errorCurrentPassword',
  INVALID_CONFIRMATION: 'errorWithdrawalConfirmation',
  ACCOUNT_WITHDRAWAL_NOT_ALLOWED: 'errorWithdrawalNotAllowed',
  SESSION_CHANGED: 'errorSessionChanged',
  DUPLICATE_TAB: 'errorDuplicateTab',
  SERVER_ROOMS_FULL: 'errorServerRoomsFull',
});

export function localizedErrorMessage(error, t, fallbackKey = 'errorGeneric') {
  const key = ERROR_KEYS[error?.code];
  if (key) return t(key);
  if (i18n.get() === DEFAULT_LOCALE && error?.message) return error.message;
  return t(fallbackKey);
}

export function useI18n() {
  const current = useSyncExternalStore(i18n.subscribe, i18n.get, i18n.get);
  return { language: current, setLanguage: i18n.set, t: i18n.t, tn: i18n.tn, formatNumber: i18n.formatNumber, formatDate: i18n.formatDate };
}
