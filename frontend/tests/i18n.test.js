// @covers frontend/src/components/LanguageSelector.jsx
// @covers frontend/src/styles/style.css
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { auditCatalogs, createI18n, i18n, LANGUAGES, normalizeLocale, resolveLocale, useI18n } from '../src/i18n.js';

test('Korean and English can be selected', () => {
  assert.deepEqual(LANGUAGES.map(({ code }) => code), ['ko', 'en']);
  i18n.set('en'); assert.equal(i18n.t('continue'), 'Continue');
  i18n.set('ko');
  assert.equal(i18n.t('continue'), '이어하기');
  assert.equal(i18n.t('login'), '아이디 로그인');
  assert.equal(i18n.t('signup'), '회원가입');
  assert.equal(i18n.t('choose'), '회원 모습 고르기');
  assert.equal(i18n.t('missing-key'), 'missing-key');
});

test('locale registry normalizes regional tags and gives unknown foreign browsers English', () => {
  assert.equal(normalizeLocale('ko-KR'), 'ko');
  assert.equal(normalizeLocale('EN_us'), 'en');
  assert.equal(normalizeLocale('en_Latn_US'), 'en');
  assert.equal(normalizeLocale('fr-FR'), null);
  assert.equal(resolveLocale('en-US', 'ko-KR'), 'en');
  assert.equal(resolveLocale('unsupported', 'en-GB'), 'en');
  assert.equal(resolveLocale('', 'fr-FR'), 'en');
  assert.equal(resolveLocale('', ''), 'ko');
});

test('catalogs have the same translation keys', () => {
  assert.deepEqual(auditCatalogs(), {
    ko: { missing: [], extra: [] },
    en: { missing: [], extra: [] },
  });
  assert.deepEqual(auditCatalogs({
    ko: { messages: { plain: '기본', 'items.one': '{count}개', 'items.other': '{count}개' } },
    ar: { messages: { 'items.other': '{count}', 'items.few': '{count}', typo: 'extra' } },
  }, 'ko'), {
    ko: { missing: [], extra: [] },
    ar: { missing: ['plain'], extra: ['typo'] },
  });
});

test('i18n persists locale safely, interpolates, formats, and updates the document language', () => {
  const saved = new Map([['language', 'en-US']]);
  const root = {};
  let notifications = 0;
  const instance = createI18n({
    storage: { getItem: (key) => saved.get(key), setItem: (key, value) => saved.set(key, value) },
    browserLocale: 'ko-KR',
    documentElement: root,
  });
  assert.equal(instance.get(), 'en');
  assert.equal(root.lang, 'en-US');
  assert.equal(instance.t('missing-{name}', { name: 'key' }), 'missing-key');
  assert.equal(instance.t('missing-{name}'), 'missing-{name}');
  assert.equal(instance.tn('residents', 1), '1 resident');
  assert.equal(instance.tn('residents', 3), '3 residents');
  assert.equal(instance.tn('continue', 1), 'Continue');
  assert.equal(instance.tn('missing', 3), 'missing.other');
  assert.equal(instance.formatNumber(1234.5), '1,234.5');
  const unsubscribe = instance.subscribe(() => { notifications += 1; });
  assert.equal(instance.set('ko-KR'), true);
  assert.equal(instance.set('ko'), false);
  assert.equal(instance.set('fr-FR'), false);
  unsubscribe();
  assert.equal(notifications, 1);
  assert.equal(saved.get('language'), 'ko');
  assert.equal(root.lang, 'ko-KR');
  assert.equal(root.dir, 'ltr');
  assert.equal(instance.tn('residents', 3), '주민 3명');
  assert.equal(instance.set('en'), true);
  assert.equal(notifications, 1);
  assert.match(instance.formatDate(new Date('2026-11-04T00:00:00Z'), { timeZone: 'UTC' }), /2026/);
});

test('blocked browser storage does not break locale selection', () => {
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const instance = createI18n({ storage: blocked, browserLocale: 'en-GB', documentElement: null });
  assert.equal(instance.get(), 'en');
  assert.doesNotThrow(() => instance.set('ko'));
  assert.equal(instance.get(), 'ko');
});

test('blocked localStorage getter falls back without throwing', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('blocked'); },
  });
  try {
    const instance = createI18n({ browserLocale: 'en-GB', documentElement: null });
    assert.equal(instance.get(), 'en');
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
});

test('useI18n exposes the locale helpers to React consumers', () => {
  function Probe() {
    const value = useI18n();
    return React.createElement('span', null, [
      value.language,
      value.t('continue'),
      typeof value.tn,
      typeof value.formatNumber,
      typeof value.formatDate,
    ].join(':'));
  }
  assert.equal(renderToStaticMarkup(React.createElement(Probe)), '<span>ko:이어하기:function:function:function</span>');
});

test('language selector shows flags only and collapses inside the game', async () => {
  assert.deepEqual(LANGUAGES.map(({ code, flag }) => [code, flag]), [['ko', '/flags/kr.svg'], ['en', '/flags/us.svg']]);
  const selector = await readFile(new URL('../src/components/LanguageSelector.jsx', import.meta.url), 'utf8');
  assert.match(selector, /aria-label="언어\(Language\)"/);
  assert.doesNotMatch(selector, /<select/);
  assert.doesNotMatch(selector, />언어\(Language\)<\/span>/);
  assert.match(selector, /inGame && !open \? flagButton\(active, true\)/);
  assert.match(selector, /<img src=\{item\.flag\} alt=""/);
  assert.match(selector, /clock\.getBoundingClientRect\(\)/);
  assert.match(selector, /bounds\.right \+ 14/);
  assert.match(selector, /event\.key === 'Escape'/);
  assert.match(selector, /!root\.current\?\.contains\(event\.target\)/);
  assert.match(selector, /aria-pressed=\{language === item\.code\}/);
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /<LanguageSelector mode=\{mode\} \/>/);
  const css = await readFile(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.language-selector\.in-game \{[^}]*top: 26px;[^}]*left:/);
  assert.doesNotMatch(css, /\.language-selector\.in-game \{[^}]*bottom:/);
});
