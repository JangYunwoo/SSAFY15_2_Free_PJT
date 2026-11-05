import ko from './locales/ko.js';
import en from './locales/en.js';

export const DEFAULT_LOCALE = 'ko';
export const BROWSER_FALLBACK_LOCALE = 'en';

export const LOCALES = Object.freeze({
  ko: Object.freeze({ code: 'ko', tag: 'ko-KR', dir: 'ltr', label: '한국어', flag: '/flags/kr.svg', messages: ko }),
  en: Object.freeze({ code: 'en', tag: 'en-US', dir: 'ltr', label: 'English', flag: '/flags/us.svg', messages: en }),
});

export const LANGUAGES = Object.freeze(Object.values(LOCALES).map(({ code, tag, dir, label, flag }) => Object.freeze({ code, tag, dir, label, flag })));

export function normalizeLocale(value) {
  const candidate = String(value || '').trim().replaceAll('_', '-').toLowerCase();
  if (!candidate) return null;
  if (LOCALES[candidate]) return candidate;
  const base = candidate.split('-')[0];
  return LOCALES[base] ? base : null;
}

export function resolveLocale(stored, browserLocale) {
  return normalizeLocale(stored) || normalizeLocale(browserLocale) || (browserLocale ? BROWSER_FALLBACK_LOCALE : DEFAULT_LOCALE);
}

export function auditCatalogs(locales = LOCALES, defaultLocale = DEFAULT_LOCALE) {
  const expected = new Set(Object.keys(locales[defaultLocale].messages));
  const pluralKey = /\.(zero|one|two|few|many|other)$/;
  return Object.fromEntries(Object.entries(locales).map(([locale, { messages }]) => {
    const actual = new Set(Object.keys(messages));
    return [locale, {
      missing: [...expected].filter((key) => {
        const plural = key.match(pluralKey);
        return (!plural || plural[1] === 'other') && !actual.has(key);
      }),
      extra: [...actual].filter((key) => {
        if (expected.has(key)) return false;
        const pluralBase = key.replace(pluralKey, '');
        return !expected.has(`${pluralBase}.other`);
      }),
    }];
  }));
}
